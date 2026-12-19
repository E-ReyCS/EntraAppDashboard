/**
 * Evidence for a suspected compromised app: its sign-ins and the audit events
 * that touched it or that it performed. Read-only GETs, AuditLog.Read.All.
 */
import { createRng } from '../demo/rng';
import { GraphError, type GraphClient } from '../graph/client';
import type { ScoredApp } from '../types';

export type SignInKind = 'interactive' | 'nonInteractive' | 'servicePrincipal';

export interface EvidenceSignIn {
  id: string;
  time: string;
  kind: SignInKind;
  user?: string;
  ip?: string;
  location?: string;
  success: boolean;
  error?: string;
  resource?: string;
  clientApp?: string;
  /** Which credential the app used (service principal sign-ins). */
  credentialKeyId?: string;
  credentialThumbprint?: string;
}

export interface EvidenceAudit {
  id: string;
  time: string;
  activity: string;
  category?: string;
  result: string;
  initiatedBy: string;
  /** true when the app itself performed the action. */
  byApp: boolean;
  targets: string;
}

export interface Evidence {
  appId: string;
  appName: string;
  collectedAt: string;
  since: string;
  days: number;
  source: 'live' | 'demo';
  signIns: EvidenceSignIn[];
  audits: EvidenceAudit[];
  /** Sources that failed, with the reason. */
  warnings: string[];
  /** Raw Graph responses, kept for the evidence pack. */
  raw: Record<string, unknown[]>;
}

interface GSignIn {
  id: string;
  createdDateTime: string;
  userPrincipalName?: string | null;
  ipAddress?: string | null;
  location?: { city?: string | null; countryOrRegion?: string | null } | null;
  status?: { errorCode?: number | null; failureReason?: string | null } | null;
  resourceDisplayName?: string | null;
  clientAppUsed?: string | null;
  servicePrincipalCredentialKeyId?: string | null;
  servicePrincipalCredentialThumbprint?: string | null;
}

