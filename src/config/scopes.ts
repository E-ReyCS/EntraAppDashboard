/** All delegated Microsoft Graph scopes the app may request, in one place. */
export const BASE_SCOPES = [
  'Application.Read.All',
  'Directory.Read.All',
  'AuditLog.Read.All', // sign-in activity, directory audits, provisioning logs
  'Policy.Read.All', // Conditional Access
] as const;

/** Requested only when the matching feature is turned on in Settings. */
export const OPTIONAL_SCOPES = {
  provisioningJobs: 'Synchronization.Read.All',
  customSecurityAttributes: 'CustomSecAttributeAssignment.Read.All',
  /** Agent blast radius: list Entra Agent ID agent identities (Graph v1.0). */
  agentIdentities: 'AgentIdentity.Read.All',
  /** Escalation paths: include PIM-eligible holders of app-takeover roles (needs Entra ID P2). */
  roleEligibility: 'RoleEligibilitySchedule.Read.Directory',
} as const;

/**
 * Agent blast radius uses three more APIs. Each is a separate token audience,
 * so each is a separate delegated permission on the same app registration.
 * All are delegated: the dashboard reads as the signed-in operator.
 */
export const AGENT_API_SCOPES = {
  /** Power Platform API: tenant-wide inventory query (Copilot Studio agents). */
  powerPlatform: 'https://api.powerplatform.com/ResourceQuery.Resources.Read',
  /** Azure Resource Manager: Resource Graph (role assignments, Key Vaults, Foundry projects). */
  arm: 'https://management.azure.com/user_impersonation',
  /** Foundry project data plane: list agents and connections. */
  foundry: 'https://ai.azure.com/user_impersonation',
} as const;

/**
 * Right-sizing: query Microsoft Graph activity logs in a Log Analytics workspace.
 * The user also needs Log Analytics Reader (or Reader) on the workspace.
 */
export const LOG_ANALYTICS_SCOPE = 'https://api.loganalytics.io/Data.Read';

export type AgentApi = keyof typeof AGENT_API_SCOPES;

// Note: the brief listed Reports.Read.All. It is not needed: the sign-in activity
// report (servicePrincipalSignInActivities) lists AuditLog.Read.All as least privileged.
