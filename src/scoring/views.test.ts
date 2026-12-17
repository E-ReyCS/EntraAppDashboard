import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import type { Credential, PermissionGrant } from '../types';
import {
  credentialRows, expiryTimeline, governanceGaps, isDeadApp, ownerCoverage, permissionHeatmap, permissionRows,
  reviewStatus, scoreApp, staleAction, staleBucket,
} from './index';
import { ALL, NOW, UNKNOWN, cleanApp } from './testUtils';

const T = DEFAULT_SCORING.tiers;
const s = (over: Parameters<typeof cleanApp>[0] = {}) => scoreApp(cleanApp(over), DEFAULT_SCORING, NOW, ALL);
const cred = (over: Partial<Credential>): Credential => ({
  id: 'c', appId: 'app-1', source: 'app', kind: 'secret', usage: 'clientAuth',
  start: '2026-01-01T00:00:00Z', end: '2027-06-01T00:00:00Z', isActiveSigningCert: false, ...over,
});
const g = (value: string, type: PermissionGrant['type'] = 'delegated', consent: PermissionGrant['consent'] = 'admin'): PermissionGrant =>
  ({ resourceAppId: 'r', resourceName: 'Microsoft Graph', value, type, consent });

describe('credential rows', () => {
  it('makes one row per credential with days remaining and age', () => {
    const rows = credentialRows([s({ credentials: [cred({ id: 'a', end: '2026-12-27T00:00:00Z' }), cred({ id: 'b', end: '2026-12-07T00:00:00Z' })] })], NOW);
    expect(rows.map((r) => [r.cred.id, r.daysRemaining, r.status])).toEqual([['a', 10, 'expiring30'], ['b', -10, 'expired']]);
    expect(rows[0]!.ageDays).toBe(350);
  });
  it('sorts correctly by days remaining (the reason this tool exists)', () => {
    const ends = ['2027-03-01', '2026-11-01', '2028-01-01', '2026-12-20'];
    const rows = credentialRows([s({ credentials: ends.map((e, i) => cred({ id: String(i), end: `${e}T00:00:00Z` })) })], NOW);
    const sorted = [...rows].sort((a, b) => a.daysRemaining - b.daysRemaining).map((r) => r.cred.end.slice(0, 10));
    expect(sorted).toEqual(['2026-11-01', '2026-12-20', '2027-03-01', '2028-01-01']);
  });
  it('flags an expired active SAML signing cert as urgent', () => {
    const rows = credentialRows([s({ credentials: [cred({ kind: 'certificate', usage: 'samlSigning', isActiveSigningCert: true, end: '2026-12-01T00:00:00Z' })] })], NOW);
    expect(rows[0]!.recommendation).toMatch(/SSO is likely broken/);
  });
  it('recommends removal when a newer credential exists', () => {
    const rows = credentialRows([s({ credentials: [cred({ id: 'old', end: '2026-01-01T00:00:00Z' }), cred({ id: 'new' })] })], NOW);
    expect(rows.find((r) => r.cred.id === 'old')!.recommendation).toMatch(/newer one exists/);
  });
  it('builds an expiry timeline with an Expired bucket and 12 months', () => {
    const rows = credentialRows([s({ credentials: [cred({ end: '2026-12-01T00:00:00Z' }), cred({ id: 'x', end: '2026-12-30T00:00:00Z' }), cred({ id: 'y', end: '2027-02-10T00:00:00Z' })] })], NOW);
    const t = expiryTimeline(rows, NOW);
    expect(t).toHaveLength(13);
    expect(t[0]).toEqual({ label: 'Expired', value: 1 });
    expect(t[1]!.value).toBe(1); // Dec 2026
    expect(t[3]!.value).toBe(1); // Feb 2027
  });
});

describe('permissions', () => {
  it('keeps only Sensitive and above by default', () => {
    const rows = permissionRows([s({ permissions: [g('User.Read'), g('Mail.Read'), g('Mail.Send', 'application')] })], T);
    expect(rows.map((r) => r.grant.value)).toEqual(['Mail.Read', 'Mail.Send']);
  });
  it('builds a heatmap by grant kind, ordered by tier', () => {
    const apps = [
      s({ appId: 'a', permissions: [g('Mail.Read'), g('Directory.ReadWrite.All', 'application')] }),
      s({ appId: 'b', permissions: [g('Mail.Read', 'delegated', 'user')] }),
    ];
    const h = permissionHeatmap(permissionRows(apps, T));
    expect(h.map((r) => r.permission)).toEqual(['Directory.ReadWrite.All', 'Mail.Read']);
    expect(h[1]!.counts).toEqual({ application: 0, delegatedAdmin: 1, delegatedUser: 1 });
  });
});

