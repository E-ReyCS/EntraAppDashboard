import { describe, expect, it } from 'vitest';
import type { RawTenant } from '../graph/types';
import { UNKNOWN } from '../types';
import { appTypeOf, caCoverage, normalizeTenant, thumbprintFromKeyId } from './index';

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000000';
const GRAPH_SP = 'sp-graph';
const THUMB = 'A1B2C3D4E5F60718293A4B5C6D7E8F9001122334';
const thumbB64 = btoa(String.fromCharCode(...THUMB.match(/../g)!.map((h) => parseInt(h, 16))));

function raw(over: Partial<RawTenant> = {}): RawTenant {
  return {
    tenantId: TENANT,
    servicePrincipals: [
      {
        id: GRAPH_SP, appId: '00000003-0000-0000-c000-000000000000', displayName: 'Microsoft Graph',
        appOwnerOrganizationId: 'f8cdef31-a31e-4b4a-93e4-5f571e91255a',
        appRoles: [{ id: 'role-mailsend', value: 'Mail.Send' }],
      },
      {
        id: 'sp-saml', appId: 'app-saml', displayName: 'SAML App', appOwnerOrganizationId: 'vendor-tenant',
        preferredSingleSignOnMode: 'saml', appRoleAssignmentRequired: true, preferredTokenSigningKeyThumbprint: THUMB,
        verifiedPublisher: { displayName: 'Vendor', verifiedPublisherId: '123' },
        keyCredentials: [
          { keyId: 'k1', type: 'AsymmetricX509Cert', usage: 'Sign', customKeyIdentifier: thumbB64, startDateTime: '2025-01-01T00:00:00Z', endDateTime: '2028-01-01T00:00:00Z' },
          { keyId: 'k2', type: 'AsymmetricX509Cert', usage: 'Verify', customKeyIdentifier: thumbB64, startDateTime: '2025-01-01T00:00:00Z', endDateTime: '2028-01-01T00:00:00Z' },
        ],
        passwordCredentials: [{ keyId: 'p1', customKeyIdentifier: thumbB64, endDateTime: '2028-01-01T00:00:00Z' }],
      },
      {
        id: 'sp-daemon', appId: 'app-daemon', displayName: 'Daemon', appOwnerOrganizationId: TENANT,
      },
      { id: 'sp-mi', appId: 'app-mi', displayName: 'MI', servicePrincipalType: 'ManagedIdentity', appOwnerOrganizationId: TENANT },
    ],
    applications: [
      { id: 'obj-daemon', appId: 'app-daemon', displayName: 'Daemon', passwordCredentials: [{ keyId: 's1', startDateTime: '2025-01-01T00:00:00Z', endDateTime: '2027-01-01T00:00:00Z' }] },
      { id: 'obj-orphan', appId: 'app-orphan', displayName: 'Orphan registration' },
    ],
    spOwners: new Map([['sp-saml', [{ id: 'u1', displayName: 'Alex', accountEnabled: false }]]]),
    appOwners: new Map([['obj-daemon', [{ id: 'u2', displayName: 'Blair', accountEnabled: true }]]]),
    grants: [
      { id: 'g1', clientId: 'sp-saml', consentType: 'AllPrincipals', resourceId: GRAPH_SP, scope: 'User.Read Mail.Read' },
      { id: 'g2', clientId: 'sp-saml', consentType: 'Principal', principalId: 'x', resourceId: GRAPH_SP, scope: 'Files.Read.All' },
      { id: 'g3', clientId: 'sp-saml', consentType: 'Principal', principalId: 'y', resourceId: GRAPH_SP, scope: 'Files.Read.All' },
    ],
    appRoleAssignments: new Map([['sp-daemon', [{ id: 'a1', appRoleId: 'role-mailsend', principalId: 'sp-daemon', resourceId: GRAPH_SP }]]]),
    assignedTo: new Map([['sp-saml', { count: 12, capped: false }]]),
    roleAssignments: [{ id: 'r1', principalId: 'sp-daemon', roleDefinitionId: 'def-ga' }],
    roleDefinitions: [{ id: 'def-ga', displayName: 'Global Administrator', templateId: '62e90394-69f5-4237-9190-012177145e10' }],
    signIns: [{ appId: 'app-saml', lastSignInActivity: { lastSignInDateTime: '2026-12-01T00:00:00Z' }, delegatedClientSignInActivity: { lastSignInDateTime: '2026-12-01T00:00:00Z' } }],
    caPolicies: [
      { id: 'p-all', displayName: 'MFA all', state: 'enabled', conditions: { applications: { includeApplications: ['All'] } }, grantControls: { builtInControls: ['mfa'] } },
    ],
    provisioning: [{ id: 'e1', activityDateTime: '2026-12-15T00:00:00Z', servicePrincipal: { id: 'sp-saml' }, provisioningStatusInfo: { status: 'failure' } }],
    ...over,
  };
}

const byId = (apps: ReturnType<typeof normalizeTenant>['apps'], appId: string) => apps.find((a) => a.appId === appId)!;

