import { describe, expect, it } from 'vitest';
import { DEFAULT_AGENT_RISK } from '../config/agentRisk';
import { UNKNOWN } from '../types';
import { addEdge, addNode, emptyGraph, type AgentNode, type CredentialKind, type PrincipalKind, type Privilege } from './model';
import { agentView, pathsTo } from './paths';
import { levelOf, scoreAgent } from './score';
import { callersSummary, plainSummary, reachSummary } from './summary';

const now = new Date('2026-12-18T00:00:00Z');
const recent = { date: '2026-12-10T00:00:00Z', kind: 'signIn' as const };
const owner = { id: 'u1', displayName: 'Avery Ashby', active: true };

function build(opts: {
  callers: PrincipalKind[];
  creds: { kind: CredentialKind; reach: { id: string; label: string; privilege: Privilege; secrets?: boolean; kind?: 'keyVault' | 'graphPermission' | 'dataSource' | 'unknown' }[] }[];
  agent?: Partial<AgentNode>;
}) {
  const g = emptyGraph();
  addNode(g, {
    id: 'a1', type: 'agent', platform: 'copilotStudio', label: 'Test agent', owner, authMode: 'Microsoft Entra', enabled: true,
    lastActivity: recent, source: 'api', ...opts.agent,
  });
  opts.callers.forEach((k, i) => {
    addNode(g, { id: `p${i}`, type: 'principal', kind: k, label: k, source: 'api' });
    addEdge(g, { type: 'CAN_INVOKE', from: `p${i}`, to: 'a1', reason: 'test', source: 'api' });
  });
  opts.creds.forEach((c, i) => {
    addNode(g, { id: `c${i}`, type: 'credential', kind: c.kind, label: c.kind, source: c.kind === 'unknown' ? 'unknown' : 'api' });
    addEdge(g, { type: 'RUNS_AS', from: 'a1', to: `c${i}`, reason: 'test', source: 'api' });
    for (const r of c.reach) {
      addNode(g, { id: r.id, type: 'resource', kind: r.kind ?? 'dataSource', label: r.label, privilege: r.privilege, secrets: !!r.secrets, source: 'api' });
      addEdge(g, { type: 'HAS_ACCESS', from: `c${i}`, to: r.id, reason: `access to ${r.label}`, source: 'api' });
    }
  });
  return g;
}

describe('agent blast radius score', () => {
  it('ranks whole-org + runs as itself + Key Vault at the top (Critical)', () => {
    const g = build({
      callers: ['tenant'],
      creds: [{ kind: 'managedIdentity', reach: [{ id: 'kv1', label: 'kv-prod-01', privilege: 'critical', secrets: true, kind: 'keyVault' }] }],
    });
    const view = agentView(g, 'a1')!;
    const s = scoreAgent(view, now);
    expect(s.score).toBe(80);
    expect(s.level).toBe('critical');
    expect(s.runsAs).toBe('itself');
    expect(s.touchesSecrets).toBe(true);
    expect(s.wholeOrg).toBe(true);
    expect(s.reasons.join(' ')).toMatch(/Everyone in org/);
    expect(plainSummary(view, s)).toBe('Any employee can chat with this agent. It runs on a managed identity. It can read secrets from 1 Key Vault.');
    expect(reachSummary(view)).toBe('Key Vault ×1');
  });

  it('puts acts-as-user + one SharePoint site at the bottom (Low)', () => {
    const g = build({
      callers: ['group'],
      creds: [{ kind: 'endUser', reach: [{ id: 'sp1', label: 'SharePoint: HR site', privilege: 'low' }] }],
    });
    const view = agentView(g, 'a1')!;
    const s = scoreAgent(view, now);
    expect(s.score).toBe(4.5);
    expect(s.level).toBe('low');
    expect(s.runsAs).toBe('user');
    expect(s.touchesSecrets).toBe(false);
    expect(callersSummary(view)).toBe('1 group');
  });

  it('treats an unknown credential as runs-as-itself and bumps the score', () => {
    const g = build({
      callers: ['tenant'],
      creds: [{ kind: 'unknown', reach: [{ id: 'mcp1', label: 'MCP server: tools.contoso.example', privilege: 'high' }] }],
    });
    const s = scoreAgent(agentView(g, 'a1')!, now);
    expect(s.score).toBe(66); // 0.8 × 1.0 × 0.7 × 100 = 56, +10
    expect(s.level).toBe('high');
    expect(s.runsAs).toBe('unknown');
    expect(s.reasons.some((r) => r.includes('could not identify') && r.includes('+10'))).toBe(true);
  });

  it('scores the worst path, not the first one', () => {
    const g = build({
      callers: ['tenant'],
      creds: [
        { kind: 'endUser', reach: [{ id: 'r1', label: 'Mail (as user)', privilege: 'high' }] },
        { kind: 'makerConnection', reach: [{ id: 'r2', label: 'SQL (as maker)', privilege: 'high' }] },
      ],
    });
    const s = scoreAgent(agentView(g, 'a1')!, now);
    expect(s.worstPath?.resource.id).toBe('r2');
    expect(s.score).toBe(56);
  });

  it('adds bumps for no owner, disabled owner and inactivity, capped at 100', () => {
    const noOwner = build({ callers: ['public'], creds: [{ kind: 'apiKey', reach: [{ id: 'r', label: 'x', privilege: 'critical' }] }], agent: { owner: null, lastActivity: null } });
    expect(scoreAgent(agentView(noOwner, 'a1')!, now).score).toBe(100);

    const disabled = build({ callers: ['owner'], creds: [], agent: { owner: { displayName: 'Gone', active: false }, lastActivity: { date: '2026-01-01T00:00:00Z', kind: 'signIn' } } });
    const s = scoreAgent(agentView(disabled, 'a1')!, now);
    expect(s.score).toBe(15); // 0 base + 10 disabled owner + 5 inactive
    expect(s.runsAs).toBe('none');

    const unknownOwner = build({ callers: ['owner'], creds: [], agent: { owner: UNKNOWN } });
    expect(scoreAgent(agentView(unknownOwner, 'a1')!, now).reasons).toContain('Owner unknown (+10)');
  });

  it('treats missing caller data as Unknown exposure, not as safe', () => {
    const g = build({ callers: [], creds: [{ kind: 'agentIdentity', reach: [{ id: 'r', label: 'Directory.Read.All', privilege: 'critical', kind: 'graphPermission' }] }] });
    const s = scoreAgent(agentView(g, 'a1')!, now);
    expect(s.exposure).toBe('unknown');
    expect(s.score).toBe(80);
  });

  it('maps scores to levels using the configured thresholds', () => {
    expect(levelOf(70)).toBe('critical');
    expect(levelOf(69.9)).toBe('high');
    expect(levelOf(45)).toBe('high');
    expect(levelOf(20)).toBe('medium');
    expect(levelOf(19.9)).toBe('low');
    expect(DEFAULT_AGENT_RISK.levels.critical).toBe(70);
  });

  it('finds every caller-to-resource path for a resource', () => {
    const g = build({
      callers: ['tenant', 'group'],
      creds: [{ kind: 'managedIdentity', reach: [{ id: 'kv1', label: 'kv-prod-01', privilege: 'critical', secrets: true, kind: 'keyVault' }] }],
    });
    const paths = pathsTo(g, 'kv1');
    expect(paths).toHaveLength(2);
    expect(paths.map((p) => p.caller.principal.kind).sort()).toEqual(['group', 'tenant']);
  });
});
