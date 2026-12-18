/**
 * Agent blast radius scoring weights: the only place they live.
 *
 * Per path: 100 × exposure × credential × privilege.
 * Agent score: worst path + bumps, capped at 100.
 * These values are a proposal (the feature brief gave the shape, not the numbers).
 */
import type { Privilege } from '../agents/model';

export type ExposureLevel = 'public' | 'tenant' | 'groups' | 'owner' | 'unknown';

export interface AgentRiskConfig {
  exposure: Record<ExposureLevel, number>;
  credential: { itself: number; user: number; unknown: number };
  privilege: Record<Privilege, number>;
  bumps: { noOwner: number; ownerInactive: number; inactive: number; unknownCredential: number };
  /** Days without activity (while enabled) before the inactive bump applies. */
  inactiveDays: number;
  /** Minimum score for each level. Below `medium` is Low. */
  levels: { critical: number; high: number; medium: number };
}

export const DEFAULT_AGENT_RISK: AgentRiskConfig = {
  exposure: { public: 1.0, tenant: 0.8, groups: 0.5, owner: 0.2, unknown: 0.8 },
  credential: { itself: 1.0, user: 0.3, unknown: 1.0 },
  privilege: { critical: 1.0, high: 0.7, low: 0.3, unknown: 0.7 },
  bumps: { noOwner: 10, ownerInactive: 10, inactive: 5, unknownCredential: 10 },
  inactiveDays: 90,
  levels: { critical: 70, high: 45, medium: 20 },
};

/**
 * Privilege rules. Keep these lists readable: they decide what counts as
 * "critical" (secrets, write/admin) versus "high" (broad read) versus "low".
 */
export const AGENT_PRIVILEGE_RULES = {
  /** Graph permission patterns that are critical (write/admin). Regex source strings. */
  graphCritical: ['\\.ReadWrite\\.All$', '^Directory\\.', '^RoleManagement\\.', '^Mail\\.Send$', '^Mail\\.ReadWrite$', '^full_access_as_app$', '^AppRoleAssignment\\.', '^Application\\.ReadWrite'],
  /** Graph permission patterns that are broad reads. */
  graphHigh: ['\\.Read\\.All$', '^Mail\\.Read', '^Files\\.Read', '^Sites\\.Read', '^Calendars\\.Read', '^Chat\\.Read', '^ChannelMessage\\.Read'],
  /** Azure roles that grant secret access. */
  azureSecretRoles: ['Key Vault Administrator', 'Key Vault Secrets Officer', 'Key Vault Secrets User', 'Key Vault Crypto Officer', 'Key Vault Crypto User', 'Key Vault Certificates Officer', 'Key Vault Certificate User', 'Key Vault Contributor', 'Key Vault Data Access Administrator'],
  /** Azure roles that are critical at any scope. */
  azureCriticalRoles: ['Owner', 'Contributor', 'User Access Administrator', 'Role Based Access Control Administrator'],
  /** Power Platform connectors whose data is secret material. */
  connectorSecrets: ['shared_keyvault', 'shared_azurekeyvault'],
  /** Connectors that can write or read broadly (mail, files, SQL, HTTP to anything). */
  connectorHigh: ['shared_office365', 'shared_sharepointonline', 'shared_onedriveforbusiness', 'shared_sql', 'shared_azureblob', 'shared_commondataservice', 'shared_commondataserviceforapps', 'shared_office365users', 'shared_teams', 'shared_webcontents', 'shared_http', 'shared_azuread', 'shared_servicenow', 'shared_salesforce'],
  /** Azure AI data-plane roles that let a principal invoke Foundry agents. */
  foundryInvokeRoles: ['Azure AI User', 'Azure AI Developer', 'Azure AI Project Manager', 'Azure AI Account Owner', 'Azure AI Owner', 'Cognitive Services User', 'Cognitive Services OpenAI User', 'Cognitive Services Contributor'],
} as const;
