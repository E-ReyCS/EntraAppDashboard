/** Pure helpers for SSO Health, Provisioning, Vendors and Modernization. */
import type { TierMap } from '../config/defaults';
import { daysUntil } from '../lib/dates';
import { UNKNOWN, type AuditEvent, type AuditKind, type Credential, type PermTier, type ScoredApp } from '../types';
import { credStatus, type CredStatus } from './facts';
import { atLeast, tierOf, tierRank } from './tiers';

// ---------- SSO ----------

export type SigningStatus = CredStatus | 'missing';

/** Status of the SAML app's active signing cert (matched to preferredTokenSigningKeyThumbprint). */
export function activeSigningCert(app: ScoredApp): Credential | undefined {
  const signing = app.credentials.filter((c) => c.usage === 'samlSigning');
  return signing.find((c) => c.isActiveSigningCert)
    ?? (app.preferredTokenSigningKeyThumbprint
      ? signing.find((c) => c.thumbprint?.toUpperCase() === app.preferredTokenSigningKeyThumbprint?.toUpperCase())
      : undefined);
}

export function signingStatus(app: ScoredApp, now: Date): { status: SigningStatus; cert?: Credential; daysRemaining?: number; hasNext: boolean } {
  const cert = activeSigningCert(app);
  if (!cert) return { status: 'missing', hasNext: false };
  // A newer, not-yet-active signing cert means a rollover is already prepared.
  const hasNext = app.credentials.some((c) => c.usage === 'samlSigning' && c !== cert && new Date(c.end) > new Date(cert.end));
  return { status: credStatus(cert, now), cert, daysRemaining: daysUntil(cert.end, now), hasNext };
}

// ---------- Provisioning ----------

export function provisioningApps(apps: ScoredApp[]): ScoredApp[] {
  return apps.filter((a) => a.provisioning && (a.provisioning.status !== 'ok' || a.provisioning.failures7d > 0));
}

// ---------- Vendors ----------

export interface VendorGroup {
  key: string;
  name: string;
  apps: ScoredApp[];
  verified: boolean;
  topTier: PermTier | null;
  adminConsents: number;
  userConsents: number;
  lastSignIn: string | null | typeof UNKNOWN;
  lastReview: string | null; // oldest review across apps; null = some unknown
  maxRisk: number;
  priority: boolean;
  reasons: string[];
}

export function vendorGroups(apps: ScoredApp[], tiers: TierMap): VendorGroup[] {
  const map = new Map<string, ScoredApp[]>();
  for (const a of apps) {
    if (a.appType !== 'thirdParty') continue;
    const key = a.appOwnerOrganizationId ?? a.publisherName ?? a.displayName;
    map.set(key, [...(map.get(key) ?? []), a]);
  }
  const groups: VendorGroup[] = [];
  for (const [key, list] of map) {
    let top: PermTier | null = null;
    for (const a of list) if (tierRank(a.topTier) > tierRank(top)) top = a.topTier;
    const perms = list.flatMap((a) => a.permissions);
    const signIns = list.map((a) => a.lastSignIn);
    const lastSignIn = signIns.every((s) => s === UNKNOWN) ? UNKNOWN
      : signIns.filter((s): s is string => typeof s === 'string' && s !== UNKNOWN).sort().pop() ?? null;
    const reviews = list.map((a) => a.metadata.lastReview);
    const lastReview = reviews.some((r) => r === UNKNOWN) ? null : (reviews as string[]).sort()[0] ?? null;
    const verified = list.every((a) => a.verifiedPublisher);
    const maxRisk = Math.max(...list.map((a) => a.risk.score));
    const reasons: string[] = [];
    if (tierRank(top) >= tierRank('high')) reasons.push(`${top === 'critical' ? 'Critical' : 'High'}-tier permissions`);
    if (!verified && tierRank(top) >= tierRank('sensitive')) reasons.push('Unverified publisher with sensitive access');
    if (perms.some((p) => p.consent === 'user' && atLeast(tierOf(p.value, tiers), 'sensitive'))) reasons.push('User-consented sensitive scopes');
    if (perms.some((p) => p.type === 'application')) reasons.push('Application permissions');
    if (maxRisk >= 51) reasons.push('High app risk');
    groups.push({
      key,
      name: list[0]!.publisherName ?? list[0]!.displayName,
      apps: list,
      verified,
      topTier: top,
      adminConsents: perms.filter((p) => p.consent === 'admin').length,
      userConsents: perms.filter((p) => p.consent === 'user').length,
      lastSignIn,
      lastReview,
      maxRisk,
      priority: reasons.length > 0,
      reasons,
    });
  }
  return groups.sort((a, b) => Number(b.priority) - Number(a.priority) || b.maxRisk - a.maxRisk || a.name.localeCompare(b.name));
}

