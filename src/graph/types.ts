/** Raw Microsoft Graph shapes (only the properties we select). */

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
  } | null;
  grantControls?: {
    builtInControls?: string[];
    authenticationStrength?: { id?: string } | null;
  } | null;
}

export interface GProvisioningEvent {
  id: string;
  activityDateTime: string;
  servicePrincipal?: { id?: string; displayName?: string } | null;
  provisioningStatusInfo?: { status?: string } | null;
}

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
}
