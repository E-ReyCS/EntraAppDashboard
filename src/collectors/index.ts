/**
 * Live collection from Microsoft Graph (delegated, read-only).
 * Each source is collected independently: a 403 on one source becomes a
 * warning naming the missing scope or role, and collection carries on.
 */
import { MICROSOFT_TENANT_IDS } from '../config/defaults';
import { GraphError, type BatchRequest, type GraphClient } from '../graph/client';
import type {
  GAppRoleAssignment, GApplication, GDirectoryAudit, GSyncJob, GConditionalAccessPolicy, GOAuth2PermissionGrant, GOwner, GProvisioningEvent,
  GRoleAssignment, GRoleDefinition, GServicePrincipal, GSignInActivity, RawTenant,
} from '../graph/types';
import { TAKEOVER_ROLE_IDS } from '../config/roles';
import { principalKind } from '../normalize';
import { UNKNOWN, type RoleHolder, type SourceAvailability } from '../types';

export interface Progress { step: string; done: number; total: number }

export interface CollectResult {
  raw: RawTenant;
  availability: SourceAvailability;
  warnings: string[];
}

const SP_SELECT = [
  'id', 'appId', 'displayName', 'appOwnerOrganizationId', 'publisherName', 'verifiedPublisher', 'servicePrincipalType',
  'preferredSingleSignOnMode', 'appRoleAssignmentRequired', 'accountEnabled', 'keyCredentials', 'passwordCredentials',
  'tags', 'notes', 'signInAudience', 'preferredTokenSigningKeyThumbprint', 'appRoles',
].join(',');
const APP_SELECT = 'id,appId,displayName,signInAudience,createdDateTime,keyCredentials,passwordCredentials,verifiedPublisher';
const OWNER_SELECT = 'id,displayName,userPrincipalName,accountEnabled';

/** What to tell the user when a source is forbidden. */
const NEEDS: Record<string, string> = {
  servicePrincipals: 'Application.Read.All (scope) and a reader role such as Global Reader',
  applications: 'Application.Read.All (scope)',
  owners: 'Application.Read.All or Directory.Read.All (scope)',
  grants: 'Directory.Read.All (scope)',
  appRoleAssignments: 'Application.Read.All (scope)',
  roles: 'Directory.Read.All or RoleManagement.Read.Directory (scope) and Global Reader or Directory Readers (role)',
  roleEligibility: 'RoleEligibilitySchedule.Read.Directory (optional scope, enable it in Settings) and Entra ID P2',
  signIns: 'AuditLog.Read.All (scope) and Reports Reader, Security Reader or Global Reader (role); sign-in activity may also need an Entra ID P1 licence',
  ca: 'Policy.Read.All (scope) and Global Reader, Security Reader or Conditional Access Administrator (role); Conditional Access needs Entra ID P1',
  provisioning: 'AuditLog.Read.All (scope) and Reports Reader or Global Reader (role)',
  audits: 'AuditLog.Read.All (scope) and Reports Reader or Global Reader (role)',
  syncJobs: 'Synchronization.Read.All (optional scope, enable it in Settings and grant admin consent)',
  customSecurityAttributes: 'CustomSecAttributeAssignment.Read.All (optional scope) and the Attribute Assignment Reader role (Global Reader cannot read custom security attributes)',
};

function describe(err: unknown, source: keyof typeof NEEDS, label: string): string {
  if (err instanceof GraphError) {
    if (err.isForbidden) return `${label}: access denied (${err.status}). Needs ${NEEDS[source]}.`;
    return `${label}: Graph returned ${err.status}${err.code ? ` (${err.code})` : ''}. Skipped.`;
  }
  return `${label}: ${err instanceof Error ? err.message : 'unknown error'}. Skipped.`;
}

