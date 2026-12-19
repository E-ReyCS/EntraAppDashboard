/**
 * Demo mode only: a synthetic baseline from "7 days ago", made by undoing a few
 * changes on the current demo data so the drift page has something to show.
 */
import type { TierMap } from '../config/defaults';
import { createRng } from '../demo/rng';
import { atLeast, tierOf } from '../scoring/tiers';
import type { Band } from '../types';
import type { AppFingerprint, Baseline } from './fingerprint';

const LOWER: Record<Band, Band> = { critical: 'high', high: 'medium', medium: 'low', low: 'low' };

export function demoBaseline(current: Baseline, tiers: TierMap): Baseline {
  const rng = createRng(777);
  const asOf = new Date(new Date(current.asOf).getTime() - 7 * 86_400_000).toISOString();
  const apps: AppFingerprint[] = structuredClone(current.apps).sort((a, b) => a.appId.localeCompare(b.appId));
  const governed = apps.filter((a) => a.appType !== 'microsoft');
  const used = new Set<string>();
  const take = (pool: AppFingerprint[], n: number) => {
    const picked = rng.sample(pool.filter((a) => !used.has(a.appId)), n);
    picked.forEach((a) => used.add(a.appId));
    return picked;
  };

  // Apps that are new since the baseline: drop them from the baseline. Prefer risky ones.
  const risky = governed.filter((a) => a.topTier === 'critical' || a.topTier === 'high');
  const removed = new Set([...take(risky, 2), ...take(governed, 2)].map((a) => a.appId));

  // New credentials: hide the newest credential from the baseline.
  for (const a of take(governed.filter((x) => x.creds.length > 0 && (x.topTier === 'critical' || x.topTier === 'high')), 2)
    .concat(take(governed.filter((x) => x.creds.length > 0), 3))) {
    const newest = [...a.creds].sort((x, y) => y.end.localeCompare(x.end))[0]!;
    a.creds = a.creds.filter((c) => c.id !== newest.id);
  }
  // New high-risk permissions.
  const isRisky = (v: string) => atLeast(tierOf(v, tiers), 'high');
  for (const a of take(risky.filter((x) => x.perms.length > 1 && x.perms.some((p) => isRisky(p.value))), 3)) {
    const drop = a.perms.find((p) => isRisky(p.value))!;
    a.perms = a.perms.filter((p) => p !== drop);
  }
  // New owners.
  for (const a of take(governed.filter((x) => x.owners.length > 1), 3)) {
    a.owners = a.owners.slice(1);
  }
  // Risk went up.
  for (const a of take(governed.filter((x) => x.band !== 'low'), 3)) {
    a.band = LOWER[a.band];
    a.risk = Math.max(0, a.risk - 20);
  }
  // Removed credentials: an old secret that has since been deleted.
  for (const a of take(governed, 2)) {
    a.creds = [...a.creds, { id: `demo-old-${a.appId}`, kind: 'secret', source: 'app', end: asOf, name: 'old-secret' }];
  }
  // One app went multi-tenant.
  for (const a of take(governed.filter((x) => x.signInAudience && x.signInAudience !== 'AzureADMyOrg'), 1)) {
    a.signInAudience = 'AzureADMyOrg';
  }
  // Apps deleted since the baseline.
  const gone: AppFingerprint[] = [
    { appId: 'demo-gone-1', displayName: 'Legacy Expense Sync', appType: 'internal', accountEnabled: true, verifiedPublisher: false, creds: [], perms: [{ resource: 'Microsoft Graph', value: 'User.Read.All', type: 'application', consent: 'admin' }], owners: [], roles: [], risk: 35, band: 'medium', topTier: 'high' },
    { appId: 'demo-gone-2', displayName: 'Old Survey Tool', appType: 'thirdParty', accountEnabled: true, verifiedPublisher: false, publisherName: 'SurveyCo', creds: [], perms: [], owners: [], roles: [], risk: 10, band: 'low', topTier: null },
  ];

  return {
    ...current,
    id: 'demo:baseline',
    kind: 'manual',
    label: 'Demo baseline, 7 days ago',
    asOf,
    apps: [...apps.filter((a) => !removed.has(a.appId)), ...gone],
  };
}