interface GAudit {
  id: string;
  activityDateTime: string;
  activityDisplayName: string;
  category?: string | null;
  result?: string | null;
  initiatedBy?: { user?: { userPrincipalName?: string | null; displayName?: string | null } | null; app?: { displayName?: string | null; appId?: string | null } | null } | null;
  targetResources?: { id?: string | null; displayName?: string | null; type?: string | null }[];
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isGuid = (s: string | undefined): s is string => !!s && GUID.test(s);

export function toSignIn(g: GSignIn, kind: SignInKind): EvidenceSignIn {
  const code = g.status?.errorCode ?? 0;
  const loc = [g.location?.city, g.location?.countryOrRegion].filter(Boolean).join(', ');
  return {
    id: g.id, time: g.createdDateTime, kind,
    user: g.userPrincipalName ?? undefined,
    ip: g.ipAddress ?? undefined,
    location: loc || undefined,
    success: code === 0,
    error: code ? `${code}${g.status?.failureReason ? `: ${g.status.failureReason}` : ''}` : undefined,
    resource: g.resourceDisplayName ?? undefined,
    clientApp: g.clientAppUsed ?? undefined,
    credentialKeyId: g.servicePrincipalCredentialKeyId ?? undefined,
    credentialThumbprint: g.servicePrincipalCredentialThumbprint ?? undefined,
  };
}

export function toAudit(g: GAudit, appId: string): EvidenceAudit {
  const byApp = (g.initiatedBy?.app?.appId ?? '').toLowerCase() === appId.toLowerCase();
  return {
    id: g.id, time: g.activityDateTime, activity: g.activityDisplayName,
    category: g.category ?? undefined,
    result: g.result ?? 'unknown',
    initiatedBy: g.initiatedBy?.user?.userPrincipalName ?? g.initiatedBy?.user?.displayName ?? g.initiatedBy?.app?.displayName ?? 'Unknown',
    byApp,
    targets: (g.targetResources ?? []).map((t) => `${t.displayName ?? t.id ?? '?'}${t.type ? ` (${t.type})` : ''}`).join('; '),
  };
}

const why = (e: unknown) => (e instanceof GraphError
  ? (e.isForbidden ? `access denied (${e.status}); needs AuditLog.Read.All and a Reports Reader or Security Reader role` : `Graph returned ${e.status}${e.code ? ` (${e.code})` : ''}`)
  : e instanceof Error ? e.message : 'failed');

/** Collect live evidence. Each source is independent: a failure becomes a warning. */
export async function collectEvidence(
  client: GraphClient, app: ScoredApp, days: number, now = new Date(), onStep: (s: string) => void = () => {},
): Promise<Evidence> {
  if (!isGuid(app.appId)) throw new Error('This app has no valid application ID.');
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const warnings: string[] = [];
  const raw: Record<string, unknown[]> = {};
  const signIns: EvidenceSignIn[] = [];
  const max = 5000;
  const base = `appId eq '${app.appId}' and createdDateTime ge ${since}`;

  const sources: { key: string; label: string; kind: SignInKind; url: string }[] = [
    { key: 'signIns.interactive', label: 'Interactive user sign-ins', kind: 'interactive', url: `/v1.0/auditLogs/signIns?$filter=${encodeURIComponent(base)}&$top=999` },
    { key: 'signIns.nonInteractive', label: 'Non-interactive user sign-ins', kind: 'nonInteractive', url: `/beta/auditLogs/signIns?$filter=${encodeURIComponent(`${base} and signInEventTypes/any(t: t eq 'nonInteractiveUser')`)}&$top=999` },
    { key: 'signIns.servicePrincipal', label: 'Service principal sign-ins', kind: 'servicePrincipal', url: `/beta/auditLogs/signIns?$filter=${encodeURIComponent(`${base} and signInEventTypes/any(t: t eq 'servicePrincipal')`)}&$top=999` },
  ];
  for (const s of sources) {
    onStep(s.label);
    try {
      const rows = await client.getAll<GSignIn>(s.url, { maxItems: max });
      raw[s.key] = rows;
      signIns.push(...rows.map((r) => toSignIn(r, s.kind)));
      if (rows.length >= max) warnings.push(`${s.label}: stopped at ${max} rows. Run the runbook's export step for the full set.`);
    } catch (e) { warnings.push(`${s.label}: ${why(e)}.`); }
  }

  onStep('Audit events');
  const auditFilters: { key: string; filter: string }[] = [];
  for (const id of [app.spId, app.appObjectId]) {
    if (isGuid(id)) auditFilters.push({ key: `audits.target.${id}`, filter: `activityDateTime ge ${since} and targetResources/any(t: t/id eq '${id}')` });
  }
  auditFilters.push({ key: 'audits.initiatedByApp', filter: `activityDateTime ge ${since} and initiatedBy/app/appId eq '${app.appId}'` });
  const audits = new Map<string, EvidenceAudit>();
  for (const f of auditFilters) {
    try {
      const rows = await client.getAll<GAudit>(`/v1.0/auditLogs/directoryAudits?$filter=${encodeURIComponent(f.filter)}&$top=999`, { maxItems: max });
      raw[f.key] = rows;
      for (const r of rows) audits.set(r.id, toAudit(r, app.appId));
    } catch (e) { warnings.push(`Audit events (${f.key.replace('audits.', '')}): ${why(e)}.`); }
  }

  return {
    appId: app.appId, appName: app.displayName, collectedAt: now.toISOString(), since, days, source: 'live',
    signIns: signIns.sort((a, b) => b.time.localeCompare(a.time)),
    audits: [...audits.values()].sort((a, b) => b.time.localeCompare(a.time)),
    warnings, raw,
  };
}

// ---- Analysis ---------------------------------------------------------------

export const SUSPICIOUS_ACTIVITY = /credential|certificate|secret|add owner|consent|app role assignment|role member|add member to role|update application|update service principal/i;

export interface EvidenceSummary {
  signIns: Record<SignInKind, number>;
  failures: number;
  ips: { ip: string; count: number; location?: string }[];
  countries: string[];
  /** Credentials used in service principal sign-ins, matched to the app's current credentials. */
  credentialsUsed: { keyId: string; count: number; known: boolean; label: string; lastUsed: string }[];
  suspicious: EvidenceAudit[];
  actionsByApp: number;
  firstSeen?: string;
  lastSeen?: string;
}

export function summarizeEvidence(ev: Evidence, app: ScoredApp): EvidenceSummary {
  const signIns: Record<SignInKind, number> = { interactive: 0, nonInteractive: 0, servicePrincipal: 0 };
  const ips = new Map<string, { count: number; location?: string }>();
  const countries = new Set<string>();
  const creds = new Map<string, { count: number; lastUsed: string }>();
  for (const s of ev.signIns) {
    signIns[s.kind]++;
    if (s.ip) ips.set(s.ip, { count: (ips.get(s.ip)?.count ?? 0) + 1, location: s.location });
    if (s.location) countries.add(s.location.split(', ').pop()!);
    if (s.credentialKeyId) {
      const c = creds.get(s.credentialKeyId);
      creds.set(s.credentialKeyId, { count: (c?.count ?? 0) + 1, lastUsed: c && c.lastUsed > s.time ? c.lastUsed : s.time });
    }
  }
  const known = new Map(app.credentials.map((c) => [c.id.toLowerCase(), c]));
  const times = ev.signIns.map((s) => s.time).sort();
  return {
    signIns,
    failures: ev.signIns.filter((s) => !s.success).length,
    ips: [...ips.entries()].map(([ip, v]) => ({ ip, ...v })).sort((a, b) => b.count - a.count),
    countries: [...countries].sort(),
    credentialsUsed: [...creds.entries()].map(([keyId, v]) => {
      const c = known.get(keyId.toLowerCase());
      return { keyId, ...v, known: !!c, label: c ? `${c.kind === 'secret' ? 'Secret' : 'Certificate'}${c.displayName ? ` "${c.displayName}"` : ''}, expires ${c.end.slice(0, 10)}` : 'Not on the app now (removed, or never listed)' };
    }).sort((a, b) => b.count - a.count),
    suspicious: ev.audits.filter((a) => SUSPICIOUS_ACTIVITY.test(a.activity)),
    actionsByApp: ev.audits.filter((a) => a.byApp).length,
    firstSeen: times[0],
    lastSeen: times[times.length - 1],
  };
}

// ---- Demo -------------------------------------------------------------------

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Synthetic evidence for demo mode: normal traffic plus a rogue secret used from an unusual place. */
export function demoEvidence(app: ScoredApp, days: number, now = new Date()): Evidence {
  const rng = createRng(hash(app.appId));
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000 - rng.int(0, 86_000) * 1000).toISOString();
  const signIns: EvidenceSignIn[] = [];
  const homeIps = ['203.0.113.10', '203.0.113.11', '198.51.100.24'];
  const knownCred = app.credentials.find((c) => c.usage === 'clientAuth');
  const rogueKey = rng.uuid();
  const rogueDay = Math.min(days - 1, rng.int(2, 5));
  const owner = [...app.technicalOwners.app, ...app.technicalOwners.sp].find((o) => o.kind !== 'servicePrincipal');

