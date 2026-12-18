/** Azure RBAC role assignments and Key Vault legacy access policies, via Azure Resource Graph. */
import { resourceGraph, type ReadClient } from '../../api/readClient';
import { addEdge, addNode, type AgentGraph, type CredentialNode } from '../model';
import { accessPolicyPrivilege, azureRolePrivilege, scopeLevel } from '../privilege';

export interface RoleAssignmentRow { principalId: string; scope: string; roleName?: string }
export interface AccessPolicyRow { id: string; name: string; rbac?: boolean; objectId: string; secrets?: string[]; keys?: string[]; certificates?: string[] }

const quote = (ids: string[]) => ids.map((i) => `'${i.replace(/[^0-9a-fA-F-]/g, '')}'`).join(', ');

const ROLES_QUERY = (ids: string[]) => `authorizationresources
| where type =~ 'microsoft.authorization/roleassignments'
| extend principalId = tostring(properties.principalId), scope = tostring(properties.scope), roleGuid = tolower(extract('([0-9a-fA-F-]{36})$', 1, tostring(properties.roleDefinitionId)))
| where principalId in~ (${quote(ids)})
| join kind=leftouter (authorizationresources | where type =~ 'microsoft.authorization/roledefinitions' | extend roleGuid = tolower(name), roleName = tostring(properties.roleName) | distinct roleGuid, roleName) on roleGuid
| project principalId, scope, roleName`;

const POLICIES_QUERY = (ids: string[]) => `resources
| where type =~ 'microsoft.keyvault/vaults'
| mv-expand ap = properties.accessPolicies
| extend objectId = tostring(ap.objectId)
| where objectId in~ (${quote(ids)})
| project id, name, rbac = tobool(properties.enableRbacAuthorization), objectId, secrets = ap.permissions.secrets, keys = ap.permissions.keys, certificates = ap.permissions.certificates`;

const SUBS_QUERY = `resourcecontainers | where type =~ 'microsoft.resources/subscriptions' | project subscriptionId, name`;

export function scopeLabel(scope: string, subs: Map<string, string>): { label: string; vault?: string } {
  const parts = scope.split('/');
  const lower = scope.toLowerCase();
  const sub = parts[2] ?? '';
  const subName = subs.get(sub.toLowerCase()) ?? sub;
  const v = lower.match(/\/providers\/microsoft\.keyvault\/vaults\/([^/]+)/);
  if (v) return { label: `Key Vault ${parts[lower.split('/').indexOf('vaults') + 1] ?? v[1]}`, vault: v[1] };
  switch (scopeLevel(scope)) {
    case 'managementGroup': return { label: `Management group ${parts.pop()}` };
    case 'subscription': return { label: `Subscription ${subName}` };
    case 'resourceGroup': return { label: `Resource group ${parts[4]} (${subName})` };
    default: return { label: `${parts[parts.length - 2] ?? 'resource'} ${parts[parts.length - 1]}` };
  }
}

/** Pure: add HAS_ACCESS edges for role assignments and access policies. */
export function applyAzureReach(g: AgentGraph, creds: CredentialNode[], roles: RoleAssignmentRow[], policies: AccessPolicyRow[], subs: Map<string, string>): void {
  const byPrincipal = new Map<string, CredentialNode[]>();
  for (const c of creds) {
    const k = c.principalId!.toLowerCase();
    (byPrincipal.get(k) ?? byPrincipal.set(k, []).get(k)!).push(c);
  }
  for (const r of roles) {
    const roleName = r.roleName || 'Unknown role';
    const { label, vault } = scopeLabel(r.scope, subs);
    const { privilege, secrets } = azureRolePrivilege(roleName, r.scope);
    const level = scopeLevel(r.scope);
    const rid = `res:az:${r.scope.toLowerCase()}`;
    const resLabel = vault ? label : secrets && level !== 'resource' ? `${label} (incl. its Key Vaults)` : label;
    addNode(g, { id: rid, type: 'resource', kind: vault ? 'keyVault' : 'azureScope', label: resLabel, privilege, secrets, source: 'api' });
    // A resource node shared by several roles keeps the highest privilege.
    const n = g.nodes[rid];
    if (n?.type === 'resource') {
      const rank = { low: 0, unknown: 1, high: 2, critical: 3 } as const;
      if (rank[privilege] > rank[n.privilege]) n.privilege = privilege;
      n.secrets = n.secrets || secrets;
    }
    for (const c of byPrincipal.get(r.principalId.toLowerCase()) ?? []) {
      addEdge(g, { type: 'HAS_ACCESS', from: c.id, to: rid, role: roleName, reason: `${roleName} on ${label.replace(/^Key Vault /, '')} via ${c.label}.`, source: 'api' });
    }
  }
  for (const p of policies) {
    if (p.rbac) continue; // access policies are ignored when the vault uses RBAC
    const privilege = accessPolicyPrivilege(p);
    if (!privilege) continue;
    const rid = `res:az:${p.id.toLowerCase()}`;
    addNode(g, { id: rid, type: 'resource', kind: 'keyVault', label: `Key Vault ${p.name}`, privilege, secrets: true, source: 'api' });
    const perms = [p.secrets?.length ? `secrets: ${p.secrets.join(', ')}` : '', p.keys?.length ? `keys: ${p.keys.join(', ')}` : '', p.certificates?.length ? `certificates: ${p.certificates.join(', ')}` : ''].filter(Boolean).join('; ');
    for (const c of byPrincipal.get(p.objectId.toLowerCase()) ?? []) {
      addEdge(g, { type: 'HAS_ACCESS', from: c.id, to: rid, role: 'Access policy', reason: `Legacy access policy on ${p.name} (${perms}) via ${c.label}.`, source: 'api' });
    }
  }
}

export async function azureReach(arm: ReadClient, g: AgentGraph, creds: CredentialNode[]): Promise<void> {
  if (creds.length === 0) return;
  const ids = [...new Set(creds.map((c) => c.principalId!.toLowerCase()))];
  const roles: RoleAssignmentRow[] = [];
  const policies: AccessPolicyRow[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    roles.push(...await resourceGraph<RoleAssignmentRow>(arm, ROLES_QUERY(chunk)));
    policies.push(...await resourceGraph<AccessPolicyRow>(arm, POLICIES_QUERY(chunk)));
  }
  let subs = new Map<string, string>();
  try { subs = new Map((await resourceGraph<{ subscriptionId: string; name: string }>(arm, SUBS_QUERY)).map((s) => [s.subscriptionId.toLowerCase(), s.name])); } catch { /* names are cosmetic */ }
  applyAzureReach(g, creds, roles, policies, subs);
}