describe('stale apps', () => {
  it('buckets by days since last sign-in', () => {
    expect(staleBucket(s({ lastSignIn: '2026-12-10T00:00:00Z' }), NOW)).toBeNull();
    expect(staleBucket(s({ lastSignIn: '2026-11-01T00:00:00Z' }), NOW)).toBe(30);
    expect(staleBucket(s({ lastSignIn: '2026-06-01T00:00:00Z' }), NOW)).toBe(180);
    expect(staleBucket(s({ lastSignIn: '2024-01-01T00:00:00Z' }), NOW)).toBe(365);
    expect(staleBucket(s({ lastSignIn: null }), NOW)).toBe('never');
    expect(staleBucket(s({ lastSignIn: UNKNOWN }), NOW)).toBeNull();
  });
  it('recommends Remove for ownerless, long-unused, unassigned apps', () => {
    const a = s({ lastSignIn: '2026-01-01T00:00:00Z', technicalOwners: { sp: [], app: [] }, assignedPrincipals: 0 });
    expect(staleAction(a, NOW, T)).toBe('Remove');
  });
  it('asks for business validation when an unused app holds permissions', () => {
    const a = s({ lastSignIn: '2026-08-01T00:00:00Z', permissions: [g('Files.Read.All', 'application')] });
    expect(staleAction(a, NOW, T)).toBe('Business validation required');
  });
  it('asks to find an owner for ownerless stale apps that still have assignments', () => {
    const a = s({ lastSignIn: '2026-08-01T00:00:00Z', technicalOwners: { sp: [], app: [] } });
    expect(staleAction(a, NOW, T)).toBe('Find an owner, then decide');
  });
  it('does not recommend action when sign-in data is unknown', () => {
    expect(staleAction(s({ lastSignIn: UNKNOWN, technicalOwners: { sp: [], app: [] }, assignedPrincipals: 0 }), NOW, T)).toBe('Monitor');
  });
  it('detects dead apps', () => {
    expect(isDeadApp(s({ assignmentRequired: true, assignedPrincipals: 0 }))).toBe(true);
    expect(isDeadApp(s({ assignmentRequired: false, assignedPrincipals: 0 }))).toBe(false);
  });
});

describe('ownership', () => {
  const owner = (id: string, enabled: boolean | 'unknown' = true) => ({ id, displayName: id, enabled: enabled as boolean });
  it('classifies owner coverage across both owner lists', () => {
    expect(ownerCoverage(s({ technicalOwners: { sp: [], app: [] } }))).toBe('none');
    expect(ownerCoverage(s({ technicalOwners: { sp: [owner('a', false)], app: [] } }))).toBe('allDeparted');
    expect(ownerCoverage(s({ technicalOwners: { sp: [owner('a')], app: [owner('a')] } }))).toBe('single');
    expect(ownerCoverage(s({ technicalOwners: { sp: [owner('a')], app: [owner('b')] } }))).toBe('multiple');
  });
  it('reports review status, treating Unknown separately', () => {
    expect(reviewStatus(s(), NOW)).toBe('current');
    expect(reviewStatus(s({ metadata: { ...cleanApp().metadata, lastReview: '2025-01-01T00:00:00Z' } }), NOW)).toBe('overdue');
    expect(reviewStatus(s({ metadata: { ...cleanApp().metadata, lastReview: UNKNOWN } }), NOW)).toBe('unknown');
  });
  it('lists governance gaps', () => {
    const a = s({ technicalOwners: { sp: [owner('a')], app: [] }, metadata: { ...cleanApp().metadata, businessOwner: UNKNOWN, documented: UNKNOWN } });
    expect(governanceGaps(a, NOW)).toEqual(['Single owner', 'No business owner', 'Documentation unknown']);
  });
});
