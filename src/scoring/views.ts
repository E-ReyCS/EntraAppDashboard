/**
 * Pure helpers that turn scored apps into section action lists.
 * Kept here (not in components) so they can be unit tested.
 */
import type { TierMap } from '../config/defaults';
import { daysBetween, daysUntil } from '../lib/dates';
import { portal } from '../lib/portal';
import { UNKNOWN, type Credential, type PermissionGrant, type PermTier, type ScoredApp } from '../types';
import { activeOwners, allOwners, credStatus, daysSinceSignIn, hasBusinessOwner, lastReviewDays, type CredStatus } from './facts';
import { atLeast, tierOf } from './tiers';

// ---------- Credentials ----------

export interface CredentialRow {
  app: ScoredApp;
  cred: Credential;
  daysRemaining: number;
  ageDays: number;
  lifetimeDays: number;
  status: CredStatus;
  recommendation: string;
  link?: string;
}

export function credentialRecommendation(c: Credential, status: CredStatus, lifetimeDays: number, activeCount: number): string {
  const signing = c.usage === 'samlSigning';
  if (status === 'expired') {
    if (signing && c.isActiveSigningCert) return 'Active SAML signing cert has expired: SSO is likely broken. Renew and update the app now.';
    return activeCount > 0 ? 'Remove the expired credential; a newer one exists.' : 'Expired with no replacement: renew if the app is still used, otherwise remove the app.';
  }
  if (status === 'expiring30') return signing ? 'Create a new signing cert, share metadata with the vendor, then activate it.' : 'Rotate now: add a new credential, update the app, remove the old one.';
  if (status === 'expiring90') return 'Plan rotation with the owner.';
  if (c.kind === 'secret' && lifetimeDays > 365) return 'Lifetime over 1 year: replace with a shorter-lived secret or a certificate.';
  if (c.kind === 'secret') return 'Consider a certificate or federated credential instead of a secret.';
  return 'No action needed.';
}

export function credentialRows(apps: ScoredApp[], now: Date): CredentialRow[] {
  const rows: CredentialRow[] = [];
  for (const app of apps) {
    const activeCount = app.credentials.filter((c) => daysUntil(c.end, now) >= 0).length;
    for (const cred of app.credentials) {
      const status = credStatus(cred, now);
      const lifetimeDays = daysBetween(cred.start, new Date(cred.end));
      rows.push({
        app, cred, status, lifetimeDays,
        daysRemaining: daysUntil(cred.end, now),
        ageDays: Math.max(0, daysBetween(cred.start, now)),
        recommendation: credentialRecommendation(cred, status, lifetimeDays, activeCount),
        link: cred.source === 'app' ? portal.appCredentials(app.appId) : app.spId ? portal.enterpriseAppSso(app.spId, app.appId) : undefined,
      });
    }
  }
  return rows;
}

/** Expiry timeline: expired, then the next 12 calendar months. */
export function expiryTimeline(rows: CredentialRow[], now: Date): { label: string; value: number }[] {
  const buckets: { label: string; value: number }[] = [{ label: 'Expired', value: 0 }];
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const keys: string[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    keys.push(`${d.getUTCFullYear()}-${d.getUTCMonth()}`);
    buckets.push({ label: d.toLocaleString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' }), value: 0 });
  }
  for (const r of rows) {
    if (r.daysRemaining < 0) { buckets[0]!.value++; continue; }
    const e = new Date(r.cred.end);
    const idx = keys.indexOf(`${e.getUTCFullYear()}-${e.getUTCMonth()}`);
    if (idx >= 0) buckets[idx + 1]!.value++;
  }
  return buckets;
}

// ---------- Permissions ----------

export interface PermissionRow {
  app: ScoredApp;
  grant: PermissionGrant;
  tier: PermTier;
}

export function permissionRows(apps: ScoredApp[], tiers: TierMap, minTier: PermTier = 'sensitive'): PermissionRow[] {
  const rows: PermissionRow[] = [];
  for (const app of apps) {
    for (const grant of app.permissions) {
      const tier = tierOf(grant.value, tiers);
      if (atLeast(tier, minTier)) rows.push({ app, grant, tier });
    }
  }
  return rows;
}

export type GrantKind = 'application' | 'delegatedAdmin' | 'delegatedUser';
export const GRANT_KINDS: GrantKind[] = ['application', 'delegatedAdmin', 'delegatedUser'];

export function grantKind(g: PermissionGrant): GrantKind {
  if (g.type === 'application') return 'application';
  return g.consent === 'admin' ? 'delegatedAdmin' : 'delegatedUser';
}

export interface HeatRow {
  permission: string;
  tier: PermTier;
  counts: Record<GrantKind, number>;
  total: number;
}

/** Permission x grant kind heatmap: number of apps holding each. */
export function permissionHeatmap(rows: PermissionRow[]): HeatRow[] {
  const map = new Map<string, HeatRow>();
  for (const r of rows) {
    const key = r.grant.value;
    let h = map.get(key);
    if (!h) {
      h = { permission: key, tier: r.tier, counts: { application: 0, delegatedAdmin: 0, delegatedUser: 0 }, total: 0 };
      map.set(key, h);
    }
    h.counts[grantKind(r.grant)]++;
    h.total++;
  }
  const order: PermTier[] = ['critical', 'high', 'sensitive', 'other'];
  return [...map.values()].sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier) || b.total - a.total);
}

