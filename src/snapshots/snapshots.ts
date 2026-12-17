/** Point-in-time summaries for trend charts. Stored in IndexedDB, never sent anywhere. */
import type { ComponentKey, PostureResult } from '../scoring/posture';
import { createRng } from '../demo/rng';
import { activeOwners } from '../scoring/facts';
import type { ScoredApp } from '../types';

export interface Snapshot {
  id: string;
  asOf: string;
  source: 'live' | 'demo';
  tenantId?: string;
  posture: number;
  components: Partial<Record<ComponentKey, number | null>>;
  counts: {
    apps: number;
    critical: number;
    high: number;
    expiredCreds: number;
    expiring30: number;
    noOwner: number;
    stale: number;
  };
}

const has = (a: ScoredApp, ...ids: string[]) => a.hygiene.findings.some((f) => ids.includes(f.id));

export function makeSnapshot(apps: ScoredApp[], posture: PostureResult, asOf: string, source: 'live' | 'demo', tenantId?: string): Snapshot {
  const scope = apps.filter((a) => a.appType !== 'microsoft');
  return {
    id: `${source}:${tenantId ?? 'demo'}:${asOf}`,
    asOf, source, tenantId,
    posture: posture.score,
    components: Object.fromEntries(posture.components.map((c) => [c.key, c.passRate === null ? null : Math.round(c.passRate * 100)])),
    counts: {
      apps: scope.length,
      critical: scope.filter((a) => a.risk.band === 'critical').length,
      high: scope.filter((a) => a.risk.band === 'high').length,
      expiredCreds: scope.filter((a) => has(a, 'cred.expired')).length,
      expiring30: scope.filter((a) => has(a, 'cred.expiring30')).length,
      noOwner: scope.filter((a) => activeOwners(a).length === 0).length,
      stale: scope.filter((a) => has(a, 'usage.stale', 'usage.dead')).length,
    },
  };
}

/**
 * Synthetic weekly history for demo mode only, ending at the current snapshot.
 * Scores drift upward toward today so the trend looks like a remediation program.
 */
export function syntheticHistory(current: Snapshot, weeks = 12): Snapshot[] {
  const rnd = createRng(4242).next;
  const end = new Date(current.asOf).getTime();
  const out: Snapshot[] = [];
  for (let w = weeks - 1; w >= 1; w--) {
    const lag = w / weeks; // 1 = oldest
    const jitter = () => (rnd() - 0.5) * 4;
    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
    const grow = (n: number) => Math.max(0, Math.round(n * (1 + lag * 0.6) + jitter() / 2));
    const asOf = new Date(end - w * 7 * 86_400_000).toISOString();
    out.push({
      id: `demo:demo:${asOf}`,
      asOf, source: 'demo',
      posture: clamp(current.posture - lag * 14 + jitter()),
      components: Object.fromEntries(Object.entries(current.components).map(([k, v]) => [k, v === null || v === undefined ? null : clamp(v - lag * 18 + jitter())])),
      counts: {
        apps: Math.max(0, current.counts.apps - Math.round(lag * 6)),
        critical: grow(current.counts.critical),
        high: grow(current.counts.high),
        expiredCreds: grow(current.counts.expiredCreds),
        expiring30: grow(current.counts.expiring30),
        noOwner: grow(current.counts.noOwner),
        stale: grow(current.counts.stale),
      },
    });
  }
  out.push(current);
  return out;
}

/** Keep the newest snapshot per calendar day, oldest first. */
export function dedupeDaily(snaps: Snapshot[]): Snapshot[] {
  const byDay = new Map<string, Snapshot>();
  for (const s of [...snaps].sort((a, b) => a.asOf.localeCompare(b.asOf))) byDay.set(`${s.tenantId ?? ''}:${s.asOf.slice(0, 10)}`, s);
  return [...byDay.values()].sort((a, b) => a.asOf.localeCompare(b.asOf));
}
