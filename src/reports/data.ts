/**
 * Report content as plain tables. Pure functions (no DOM, no export libraries)
 * so they are unit tested and shared by the XLSX, PDF, PPTX and CSV writers.
 */
import type { TierMap } from '../config/defaults';
import { APP_TYPE_LABEL, BAND_LABEL, ssoLabel, TIER_LABEL, triLabel } from '../lib/format';
import {
  activeOwners, allOwners, credentialRows, daysSinceSignIn, governanceGaps, isDeadApp, modernizationItems, ownerCoverage,
  permissionRows, provisioningApps, reviewStatus, signingStatus, staleAction, staleBucket, vendorGroups, type PostureResult,
} from '../scoring';
import type { Snapshot } from '../snapshots/snapshots';
import { UNKNOWN, type AuditEvent, type ScoredApp } from '../types';
import { AUDIT_LABEL } from '../scoring/sections';

export type Cell = string | number | null;
export interface Column { header: string; width?: number }
export interface Sheet { name: string; title: string; columns: Column[]; rows: Cell[][] }

export interface ReportInput {
  apps: ScoredApp[];
  posture: PostureResult | null;
  snapshots: Snapshot[];
  audits: AuditEvent[] | null | undefined;
  tiers: TierMap;
  now: Date;
  source: 'demo' | 'live';
  asOf: string;
}

const d10 = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null);
const unk = (v: string | typeof UNKNOWN | undefined) => (v === undefined || v === UNKNOWN ? 'Unknown' : v);
const signIn = (a: ScoredApp) => (a.lastSignIn === UNKNOWN ? 'Unknown' : a.lastSignIn === null ? 'Never' : d10(a.lastSignIn));
const tier = (a: ScoredApp) => (a.topTier ? TIER_LABEL[a.topTier] : 'None');
const owners = (a: ScoredApp) => activeOwners(a).map((o) => o.displayName).join('; ') || 'None';
const cols = (...h: (string | [string, number])[]): Column[] => h.map((x) => (Array.isArray(x) ? { header: x[0], width: x[1] } : { header: x }));
const byRisk = (a: ScoredApp, b: ScoredApp) => b.risk.score - a.risk.score || b.hygiene.score - a.hygiene.score;

// ---------- Audit export: full inventory ----------

export function inventorySheet({ apps }: ReportInput): Sheet {
  return {
    name: 'Inventory', title: 'Full inventory with scores and findings',
    columns: cols(['App', 32], ['Application ID', 38], 'Type', ['Publisher', 24], 'Verified publisher', 'SSO mode', 'Assignment required', 'Assigned principals',
      'Last sign-in', 'Risk score', 'Risk band', 'Top permission tier', 'Hygiene score', 'Hygiene raw total', ['Technical owners', 30],
      ['Business owner', 24], 'Criticality', 'Internet-facing', 'Documented', 'Last review', ['Risk factors', 50], ['Findings', 70], ['Recommended actions', 80]),
    rows: [...apps].sort(byRisk).map((a) => [
      a.displayName, a.appId, APP_TYPE_LABEL[a.appType], a.publisherName ?? 'Unknown', a.verifiedPublisher ? 'Yes' : 'No', ssoLabel(a.ssoMode),
      a.assignmentRequired ? 'Yes' : 'No', a.assignedPrincipals, signIn(a), a.risk.score, BAND_LABEL[a.risk.band], tier(a), a.hygiene.score, a.hygiene.rawTotal,
      owners(a), unk(a.metadata.businessOwner), unk(a.metadata.criticality), triLabel(a.metadata.internetFacing), triLabel(a.metadata.documented),
      a.metadata.lastReview === UNKNOWN ? 'Unknown' : d10(a.metadata.lastReview),
      a.risk.breakdown.map((l) => `${l.label} (${l.points > 0 ? '+' : ''}${l.points})`).join('; '),
      a.hygiene.findings.map((f) => `${f.title} (+${f.weight})`).join('; '),
      a.hygiene.findings.map((f) => f.recommendation).join('; '),
    ]),
  };
}

// ---------- Operations: one sheet per section's action list ----------

