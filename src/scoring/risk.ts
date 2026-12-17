import type { ScoringConfig } from '../config/defaults';
import type { AppRecord, Band, PermTier, ScoreLine, SourceAvailability } from '../types';
import { activeOwners, isStale } from './facts';
import { atLeast, tierOf, topTier } from './tiers';

export function bandOf(score: number): Band {
  if (score >= 76) return 'critical';
  if (score >= 51) return 'high';
  if (score >= 26) return 'medium';
  return 'low';
}

export interface RiskResult {
  score: number;
  band: Band;
  breakdown: ScoreLine[];
  topTier: PermTier | null;
}

/**
 * Risk = can it hurt the business (impact x exposure), 0-100.
 * Base comes from the highest permission tier held; modifiers add or subtract.
 */
export function riskScore(
  app: AppRecord,
  cfg: ScoringConfig,
  now: Date,
  avail: SourceAvailability,
): RiskResult {
  const w = cfg.risk;
  const tiers = cfg.tiers;
  const top = topTier(app.permissions, tiers);
  const lines: ScoreLine[] = [];
  const add = (label: string, points: number) => {
    if (points !== 0) lines.push({ label, points });
  };

  if (top === 'critical') add('Base: Critical-tier permission', w.baseCritical);
  else if (top === 'high') add('Base: High-tier permission', w.baseHigh);
  else if (top === 'sensitive') add('Base: Sensitive-tier permission', w.baseSensitive);

  const highTier = app.permissions.filter((p) => atLeast(tierOf(p.value, tiers), 'high'));
  const topGrants = top ? app.permissions.filter((p) => tierOf(p.value, tiers) === top) : [];

  if (atLeast(top, 'sensitive') && topGrants.some((p) => p.type === 'application')) {
    add('Top-tier permission is application type (works with nobody signed in)', w.applicationType);
  }
  if (highTier.some((p) => p.consent === 'admin')) {
    add('Admin consent across the tenant on a High/Critical permission', w.tenantAdminConsent);
  }
  if (app.directoryRoles.length > 0) {
    const privileged = app.directoryRoles.some((r) => r.privileged);
    add(
      privileged ? 'Holds a privileged directory role' : 'Holds a directory role',
      privileged ? w.privilegedDirectoryRole : w.directoryRole,
    );
  }
  if (app.appType === 'thirdParty' && !app.verifiedPublisher) {
    add('Unverified publisher on an external app', w.unverifiedExternal);
  }
  if (highTier.some((p) => p.type === 'delegated' && p.consent === 'user')) {
    add('User-consented High/Critical permission (not admin-reviewed)', w.userConsentHighTier);
  }
  if (!app.assignmentRequired && app.interactive !== false && atLeast(top, 'sensitive')) {
    add('Open to the whole tenant with Sensitive or higher permissions', w.openAssignmentSensitive);
  }
  if (highTier.some((p) => p.type === 'application') && activeOwners(app).length > 0) {
    add('Owner privilege-escalation path (owners can add credentials to a high-privilege app)', w.ownerEscalationPath);
  }

  let sum = lines.reduce((s, l) => s + l.points, 0);

  if (app.directoryRoles.length > 0 && sum < w.directoryRoleFloor) {
    add('Floor: directory role holders are at least Medium-High', w.directoryRoleFloor - sum);
    sum = w.directoryRoleFloor;
  }

  if (avail.signInActivity && isStale(app, now) && sum > 0) {
    const cut = Math.max(w.inactive90, -sum);
    add('No sign-ins in 90+ days (ranks as cleanup)', cut);
    sum += cut;
  }

  const score = Math.max(0, Math.min(100, sum));
  return { score, band: bandOf(score), breakdown: lines, topTier: top };
}
