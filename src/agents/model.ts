/**
 * Agent blast radius: a small graph of who can invoke an agent, whose
 * credentials it runs on, and what those credentials can reach.
 *
 * Path = Principal -CAN_INVOKE-> Agent -RUNS_AS-> Credential -HAS_ACCESS-> Resource
 *
 * Every provider (Copilot Studio, Foundry, Entra Agent ID, future self-hosted)
 * produces this same shape, and the UI and scoring only read this shape.
 */
import type { Unknown } from '../types';

export type Platform = 'copilotStudio' | 'foundry' | 'other';

/** Where a fact came from. `unknown` = the API couldn't tell us; it is shown, never dropped. */
export type FactSource = 'api' | 'override' | 'unknown';

export type PrincipalKind =
  | 'public' // anonymous, no sign-in
  | 'tenant' // everyone in the organisation
  | 'group'
  | 'user'
  | 'servicePrincipal'
  | 'owner' // only the owner / maker
  | 'unknown';

export type CredentialKind =
  | 'endUser' // delegated / on-behalf-of the caller
  | 'makerConnection' // Power Platform connection stored by the maker
  | 'agentIdentity' // Entra Agent ID identity
  | 'managedIdentity'
  | 'servicePrincipal'
  | 'apiKey'
  | 'unknown';

export type ResourceKind = 'keyVault' | 'graphPermission' | 'azureScope' | 'connectorData' | 'mcpServer' | 'dataSource' | 'unknown';

/** Privilege of a reachable resource. Aligned with the dashboard's risk definition. */
export type Privilege = 'critical' | 'high' | 'low' | 'unknown';

export interface OwnerRef {
  id?: string;
  displayName: string;
  /** false = disabled or deleted account. */
  active: boolean | Unknown;
  deleted?: boolean;
}

export interface PrincipalNode {
  id: string;
  type: 'principal';
  kind: PrincipalKind;
  label: string;
  /** Number of users/groups this node stands for, when it's a summary node. */
  count?: number;
  source: FactSource;
}

export interface AgentNode {
  id: string;
  type: 'agent';
  platform: Platform;
  label: string;
  /** Object ID of the agent's own Entra identity (agent identity / SP / managed identity), if known. */
  identityId?: string;
  identityAppId?: string;
  /** Environment (Power Platform) or project (Foundry). */
  container?: string;
  owner: OwnerRef | Unknown | null; // null = known to have no owner
  /** Maker / creator, when different from the owner. */
  maker?: OwnerRef | Unknown;
  authMode: string | Unknown;
  enabled: boolean | Unknown;
  /** ISO date of last known activity; null = known never. */
  lastActivity: { date: string; kind: 'signIn' | 'published' | 'created' } | Unknown | null;
  channels?: string[];
  portalUrl?: string;
  notes?: string[];
  source: FactSource;
}

export interface CredentialNode {
  id: string;
  type: 'credential';
  kind: CredentialKind;
  label: string;
  /** Entra object ID to look reach up for (SP / agent identity / managed identity). */
  principalId?: string;
  source: FactSource;
}

export interface ConnectorNode {
  id: string;
  type: 'connector';
  kind: 'connector' | 'mcp' | 'tool' | 'knowledge';
  label: string;
  url?: string;
  source: FactSource;
}

export interface ResourceNode {
  id: string;
  type: 'resource';
  kind: ResourceKind;
  label: string;
  privilege: Privilege;
  /** Secret stores and credential vaults. */
  secrets: boolean;
  source: FactSource;
}

export type GraphNode = PrincipalNode | AgentNode | CredentialNode | ConnectorNode | ResourceNode;

export type EdgeType = 'CAN_INVOKE' | 'RUNS_AS' | 'USES' | 'HAS_ACCESS';

export interface Edge {
  type: EdgeType;
  from: string;
  to: string;
  /** Plain-English why, e.g. "Key Vault Secrets User on kv-prod-01 via managed identity". */
  reason: string;
  source: FactSource;
  /** CAN_INVOKE: channel (Teams, web, API). */
  channel?: string;
  /** HAS_ACCESS: role or permission name. */
  role?: string;
  /** RUNS_AS: connector node this credential is used for. */
  via?: string;
}

export interface AgentGraph {
  nodes: Record<string, GraphNode>;
  edges: Edge[];
}

export const emptyGraph = (): AgentGraph => ({ nodes: {}, edges: [] });

export type SourceStatus = 'ok' | 'partial' | 'denied' | 'blocked' | 'off' | 'error';

export interface AgentSourceResult {
  id: string;
  label: string;
  status: SourceStatus;
  detail?: string;
}

export interface AgentDataset {
  graph: AgentGraph;
  sources: AgentSourceResult[];
  warnings: string[];
}

// ---- graph helpers ----------------------------------------------------------

export function addNode<T extends GraphNode>(g: AgentGraph, n: T): T {
  const existing = g.nodes[n.id];
  if (existing) return existing as T;
  g.nodes[n.id] = n;
  return n;
}

export function addEdge(g: AgentGraph, e: Edge): void {
  if (g.edges.some((x) => x.type === e.type && x.from === e.from && x.to === e.to && x.role === e.role && x.channel === e.channel && x.via === e.via)) return;
  g.edges.push(e);
}

/** Merge b into a (nodes already in a win). */
export function mergeGraphs(a: AgentGraph, b: AgentGraph): AgentGraph {
  for (const n of Object.values(b.nodes)) addNode(a, n);
  for (const e of b.edges) addEdge(a, e);
  return a;
}

export function agents(g: AgentGraph): AgentNode[] {
  return Object.values(g.nodes).filter((n): n is AgentNode => n.type === 'agent');
}

export function node<T extends GraphNode['type']>(g: AgentGraph, id: string, type: T): Extract<GraphNode, { type: T }> | undefined {
  const n = g.nodes[id];
  return n && n.type === type ? (n as Extract<GraphNode, { type: T }>) : undefined;
}

export const RUNS_AS_ITSELF: CredentialKind[] = ['makerConnection', 'agentIdentity', 'managedIdentity', 'servicePrincipal', 'apiKey'];

export function credentialMode(kind: CredentialKind): 'itself' | 'user' | 'unknown' {
  if (kind === 'endUser') return 'user';
  if (kind === 'unknown') return 'unknown';
  return 'itself';
}

export const PLATFORM_LABEL: Record<Platform, string> = { copilotStudio: 'Copilot Studio', foundry: 'Foundry', other: 'Other' };

export const CREDENTIAL_LABEL: Record<CredentialKind, string> = {
  endUser: 'End user (delegated)',
  makerConnection: "Maker's stored connection",
  agentIdentity: 'Agent identity',
  managedIdentity: 'Managed identity',
  servicePrincipal: 'Service principal',
  apiKey: 'API key',
  unknown: 'Unknown',
};