export function credentialSheet({ apps, now }: ReportInput): Sheet {
  const rows = credentialRows(apps, now).filter((r) => r.recommendation !== 'No action needed.').sort((a, b) => a.daysRemaining - b.daysRemaining);
  const status = { expired: 'Expired', expiring30: 'Under 30 days', expiring90: 'Under 90 days', ok: 'OK' } as const;
  return {
    name: 'Credentials', title: 'Credential actions',
    columns: cols(['App', 32], 'Kind', 'Usage', 'Where', 'Expires', 'Days remaining', 'Lifetime (days)', 'Status', ['Recommendation', 70]),
    rows: rows.map((r) => [
      r.app.displayName, r.cred.kind === 'certificate' ? 'Certificate' : 'Secret',
      r.cred.usage === 'samlSigning' ? 'SAML signing' : r.cred.usage === 'clientAuth' ? 'Client auth' : 'Other',
      r.cred.source === 'app' ? 'App registration' : 'Enterprise app', d10(r.cred.end), r.daysRemaining, r.lifetimeDays, status[r.status], r.recommendation,
    ]),
  };
}

export function permissionSheet({ apps, tiers }: ReportInput): Sheet {
  const order = { critical: 0, high: 1, sensitive: 2, other: 3 } as const;
  const rows = permissionRows(apps, tiers, 'high').sort((a, b) => order[a.tier] - order[b.tier] || a.app.displayName.localeCompare(b.app.displayName));
  return {
    name: 'Permissions', title: 'High and Critical permissions to review',
    columns: cols(['App', 32], ['Permission', 32], ['Resource', 26], 'Type', 'Consent', 'Tier', ['Action', 50]),
    rows: rows.map((r) => [
      r.app.displayName, r.grant.value, r.grant.resourceName, r.grant.type === 'application' ? 'Application' : 'Delegated',
      r.grant.consent === 'admin' ? 'Admin (tenant)' : `User${r.grant.userConsentCount ? ` (${r.grant.userConsentCount})` : ''}`,
      TIER_LABEL[r.tier], 'Confirm business need with the owner; remove or replace with a narrower permission.',
    ]),
  };
}

export function staleSheet({ apps, now, tiers }: ReportInput): Sheet {
  const rows = apps
    .map((a) => ({ a, action: staleAction(a, now, tiers), dead: isDeadApp(a), bucket: staleBucket(a, now) }))
    .filter((r) => r.action !== 'Monitor' || r.dead);
  return {
    name: 'Stale', title: 'Stale and unused apps',
    columns: cols(['App', 32], 'Last sign-in', 'Days since sign-in', 'Active owners', 'Assigned principals', 'Top permission tier', 'Assignment required, nobody assigned', ['Action', 34]),
    rows: rows.map(({ a, action, dead }) => {
      const d = daysSinceSignIn(a, now);
      return [a.displayName, signIn(a), d === UNKNOWN ? 'Unknown' : d === null ? 'Never' : d, activeOwners(a).length, a.assignedPrincipals, tier(a), dead ? 'Yes' : 'No', action === 'Monitor' && dead ? 'Assign users or remove' : action];
    }),
  };
}

export function ownershipSheet({ apps, now }: ReportInput): Sheet {
  const label = { none: 'None', allDeparted: 'All departed', single: 'Single', multiple: 'Multiple' } as const;
  const rows = apps.map((a) => ({ a, gaps: governanceGaps(a, now) })).filter((r) => r.gaps.length > 0);
  return {
    name: 'Ownership', title: 'Ownership and governance gaps',
    columns: cols(['App', 32], 'Owner coverage', ['Technical owners', 30], 'Departed owners listed', ['Business owner', 24], 'Review status', 'Documented', ['Gaps', 60]),
    rows: rows.map(({ a, gaps }) => [
      a.displayName, label[ownerCoverage(a)], owners(a), allOwners(a).filter((o) => o.enabled === false || o.deleted).length,
      unk(a.metadata.businessOwner), { current: 'Current', overdue: 'Overdue', unknown: 'Unknown' }[reviewStatus(a, now)], triLabel(a.metadata.documented), gaps.join('; '),
    ]),
  };
}

