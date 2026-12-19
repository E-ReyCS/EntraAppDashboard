/** Compare two baselines and list what changed, worst first. Pure, so it is unit tested. */
import type { TierMap } from '../config/defaults';
import { tierOf, tierRank } from '../scoring/tiers';
import type { AppType, Band, PermTier } from '../types';
import { permKey, type AppFingerprint, type Baseline } from './fingerprint';

export type ChangeKind =
  | 'appAdded' | 'appRemoved' | 'appEnabled' | 'appDisabled'
  | 'credAdded' | 'credRemoved'
  | 'permAdded' | 'permRemoved'
  | 'ownerAdded' | 'ownerRemoved'
  | 'roleAdded' | 'roleRemoved'
  | 'riskUp' | 'riskDown'
  | 'audienceChanged' | 'publisherChanged';

export type ChangeGroup = 'apps' | 'credentials' | 'permissions' | 'owners' | 'roles' | 'risk';

export const CHANGE_GROUP: Record<ChangeKind, ChangeGroup> = {
  appAdded: 'apps', appRemoved: 'apps', appEnabled: 'apps', appDisabled: 'apps', audienceChanged: 'apps', publisherChanged: 'apps',
  credAdded: 'credentials', credRemoved: 'credentials',
  permAdded: 'permissions', permRemoved: 'permissions',
  ownerAdded: 'owners', ownerRemoved: 'owners',
  roleAdded: 'roles', roleRemoved: 'roles',
  riskUp: 'risk', riskDown: 'risk',
};

export const CHANGE_LABEL: Record<ChangeKind, string> = {
  appAdded: 'New app', appRemoved: 'App removed', appEnabled: 'App enabled', appDisabled: 'App disabled',
  credAdded: 'New credential', credRemoved: 'Credential removed',
  permAdded: 'New permission', permRemoved: 'Permission removed',
  ownerAdded: 'New owner', ownerRemoved: 'Owner removed',
  roleAdded: 'New directory role', roleRemoved: 'Directory role removed',
  riskUp: 'Risk went up', riskDown: 'Risk went down',
  audienceChanged: 'Audience changed', publisherChanged: 'Publisher changed',
};

export interface Change {
  id: string;
  kind: ChangeKind;
  severity: Band;
  appId: string;
  appName: string;
  appType: AppType;
  /** false when the app is in the baseline only (removed since). */
  present: boolean;
  detail: string;
  /** Permission tier for permission changes; the app's top tier otherwise. */
  tier: PermTier | null;
}

const BAND_ORDER: Band[] = ['low', 'medium', 'high', 'critical'];
const bandRank = (b: Band) => BAND_ORDER.indexOf(b);

/** Severity of a change that touches an app holding permissions of this tier. */
function byAppTier(t: PermTier | null, floor: Band = 'medium'): Band {
  if (t === 'critical') return 'critical';
  if (t === 'high') return 'high';
  return floor;
}

const PERM_SEVERITY: Record<PermTier, Band> = { critical: 'critical', high: 'high', sensitive: 'medium', other: 'low' };

const isMulti = (aud?: string) => !!aud && aud !== 'AzureADMyOrg';
const fmtDay = (iso: string) => iso.slice(0, 10);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
function credLabel(c: { kind: 'certificate' | 'secret'; name?: string }): string {
  const kind = c.kind === 'secret' ? 'Client secret' : 'Certificate';
  const generic = !c.name || /^client (secret|cert(ificate)?)$|^certificate$/i.test(c.name.trim());
  return generic ? kind : `${kind} "${c.name}"`;
}

