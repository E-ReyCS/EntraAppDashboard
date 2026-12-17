import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { generateDemoApps } from '../demo/generate';
import type { PermissionGrant } from '../types';
import { bandOf, hygieneFindings, hygieneScore, postureScore, riskScore, scoreApps } from './index';
import { ALL, NOW, UNKNOWN, cleanApp } from './testUtils';

const g = (value: string, type: PermissionGrant['type'] = 'delegated', consent: PermissionGrant['consent'] = 'admin'): PermissionGrant =>
  ({ resourceAppId: 'r', resourceName: 'Microsoft Graph', value, type, consent });

describe('bands', () => {
  it('maps scores to bands at the documented edges', () => {
    expect(bandOf(0)).toBe('low');
    expect(bandOf(25)).toBe('low');
    expect(bandOf(26)).toBe('medium');
    expect(bandOf(50)).toBe('medium');
    expect(bandOf(51)).toBe('high');
    expect(bandOf(75)).toBe('high');
    expect(bandOf(76)).toBe('critical');
  });
});

describe('risk score', () => {
  it('is 0 for an app with no permissions', () => {
    expect(riskScore(cleanApp(), DEFAULT_SCORING, NOW, ALL).score).toBe(0);
  });
  it('uses the highest tier as base', () => {
    const r = riskScore(cleanApp({ permissions: [g('User.Read'), g('Mail.Read'), g('Mail.Send')] }), DEFAULT_SCORING, NOW, ALL);
    expect(r.topTier).toBe('high');
    expect(r.breakdown[0]).toEqual({ label: 'Base: High-tier permission', points: 40 });
  });
  it('weighs application permissions more than delegated', () => {
    const del = riskScore(cleanApp({ permissions: [g('Files.Read.All')] }), DEFAULT_SCORING, NOW, ALL).score;
    const app = riskScore(cleanApp({ permissions: [g('Files.Read.All', 'application')] }), DEFAULT_SCORING, NOW, ALL).score;
    expect(app).toBeGreaterThan(del);
  });
  it('scores a critical application permission with owners as Critical', () => {
    const r = riskScore(cleanApp({ permissions: [g('Directory.ReadWrite.All', 'application')] }), DEFAULT_SCORING, NOW, ALL);
    // 60 base + 15 app type + 5 admin consent + 10 owner escalation
    expect(r.score).toBe(90);
    expect(r.band).toBe('critical');
  });
  it('sets a floor for directory role holders', () => {
    const r = riskScore(cleanApp({ directoryRoles: [{ roleName: 'User Administrator', privileged: false }] }), DEFAULT_SCORING, NOW, ALL);
    expect(r.score).toBe(40);
  });
  it('lowers risk for apps with no sign-ins in 90+ days', () => {
    const active = riskScore(cleanApp({ permissions: [g('Mail.Send')] }), DEFAULT_SCORING, NOW, ALL).score;
    const stale = riskScore(cleanApp({ permissions: [g('Mail.Send')], lastSignIn: '2026-01-01T00:00:00Z' }), DEFAULT_SCORING, NOW, ALL).score;
    expect(stale).toBe(active - 10);
  });
  it('does not lower risk when sign-in data is unavailable', () => {
    const r = riskScore(cleanApp({ permissions: [g('Mail.Send')], lastSignIn: UNKNOWN }), DEFAULT_SCORING, NOW, ALL);
    expect(r.breakdown.some((l) => l.points < 0)).toBe(false);
  });
  it('flags user-consented high-tier scopes and unverified external publishers', () => {
    const r = riskScore(cleanApp({ appType: 'thirdParty', verifiedPublisher: false, permissions: [g('Mail.ReadWrite', 'delegated', 'user')] }), DEFAULT_SCORING, NOW, ALL);
    expect(r.breakdown.map((l) => l.points)).toEqual([40, 10, 10]);
  });
  it('clamps to 100', () => {
    const r = riskScore(cleanApp({
      appType: 'thirdParty', verifiedPublisher: false, assignmentRequired: false,
      directoryRoles: [{ roleName: 'Global Administrator', privileged: true }],
      permissions: [g('Directory.ReadWrite.All', 'application'), g('Mail.Send', 'delegated', 'user')],
    }), DEFAULT_SCORING, NOW, ALL);
    expect(r.score).toBe(100);
  });
});

