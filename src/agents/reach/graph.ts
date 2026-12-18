/** Graph app permissions and delegated grants held by agent identities / managed identities. */
import type { GraphClient } from '../../graph/client';
import { addEdge, addNode, type AgentGraph, type CredentialNode } from '../model';
import { graphPermissionPrivilege } from '../privilege';

interface AppRoleAssignment { appRoleId: string; resourceId: string; resourceDisplayName?: string }
interface Grant { clientId: string; resourceId: string; scope?: string; consentType?: string }
interface ResourceSp { id: string; displayName?: string; appRoles?: { id: string; value?: string }[] }

export async function graphReach(client: GraphClient, g: AgentGraph, creds: CredentialNode[], warn: (m: string) => void): Promise<void> {
  if (creds.length === 0) return;
  const assignReqs = creds.map((c) => ({ id: c.id, url: `/servicePrincipals/${c.principalId}/appRoleAssignments?$top=999` }));
  const grantReqs = creds.map((c) => ({ id: c.id, url: `/oauth2PermissionGrants?$filter=clientId eq '${c.principalId}'` }));
  const [assign, grants] = await Promise.all([client.batchAll<AppRoleAssignment>(assignReqs), client.batchAll<Grant>(grantReqs)]);
  if ([...assign.errors.values(), ...grants.errors.values()].some((e) => e.isForbidden)) warn('Agent Graph permissions: some lookups were denied. Needs Application.Read.All and Directory.Read.All.');

  const resourceIds = [...new Set([...assign.values.values()].flat().map((a) => a.resourceId))];
  const resp = await client.batch<ResourceSp>(resourceIds.map((id) => ({ id, url: `/servicePrincipals/${id}?$select=id,displayName,appRoles` })));
  const sps = new Map([...resp.values()].filter((r) => r.status < 400 && r.body).map((r) => [r.id, r.body as ResourceSp]));

  for (const c of creds) {
    for (const a of assign.values.get(c.id) ?? []) {
      const sp = sps.get(a.resourceId);
      const value = sp?.appRoles?.find((r) => r.id === a.appRoleId)?.value ?? (a.appRoleId === '00000000-0000-0000-0000-000000000000' ? 'Default access' : a.appRoleId);
      const resName = sp?.displayName ?? a.resourceDisplayName ?? a.resourceId;
      const rid = `res:graph:${a.resourceId}:${value}`;
      addNode(g, { id: rid, type: 'resource', kind: 'graphPermission', label: resName === 'Microsoft Graph' ? value : `${value} (${resName})`, privilege: graphPermissionPrivilege(value), secrets: false, source: 'api' });
      addEdge(g, { type: 'HAS_ACCESS', from: c.id, to: rid, role: value, reason: `${value} application permission on ${resName}, tenant-wide, via ${c.label}.`, source: 'api' });
    }
    // Delegated grants act on behalf of the caller: separate end-user credential.
    const gr = grants.values.get(c.id) ?? [];
    if (gr.length === 0) continue;
    const obo = `cred:obo:${c.principalId}`;
    addNode(g, { id: obo, type: 'credential', kind: 'endUser', label: `On behalf of the caller (${c.label})`, source: 'api' });
    for (const e of g.edges.filter((x) => x.type === 'RUNS_AS' && x.to === c.id)) {
      addEdge(g, { type: 'RUNS_AS', from: e.from, to: obo, reason: 'Delegated Graph permissions: acts as the signed-in caller, limited to their own access.', source: 'api' });
    }
    for (const grant of gr) {
      for (const scope of (grant.scope ?? '').split(' ').filter(Boolean)) {
        const rid = `res:graphdel:${grant.resourceId}:${scope}`;
        addNode(g, { id: rid, type: 'resource', kind: 'graphPermission', label: `${scope} (delegated)`, privilege: graphPermissionPrivilege(scope), secrets: false, source: 'api' });
        addEdge(g, { type: 'HAS_ACCESS', from: obo, to: rid, role: scope, reason: `${scope} delegated permission (${grant.consentType === 'AllPrincipals' ? 'admin consent' : 'user consent'}).`, source: 'api' });
      }
    }
  }
}
