import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { ROLE_TEMPLATES } from '../config/roles';
import { demoDataset } from '../demo/generate';
import { scoreApps } from '../scoring';
import { cleanApp as makeApp } from '../scoring/testUtils';
import type { AppRecord, Owner, RoleHolder, ScoredApp } from '../types';
import { describePath, findEscalationPaths, targetReasons } from './paths';

const tiers = DEFAULT_SCORING.tiers;
const NOW = new Date('2026-12-19T00:00:00Z');
const avail = { signInActivity: true, conditionalAccess: true, provisioning: true, metadata: true };
const score = (apps: AppRecord[]): ScoredApp[] => scoreApps(apps, DEFAULT_SCORING, NOW, avail);
const person = (id: string, over: Partial<Owner> = {}): Owner => ({ id, displayName: id, enabled: true, kind: 'user', ...over });
const appPerm = (value: string) => ({ resourceAppId: 'g', resourceName: 'Microsoft Graph', value, type: 'application' as const, consent: 'admin' as const });
const holder = (id: string, role: keyof typeof ROLE_TEMPLATES, scope = '/', over: Partial<RoleHolder> = {}): RoleHolder => ({
  principalId: id, displayName: id, kind: 'user', enabled: true, roleName: role, roleTemplateId: ROLE_TEMPLATES[role], scope, assignment: 'active', ...over,
});

describe('targetReasons', () => {
  it('counts critical application permissions and privileged roles, not delegated ones', () => {
    const [a] = score([makeApp({ permissions: [appPerm('Directory.ReadWrite.All'), { ...appPerm('User.ReadWrite.All'), type: 'delegated' }] })]);
    expect(targetReasons(a!, tiers)).toEqual(['Directory.ReadWrite.All (application)']);
    const [b] = score([makeApp({ directoryRoles: [{ roleName: 'Global Administrator', privileged: true }] })]);
    expect(targetReasons(b!, tiers)).toEqual(['Global Administrator (directory role)']);
    const [c] = score([makeApp({ permissions: [appPerm('Mail.Send')] })]);
    expect(targetReasons(c!, tiers)).toEqual([]);
    expect(targetReasons(c!, tiers, true)).toEqual(['Mail.Send (application)']);
  });
});

describe('findEscalationPaths', () => {
  const target = makeApp({ appId: 'T', spId: 'sp-T', appObjectId: 'obj-T', displayName: 'Tier0 Sync', permissions: [appPerm('RoleManagement.ReadWrite.Directory')],
    technicalOwners: { app: [person('alice')], sp: [person('alice'), { id: 'sp-B', displayName: 'Build Bot', enabled: true, kind: 'servicePrincipal' }] } });
  const bot = makeApp({ appId: 'B', spId: 'sp-B', displayName: 'Build Bot', permissions: [], technicalOwners: { app: [person('bob'), person('carol', { enabled: false })], sp: [] } });

  it('finds direct owners, owner apps and their owners', () => {
    const res = findEscalationPaths(score([target, bot]), [], tiers);
    expect(res.targets).toHaveLength(1);
    const t = res.targets[0]!;
    const described = t.paths.map(describePath);
    expect(described).toContain('alice (user) → owns the app registration of → Tier0 Sync');
    expect(described).toContain('bob (user) → owns the app registration of → Build Bot → owns the enterprise app of → Tier0 Sync');
    // alice owns both objects: listed once
    expect(t.paths.filter((p) => p.origin.id === 'alice')).toHaveLength(1);
    expect(t.people.map((p) => p.id).sort()).toEqual(['alice', 'bob', 'carol']);
    expect(t.ownerApps).toBe(1);
    expect(t.findings.map((f) => f.text).join('|')).toMatch(/2 people without an admin role/);
    expect(t.findings.map((f) => f.text).join('|')).toMatch(/1 disabled or deleted owner/);
    // RoleManagement.ReadWrite.Directory makes it a tenant-wide controller too
    expect(t.severity).toBe('critical');
    expect(res.tenantWide.find((c) => c.principal.appId === 'T')).toMatchObject({ via: 'appPermission', indirect: true });
  });

  it('treats tenant-wide admins as admins, and adds admins scoped to the app', () => {
    const res = findEscalationPaths(score([target, bot]), [
      holder('alice', 'globalAdmin'),
      holder('dave', 'applicationAdmin', '/obj-T'),
      holder('erin', 'privilegedRoleAdmin', '/', { assignment: 'eligible' }),
    ], tiers);
    const t = res.targets[0]!;
    expect(t.nonAdminPeople.map((p) => p.id).sort()).toEqual(['bob', 'carol', 'dave']);
    expect(t.paths.find((p) => p.origin.id === 'dave')?.steps[0]).toMatchObject({ via: 'scopedRole', detail: 'applicationAdmin' });
    expect(res.tenantWide.find((c) => c.principal.id === 'erin')).toMatchObject({ indirect: true, detail: 'privilegedRoleAdmin (PIM eligible)' });
    expect(res.roleDataAvailable).toBe(true);
  });

  it('stops at the depth limit and never loops', () => {
    const a = makeApp({ appId: 'A', spId: 'sp-A', permissions: [appPerm('Application.ReadWrite.All')], technicalOwners: { app: [{ id: 'sp-C', displayName: 'C', enabled: true, kind: 'servicePrincipal' }], sp: [] } });
    const c = makeApp({ appId: 'C', spId: 'sp-C', permissions: [], technicalOwners: { app: [{ id: 'sp-A', displayName: 'A', enabled: true, kind: 'servicePrincipal' }], sp: [] } });
    const res = findEscalationPaths(score([a, c]), null, tiers);
    expect(res.targets[0]!.paths).toHaveLength(1);
    expect(res.roleDataAvailable).toBe(false);
  });

  it('finds multi-hop paths in demo data', () => {
    const ds = demoDataset(NOW);
    const res = findEscalationPaths(score(ds.apps), ds.roleHolders, tiers);
    expect(res.targets.length).toBeGreaterThan(5);
    expect(res.targets.some((t) => t.ownerApps > 0)).toBe(true);
    expect(res.targets.some((t) => t.paths.some((p) => p.steps[0]!.via === 'scopedRole'))).toBe(true);
    expect(res.tenantWide.some((c) => c.via === 'tenantRole')).toBe(true);
    expect(res.tenantWide.some((c) => c.via === 'appPermission')).toBe(true);
  });
});