// ---------- Stale apps ----------

export const STALE_BUCKETS = [30, 60, 90, 180, 365] as const;

/** Largest bucket the app falls into (days without sign-in), 'never', or null if active/unknown. */
export function staleBucket(app: ScoredApp, now: Date): (typeof STALE_BUCKETS)[number] | 'never' | null {
  const d = daysSinceSignIn(app, now);
  if (d === UNKNOWN) return null;
  if (d === null) return 'never';
  let bucket: (typeof STALE_BUCKETS)[number] | null = null;
  for (const b of STALE_BUCKETS) if (d >= b) bucket = b;
  return bucket;
}

export type StaleAction =
  | 'Remove'
  | 'Business validation required'
  | 'Find an owner, then decide'
  | 'Confirm with owner'
  | 'Monitor';

export function staleAction(app: ScoredApp, now: Date, tiers: TierMap): StaleAction {
  const d = daysSinceSignIn(app, now);
  const days = d === UNKNOWN ? 0 : d === null ? Infinity : d;
  const owners = activeOwners(app).length;
  const sensitive = app.permissions.some((p) => atLeast(tierOf(p.value, tiers), 'sensitive'));
  if (owners === 0 && days >= 180 && app.assignedPrincipals === 0) return 'Remove';
  if (sensitive && days >= 90) return 'Business validation required';
  if (owners === 0 && days >= 90) return 'Find an owner, then decide';
  if (days >= 90) return 'Confirm with owner';
  return 'Monitor';
}

export function isDeadApp(app: ScoredApp): boolean {
  return app.assignmentRequired && app.assignedPrincipals === 0;
}

// ---------- Ownership ----------

export type OwnerCoverage = 'none' | 'allDeparted' | 'single' | 'multiple';

export function ownerCoverage(app: ScoredApp): OwnerCoverage {
  const all = allOwners(app);
  if (all.length === 0) return 'none';
  const active = activeOwners(app).length;
  if (active === 0) return 'allDeparted';
  return active === 1 ? 'single' : 'multiple';
}

export type ReviewStatus = 'current' | 'overdue' | 'unknown';

export function reviewStatus(app: ScoredApp, now: Date): ReviewStatus {
  const r = lastReviewDays(app, now);
  if (r === null) return 'unknown';
  return r <= 365 ? 'current' : 'overdue';
}

export function governanceGaps(app: ScoredApp, now: Date): string[] {
  const gaps: string[] = [];
  const cov = ownerCoverage(app);
  if (cov === 'none') gaps.push('No technical owner');
  if (cov === 'allDeparted') gaps.push('All owners departed');
  if (cov === 'single') gaps.push('Single owner');
  if (allOwners(app).some((o) => o.enabled === false || o.deleted)) gaps.push('Departed owner listed');
  if (!hasBusinessOwner(app)) gaps.push('No business owner');
  const rs = reviewStatus(app, now);
  if (rs !== 'current') gaps.push(rs === 'unknown' ? 'Review date unknown' : 'Review overdue');
  if (app.metadata.documented !== true) gaps.push(app.metadata.documented === UNKNOWN ? 'Documentation unknown' : 'Not documented');
  return gaps;
}
