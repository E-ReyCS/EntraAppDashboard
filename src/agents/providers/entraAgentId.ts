/**
 * Entra Agent ID: agent identities in Microsoft Graph v1.0.
 * Docs (checked 2026-12-18): GET /servicePrincipals/microsoft.graph.agentIdentity
 *   https://learn.microsoft.com/graph/api/agentidentity-list?view=graph-rest-1.0
 *   Delegated AgentIdentity.Read.All; least-privileged role Agent ID Administrator
 *   (blueprint owners can read their own without it). Page size max 100.
 *
 * Fallback when listing is denied: read only the identities the platform
 * providers point to, one by one, through /servicePrincipals/{id}
 * (Application.Read.All). Unclaimed identities are then not visible.
 */
import { UNKNOWN } from '../../types';
import { addEdge, addNode, agents, emptyGraph, type AgentGraph, type OwnerRef } from '../model';
import { failure, type AgentProvider } from './types';

export interface GAgentIdentity {
  id: string;
  appId?: string;
  displayName?: string;
  accountEnabled?: boolean;
  agentIdentityBlueprintId?: string;
  createdByAppId?: string;
  createdDateTime?: string;
  owners?: { id: string; displayName?: string; accountEnabled?: boolean; '@odata.type'?: string }[];
}

const SELECT = 'id,appId,displayName,accountEnabled,agentIdentityBlueprintId,createdByAppId,createdDateTime';
const OWNERS = 'owners($select=id,displayName,accountEnabled)';

function ownerOf(i: GAgentIdentity): OwnerRef | null | undefined {
  if (!i.owners) return undefined;
  const o = i.owners[0];
  if (!o) return null;
  return { id: o.id, displayName: o.displayName ?? o.id, active: o.accountEnabled ?? UNKNOWN };
}

/** Enrich platform agents with identity data and add identities nobody claimed. Pure. */
export function applyAgentIdentities(prior: AgentGraph, identities: GAgentIdentity[], listedAll: boolean, signInByAppId: Map<string, string> | null): AgentGraph {
  const g = emptyGraph();
  const byId = new Map(identities.map((i) => [i.id.toLowerCase(), i]));
  const byAppId = new Map(identities.filter((i) => i.appId).map((i) => [i.appId!.toLowerCase(), i]));
  const claimed = new Set<string>();

  for (const a of agents(prior)) {
    const ident = (a.identityId && byId.get(a.identityId.toLowerCase())) || (a.identityAppId && byAppId.get(a.identityAppId.toLowerCase())) || undefined;
    if (!ident) continue;
    claimed.add(ident.id.toLowerCase());
    a.identityId = ident.id;
    a.identityAppId = ident.appId ?? a.identityAppId;
    if (ident.accountEnabled === false) a.enabled = false;
    const owner = ownerOf(ident);
    if (a.owner === UNKNOWN && owner !== undefined) a.owner = owner;
    const si = ident.appId ? signInByAppId?.get(ident.appId) : undefined;
    if (si && (a.lastActivity === UNKNOWN || a.lastActivity === null || a.lastActivity.kind !== 'signIn')) a.lastActivity = { date: si, kind: 'signIn' };
    // Legacy app-based Copilot Studio agents: add the SP as a credential once its object ID is known.
    const cid = `cred:sp:${ident.id}`;
    if (!prior.nodes[cid]) {
      addNode(g, { id: cid, type: 'credential', kind: 'agentIdentity', label: `Agent identity ${ident.displayName ?? a.label}`, principalId: ident.id, source: 'api' });
      addEdge(g, { type: 'RUNS_AS', from: a.id, to: cid, reason: "The agent's own Entra identity. Any Graph or Azure access granted to it is reachable through the agent.", source: 'api' });
    }
  }

  if (listedAll) {
    for (const i of identities) {
      if (claimed.has(i.id.toLowerCase())) continue;
      const id = `agent:entra:${i.id}`;
      const si = i.appId ? signInByAppId?.get(i.appId) : undefined;
      addNode(g, {
        id, type: 'agent', platform: 'other', label: i.displayName ?? i.id, identityId: i.id, identityAppId: i.appId,
        owner: ownerOf(i) === undefined ? UNKNOWN : ownerOf(i)!, authMode: UNKNOWN, enabled: i.accountEnabled ?? UNKNOWN,
        lastActivity: si ? { date: si, kind: 'signIn' } : signInByAppId ? (i.createdDateTime ? { date: i.createdDateTime, kind: 'created' } : UNKNOWN) : UNKNOWN,
        portalUrl: `https://entra.microsoft.com/#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/Overview/objectId/${i.id}`,
        notes: [
          'Entra agent identity not linked to a Copilot Studio or Foundry agent the dashboard could read. Who can call it is unknown.',
          ...(i.createdByAppId ? [`Created by app ${i.createdByAppId}.`] : []),
          ...(i.agentIdentityBlueprintId ? [`Blueprint app ${i.agentIdentityBlueprintId}.`] : []),
        ],
        source: 'api',
      });
      const cid = `cred:sp:${i.id}`;
      addNode(g, { id: cid, type: 'credential', kind: 'agentIdentity', label: `Agent identity ${i.displayName ?? ''}`.trim(), principalId: i.id, source: 'api' });
      addEdge(g, { type: 'RUNS_AS', from: id, to: cid, reason: 'Runs on its own Entra agent identity.', source: 'api' });
    }
  }
  return g;
}

export const entraAgentIdProvider: AgentProvider = {
  id: 'entraAgentId',
  label: 'Entra Agent ID',
  async collect(ctx, prior) {
    const label = this.label;
    ctx.progress('Entra agent identities');
    try {
      const list = await ctx.graph.getAll<GAgentIdentity>(`/v1.0/servicePrincipals/microsoft.graph.agentIdentity?$select=${SELECT}&$expand=${OWNERS}&$top=100`);
      return { graph: applyAgentIdentities(prior, list, true, ctx.signInByAppId), source: { id: this.id, label, status: 'ok', detail: `${list.length} agent identities` }, warnings: [] };
    } catch (e) {
      const f = failure(e, 'Entra agent identities (list)', 'AgentIdentity.Read.All (scope) and the Agent ID Administrator role, or ownership of the blueprint');
      // Fallback: look up only the identities the platforms reported.
      const wanted = agents(prior).filter((a) => a.identityId || a.identityAppId);
      if (wanted.length === 0) return { graph: emptyGraph(), source: { id: this.id, label, ...f }, warnings: [f.detail] };
      const reqs = wanted.map((a, i) => ({
        id: String(i),
        url: a.identityId ? `/servicePrincipals/${a.identityId}?$select=${SELECT.replace(',agentIdentityBlueprintId,createdByAppId', '')}&$expand=${OWNERS}`
          : `/servicePrincipals(appId='${a.identityAppId}')?$select=id,appId,displayName,accountEnabled&$expand=${OWNERS}`,
      }));
      const res = await ctx.graph.batch<GAgentIdentity>(reqs);
      const found = [...res.values()].filter((r) => r.status < 400 && r.body?.id).map((r) => r.body as GAgentIdentity);
      return {
        graph: applyAgentIdentities(prior, found, false, ctx.signInByAppId),
        source: { id: this.id, label, status: 'partial', detail: `Listing denied; looked up ${found.length} of ${wanted.length} linked identities one by one. Agent identities not linked to a platform agent are not shown.` },
        warnings: [f.detail],
      };
    }
  },
};
