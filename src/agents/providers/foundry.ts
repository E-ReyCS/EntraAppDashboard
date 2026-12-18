/**
 * Microsoft Foundry agents.
 * Docs (checked 2026-12-18):
 *  - Agents:      GET {project endpoint}/agents?api-version=v1, scope https://ai.azure.com/.default
 *                 https://learn.microsoft.com/rest/api/microsoft-foundry/aiproject
 *  - Connections: GET {project endpoint}/connections?api-version=v1 (credentials are not returned)
 *  - MCP auth types: https://learn.microsoft.com/azure/foundry/agents/how-to/tools/model-context-protocol
 *  - Agent identity: https://learn.microsoft.com/azure/foundry/agents/concepts/agent-identity
 * Projects and their managed identities come from Azure Resource Graph.
 *
 * The agent and connection object shapes are read defensively: field names we
 * can't find become Unknown rather than guesses.
 */
import { resourceGraph } from '../../api/readClient';
import { AGENT_PRIVILEGE_RULES } from '../../config/agentRisk';
import { UNKNOWN } from '../../types';
import { addEdge, addNode, emptyGraph, type AgentGraph, type CredentialKind } from '../model';
import { failure, isGuid, type AgentProvider } from './types';

export interface FoundryProject {
  id: string; // ARM id
  name: string;
  endpoint: string;
  principalId?: string; // project system-assigned managed identity
}

export interface FoundryConnection {
  id?: string;
  name?: string;
  type?: string;
  target?: string;
  credentials?: { type?: string };
  authType?: string;
}

export type FoundryAgent = Record<string, unknown> & { id?: string; name?: string };

export interface FoundryRoleAssignment { principalId: string; principalType: string; scope: string; roleName: string }

/** Connection auth type → whose credential the tool call runs on. */
export function connectionCredential(c: FoundryConnection | undefined): CredentialKind | 'none' {
  if (!c) return 'unknown';
  const t = String(c.credentials?.type ?? c.authType ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (!t) return 'unknown';
  if (t.includes('agentic') || t.includes('agentidentity')) return 'agentIdentity';
  if (t.includes('managedidentity') || t === 'aad' || t === 'entraid') return 'managedIdentity';
  if (t.includes('userentra') || t.includes('useridentity') || t.includes('passthrough') || t.includes('oauth')) return 'endUser';
  if (t.includes('key') || t === 'sas' || t.includes('custom')) return 'apiKey';
  if (t === 'none' || t === 'anonymous') return 'none';
  return 'unknown';
}

/** Find a GUID-valued identity field on an agent object, wherever the API puts it. */
export function findIdentityId(obj: unknown, depth = 0): string | undefined {
  if (!obj || typeof obj !== 'object' || depth > 4) return undefined;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (/identity/i.test(k)) {
      if (isGuid(v)) return v;
      if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        for (const key of ['principal_id', 'principalId', 'object_id', 'objectId', 'id']) if (isGuid(o[key])) return o[key] as string;
      }
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const found = findIdentityId(v, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

function latestDefinition(a: FoundryAgent): { tools: Record<string, unknown>[]; created?: string } {
  const versions = a.versions as { latest?: { definition?: { tools?: unknown[] }; created_at?: number | string } } | undefined;
  const def = versions?.latest?.definition ?? (a.definition as { tools?: unknown[] } | undefined);
  const tools = Array.isArray(def?.tools) ? (def!.tools as Record<string, unknown>[]) : Array.isArray(a.tools) ? (a.tools as Record<string, unknown>[]) : [];
  const createdRaw = versions?.latest?.created_at ?? (a.created_at as number | string | undefined);
  const created = typeof createdRaw === 'number' ? new Date(createdRaw * 1000).toISOString() : typeof createdRaw === 'string' ? createdRaw : undefined;
  return { tools, created };
}

function deepFind(obj: unknown, key: string, depth = 0): string | undefined {
  if (!obj || typeof obj !== 'object' || depth > 4) return undefined;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k === key && typeof v === 'string') return v;
    const f = deepFind(v, key, depth + 1);
    if (f) return f;
  }
  return undefined;
}

const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };
const NO_REACH_TOOLS = new Set(['code_interpreter', 'file_search', 'function', 'image_generation', 'web_search_preview']);

