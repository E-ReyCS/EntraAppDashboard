/**
 * Which Microsoft Graph permissions allow a call, by request path.
 *
 * Paths are normalized first (see normalizeGraphPath): lower case, no host,
 * no version, no query string, IDs replaced with {id}, /me as /users/{id}.
 * The first rule whose pattern matches wins, so specific rules come first.
 *
 * Each list runs from least to most privileged. The least privileged
 * permission is what right-sizing suggests. A name ending in ".*" matches
 * every permission with that prefix. A rule with empty lists needs no
 * permission of its own (for example $batch or change notifications).
 *
 * Coverage is the common resources, not all of Graph: an unmatched call is
 * reported as "not mapped" and lowers confidence instead of being guessed.
 * Source: the "Permissions" section of each Graph API reference page.
 */
export interface GraphPermissionRule {
  id: string;
  pattern: RegExp;
  /** Permissions that allow GET (and POST where postIsRead). */
  read: string[];
  /** Permissions that allow POST, PATCH, PUT and DELETE. */
  write: string[];
  /** POST that only reads, such as running a query. */
  postIsRead?: boolean;
  /** Only for this method (otherwise any). */
  method?: string;
}

const DIR_R = ['Directory.Read.All', 'Directory.ReadWrite.All'];
const DIR_W = ['Directory.ReadWrite.All'];
const SITES_R = ['Sites.Read.All', 'Sites.ReadWrite.All', 'Sites.Manage.All', 'Sites.FullControl.All'];
const SITES_W = ['Sites.ReadWrite.All', 'Sites.Manage.All', 'Sites.FullControl.All'];
const FILES_R = ['Files.Read.All', 'Files.ReadWrite.All', ...SITES_R];
const FILES_W = ['Files.ReadWrite.All', ...SITES_W];
const USER_R = ['User.Read.All', 'User.ReadWrite.All', ...DIR_R];
const USER_W = ['User.ReadWrite.All', ...DIR_W];
const GROUP_R = ['Group.Read.All', 'Group.ReadWrite.All', ...DIR_R];
const GROUP_W = ['Group.ReadWrite.All', ...DIR_W];
const APP_R = ['Application.Read.All', 'Application.ReadWrite.OwnedBy', 'Application.ReadWrite.All', ...DIR_R];
const APP_W = ['Application.ReadWrite.OwnedBy', 'Application.ReadWrite.All'];

const U = '^/users/\\{id\\}';
const r = (id: string, pattern: string, read: string[], write: string[], extra: Partial<GraphPermissionRule> = {}): GraphPermissionRule =>
  ({ id, pattern: new RegExp(pattern), read, write, ...extra });