  const appOnly = app.interactive === false || app.permissions.some((p) => p.type === 'application');
  const n = Math.min(400, days * (appOnly ? 10 : 6));
  for (let i = 0; i < n; i++) {
    const d = rng.next() * days;
    if (appOnly) {
      signIns.push({ id: rng.uuid(), time: at(d), kind: 'servicePrincipal', ip: rng.pick(homeIps), location: 'Seattle, US', success: rng.chance(0.98), resource: 'Microsoft Graph',
        credentialKeyId: knownCred?.id, error: undefined });
    } else {
      signIns.push({ id: rng.uuid(), time: at(d), kind: rng.chance(0.7) ? 'interactive' : 'nonInteractive', user: `user${rng.int(1, 40)}@example.test`, ip: rng.pick(homeIps), location: 'Seattle, US', success: rng.chance(0.95), resource: app.displayName, clientApp: 'Browser' });
    }
  }
  // The suspicious part: a new secret, then app-only sign-ins from elsewhere.
  for (let i = 0; i < 25; i++) {
    signIns.push({ id: rng.uuid(), time: at(rng.next() * rogueDay), kind: 'servicePrincipal', ip: rng.pick(['192.0.2.77', '192.0.2.78']), location: rng.pick(['Unknown, NL', 'Unknown, RO']),
      success: true, resource: 'Microsoft Graph', credentialKeyId: rogueKey });
  }
  for (const s of signIns) if (!s.success) s.error = '7000215: Invalid client secret provided';

  const t = (x: string) => `${app.displayName} (${x})`;
  const audits: EvidenceAudit[] = [
    { id: rng.uuid(), time: at(rogueDay + 0.1), activity: 'Update application – Certificates and secrets management', category: 'ApplicationManagement', result: 'success', initiatedBy: owner?.userPrincipalName ?? 'unknown.user@example.test', byApp: false, targets: t('Application') },
    { id: rng.uuid(), time: at(rogueDay + 0.2), activity: 'Add owner to application', category: 'ApplicationManagement', result: 'success', initiatedBy: owner?.userPrincipalName ?? 'unknown.user@example.test', byApp: false, targets: t('Application') },
    { id: rng.uuid(), time: at(rogueDay - 1), activity: 'Add member to group', category: 'GroupManagement', result: 'success', initiatedBy: app.displayName, byApp: true, targets: 'Finance Admins (Group); ext-contractor@example.test (User)' },
    { id: rng.uuid(), time: at(Math.max(0.5, rogueDay - 2)), activity: 'Update user', category: 'UserManagement', result: 'success', initiatedBy: app.displayName, byApp: true, targets: 'ext-contractor@example.test (User)' },
    { id: rng.uuid(), time: at(days - 1), activity: 'Update service principal', category: 'ApplicationManagement', result: 'success', initiatedBy: 'admin@example.test', byApp: false, targets: t('ServicePrincipal') },
  ];
  return {
    appId: app.appId, appName: app.displayName, collectedAt: now.toISOString(), since, days, source: 'demo',
    signIns: signIns.sort((a, b) => b.time.localeCompare(a.time)),
    audits: audits.sort((a, b) => b.time.localeCompare(a.time)),
    warnings: [], raw: {},
  };
}
