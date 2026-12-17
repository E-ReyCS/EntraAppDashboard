import { daysBetween, daysUntil } from '../lib/dates';
import { UNKNOWN, type AppRecord, type Credential, type Owner } from '../types';

export const STALE_DAYS = 90;

export function allOwners(app: AppRecord): Owner[] {
  const seen = new Map<string, Owner>();
  for (const o of [...app.technicalOwners.sp, ...app.technicalOwners.app]) seen.set(o.id, o);
  return [...seen.values()];
}

export function activeOwners(app: AppRecord): Owner[] {
  return allOwners(app).filter((o) => o.enabled !== false && !o.deleted);
}

export function hasBusinessOwner(app: AppRecord): boolean {
  const b = app.metadata.businessOwner;
  return b !== UNKNOWN && b.trim().length > 0;
}

/** Days since last sign-in. null = never signed in (known). Unknown = no data. */
export function daysSinceSignIn(app: AppRecord, now: Date): number | null | typeof UNKNOWN {
  if (app.lastSignIn === UNKNOWN) return UNKNOWN;
  if (app.lastSignIn === null) return null;
  return daysBetween(app.lastSignIn, now);
}

/** Stale = known to have no sign-ins in the last `days` days. Unknown is not stale. */
export function isStale(app: AppRecord, now: Date, days = STALE_DAYS): boolean {
  const d = daysSinceSignIn(app, now);
  if (d === UNKNOWN) return false;
  return d === null || d >= days;
}

export type CredStatus = 'expired' | 'expiring30' | 'expiring90' | 'ok';

export function credStatus(c: Credential, now: Date): CredStatus {
  const d = daysUntil(c.end, now);
  if (d < 0) return 'expired';
  if (d < 30) return 'expiring30';
  if (d < 90) return 'expiring90';
  return 'ok';
}

const CRED_ORDER: CredStatus[] = ['ok', 'expiring90', 'expiring30', 'expired'];

export function worstCredStatus(app: AppRecord, now: Date): CredStatus | null {
  if (app.credentials.length === 0) return null;
  let worst: CredStatus = 'ok';
  for (const c of app.credentials) {
    const s = credStatus(c, now);
    if (CRED_ORDER.indexOf(s) > CRED_ORDER.indexOf(worst)) worst = s;
  }
  return worst;
}

export function activeCredentials(app: AppRecord, now: Date): Credential[] {
  return app.credentials.filter((c) => daysUntil(c.end, now) >= 0);
}

export function isMicrosoft(app: AppRecord): boolean {
  return app.appType === 'microsoft';
}

export function lastReviewDays(app: AppRecord, now: Date): number | null {
  if (app.metadata.lastReview === UNKNOWN) return null;
  return daysBetween(app.metadata.lastReview, now);
}