describe('hygiene findings', () => {
  const ids = (a: ReturnType<typeof cleanApp>) => hygieneFindings(a, DEFAULT_SCORING, NOW, ALL).map((f) => f.id);

  it('a clean app has no findings', () => {
    expect(ids(cleanApp())).toEqual([]);
  });
  it('counts Unknown business owner and review date as missing', () => {
    const a = cleanApp({ metadata: { ...cleanApp().metadata, businessOwner: UNKNOWN, lastReview: UNKNOWN } });
    expect(ids(a)).toEqual(expect.arrayContaining(['owner.noBusiness', 'gov.noReview']));
  });
  it('only counts the worst credential expiry state', () => {
    const c = (end: string) => ({ id: end, appId: 'app-1', source: 'app' as const, kind: 'certificate' as const, usage: 'clientAuth' as const, start: '2026-01-01T00:00:00Z', end, isActiveSigningCert: false });
    const a = cleanApp({ credentials: [c('2026-12-01T00:00:00Z'), c('2026-12-27T00:00:00Z'), c('2027-02-01T00:00:00Z')] });
    const found = ids(a).filter((i) => i.startsWith('cred.expir'));
    expect(found).toEqual(['cred.expired']);
  });
  it('uses the sensitive weight for open-to-tenant apps with sensitive permissions, not both', () => {
    const open = hygieneFindings(cleanApp({ assignmentRequired: false }), DEFAULT_SCORING, NOW, ALL).filter((f) => f.id.startsWith('access.'));
    const openSens = hygieneFindings(cleanApp({ assignmentRequired: false, permissions: [g('User.Read.All')] }), DEFAULT_SCORING, NOW, ALL).filter((f) => f.id.startsWith('access.'));
    expect(open.map((f) => f.weight)).toEqual([5]);
    expect(openSens.map((f) => f.weight)).toEqual([15]);
  });
  it('skips SSO, MFA and CA findings for non-interactive apps', () => {
    const a = cleanApp({ interactive: false, ssoMode: 'notSupported', ca: { included: false, excluded: false, mfaEnforced: false, policyIds: [] } });
    expect(ids(a)).toEqual([]);
  });
  it('skips CA findings when Conditional Access data is unavailable', () => {
    const a = cleanApp({ ca: { included: UNKNOWN, excluded: UNKNOWN, mfaEnforced: UNKNOWN, policyIds: [] } });
    const f = hygieneFindings(a, DEFAULT_SCORING, NOW, { ...ALL, conditionalAccess: false }).map((x) => x.id);
    expect(f).toEqual([]);
  });
  it('caps the hygiene score at 100 but keeps the raw total', () => {
    const r = hygieneScore([60, 30, 40].map((w, i) => ({ id: `x${i}`, category: 'hygiene', section: 'inventory', severity: 'low', weight: w, title: '', detail: '', recommendation: '' })));
    expect(r).toEqual({ score: 100, rawTotal: 130 });
  });
});

describe('posture score', () => {
  it('is 100 when every app passes', () => {
    const scored = scoreApps([cleanApp(), cleanApp({ appId: 'b' })], DEFAULT_SCORING, NOW, ALL);
    expect(postureScore(scored, DEFAULT_SCORING.posture, ALL, NOW).score).toBe(100);
  });
  it('counts Unknowns as failing and reports them', () => {
    const scored = scoreApps([cleanApp(), cleanApp({ appId: 'b', metadata: { ...cleanApp().metadata, lastReview: UNKNOWN } })], DEFAULT_SCORING, NOW, ALL);
    const gov = postureScore(scored, DEFAULT_SCORING.posture, ALL, NOW).components.find((c) => c.key === 'governance')!;
    expect(gov.passRate).toBe(0.5);
    expect(gov.unknown).toBe(1);
  });
  it('makes a component n/a and redistributes its weight when the source is missing', () => {
    const bad = cleanApp({ ca: { included: false, excluded: false, mfaEnforced: false, policyIds: [] } });
    const scored = scoreApps([bad], DEFAULT_SCORING, NOW, ALL);
    const without = postureScore(scored, DEFAULT_SCORING.posture, { ...ALL, conditionalAccess: false }, NOW);
    expect(without.components.find((c) => c.key === 'mfa')!.passRate).toBeNull();
    expect(without.score).toBe(100);
    expect(without.warnings.length).toBe(2);
    const effective = without.components.reduce((s, c) => s + c.effectiveWeight, 0);
    expect(effective).toBeCloseTo(100);
  });
  it('excludes Microsoft first-party apps', () => {
    const ms = cleanApp({ appId: 'ms', appType: 'microsoft', technicalOwners: { sp: [], app: [] } });
    const scored = scoreApps([cleanApp(), ms], DEFAULT_SCORING, NOW, ALL);
    expect(postureScore(scored, DEFAULT_SCORING.posture, ALL, NOW).score).toBe(100);
  });
});

