/** Plain-English text for the ranked list and the detail view. */
import { UNKNOWN } from '../types';
import { credentialMode, type CredentialKind, type ResourceKind } from './model';

const RUNS_ON: Record<CredentialKind, string> = {
  agentIdentity: 'its own agent identity', managedIdentity: 'a managed identity', servicePrincipal: 'its own service principal',
  makerConnection: "the maker's stored connection", apiKey: 'a stored API key', endUser: "the caller's credentials", unknown: 'an unknown credential',
};
import type { AgentView } from './paths';
import type { AgentScore } from './score';

export function callersSummary(view: AgentView): string {
  const c = view.callers.map((x) => x.principal);
  if (c.length === 0) return 'Unknown';
  if (c.some((p) => p.kind === 'public')) return 'Anyone (no sign-in)';
  if (c.some((p) => p.kind === 'tenant')) return 'Everyone in org';
  const groups = c.filter((p) => p.kind === 'group').reduce((n, p) => n + (p.count ?? 1), 0);
  const users = c.filter((p) => p.kind === 'user' || p.kind === 'servicePrincipal').reduce((n, p) => n + (p.count ?? 1), 0);
  const parts: string[] = [];
  if (groups) parts.push(`${groups} group${groups === 1 ? '' : 's'}`);
  if (users) parts.push(`${users} user${users === 1 ? '' : 's'}`);
  if (c.some((p) => p.kind === 'unknown')) parts.push('unknown');
  if (parts.length === 0 && c.some((p) => p.kind === 'owner')) return 'Owner only';
  return parts.join(', ') || 'Unknown';
}

const KIND_SHORT: Record<ResourceKind, string> = {
  keyVault: 'Key Vault', graphPermission: 'Graph', azureScope: 'Azure', connectorData: 'Connector', mcpServer: 'MCP', dataSource: 'Data', unknown: 'Unknown',
};

/** e.g. "Key Vault ×2, Mail.ReadWrite, Azure ×1". */
export function reachSummary(view: AgentView, max = 3): string {
  if (view.paths.length === 0) return view.credentials.some((c) => c.credential.kind === 'unknown') ? 'Unknown' : 'Nothing found';
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  const graphPerms: string[] = [];
  for (const p of view.paths) {
    if (seen.has(p.resource.id)) continue;
    seen.add(p.resource.id);
    if (p.resource.kind === 'graphPermission' && p.resource.privilege !== 'low') { graphPerms.push(p.access.role ?? p.resource.label); continue; }
    const k = p.resource.secrets && p.resource.kind !== 'keyVault' ? 'Secrets' : KIND_SHORT[p.resource.kind];
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const order = ['Key Vault', 'Secrets', 'Azure', 'MCP', 'Connector', 'Data', 'Graph', 'Unknown'];
  const parts = [
    ...[...counts.entries()].filter(([k]) => k === 'Key Vault' || k === 'Secrets').map(([k, n]) => `${k} ×${n}`),
    ...graphPerms,
    ...[...counts.entries()].filter(([k]) => k !== 'Key Vault' && k !== 'Secrets').sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([k, n]) => `${k} ×${n}`),
  ];
  return parts.length > max ? `${parts.slice(0, max).join(', ')} +${parts.length - max}` : parts.join(', ');
}

const WHO: Record<AgentScore['exposure'], string> = {
  public: 'Anyone, without signing in, can chat with this agent.',
  tenant: 'Any employee can chat with this agent.',
  groups: 'Specific people or groups can chat with this agent.',
  owner: 'Only its owner can chat with this agent.',
  unknown: "We couldn't tell who can chat with this agent.",
};

export function plainSummary(view: AgentView, s: AgentScore): string {
  const parts = [WHO[s.exposure]];
  const itself = view.credentials.filter((c) => credentialMode(c.credential.kind) === 'itself' && c.reach.length > 0);
  const user = view.credentials.filter((c) => c.credential.kind === 'endUser' && c.reach.length > 0);
  const unknown = view.credentials.filter((c) => c.credential.kind === 'unknown');
  if (itself.length) {
    const kinds = [...new Set(itself.map((c) => RUNS_ON[c.credential.kind]))];
    const list = kinds.length === 1 ? kinds[0] : `${kinds.slice(0, -1).join(', ')} and ${kinds[kinds.length - 1]}`;
    parts.push(`It runs on ${list}${user.length ? ', and acts as the user for some connections' : ''}.`);
  } else if (user.length) {
    parts.push("It acts as the person chatting, so it can't exceed their own access.");
  }
  if (unknown.length) parts.push(`${unknown.length} connection${unknown.length === 1 ? ' uses' : 's use'} a credential we couldn't identify.`);
  const vaults = new Set(view.paths.filter((p) => p.resource.kind === 'keyVault').map((p) => p.resource.id)).size;
  const viaItself = view.paths.filter((p) => credentialMode(p.credential.kind) !== 'user');
  if (vaults) parts.push(`It can read secrets from ${vaults} Key Vault${vaults === 1 ? '' : 's'}.`);
  else if (s.touchesSecrets) parts.push('It has a path to secrets.');
  const crit = new Set(viaItself.filter((p) => p.resource.privilege === 'critical' && p.resource.kind !== 'keyVault').map((p) => p.resource.id)).size;
  if (crit) parts.push(`It holds ${crit} other critical permission${crit === 1 ? '' : 's'} on its own credentials.`);
  if (view.agent.owner === null) parts.push('It has no owner.');
  else if (view.agent.owner === UNKNOWN) parts.push('Its owner is unknown.');
  return parts.join(' ');
}
