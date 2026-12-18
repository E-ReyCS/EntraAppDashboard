/**
 * Demo agents (all names invented). Built through the same pure functions the
 * live providers use, so the demo exercises the real graph code.
 */
import { addEdge, addNode, mergeGraphs, type AgentDataset, type CredentialNode } from '../agents/model';
import { applyAgentIdentities } from '../agents/providers/entraAgentId';
import { copilotStudioGraph, type CsAgentRow, type CsOperation } from '../agents/providers/copilotStudio';
import { foundryProjectGraph, type FoundryAgent, type FoundryProject } from '../agents/providers/foundry';
import { applyAzureReach } from '../agents/reach/azure';
import { graphPermissionPrivilege } from '../agents/privilege';
import { addDays } from '../lib/dates';

const SUB = '11111111-2222-3333-4444-555555555555';
const RG = `/subscriptions/${SUB}/resourceGroups`;
const ENV = 'Default-0f1e2d3c';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const op = (operationId: string, connectionProvider?: 'User' | 'Maker', usedAs = 'Tool', connectionIdSharedByMaker?: string): CsOperation =>
  ({ operationId, isEnabled: true, usedAs, connectionProvider, connectionIdSharedByMaker });

export function demoAgents(now: Date): AgentDataset {
  const iso = (days: number) => addDays(now, -days).toISOString();
  const cs = (n: number, name: string, p: Partial<NonNullable<CsAgentRow['properties']>>): CsAgentRow => ({
    name: id(900 + n), environmentName: n % 3 === 0 ? 'Finance (Prod)' : 'Default environment',
    properties: { displayName: name, environmentId: ENV, ownerId: id(100 + n), createdBy: id(100 + n), lastPublishedAt: iso(5 + n), authentication: 'Microsoft Entra', channels: ['Teams'], ...p },
  });

  const rows: CsAgentRow[] = [
    cs(1, 'IT Helpdesk Assistant', {
      sharedWithViewers: { entireTenant: true }, entraAgentId: id(501), channels: ['Teams', 'SharePoint'],
      powerPlatformConnectors: [
        { connectorId: 'shared_keyvault', operations: [op('GetSecret', 'Maker', 'Tool', id(701))] },
        { connectorId: 'shared_servicenow', operations: [op('CreateRecord', 'Maker', 'Tool', id(702)), op('GetRecords', 'Maker', 'Tool', id(702))] },
        { connectorId: 'shared_office365users', operations: [op('UserProfile_V2', 'User')] },
      ],
    }),
    cs(2, 'HR Policy Q&A', {
      sharedWithViewers: { groupCount: 1 }, channels: ['Teams'],
      powerPlatformConnectors: [{ connectorId: 'shared_sharepointonline', operations: [op('GetFileContent', 'User', 'Knowledge')] }],
    }),
    cs(3, 'Expense Approver Bot', {
      sharedWithViewers: { groupCount: 3, userCount: 4 },
      powerPlatformConnectors: [
        { connectorId: 'shared_sql', operations: [op('ExecuteProcedure_V2', 'Maker', 'Tool', id(703))] },
        { connectorId: 'shared_office365', operations: [op('SendEmailV2', 'User')] },
      ],
    }),
    cs(4, 'Public Website Concierge', {
      authentication: 'None', channels: ['Website', 'Direct Line'], sharedWithViewers: { entireTenant: false, userCount: 0, groupCount: 0 },
      powerPlatformConnectors: [{ connectorId: 'shared_commondataserviceforapps', operations: [op('ListRecords', 'Maker', 'Tool', id(704))] }],
    }),
    cs(5, 'Sales Pipeline Copilot', {
      sharedWithViewers: { entireTenant: true }, ownerId: id(199),
      powerPlatformConnectors: [
        { connectorId: 'shared_salesforce', operations: [op('GetItems', 'User')] },
        { connectorId: 'shared_contoso-5fmcp-20tools-5f1a2b3c', operations: [op('InvokeMCP')] },
      ],
    }),
    cs(6, 'Onboarding Buddy', {
      sharedWithViewers: { groupCount: 2 }, lastPublishedAt: iso(200),
      powerPlatformConnectors: [{ connectorId: 'shared_teams', operations: [op('PostMessageToConversation', 'User')] }],
    }),
    cs(7, 'Facilities Request Agent', {
      sharedWithViewers: { userCount: 0, groupCount: 0 }, lastPublishedAt: null,
      powerPlatformConnectors: [{ connectorId: 'shared_excelonlinebusiness', operations: [op('AddRowV2', 'Maker', 'Tool', id(705))] }],
    }),
    cs(8, 'Legal Contract Reviewer', {
      sharedWithViewers: { groupCount: 1 }, entraAgentId: id(508),
      powerPlatformConnectors: [{ connectorId: 'shared_onedriveforbusiness', operations: [op('GetFileContentByPath', 'User', 'Knowledge')] }],
    }),
  ];
  // Last sign-in per agent identity appId (demo).
  const signIns = new Map([[id(601), iso(2)], [id(608), iso(130)]]);
  const g = copilotStudioGraph(rows, signIns).graph;

  // Foundry
  const proj: FoundryProject = { id: `${RG}/rg-ai/providers/Microsoft.CognitiveServices/accounts/aif-ops/projects/ops-agents`, name: 'ops-agents', endpoint: 'https://aif-ops.services.ai.azure.com/api/projects/ops-agents', principalId: id(550) };
  const proj2: FoundryProject = { id: `${RG}/rg-research/providers/Microsoft.CognitiveServices/accounts/aif-research/projects/research`, name: 'research', endpoint: 'https://aif-research.services.ai.azure.com/api/projects/research', principalId: id(551) };
  const fa = (name: string, identity: string | null, tools: unknown[], daysAgo: number): FoundryAgent => ({
    id: name, name, ...(identity ? { agent_identity: { principal_id: identity } } : {}),
    versions: { latest: { created_at: Math.floor(addDays(now, -daysAgo).getTime() / 1000), definition: { kind: 'prompt', model: 'gpt-4.1', tools } } },
  });
  mergeGraphs(g, foundryProjectGraph(proj, [
    fa('incident-responder', id(520), [
      { type: 'mcp', server_label: 'azure-ops', server_url: 'https://mcp-ops.contoso-internal.example/mcp', project_connection_id: 'ops-mcp-mi' },
    ], 12),
    fa('cost-report-agent', id(521), [{ type: 'azure_ai_search', azure_ai_search: { indexes: [{ project_connection_id: 'search-costs' }] } }], 40),
    fa('ticket-triage', null, [{ type: 'mcp', server_label: 'jira', server_url: 'https://mcp.jira-partner.example/sse' }], 20),
  ], [
    { name: 'ops-mcp-mi', type: 'RemoteTool_Preview', target: 'https://mcp-ops.contoso-internal.example/mcp', credentials: { type: 'ProjectManagedIdentity' } },
    { name: 'search-costs', type: 'CognitiveSearch', target: 'https://srch-costs.search.windows.net', credentials: { type: 'AgenticIdentityToken' } },
  ], [
    { principalId: id(301), principalType: 'Group', scope: proj.id, roleName: 'Azure AI User' },
    { principalId: id(302), principalType: 'User', scope: proj.id, roleName: 'Azure AI Developer' },
  ]));
  mergeGraphs(g, foundryProjectGraph(proj2, [
    fa('paper-summarizer', id(530), [{ type: 'mcp', server_label: 'github', server_url: 'https://api.githubcopilot.com/mcp', project_connection_id: 'gh-pat' }], 3),
    fa('literature-scout', id(531), [{ type: 'mcp', server_label: 'work-iq', server_url: 'https://workiq.example/mcp', project_connection_id: 'workiq-user' }], 8),
  ], [
    { name: 'gh-pat', type: 'CustomKeys', credentials: { type: 'CustomKeys' } },
    { name: 'workiq-user', type: 'RemoteTool_Preview', credentials: { type: 'UserEntraToken' } },
  ], [
    { principalId: id(303), principalType: 'Group', scope: `/subscriptions/${SUB}`, roleName: 'Azure AI User' },
  ]));

  // Entra agent identities (two unclaimed ones appear as "Other")
  const ident = (n: number, name: string, owner?: string, enabled = true) => ({
    id: id(n), appId: id(n + 100), displayName: name, accountEnabled: enabled, createdDateTime: iso(90),
    owners: owner ? [{ id: id(150 + n), displayName: owner.replace('(disabled) ', ''), accountEnabled: !owner.startsWith('(disabled)') }] : [],
  });
  mergeGraphs(g, applyAgentIdentities(g, [
    ident(501, 'IT Helpdesk Assistant'), ident(508, 'Legal Contract Reviewer'),
    ident(520, 'incident-responder', 'Rowan Kincaid'), ident(521, 'cost-report-agent', '(disabled) Jamie Ellison'),
    ident(530, 'paper-summarizer', 'Sage Okafor'), ident(531, 'literature-scout', 'Sage Okafor'),
    ident(540, 'nightly-reconciler', undefined), ident(541, 'calendar-scheduler-poc', 'Parker Lockhart'),
  ], true, new Map([[id(601), iso(2)], [id(620), iso(1)], [id(640), iso(1)], [id(641), iso(160)]])));

  // Graph permissions on identities
  const graphPerm = (cred: string, value: string) => {
    const rid = `res:graph:demo:${value}`;
    addNode(g, { id: rid, type: 'resource', kind: 'graphPermission', label: value, privilege: graphPermissionPrivilege(value), secrets: false, source: 'api' });
    const c = g.nodes[cred];
    addEdge(g, { type: 'HAS_ACCESS', from: cred, to: rid, role: value, reason: `${value} application permission on Microsoft Graph, tenant-wide, via ${c?.label ?? cred}.`, source: 'api' });
  };
  graphPerm(`cred:sp:${id(501)}`, 'User.Read.All');
  graphPerm(`cred:sp:${id(540)}`, 'Mail.ReadWrite');
  graphPerm(`cred:sp:${id(540)}`, 'Files.Read.All');
  graphPerm(`cred:sp:${id(541)}`, 'Calendars.ReadWrite');
  graphPerm(`cred:sp:${id(508)}`, 'Sites.Selected');

  // Azure roles and Key Vault policies
  const creds = Object.values(g.nodes).filter((n): n is CredentialNode => n.type === 'credential' && !!n.principalId);
  applyAzureReach(g, creds, [
    { principalId: id(550), scope: `${RG}/rg-prod/providers/Microsoft.KeyVault/vaults/kv-prod-01`, roleName: 'Key Vault Secrets User' },
    { principalId: id(550), scope: `${RG}/rg-prod`, roleName: 'Contributor' },
    { principalId: id(521), scope: `${RG}/rg-finance/providers/Microsoft.Storage/storageAccounts/stcostexports`, roleName: 'Storage Blob Data Reader' },
    { principalId: id(540), scope: `/subscriptions/${SUB}`, roleName: 'Reader' },
    { principalId: id(501), scope: `${RG}/rg-it/providers/Microsoft.KeyVault/vaults/kv-it-shared`, roleName: 'Key Vault Secrets Officer' },
  ], [
    { id: `${RG}/rg-legacy/providers/Microsoft.KeyVault/vaults/kv-legacy-apps`, name: 'kv-legacy-apps', rbac: false, objectId: id(550), secrets: ['get', 'list'] },
  ], new Map([[SUB, 'Contoso Production']]));

  // Owners are names in the demo (no Graph lookup).
  for (const n of Object.values(g.nodes)) {
    if (n.type === 'agent' && n.owner && n.owner !== 'unknown' && n.owner.displayName === n.owner.id) {
      const k = Number(n.owner.id!.slice(-3));
      n.owner = k === 199 ? { id: n.owner.id, displayName: 'Deleted account (former contractor)', active: false, deleted: true } : { id: n.owner.id, displayName: ['Avery Ashby', 'Jordan Brennan', 'Riley Calloway', 'Morgan Delacroix', 'Casey Ellison', 'Quinn Fairbanks', 'Harper Garrity', 'Reese Holloway'][k % 8]!, active: true };
      if (n.maker && n.maker !== 'unknown') n.maker = { ...n.owner };
    }
    if (n.type === 'principal' && n.id.startsWith('p:aad:')) n.label = { [id(301)]: 'SG-Ops-Engineers', [id(302)]: 'Logan Pemberton', [id(303)]: 'SG-All-Researchers' }[n.label] ?? n.label;
  }

  return {
    graph: g,
    sources: [
      { id: 'copilotStudio', label: 'Copilot Studio (Power Platform inventory)', status: 'ok', detail: 'Demo data' },
      { id: 'foundry', label: 'Microsoft Foundry', status: 'ok', detail: 'Demo data' },
      { id: 'entraAgentId', label: 'Entra Agent ID', status: 'ok', detail: 'Demo data' },
      { id: 'azureReach', label: 'Azure roles and Key Vault access', status: 'ok', detail: 'Demo data' },
    ],
    warnings: [],
  };
}