export const GRAPH_PERMISSION_RULES: GraphPermissionRule[] = [
  // No permission of their own.
  r('batch', '^/\\$batch$', [], []),
  r('subscriptions', '^/subscriptions(/|$)', [], []),

  // Signed-in user only (delegated).
  r('me', '^/users/\\{me\\}$', ['User.Read', 'User.ReadWrite', ...USER_R], ['User.ReadWrite', ...USER_W]),

  // Mailbox, calendar, contacts.
  r('sendMail', `${U}/sendmail$`, ['Mail.Send'], ['Mail.Send'], { postIsRead: true }),
  r('messageSend', `${U}/messages/\\{id\\}/(send|reply|replyall|forward)$`, ['Mail.Send'], ['Mail.Send'], { postIsRead: true }),
  r('mail', `${U}/(messages|mailfolders|inferenceclassification|mailboxsettings)(/|$)`, ['Mail.Read', 'Mail.ReadWrite'], ['Mail.ReadWrite']),
  r('calendar', `${U}/(calendar|calendars|events|calendarview|calendargroups|findmeetingtimes|getschedule)(/|$)`, ['Calendars.Read', 'Calendars.ReadWrite'], ['Calendars.ReadWrite']),
  r('contacts', `${U}/(contacts|contactfolders)(/|$)`, ['Contacts.Read', 'Contacts.ReadWrite'], ['Contacts.ReadWrite']),
  r('onlineMeetings', `${U}/onlinemeetings(/|$)`, ['OnlineMeetings.Read.All', 'OnlineMeetings.ReadWrite.All'], ['OnlineMeetings.ReadWrite.All']),
  r('userChats', `${U}/chats(/|$)`, ['Chat.Read.All', 'Chat.ReadWrite.All'], ['Chat.ReadWrite.All']),
  r('userTasks', `${U}/(planner|todo)(/|$)`, ['Tasks.Read.All', 'Tasks.ReadWrite.All'], ['Tasks.ReadWrite.All']),

  // Files and sites.
  r('userDrive', `${U}/(drive|drives)(/|$)`, FILES_R, FILES_W),
  r('drives', '^/drives(/|$)', FILES_R, FILES_W),
  r('siteDrive', '^/sites/\\{id\\}/(drive|drives)(/|$)', FILES_R, FILES_W),
  r('sites', '^/sites(/|$)', SITES_R, SITES_W),

  // User sub-resources before the generic user rule.
  r('userAuthMethods', `${U}/authentication(/|$)`, ['UserAuthenticationMethod.Read.All', 'UserAuthenticationMethod.ReadWrite.All'], ['UserAuthenticationMethod.ReadWrite.All']),
  r('userMemberOf', `${U}/(memberof|transitivememberof|checkmembergroups|getmembergroups|checkmemberobjects|getmemberobjects)(/|$)`, ['GroupMember.Read.All', 'Group.Read.All', 'GroupMember.ReadWrite.All', 'Group.ReadWrite.All', ...DIR_R], [], { postIsRead: true }),
  r('userAppRoles', `${U}/approleassignments(/|$)`, ['AppRoleAssignment.ReadWrite.All', ...DIR_R], ['AppRoleAssignment.ReadWrite.All']),
  r('assignLicense', `${U}/(assignlicense|licensedetails)(/|$)`, ['LicenseAssignment.Read.All', 'LicenseAssignment.ReadWrite.All', ...USER_R], ['LicenseAssignment.ReadWrite.All', ...USER_W]),
  r('users', '^/users(/|$)', USER_R, USER_W),
  r('invitations', '^/invitations$', ['User.Invite.All', ...USER_W], ['User.Invite.All', ...USER_W]),

  // Groups and Teams.
  r('groupCreate', '^/groups$', ['Group.Create', ...GROUP_W], ['Group.Create', ...GROUP_W], { method: 'POST' }),
  r('groupMembers', '^/groups/\\{id\\}/(members|owners|transitivemembers)(/|$)', ['GroupMember.Read.All', 'Group.Read.All', 'GroupMember.ReadWrite.All', 'Group.ReadWrite.All', ...DIR_R], ['GroupMember.ReadWrite.All', ...GROUP_W]),
  r('groups', '^/groups(/|$)', GROUP_R, GROUP_W),
  r('channelMessages', '^/teams/\\{id\\}/channels/\\{id\\}/messages(/|$)', ['ChannelMessage.Read.All'], ['Teamwork.Migrate.All']),
  r('channels', '^/teams/\\{id\\}/(channels|allchannels)(/|$)', ['Channel.ReadBasic.All', 'ChannelSettings.Read.All', 'ChannelSettings.ReadWrite.All'], ['Channel.Create', 'ChannelSettings.ReadWrite.All', 'Channel.Delete.All']),
  r('teamMembers', '^/teams/\\{id\\}/members(/|$)', ['TeamMember.Read.All', 'TeamMember.ReadWrite.All'], ['TeamMember.ReadWrite.All']),
  r('teams', '^/teams(/|$)', ['Team.ReadBasic.All', 'TeamSettings.Read.All', 'TeamSettings.ReadWrite.All', ...GROUP_R], ['TeamSettings.ReadWrite.All', ...GROUP_W]),
  r('chats', '^/chats(/|$)', ['Chat.Read.All', 'Chat.ReadWrite.All'], ['Chat.ReadWrite.All']),
  r('planner', '^/planner(/|$)', ['Tasks.Read.All', 'Tasks.ReadWrite.All'], ['Tasks.ReadWrite.All']),

  // Applications and consent.
  r('appCredentials', '^/applications/\\{id\\}/(addpassword|removepassword|addkey|removekey)$', APP_W, APP_W),
  r('spAppRoles', '^/serviceprincipals/\\{id\\}/(approleassignments|approleassignedto)(/|$)', ['AppRoleAssignment.ReadWrite.All', ...APP_R], ['AppRoleAssignment.ReadWrite.All']),
  r('applications', '^/(applications|serviceprincipals|applicationtemplates)(/|$)', APP_R, APP_W),
  r('grants', '^/oauth2permissiongrants(/|$)', ['DelegatedPermissionGrant.Read.All', 'DelegatedPermissionGrant.ReadWrite.All', ...DIR_R], ['DelegatedPermissionGrant.ReadWrite.All', ...DIR_W]),

  // Roles and directory.
  r('roles', '^/(rolemanagement|directoryroles|directoryroletemplates)(/|$)', ['RoleManagement.Read.Directory', 'RoleManagement.Read.All', 'RoleManagement.ReadWrite.Directory', ...DIR_R], ['RoleManagement.ReadWrite.Directory']),
  r('getByIds', '^/directoryobjects/getbyids$', DIR_R, DIR_R, { postIsRead: true }),
  r('directoryObjects', '^/directoryobjects(/|$)', DIR_R, DIR_W),
  r('devices', '^/devices(/|$)', ['Device.Read.All', 'Device.ReadWrite.All', ...DIR_R], ['Device.ReadWrite.All', ...DIR_W]),
  r('organization', '^/organization(/|$)', ['Organization.Read.All', 'Organization.ReadWrite.All', ...DIR_R], ['Organization.ReadWrite.All']),
  r('skus', '^/subscribedskus(/|$)', ['Organization.Read.All', 'LicenseAssignment.Read.All', 'Organization.ReadWrite.All', ...DIR_R], []),
  r('domains', '^/domains(/|$)', ['Domain.Read.All', 'Domain.ReadWrite.All', ...DIR_R], ['Domain.ReadWrite.All']),
  r('adminUnits', '^/administrativeunits(/|$)', ['AdministrativeUnit.Read.All', 'AdministrativeUnit.ReadWrite.All', ...DIR_R], ['AdministrativeUnit.ReadWrite.All', ...DIR_W]),

  // Logs and reports.
  r('auditLogs', '^/auditlogs(/|$)', ['AuditLog.Read.All'], []),
  r('reports', '^/reports(/|$)', ['Reports.Read.All', 'AuditLog.Read.All'], []),

  // Policies and identity protection.
  r('ca', '^/identity/conditionalaccess(/|$)', ['Policy.Read.All', 'Policy.ReadWrite.ConditionalAccess'], ['Policy.ReadWrite.ConditionalAccess']),
  r('policies', '^/policies(/|$)', ['Policy.Read.All', 'Policy.ReadWrite.*'], ['Policy.ReadWrite.*']),
  r('riskySps', '^/identityprotection/riskyserviceprincipals(/|$)', ['IdentityRiskyServicePrincipal.Read.All', 'IdentityRiskyServicePrincipal.ReadWrite.All'], ['IdentityRiskyServicePrincipal.ReadWrite.All']),
  r('riskyUsers', '^/(identityprotection/)?riskyusers(/|$)', ['IdentityRiskyUser.Read.All', 'IdentityRiskyUser.ReadWrite.All'], ['IdentityRiskyUser.ReadWrite.All']),
  r('riskDetections', '^/(identityprotection/)?(riskdetections|serviceprincipalriskdetections)(/|$)', ['IdentityRiskEvent.Read.All'], []),

  // Security.
  r('hunting', '^/security/runhuntingquery$', ['ThreatHunting.Read.All'], ['ThreatHunting.Read.All'], { postIsRead: true }),
  r('alertsV2', '^/security/alerts_v2(/|$)', ['SecurityAlert.Read.All', 'SecurityAlert.ReadWrite.All'], ['SecurityAlert.ReadWrite.All']),
  r('incidents', '^/security/incidents(/|$)', ['SecurityIncident.Read.All', 'SecurityIncident.ReadWrite.All'], ['SecurityIncident.ReadWrite.All']),
  r('alertsLegacy', '^/security/(alerts|securescores|securescorecontrolprofiles)(/|$)', ['SecurityEvents.Read.All', 'SecurityEvents.ReadWrite.All'], ['SecurityEvents.ReadWrite.All']),

  // Intune.
  r('managedDevices', '^/devicemanagement/manageddevices(/|$)', ['DeviceManagementManagedDevices.Read.All', 'DeviceManagementManagedDevices.ReadWrite.All'], ['DeviceManagementManagedDevices.ReadWrite.All', 'DeviceManagementManagedDevices.PrivilegedOperations.All']),
  r('deviceConfig', '^/devicemanagement/(deviceconfigurations|configurationpolicies|devicecompliancepolicies|grouppolicyconfigurations)(/|$)', ['DeviceManagementConfiguration.Read.All', 'DeviceManagementConfiguration.ReadWrite.All'], ['DeviceManagementConfiguration.ReadWrite.All']),
  r('deviceApps', '^/deviceappmanagement(/|$)', ['DeviceManagementApps.Read.All', 'DeviceManagementApps.ReadWrite.All'], ['DeviceManagementApps.ReadWrite.All']),
  r('deviceMgmt', '^/devicemanagement(/|$)', ['DeviceManagementServiceConfig.Read.All', 'DeviceManagementServiceConfig.ReadWrite.All'], ['DeviceManagementServiceConfig.ReadWrite.All']),
];

