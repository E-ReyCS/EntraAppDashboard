/**
 * Privilege escalation paths to Tier-0 apps.
 *
 * Whoever can add a secret or certificate to an app can sign in as that app and
 * use every permission it holds. So the owners of a Tier-0 app, the owners of
 * any app that owns it, and admins scoped to it are effectively Tier-0 too.
 *
 * Pure: takes scored apps and role holders, returns paths. Unit tested.
 */
import type { TierMap } from '../config/defaults';
import { DIRECT_TAKEOVER_ROLES, TAKEOVER_APP_PERMISSIONS, TAKEOVER_ROLE_NAMES } from '../config/roles';
import { tierOf } from '../scoring/tiers';
import type { Band, PrincipalKind, RoleHolder, ScoredApp, Tri } from '../types';

export type EdgeKind = 'appOwner' | 'spOwner' | 'scopedRole' | 'tenantRole' | 'appPermission' | 'appRole';

export const EDGE_LABEL: Record<EdgeKind, string> = {
  appOwner: 'owns the app registration of',
  spOwner: 'owns the enterprise app of',
  scopedRole: 'holds an admin role scoped to',
  tenantRole: 'holds a tenant-wide admin role over',
  appPermission: 'holds an application permission over',
  appRole: 'holds an admin directory role over',
};

export interface PathPrincipal {
  id: string;
  name: string;
  upn?: string;
  kind: PrincipalKind;
  enabled: Tri;
  deleted?: boolean;
  /** Set when the principal is the service principal of an app in the dataset. */
  appId?: string;
}

export interface PathStep {
  from: PathPrincipal;
  via: EdgeKind;
  /** e.g. "Application Administrator (eligible)" or "Application.ReadWrite.All". */
  detail?: string;
  /** true when the step needs one extra action first, such as assigning itself a role. */
  indirect?: boolean;
  toAppId: string;
  toName: string;
}

export interface TakeoverPath {
  id: string;
  targetAppId: string;
  /** First step is the origin; last step lands on the target. */
  steps: PathStep[];
  origin: PathPrincipal;
}

export interface TargetFinding { severity: Band; text: string }

export interface TargetResult {
  app: ScoredApp;
  why: string[];
  /** Paths specific to this app (owners, owner apps, scoped admins). Tenant-wide admins are listed once, separately. */
  paths: TakeoverPath[];
  people: PathPrincipal[];
  /** People on these paths who hold no tenant-wide takeover role. */
  nonAdminPeople: PathPrincipal[];
  ownerApps: number;
  findings: TargetFinding[];
  severity: Band;
}

export interface TenantController {
  principal: PathPrincipal;
  via: EdgeKind;
  detail: string;
  indirect: boolean;
  /** Paths to this controller (when it is an app): its owners and their owner apps. */
  paths: TakeoverPath[];
}

export interface EscalationResult {
  targets: TargetResult[];
  tenantWide: TenantController[];
  /** false when role holders could not be read (only app-held roles are known). */
  roleDataAvailable: boolean;
}

export interface EscalationOptions {
  /** Treat apps with High-tier application permissions as targets too. */
  includeHigh?: boolean;
  /** Maximum steps in a path (owner chains). Default 3. */
  maxDepth?: number;
}

const BAND_ORDER: Band[] = ['low', 'medium', 'high', 'critical'];
const worse = (a: Band, b: Band) => (BAND_ORDER.indexOf(a) >= BAND_ORDER.indexOf(b) ? a : b);

/** Why an app is a target, or [] when it isn't. */
export function targetReasons(app: ScoredApp, tiers: TierMap, includeHigh = false): string[] {
  const out: string[] = [];
  for (const p of app.permissions) {
    if (p.type !== 'application') continue;
    const t = tierOf(p.value, tiers);
    if (t === 'critical' || (includeHigh && t === 'high')) out.push(`${p.value} (application)`);
  }
  for (const r of app.directoryRoles) if (r.privileged) out.push(`${r.roleName} (directory role)`);
  return out;
}

function appPrincipal(app: ScoredApp): PathPrincipal {
  return { id: app.spId ?? app.appId, name: app.displayName, kind: 'servicePrincipal', enabled: app.accountEnabled, appId: app.appId };
}