export function diffApps(before: AppFingerprint | undefined, after: AppFingerprint | undefined, tiers: TierMap): Change[] {
  const app = (after ?? before)!;
  const out: Change[] = [];
  const add = (kind: ChangeKind, severity: Band, detail: string, key: string, tier: PermTier | null = app.topTier) =>
    out.push({ id: `${app.appId}:${kind}:${key}`, kind, severity, appId: app.appId, appName: app.displayName, appType: app.appType, present: !!after, detail, tier });

  if (!before && after) {
    const n = after.creds.length;
    const parts = [
      after.topTier ? `Highest permission tier ${after.topTier}` : 'No permissions',
      plural(n, 'credential'),
      plural(after.owners.length, 'owner'),
    ];
    const sev = byAppTier(after.topTier, after.perms.length || n ? 'medium' : 'low');
    add('appAdded', sev, parts.join(', '), 'app');
    return out;
  }
  if (before && !after) {
    add('appRemoved', 'low', `Was ${before.band} risk with ${plural(before.perms.length, 'permission')}`, 'app', before.topTier);
    return out;
  }
  const a = before!;
  const b = after!;

  if (a.accountEnabled !== b.accountEnabled) {
    if (b.accountEnabled) add('appEnabled', byAppTier(b.topTier, 'low'), 'Sign-in was turned back on', 'enabled');
    else add('appDisabled', 'low', 'Sign-in was turned off', 'enabled');
  }
  if (isMulti(b.signInAudience) && !isMulti(a.signInAudience)) {
    add('audienceChanged', byAppTier(b.topTier), `Now multi-tenant (${b.signInAudience}), was ${a.signInAudience ?? 'single tenant'}`, 'aud');
  } else if (a.signInAudience !== b.signInAudience && a.signInAudience && b.signInAudience) {
    add('audienceChanged', 'low', `${a.signInAudience} to ${b.signInAudience}`, 'aud');
  }
  if (a.verifiedPublisher && !b.verifiedPublisher) {
    add('publisherChanged', 'medium', `Publisher is no longer verified (${b.publisherName ?? 'unknown publisher'})`, 'pub');
  } else if ((a.publisherName ?? '') !== (b.publisherName ?? '') && a.publisherName && b.publisherName) {
    add('publisherChanged', 'medium', `Publisher changed from ${a.publisherName} to ${b.publisherName}`, 'pub');
  }

  const credsA = new Map(a.creds.map((c) => [c.id, c]));
  const credsB = new Map(b.creds.map((c) => [c.id, c]));
  for (const [id, c] of credsB) {
    if (credsA.has(id)) continue;
    const where = c.source === 'app' ? 'app registration' : 'service principal';
    add('credAdded', byAppTier(b.topTier), `${credLabel(c)} on the ${where}, expires ${fmtDay(c.end)}`, id);
  }
  for (const [id, c] of credsA) {
    if (!credsB.has(id)) add('credRemoved', 'low', `${credLabel(c)} (expired or due ${fmtDay(c.end)})`, id);
  }

  const permsA = new Map(a.perms.map((p) => [permKey(p), p]));
  const permsB = new Map(b.perms.map((p) => [permKey(p), p]));
  for (const [k, p] of permsB) {
    if (permsA.has(k)) continue;
    const t = tierOf(p.value, tiers);
    add('permAdded', PERM_SEVERITY[t], `${p.resource}: ${p.value} (${p.type}, ${p.consent} consent)`, k, t);
  }
  for (const [k, p] of permsA) {
    if (!permsB.has(k)) add('permRemoved', 'low', `${p.resource}: ${p.value} (${p.type})`, k, tierOf(p.value, tiers));
  }

  const ownA = new Map(a.owners.map((o) => [o.id, o]));
  const ownB = new Map(b.owners.map((o) => [o.id, o]));
  for (const [id, o] of ownB) {
    if (!ownA.has(id)) add('ownerAdded', byAppTier(b.topTier), `${o.name} can now manage this app and add credentials`, id);
  }
  for (const [id, o] of ownA) {
    if (!ownB.has(id)) add('ownerRemoved', ownB.size === 0 ? 'medium' : 'low', ownB.size === 0 ? `${o.name} removed; the app now has no owners` : `${o.name} removed`, id);
  }

  const rolesA = new Set(a.roles.map((r) => r.name));
  const rolesB = new Set(b.roles.map((r) => r.name));
  for (const r of b.roles) if (!rolesA.has(r.name)) add('roleAdded', r.privileged ? 'critical' : 'high', `${r.name}${r.privileged ? ' (privileged)' : ''}`, r.name);
  for (const r of a.roles) if (!rolesB.has(r.name)) add('roleRemoved', 'low', r.name, r.name);

  if (bandRank(b.band) > bandRank(a.band)) {
    add('riskUp', bandRank(b.band) >= bandRank('high') ? b.band : 'medium', `${a.band} (${a.risk}) to ${b.band} (${b.risk})`, 'band');
  } else if (bandRank(b.band) < bandRank(a.band)) {
    add('riskDown', 'low', `${a.band} (${a.risk}) to ${b.band} (${b.risk})`, 'band');
  }
  return out;
}

export function diffBaselines(base: Baseline, current: Baseline, tiers: TierMap): Change[] {
  const before = new Map(base.apps.map((a) => [a.appId, a]));
  const after = new Map(current.apps.map((a) => [a.appId, a]));
  const ids = new Set([...before.keys(), ...after.keys()]);
  const out: Change[] = [];
  for (const id of ids) out.push(...diffApps(before.get(id), after.get(id), tiers));
  return out.sort((x, y) =>
    bandRank(y.severity) - bandRank(x.severity)
    || tierRank(y.tier) - tierRank(x.tier)
    || x.appName.localeCompare(y.appName)
    || x.kind.localeCompare(y.kind));
}

export interface DriftSummary {
  newApps: number;
  newCreds: number;
  newHighPerms: number;
  newOwners: number;
  newRoles: number;
  total: number;
  serious: number;
}

export function summarize(changes: Change[]): DriftSummary {
  const n = (k: ChangeKind) => changes.filter((c) => c.kind === k).length;
  return {
    newApps: n('appAdded'),
    newCreds: n('credAdded'),
    newHighPerms: changes.filter((c) => c.kind === 'permAdded' && (c.tier === 'high' || c.tier === 'critical')).length,
    newOwners: n('ownerAdded'),
    newRoles: n('roleAdded'),
    total: changes.length,
    serious: changes.filter((c) => c.severity === 'high' || c.severity === 'critical').length,
  };
}