/** OIDC scopes and sign-in basics that aren't Graph API calls, so they're never "unused". */
export const NOT_RIGHTSIZED = new Set(['openid', 'profile', 'email', 'offline_access', 'User.Read']);

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isId(seg: string): boolean {
  if (!seg) return false;
  if (seg === '{id}' || seg === '{me}') return true;
  if (GUID.test(seg)) return true;
  if (/^\d+$/.test(seg)) return true;
  if (seg.includes('@') || seg.includes(',')) return true;
  if (/^'.*'$/.test(seg)) return true;
  // Opaque IDs (drive items, messages): long, no dots or parentheses.
  if (seg.length >= 20 && !/[.()]/.test(seg)) return true;
  return false;
}

/** Normalize a Graph request URI or path for rule matching and grouping. */
export function normalizeGraphPath(uri: string): string {
  let p = (uri.trim().split('?')[0] ?? '').split('#')[0] ?? '';
  p = p.replace(/^https?:\/\/[^/]+/i, '');
  p = p.replace(/^\/(v1\.0|beta)(?=\/|$)/i, '');
  try { p = decodeURIComponent(p); } catch { /* keep as is */ }
  p = p.toLowerCase();
  // Drive path addressing: /root:/folder/file.txt:/content -> /root
  p = p.replace(/:\/.*$/, '');
  // Key segments: /users('id') -> /users/{id}
  p = p.replace(/\(([^)]*)\)/g, (m, inner: string) => (/^'?[^']*'?$/.test(inner) && inner ? `/${inner.replace(/'/g, '')}` : m));
  const segs = p.split('/').filter(Boolean).map((s) => (isId(s) ? '{id}' : s));
  if (segs[0] === 'me') segs.splice(0, 1, 'users', '{me}');
  let out = `/${segs.join('/')}`;
  // /users/{me} only stays distinct when it's the whole path.
  if (out !== '/users/{me}') out = out.replace(/^\/users\/\{me\}/, '/users/{id}');
  return out;
}

export function isReadCall(method: string, rule: GraphPermissionRule | null): boolean {
  const m = method.toUpperCase();
  return m === 'GET' || m === 'HEAD' || (m === 'POST' && !!rule?.postIsRead);
}

export function findRule(method: string, normalizedPath: string): GraphPermissionRule | null {
  const m = method.toUpperCase();
  return GRAPH_PERMISSION_RULES.find((x) => (!x.method || x.method === m) && x.pattern.test(normalizedPath)) ?? null;
}

/** Whether a granted permission satisfies a rule entry (supports "Prefix.*"). */
export function permMatches(entry: string, granted: string): boolean {
  return entry.endsWith('.*') ? granted.startsWith(entry.slice(0, -1)) : entry === granted;
}
