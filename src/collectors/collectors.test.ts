import { describe, expect, it } from 'vitest';
import { GraphClient } from '../graph/client';
import { normalizeTenant } from '../normalize';
import { collectTenant } from './index';

const TENANT = 'aaaaaaaa-0000-4000-8000-000000000000';

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Fake Graph: routes by path; CA and sign-ins can be forced to 403. */
function fakeGraph(opts: { caForbidden?: boolean; signInsForbidden?: boolean } = {}) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const path = url.pathname;
    calls.push(`${init?.method ?? 'GET'} ${path}`);
    if (init?.method === 'POST' && path === '/v1.0/$batch') {
      const { requests } = JSON.parse(String(init.body)) as { requests: { id: string; url: string }[] };
      return json(200, { responses: requests.map((r) => {
        if (r.url.includes('/owners')) return { id: r.id, status: 200, body: { value: r.id === 'sp:sp-a' ? [{ id: 'u1', displayName: 'Owner', accountEnabled: true }] : [] } };
        if (r.url.includes('/appRoleAssignments')) return { id: r.id, status: 200, body: { value: r.id === 'sp-a' ? [{ id: 'x', appRoleId: 'role-1', principalId: 'sp-a', resourceId: 'sp-graph' }] : [] } };
        if (r.url.includes('/appRoleAssignedTo')) return { id: r.id, status: 200, body: { value: [{ id: '1' }, { id: '2' }] } };
        return { id: r.id, status: 404, body: { error: { code: 'NotFound' } } };
      }) });
    }
    if (path === '/v1.0/servicePrincipals') {
      // Two pages to exercise paging.
      if (!url.searchParams.has('$skiptoken')) {
        return json(200, {
          value: [{ id: 'sp-graph', appId: '00000003-0000-0000-c000-000000000000', displayName: 'Microsoft Graph', appOwnerOrganizationId: 'f8cdef31-a31e-4b4a-93e4-5f571e91255a', appRoles: [{ id: 'role-1', value: 'Directory.ReadWrite.All' }] }],
          '@odata.nextLink': 'https://graph.microsoft.com/v1.0/servicePrincipals?$skiptoken=2',
        });
      }
      return json(200, { value: [
        { id: 'sp-a', appId: 'app-a', displayName: 'App A', appOwnerOrganizationId: TENANT },
        { id: 'sp-mi', appId: 'app-mi', displayName: 'Identity', servicePrincipalType: 'ManagedIdentity', appOwnerOrganizationId: TENANT },
      ] });
    }
    if (path === '/v1.0/applications') return json(200, { value: [{ id: 'obj-a', appId: 'app-a', displayName: 'App A' }] });
    if (path === '/v1.0/oauth2PermissionGrants') return json(200, { value: [] });
    if (path === '/v1.0/roleManagement/directory/roleAssignments') return json(200, { value: [] });
    if (path === '/v1.0/roleManagement/directory/roleDefinitions') return json(200, { value: [] });
    if (path === '/beta/reports/servicePrincipalSignInActivities') {
      return opts.signInsForbidden ? json(403, { error: { code: 'Authentication_RequestFromNonPremiumTenantOrB2CTenant' } }) : json(200, { value: [] });
    }
    if (path === '/v1.0/identity/conditionalAccess/policies') return opts.caForbidden ? json(403, { error: { code: 'AccessDenied' } }) : json(200, { value: [] });
    if (path === '/v1.0/auditLogs/provisioning') return json(200, { value: [] });
    if (path === '/v1.0/auditLogs/directoryAudits') return json(200, { value: [{ id: 'd1', activityDateTime: '2026-12-10T00:00:00Z', activityDisplayName: 'Add owner to application' }] });
    return json(404, {});
  }) as unknown as typeof fetch;
  return { client: new GraphClient({ getToken: async () => 't', fetchImpl, sleep: async () => {} }), calls };
}

