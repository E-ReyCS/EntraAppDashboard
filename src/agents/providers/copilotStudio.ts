/**
 * Copilot Studio agents from the Power Platform inventory API (tenant-wide, one query).
 * Docs (checked 2026-12-18):
 *  - https://learn.microsoft.com/power-platform/admin/inventory-api
 *  - https://learn.microsoft.com/microsoft-copilot-studio/admin-agent-inventory (field list)
 * Many configuration fields are marked Preview by Microsoft; anything missing becomes Unknown.
 */
import { powerPlatformQuery } from '../../api/readClient';
import { UNKNOWN } from '../../types';
import { connectorPrivilege } from '../privilege';
import { addEdge, addNode, emptyGraph, type AgentGraph, type AgentNode } from '../model';
import { failure, humanizeConnector, type AgentProvider } from './types';

export interface CsOperation {
  operationId?: string;
  isEnabled?: boolean;
  usedAs?: string;
  requiresEndUserConsent?: boolean;
  connectionProvider?: string; // 'User' | 'Maker'
  connectionIdSharedByMaker?: string;
  createdBy?: string;
}

export interface CsAgentRow {
  name: string;
  type?: string;
  environmentName?: string;
  properties?: {
    displayName?: string;
    createdBy?: string;
    ownerId?: string;
    environmentId?: string;
    lastPublishedAt?: string | null;
    createdAt?: string;
    isQuarantined?: boolean;
    entraAgentId?: string;
    entraAppId?: string;
    authentication?: string;
    channels?: string[];
    sharedWithViewers?: { userCount?: number; groupCount?: number; entireTenant?: boolean };
    powerPlatformConnectors?: { connectorId?: string; operations?: CsOperation[] }[];
    capabilitiesCounts?: { distinctPowerPlatformConnectors?: number };
    IsWebSearchEnabledForKnowledge?: boolean;
  };
}

const QUERY = {
  TableName: 'PowerPlatformResources',
  Clauses: [
    { $type: 'where', FieldName: 'type', Operator: '==', Values: ["'microsoft.copilotstudio/agents'"] },
    { $type: 'extend', FieldName: 'joinKey', Expression: 'tolower(tostring(properties.environmentId))' },
    {
      $type: 'join', JoinKind: 'leftouter', LeftColumnName: 'joinKey', RightColumnName: 'joinKey',
      RightTable: {
        TableName: 'PowerPlatformResources',
        Clauses: [
          { $type: 'where', FieldName: 'type', Operator: '==', Values: ["'microsoft.powerplatform/environments'"] },
          { $type: 'project', FieldList: ['joinKey = tolower(name)', 'environmentName = properties.displayName'] },
        ],
      },
    },
  ],
};

