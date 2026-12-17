import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { auditKind } from '../normalize/events';
import type { Credential, PermissionGrant } from '../types';
import { auditCounts, modernizationItems, provisioningApps, scoreApp, signingStatus, vendorGroups } from './index';
import { ALL, NOW, UNKNOWN, cleanApp } from './testUtils';

const s = (over: Parameters<typeof cleanApp>[0] = {}) => scoreApp(cleanApp(over), DEFAULT_SCORING, NOW, ALL);
const cert = (over: Partial<Credential>): Credential => ({
  id: 'c', appId: 'app-1', source: 'sp', kind: 'certificate', usage: 'samlSigning', thumbprint: 'AA',
  start: '2025-01-01T00:00:00Z', end: '2027-06-01T00:00:00Z', isActiveSigningCert: false, ...over,
});
const g = (value: string, consent: PermissionGrant['consent'] = 'admin', type: PermissionGrant['type'] = 'delegated'): PermissionGrant =>
  ({ resourceAppId: 'r', resourceName: 'Graph', value, type, consent });

describe('SAML signing status', () => {
  it('uses the cert flagged active, or matches the preferred thumbprint', () => {
    expect(signingStatus(s({ credentials: [cert({ isActiveSigningCert: true, end: '2026-12-20T00:00:00Z' })] }), NOW)).toMatchObject({ status: 'expiring30', daysRemaining: 3 });
    const byThumb = s({ preferredTokenSigningKeyThumbprint: 'bb', credentials: [cert({ id: 'a', thumbprint: 'AA' }), cert({ id: 'b', thumbprint: 'BB', end: '2026-12-01T00:00:00Z' })] });
    expect(signingStatus(byThumb, NOW).status).toBe('expired');
  });
  it('reports a prepared rollover cert', () => {
    const a = s({ credentials: [cert({ id: 'a', isActiveSigningCert: true, end: '2027-01-01T00:00:00Z' }), cert({ id: 'b', end: '2030-01-01T00:00:00Z' })] });
    expect(signingStatus(a, NOW).hasNext).toBe(true);
  });
  it('is missing when there is no signing cert', () => {
    expect(signingStatus(s(), NOW).status).toBe('missing');
  });
});

describe('provisioning', () => {
  it('lists apps in quarantine/error or with failures', () => {
    const apps = [
      s({ appId: 'ok', provisioning: { status: 'ok', failures7d: 0 } }),
      s({ appId: 'q', provisioning: { status: 'quarantine', failures7d: 0 } }),
      s({ appId: 'f', provisioning: { status: 'ok', failures7d: 2 } }),
      s({ appId: 'none' }),
    ];
    expect(provisioningApps(apps).map((a) => a.appId)).toEqual(['q', 'f']);
  });
});

describe('vendor groups', () => {
  it('groups third-party apps by publisher tenant and flags priority vendors', () => {
    const apps = [
      s({ appId: 'a', appType: 'thirdParty', appOwnerOrganizationId: 'v1', publisherName: 'Vendor One', verifiedPublisher: false, permissions: [g('Files.Read.All', 'user')] }),
      s({ appId: 'b', appType: 'thirdParty', appOwnerOrganizationId: 'v1', publisherName: 'Vendor One', lastSignIn: '2026-12-15T00:00:00Z' }),
      s({ appId: 'c', appType: 'thirdParty', appOwnerOrganizationId: 'v2', publisherName: 'Vendor Two', permissions: [g('User.Read')] }),
      s({ appId: 'd', appType: 'internal' }),
    ];
    const v = vendorGroups(apps, DEFAULT_SCORING.tiers);
    expect(v.map((x) => x.name)).toEqual(['Vendor One', 'Vendor Two']);
    expect(v[0]).toMatchObject({ verified: false, topTier: 'sensitive', userConsents: 1, priority: true, lastSignIn: '2026-12-15T00:00:00Z' });
    expect(v[0]!.reasons).toEqual(['Unverified publisher with sensitive access', 'User-consented sensitive scopes']);
    expect(v[1]!.priority).toBe(false);
  });
  it('reports last review as unknown when any app has no review date', () => {
    const v = vendorGroups([s({ appType: 'thirdParty', metadata: { ...cleanApp().metadata, lastReview: UNKNOWN } })], DEFAULT_SCORING.tiers);
    expect(v[0]!.lastReview).toBeNull();
  });
});

describe('modernization', () => {
  const gap = { ca: { included: false, excluded: false, mfaEnforced: false, policyIds: [] } };
  it('lists used apps missing SSO/MFA/CA with the score reduction if fixed', () => {
    const items = modernizationItems([s({ ...gap, ssoMode: 'password', activeUsers: 30 })]);
    expect(items[0]!.gaps).toEqual(['SSO', 'MFA', 'CA']);
    expect(items[0]!.scoreReduction).toBe(20 + 20 + 15);
    expect(items[0]!.remediation).toMatch(/Replace password SSO/);
  });
  it('skips unused, non-interactive and fully covered apps', () => {
    expect(modernizationItems([s({ ...gap, activeUsers: 0, assignedPrincipals: 0 }), s({ ...gap, interactive: false }), s()])).toEqual([]);
  });
  it('ranks by users, then criticality', () => {
    const items = modernizationItems([
      s({ ...gap, appId: 'few', activeUsers: 10 }),
      s({ ...gap, appId: 'many', activeUsers: 500 }),
      s({ ...gap, appId: 'few-critical', activeUsers: 10, metadata: { ...cleanApp().metadata, criticality: 'critical' } }),
    ]);
    expect(items.map((i) => i.app.appId)).toEqual(['many', 'few-critical', 'few']);
    // cleanApp has medium criticality (1). many: 500 users (2) + medium (1) + several gaps (1) = 4
    expect(items.map((i) => i.priority)).toEqual(['P1', 'P2', 'P2']);
  });
  it('gives P1 to widely used, critical, privileged apps and P3 to small single-gap ones', () => {
    const p1 = modernizationItems([s({ ...gap, activeUsers: 600, metadata: { ...cleanApp().metadata, criticality: 'high' } })]);
    expect(p1[0]!.priority).toBe('P1');
    const p3 = modernizationItems([s({ ca: { included: true, excluded: false, mfaEnforced: false, policyIds: [] }, activeUsers: 20, metadata: { ...cleanApp().metadata, criticality: 'low' } })]);
    expect(p3[0]!.priority).toBe('P3');
  });
  it('uses assignments when active users are Unknown', () => {
    expect(modernizationItems([s({ ...gap, activeUsers: UNKNOWN, assignedPrincipals: 7 })])[0]!.users).toBe(7);
  });
});

describe('audit events', () => {
  it('classifies app-management activities', () => {
    expect(auditKind('Add application')).toBe('newApp');
    expect(auditKind('Add service principal')).toBe('newApp');
    expect(auditKind('Consent to application')).toBe('consent');
    expect(auditKind('Add app role assignment to service principal')).toBe('consent');
    expect(auditKind('Add owner to application')).toBe('owner');
    expect(auditKind('Update application – Certificates and secrets management')).toBe('credential');
    expect(auditKind('Add service principal credentials')).toBe('credential');
    expect(auditKind('Update application')).toBe('other');
  });
  it('counts by kind', () => {
    const e = (kind: 'consent' | 'owner') => ({ id: kind, time: '', activity: '', kind, targetName: '', initiatedBy: '', result: '' });
    expect(auditCounts([e('consent'), e('consent'), e('owner')])).toMatchObject({ consent: 2, owner: 1, newApp: 0 });
  });
});