describe('collectTenant', () => {
  it('collects every source, pages, batches and normalizes', async () => {
    const { client, calls } = fakeGraph();
    const steps: string[] = [];
    const res = await collectTenant(client, TENANT, (p) => steps.push(p.step));
    expect(res.warnings).toEqual([]);
    expect(res.availability).toEqual({ signInActivity: true, conditionalAccess: true, provisioning: true, metadata: false });
    // Managed identity filtered out; Microsoft first-party skipped for per-app calls.
    expect(res.raw.servicePrincipals.map((s) => s.id)).toEqual(['sp-graph', 'sp-a']);
    expect(calls.every((c) => !c.startsWith('POST') || c === 'POST /v1.0/$batch')).toBe(true);
    expect(steps).toContain('Owners');
    expect(res.raw.audits).toHaveLength(1);
    const { apps } = normalizeTenant(res.raw);
    const a = apps.find((x) => x.appId === 'app-a')!;
    expect(a.technicalOwners.sp.map((o) => o.displayName)).toEqual(['Owner']);
    expect(a.permissions[0]).toMatchObject({ value: 'Directory.ReadWrite.All', type: 'application' });
    expect(a.assignedPrincipals).toBe(2);
  });

  it('keeps going when Conditional Access and sign-in activity are forbidden', async () => {
    const { client } = fakeGraph({ caForbidden: true, signInsForbidden: true });
    const res = await collectTenant(client, TENANT);
    expect(res.availability.conditionalAccess).toBe(false);
    expect(res.availability.signInActivity).toBe(false);
    expect(res.warnings).toHaveLength(2);
    expect(res.warnings.join(' ')).toMatch(/Policy\.Read\.All/);
    expect(res.warnings.join(' ')).toMatch(/AuditLog\.Read\.All/);
    const { apps } = normalizeTenant(res.raw);
    expect(apps.find((x) => x.appId === 'app-a')!.lastSignIn).toBe('unknown');
  });
});

describe('collectRoleHolders', () => {
  it('keeps only app-takeover roles and resolves names with batched GETs', async () => {
    const posts: string[] = [];
    const fetchImpl = (async (_input: string, init?: RequestInit) => {
      const { requests } = JSON.parse(String(init?.body)) as { requests: { id: string; url: string; method: string }[] };
      posts.push(...requests.map((r) => `${r.method} ${r.url}`));
      return json(200, { responses: requests.map((r) => (r.id === 'u-gone'
        ? { id: r.id, status: 404, body: { error: { code: 'NotFound' } } }
        : { id: r.id, status: 200, body: { id: r.id, '@odata.type': r.id === 'g1' ? '#microsoft.graph.group' : '#microsoft.graph.user', displayName: `Name ${r.id}`, accountEnabled: true } })) });
    }) as typeof fetch;
    const client = new GraphClient({ getToken: async () => 't', fetchImpl, sleep: async () => {} });
    const { collectRoleHolders } = await import('./index');
    const defs = [
      { id: 'd-ga', displayName: 'Global Administrator', templateId: '62e90394-69f5-4237-9190-012177145e10' },
      { id: 'd-cloud', displayName: 'Cloud Application Administrator', templateId: '158c047a-c907-4556-b7ef-446551a6b5f7' },
      { id: 'd-user', displayName: 'User Administrator', templateId: 'fe930be7-5e62-47db-91af-98c3a49a38b1' },
    ];
    const holders = await collectRoleHolders(client, defs, [
      { id: '1', principalId: 'u1', roleDefinitionId: 'd-ga', directoryScopeId: '/' },
      { id: '2', principalId: 'u2', roleDefinitionId: 'd-user', directoryScopeId: '/' },
      { id: '3', principalId: 'g1', roleDefinitionId: 'd-cloud', directoryScopeId: '/obj-x' },
      { id: '4', principalId: 'u1', roleDefinitionId: 'd-ga', directoryScopeId: '/' },
    ], [{ id: '5', principalId: 'u-gone', roleDefinitionId: 'd-cloud' }]);
    expect(posts.every((p) => p.startsWith('GET /directoryObjects/'))).toBe(true);
    expect(holders.map((h) => [h.principalId, h.roleName, h.scope, h.assignment, h.kind])).toEqual([
      ['u1', 'Global Administrator', '/', 'active', 'user'],
      ['g1', 'Cloud Application Administrator', '/obj-x', 'active', 'group'],
      ['u-gone', 'Cloud Application Administrator', '/', 'eligible', 'other'],
    ]);
  });
});