/** Build the graph for one project's agents. Pure, used by demo data and tests too. */
export function foundryProjectGraph(project: FoundryProject, agentsList: FoundryAgent[], connections: FoundryConnection[], callers: FoundryRoleAssignment[]): AgentGraph {
  const g = emptyGraph();
  const connByKey = new Map<string, FoundryConnection>();
  for (const c of connections) {
    if (c.name) connByKey.set(c.name.toLowerCase(), c);
    if (c.id) connByKey.set(c.id.toLowerCase(), c);
  }
  const findConn = (ref?: string) => {
    if (!ref) return undefined;
    const r = ref.toLowerCase();
    return connByKey.get(r) ?? connByKey.get(r.split('/').pop() ?? r);
  };

  for (const a of agentsList) {
    const key = a.id ?? a.name ?? 'agent';
    const id = `agent:foundry:${project.id.toLowerCase()}/${key}`;
    const label = a.name ?? key;
    const identityId = findIdentityId(a);
    const { tools, created } = latestDefinition(a);
    const notes = ['Published agent apps and their channels (Teams, Microsoft 365) have no documented list API yet, so callers come from Azure roles on the project only.'];
    if (!identityId) notes.push("The API didn't return this agent's Entra identity. Add identityId in agent overrides to look up its access.");

    addNode(g, {
      id, type: 'agent', platform: 'foundry', label, identityId, container: project.name,
      owner: UNKNOWN, authMode: 'Entra ID (Azure RBAC)', enabled: true,
      lastActivity: created ? { date: created, kind: 'created' } : UNKNOWN,
      portalUrl: 'https://ai.azure.com/', notes, source: 'api',
    });

    // ---- who can talk to it: Azure AI data-plane roles on the project or above
    const scope = project.id.toLowerCase();
    for (const ra of callers) {
      if (!scope.startsWith(ra.scope.toLowerCase().replace(/\/$/, ''))) continue;
      const kind = /group/i.test(ra.principalType) ? 'group' : /serviceprincipal/i.test(ra.principalType) ? 'servicePrincipal' : 'user';
      const pid = `p:aad:${ra.principalId}`;
      addNode(g, { id: pid, type: 'principal', kind, label: ra.principalId, source: 'api' });
      addEdge(g, { type: 'CAN_INVOKE', from: pid, to: id, channel: 'Foundry API', role: ra.roleName, reason: `${ra.roleName} at ${ra.scope.toLowerCase() === scope ? 'the project' : 'a parent scope'} lets them call the agent API.`, source: 'api' });
    }

    // ---- the agent's own identity (reach is looked up later)
    const agentCred = identityId ? `cred:sp:${identityId}` : `cred:${id}:identity`;
    const ensureAgentCred = () => {
      if (identityId) addNode(g, { id: agentCred, type: 'credential', kind: 'agentIdentity', label: `Agent identity ${label}`, principalId: identityId, source: 'api' });
      else addNode(g, { id: agentCred, type: 'credential', kind: 'agentIdentity', label: 'Agent identity (not resolved)', source: 'unknown' });
      return agentCred;
    };
    if (identityId) {
      addEdge(g, { type: 'RUNS_AS', from: id, to: ensureAgentCred(), reason: "The agent's own Entra agent identity. Any Azure or Graph access granted to it is reachable.", source: 'api' });
    }

    // ---- tools
    for (const t of tools) {
      const type = String(t.type ?? 'tool');
      if (NO_REACH_TOOLS.has(type)) continue;
      let connId: string;
      let resId: string;
      let resLabel: string;
      let connRef: string | undefined;
      if (type === 'mcp') {
        const url = String(t.server_url ?? '');
        const lbl = String(t.server_label ?? host(url));
        connId = `conn:mcp:${url || lbl}`;
        addNode(g, { id: connId, type: 'connector', kind: 'mcp', label: `MCP: ${lbl}`, url: url || undefined, source: 'api' });
        const allowed = Array.isArray(t.allowed_tools) && t.allowed_tools.length ? `allowed tools: ${(t.allowed_tools as string[]).join(', ')}` : 'all tools the server exposes';
        addEdge(g, { type: 'USES', from: id, to: connId, reason: `MCP server ${host(url)} (${allowed}; approval: ${JSON.stringify(t.require_approval ?? 'always')}).`, source: 'api' });
        resId = `res:mcp:${url || lbl}`;
        resLabel = `MCP server ${host(url) || lbl}`;
        connRef = t.project_connection_id as string | undefined;
      } else {
        connRef = deepFind(t, 'project_connection_id') ?? deepFind(t, 'connection_id');
        const name = String((t[type] as { name?: string } | undefined)?.name ?? t.name ?? type);
        connId = `conn:foundry:${type}:${name}`;
        addNode(g, { id: connId, type: 'connector', kind: 'tool', label: `${type.replace(/_/g, ' ')}${name !== type ? `: ${name}` : ''}`, source: 'api' });
        addEdge(g, { type: 'USES', from: id, to: connId, reason: `Tool of type ${type}.`, source: 'api' });
        resId = `res:tool:${project.id.toLowerCase()}:${type}:${connRef ?? name}`;
        resLabel = `${type.replace(/_/g, ' ')} target${connRef ? ` (${connRef.split('/').pop()})` : ''}`;
      }
      const conn = findConn(connRef);
      const openApiAuth = type === 'openapi' ? String((t.openapi as { auth?: { type?: string } } | undefined)?.auth?.type ?? '') : '';
      let kind: CredentialKind | 'none' = connRef ? connectionCredential(conn) : openApiAuth === 'anonymous' ? 'none' : openApiAuth === 'managed_identity' ? 'managedIdentity' : 'unknown';
      if (type === 'mcp' && !connRef) kind = 'unknown';
      if (kind === 'none') continue;

      let cid: string;
      let credLabel: string;
      if (kind === 'agentIdentity') { cid = ensureAgentCred(); credLabel = 'agent identity'; }
      else if (kind === 'managedIdentity' && project.principalId) {
        cid = `cred:sp:${project.principalId}`;
        addNode(g, { id: cid, type: 'credential', kind: 'managedIdentity', label: `Project managed identity (${project.name})`, principalId: project.principalId, source: 'api' });
        credLabel = 'project managed identity';
      } else if (kind === 'apiKey') {
        cid = `cred:key:${project.id.toLowerCase()}:${conn?.name ?? connRef}`;
        addNode(g, { id: cid, type: 'credential', kind: 'apiKey', label: `API key in connection ${conn?.name ?? connRef}`, source: 'api' });
        credLabel = 'stored API key';
      } else if (kind === 'endUser') {
        cid = `cred:${id}:user`;
        addNode(g, { id: cid, type: 'credential', kind: 'endUser', label: 'Caller (end-user credentials)', source: 'api' });
        credLabel = "caller's own credentials";
      } else {
        cid = `cred:${id}:unknown:${connId}`;
        addNode(g, { id: cid, type: 'credential', kind: 'unknown', label: `Unknown credential for ${resLabel}`, source: 'unknown' });
        credLabel = 'unknown credential';
      }
      const known = kind !== 'unknown' && !(kind === 'managedIdentity' && !project.principalId);
      addEdge(g, {
        type: 'RUNS_AS', from: id, to: cid, via: connId, source: known ? 'api' : 'unknown',
        reason: known ? `Calls ${resLabel} with the ${credLabel}${conn?.name ? ` (connection ${conn.name})` : ''}.`
          : `Couldn't tell which credential ${resLabel} uses${connRef ? ` (connection ${connRef} not readable)` : ' (no stored connection)'}. Needs manual entry.`,
      });
      addNode(g, { id: resId, type: 'resource', kind: type === 'mcp' ? 'mcpServer' : 'dataSource', label: resLabel, privilege: 'unknown', secrets: false, source: 'unknown' });
      addEdge(g, { type: 'HAS_ACCESS', from: cid, to: resId, reason: `Whatever ${resLabel}'s tools expose to this credential. Not discoverable through the API.`, source: 'unknown' });
    }
  }
  return g;
}

