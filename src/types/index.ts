/** Normalized data model shared by demo data, live collectors and scoring. */
import type { AgentDataset } from '../agents/model';

export const UNKNOWN = 'unknown' as const;
export type Unknown = typeof UNKNOWN;
/** true / false / Unknown. Unknown is never guessed and never counts as passing. */
export type Tri = boolean | Unknown;

export type AppType = 'microsoft' | 'internal' | 'thirdParty';
export type PermTier = 'critical' | 'high' | 'sensitive' | 'other';
export type Band = 'low' | 'medium' | 'high' | 'critical';
export type Severity = Band;

export type SsoMode = 'saml' | 'oidc' | 'password' | 'linked' | 'notSupported' | 'none' | Unknown;

export type SectionId =
  | 'overview'
  | 'drift'
  | 'escalation'
  | 'incident'
  | 'workloadCa'
  | 'rightSizing'
  | 'inventory'
  | 'permissions'
  | 'credentials'
  | 'sso'
  | 'provisioning'
  | 'stale'
  | 'ownership'
  | 'vendors'
  | 'modernization'
  | 'agents'
  | 'reports'
  | 'settings';

export interface Owner {
  id: string;
  displayName: string;
  userPrincipalName?: string;
  enabled: Tri;
  deleted?: boolean;
  /** What kind of object owns the app. Missing = user (older data, demo). */
  kind?: PrincipalKind;
}

export type PrincipalKind = 'user' | 'servicePrincipal' | 'group' | 'other';

/** Someone holding a directory role that can take over apps (see config/roles.ts). */
export interface RoleHolder {
  principalId: string;
  displayName: string;
  userPrincipalName?: string;
  kind: PrincipalKind;
  enabled: Tri;
  roleName: string;
  roleTemplateId: string;
  /** "/" = tenant-wide, otherwise "/<object id>" of the app or service principal in scope. */
  scope: string;
  assignment: 'active' | 'eligible';
}

export interface Credential {
  id: string;
  appId: string;
  source: 'sp' | 'app';
  kind: 'certificate' | 'secret';
  usage: 'samlSigning' | 'clientAuth' | 'other';
  displayName?: string;
  thumbprint?: string;
  start: string; // ISO
  end: string; // ISO
  isActiveSigningCert: boolean;
}

export interface PermissionGrant {
  resourceAppId: string;
  resourceName: string;
  value: string; // e.g. "Mail.Send"
  type: 'application' | 'delegated';
  consent: 'admin' | 'user';
  /** Number of users who consented, for user-consent delegated grants. */
  userConsentCount?: number;
  /** When an application permission was granted (app role assignment date). Delegated grants carry no date. */
  grantedAt?: string;
}

export interface DirectoryRoleHeld {
  roleName: string;
  privileged: boolean;
}

export interface CaCoverage {
  included: Tri;
  excluded: Tri;
  mfaEnforced: Tri;
  policyIds: string[];
}

export type Criticality = 'low' | 'medium' | 'high' | 'critical';

export interface AppMetadata {
  businessOwner: string | Unknown;
  criticality: Criticality | Unknown;
  internetFacing: Tri;
  documented: Tri;
  ssoCapable: Tri;
  lastReview: string | Unknown; // ISO date
  notes?: string;
}

export interface ProvisioningInfo {
  status: 'ok' | 'quarantine' | 'error' | Unknown;
  failures7d: number;
}

export interface AppRecord {
  appId: string;
  spId?: string;
  appObjectId?: string;
  displayName: string;
  publisherName?: string;
  verifiedPublisher: boolean;
  appOwnerOrganizationId?: string;
  appType: AppType;
  signInAudience?: string;
  accountEnabled: boolean;
  createdDateTime?: string;
  ssoMode: SsoMode;
  preferredTokenSigningKeyThumbprint?: string;
  assignmentRequired: boolean;
  assignedPrincipals: number;
  /** Whether people sign in to it. false = daemon / API-only, so SSO, MFA and CA findings don't apply. */
  interactive: Tri;
  /** Number of distinct users who signed in recently (for Modernization ranking). */
  activeUsers: number | Unknown;
  credentials: Credential[];
  permissions: PermissionGrant[];
  directoryRoles: DirectoryRoleHeld[];
  technicalOwners: { sp: Owner[]; app: Owner[] };
  ca: CaCoverage;
  lastSignIn: string | Unknown | null; // ISO date; null = known to have never signed in
  metadata: AppMetadata;
  provisioning?: ProvisioningInfo;
}

export interface Finding {
  id: string; // e.g. "cred.expired"
  category: 'risk' | 'hygiene';
  section: SectionId;
  severity: Severity;
  weight: number;
  title: string;
  detail: string;
  recommendation: string;
  portalLink?: string;
}

export interface ScoreLine {
  label: string;
  points: number;
}

export interface ScoredApp extends AppRecord {
  topTier: PermTier | null;
  risk: { score: number; band: Band; breakdown: ScoreLine[] };
  hygiene: { score: number; rawTotal: number; findings: Finding[] };
}

/** Which tenant-wide data sources were available. Missing ones become "n/a". */
export interface SourceAvailability {
  signInActivity: boolean;
  conditionalAccess: boolean;
  provisioning: boolean;
  metadata: boolean;
}

export interface Dataset {
  source: 'demo' | 'live';
  asOf: string;
  apps: AppRecord[];
  availability: SourceAvailability;
  warnings: string[];
  /** App-management audit events, last 30 days. null = unavailable. */
  audits?: AuditEvent[] | null;
  /** Failed provisioning events, last 7 days. null = unavailable. */
  provisioningEvents?: ProvisioningEventRec[] | null;
  /** Raw custom security attribute values per app (optional feature). */
  csa?: { appId: string; customSecurityAttributes?: Record<string, Record<string, unknown> | null> | null }[];
  /** Conditional Access policies that target workload identities. null = CA unavailable. */
  workloadPolicies?: WorkloadPolicy[] | null;
  /** Holders of app-takeover roles (escalation paths). undefined/null = not collected. */
  roleHolders?: RoleHolder[] | null;
  /** Whether PIM-eligible assignments were included in roleHolders. */
  roleEligibilityCollected?: boolean;
  /** Agent blast radius. undefined/null = not collected (feature off or failed). */
  agents?: AgentDataset | null;
}

export interface WorkloadPolicy {
  id: string;
  name: string;
  state: 'enabled' | 'disabled' | 'reportOnly';
  /** Service principal object IDs, or "ServicePrincipalsInMyTenant". */
  include: string[];
  exclude: string[];
  /** Has a custom security attribute filter, which the dashboard can't evaluate. */
  hasFilter: boolean;
  controls: string[];
  conditions: string[];
}

export type AuditKind = 'newApp' | 'consent' | 'owner' | 'credential' | 'other';

export interface AuditEvent {
  id: string;
  time: string;
  activity: string;
  kind: AuditKind;
  targetName: string;
  targetId?: string;
  initiatedBy: string;
  result: string;
}

export interface ProvisioningEventRec {
  id: string;
  time: string;
  spId?: string;
  appName: string;
  action: string;
  status: string;
  error?: string;
  identity?: string;
}
