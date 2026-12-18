/** Classify what a resource is worth to an attacker. Rules live in config/agentRisk.ts. */
import { AGENT_PRIVILEGE_RULES as R } from '../config/agentRisk';
import type { Privilege } from './model';

const rx = (list: readonly string[]) => list.map((s) => new RegExp(s, 'i'));
const GRAPH_CRIT = rx(R.graphCritical);
const GRAPH_HIGH = rx(R.graphHigh);

export function graphPermissionPrivilege(value: string): Privilege {
  if (GRAPH_CRIT.some((r) => r.test(value))) return 'critical';
  if (GRAPH_HIGH.some((r) => r.test(value))) return 'high';
  return 'low';
}

export type AzureScopeLevel = 'managementGroup' | 'subscription' | 'resourceGroup' | 'resource';

export function scopeLevel(scope: string): AzureScopeLevel {
  const s = scope.toLowerCase();
  if (s.includes('/providers/microsoft.management/managementgroups/')) return 'managementGroup';
  if (/^\/subscriptions\/[^/]+\/?$/.test(s) || s === '/') return s === '/' ? 'managementGroup' : 'subscription';
  if (/^\/subscriptions\/[^/]+\/resourcegroups\/[^/]+\/?$/.test(s)) return 'resourceGroup';
  return 'resource';
}

export function isSecretRole(roleName: string): boolean {
  return R.azureSecretRoles.some((r) => r.toLowerCase() === roleName.toLowerCase());
}

export function azureRolePrivilege(roleName: string, scope: string): { privilege: Privilege; secrets: boolean } {
  const level = scopeLevel(scope);
  if (isSecretRole(roleName)) return { privilege: 'critical', secrets: true };
  if (R.azureCriticalRoles.some((r) => r.toLowerCase() === roleName.toLowerCase())) {
    // Owner/Contributor on a resource group or subscription can also read vault secrets.
    return { privilege: 'critical', secrets: level !== 'resource' };
  }
  if (/data (owner|contributor)/i.test(roleName)) return { privilege: level === 'resource' ? 'high' : 'critical', secrets: false };
  if (/data reader|reader and data access/i.test(roleName)) return { privilege: level === 'resource' ? 'low' : 'high', secrets: false };
  if (roleName.toLowerCase() === 'reader') return { privilege: 'low', secrets: false };
  return { privilege: level === 'resource' ? 'low' : 'high', secrets: false };
}

export function connectorPrivilege(connectorId: string): { privilege: Privilege; secrets: boolean } {
  const id = connectorId.toLowerCase();
  if (R.connectorSecrets.some((c) => id === c)) return { privilege: 'critical', secrets: true };
  if (R.connectorHigh.some((c) => id === c)) return { privilege: 'high', secrets: false };
  return { privilege: 'unknown', secrets: false };
}

/** Key Vault legacy access policy permissions → privilege. */
export function accessPolicyPrivilege(perms: { secrets?: string[]; keys?: string[]; certificates?: string[] }): Privilege | null {
  const any = (l?: string[]) => (l ?? []).length > 0;
  return any(perms.secrets) || any(perms.keys) || any(perms.certificates) ? 'critical' : null;
}