/** Build the graph for Copilot Studio rows. Pure, so demo data and tests use it too. */
export function copilotStudioGraph(rows: CsAgentRow[], signInByAppId: Map<string, string> | null): { graph: AgentGraph; warnings: string[] } {
  const g = emptyGraph();
  const warnings: string[] = [];
  for (const row of rows) {
    const p = row.properties ?? {};
    const id = `agent:cs:${row.name}`;
    const label = p.displayName || row.name;
    const signIn = p.entraAppId ? signInByAppId?.get(p.entraAppId) : undefined;
    const lastActivity: AgentNode['lastActivity'] = signIn
      ? { date: signIn, kind: 'signIn' }
      : p.lastPublishedAt ? { date: p.lastPublishedAt, kind: 'published' } : UNKNOWN;
    const notes: string[] = [];
    if (p.capabilitiesCounts?.distinctPowerPlatformConnectors && p.capabilitiesCounts.distinctPowerPlatformConnectors > (p.powerPlatformConnectors?.length ?? 0)) {
      notes.push(`Inventory lists ${p.powerPlatformConnectors?.length ?? 0} of ${p.capabilitiesCounts.distinctPowerPlatformConnectors} connectors (Microsoft caps the list at 200).`);
    }
    if (!p.lastPublishedAt) notes.push('Not published yet (draft), or publish date not reported.');

    addNode(g, {
      id, type: 'agent', platform: 'copilotStudio', label,
      identityId: p.entraAgentId || undefined,
      identityAppId: p.entraAppId || undefined,
      container: row.environmentName || p.environmentId,
      // Resolved to a name and state later (owners step); Unknown until then.
      owner: p.ownerId ? { id: p.ownerId, displayName: p.ownerId, active: UNKNOWN } : UNKNOWN,
      maker: p.createdBy ? { id: p.createdBy, displayName: p.createdBy, active: UNKNOWN } : UNKNOWN,
      authMode: p.authentication ?? UNKNOWN,
      enabled: p.isQuarantined ? false : p.lastPublishedAt ? true : UNKNOWN,
      lastActivity,
      channels: p.channels,
      portalUrl: p.environmentId ? `https://copilotstudio.microsoft.com/environments/${p.environmentId}/bots/${row.name}/overview` : undefined,
      notes,
      source: 'api',
    });

    // ---- who can talk to it
    const channels = p.channels?.length ? p.channels.join(', ') : 'published channels';
    if (p.authentication === undefined && !p.sharedWithViewers) {
      addNode(g, { id: 'p:unknown', type: 'principal', kind: 'unknown', label: 'Unknown', source: 'unknown' });
      addEdge(g, { type: 'CAN_INVOKE', from: 'p:unknown', to: id, reason: 'The inventory did not report authentication or sharing for this agent.', source: 'unknown' });
    }
    if (p.authentication?.toLowerCase() === 'none') {
      addNode(g, { id: 'p:public', type: 'principal', kind: 'public', label: 'Anyone (no sign-in)', source: 'api' });
      addEdge(g, { type: 'CAN_INVOKE', from: 'p:public', to: id, channel: channels, reason: `Authentication is set to None, so anyone who reaches ${channels} can chat without signing in.`, source: 'api' });
    }
    const s = p.sharedWithViewers;
    if (s?.entireTenant) {
      addNode(g, { id: 'p:tenant', type: 'principal', kind: 'tenant', label: 'Everyone in org', source: 'api' });
      addEdge(g, { type: 'CAN_INVOKE', from: 'p:tenant', to: id, channel: channels, reason: 'Shared with the entire tenant.', source: 'api' });
    } else if (s) {
      if (s.groupCount) {
        addNode(g, { id: `p:${id}:groups`, type: 'principal', kind: 'group', label: `${s.groupCount} group${s.groupCount === 1 ? '' : 's'}`, count: s.groupCount, source: 'api' });
        addEdge(g, { type: 'CAN_INVOKE', from: `p:${id}:groups`, to: id, channel: channels, reason: `Shared with ${s.groupCount} group${s.groupCount === 1 ? '' : 's'} (names need the Dataverse bot record; not read yet).`, source: 'api' });
      }
      if (s.userCount) {
        addNode(g, { id: `p:${id}:users`, type: 'principal', kind: 'user', label: `${s.userCount} user${s.userCount === 1 ? '' : 's'}`, count: s.userCount, source: 'api' });
        addEdge(g, { type: 'CAN_INVOKE', from: `p:${id}:users`, to: id, channel: channels, reason: `Shared with ${s.userCount} individual user${s.userCount === 1 ? '' : 's'}.`, source: 'api' });
      }
    }
    if (s || p.authentication) {
      addNode(g, { id: `p:${id}:owner`, type: 'principal', kind: 'owner', label: 'Owner and editors', source: 'api' });
      addEdge(g, { type: 'CAN_INVOKE', from: `p:${id}:owner`, to: id, reason: 'Owners and editors can always test the agent.', source: 'api' });
    }

    // ---- the agent's own Entra identity
    if (p.entraAgentId) {
      const cid = `cred:sp:${p.entraAgentId}`;
      addNode(g, { id: cid, type: 'credential', kind: 'agentIdentity', label: `Agent identity ${label}`, principalId: p.entraAgentId, source: 'api' });
      addEdge(g, { type: 'RUNS_AS', from: id, to: cid, reason: "The agent's own Entra agent identity. Any Graph or Azure access granted to it is reachable through the agent.", source: 'api' });
    }

    // ---- connectors and whose credentials each one uses
    for (const c of p.powerPlatformConnectors ?? []) {
      if (!c.connectorId) continue;
      const ops = (c.operations ?? []).filter((o) => o.isEnabled !== false);
      if (ops.length === 0) continue;
      const name = humanizeConnector(c.connectorId);
      const isMcp = /mcp/i.test(c.connectorId) || ops.some((o) => /mcp/i.test(o.operationId ?? ''));
      const allKnowledge = ops.every((o) => o.usedAs === 'Knowledge');
      const connId = `conn:pp:${c.connectorId}`;
      addNode(g, { id: connId, type: 'connector', kind: isMcp ? 'mcp' : allKnowledge ? 'knowledge' : 'connector', label: isMcp ? `MCP: ${name}` : name, source: 'api' });
      addEdge(g, { type: 'USES', from: id, to: connId, reason: `${ops.length} operation${ops.length === 1 ? '' : 's'}: ${ops.map((o) => o.operationId).filter(Boolean).slice(0, 5).join(', ')}`, source: 'api' });

      const priv = connectorPrivilege(c.connectorId);
      const groups = new Map<string, CsOperation[]>();
      for (const o of ops) {
        const key = o.connectionProvider === 'Maker' ? `maker:${o.connectionIdSharedByMaker ?? 'unknown'}` : o.connectionProvider === 'User' ? 'user' : 'unknown';
        (groups.get(key) ?? groups.set(key, []).get(key)!).push(o);
      }
      for (const [key, gops] of groups) {
        const opNames = gops.map((o) => o.operationId).filter(Boolean).slice(0, 3).join(', ') || 'operations';
        if (key.startsWith('maker:')) {
          const connectionId = key.slice(6);
          const cid = `cred:maker:${connectionId === 'unknown' ? `${id}:${c.connectorId}` : connectionId}`;
          addNode(g, { id: cid, type: 'credential', kind: 'makerConnection', label: `Maker's ${name} connection`, source: 'api' });
          addEdge(g, { type: 'RUNS_AS', from: id, to: cid, via: connId, reason: `${opNames} run on the maker's stored ${name} connection, not the caller's.`, source: 'api' });
          const rid = `res:pp:maker:${cid}`;
          addNode(g, { id: rid, type: 'resource', kind: priv.secrets ? 'keyVault' : 'connectorData', label: `${name}: whatever the maker's account can reach`, privilege: priv.privilege, secrets: priv.secrets, source: priv.privilege === 'unknown' ? 'unknown' : 'api' });
          addEdge(g, { type: 'HAS_ACCESS', from: cid, to: rid, role: name, reason: `Everything the maker's account can do in ${name}, available to anyone who can chat with the agent.`, source: 'api' });
        } else if (key === 'user') {
          const cid = `cred:${id}:user`;
          addNode(g, { id: cid, type: 'credential', kind: 'endUser', label: 'Caller (end-user credentials)', source: 'api' });
          addEdge(g, { type: 'RUNS_AS', from: id, to: cid, via: connId, reason: `${opNames} ask the person chatting to sign in to ${name} with their own account.`, source: 'api' });
          const rid = `res:pp:user:${c.connectorId}`;
          addNode(g, { id: rid, type: 'resource', kind: priv.secrets ? 'keyVault' : 'connectorData', label: `${name}: the caller's own data`, privilege: priv.privilege === 'unknown' ? 'low' : priv.privilege, secrets: priv.secrets, source: 'api' });
          addEdge(g, { type: 'HAS_ACCESS', from: cid, to: rid, role: name, reason: `Limited to what the caller can already do in ${name}.`, source: 'api' });
        } else {
          const cid = `cred:${id}:unknown:${c.connectorId}`;
          addNode(g, { id: cid, type: 'credential', kind: 'unknown', label: `Unknown credential for ${name}`, source: 'unknown' });
          addEdge(g, { type: 'RUNS_AS', from: id, to: cid, via: connId, reason: `The inventory didn't say whose credentials ${opNames} use. Needs manual entry.`, source: 'unknown' });
          const rid = `res:pp:unknown:${id}:${c.connectorId}`;
          addNode(g, { id: rid, type: 'resource', kind: isMcp ? 'mcpServer' : 'connectorData', label: `${name}: unknown reach`, privilege: priv.privilege, secrets: priv.secrets, source: 'unknown' });
          addEdge(g, { type: 'HAS_ACCESS', from: cid, to: rid, role: name, reason: 'Unknown: needs manual entry in agent overrides.', source: 'unknown' });
        }
      }
    }
    if (p.IsWebSearchEnabledForKnowledge) {
      addNode(g, { id: 'conn:web', type: 'connector', kind: 'knowledge', label: 'Public web search', source: 'api' });
      addEdge(g, { type: 'USES', from: id, to: 'conn:web', reason: 'Web search is a knowledge source (reads public data only).', source: 'api' });
    }
  }
  return { graph: g, warnings };
}

export const copilotStudioProvider: AgentProvider = {
  id: 'copilotStudio',
  label: 'Copilot Studio (Power Platform inventory)',
  async collect(ctx) {
    const label = this.label;
    if (!ctx.pp) return { graph: emptyGraph(), source: { id: this.id, label, status: 'off' }, warnings: [] };
    ctx.progress('Copilot Studio agents');
    try {
      const rows = await powerPlatformQuery<CsAgentRow>(ctx.pp, QUERY);
      const { graph, warnings } = copilotStudioGraph(rows, ctx.signInByAppId);
      return { graph, source: { id: this.id, label, status: 'ok', detail: `${rows.length} agents` }, warnings };
    } catch (e) {
      const f = failure(e, label, 'ResourceQuery.Resources.Read on the Power Platform API (scope) and Global Reader, Power Platform Administrator or AI Reader (role)');
      return { graph: emptyGraph(), source: { id: this.id, label, ...f }, warnings: [f.detail] };
    }
  },
};
