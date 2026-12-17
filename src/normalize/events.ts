import type { GDirectoryAudit, GProvisioningEvent } from '../graph/types';
import type { AuditEvent, AuditKind, ProvisioningEventRec } from '../types';

/** Classify an ApplicationManagement audit activity by its display name. */
export function auditKind(activity: string): AuditKind {
  const a = activity.toLowerCase();
  if (a.includes('owner')) return 'owner';
  if (a.includes('consent') || a.includes('permission grant') || a.includes('app role assignment')) return 'consent';
  if (a.includes('certificates and secrets') || a.includes('credential') || a.includes('keycredential') || a.includes('passwordcredential')) return 'credential';
  if (/^add (application|service principal)$/.test(a)) return 'newApp';
  return 'other';
}

export function normalizeAudits(raw: GDirectoryAudit[]): AuditEvent[] {
  return raw.map((e) => {
    const target = e.targetResources?.find((t) => t.type === 'Application' || t.type === 'ServicePrincipal') ?? e.targetResources?.[0];
    return {
      id: e.id,
      time: e.activityDateTime,
      activity: e.activityDisplayName,
      kind: auditKind(e.activityDisplayName),
      targetName: target?.displayName ?? 'Unknown',
      targetId: target?.id ?? undefined,
      initiatedBy: e.initiatedBy?.user?.userPrincipalName ?? e.initiatedBy?.user?.displayName ?? e.initiatedBy?.app?.displayName ?? 'Unknown',
      result: e.result ?? 'unknown',
    };
  }).sort((a, b) => b.time.localeCompare(a.time));
}

export function normalizeProvisioning(raw: GProvisioningEvent[]): ProvisioningEventRec[] {
  return raw.map((e) => ({
    id: e.id,
    time: e.activityDateTime,
    spId: e.servicePrincipal?.id ?? undefined,
    appName: e.servicePrincipal?.displayName ?? 'Unknown',
    action: e.provisioningAction ?? 'other',
    status: e.provisioningStatusInfo?.status ?? 'unknown',
    error: e.provisioningStatusInfo?.errorInformation?.reason ?? e.provisioningStatusInfo?.errorInformation?.errorCode ?? undefined,
    identity: e.sourceIdentity?.displayName ?? e.targetIdentity?.displayName ?? undefined,
  })).sort((a, b) => b.time.localeCompare(a.time));
}
