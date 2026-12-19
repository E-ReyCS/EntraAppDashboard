/** Demo only: synthetic Microsoft Graph activity (aggregated) for right-sizing. */
import { MS_GRAPH_APP_ID } from '../config/defaults';
import { addDays } from '../lib/dates';
import type { GraphUsageData, GraphUsageRow } from '../rightsizing/analyze';
import type { AppRecord } from '../types';
import { createRng, type Rng } from './rng';

const G = 'https://graph.microsoft.com/v1.0';

/** Calls an app might make with each permission: [method, path, write?]. Write calls are only sometimes made. */
function callsFor(perm: string, rng: Rng): [string, string][] {
  const id = () => rng.uuid();
  const opt = (p: number, c: [string, string]): [string, string][] => (rng.chance(p) ? [c] : []);
  switch (perm) {
    case 'Mail.Read': return [['GET', `${G}/users/${id()}/messages?$top=50`]];
    case 'Mail.ReadWrite': return [['GET', `${G}/users/${id()}/mailFolders/inbox/messages`], ...opt(0.4, ['PATCH', `${G}/users/${id()}/messages/${id()}`])];
    case 'Mail.Send': return [['POST', `${G}/users/${id()}/sendMail`]];
    case 'Files.Read.All': return [['GET', `${G}/drives/b!${id()}${id()}/items/01ABCDEFGHIJKLMNOPQRSTUV`]];
    case 'Files.ReadWrite.All': return [['GET', `${G}/drives/b!${id()}${id()}/root/children`], ...opt(0.4, ['PUT', `${G}/drives/b!${id()}${id()}/root:/exports/report.csv:/content`])];
    case 'Sites.Read.All': return [['GET', `${G}/sites/contoso.sharepoint.com,${id()},${id()}/lists`]];
    case 'Sites.ReadWrite.All': return [['GET', `${G}/sites/contoso.sharepoint.com,${id()},${id()}/lists/${id()}/items`], ...opt(0.4, ['POST', `${G}/sites/contoso.sharepoint.com,${id()},${id()}/lists/${id()}/items`])];
    case 'Sites.FullControl.All': return [['GET', `${G}/sites/contoso.sharepoint.com,${id()},${id()}`]];
    case 'Calendars.Read': return [['GET', `${G}/users/${id()}/calendarView?startDateTime=2026-12-01`]];
    case 'User.Read.All': return [['GET', `${G}/users?$select=id,displayName,mail`]];
    case 'User.ReadWrite.All': return [['GET', `${G}/users/${id()}`], ...opt(0.4, ['PATCH', `${G}/users/${id()}`])];
    case 'Directory.Read.All': return [['GET', `${G}/users`], ...opt(0.6, ['GET', `${G}/groups/${id()}/members`])];
    case 'Directory.ReadWrite.All': return [['GET', `${G}/users`], ['GET', `${G}/groups`], ...opt(0.3, ['PATCH', `${G}/users/${id()}`])];
    case 'AuditLog.Read.All': return [['GET', `${G}/auditLogs/signIns?$filter=createdDateTime ge 2026-12-01`]];
    case 'Group.Read.All': return [['GET', `${G}/groups?$filter=groupTypes/any(c:c eq 'Unified')`]];
    case 'Group.ReadWrite.All': return [['GET', `${G}/groups/${id()}/members`], ...opt(0.4, ['POST', `${G}/groups/${id()}/members/$ref`])];
    case 'RoleManagement.ReadWrite.Directory': return [['GET', `${G}/roleManagement/directory/roleAssignments`]];
    case 'AppRoleAssignment.ReadWrite.All': return [['GET', `${G}/servicePrincipals/${id()}/appRoleAssignedTo`]];
    case 'Application.ReadWrite.All': return [['GET', `${G}/applications`], ...opt(0.4, ['POST', `${G}/applications/${id()}/addPassword`])];
    case 'Policy.ReadWrite.ConditionalAccess': return [['GET', `${G}/identity/conditionalAccess/policies`]];
    default: return [];
  }
}

export function demoGraphUsage(apps: AppRecord[], now: Date): GraphUsageData {
  const rng = createRng(4242);
  const rows: GraphUsageRow[] = [];
  const push = (appId: string, kind: GraphUsageRow['kind'], [method, path]: [string, string]) =>
    rows.push({ appId, kind, method, path, calls: rng.int(3, 40_000), lastSeen: addDays(now, -rng.int(0, 20)).toISOString() });

  for (const app of [...apps].sort((a, b) => a.appId.localeCompare(b.appId))) {
    if (app.appType === 'microsoft') continue;
    const graph = app.permissions.filter((p) => p.resourceAppId === MS_GRAPH_APP_ID);
    const appPerms = graph.filter((p) => p.type === 'application').map((p) => p.value);
    if (appPerms.length && !rng.chance(0.25)) {
      // Most apps use some of what they hold; a few permissions go unused.
      for (const perm of appPerms) {
        if (appPerms.length > 1 && rng.chance(0.25)) continue;
        for (const c of callsFor(perm, rng)) push(app.appId, 'application', c);
      }
      if (rng.chance(0.2)) push(app.appId, 'application', ['GET', `${G}/print/printers`]);
    }
    const delegated = graph.filter((p) => p.type === 'delegated' && !['openid', 'profile', 'email', 'offline_access'].includes(p.value)).map((p) => p.value);
    if (delegated.length && rng.chance(0.5)) {
      push(app.appId, 'delegated', ['GET', `${G}/me`]);
      for (const perm of delegated) if (rng.chance(0.6)) for (const c of callsFor(perm, rng)) push(app.appId, 'delegated', c);
    }
  }
  return { source: 'demo', days: 30, fetchedAt: now.toISOString(), rows };
}
