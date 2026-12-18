import {
  node, type AgentGraph, type AgentNode, type ConnectorNode, type CredentialNode, type Edge, type PrincipalNode, type ResourceNode,
} from './model';

export interface Caller { principal: PrincipalNode; edge: Edge }
export interface Reach { resource: ResourceNode; edge: Edge }
export interface CredentialUse {
  credential: CredentialNode;
  /** RUNS_AS edges (one per connector the credential is used for). */
  edges: Edge[];
  connectors: ConnectorNode[];
  reach: Reach[];
}

/** One end-to-end path through the graph. */
export interface AgentPath {
  agent: AgentNode;
  credential: CredentialNode;
  resource: ResourceNode;
  runsAs: Edge;
  access: Edge;
}

export interface AgentView {
  agent: AgentNode;
  callers: Caller[];
  credentials: CredentialUse[];
  connectors: ConnectorNode[];
  paths: AgentPath[];
}

/** Pre-index edges once; views for every agent are then cheap. */
export function indexGraph(g: AgentGraph) {
  const out = new Map<string, Edge[]>();
  const inn = new Map<string, Edge[]>();
  for (const e of g.edges) {
    (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    (inn.get(e.to) ?? inn.set(e.to, []).get(e.to)!).push(e);
  }
  return { out: (id: string) => out.get(id) ?? [], inn: (id: string) => inn.get(id) ?? [] };
}

export type GraphIndex = ReturnType<typeof indexGraph>;

export function agentView(g: AgentGraph, agentId: string, idx: GraphIndex = indexGraph(g)): AgentView | null {
  const agent = node(g, agentId, 'agent');
  if (!agent) return null;
  const callers: Caller[] = idx.inn(agentId)
    .filter((e) => e.type === 'CAN_INVOKE')
    .flatMap((edge) => { const p = node(g, edge.from, 'principal'); return p ? [{ principal: p, edge }] : []; });

  const outEdges = idx.out(agentId);
  const connectors = outEdges.filter((e) => e.type === 'USES').flatMap((e) => { const c = node(g, e.to, 'connector'); return c ? [c] : []; });

  const byCred = new Map<string, CredentialUse>();
  for (const e of outEdges.filter((x) => x.type === 'RUNS_AS')) {
    const credential = node(g, e.to, 'credential');
    if (!credential) continue;
    let use = byCred.get(credential.id);
    if (!use) {
      const reach = idx.out(credential.id)
        .filter((x) => x.type === 'HAS_ACCESS')
        .flatMap((edge) => { const r = node(g, edge.to, 'resource'); return r ? [{ resource: r, edge }] : []; });
      use = { credential, edges: [], connectors: [], reach };
      byCred.set(credential.id, use);
    }
    use.edges.push(e);
    if (e.via) { const c = node(g, e.via, 'connector'); if (c && !use.connectors.includes(c)) use.connectors.push(c); }
  }
  const credentials = [...byCred.values()];
  const paths: AgentPath[] = credentials.flatMap((u) => u.reach.map((r) => ({ agent, credential: u.credential, resource: r.resource, runsAs: u.edges[0]!, access: r.edge })));
  return { agent, callers, credentials, connectors, paths };
}

/** Every principal → agent → credential → resource path ending at one resource. */
export function pathsTo(g: AgentGraph, resourceId: string, idx: GraphIndex = indexGraph(g)): { caller: Caller; path: AgentPath }[] {
  const out: { caller: Caller; path: AgentPath }[] = [];
  for (const access of idx.inn(resourceId).filter((e) => e.type === 'HAS_ACCESS')) {
    for (const runsAs of idx.inn(access.from).filter((e) => e.type === 'RUNS_AS')) {
      const view = agentView(g, runsAs.from, idx);
      if (!view) continue;
      for (const path of view.paths.filter((p) => p.resource.id === resourceId && p.credential.id === access.from)) {
        for (const caller of view.callers) out.push({ caller, path });
      }
    }
  }
  return out;
}
