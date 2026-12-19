import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { demoDataset } from '../demo/generate';
import { workloadPolicies } from '../normalize';
import type { AppRecord, AuditEvent, WorkloadPolicy } from '../types';
import { scoreApps } from './index';
import { ALL, NOW, cleanApp } from './testUtils';
import { consentTimeline } from './vendorConsent';
import { workloadCaCoverage } from './workloadCa';

const tiers = DEFAULT_SCORING.tiers;
const score = (apps: AppRecord[]) => scoreApps(apps, DEFAULT_SCORING, NOW, ALL);
const daemon = (id: string, over: Partial<AppRecord> = {}) => cleanApp({
  appId: id, spId: `sp-${id}`, appObjectId: `obj-${id}`, signInAudience: 'AzureADMyOrg', interactive: false,
  permissions: [{ resourceAppId: 'g', resourceName: 'Microsoft Graph', value: 'Mail.Send', type: 'application', consent: 'admin' }], ...over,
});
const pol = (over: Partial<WorkloadPolicy>): WorkloadPolicy => ({ id: 'p', name: 'P', state: 'enabled', include: [], exclude: [], hasFilter: false, controls: ['block'], conditions: [], ...over });

describe('workloadCaCoverage', () => {
  it('classifies coverage and leaves out apps Microsoft does not cover', () => {
    const apps = score([
      daemon('a'), daemon('b'), daemon('c'), daemon('d'), daemon('e'),
      daemon('multi', { signInAudience: 'AzureADMultipleOrgs' }),
      daemon('vendor', { appType: 'thirdParty', appObjectId: undefined }),
      cleanApp({ appId: 'web', spId: 'sp-web', appObjectId: 'obj-web', signInAudience: 'AzureADMyOrg' }),
    ]);
    const res = workloadCaCoverage(apps, [
      pol({ id: '1', name: 'Enforced', include: ['sp-a'] }),
      pol({ id: '2', name: 'Pilot', state: 'reportOnly', include: ['sp-b'] }),
      pol({ id: '3', name: 'All but c', include: ['ServicePrincipalsInMyTenant'], exclude: ['sp-c', 'sp-e'], state: 'disabled' }),
      pol({ id: '4', name: 'Named but excluded', include: ['sp-c'], exclude: ['sp-c'] }),
      pol({ id: '5', name: 'Filter', include: ['ServicePrincipalsInMyTenant'], exclude: ['sp-a', 'sp-b', 'sp-c', 'sp-d'], hasFilter: true }),
    ], tiers);
    const status = Object.fromEntries(res.rows.map((r) => [r.app.appId, r.status]));
    expect(status).toEqual({ a: 'enforced', b: 'reportOnly', c: 'excluded', d: 'excluded', e: 'filterOnly' });
    expect(res.rows.every((r) => r.privileged)).toBe(true);
    expect(Object.fromEntries(res.outOfScope.map((o) => [o.app.appId, o.reason]))).toEqual({
      multi: 'Multi-tenant app', vendor: 'Registered in another tenant', web: 'No app-only sign-in (no client credentials or application permissions)',
    });
  });

  it('reads workload policies from raw CA policies', () => {
    const p = workloadPolicies([
      { id: 'x', displayName: 'Users only', state: 'enabled', conditions: { applications: { includeApplications: ['All'] } } },
      { id: 'y', displayName: 'WL', state: 'enabledForReportingButNotEnforced', conditions: { clientApplications: { includeServicePrincipals: ['ServicePrincipalsInMyTenant'], excludeServicePrincipals: ['s1'] }, servicePrincipalRiskLevels: ['high'] }, grantControls: { builtInControls: ['block'] } },
    ]);
    expect(p).toEqual([{ id: 'y', name: 'WL', state: 'reportOnly', include: ['ServicePrincipalsInMyTenant'], exclude: ['s1'], hasFilter: false, controls: ['block'], conditions: ['Risk: high'] }]);
    expect(workloadPolicies(null)).toBeNull();
  });

  it('finds gaps in demo data', () => {
    const ds = demoDataset(NOW);
    const res = workloadCaCoverage(score(ds.apps), ds.workloadPolicies!, tiers);
    const by = (s: string) => res.rows.filter((r) => r.status === s).length;
    expect(by('enforced')).toBeGreaterThan(0);
    expect(by('reportOnly')).toBeGreaterThan(0);
    expect(by('excluded')).toBe(2);
    expect(by('none')).toBeGreaterThan(0);
  });
});

describe('consentTimeline', () => {
  it('merges consent audits and application permission grant dates, newest first', () => {
    const [app] = score([cleanApp({ appId: 'v', spId: 'sp-v', permissions: [{ resourceAppId: 'g', resourceName: 'Microsoft Graph', value: 'Mail.Read', type: 'application', consent: 'admin', grantedAt: '2026-03-01T00:00:00Z' }] })]);
    const audits: AuditEvent[] = [
      { id: '1', time: '2026-12-10T00:00:00Z', activity: 'Consent to application', kind: 'consent', targetName: 'V', targetId: 'sp-v', initiatedBy: 'ann@x.test', result: 'success' },
      { id: '2', time: '2026-12-11T00:00:00Z', activity: 'Consent to application', kind: 'consent', targetName: 'V', targetId: 'sp-v', initiatedBy: 'bob@x.test', result: 'failure' },
      { id: '3', time: '2026-12-12T00:00:00Z', activity: 'Add owner to application', kind: 'owner', targetName: 'V', targetId: 'sp-v', initiatedBy: 'c', result: 'success' },
    ];
    const t = consentTimeline([app!], audits);
    expect(t.map((e) => [e.who, e.source])).toEqual([['ann@x.test', 'audit'], ['An admin', 'grant']]);
  });
});