// ---------- Modernization ----------

export interface ModernizationItem {
  app: ScoredApp;
  gaps: ('SSO' | 'MFA' | 'CA')[];
  users: number;
  priority: 'P1' | 'P2' | 'P3';
  remediation: string;
  /** Hygiene points removed if every gap is fixed. */
  scoreReduction: number;
}

const CRIT_RANK = { critical: 3, high: 2, medium: 1, low: 0 } as const;

function users(app: ScoredApp): number {
  return app.activeUsers === UNKNOWN ? app.assignedPrincipals : app.activeUsers;
}

/**
 * Apps people actually use that lack SSO, MFA or CA coverage.
 * Ranked by user count, then criticality, then permission tier, then internet-facing.
 */
export function modernizationItems(apps: ScoredApp[]): ModernizationItem[] {
  const items: ModernizationItem[] = [];
  for (const app of apps) {
    if (app.interactive === false || app.appType === 'microsoft') continue;
    if (users(app) <= 0) continue;
    const ids = new Set(app.hygiene.findings.map((f) => f.id));
    const gaps: ModernizationItem['gaps'] = [];
    if (ids.has('sso.none')) gaps.push('SSO');
    if (ids.has('ca.noMfa')) gaps.push('MFA');
    if (ids.has('ca.notCovered')) gaps.push('CA');
    if (gaps.length === 0) continue;
    const scoreReduction = app.hygiene.findings
      .filter((f) => f.id === 'sso.none' || f.id === 'ca.noMfa' || f.id === 'ca.notCovered')
      .reduce((s, f) => s + f.weight, 0);
    const steps: string[] = [];
    if (gaps.includes('SSO')) steps.push(app.ssoMode === 'password' ? 'Replace password SSO with SAML or OIDC' : 'Configure SAML or OIDC SSO');
    if (gaps.includes('CA')) steps.push(app.ca.excluded === true ? 'Remove the CA exclusion' : 'Add the app to a CA policy');
    if (gaps.includes('MFA')) steps.push('Require MFA or an authentication strength');
    const crit = app.metadata.criticality === UNKNOWN ? -1 : CRIT_RANK[app.metadata.criticality];
    // Priority points: reach, business impact, privilege, exposure, breadth of the gap.
    const pts = (users(app) >= 500 ? 2 : users(app) >= 100 ? 1 : 0)
      + (crit >= 2 ? 2 : crit === 1 ? 1 : 0)
      + (tierRank(app.topTier) >= tierRank('high') ? 2 : tierRank(app.topTier) === tierRank('sensitive') ? 1 : 0)
      + (app.metadata.internetFacing === true ? 1 : 0)
      + (gaps.length >= 2 ? 1 : 0);
    const priority = pts >= 4 ? 'P1' : pts >= 2 ? 'P2' : 'P3';
    items.push({ app, gaps, users: users(app), priority, remediation: steps.join('; '), scoreReduction });
  }
  const critOf = (a: ScoredApp) => (a.metadata.criticality === UNKNOWN ? -1 : CRIT_RANK[a.metadata.criticality]);
  const net = (a: ScoredApp) => (a.metadata.internetFacing === true ? 1 : 0);
  return items.sort((x, y) =>
    y.users - x.users
    || critOf(y.app) - critOf(x.app)
    || tierRank(y.app.topTier) - tierRank(x.app.topTier)
    || net(y.app) - net(x.app));
}

// ---------- Audit ----------

export const AUDIT_LABEL: Record<AuditKind, string> = {
  newApp: 'New app',
  consent: 'Consent',
  owner: 'Owner change',
  credential: 'Credential',
  other: 'Other',
};

export function auditCounts(events: AuditEvent[]): Record<AuditKind, number> {
  const c: Record<AuditKind, number> = { newApp: 0, consent: 0, owner: 0, credential: 0, other: 0 };
  for (const e of events) c[e.kind]++;
  return c;
}
