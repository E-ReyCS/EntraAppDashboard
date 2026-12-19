/**
 * Demo only: role holders for escalation paths, plus a couple of Tier-0 apps
 * owned by another app, so the escalation page shows multi-hop paths.
 * Applied after the main generator so the rest of the demo data is unchanged.
 */
import { ROLE_TEMPLATES } from '../config/roles';
import type { AppRecord, Owner, RoleHolder } from '../types';
import { createRng } from './rng';

const T0_PERMS = new Set(['RoleManagement.ReadWrite.Directory', 'AppRoleAssignment.ReadWrite.All', 'Application.ReadWrite.All', 'Directory.ReadWrite.All']);

export function demoEscalation(apps: AppRecord[]): { apps: AppRecord[]; roleHolders: RoleHolder[] } {
  const rng = createRng(31337);
  const isT0 = (a: AppRecord) => a.permissions.some((p) => p.type === 'application' && T0_PERMS.has(p.value));
  const targets = apps.filter((a) => a.appType === 'internal' && isT0(a) && a.spId).sort((a, b) => a.appId.localeCompare(b.appId));
  const ownerApp = apps
    .filter((a) => a.appType === 'internal' && a.spId && !isT0(a) && a.interactive === true && a.technicalOwners.app.some((o) => o.enabled === true))
    .sort((a, b) => a.appId.localeCompare(b.appId))[0];

  const out = apps.map((a) => a);
  if (ownerApp) {
    for (const t of targets.slice(0, 2)) {
      const idx = out.indexOf(t);
      const owner: Owner = { id: ownerApp.spId!, displayName: ownerApp.displayName, kind: 'servicePrincipal', enabled: true };
      out[idx] = { ...t, technicalOwners: { ...t.technicalOwners, sp: [...t.technicalOwners.sp, owner] } };
    }
  }

  const user = (name: string, enabled: boolean | 'unknown' = true) => {
    const [f, l] = name.split(' ');
    return { principalId: rng.uuid(), displayName: name, userPrincipalName: `${f}.${l}@example.test`.toLowerCase(), kind: 'user' as const, enabled };
  };
  const hold = (p: ReturnType<typeof user> | { principalId: string; displayName: string; kind: 'group'; enabled: 'unknown' },
    role: keyof typeof ROLE_TEMPLATES, roleName: string, scope = '/', assignment: RoleHolder['assignment'] = 'active'): RoleHolder =>
    ({ ...p, roleTemplateId: ROLE_TEMPLATES[role], roleName, scope, assignment });

  // One owner of the first target is also a Global Administrator, so they count as an admin, not a gap.
  const firstOwner = targets[0]?.technicalOwners.app.find((o) => o.enabled === true);
  const roleHolders: RoleHolder[] = [
    hold(user('Morgan Ellison'), 'globalAdmin', 'Global Administrator'),
    hold(user('Jamie Okafor'), 'globalAdmin', 'Global Administrator'),
    hold(user('Quinn Lockhart'), 'privilegedRoleAdmin', 'Privileged Role Administrator'),
    hold(user('Rowan Pemberton'), 'applicationAdmin', 'Application Administrator'),
    hold(user('Sage Holloway'), 'applicationAdmin', 'Application Administrator', '/', 'eligible'),
    hold(user('Dakota Brennan'), 'cloudApplicationAdmin', 'Cloud Application Administrator'),
    hold({ principalId: rng.uuid(), displayName: 'App Platform Team', kind: 'group', enabled: 'unknown' }, 'cloudApplicationAdmin', 'Cloud Application Administrator'),
  ];
  if (firstOwner) {
    roleHolders.push({ principalId: firstOwner.id, displayName: firstOwner.displayName, userPrincipalName: firstOwner.userPrincipalName, kind: 'user', enabled: true,
      roleTemplateId: ROLE_TEMPLATES.globalAdmin, roleName: 'Global Administrator', scope: '/', assignment: 'eligible' });
  }
  const scopedTarget = targets[2];
  if (scopedTarget?.appObjectId) {
    roleHolders.push(hold(user('Finley Garrity'), 'applicationAdmin', 'Application Administrator', `/${scopedTarget.appObjectId}`));
  }
  return { apps: out, roleHolders };
}
