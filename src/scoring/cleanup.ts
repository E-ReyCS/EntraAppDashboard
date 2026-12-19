/** One ranked cleanup queue: orphaned, unused and expired-credential apps, worst first. */
import type { TierMap } from '../config/defaults';
import { portal } from '../lib/portal';
import { UNKNOWN, type Band, type ScoredApp } from '../types';
import { activeOwners, allOwners, credStatus, daysSinceSignIn } from './facts';
import { isDeadApp, staleAction } from './views';

export type CleanupReason = 'noOwner' | 'departedOwners' | 'stale' | 'neverSignedIn' | 'allCredsExpired' | 'someCredsExpired' | 'dead' | 'disabled';

export const CLEANUP_REASON_LABEL: Record<CleanupReason, string> = {
  noOwner: 'No owner',
  departedOwners: 'All owners departed',
  stale: 'No recent sign-ins',
  neverSignedIn: 'Never signed in',
  allCredsExpired: 'All credentials expired',
  someCredsExpired: 'Expired credentials left behind',
  dead: 'Nobody assigned',
  disabled: 'Disabled but not removed',
};

/** Points per reason; risk band adds on top so risky leftovers rank first. Documented in docs/scoring.md. */
export const CLEANUP_POINTS: Record<CleanupReason, number> = {
  noOwner: 25, departedOwners: 25, stale: 25, neverSignedIn: 30, allCredsExpired: 20, someCredsExpired: 5, dead: 15, disabled: 5,
};
const BAND_POINTS: Record<Band, number> = { critical: 25, high: 15, medium: 5, low: 0 };
/** Reasons that put an app in the queue on their own (the rest only add points). */
const QUALIFYING: CleanupReason[] = ['noOwner', 'departedOwners', 'stale', 'neverSignedIn', 'allCredsExpired', 'dead'];

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export type CleanupPriority = 'P1' | 'P2' | 'P3';

export interface CleanupItem {
  app: ScoredApp;
  reasons: CleanupReason[];
  details: string[];
  points: number;
  priority: CleanupPriority;
  action: string;
  assignee: string;
  days: number | null;
}

export function cleanupQueue(apps: ScoredApp[], now: Date, tiers: TierMap, staleDays = 90): CleanupItem[] {
  const out: CleanupItem[] = [];
  for (const app of apps) {
    if (app.appType === 'microsoft') continue;
    const reasons: CleanupReason[] = [];
    const details: string[] = [];
    const owners = allOwners(app);
    const active = activeOwners(app);
    if (owners.length === 0) { reasons.push('noOwner'); details.push('No technical owners on the app registration or enterprise app.'); }
    else if (active.length === 0) { reasons.push('departedOwners'); details.push(`Every owner is disabled or deleted: ${owners.map((o) => o.displayName).join(', ')}.`); }

    const d = daysSinceSignIn(app, now);
    if (d === null) { reasons.push('neverSignedIn'); details.push('No sign-in has ever been recorded.'); }
    else if (d !== UNKNOWN && d >= staleDays) { reasons.push('stale'); details.push(`Last sign-in ${d} days ago.`); }

    const creds = app.credentials;
    const expired = creds.filter((c) => credStatus(c, now) === 'expired');
    if (creds.length && expired.length === creds.length) { reasons.push('allCredsExpired'); details.push(creds.length === 1 ? 'Its only credential has expired.' : `All ${creds.length} credentials have expired.`); }
    else if (expired.length) { reasons.push('someCredsExpired'); details.push(`${expired.length} expired credential${expired.length === 1 ? '' : 's'} still listed.`); }

    if (isDeadApp(app)) { reasons.push('dead'); details.push('User assignment is required but nobody is assigned.'); }
    if (!app.accountEnabled) { reasons.push('disabled'); details.push('Sign-in is disabled.'); }

    if (!reasons.some((r) => QUALIFYING.includes(r))) continue;
    const points = reasons.reduce((s, r) => s + CLEANUP_POINTS[r], 0) + BAND_POINTS[app.risk.band];
    const priority: CleanupPriority = points >= 60 ? 'P1' : points >= 35 ? 'P2' : 'P3';
    const stale = reasons.includes('stale') || reasons.includes('neverSignedIn');
    const orphan = reasons.includes('noOwner') || reasons.includes('departedOwners');
    const action = stale ? staleAction(app, now, tiers)
      : orphan ? 'Find an owner'
      : reasons.includes('dead') ? 'Assign users or remove'
      : 'Remove expired credentials';
    const biz = app.metadata.businessOwner;
    const assignee = active[0]?.userPrincipalName ?? active[0]?.displayName ?? (biz !== UNKNOWN && biz ? biz : '');
    out.push({ app, reasons, details, points, priority, action, assignee, days: d === UNKNOWN ? null : d });
  }
  return out.sort((a, b) => b.points - a.points || b.app.risk.score - a.app.risk.score || a.app.displayName.localeCompare(b.app.displayName));
}

/** Rows for a ticketing import (Jira, ServiceNow, Azure Boards all accept CSV with these columns). */
export function cleanupTickets(items: CleanupItem[]): string[][] {
  const rows = [['Summary', 'Priority', 'Assignee', 'Description', 'Application ID', 'Labels', 'Link']];
  for (const i of items) {
    const a = i.app;
    const link = a.appObjectId ? portal.appRegistration(a.appId) : a.spId ? portal.enterpriseApp(a.spId, a.appId) : '';
    const description = [
      `App: ${a.displayName} (${a.appId})`,
      `Suggested action: ${i.action}`,
      'Why it is in the queue:',
      ...i.details.map((d) => `- ${d}`),
      `Risk: ${a.risk.band} (${a.risk.score}). Highest permission tier: ${a.topTier ?? 'none'}. ${plural(a.permissions.length, 'permission')}, ${plural(a.credentials.length, 'credential')}.`,
      `Owners: ${allOwners(a).map((o) => `${o.displayName}${o.enabled === false || o.deleted ? ' (departed)' : ''}`).join(', ') || 'none'}`,
    ].join('\n');
    rows.push([
      `[App cleanup] ${a.displayName}: ${i.reasons.map((r) => CLEANUP_REASON_LABEL[r].toLowerCase()).join(', ')}`,
      i.priority, i.assignee, description, a.appId,
      ['entra-app-cleanup', ...i.reasons].join(' '), link,
    ]);
  }
  return rows;
}
