import type { PermTier } from '../types';

export type TierMap = Record<Exclude<PermTier, 'other'>, string[]>;

/** Permission tiers. Values are permission names; Exchange's full_access_as_app included. */
export const DEFAULT_TIERS: TierMap = {
  critical: [
    'Directory.ReadWrite.All',
    'RoleManagement.ReadWrite.Directory',
    'AppRoleAssignment.ReadWrite.All',
    'Application.ReadWrite.All',
    'User.ReadWrite.All',
    'Group.ReadWrite.All',
    'Policy.ReadWrite.ConditionalAccess',
    'full_access_as_app',
  ],
  high: ['Mail.ReadWrite', 'Mail.Send', 'Files.ReadWrite.All', 'Sites.ReadWrite.All', 'Sites.FullControl.All'],
  sensitive: [
    'Mail.Read',
    'Files.Read.All',
    'Sites.Read.All',
    'Calendars.Read',
    'User.Read.All',
    'Directory.Read.All',
    'AuditLog.Read.All',
  ],
};

export interface HygieneWeights {
  noTechnicalOwner: number;
  noBusinessOwner: number;
  ownerDisabled: number;
  noSso: number;
  noMfa: number;
  noCa: number;
  credExpired: number;
  credExpiring30: number;
  credExpiring90: number;
  usesSecrets: number;
  longSecret: number;
  manyCredentials: number;
  adminConsent: number;
  highRiskPermission: number;
  stale: number;
  deadApp: number;
  openToTenant: number;
  openToTenantSensitive: number;
  noReview: number;
}

export const DEFAULT_HYGIENE: HygieneWeights = {
  noTechnicalOwner: 25,
  noBusinessOwner: 15,
  ownerDisabled: 20,
  noSso: 20,
  noMfa: 20,
  noCa: 15,
  credExpired: 20,
  credExpiring30: 15,
  credExpiring90: 10,
  usesSecrets: 5,
  longSecret: 5,
  manyCredentials: 5,
  adminConsent: 15,
  highRiskPermission: 25,
  stale: 10,
  deadApp: 10,
  openToTenant: 5,
  openToTenantSensitive: 15,
  noReview: 15,
};

/** Risk score points. These were not defined in the brief; defaults are a proposal. */
export interface RiskWeights {
  baseSensitive: number;
  baseHigh: number;
  baseCritical: number;
  applicationType: number;
  tenantAdminConsent: number;
  directoryRole: number;
  privilegedDirectoryRole: number;
  directoryRoleFloor: number;
  unverifiedExternal: number;
  userConsentHighTier: number;
  openAssignmentSensitive: number;
  ownerEscalationPath: number;
  inactive90: number; // negative
}

export const DEFAULT_RISK: RiskWeights = {
  baseSensitive: 20,
  baseHigh: 40,
  baseCritical: 60,
  applicationType: 15,
  tenantAdminConsent: 5,
  directoryRole: 15,
  privilegedDirectoryRole: 25,
  directoryRoleFloor: 40,
  unverifiedExternal: 10,
  userConsentHighTier: 10,
  openAssignmentSensitive: 5,
  ownerEscalationPath: 10,
  inactive90: -10,
};

export interface PostureWeights {
  ownership: number;
  sso: number;
  mfa: number;
  ca: number;
  permissionRisk: number;
  credentialHygiene: number;
  governance: number;
}

export const DEFAULT_POSTURE: PostureWeights = {
  ownership: 20,
  sso: 20,
  mfa: 15,
  ca: 15,
  permissionRisk: 15,
  credentialHygiene: 10,
  governance: 5,
};

export interface ScoringConfig {
  tiers: TierMap;
  hygiene: HygieneWeights;
  risk: RiskWeights;
  posture: PostureWeights;
}

export const DEFAULT_SCORING: ScoringConfig = {
  tiers: DEFAULT_TIERS,
  hygiene: DEFAULT_HYGIENE,
  risk: DEFAULT_RISK,
  posture: DEFAULT_POSTURE,
};

/** Well-known first-party resource app IDs. */
export const MS_GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';
export const MICROSOFT_TENANT_IDS = [
  'f8cdef31-a31e-4b4a-93e4-5f571e91255a', // Microsoft Services
  '72f988bf-86f1-41af-91ab-2d7cd011db47', // Microsoft corp
];
