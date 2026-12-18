/**
 * Live agent collection. Each provider runs independently; a denied or blocked
 * source becomes a status line and a warning, never a crash.
 */
import type { ReadClient } from '../api/readClient';
import type { GraphClient } from '../graph/client';
import { UNKNOWN } from '../types';
import { agents, emptyGraph, mergeGraphs, type AgentDataset, type AgentGraph, type CredentialNode, type OwnerRef } from './model';
import { applyOverrides, type AgentOverridesFile } from './overrides';
import { copilotStudioProvider } from './providers/copilotStudio';
import { entraAgentIdProvider } from './providers/entraAgentId';
import { foundryProvider } from './providers/foundry';
import { failure, isGuid, type AgentCollectContext, type AgentProvider } from './providers/types';
import { azureReach } from './reach/azure';
import { graphReach } from './reach/graph';

/** Platform providers run first; Entra Agent ID then links identities to them. Add new platforms here. */
export const PROVIDERS: AgentProvider[] = [copilotStudioProvider, foundryProvider, entraAgentIdProvider];

export interface AgentCollectOptions {
  graph: GraphClient;
  arm: ReadClient | null;
  pp: ReadClient | null;
  foundry: ReadClient | null;
  azureReach: boolean;
  now: Date;
  signInByAppId: Map<string, string> | null;
  overrides: AgentOverridesFile | null;
  onProgress?: (step: string, done?: number, total?: number) => void;
}

interface DirObject { id: string; displayName?: string; accountEnabled?: boolean; '@odata.type'?: string }

/** Turn owner / maker / principal IDs into names, and mark deleted or disabled owners. */
async function resolveNames(client: GraphClient, g: AgentGraph, warn: (m: string) => void): Promise<void> {
  const ids = new Set<string>();
  for (const a of agents(g)) {
    for (const o of [a.owner, a.maker]) if (o && o !== UNKNOWN && o.id && o.displayName === o.id) ids.add(o.id);
  }
  for (const n of Object.values(g.nodes)) if (n.type === 'principal' && n.id.startsWith('p:aad:') && isGuid(n.label)) ids.add(n.label);
  if (ids.size === 0) return;
  const res = await client.batch<DirObject>([...ids].map((id) => ({ id, url: `/directoryObjects/${id}` })));
  const found = new Map<string, DirObject | 'deleted' | 'denied'>();
  for (const [id, r] of res) found.set(id, r.status === 404 ? 'deleted' : r.status >= 400 || !r.body ? 'denied' : r.body);
  if ([...found.values()].some((v) => v === 'denied')) warn('Agent owners: some names could not be read. Needs Directory.Read.All.');
  const fix = (o: OwnerRef | typeof UNKNOWN | null | undefined): OwnerRef | typeof UNKNOWN | null | undefined => {
    if (!o || o === UNKNOWN || !o.id) return o;
    const f = found.get(o.id);
    if (!f || f === 'denied') return o;
    if (f === 'deleted') return { ...o, displayName: `Deleted account (${o.id.slice(0, 8)}…)`, active: false, deleted: true };
    return { ...o, displayName: f.displayName ?? o.id, active: f['@odata.type']?.endsWith('.user') ? (f.accountEnabled ?? UNKNOWN) : true };
  };
  for (const a of agents(g)) {
    a.owner = fix(a.owner) as typeof a.owner;
    a.maker = fix(a.maker) as typeof a.maker;
  }
  for (const n of Object.values(g.nodes)) {
    if (n.type !== 'principal' || !n.id.startsWith('p:aad:')) continue;
    const f = found.get(n.label);
    if (f && f !== 'denied') n.label = f === 'deleted' ? `Deleted principal (${n.label.slice(0, 8)}…)` : f.displayName ?? n.label;
  }
}

export async function collectAgents(o: AgentCollectOptions): Promise<AgentDataset> {
  const warnings: string[] = [];
  const sources: AgentDataset['sources'] = [];
  const progress = o.onProgress ?? (() => {});
  const ctx: AgentCollectContext = { graph: o.graph, arm: o.arm, pp: o.pp, foundry: o.foundry, now: o.now, progress, signInByAppId: o.signInByAppId };

  let g = emptyGraph();
  for (const p of PROVIDERS) {
    const out = await p.collect(ctx, g);
    g = mergeGraphs(g, out.graph);
    sources.push(out.source);
    warnings.push(...out.warnings);
  }

  // Overrides can add principal IDs (e.g. an MCP server's managed identity), so apply them before the reach lookups.
  g = applyOverrides(g, o.overrides).graph;
  for (const a of agents(g)) {
    if (a.identityId && !g.nodes[`cred:sp:${a.identityId}`]) {
      g.nodes[`cred:sp:${a.identityId}`] = { id: `cred:sp:${a.identityId}`, type: 'credential', kind: 'agentIdentity', label: `Agent identity ${a.label}`, principalId: a.identityId, source: 'override' };
      g.edges.push({ type: 'RUNS_AS', from: a.id, to: `cred:sp:${a.identityId}`, reason: "The agent's own Entra identity (from overrides).", source: 'override' });
    }
  }

  const creds = Object.values(g.nodes).filter((n): n is CredentialNode => n.type === 'credential' && !!n.principalId && isGuid(n.principalId));
  progress('Agent Graph permissions');
  try {
    await graphReach(o.graph, g, creds, (m) => warnings.push(m));
    sources.push({ id: 'graphReach', label: 'Graph permissions of agent identities', status: 'ok' });
  } catch (e) {
    const f = failure(e, 'Graph permissions of agent identities', 'Application.Read.All and Directory.Read.All');
    sources.push({ id: 'graphReach', label: 'Graph permissions of agent identities', ...f });
    warnings.push(f.detail);
  }

  if (o.azureReach && o.arm) {
    progress('Azure roles and Key Vaults');
    try {
      await azureReach(o.arm, g, creds);
      sources.push({ id: 'azureReach', label: 'Azure roles and Key Vault access', status: 'ok' });
    } catch (e) {
      const f = failure(e, 'Azure roles and Key Vault access (Resource Graph)', 'user_impersonation on Azure Service Management (scope) and Reader on the subscriptions (role)');
      sources.push({ id: 'azureReach', label: 'Azure roles and Key Vault access', ...f });
      warnings.push(f.detail);
    }
  } else {
    sources.push({ id: 'azureReach', label: 'Azure roles and Key Vault access', status: 'off', detail: 'Turn on Azure in Settings to see role assignments and Key Vault access.' });
  }

  progress('Agent owners');
  try { await resolveNames(o.graph, g, (m) => warnings.push(m)); } catch { warnings.push('Agent owners: names could not be resolved.'); }

  return { graph: g, sources, warnings };
}