export async function collectTenant(
  client: GraphClient,
  tenantId: string,
  onProgress: (p: Progress) => void = () => {},
  now = new Date(),
  options: { syncJobs?: boolean; customSecurityAttributes?: boolean; roleEligibility?: boolean } = {},
): Promise<CollectResult> {
  const warnings: string[] = [];
  const step = (s: string, done = 0, total = 0) => onProgress({ step: s, done, total });

  // 1. Enterprise apps (required: without these there's nothing to show)
  step('Enterprise apps');
  const allSps = await client.getAll<GServicePrincipal>(`/v1.0/servicePrincipals?$select=${SP_SELECT}&$top=999`, {
    onPage: (n) => step('Enterprise apps', n, 0),
  });
  // Managed identities and social IdPs aren't applications to govern here.
  const servicePrincipals = allSps.filter((sp) => sp.servicePrincipalType !== 'ManagedIdentity' && sp.servicePrincipalType !== 'SocialIdp');

  // 2. App registrations
  step('App registrations');
  let applications: GApplication[] = [];
  try {
    applications = await client.getAll<GApplication>(`/v1.0/applications?$select=${APP_SELECT}&$top=999`, {
      onPage: (n) => step('App registrations', n, 0),
    });
  } catch (e) { warnings.push(describe(e, 'applications', 'App registrations')); }

  // Per-app calls skip Microsoft first-party apps (no owners or app permissions to govern).
  const governed = servicePrincipals.filter((sp) => !MICROSOFT_TENANT_IDS.includes((sp.appOwnerOrganizationId ?? '').toLowerCase()));

  // 3. Owners (two separate lists that don't sync)
  const spOwners = new Map<string, GOwner[]>();
  const appOwners = new Map<string, GOwner[]>();
  {
    const reqs: BatchRequest[] = [
      ...governed.map((sp) => ({ id: `sp:${sp.id}`, url: `/servicePrincipals/${sp.id}/owners?$select=${OWNER_SELECT}` })),
      ...applications.map((a) => ({ id: `app:${a.id}`, url: `/applications/${a.id}/owners?$select=${OWNER_SELECT}` })),
    ];
    const { values, errors } = await client.batchAll<GOwner>(reqs, (d) => step('Owners', d, reqs.length));
    for (const [id, v] of values) (id.startsWith('sp:') ? spOwners : appOwners).set(id.slice(id.indexOf(':') + 1), v);
    const forbidden = [...errors.values()].filter((e) => e.isForbidden).length;
    if (forbidden) warnings.push(`Owners: ${forbidden} lookups were denied. Needs ${NEEDS.owners}.`);
  }

  // 4. Delegated permission grants
  step('Delegated permission grants');
  let grants: GOAuth2PermissionGrant[] = [];
  try {
    grants = await client.getAll<GOAuth2PermissionGrant>('/v1.0/oauth2PermissionGrants?$top=999');
  } catch (e) { warnings.push(describe(e, 'grants', 'Delegated permission grants')); }

  // 5. Application permissions and user/group assignments (batched per app)
  const appRoleAssignments = new Map<string, GAppRoleAssignment[]>();
  const assignedTo = new Map<string, { count: number; capped: boolean }>();
  {
    const reqs: BatchRequest[] = governed.map((sp) => ({ id: sp.id, url: `/servicePrincipals/${sp.id}/appRoleAssignments?$top=999` }));
    const { values, errors } = await client.batchAll<GAppRoleAssignment>(reqs, (d) => step('Application permissions', d, reqs.length));
    for (const [id, v] of values) appRoleAssignments.set(id, v);
    if ([...errors.values()].some((e) => e.isForbidden)) warnings.push(`Application permissions: some lookups were denied. Needs ${NEEDS.appRoleAssignments}.`);
  }
  {
    // First page only (999) per app to keep large tenants fast; counts above that are capped.
    const reqs: BatchRequest[] = governed.map((sp) => ({ id: sp.id, url: `/servicePrincipals/${sp.id}/appRoleAssignedTo?$select=id&$top=999` }));
    const res = await client.batch<{ value?: unknown[]; '@odata.nextLink'?: string }>(reqs, (d) => step('User and group assignments', d, reqs.length));
    for (const [id, r] of res) {
      if (r.status < 400 && r.body) assignedTo.set(id, { count: r.body.value?.length ?? 0, capped: !!r.body['@odata.nextLink'] });
    }
  }

  // 6. Directory roles held by service principals
  step('Directory roles');
  let roleAssignments: GRoleAssignment[] = [];
  let roleDefinitions: GRoleDefinition[] = [];
  try {
    [roleAssignments, roleDefinitions] = await Promise.all([
      client.getAll<GRoleAssignment>('/v1.0/roleManagement/directory/roleAssignments?$select=id,principalId,roleDefinitionId,directoryScopeId'),
      client.getAll<GRoleDefinition>('/v1.0/roleManagement/directory/roleDefinitions?$select=id,displayName,templateId,isPrivileged'),
    ]);
  } catch (e) { warnings.push(describe(e, 'roles', 'Directory roles')); }

  // 6b. Escalation paths: who holds a role that can take over apps (names resolved).
  step('App-takeover roles');
  let roleHolders: RoleHolder[] | null = null;
  let roleEligibilityCollected = false;
  if (roleDefinitions.length) {
    try {
      let eligible: GRoleAssignment[] = [];
      if (options.roleEligibility) {
        try {
          eligible = await client.getAll<GRoleAssignment>('/v1.0/roleManagement/directory/roleEligibilityScheduleInstances?$select=id,principalId,roleDefinitionId,directoryScopeId');
          roleEligibilityCollected = true;
        } catch (e) { warnings.push(describe(e, 'roleEligibility', 'PIM-eligible role assignments')); }
      }
      roleHolders = await collectRoleHolders(client, roleDefinitions, roleAssignments, eligible);
    } catch (e) { warnings.push(describe(e, 'roles', 'App-takeover role holders')); }
  }

  // 7. Sign-in activity (beta; isolated in one function so it's easy to swap)
  step('Sign-in activity');
  let signIns: GSignInActivity[] | null = null;
  try {
    signIns = await collectSignInActivity(client, (n) => step('Sign-in activity', n, 0));
  } catch (e) { warnings.push(describe(e, 'signIns', 'Sign-in activity')); }

  // 8. Conditional Access
  step('Conditional Access policies');
  let caPolicies: GConditionalAccessPolicy[] | null = null;
  try {
    caPolicies = await client.getAll<GConditionalAccessPolicy>('/v1.0/identity/conditionalAccess/policies');
  } catch (e) { warnings.push(describe(e, 'ca', 'Conditional Access')); }

  // 9. Provisioning failures (last 7 days)
  step('Provisioning failures');
  let provisioning: GProvisioningEvent[] | null = null;
  try {
    const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const filter = encodeURIComponent(`activityDateTime ge ${since} and provisioningStatusInfo/status eq 'failure'`);
    provisioning = await client.getAll<GProvisioningEvent>(`/v1.0/auditLogs/provisioning?$filter=${filter}&$top=500`, { maxItems: 5000 });
  } catch (e) { warnings.push(describe(e, 'provisioning', 'Provisioning logs')); }

  // 10. App-management audit events (last 30 days)
  step('Audit events');
  let audits: GDirectoryAudit[] | null = null;
  try {
    const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    const filter = encodeURIComponent(`category eq 'ApplicationManagement' and activityDateTime ge ${since}`);
    audits = await client.getAll<GDirectoryAudit>(`/v1.0/auditLogs/directoryAudits?$filter=${filter}&$top=999`, { maxItems: 5000 });
  } catch (e) { warnings.push(describe(e, 'audits', 'Audit events')); }

  // 11. Optional: provisioning job status (needs Synchronization.Read.All)
  let syncJobs: Map<string, GSyncJob[]> | undefined;
  if (options.syncJobs) {
    const reqs: BatchRequest[] = governed.map((sp) => ({ id: sp.id, url: `/servicePrincipals/${sp.id}/synchronization/jobs` }));
    const { values, errors } = await client.batchAll<GSyncJob>(reqs, (d) => step('Provisioning jobs', d, reqs.length));
    syncJobs = new Map([...values].filter(([, v]) => v.length > 0));
    if ([...errors.values()].some((e) => e.isForbidden)) warnings.push(`Provisioning jobs: access denied. Needs ${NEEDS.syncJobs}.`);
  }

  // 12. Optional: custom security attributes (needs CustomSecAttributeAssignment.Read.All).
  // Fetched separately so a 403 here never blocks the main inventory.
  let csa: RawTenant['csa'];
  if (options.customSecurityAttributes) {
    step('Custom security attributes');
    try {
      const rows = await client.getAll<{ id: string; appId: string; customSecurityAttributes?: Record<string, Record<string, unknown> | null> | null }>(
        '/v1.0/servicePrincipals?$select=id,appId,customSecurityAttributes&$top=999',
      );
      csa = rows.filter((r) => r.customSecurityAttributes && Object.keys(r.customSecurityAttributes).length > 0);
    } catch (e) { warnings.push(describe(e, 'customSecurityAttributes', 'Custom security attributes')); }
  }

  return {
    raw: {
      tenantId, servicePrincipals, applications, spOwners, appOwners, grants, appRoleAssignments, assignedTo,
      roleAssignments, roleDefinitions, signIns, caPolicies, provisioning, audits, syncJobs, csa,
      roleHolders, roleEligibilityCollected,
    },
    availability: {
      signInActivity: signIns !== null,
      conditionalAccess: caPolicies !== null,
      provisioning: provisioning !== null,
      metadata: false,
    },
    warnings,
  };
}

