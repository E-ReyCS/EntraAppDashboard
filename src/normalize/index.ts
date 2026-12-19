/**
 * Pure normalization: raw Graph collections -> AppRecord[].
 * No network here, so it's fully unit tested.
 */
import { MICROSOFT_TENANT_IDS } from '../config/defaults';
import type {
  GApplication, GConditionalAccessPolicy, GKeyCredential, GOwner, GPasswordCredential, GServicePrincipal, RawTenant,
} from '../graph/types';
import {
  UNKNOWN, type AppRecord, type AppType, type CaCoverage, type Credential, type DirectoryRoleHeld, type Owner,
  type PermissionGrant, type PrincipalKind, type SsoMode, type Tri, type WorkloadPolicy,
} from '../types';

/** Template IDs of highly privileged built-in roles (used when isPrivileged isn't returned). */
export const PRIVILEGED_ROLE_TEMPLATES = new Set([
  '62e90394-69f5-4237-9190-012177145e10', // Global Administrator
  'e8611ab8-c189-46e8-94e1-60213ab1f814', // Privileged Role Administrator
  '7be44c8a-adaf-4e2a-84d6-ab2649e08a13', // Privileged Authentication Administrator
  '9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3', // Application Administrator
  '158c047a-c907-4556-b7ef-446551a6b5f7', // Cloud Application Administrator
  '194ae4cb-b126-40b2-bd5b-6091b380977d', // Security Administrator
  'b1be1c3e-b65d-4f19-8427-f6fa0d97feb9', // Conditional Access Administrator
  '29232cdf-9323-42fd-ade2-1d097af3e4de', // Exchange Administrator
  'fe930be7-5e62-47db-91af-98c3a49a38b1', // User Administrator
  'c4e39bd9-1100-46d3-8c65-fb160da0071f', // Authentication Administrator
  '966707d0-3269-4727-9be2-8c3a10f19b9d', // Password Administrator
  'f28a1f50-f6e7-4571-818b-6a12f2af6b6c', // SharePoint Administrator
]);

/** customKeyIdentifier is base64; for certs it's usually the SHA-1 thumbprint bytes. */
export function thumbprintFromKeyId(b64?: string | null): string | undefined {
  if (!b64) return undefined;
  try {
    const bin = atob(b64);
    if (/^[0-9A-Fa-f]{40}$/.test(bin)) return bin.toUpperCase();
    return [...bin].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase();
  } catch {
    return undefined;
  }
}

export function appTypeOf(sp: Pick<GServicePrincipal, 'appOwnerOrganizationId'>, tenantId: string): AppType {
  const org = sp.appOwnerOrganizationId?.toLowerCase();
  if (org && MICROSOFT_TENANT_IDS.includes(org)) return 'microsoft';
  if (org && org === tenantId.toLowerCase()) return 'internal';
  return 'thirdParty';
}

export function principalKind(odataType: string | undefined): PrincipalKind {
  if (!odataType || odataType === '#microsoft.graph.user') return 'user';
  if (odataType === '#microsoft.graph.servicePrincipal') return 'servicePrincipal';
  if (odataType === '#microsoft.graph.group') return 'group';
  return 'other';
}

function owner(o: GOwner): Owner {
  return {
    id: o.id,
    displayName: o.displayName ?? o.userPrincipalName ?? o.id,
    userPrincipalName: o.userPrincipalName ?? undefined,
    // Service principals can own apps too; accountEnabled only applies to users.
    enabled: typeof o.accountEnabled === 'boolean' ? o.accountEnabled : UNKNOWN,
    kind: principalKind(o['@odata.type']),
  };
}

