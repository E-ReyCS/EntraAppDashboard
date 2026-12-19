/** Raw Microsoft Graph shapes (only the properties we select). */
import type { RoleHolder } from '../types';

export interface GKeyCredential {
  keyId: string;
  type?: string; // AsymmetricX509Cert, Symmetric
  usage?: string; // Sign, Verify
  displayName?: string | null;
  customKeyIdentifier?: string | null; // base64
  startDateTime?: string | null;
  endDateTime?: string | null;
}

export interface GPasswordCredential {
  keyId: string;
  displayName?: string | null;
  customKeyIdentifier?: string | null;
  startDateTime?: string | null;
  endDateTime?: string | null;
}

export interface GAppRole { id: string; value?: string | null; displayName?: string | null }

export interface GServicePrincipal {
  id: string;
  appId: string;
  displayName: string;
  appOwnerOrganizationId?: string | null;
  publisherName?: string | null;
  verifiedPublisher?: { displayName?: string | null; verifiedPublisherId?: string | null } | null;
  servicePrincipalType?: string | null;
  preferredSingleSignOnMode?: string | null;
  appRoleAssignmentRequired?: boolean;
  accountEnabled?: boolean;
  keyCredentials?: GKeyCredential[];
  passwordCredentials?: GPasswordCredential[];
  tags?: string[];
  notes?: string | null;
  signInAudience?: string | null;
  preferredTokenSigningKeyThumbprint?: string | null;
  appRoles?: GAppRole[];
}

export interface GApplication {
  id: string;
  appId: string;
  displayName: string;
  signInAudience?: string | null;
  createdDateTime?: string | null;
  keyCredentials?: GKeyCredential[];
  passwordCredentials?: GPasswordCredential[];
  verifiedPublisher?: { verifiedPublisherId?: string | null } | null;
}

export interface GOwner {
  id: string;
  '@odata.type'?: string;
  displayName?: string | null;
  userPrincipalName?: string | null;
  accountEnabled?: boolean | null;
}

export interface GOAuth2PermissionGrant {
  id: string;
  clientId: string; // SP object id
  consentType: 'AllPrincipals' | 'Principal';
  principalId?: string | null;
  resourceId: string; // resource SP object id
  scope?: string | null;
}

export interface GAppRoleAssignment {
  id: string;
  appRoleId: string;
  principalId: string;
  principalType?: string;
  resourceId: string;
  resourceDisplayName?: string | null;
  createdDateTime?: string | null;
}

export interface GRoleAssignment { id: string; principalId: string; roleDefinitionId: string; directoryScopeId?: string }
export interface GRoleDefinition { id: string; displayName: string; templateId?: string; isPrivileged?: boolean | null }

export interface GSignInActivity {
  appId: string;
  lastSignInActivity?: { lastSignInDateTime?: string | null } | null;
  delegatedClientSignInActivity?: { lastSignInDateTime?: string | null } | null;
  applicationAuthenticationClientSignInActivity?: { lastSignInDateTime?: string | null } | null;
}

export interface GConditionalAccessPolicy {
  id: string;
  displayName: string;
  state: 'enabled' | 'disabled' | 'enabledForReportingButNotEnforced';
  conditions?: {
    applications?: { includeApplications?: string[]; excludeApplications?: string[] } | null;
    /** Workload identity policies target service principals here. */
    clientApplications?: { includeServicePrincipals?: string[]; excludeServicePrincipals?: string[]; servicePrincipalFilter?: { mode?: string; rule?: string } | null } | null;
    locations?: { includeLocations?: string[]; excludeLocations?: string[] } | null;
    servicePrincipalRiskLevels?: string[];
  } | null;
  grantControls?: {
    builtInControls?: string[];
    authenticationStrength?: { id?: string } | null;
  } | null;
}

export interface GProvisioningEvent {
  id: string;
  activityDateTime: string;
  provisioningAction?: string | null;
  servicePrincipal?: { id?: string; displayName?: string } | null;
  sourceIdentity?: { displayName?: string | null } | null;
  targetIdentity?: { displayName?: string | null } | null;
  provisioningStatusInfo?: { status?: string; errorInformation?: { reason?: string | null; errorCode?: string | null } | null } | null;
}

export interface GDirectoryAudit {
  id: string;
  activityDateTime: string;
  activityDisplayName: string;
  category?: string;
  result?: string;
  initiatedBy?: { user?: { userPrincipalName?: string | null; displayName?: string | null } | null; app?: { displayName?: string | null } | null } | null;
  targetResources?: { id?: string | null; displayName?: string | null; type?: string | null }[];
}

export interface GSyncJob { id: string; templateId?: string; status?: { code?: string; quarantine?: { reason?: string } | null } | null }

/** Everything the collectors gathered, before normalization. */
export interface RawTenant {
  tenantId: string;
  servicePrincipals: GServicePrincipal[];
  applications: GApplication[];
  spOwners: Map<string, GOwner[]>; // by SP object id
  appOwners: Map<string, GOwner[]>; // by application object id
  grants: GOAuth2PermissionGrant[];
  appRoleAssignments: Map<string, GAppRoleAssignment[]>; // by client SP object id
  assignedTo: Map<string, { count: number; capped: boolean }>; // by SP object id
  roleAssignments: GRoleAssignment[];
  roleDefinitions: GRoleDefinition[];
  signIns: GSignInActivity[] | null; // null = unavailable
  caPolicies: GConditionalAccessPolicy[] | null;
  provisioning: GProvisioningEvent[] | null;
  audits?: GDirectoryAudit[] | null;
  /** Provisioning job status by SP object id (only when the optional scope is enabled). */
  syncJobs?: Map<string, GSyncJob[]>;
  /** Holders of app-takeover roles, with names resolved. null = unavailable. */
  roleHolders?: RoleHolder[] | null;
  roleEligibilityCollected?: boolean;
  /** Only when the optional custom security attributes feature is on. */
  csa?: { id: string; appId: string; customSecurityAttributes?: Record<string, Record<string, unknown> | null> | null }[];
}
