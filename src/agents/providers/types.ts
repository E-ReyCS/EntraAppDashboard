/**
 * One provider per agent platform. To add self-hosted agents later, write a
 * new provider that returns an AgentGraph and add it to PROVIDERS in collect.ts.
 */
import type { ReadClient } from '../../api/readClient';
import { ApiError } from '../../api/readClient';
import { GraphError, type GraphClient } from '../../graph/client';
import type { AgentGraph, AgentSourceResult, SourceStatus } from '../model';

export interface AgentCollectContext {
  graph: GraphClient;
  /** null when the source is off or its API isn't consented. */
  arm: ReadClient | null;
  pp: ReadClient | null;
  foundry: ReadClient | null;
  now: Date;
  progress: (step: string, done?: number, total?: number) => void;
  /** Last sign-in per appId from the main collection; null = unavailable. */
  signInByAppId: Map<string, string> | null;
}

export interface ProviderOutput {
  graph: AgentGraph;
  source: AgentSourceResult;
  warnings: string[];
}

export interface AgentProvider {
  id: string;
  label: string;
  /** `prior` = graph built by providers that ran earlier (Entra Agent ID enriches it). */
  collect(ctx: AgentCollectContext, prior: AgentGraph): Promise<ProviderOutput>;
}

/** Turn an API failure into a source status and a message that says what's needed. */
export function failure(e: unknown, label: string, needs: string): { status: SourceStatus; detail: string } {
  if (e instanceof ApiError && e.blocked) {
    return { status: 'blocked', detail: `${label}: the browser blocked the call (CORS or network). This API may not allow calls from a web page. Shown as Unknown.` };
  }
  if ((e instanceof ApiError || e instanceof GraphError) && e.isForbidden) {
    return { status: 'denied', detail: `${label}: access denied (${e.status}). Needs ${needs}.` };
  }
  const name = e instanceof Error ? e.name : '';
  if (name === 'InteractionRequiredAuthError' || /consent|AADSTS65001|interaction_required/i.test(e instanceof Error ? e.message : '')) {
    return { status: 'denied', detail: `${label}: no consent for this API yet. Grant admin consent for ${needs}, then sign in again.` };
  }
  return { status: 'error', detail: `${label}: ${e instanceof Error ? e.message : 'unknown error'}.` };
}

export const isGuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function humanizeConnector(id: string): string {
  const known: Record<string, string> = {
    shared_office365: 'Office 365 Outlook', shared_sharepointonline: 'SharePoint', shared_onedriveforbusiness: 'OneDrive for Business',
    shared_sql: 'SQL Server', shared_azureblob: 'Azure Blob Storage', shared_keyvault: 'Azure Key Vault', shared_azurekeyvault: 'Azure Key Vault',
    shared_commondataservice: 'Dataverse', shared_commondataserviceforapps: 'Dataverse', shared_office365users: 'Office 365 Users',
    shared_teams: 'Microsoft Teams', shared_excelonlinebusiness: 'Excel Online (Business)', shared_http: 'HTTP', shared_webcontents: 'HTTP with Entra ID',
    shared_azuread: 'Microsoft Entra ID', shared_servicenow: 'ServiceNow', shared_salesforce: 'Salesforce',
  };
  if (known[id.toLowerCase()]) return known[id.toLowerCase()]!;
  return id.replace(/^shared_/i, '').replace(/-5f[0-9a-f]+$/i, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