function spCredentials(sp: GServicePrincipal): Credential[] {
  const out: Credential[] = [];
  const signingThumbs = new Set<string>();
  const seen = new Set<string>();
  const active = sp.preferredTokenSigningKeyThumbprint?.toUpperCase();
  for (const k of sp.keyCredentials ?? []) {
    if (!k.endDateTime) continue;
    const thumb = thumbprintFromKeyId(k.customKeyIdentifier);
    // SAML signing certs appear twice (Sign + Verify) with the same thumbprint; keep one.
    const dedupe = `${thumb ?? k.keyId}|${k.endDateTime}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const signing = k.usage === 'Sign' || (!!thumb && thumb === active);
    if (signing && thumb) signingThumbs.add(thumb);
    out.push(keyCred(k, sp.appId, 'sp', signing ? 'samlSigning' : 'other', thumb, !!thumb && thumb === active));
  }
  for (const p of sp.passwordCredentials ?? []) {
    if (!p.endDateTime) continue;
    // SAML apps get a password credential paired with each signing cert; skip those.
    const thumb = thumbprintFromKeyId(p.customKeyIdentifier);
    if (thumb && signingThumbs.has(thumb)) continue;
    out.push(pwdCred(p, sp.appId, 'sp'));
  }
  return out;
}

function keyCred(k: GKeyCredential, appId: string, source: 'sp' | 'app', usage: Credential['usage'], thumb: string | undefined, active: boolean): Credential {
  return {
    id: k.keyId, appId, source, kind: 'certificate', usage,
    displayName: k.displayName ?? undefined, thumbprint: thumb,
    start: k.startDateTime ?? k.endDateTime!, end: k.endDateTime!, isActiveSigningCert: active,
  };
}

function pwdCred(p: GPasswordCredential, appId: string, source: 'sp' | 'app'): Credential {
  return {
    id: p.keyId, appId, source, kind: 'secret', usage: 'clientAuth',
    displayName: p.displayName ?? undefined,
    start: p.startDateTime ?? p.endDateTime!, end: p.endDateTime!, isActiveSigningCert: false,
  };
}

function appCredentials(app: GApplication): Credential[] {
  return [
    ...(app.keyCredentials ?? []).filter((k) => k.endDateTime).map((k) => keyCred(k, app.appId, 'app', 'clientAuth', thumbprintFromKeyId(k.customKeyIdentifier), false)),
    ...(app.passwordCredentials ?? []).filter((p) => p.endDateTime).map((p) => pwdCred(p, app.appId, 'app')),
  ];
}

/** CA coverage for one app. Report-only and disabled policies don't count. */
export function caCoverage(appId: string, policies: GConditionalAccessPolicy[] | null): CaCoverage {
  if (!policies) return { included: UNKNOWN, excluded: UNKNOWN, mfaEnforced: UNKNOWN, policyIds: [] };
  let included = false, excluded = false, mfa = false;
  const ids: string[] = [];
  for (const p of policies) {
    if (p.state !== 'enabled') continue;
    const inc = p.conditions?.applications?.includeApplications ?? [];
    const exc = p.conditions?.applications?.excludeApplications ?? [];
    const isExcluded = exc.includes(appId);
    const isIncluded = !isExcluded && (inc.includes('All') || inc.includes(appId));
    if (isExcluded) excluded = true;
    if (isIncluded) {
      included = true;
      ids.push(p.id);
      const g = p.grantControls;
      if (g?.builtInControls?.includes('mfa') || g?.authenticationStrength) mfa = true;
    }
  }
  return { included, excluded, mfaEnforced: mfa, policyIds: ids };
}

function ssoModeOf(sp: GServicePrincipal, interactive: Tri): SsoMode {
  switch (sp.preferredSingleSignOnMode) {
    case 'saml': return 'saml';
    case 'password': return 'password';
    case 'oidc': return 'oidc';
    case 'notSupported': return 'notSupported';
    default:
      // Unset: the app signs users in through Entra (OIDC/OAuth), unless nobody signs in.
      return interactive === false ? 'notSupported' : 'oidc';
  }
}

function provisioningInfo(spId: string, raw: RawTenant, failures: Map<string, number>): AppRecord['provisioning'] {
  const jobs = raw.syncJobs?.get(spId);
  const n = failures.get(spId) ?? 0;
  if (jobs?.length) {
    const quarantined = jobs.some((j) => j.status?.code === 'Quarantine');
    return { status: quarantined ? 'quarantine' : n > 0 ? 'error' : 'ok', failures7d: n };
  }
  if (raw.provisioning === null) return undefined;
  return n > 0 ? { status: 'error', failures7d: n } : undefined;
}

export function normalizeTenant(raw: RawTenant): { apps: AppRecord[]; warnings: string[] } {
  const warnings: string[] = [];
  const spById = new Map(raw.servicePrincipals.map((sp) => [sp.id, sp]));
  const appByAppId = new Map(raw.applications.map((a) => [a.appId, a]));
  const signInByAppId = new Map((raw.signIns ?? []).map((s) => [s.appId, s]));
  const roleDefs = new Map(raw.roleDefinitions.map((r) => [r.id, r]));

  // Delegated grants by client SP id, with user consents aggregated per scope.
  const delegated = new Map<string, PermissionGrant[]>();
  for (const g of raw.grants) {
    const res = spById.get(g.resourceId);
    const list = delegated.get(g.clientId) ?? [];
    for (const value of (g.scope ?? '').split(' ').filter(Boolean)) {
      const consent = g.consentType === 'AllPrincipals' ? 'admin' : 'user';
      const existing = list.find((p) => p.value === value && p.resourceAppId === (res?.appId ?? g.resourceId) && p.consent === consent);
      if (existing) {
        if (consent === 'user') existing.userConsentCount = (existing.userConsentCount ?? 1) + 1;
        continue;
      }
      list.push({
        resourceAppId: res?.appId ?? g.resourceId, resourceName: res?.displayName ?? 'Unknown resource',
        value, type: 'delegated', consent, userConsentCount: consent === 'user' ? 1 : undefined,
      });
    }
    delegated.set(g.clientId, list);
  }

  const rolesBySp = new Map<string, DirectoryRoleHeld[]>();
  for (const ra of raw.roleAssignments) {
    if (!spById.has(ra.principalId)) continue;
    const def = roleDefs.get(ra.roleDefinitionId);
    const name = def?.displayName ?? ra.roleDefinitionId;
    const privileged = def?.isPrivileged ?? PRIVILEGED_ROLE_TEMPLATES.has(def?.templateId ?? ra.roleDefinitionId);
    const list = rolesBySp.get(ra.principalId) ?? [];
    if (!list.some((r) => r.roleName === name)) list.push({ roleName: name, privileged });
    rolesBySp.set(ra.principalId, list);
  }

  const failuresBySp = new Map<string, number>();
  for (const e of raw.provisioning ?? []) {
    const id = e.servicePrincipal?.id;
    if (id) failuresBySp.set(id, (failuresBySp.get(id) ?? 0) + 1);
  }

  const apps: AppRecord[] = [];
  const seenAppIds = new Set<string>();

  for (const sp of raw.servicePrincipals) {
    seenAppIds.add(sp.appId);
    const reg = appByAppId.get(sp.appId);
    const appType = appTypeOf(sp, raw.tenantId);

    const appPerms: PermissionGrant[] = (raw.appRoleAssignments.get(sp.id) ?? []).map((a) => {
      const res = spById.get(a.resourceId);
      const role = res?.appRoles?.find((r) => r.id === a.appRoleId);
      return {
        resourceAppId: res?.appId ?? a.resourceId,
        resourceName: res?.displayName ?? a.resourceDisplayName ?? 'Unknown resource',
        value: role?.value ?? role?.displayName ?? a.appRoleId,
        type: 'application', consent: 'admin',
        ...(a.createdDateTime ? { grantedAt: a.createdDateTime } : {}),
      };
    });
    const delegatedPerms = delegated.get(sp.id) ?? [];
    const assigned = raw.assignedTo.get(sp.id);
    const si = signInByAppId.get(sp.appId);

    let interactive: Tri = UNKNOWN;
    if (sp.servicePrincipalType === 'ManagedIdentity') interactive = false;
    else if (si?.delegatedClientSignInActivity?.lastSignInDateTime || delegatedPerms.length > 0 || (assigned?.count ?? 0) > 0) interactive = true;
    else if (sp.preferredSingleSignOnMode === 'saml' || sp.preferredSingleSignOnMode === 'password') interactive = true;
    else if (appPerms.length > 0 || si?.applicationAuthenticationClientSignInActivity?.lastSignInDateTime) interactive = false;

    const lastSignIn: AppRecord['lastSignIn'] = raw.signIns === null ? UNKNOWN : (si?.lastSignInActivity?.lastSignInDateTime ?? null);

    apps.push({
      appId: sp.appId,
      spId: sp.id,
      appObjectId: reg?.id,
      displayName: sp.displayName,
      publisherName: sp.verifiedPublisher?.displayName ?? sp.publisherName ?? undefined,
      verifiedPublisher: !!sp.verifiedPublisher?.verifiedPublisherId,
      appOwnerOrganizationId: sp.appOwnerOrganizationId ?? undefined,
      appType,
      signInAudience: sp.signInAudience ?? reg?.signInAudience ?? undefined,
      accountEnabled: sp.accountEnabled !== false,
      createdDateTime: reg?.createdDateTime ?? undefined,
      ssoMode: ssoModeOf(sp, interactive),
      preferredTokenSigningKeyThumbprint: sp.preferredTokenSigningKeyThumbprint ?? undefined,
      assignmentRequired: !!sp.appRoleAssignmentRequired,
      assignedPrincipals: assigned?.count ?? 0,
      interactive,
      activeUsers: UNKNOWN,
      credentials: [...spCredentials(sp), ...(reg ? appCredentials(reg) : [])],
      permissions: [...appPerms, ...delegatedPerms],
      directoryRoles: rolesBySp.get(sp.id) ?? [],
      technicalOwners: {
        sp: (raw.spOwners.get(sp.id) ?? []).map(owner),
        app: reg ? (raw.appOwners.get(reg.id) ?? []).map(owner) : [],
      },
      ca: interactive === false ? { included: false, excluded: false, mfaEnforced: false, policyIds: [] } : caCoverage(sp.appId, raw.caPolicies),
      lastSignIn,
      metadata: { businessOwner: UNKNOWN, criticality: UNKNOWN, internetFacing: UNKNOWN, documented: UNKNOWN, ssoCapable: UNKNOWN, lastReview: UNKNOWN },
      provisioning: provisioningInfo(sp.id, raw, failuresBySp),
    });
  }

  // App registrations with no service principal in this tenant.
  for (const reg of raw.applications) {
    if (seenAppIds.has(reg.appId)) continue;
    const si = signInByAppId.get(reg.appId);
    apps.push({
      appId: reg.appId,
      appObjectId: reg.id,
      displayName: reg.displayName,
      verifiedPublisher: !!reg.verifiedPublisher?.verifiedPublisherId,
      appOwnerOrganizationId: raw.tenantId,
      appType: 'internal',
      signInAudience: reg.signInAudience ?? undefined,
      accountEnabled: true,
      createdDateTime: reg.createdDateTime ?? undefined,
      ssoMode: UNKNOWN,
      assignmentRequired: false,
      assignedPrincipals: 0,
      interactive: UNKNOWN,
      activeUsers: UNKNOWN,
      credentials: appCredentials(reg),
      permissions: [],
      directoryRoles: [],
      technicalOwners: { sp: [], app: (raw.appOwners.get(reg.id) ?? []).map(owner) },
      ca: { included: UNKNOWN, excluded: UNKNOWN, mfaEnforced: UNKNOWN, policyIds: [] },
      lastSignIn: raw.signIns === null ? UNKNOWN : (si?.lastSignInActivity?.lastSignInDateTime ?? null),
      metadata: { businessOwner: UNKNOWN, criticality: UNKNOWN, internetFacing: UNKNOWN, documented: UNKNOWN, ssoCapable: UNKNOWN, lastReview: UNKNOWN },
    });
  }

  const capped = [...raw.assignedTo.values()].filter((v) => v.capped).length;
  if (capped) warnings.push(`${capped} apps have more than 999 user/group assignments; their counts show 999.`);
  return { apps, warnings };
}

/** CA policies that target workload identities (clientApplications), in a shape the scoring can use. */
export function workloadPolicies(policies: GConditionalAccessPolicy[] | null): WorkloadPolicy[] | null {
  if (!policies) return null;
  return policies.flatMap((p) => {
    const ca = p.conditions?.clientApplications;
    const include = ca?.includeServicePrincipals ?? [];
    if (!include.length) return [];
    const conditions: string[] = [];
    if (p.conditions?.locations?.includeLocations?.length) conditions.push('Locations');
    if (p.conditions?.servicePrincipalRiskLevels?.length) conditions.push(`Risk: ${p.conditions.servicePrincipalRiskLevels.join(', ')}`);
    return [{
      id: p.id,
      name: p.displayName,
      state: p.state === 'enabled' ? 'enabled' : p.state === 'disabled' ? 'disabled' : 'reportOnly',
      include,
      exclude: ca?.excludeServicePrincipals ?? [],
      hasFilter: !!ca?.servicePrincipalFilter?.rule,
      controls: p.grantControls?.builtInControls ?? [],
      conditions,
    } satisfies WorkloadPolicy];
  });
}

