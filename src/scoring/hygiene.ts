import type { ScoringConfig } from '../config/defaults';
import { daysBetween } from '../lib/dates';
import { portal } from '../lib/portal';
import type { AppRecord, Finding, Severity, SourceAvailability } from '../types';
import {
  activeCredentials,
  allOwners,
  hasBusinessOwner,
  isMicrosoft,
  isStale,
  lastReviewDays,
  worstCredStatus,
} from './facts';
import { atLeast, tierOf, topTier } from './tiers';

export const HYGIENE_CAP = 100;

function sev(weight: number): Severity {
  if (weight >= 25) return 'critical';
  if (weight >= 20) return 'high';
  if (weight >= 10) return 'medium';
  return 'low';
}

/**
 * Hygiene / security-debt findings. Each finding is a line item with a weight.
 * Mutually exclusive findings don't stack (only the worst credential expiry
 * counts; open-to-tenant is either the normal or the sensitive weight).
 */
export function hygieneFindings(
  app: AppRecord,
  cfg: ScoringConfig,
  now: Date,
  avail: SourceAvailability,
): Finding[] {
  const w = cfg.hygiene;
  const out: Finding[] = [];
  const spLink = (fn: (s: string, a: string) => string) => (app.spId ? fn(app.spId, app.appId) : undefined);
  const push = (f: Omit<Finding, 'category' | 'severity'> & { severity?: Severity }) => {
    if (f.weight > 0) out.push({ category: 'hygiene', severity: f.severity ?? sev(f.weight), ...f });
  };
  const ms = isMicrosoft(app);
  const top = topTier(app.permissions, cfg.tiers);

  // Ownership (not applicable to Microsoft first-party apps)
  if (!ms) {
    const owners = allOwners(app);
    if (owners.length === 0) {
      push({
        id: 'owner.none', section: 'ownership', weight: w.noTechnicalOwner,
        title: 'No technical owner',
        detail: 'Neither the enterprise app nor the app registration has an owner.',
        recommendation: 'Assign at least two technical owners who can manage the app.',
        portalLink: app.appObjectId ? portal.appOwners(app.appId) : spLink(portal.enterpriseAppProperties),
      });
    } else if (owners.some((o) => o.enabled === false || o.deleted)) {
      push({
        id: 'owner.disabled', section: 'ownership', weight: w.ownerDisabled,
        title: 'Owner has left (disabled or deleted account)',
        detail: owners.filter((o) => o.enabled === false || o.deleted).map((o) => o.displayName).join(', '),
        recommendation: 'Replace departed owners with current staff.',
        portalLink: app.appObjectId ? portal.appOwners(app.appId) : spLink(portal.enterpriseAppProperties),
      });
    }
    if (!hasBusinessOwner(app)) {
      push({
        id: 'owner.noBusiness', section: 'ownership', weight: w.noBusinessOwner,
        title: 'No business owner',
        detail: 'No accountable business owner is recorded (Unknown counts as missing).',
        recommendation: 'Record the accountable business owner in the app metadata.',
      });
    }
  }

  // Access controls (interactive apps only)
  if (app.interactive !== false) {
    if ((app.ssoMode === 'password' || app.ssoMode === 'none') && app.metadata.ssoCapable !== false) {
      push({
        id: 'sso.none', section: 'modernization', weight: w.noSso,
        title: app.ssoMode === 'password' ? 'Password-based SSO' : 'No SSO',
        detail: 'The app supports, or may support, federated SSO but does not use it.',
        recommendation: 'Move to SAML or OIDC single sign-on.',
        portalLink: spLink(portal.enterpriseAppSso),
      });
    }
    if (avail.conditionalAccess) {
      if (app.ca.mfaEnforced !== true) {
        push({
          id: 'ca.noMfa', section: 'modernization', weight: w.noMfa,
          title: 'No MFA via Conditional Access',
          detail: 'No enabled CA policy covering this app requires MFA (report-only policies don\'t count).',
          recommendation: 'Include the app in a CA policy that requires MFA or an authentication strength.',
          portalLink: portal.conditionalAccess(),
        });
      }
      if (app.ca.included !== true || app.ca.excluded === true) {
        push({
          id: 'ca.notCovered', section: 'modernization', weight: w.noCa,
          title: app.ca.excluded === true ? 'Explicitly excluded from Conditional Access' : 'Not covered by Conditional Access',
          detail: 'No enabled CA policy applies to this app.',
          recommendation: 'Cover the app with CA policies; review any exclusions.',
          portalLink: portal.conditionalAccess(),
        });
      }
    }
  }

  // Credentials
  const worst = worstCredStatus(app, now);
  const credLink = app.appObjectId ? portal.appCredentials(app.appId) : spLink(portal.enterpriseAppSso);
  if (worst === 'expired') {
    push({ id: 'cred.expired', section: 'credentials', weight: w.credExpired, title: 'Expired certificate or secret',
      detail: 'At least one credential has expired.', recommendation: 'Remove expired credentials, or renew if still in use.', portalLink: credLink });
  } else if (worst === 'expiring30') {
    push({ id: 'cred.expiring30', section: 'credentials', weight: w.credExpiring30, title: 'Credential expiring in under 30 days',
      detail: 'A credential expires within 30 days.', recommendation: 'Renew now and coordinate the rollover.', portalLink: credLink });
  } else if (worst === 'expiring90') {
    push({ id: 'cred.expiring90', section: 'credentials', weight: w.credExpiring90, title: 'Credential expiring in under 90 days',
      detail: 'A credential expires within 90 days.', recommendation: 'Plan renewal.', portalLink: credLink });
  }
  const secrets = app.credentials.filter((c) => c.kind === 'secret');
  if (secrets.length > 0) {
    push({ id: 'cred.secrets', section: 'credentials', weight: w.usesSecrets, title: 'Uses client secrets instead of certificates',
      detail: `${secrets.length} client secret(s).`, recommendation: 'Prefer certificates or federated credentials.', portalLink: credLink });
  }
  if (secrets.some((c) => daysBetween(c.start, new Date(c.end)) > 365)) {
    push({ id: 'cred.longSecret', section: 'credentials', weight: w.longSecret, title: 'Secret lifetime over 1 year',
      detail: 'A client secret is valid for more than 12 months.', recommendation: 'Use shorter-lived secrets (6-12 months).', portalLink: credLink });
  }
  const active = activeCredentials(app, now);
  if (active.length > 2) {
    push({ id: 'cred.many', section: 'credentials', weight: w.manyCredentials, title: 'More than 2 active credentials',
      detail: `${active.length} active credentials.`, recommendation: 'Remove credentials that are no longer used.', portalLink: credLink });
  }

  // Permissions
  if (app.permissions.some((p) => p.consent === 'admin' && atLeast(tierOf(p.value, cfg.tiers), 'sensitive'))) {
    push({ id: 'perm.adminConsent', section: 'permissions', weight: w.adminConsent, title: 'Admin consent granted',
      detail: 'Tenant-wide admin consent was granted to Sensitive or higher permissions.',
      recommendation: 'Confirm the business need for each admin-consented permission.', portalLink: spLink(portal.enterpriseAppPermissions) });
  }
  if (atLeast(top, 'high')) {
    push({ id: 'perm.highRisk', section: 'permissions', weight: w.highRiskPermission, title: `${top === 'critical' ? 'Critical' : 'High'}-tier permission`,
      detail: app.permissions.filter((p) => atLeast(tierOf(p.value, cfg.tiers), 'high')).map((p) => `${p.value} (${p.type})`).join(', '),
      recommendation: 'Reduce to the least-privileged permission that works.', portalLink: spLink(portal.enterpriseAppPermissions) });
  }

  // Usage
  if (avail.signInActivity && isStale(app, now)) {
    push({ id: 'usage.stale', section: 'stale', weight: w.stale, title: 'No sign-ins in 90+ days',
      detail: app.lastSignIn === null ? 'No recorded sign-ins.' : `Last sign-in ${String(app.lastSignIn).slice(0, 10)}.`,
      recommendation: 'Confirm with the owner whether the app is still needed.', portalLink: spLink(portal.enterpriseApp) });
  }
  if (app.assignmentRequired && app.assignedPrincipals === 0) {
    push({ id: 'usage.dead', section: 'stale', weight: w.deadApp, title: 'Assignment required but nobody assigned',
      detail: 'Nobody can sign in to this app.', recommendation: 'Remove the app, or assign the intended users.', portalLink: spLink(portal.enterpriseAppUsers) });
  }
  if (!app.assignmentRequired && app.interactive !== false && app.spId) {
    const sensitive = atLeast(top, 'sensitive');
    push({ id: sensitive ? 'access.openSensitive' : 'access.open', section: 'inventory',
      weight: sensitive ? w.openToTenantSensitive : w.openToTenant,
      title: sensitive ? 'Open to whole tenant, with sensitive permissions' : 'Open to whole tenant',
      detail: 'User assignment is not required, so any user can sign in.',
      recommendation: 'Turn on "Assignment required" and assign a group.', portalLink: spLink(portal.enterpriseAppProperties) });
  }

  // Governance
  if (!ms) {
    const r = lastReviewDays(app, now);
    if (r === null || r > 365) {
      push({ id: 'gov.noReview', section: 'ownership', weight: w.noReview, title: 'No review in 12 months',
        detail: r === null ? 'No review date recorded (Unknown).' : `Last reviewed ${r} days ago.`,
        recommendation: 'Run an access and permission review with the business owner.' });
    }
  }

  return out;
}

export function hygieneScore(findings: Finding[]): { score: number; rawTotal: number } {
  const rawTotal = findings.reduce((s, f) => s + f.weight, 0);
  return { score: Math.min(HYGIENE_CAP, rawTotal), rawTotal };
}
