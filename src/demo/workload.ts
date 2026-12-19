/**
 * Demo only: consent dates and consent audit events for vendor apps, and
 * workload identity Conditional Access policies. Applied after the main
 * generator so the rest of the demo data is unchanged.
 */
import { addDays } from '../lib/dates';
import type { AppRecord, AuditEvent, WorkloadPolicy } from '../types';
import { createRng } from './rng';

const CONSENTERS = ['jordan.ashby@example.test', 'riley.okafor@example.test', 'casey.lockhart@example.test', 'admin.one@example.test', 'iam.ops@example.test'];

export function demoConsentsAndCa(apps: AppRecord[], now: Date): { apps: AppRecord[]; audits: AuditEvent[]; workloadPolicies: WorkloadPolicy[] } {
  const rng = createRng(9090);
  const out = apps.map((a) => (a.permissions.some((p) => p.type === 'application')
    ? { ...a, permissions: a.permissions.map((p) => (p.type === 'application' ? { ...p, grantedAt: addDays(now, -rng.int(20, 900)).toISOString() } : p)) }
    : a));

  const vendors = out.filter((a) => a.appType === 'thirdParty' && a.spId).sort((a, b) => a.appId.localeCompare(b.appId));
  const audits: AuditEvent[] = rng.sample(vendors, 8).map((a, i) => {
    const user = a.permissions.some((p) => p.consent === 'user');
    return {
      id: `consent-${i}`,
      time: addDays(now, -rng.next() * 29).toISOString(),
      activity: 'Consent to application',
      kind: 'consent',
      targetName: a.displayName,
      targetId: a.spId,
      initiatedBy: user ? rng.pick(CONSENTERS.slice(0, 3)) : rng.pick(CONSENTERS.slice(3)),
      result: 'success',
    };
  });

  // Workload identity CA: one enforced policy on a few privileged apps, one report-only on others.
  const eligible = out.filter((a) => a.appType === 'internal' && a.spId && a.appObjectId && (a.signInAudience ?? 'AzureADMyOrg') === 'AzureADMyOrg'
    && (a.interactive === false || a.permissions.some((p) => p.type === 'application'))).sort((a, b) => a.appId.localeCompare(b.appId));
  const enforced = eligible.filter((a) => a.directoryRoles.length).slice(0, 3).concat(eligible.filter((a) => !a.directoryRoles.length).slice(0, 4));
  const rest = eligible.filter((a) => !enforced.includes(a));
  const reportOnly = rest.slice(0, 5);
  // Two apps are named in a policy but excluded from it, so the "Excluded" state shows too.
  const excluded = rest.slice(5, 7).map((a) => a.spId!);
  const workloadPolicies: WorkloadPolicy[] = [
    { id: 'wl-001', name: 'Workload identities: trusted locations only', state: 'enabled', include: enforced.map((a) => a.spId!), exclude: [], hasFilter: false, controls: ['block'], conditions: ['Locations'] },
    { id: 'wl-002', name: 'Workload identities: block high risk (pilot)', state: 'reportOnly', include: reportOnly.map((a) => a.spId!), exclude: [], hasFilter: false, controls: ['block'], conditions: ['Risk: high'] },
    { id: 'wl-003', name: 'Workload identities: finance automation', state: 'enabled', include: excluded, exclude: excluded, hasFilter: false, controls: ['block'], conditions: ['Locations'] },
  ];
  return { apps: out, audits, workloadPolicies };
}