describe('demo dataset', () => {
  const apps = generateDemoApps(20261217, NOW);
  it('has about 150 apps and is deterministic', () => {
    expect(apps.length).toBe(150);
    expect(generateDemoApps(20261217, NOW)).toEqual(apps);
  });
  it('covers every hygiene finding type and every risk band', () => {
    const scored = scoreApps(apps, DEFAULT_SCORING, NOW, ALL);
    const found = new Set(scored.flatMap((a) => a.hygiene.findings.map((f) => f.id)));
    for (const id of ['owner.none', 'owner.disabled', 'owner.noBusiness', 'sso.none', 'ca.noMfa', 'ca.notCovered',
      'cred.expired', 'cred.expiring30', 'cred.expiring90', 'cred.secrets', 'cred.longSecret', 'cred.many',
      'perm.adminConsent', 'perm.highRisk', 'usage.stale', 'usage.dead', 'access.open', 'access.openSensitive', 'gov.noReview']) {
      expect(found, id).toContain(id);
    }
    const bands = new Set(scored.map((a) => a.risk.band));
    expect([...bands].sort()).toEqual(['critical', 'high', 'low', 'medium']);
  });
});

describe('risk edge cases', () => {
  it('does not apply the inactivity reduction to an app with zero risk', () => {
    const r = riskScore(cleanApp({ lastSignIn: null }), DEFAULT_SCORING, NOW, ALL);
    expect(r.score).toBe(0);
    expect(r.breakdown).toEqual([]);
  });
  it('never takes the inactivity reduction below zero', () => {
    const cfg = { ...DEFAULT_SCORING, risk: { ...DEFAULT_SCORING.risk, inactive90: -90 } };
    const r = riskScore(cleanApp({ permissions: [g('Mail.Read')], lastSignIn: null }), cfg, NOW, ALL);
    expect(r.score).toBe(0);
  });
  it('treats a privileged directory role as the strongest role modifier', () => {
    const r = riskScore(cleanApp({ directoryRoles: [{ roleName: 'Global Administrator', privileged: true }], permissions: [g('Mail.Read')] }), DEFAULT_SCORING, NOW, ALL);
    expect(r.breakdown.map((l) => l.points)).toEqual([20, 25]);
    expect(r.score).toBe(45);
  });
  it('responds to edited weights', () => {
    const cfg = { ...DEFAULT_SCORING, risk: { ...DEFAULT_SCORING.risk, baseCritical: 80 } };
    expect(riskScore(cleanApp({ permissions: [g('Group.ReadWrite.All')] }), cfg, NOW, ALL).breakdown[0]!.points).toBe(80);
  });
  it('honours custom permission tiers', () => {
    const cfg = { ...DEFAULT_SCORING, tiers: { ...DEFAULT_SCORING.tiers, critical: [...DEFAULT_SCORING.tiers.critical, 'Custom.Perm'] } };
    expect(riskScore(cleanApp({ permissions: [g('Custom.Perm')] }), cfg, NOW, ALL).topTier).toBe('critical');
  });
});

describe('hygiene edge cases', () => {
  it('skips ownership and review findings for Microsoft first-party apps', () => {
    const ms = cleanApp({ appType: 'microsoft', technicalOwners: { sp: [], app: [] }, metadata: { ...cleanApp().metadata, businessOwner: UNKNOWN, lastReview: UNKNOWN } });
    const ids = hygieneFindings(ms, DEFAULT_SCORING, NOW, ALL).map((f) => f.id);
    expect(ids).not.toContain('owner.none');
    expect(ids).not.toContain('owner.noBusiness');
    expect(ids).not.toContain('gov.noReview');
  });
  it('raises "owner has left" instead of "no owner" when the only owner is disabled', () => {
    const ids = hygieneFindings(cleanApp({ technicalOwners: { sp: [{ id: 'x', displayName: 'X', enabled: false }], app: [] } }), DEFAULT_SCORING, NOW, ALL).map((f) => f.id);
    expect(ids).toContain('owner.disabled');
    expect(ids).not.toContain('owner.none');
  });
  it('does not flag SSO when metadata says the app is not SSO-capable', () => {
    const ids = hygieneFindings(cleanApp({ ssoMode: 'password', metadata: { ...cleanApp().metadata, ssoCapable: false } }), DEFAULT_SCORING, NOW, ALL).map((f) => f.id);
    expect(ids).not.toContain('sso.none');
  });
  it('flags SSO when SSO capability is Unknown', () => {
    const ids = hygieneFindings(cleanApp({ ssoMode: 'password', metadata: { ...cleanApp().metadata, ssoCapable: UNKNOWN } }), DEFAULT_SCORING, NOW, ALL).map((f) => f.id);
    expect(ids).toContain('sso.none');
  });
  it('skips stale findings when sign-in data is unavailable', () => {
    const ids = hygieneFindings(cleanApp({ lastSignIn: UNKNOWN }), DEFAULT_SCORING, NOW, { ...ALL, signInActivity: false }).map((f) => f.id);
    expect(ids).not.toContain('usage.stale');
  });
});