export function ssoSheet({ apps, now }: ReportInput): Sheet {
  const rows = apps.filter((a) => a.ssoMode === 'saml').map((a) => ({ a, s: signingStatus(a, now) })).filter((r) => r.s.status !== 'ok');
  const label = { missing: 'No active signing cert found', expired: 'Expired', expiring30: 'Under 30 days', expiring90: 'Under 90 days', ok: 'OK' } as const;
  return {
    name: 'SSO Health', title: 'SAML signing certificates needing action',
    columns: cols(['App', 32], ['Status', 26], 'Expires', 'Days remaining', 'Next cert prepared', ['Action', 60]),
    rows: rows.map(({ a, s }) => [
      a.displayName, label[s.status], d10(s.cert?.end), s.daysRemaining ?? null, s.hasNext ? 'Yes' : 'No',
      s.status === 'missing' ? 'Check the SAML configuration in Entra.' : s.hasNext ? 'Share new metadata with the vendor and activate the new cert.' : 'Create a new signing cert, share metadata with the vendor, then activate it.',
    ]),
  };
}

export function provisioningSheet({ apps }: ReportInput): Sheet {
  return {
    name: 'Provisioning', title: 'SCIM provisioning issues',
    columns: cols(['App', 32], 'Job status', 'Failures (7 days)', ['Action', 50]),
    rows: provisioningApps(apps).map((a) => [
      a.displayName, unk(a.provisioning!.status === UNKNOWN ? UNKNOWN : ({ ok: 'OK', quarantine: 'Quarantined', error: 'Error' } as const)[a.provisioning!.status]),
      a.provisioning!.failures7d, a.provisioning!.status === 'quarantine' ? 'Fix the credential or mapping error, then restart the job.' : 'Review provisioning logs for the failing users.',
    ]),
  };
}

export function vendorSheet({ apps, tiers }: ReportInput): Sheet {
  const groups = vendorGroups(apps, tiers).filter((g) => g.priority);
  return {
    name: 'Vendors', title: 'Third-party vendors to review',
    columns: cols(['Vendor', 30], 'Apps', 'Verified', 'Top permission tier', 'Admin consents', 'User consents', 'Highest risk', 'Oldest review', ['Reasons', 60]),
    rows: groups.map((g) => [g.name, g.apps.length, g.verified ? 'Yes' : 'No', g.topTier ? TIER_LABEL[g.topTier] : 'None', g.adminConsents, g.userConsents, g.maxRisk, g.lastReview ? d10(g.lastReview) : 'Unknown', g.reasons.join('; ')]),
  };
}

export function modernizationSheet({ apps }: ReportInput): Sheet {
  return {
    name: 'Modernization', title: 'Apps missing SSO, MFA or CA coverage',
    columns: cols('Priority', ['App', 32], 'Users', 'Gaps', 'Criticality', 'Internet-facing', ['Remediation', 60], 'Hygiene points removed'),
    rows: modernizationItems(apps).map((i) => [i.priority, i.app.displayName, i.users, i.gaps.join(', '), unk(i.app.metadata.criticality), triLabel(i.app.metadata.internetFacing), i.remediation, i.scoreReduction]),
  };
}

export function operationsSheets(input: ReportInput): Sheet[] {
  return [credentialSheet, permissionSheet, staleSheet, ownershipSheet, ssoSheet, provisioningSheet, vendorSheet, modernizationSheet].map((f) => f(input));
}

// ---------- Governance ----------

export function governanceSheets(input: ReportInput): Sheet[] {
  const { apps, now } = input;
  const reviews: Sheet = {
    name: 'Reviews', title: 'Access reviews overdue or unknown',
    columns: cols(['App', 32], ['Business owner', 24], 'Criticality', 'Last review', 'Status'),
    rows: apps.filter((a) => reviewStatus(a, now) !== 'current').map((a) => [
      a.displayName, unk(a.metadata.businessOwner), unk(a.metadata.criticality),
      a.metadata.lastReview === UNKNOWN ? 'Unknown' : d10(a.metadata.lastReview), reviewStatus(a, now) === 'overdue' ? 'Overdue (over 12 months)' : 'Unknown',
    ]),
  };
  const docs: Sheet = {
    name: 'Documentation', title: 'Documentation gaps',
    columns: cols(['App', 32], ['Business owner', 24], ['Technical owners', 30], 'Documented'),
    rows: apps.filter((a) => a.metadata.documented !== true).map((a) => [a.displayName, unk(a.metadata.businessOwner), owners(a), triLabel(a.metadata.documented)]),
  };
  return [ownershipSheet(input), reviews, docs];
}

