import { activeOwners, allOwners, hasBusinessOwner, isStale, worstCredStatus } from '../../scoring';
import { daysUntil } from '../../lib/dates';
import type { ScoredApp } from '../../types';

export interface FilterCtx { now: Date; signInAvailable: boolean }

export interface InventoryFilter {
  id: string;
  label: string;
  test: (a: ScoredApp, ctx: FilterCtx) => boolean;
}

const expiringWithin = (a: ScoredApp, now: Date, days: number) =>
  a.credentials.some((x) => { const d = daysUntil(x.end, now); return d >= 0 && d < days; });

/** Shared by Inventory filter chips and the clickable Overview tiles. */
export const FILTERS: InventoryFilter[] = [
  { id: 'active', label: 'Active', test: (a, c) => c.signInAvailable && !isStale(a, c.now) },
  { id: 'stale', label: 'Stale', test: (a, c) => c.signInAvailable && isStale(a, c.now) },
  { id: 'critical', label: 'Critical', test: (a) => a.risk.band === 'critical' },
  { id: 'highRisk', label: 'High risk', test: (a) => a.risk.band === 'high' || a.risk.band === 'critical' },
  { id: 'thirdParty', label: 'Third-party', test: (a) => a.appType === 'thirdParty' },
  { id: 'internal', label: 'Internal', test: (a) => a.appType === 'internal' },
  { id: 'missingOwner', label: 'Missing owner', test: (a) => a.appType !== 'microsoft' && (activeOwners(a).length === 0 || !hasBusinessOwner(a)) },
  { id: 'noTechOwner', label: 'No technical owner', test: (a) => a.appType !== 'microsoft' && allOwners(a).length === 0 },
  { id: 'noBizOwner', label: 'No business owner', test: (a) => a.appType !== 'microsoft' && !hasBusinessOwner(a) },
  { id: 'expiring', label: 'Expiring creds', test: (a, c) => expiringWithin(a, c.now, 90) },
  { id: 'expiring30', label: 'Expiring < 30d', test: (a, c) => expiringWithin(a, c.now, 30) },
  { id: 'expiring90', label: 'Expiring < 90d', test: (a, c) => expiringWithin(a, c.now, 90) },
  { id: 'expired', label: 'Expired creds', test: (a, c) => worstCredStatus(a, c.now) === 'expired' },
  { id: 'openTenant', label: 'Open to tenant', test: (a) => !a.assignmentRequired && a.interactive !== false && !!a.spId },
  { id: 'openSensitive', label: 'Open + sensitive perms', test: (a) => a.hygiene.findings.some((f) => f.id === 'access.openSensitive') },
  { id: 'adminConsent', label: 'Admin-consented', test: (a) => a.permissions.some((p) => p.consent === 'admin' && p.type === 'delegated') },
  { id: 'criticalPerms', label: 'Critical-tier perms', test: (a) => a.topTier === 'critical' },
  { id: 'scimFail', label: 'SCIM failures (7d)', test: (a) => (a.provisioning?.failures7d ?? 0) > 0 },
];

/** Chips shown in Inventory (the brief's list); the rest are reachable from Overview tiles. */
export const CHIP_IDS = ['active', 'stale', 'critical', 'thirdParty', 'internal', 'missingOwner', 'expiring', 'highRisk', 'openTenant'];

export function filterById(id: string): InventoryFilter | undefined {
  return FILTERS.find((f) => f.id === id);
}

export function countMatching(apps: ScoredApp[], id: string, ctx: FilterCtx): number {
  const f = filterById(id);
  return f ? apps.filter((a) => f.test(a, ctx)).length : 0;
}