/** Beta endpoint, isolated so it can be swapped for v1.0 when it ships there. */
export async function collectSignInActivity(client: GraphClient, onPage?: (n: number) => void): Promise<GSignInActivity[]> {
  return client.getAll<GSignInActivity>('/beta/reports/servicePrincipalSignInActivities?$top=999', { onPage });
}

interface GDirectoryObject { id: string; '@odata.type'?: string; displayName?: string | null; userPrincipalName?: string | null; accountEnabled?: boolean | null }

/**
 * Keep only assignments of app-takeover roles and resolve each principal's name
 * with batched GETs (a few dozen objects at most in a typical tenant).
 */
export async function collectRoleHolders(
  client: GraphClient, defs: GRoleDefinition[], active: GRoleAssignment[], eligible: GRoleAssignment[],
): Promise<RoleHolder[]> {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const relevant = [
    ...active.map((a) => ({ a, assignment: 'active' as const })),
    ...eligible.map((a) => ({ a, assignment: 'eligible' as const })),
  ].filter(({ a }) => TAKEOVER_ROLE_IDS.has(byId.get(a.roleDefinitionId)?.templateId ?? a.roleDefinitionId));
  const ids = [...new Set(relevant.map(({ a }) => a.principalId))];
  const resp = await client.batch<GDirectoryObject>(ids.map((id) => ({
    id, url: `/directoryObjects/${id}?$select=id,displayName,userPrincipalName,accountEnabled`,
  })));
  const objects = new Map<string, GDirectoryObject>();
  for (const [id, r] of resp) if (r.status < 400 && r.body) objects.set(id, r.body);
  const seen = new Set<string>();
  const out: RoleHolder[] = [];
  for (const { a, assignment } of relevant) {
    const def = byId.get(a.roleDefinitionId);
    const scope = a.directoryScopeId || '/';
    const key = `${a.principalId}|${def?.templateId ?? a.roleDefinitionId}|${scope}|${assignment}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const o = objects.get(a.principalId);
    out.push({
      principalId: a.principalId,
      displayName: o?.displayName ?? o?.userPrincipalName ?? a.principalId,
      userPrincipalName: o?.userPrincipalName ?? undefined,
      kind: o ? principalKind(o['@odata.type']) : 'other',
      enabled: typeof o?.accountEnabled === 'boolean' ? o.accountEnabled : UNKNOWN,
      roleName: def?.displayName ?? a.roleDefinitionId,
      roleTemplateId: def?.templateId ?? a.roleDefinitionId,
      scope,
      assignment,
    });
  }
  return out;
}

