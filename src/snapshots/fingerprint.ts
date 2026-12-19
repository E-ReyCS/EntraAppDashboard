/**
 * Per-app baselines for the drift view. A baseline records, for every app, the
 * things worth noticing when they change: credentials, permissions, owners,
 * directory roles, risk band, audience and publisher. Stored only in this browser
 * (IndexedDB) unless the operator exports it.
 */
import type { Band, PermTier, ScoredApp, AppType } from '../types';

export const BASELINE_VERSION = 1;

export interface CredPrint { id: string; kind: 'certificate' | 'secret'; source: 'sp' | 'app'; end: string; name?: string }
export interface PermPrint { resource: string; value: string; type: 'application' | 'delegated'; consent: 'admin' | 'user' }
export interface OwnerPrint { id: string; name: string }
export interface RolePrint { name: string; privileged: boolean }

export interface AppFingerprint {
  appId: string;
  displayName: string;
  appType: AppType;
  accountEnabled: boolean;
  publisherName?: string;
  verifiedPublisher: boolean;
  signInAudience?: string;
  creds: CredPrint[];
  perms: PermPrint[];
  owners: OwnerPrint[];
  roles: RolePrint[];
  risk: number;
  band: Band;
  topTier: PermTier | null;
}

export interface Baseline {
  version: number;
  id: string;
  /** "auto" = saved after a live collection; "manual" = saved by the operator. */
  kind: 'auto' | 'manual';
  label: string;
  asOf: string;
  source: 'live' | 'demo';
  tenantId?: string;
  apps: AppFingerprint[];
}

export const permKey = (p: PermPrint) => `${p.resource}|${p.value}|${p.type}`;

export function fingerprint(a: ScoredApp): AppFingerprint {
  const owners = new Map<string, OwnerPrint>();
  for (const o of [...a.technicalOwners.sp, ...a.technicalOwners.app]) {
    if (!o.deleted) owners.set(o.id, { id: o.id, name: o.displayName || o.userPrincipalName || o.id });
  }
  const perms = new Map<string, PermPrint>();
  for (const p of a.permissions) {
    const pp: PermPrint = { resource: p.resourceName, value: p.value, type: p.type, consent: p.consent };
    perms.set(permKey(pp), pp);
  }
  return {
    appId: a.appId,
    displayName: a.displayName,
    appType: a.appType,
    accountEnabled: a.accountEnabled,
    publisherName: a.publisherName,
    verifiedPublisher: a.verifiedPublisher,
    signInAudience: a.signInAudience,
    creds: a.credentials.map((c) => ({ id: c.id, kind: c.kind, source: c.source, end: c.end, ...(c.displayName ? { name: c.displayName } : {}) })),
    perms: [...perms.values()],
    owners: [...owners.values()],
    roles: a.directoryRoles.map((r) => ({ name: r.roleName, privileged: r.privileged })),
    risk: a.risk.score,
    band: a.risk.band,
    topTier: a.topTier,
  };
}

export function makeBaseline(
  apps: ScoredApp[], asOf: string, source: 'live' | 'demo', opts: { tenantId?: string; kind?: 'auto' | 'manual'; label?: string } = {},
): Baseline {
  const kind = opts.kind ?? 'auto';
  const day = asOf.slice(0, 10);
  return {
    version: BASELINE_VERSION,
    id: kind === 'auto' ? `auto:${source}:${opts.tenantId ?? 'demo'}:${day}` : `manual:${source}:${opts.tenantId ?? 'demo'}:${asOf}`,
    kind,
    label: opts.label?.trim() || (kind === 'auto' ? `Automatic, ${day}` : `Saved ${day}`),
    asOf,
    source,
    tenantId: opts.tenantId,
    apps: apps.map(fingerprint),
  };
}

/** Auto baselines to delete so that at most `keep` remain per tenant (newest kept). Manual ones are never pruned. */
export function autoToPrune(all: Baseline[], tenantId: string | undefined, keep = 12): string[] {
  return all
    .filter((b) => b.kind === 'auto' && b.source === 'live' && b.tenantId === tenantId)
    .sort((a, b) => b.asOf.localeCompare(a.asOf))
    .slice(keep)
    .map((b) => b.id);
}

/**
 * Default comparison point: the newest baseline at least `minDays` older than now,
 * else the oldest one available. Returns undefined when there are none.
 */
export function defaultBaseline(list: Baseline[], now: Date, minDays = 6): Baseline | undefined {
  const sorted = [...list].sort((a, b) => b.asOf.localeCompare(a.asOf));
  const cutoff = now.getTime() - minDays * 86_400_000;
  return sorted.find((b) => new Date(b.asOf).getTime() <= cutoff) ?? sorted[sorted.length - 1];
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isArr = Array.isArray;

/** Validate an imported baseline file. Throws with a readable message when it isn't one. */
export function parseBaseline(text: string): Baseline {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('Not valid JSON.'); }
  const b = raw as Partial<Baseline>;
  if (!b || typeof b !== 'object' || b.version !== BASELINE_VERSION || !isStr(b.asOf) || !isArr(b.apps)) {
    throw new Error('Not a baseline file exported by this dashboard.');
  }
  if (Number.isNaN(new Date(b.asOf).getTime())) throw new Error('Baseline date is not valid.');
  const apps: AppFingerprint[] = [];
  for (const a of b.apps as Partial<AppFingerprint>[]) {
    if (!a || !isStr(a.appId) || !isStr(a.displayName)) continue;
    apps.push({
      appId: a.appId,
      displayName: a.displayName,
      appType: a.appType === 'microsoft' || a.appType === 'internal' || a.appType === 'thirdParty' ? a.appType : 'internal',
      accountEnabled: a.accountEnabled !== false,
      publisherName: isStr(a.publisherName) ? a.publisherName : undefined,
      verifiedPublisher: a.verifiedPublisher === true,
      signInAudience: isStr(a.signInAudience) ? a.signInAudience : undefined,
      creds: isArr(a.creds) ? a.creds.filter((c) => c && isStr(c.id) && isStr(c.end)) : [],
      perms: isArr(a.perms) ? a.perms.filter((p) => p && isStr(p.value) && isStr(p.resource)) : [],
      owners: isArr(a.owners) ? a.owners.filter((o) => o && isStr(o.id)) : [],
      roles: isArr(a.roles) ? a.roles.filter((r) => r && isStr(r.name)) : [],
      risk: typeof a.risk === 'number' ? a.risk : 0,
      band: a.band === 'critical' || a.band === 'high' || a.band === 'medium' ? a.band : 'low',
      topTier: a.topTier ?? null,
    });
  }
  const source = b.source === 'demo' ? 'demo' : 'live';
  return {
    version: BASELINE_VERSION,
    id: `manual:${source}:${isStr(b.tenantId) ? b.tenantId : 'demo'}:${b.asOf}`,
    kind: 'manual',
    label: isStr(b.label) && b.label.trim() ? b.label.trim().slice(0, 80) : `Imported ${b.asOf.slice(0, 10)}`,
    asOf: b.asOf,
    source,
    tenantId: isStr(b.tenantId) ? b.tenantId : undefined,
    apps,
  };
}