const PROJECTS_QUERY = `resources
| where type =~ 'microsoft.cognitiveservices/accounts/projects'
| extend accountId = tolower(substring(id, 0, indexof(tolower(id), '/projects/')))
| join kind=leftouter (resources | where type =~ 'microsoft.cognitiveservices/accounts' | project accountId = tolower(id), subdomain = tostring(properties.customSubDomainName), accountName = name) on accountId
| project id, name, principalId = tostring(identity.principalId), subdomain, accountName, endpoints = properties.endpoints`;

const CALLERS_QUERY = (roles: readonly string[]) => `authorizationresources
| where type =~ 'microsoft.authorization/roleassignments'
| extend principalId = tostring(properties.principalId), principalType = tostring(properties.principalType), scope = tostring(properties.scope), roleGuid = tolower(extract('([0-9a-fA-F-]{36})$', 1, tostring(properties.roleDefinitionId)))
| join kind=inner (authorizationresources | where type =~ 'microsoft.authorization/roledefinitions' | extend roleGuid = tolower(name), roleName = tostring(properties.roleName) | where roleName in~ (${roles.map((r) => `'${r}'`).join(', ')}) | distinct roleGuid, roleName) on roleGuid
| project principalId, principalType, scope, roleName`;

export const foundryProvider: AgentProvider = {
  id: 'foundry',
  label: 'Microsoft Foundry',
  async collect(ctx) {
    const label = this.label;
    if (!ctx.arm || !ctx.foundry) return { graph: emptyGraph(), source: { id: this.id, label, status: 'off' }, warnings: [] };
    const g = emptyGraph();
    const warnings: string[] = [];
    ctx.progress('Foundry projects');
    let projects: FoundryProject[];
    let callers: FoundryRoleAssignment[] = [];
    try {
      const rows = await resourceGraph<{ id: string; name: string; principalId?: string; subdomain?: string; accountName?: string; endpoints?: Record<string, string> }>(ctx.arm, PROJECTS_QUERY);
      projects = rows.map((r) => {
        const proj = r.id.split('/').pop() ?? r.name;
        const fromProps = Object.values(r.endpoints ?? {}).find((u) => typeof u === 'string' && /\.services\.ai\.azure\.com\/api\/projects\//i.test(u));
        return { id: r.id, name: proj, principalId: r.principalId || undefined, endpoint: fromProps ?? `https://${r.subdomain || r.accountName}.services.ai.azure.com/api/projects/${proj}` };
      });
    } catch (e) {
      const f = failure(e, 'Foundry projects (Resource Graph)', 'user_impersonation on Azure Service Management (scope) and Reader on the subscriptions (role)');
      return { graph: g, source: { id: this.id, label, ...f }, warnings: [f.detail] };
    }
    try {
      callers = await resourceGraph<FoundryRoleAssignment>(ctx.arm, CALLERS_QUERY(AGENT_PRIVILEGE_RULES.foundryInvokeRoles));
    } catch (e) { warnings.push(failure(e, 'Foundry callers (role assignments)', 'Reader on the subscriptions').detail); }

    let ok = 0;
    let failed = 0;
    let agentsFound = 0;
    for (const [i, p] of projects.entries()) {
      ctx.progress('Foundry agents', i, projects.length);
      try {
        const list = await ctx.foundry.getAll<FoundryAgent>(`${p.endpoint.replace(/\/$/, '')}/agents?api-version=v1&limit=100`);
        let conns: FoundryConnection[] = [];
        try { conns = await ctx.foundry.getAll<FoundryConnection>(`${p.endpoint.replace(/\/$/, '')}/connections?api-version=v1`); }
        catch (e) { warnings.push(failure(e, `Foundry connections in ${p.name}`, 'a data-plane role such as Azure AI User on the project').detail); }
        const pg = foundryProjectGraph(p, list, conns, callers);
        for (const n of Object.values(pg.nodes)) addNode(g, n);
        for (const e of pg.edges) addEdge(g, e);
        agentsFound += list.length;
        ok++;
      } catch (e) {
        failed++;
        warnings.push(failure(e, `Foundry agents in ${p.name}`, 'a data-plane role such as Azure AI User on the project (scope https://ai.azure.com/user_impersonation)').detail);
      }
    }
    const status = failed && !ok ? (warnings.some((w) => /blocked/.test(w)) ? 'blocked' : 'denied') : failed ? 'partial' : 'ok';
    return { graph: g, source: { id: this.id, label, status, detail: `${agentsFound} agents in ${ok} of ${projects.length} projects` }, warnings };
  },
};
