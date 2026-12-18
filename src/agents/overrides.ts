/**
 * Manual overrides for what the APIs can't see: an MCP server's backing
 * credential, a known owner, extra reach, an exception note.
 *
 * Imported in Settings and kept in this browser (the repo is public, so a
 * tenant's overrides file is never committed). Sample: docs/agent-overrides.sample.json
 */
import { UNKNOWN } from '../types';
import { addEdge, addNode, agents, type AgentGraph, type AgentNode, type CredentialKind, type PrincipalKind, type Privilege, type ResourceKind } from './model';

export interface OverrideResource {
  label: string;
  privilege: Privilege;
  secrets?: boolean;
  kind?: ResourceKind;
  /** Role or permission name, shown as the reason. */
  role?: string;
}

export interface OverrideCredential {
  /** Replace the Unknown credential on the connector/MCP whose label or URL contains this text. Omit to add a new credential. */
  connector?: string;
  kind: CredentialKind;
  label?: string;
  /** Entra object ID; its Graph and Azure access is looked up on the next refresh. */
  principalId?: string;
  reach?: OverrideResource[];
}

export interface AgentOverride {
  /** Agent node ID (shown in the detail view) or exact display name. */
  agent: string;
  owner?: string;
  identityId?: string;
  /** Add who can call it, e.g. "tenant" when you know it's published org-wide. */
  callers?: { kind: PrincipalKind; label?: string }[];
  credentials?: OverrideCredential[];
  note?: string;
}

export interface AgentOverridesFile {
  version: 1;
  agents: AgentOverride[];
}

const CRED_KINDS: CredentialKind[] = ['endUser', 'makerConnection', 'agentIdentity', 'managedIdentity', 'servicePrincipal', 'apiKey', 'unknown'];
const PRIVS: Privilege[] = ['critical', 'high', 'low', 'unknown'];
const PRINCIPALS: PrincipalKind[] = ['public', 'tenant', 'group', 'user', 'servicePrincipal', 'owner', 'unknown'];

/** Validate an imported file. Throws with a readable message. */
export function parseOverrides(text: string): AgentOverridesFile {
  const raw = JSON.parse(text) as unknown;
  const list = Array.isArray(raw) ? raw : (raw as { agents?: unknown }).agents;
  if (!Array.isArray(list)) throw new Error('Expected { "version": 1, "agents": [ ... ] }.');
  const out: AgentOverride[] = [];
  list.forEach((o: unknown, i) => {
    const r = o as Partial<AgentOverride>;
    if (!r || typeof r.agent !== 'string' || !r.agent) throw new Error(`Entry ${i + 1}: "agent" is required.`);
    for (const c of r.credentials ?? []) {
      if (!CRED_KINDS.includes(c.kind)) throw new Error(`Entry ${i + 1}: credential kind must be one of ${CRED_KINDS.join(', ')}.`);
      for (const res of c.reach ?? []) {
        if (!res.label || !PRIVS.includes(res.privilege)) throw new Error(`Entry ${i + 1}: each reach item needs a label and a privilege (${PRIVS.join(', ')}).`);
      }
    }
    for (const c of r.callers ?? []) if (!PRINCIPALS.includes(c.kind)) throw new Error(`Entry ${i + 1}: caller kind must be one of ${PRINCIPALS.join(', ')}.`);
    out.push(r as AgentOverride);
  });
  return { version: 1, agents: out };
}

function findAgent(g: AgentGraph, key: string): AgentNode | undefined {
  const all = agents(g);
  return all.find((a) => a.id === key) ?? all.find((a) => a.label.toLowerCase() === key.toLowerCase());
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/**
 * Apply overrides to a copy of the graph. Idempotent: applying twice gives the same graph.
 * Returns the names of entries that matched no agent.
 */
export function applyOverrides(src: AgentGraph, file: AgentOverridesFile | null): { graph: AgentGraph; unmatched: string[] } {
  if (!file || file.agents.length === 0) return { graph: src, unmatched: [] };
  const g: AgentGraph = { nodes: structuredClone(src.nodes), edges: src.edges.map((e) => ({ ...e })) };
  const unmatched: string[] = [];
  for (const o of file.agents) {
    const a = findAgent(g, o.agent);
    if (!a) { unmatched.push(o.agent); continue; }
    if (o.owner) a.owner = { displayName: o.owner, active: UNKNOWN };
    if (o.identityId && !a.identityId) a.identityId = o.identityId;
    if (o.note) a.notes = [...(a.notes ?? []).filter((n) => !n.startsWith('Exception: ')), `Exception: ${o.note}`];

    for (const c of o.callers ?? []) {
      const pid = c.kind === 'tenant' || c.kind === 'public' ? `p:${c.kind}` : `p:override:${a.id}:${c.kind}:${slug(c.label ?? c.kind)}`;
      addNode(g, { id: pid, type: 'principal', kind: c.kind, label: c.label ?? c.kind, source: 'override' });
      addEdge(g, { type: 'CAN_INVOKE', from: pid, to: a.id, reason: 'Recorded manually in agent overrides.', source: 'override' });
    }

    for (const [i, c] of (o.credentials ?? []).entries()) {
      const cid = c.principalId ? `cred:sp:${c.principalId}` : `cred:override:${a.id}:${i}`;
      addNode(g, { id: cid, type: 'credential', kind: c.kind, label: c.label ?? `${c.kind} (manual)`, principalId: c.principalId, source: 'override' });
      let via: string | undefined;
      if (c.connector) {
        const needle = c.connector.toLowerCase();
        // Replace Unknown credentials used for the matching connector/MCP server.
        const runs = g.edges.filter((e) => e.type === 'RUNS_AS' && e.from === a.id && e.via && g.nodes[e.to]?.type === 'credential' && (g.nodes[e.to] as { kind: string }).kind === 'unknown');
        for (const e of runs) {
          const conn = g.nodes[e.via!];
          if (!conn || conn.type !== 'connector') continue;
          if (!conn.label.toLowerCase().includes(needle) && !(conn.url ?? '').toLowerCase().includes(needle)) continue;
          via = conn.id;
          const oldCred = e.to;
          // Keep the resource (e.g. the MCP server) but reach it through the manual credential.
          for (const acc of g.edges.filter((x) => x.type === 'HAS_ACCESS' && x.from === oldCred)) {
            addEdge(g, { ...acc, from: cid, source: 'override', reason: `${acc.reason.replace(/^Unknown: needs manual entry in agent overrides\.$/, 'Reached with the manually recorded credential.')}` });
          }
          g.edges = g.edges.filter((x) => x !== e);
          if (!g.edges.some((x) => x.type === 'RUNS_AS' && x.to === oldCred)) {
            g.edges = g.edges.filter((x) => x.from !== oldCred);
            delete g.nodes[oldCred];
          }
        }
      }
      addEdge(g, { type: 'RUNS_AS', from: a.id, to: cid, via, reason: `Recorded manually in agent overrides${c.connector ? ` for ${c.connector}` : ''}.`, source: 'override' });
      for (const r of c.reach ?? []) {
        const rid = `res:override:${slug(r.label)}`;
        addNode(g, { id: rid, type: 'resource', kind: r.kind ?? (r.secrets ? 'keyVault' : 'dataSource'), label: r.label, privilege: r.privilege, secrets: !!r.secrets, source: 'override' });
        addEdge(g, { type: 'HAS_ACCESS', from: cid, to: rid, role: r.role, reason: `${r.role ? `${r.role}: ` : ''}recorded manually in agent overrides.`, source: 'override' });
      }
    }
  }
  return { graph: g, unmatched };
}
