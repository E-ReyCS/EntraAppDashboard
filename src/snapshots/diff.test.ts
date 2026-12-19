import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { demoDataset } from '../demo/generate';
import { scoreApps } from '../scoring';
import { demoBaseline } from './demoBaseline';
import { diffApps, diffBaselines, summarize } from './diff';
import { autoToPrune, defaultBaseline, makeBaseline, parseBaseline, type AppFingerprint, type Baseline } from './fingerprint';

const tiers = DEFAULT_SCORING.tiers;

const fp = (over: Partial<AppFingerprint> = {}): AppFingerprint => ({
  appId: 'a1', displayName: 'App One', appType: 'internal', accountEnabled: true, verifiedPublisher: false,
  signInAudience: 'AzureADMyOrg', creds: [], perms: [], owners: [{ id: 'u1', name: 'Ann' }], roles: [],
  risk: 10, band: 'low', topTier: null, ...over,
});

const bl = (apps: AppFingerprint[], asOf = '2026-12-01T00:00:00Z', over: Partial<Baseline> = {}): Baseline => ({
  version: 1, id: `b:${asOf}`, kind: 'auto', label: 'x', asOf, source: 'live', tenantId: 't', apps, ...over,
});

describe('diffApps', () => {
  it('reports nothing when nothing changed', () => {
    expect(diffApps(fp(), fp(), tiers)).toEqual([]);
  });

  it('rates a new secret on a critical-tier app as critical', () => {
    const before = fp({ topTier: 'critical' });
    const after = fp({ topTier: 'critical', creds: [{ id: 'c1', kind: 'secret', source: 'app', end: '2027-06-01T00:00:00Z' }] });
    const [c] = diffApps(before, after, tiers);
    expect(c).toMatchObject({ kind: 'credAdded', severity: 'critical' });
    expect(c!.detail).toContain('Client secret');
  });

  it('rates new permissions by their tier', () => {
    const after = fp({ perms: [
      { resource: 'Microsoft Graph', value: 'RoleManagement.ReadWrite.Directory', type: 'application', consent: 'admin' },
      { resource: 'Microsoft Graph', value: 'User.Read', type: 'delegated', consent: 'user' },
    ] });
    const changes = diffApps(fp(), after, tiers);
    expect(changes.find((c) => c.detail.includes('RoleManagement'))).toMatchObject({ kind: 'permAdded', severity: 'critical', tier: 'critical' });
    expect(changes.find((c) => c.detail.includes('User.Read'))).toMatchObject({ kind: 'permAdded', severity: 'low' });
  });

  it('flags owner changes and an app left with no owners', () => {
    const added = diffApps(fp(), fp({ owners: [{ id: 'u1', name: 'Ann' }, { id: 'u2', name: 'Bob' }], topTier: 'high' }), tiers);
    expect(added).toEqual([expect.objectContaining({ kind: 'ownerAdded', severity: 'high' })]);
    const removed = diffApps(fp(), fp({ owners: [] }), tiers);
    expect(removed).toEqual([expect.objectContaining({ kind: 'ownerRemoved', severity: 'medium' })]);
  });

  it('flags new privileged roles, multi-tenant switch, lost verification and risk band moves', () => {
    const before = fp({ verifiedPublisher: true, publisherName: 'Contoso', band: 'medium', risk: 30 });
    const after = fp({ verifiedPublisher: false, publisherName: 'Contoso', signInAudience: 'AzureADMultipleOrgs', band: 'critical', risk: 80,
      roles: [{ name: 'Global Administrator', privileged: true }] });
    const kinds = Object.fromEntries(diffApps(before, after, tiers).map((c) => [c.kind, c.severity]));
    expect(kinds).toEqual({ roleAdded: 'critical', audienceChanged: 'medium', publisherChanged: 'medium', riskUp: 'critical' });
  });

  it('handles added and removed apps', () => {
    expect(diffApps(undefined, fp({ topTier: 'critical' }), tiers)).toEqual([expect.objectContaining({ kind: 'appAdded', severity: 'critical', present: true })]);
    expect(diffApps(fp(), undefined, tiers)).toEqual([expect.objectContaining({ kind: 'appRemoved', present: false })]);
  });
});

describe('diffBaselines', () => {
  it('sorts worst first and summarizes', () => {
    const base = bl([fp(), fp({ appId: 'a2', displayName: 'Two' })]);
    const cur = bl([fp({ creds: [{ id: 'c', kind: 'certificate', source: 'sp', end: '2027-01-01' }] }), fp({ appId: 'a3', displayName: 'Three', topTier: 'critical' })], '2026-12-08T00:00:00Z');
    const changes = diffBaselines(base, cur, tiers);
    expect(changes[0]).toMatchObject({ kind: 'appAdded', severity: 'critical' });
    expect(summarize(changes)).toMatchObject({ newApps: 1, newCreds: 1, total: 3 });
  });
});

describe('baselines', () => {
  it('builds from scored demo data and finds the demo drift', () => {
    const ds = demoDataset(new Date('2026-12-19T00:00:00Z'));
    const apps = scoreApps(ds.apps, DEFAULT_SCORING, new Date(ds.asOf), ds.availability);
    const cur = makeBaseline(apps, ds.asOf, 'demo');
    expect(cur.apps).toHaveLength(apps.length);
    const changes = diffBaselines(demoBaseline(cur, tiers), cur, tiers);
    const s = summarize(changes);
    expect(s.newApps).toBe(4);
    expect(s.newCreds).toBe(5);
    expect(s.newOwners).toBe(3);
    expect(s.newHighPerms).toBe(3);
    expect(changes.filter((c) => c.kind === 'appRemoved')).toHaveLength(2);
    // Deterministic
    expect(diffBaselines(demoBaseline(cur, tiers), cur, tiers)).toEqual(changes);
  });

  it('picks the newest baseline at least 6 days old, else the oldest', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    const list = [bl([], '2026-12-18T00:00:00Z'), bl([], '2026-12-12T00:00:00Z'), bl([], '2026-12-01T00:00:00Z')];
    expect(defaultBaseline(list, now)?.asOf).toBe('2026-12-12T00:00:00Z');
    expect(defaultBaseline([list[0]!], now)?.asOf).toBe('2026-12-18T00:00:00Z');
    expect(defaultBaseline([], now)).toBeUndefined();
  });

  it('prunes old automatic baselines only', () => {
    const autos = Array.from({ length: 14 }, (_, i) => bl([], `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00Z`));
    const manual = bl([], '2026-10-01T00:00:00Z', { kind: 'manual', id: 'm' });
    const prune = autoToPrune([...autos, manual], 't', 12);
    expect(prune).toEqual([autos[1]!.id, autos[0]!.id]);
  });

  it('round-trips export and rejects other files', () => {
    const b = bl([fp()], '2026-12-01T00:00:00Z', { label: 'Before cleanup' });
    const parsed = parseBaseline(JSON.stringify(b));
    expect(parsed.apps).toEqual(b.apps);
    expect(parsed.kind).toBe('manual');
    expect(parsed.label).toBe('Before cleanup');
    expect(() => parseBaseline('{"foo":1}')).toThrow(/Not a baseline/);
    expect(() => parseBaseline('nope')).toThrow(/JSON/);
  });
});
