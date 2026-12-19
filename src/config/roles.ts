/**
 * Directory roles that can take over an app (add a secret or certificate to it),
 * directly or in one step. Matched by role template ID, which is the same in every tenant.
 * Source: https://learn.microsoft.com/entra/identity/role-based-access-control/permissions-reference
 */
export const ROLE_TEMPLATES = {
  globalAdmin: '62e90394-69f5-4237-9190-012177145e10',
  privilegedRoleAdmin: 'e8611ab8-c189-46e8-94e1-60213ab1f814',
  applicationAdmin: '9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3',
  cloudApplicationAdmin: '158c047a-c907-4556-b7ef-446551a6b5f7',
} as const;

/** Can add credentials to any app (tenant-wide) or to the app in scope. */
export const DIRECT_TAKEOVER_ROLES: ReadonlySet<string> = new Set([
  ROLE_TEMPLATES.globalAdmin, ROLE_TEMPLATES.applicationAdmin, ROLE_TEMPLATES.cloudApplicationAdmin,
]);
/** Can assign itself a takeover role first. */
export const INDIRECT_TAKEOVER_ROLES: ReadonlySet<string> = new Set([ROLE_TEMPLATES.privilegedRoleAdmin]);
export const TAKEOVER_ROLE_IDS: ReadonlySet<string> = new Set([...DIRECT_TAKEOVER_ROLES, ...INDIRECT_TAKEOVER_ROLES]);

/** Same roles by display name, for data that only carries names (app.directoryRoles, demo data). */
export const TAKEOVER_ROLE_NAMES: Record<string, 'direct' | 'indirect'> = {
  'Global Administrator': 'direct',
  'Application Administrator': 'direct',
  'Cloud Application Administrator': 'direct',
  'Privileged Role Administrator': 'indirect',
};

/** Application permissions (app-only) that let an app take over others. */
export const TAKEOVER_APP_PERMISSIONS: Record<string, { mode: 'direct' | 'indirect'; how: string }> = {
  'Application.ReadWrite.All': { mode: 'direct', how: 'can add credentials to any app' },
  'AppRoleAssignment.ReadWrite.All': { mode: 'indirect', how: 'can grant itself Application.ReadWrite.All' },
  'RoleManagement.ReadWrite.Directory': { mode: 'indirect', how: 'can assign itself Application Administrator' },
};