describe('normalizeTenant', () => {
  const { apps } = normalizeTenant(raw());

  it('classifies app types by owner tenant', () => {
    expect(byId(apps, '00000003-0000-0000-c000-000000000000').appType).toBe('microsoft');
    expect(byId(apps, 'app-saml').appType).toBe('thirdParty');
    expect(byId(apps, 'app-daemon').appType).toBe('internal');
    expect(appTypeOf({ appOwnerOrganizationId: TENANT.toUpperCase() }, TENANT)).toBe('internal');
  });

  it('keeps managed identities (filtered by the collector, not here)', () => {
    expect(byId(apps, 'app-mi').interactive).toBe(false);
  });

  it('includes app registrations without a service principal', () => {
    const o = byId(apps, 'app-orphan');
    expect(o.spId).toBeUndefined();
    expect(o.appObjectId).toBe('obj-orphan');
  });

  it('dedupes SAML Sign/Verify certs, skips the paired password, and flags the active signing cert', () => {
    const c = byId(apps, 'app-saml').credentials;
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: 'certificate', usage: 'samlSigning', isActiveSigningCert: true, thumbprint: THUMB });
  });

  it('merges app registration credentials into the app', () => {
    expect(byId(apps, 'app-daemon').credentials.map((c) => c.kind)).toEqual(['secret']);
  });

  it('resolves application permissions to names via the resource appRoles', () => {
    expect(byId(apps, 'app-daemon').permissions).toEqual([
      { resourceAppId: '00000003-0000-0000-c000-000000000000', resourceName: 'Microsoft Graph', value: 'Mail.Send', type: 'application', consent: 'admin' },
    ]);
  });

  it('splits delegated scopes and aggregates user consents', () => {
    const p = byId(apps, 'app-saml').permissions;
    expect(p.map((x) => `${x.value}:${x.consent}`)).toEqual(['User.Read:admin', 'Mail.Read:admin', 'Files.Read.All:user']);
    expect(p.find((x) => x.value === 'Files.Read.All')!.userConsentCount).toBe(2);
  });

  it('matches directory roles and marks privileged ones by template id', () => {
    expect(byId(apps, 'app-daemon').directoryRoles).toEqual([{ roleName: 'Global Administrator', privileged: true }]);
  });

  it('keeps the two owner lists separate and maps disabled accounts', () => {
    expect(byId(apps, 'app-saml').technicalOwners.sp[0]!.enabled).toBe(false);
    expect(byId(apps, 'app-daemon').technicalOwners.app[0]!.displayName).toBe('Blair');
  });

  it('infers interactivity: application-only apps are not interactive', () => {
    expect(byId(apps, 'app-saml').interactive).toBe(true);
    expect(byId(apps, 'app-daemon').interactive).toBe(false);
    expect(byId(apps, 'app-daemon').ssoMode).toBe('notSupported');
  });

  it('uses null for "no sign-in recorded" and Unknown when sign-in data is unavailable', () => {
    expect(byId(apps, 'app-saml').lastSignIn).toBe('2026-12-01T00:00:00Z');
    expect(byId(apps, 'app-daemon').lastSignIn).toBeNull();
    const none = normalizeTenant(raw({ signIns: null })).apps;
    expect(byId(none, 'app-saml').lastSignIn).toBe(UNKNOWN);
  });

  it('counts provisioning failures per service principal', () => {
    expect(byId(apps, 'app-saml').provisioning).toEqual({ status: 'error', failures7d: 1 });
  });

  it('marks all metadata Unknown', () => {
    expect(Object.values(byId(apps, 'app-saml').metadata).every((v) => v === UNKNOWN)).toBe(true);
  });

  it('warns when assignment counts are capped', () => {
    const r = normalizeTenant(raw({ assignedTo: new Map([['sp-saml', { count: 999, capped: true }]]) }));
    expect(r.warnings[0]).toMatch(/999/);
  });
});

describe('caCoverage', () => {
  const pol = (state: 'enabled' | 'enabledForReportingButNotEnforced', inc: string[], exc: string[] = [], mfa = true) => ({
    id: state + inc.join(), displayName: 'p', state,
    conditions: { applications: { includeApplications: inc, excludeApplications: exc } },
    grantControls: mfa ? { builtInControls: ['mfa'] } : { builtInControls: ['compliantDevice'] },
  });

  it('is Unknown when policies could not be read', () => {
    expect(caCoverage('x', null).included).toBe(UNKNOWN);
  });
  it('treats report-only policies as not enforced', () => {
    expect(caCoverage('x', [pol('enabledForReportingButNotEnforced', ['All'])])).toMatchObject({ included: false, mfaEnforced: false });
  });
  it('includes via All and explicit app id', () => {
    expect(caCoverage('x', [pol('enabled', ['All'])]).mfaEnforced).toBe(true);
    expect(caCoverage('x', [pol('enabled', ['x'], [], false)])).toMatchObject({ included: true, mfaEnforced: false });
  });
  it('flags explicit exclusion', () => {
    expect(caCoverage('x', [pol('enabled', ['All'], ['x'])])).toMatchObject({ included: false, excluded: true, mfaEnforced: false });
  });
  it('counts authentication strength as MFA', () => {
    const p = { ...pol('enabled', ['All'], [], false), grantControls: { builtInControls: [], authenticationStrength: { id: 's' } } };
    expect(caCoverage('x', [p]).mfaEnforced).toBe(true);
  });
});

describe('thumbprintFromKeyId', () => {
  it('decodes binary and hex-string encodings', () => {
    expect(thumbprintFromKeyId(thumbB64)).toBe(THUMB);
    expect(thumbprintFromKeyId(btoa(THUMB.toLowerCase()))).toBe(THUMB);
    expect(thumbprintFromKeyId(null)).toBeUndefined();
  });
});