// ---------- Executive ----------

export interface Kpi { label: string; value: number | string }

export function executiveKpis({ apps, now }: ReportInput): Kpi[] {
  const has = (a: ScoredApp, ...ids: string[]) => a.hygiene.findings.some((f) => ids.includes(f.id));
  return [
    { label: 'Apps in scope', value: apps.length },
    { label: 'High or Critical risk', value: apps.filter((a) => a.risk.band === 'high' || a.risk.band === 'critical').length },
    { label: 'No technical owner', value: apps.filter((a) => activeOwners(a).length === 0).length },
    { label: 'Expired credentials', value: apps.filter((a) => has(a, 'cred.expired')).length },
    { label: 'Expiring within 30 days', value: apps.filter((a) => has(a, 'cred.expiring30')).length },
    { label: 'Stale (90+ days)', value: apps.filter((a) => has(a, 'usage.stale', 'usage.dead')).length },
    { label: 'Missing SSO', value: apps.filter((a) => has(a, 'sso.none')).length },
    { label: 'Reviews overdue or unknown', value: apps.filter((a) => reviewStatus(a, now) !== 'current').length },
  ];
}

export function topRisksSheet({ apps }: ReportInput, n = 10): Sheet {
  return {
    name: 'Top risks', title: `Top ${n} risks`,
    columns: cols(['App', 32], 'Risk', 'Band', 'Top tier', 'Hygiene', ['Main factor', 50]),
    rows: [...apps].sort(byRisk).slice(0, n).map((a) => [
      a.displayName, a.risk.score, BAND_LABEL[a.risk.band], tier(a), a.hygiene.score,
      [...a.risk.breakdown].filter((l) => !l.label.startsWith('Base')).sort((x, y) => y.points - x.points)[0]?.label ?? a.risk.breakdown[0]?.label ?? '',
    ]),
  };
}

export function postureSheet({ posture }: ReportInput): Sheet {
  return {
    name: 'Posture', title: 'Posture score components',
    columns: cols(['Component', 28], 'Pass rate (%)', 'Passing', 'In scope', 'Unknown (counted as failing)', 'Weight (%)'),
    rows: (posture?.components ?? []).map((c) => [c.label, c.passRate === null ? 'n/a' : Math.round(c.passRate * 100), c.pass, c.total, c.unknown, Math.round(c.effectiveWeight)]),
  };
}

export function trendSheet({ snapshots }: ReportInput): Sheet {
  return {
    name: 'Trend', title: snapshots.at(-1)?.source === 'demo' ? 'Posture trend (synthetic demo history)' : 'Posture trend',
    columns: cols('Date', 'Posture score', 'Apps', 'Critical risk', 'High risk', 'Expired credentials', 'Expiring 30 days', 'No active owner', 'Stale'),
    rows: snapshots.map((s) => [d10(s.asOf), s.posture, s.counts.apps, s.counts.critical, s.counts.high, s.counts.expiredCreds, s.counts.expiring30, s.counts.noOwner, s.counts.stale]),
  };
}

export function auditSheet({ audits }: ReportInput): Sheet | null {
  if (!audits) return null;
  return {
    name: 'Audit events', title: 'App-management audit events (last 30 days)',
    columns: cols('Date', 'Kind', ['Activity', 36], ['Target', 32], ['Initiated by', 30], 'Result'),
    rows: audits.map((e) => [e.time.slice(0, 16).replace('T', ' '), AUDIT_LABEL[e.kind], e.activity, e.targetName, e.initiatedBy, e.result]),
  };
}

export function sourceNote({ source, asOf }: ReportInput): string {
  return `${source === 'demo' ? 'Demo data (synthetic)' : 'Live tenant data'} as of ${asOf.slice(0, 16).replace('T', ' ')} UTC. Unknown values count as failing.`;
}