export function findEscalationPaths(
  apps: ScoredApp[], roleHolders: RoleHolder[] | null | undefined, tiers: TierMap, opts: EscalationOptions = {},
): EscalationResult {
  const maxDepth = opts.maxDepth ?? 3;
  const byAppId = new Map(apps.map((a) => [a.appId, a]));
  const bySpId = new Map(apps.filter((a) => a.spId).map((a) => [a.spId!, a]));
  const byObjectId = new Map<string, ScoredApp>();
  for (const a of apps) {
    if (a.spId) byObjectId.set(a.spId, a);
    if (a.appObjectId) byObjectId.set(a.appObjectId, a);
  }

  const holders = roleHolders ?? [];
  const holderPrincipal = (h: RoleHolder): PathPrincipal => {
    const app = h.kind === 'servicePrincipal' ? bySpId.get(h.principalId) : undefined;
    return app ? appPrincipal(app) : { id: h.principalId, name: h.displayName, upn: h.userPrincipalName, kind: h.kind, enabled: h.enabled };
  };
  const roleDetail = (h: RoleHolder) => `${h.roleName}${h.assignment === 'eligible' ? ' (PIM eligible)' : ''}`;

  /** App-specific controllers of an app: owners of both objects, and admins scoped to it. */
  const controllersOf = (app: ScoredApp): { p: PathPrincipal; via: EdgeKind; detail?: string; indirect?: boolean }[] => {
    const out: { p: PathPrincipal; via: EdgeKind; detail?: string; indirect?: boolean }[] = [];
    const ownerP = (o: ScoredApp['technicalOwners']['app'][number]): PathPrincipal => {
      const ownerApp = o.kind === 'servicePrincipal' ? bySpId.get(o.id) : undefined;
      return ownerApp ? appPrincipal(ownerApp) : { id: o.id, name: o.displayName, upn: o.userPrincipalName, kind: o.kind ?? 'user', enabled: o.enabled, deleted: o.deleted };
    };
    const seen = new Set<string>();
    for (const o of app.technicalOwners.app) { seen.add(`a:${o.id}`); out.push({ p: ownerP(o), via: 'appOwner' }); }
    for (const o of app.technicalOwners.sp) {
      if (seen.has(`a:${o.id}`)) continue; // same person owns both: one path is enough
      out.push({ p: ownerP(o), via: 'spOwner' });
    }
    for (const h of holders) {
      if (h.scope === '/') continue;
      const scoped = byObjectId.get(h.scope.replace(/^\//, ''));
      if (scoped?.appId !== app.appId) continue;
      out.push({ p: holderPrincipal(h), via: 'scopedRole', detail: roleDetail(h), indirect: !DIRECT_TAKEOVER_ROLES.has(h.roleTemplateId) });
    }
    return out;
  };

  /** Walk owner chains backwards from `start`, recording every path up to maxDepth steps. */
  const walk = (start: ScoredApp, startId: string): TakeoverPath[] => {
    const paths: TakeoverPath[] = [];
    let frontier: { app: ScoredApp; chain: PathStep[]; visited: Set<string> }[] = [{ app: start, chain: [], visited: new Set([start.appId]) }];
    for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
      const next: typeof frontier = [];
      for (const { app, chain, visited } of frontier) {
        for (const c of controllersOf(app)) {
          if (c.p.appId && visited.has(c.p.appId)) continue; // a cycle back into the chain
          const step: PathStep = { from: c.p, via: c.via, detail: c.detail, indirect: c.indirect, toAppId: app.appId, toName: app.displayName };
          const steps = [step, ...chain];
          paths.push({ id: `${startId}:${steps.map((s) => `${s.via}:${s.from.id}`).join('>')}`, targetAppId: start.appId, steps, origin: c.p });
          const ownerApp = c.p.appId ? byAppId.get(c.p.appId) : undefined;
          if (ownerApp && !visited.has(ownerApp.appId)) next.push({ app: ownerApp, chain: steps, visited: new Set([...visited, ownerApp.appId]) });
        }
      }
      frontier = next;
    }
    return paths;
  };

  // Tenant-wide controllers: admins in tenant-wide takeover roles, and apps holding takeover permissions or roles.
  const tenantWide: TenantController[] = [];
  const twIds = new Set<string>();
  for (const h of holders) {
    if (h.scope !== '/') continue;
    const p = holderPrincipal(h);
    const app = p.appId ? byAppId.get(p.appId) : undefined;
    tenantWide.push({ principal: p, via: 'tenantRole', detail: roleDetail(h), indirect: !DIRECT_TAKEOVER_ROLES.has(h.roleTemplateId), paths: app ? walk(app, `tw:${p.id}`) : [] });
    twIds.add(p.id);
  }
  for (const app of apps) {
    const p = appPrincipal(app);
    for (const g of app.permissions) {
      const t = g.type === 'application' ? TAKEOVER_APP_PERMISSIONS[g.value] : undefined;
      if (!t) continue;
      tenantWide.push({ principal: p, via: 'appPermission', detail: `${g.value}: ${t.how}`, indirect: t.mode === 'indirect', paths: walk(app, `tw:${p.id}:${g.value}`) });
      twIds.add(p.id);
    }
    // App-held roles from the app record, when role holder data didn't already list them.
    if (!holders.some((h) => h.principalId === app.spId && h.scope === '/')) {
      for (const r of app.directoryRoles) {
        const mode = TAKEOVER_ROLE_NAMES[r.roleName];
        if (!mode) continue;
        tenantWide.push({ principal: p, via: 'appRole', detail: r.roleName, indirect: mode === 'indirect', paths: walk(app, `tw:${p.id}:${r.roleName}`) });
        twIds.add(p.id);
      }
    }
  }
  const adminIds = new Set(holders.filter((h) => h.scope === '/').map((h) => h.principalId));

  const targets: TargetResult[] = [];
  for (const app of apps) {
    const why = targetReasons(app, tiers, opts.includeHigh);
    if (!why.length) continue;
    const paths = walk(app, app.appId);
    const peopleMap = new Map<string, PathPrincipal>();
    for (const pth of paths) if (pth.origin.kind === 'user') peopleMap.set(pth.origin.id, pth.origin);
    const people = [...peopleMap.values()];
    const nonAdminPeople = people.filter((p) => !adminIds.has(p.id));
    const ownerApps = new Set(paths.filter((p) => p.origin.appId).map((p) => p.origin.appId)).size;

    const findings: TargetFinding[] = [];
    const liveNonAdmins = nonAdminPeople.filter((p) => p.enabled !== false && !p.deleted);
    if (liveNonAdmins.length) {
      findings.push({ severity: 'high', text: `${liveNonAdmins.length} ${liveNonAdmins.length === 1 ? 'person' : 'people'} without an admin role can add a secret to this app and act as it` });
    }
    if (ownerApps) findings.push({ severity: 'high', text: `Owned by ${ownerApps === 1 ? 'another app' : `${ownerApps} other apps`}: whoever controls ${ownerApps === 1 ? 'it' : 'them'} controls this app` });
    const departed = people.filter((p) => p.enabled === false || p.deleted);
    if (departed.length) findings.push({ severity: 'medium', text: `${departed.length} disabled or deleted owner${departed.length === 1 ? '' : 's'} still listed` });
    const groups = paths.filter((p) => p.origin.kind === 'group').length;
    if (groups) findings.push({ severity: 'medium', text: `Reachable through ${groups === 1 ? 'a group' : `${groups} groups`}: every member inherits the path` });
    const scoped = paths.filter((p) => p.steps[0]!.via === 'scopedRole').length;
    if (scoped) findings.push({ severity: 'medium', text: `${scoped} admin role assignment${scoped === 1 ? '' : 's'} scoped to this app` });
    if (twIds.has(appPrincipal(app).id)) findings.push({ severity: 'critical', text: 'This app can itself take over other apps' });

    findings.sort((x, y) => BAND_ORDER.indexOf(y.severity) - BAND_ORDER.indexOf(x.severity));
    const severity = findings.reduce<Band>((s, f) => worse(s, f.severity), 'low');
    targets.push({ app, why, paths, people, nonAdminPeople, ownerApps, findings, severity });
  }

  targets.sort((a, b) =>
    BAND_ORDER.indexOf(b.severity) - BAND_ORDER.indexOf(a.severity)
    || b.nonAdminPeople.length - a.nonAdminPeople.length
    || b.paths.length - a.paths.length
    || a.app.displayName.localeCompare(b.app.displayName));
  tenantWide.sort((a, b) => Number(a.indirect) - Number(b.indirect) || a.principal.name.localeCompare(b.principal.name));
  return { targets, tenantWide, roleDataAvailable: roleHolders !== null && roleHolders !== undefined };
}

/** "Ann Lee → owns the app registration of → Build Bot → owns the enterprise app of → Payroll Sync" */
export function describePath(p: TakeoverPath): string {
  const parts: string[] = [];
  p.steps.forEach((s, i) => {
    if (i === 0) parts.push(`${s.from.name} (${kindLabel(s.from.kind)})`);
    parts.push(`${EDGE_LABEL[s.via]}${s.detail ? ` [${s.detail}]` : ''}`);
    parts.push(s.toName);
  });
  return parts.join(' → ');
}

export function kindLabel(k: PrincipalKind): string {
  return k === 'servicePrincipal' ? 'app' : k === 'other' ? 'object' : k;
}
