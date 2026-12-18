import { describe, expect, it } from 'vitest';
import sample from '../../docs/agent-overrides.sample.json?raw';
import { armClient, foundryClient, powerPlatformClient } from '../api/readClient';
import { agents, type CredentialNode } from './model';
import { applyOverrides, parseOverrides } from './overrides';
import { agentView } from './paths';
import { azureRolePrivilege, graphPermissionPrivilege } from './privilege';
import { copilotStudioGraph } from './providers/copilotStudio';
import { applyAgentIdentities } from './providers/entraAgentId';
import { connectionCredential, findIdentityId, foundryProjectGraph } from './providers/foundry';
import { applyAzureReach } from './reach/azure';
import { scoreAgent } from './score';

const now = new Date('2026-12-18T00:00:00Z');

describe('Copilot Studio provider', () => {
  const { graph } = copilotStudioGraph([{
    name: 'bot1',
    properties: {
      displayName: 'Helpdesk', authentication: 'Microsoft Entra', sharedWithViewers: { entireTenant: true }, lastPublishedAt: '2026-12-01T00:00:00Z',
      powerPlatformConnectors: [
        { connectorId: 'shared_keyvault', operations: [{ operationId: 'GetSecret', isEnabled: true, connectionProvider: 'Maker', connectionIdSharedByMaker: 'c1' }] },
        { connectorId: 'shared_office365', operations: [{ operationId: 'SendEmailV2', isEnabled: true, connectionProvider: 'User' }] },
        { connectorId: 'shared_custom-5fmcp', operations: [{ operationId: 'InvokeMCP', isEnabled: true }] },
        { connectorId: 'shared_sql', operations: [{ operationId: 'Disabled', isEnabled: false, connectionProvider: 'Maker' }] },
      ],
    },
  }], null);
  const view = agentView(graph, 'agent:cs:bot1')!;

  it('maps connectionProvider to maker, end-user and unknown credentials', () => {
    const kinds = view.credentials.map((c) => c.credential.kind).sort();
    expect(kinds).toEqual(['endUser', 'makerConnection', 'unknown']);
  });
  it('treats the maker Key Vault connector as a path to secrets', () => {
    expect(view.paths.some((p) => p.credential.kind === 'makerConnection' && p.resource.secrets)).toBe(true);
  });
  it('skips disabled operations and flags MCP connectors', () => {
    expect(view.connectors.map((c) => c.label)).not.toContain('SQL Server');
    expect(view.connectors.find((c) => c.kind === 'mcp')).toBeTruthy();
  });
  it('marks auth None as public', () => {
    const g = copilotStudioGraph([{ name: 'b2', properties: { displayName: 'Web', authentication: 'None' } }], null).graph;
    expect(scoreAgent(agentView(g, 'agent:cs:b2')!, now).exposure).toBe('public');
  });
  it('shows missing sharing data as Unknown callers', () => {
    const g = copilotStudioGraph([{ name: 'b3', properties: { displayName: 'Old' } }], null).graph;
    expect(agentView(g, 'agent:cs:b3')!.callers[0]?.principal.kind).toBe('unknown');
  });
});

describe('Foundry provider', () => {
  it('maps documented connection auth types', () => {
    expect(connectionCredential({ credentials: { type: 'AgenticIdentityToken' } })).toBe('agentIdentity');
    expect(connectionCredential({ credentials: { type: 'ProjectManagedIdentity' } })).toBe('managedIdentity');
    expect(connectionCredential({ credentials: { type: 'CustomKeys' } })).toBe('apiKey');
    expect(connectionCredential({ credentials: { type: 'UserEntraToken' } })).toBe('endUser');
    expect(connectionCredential({ credentials: { type: 'None' } })).toBe('none');
    expect(connectionCredential({ credentials: { type: 'SomethingNew' } })).toBe('unknown');
    expect(connectionCredential(undefined)).toBe('unknown');
  });
  it('finds an identity id wherever it sits', () => {
    expect(findIdentityId({ agent_identity: { principal_id: '00000000-0000-4000-8000-000000000001' } })).toBe('00000000-0000-4000-8000-000000000001');
    expect(findIdentityId({ name: 'x' })).toBeUndefined();
  });
  it('marks an MCP server with no stored connection as unknown credential', () => {
    const g = foundryProjectGraph(
      { id: '/subscriptions/s/resourceGroups/r/providers/Microsoft.CognitiveServices/accounts/a/projects/p', name: 'p', endpoint: 'https://a.services.ai.azure.com/api/projects/p' },
      [{ id: 'ag', name: 'ag', versions: { latest: { definition: { tools: [{ type: 'mcp', server_label: 'x', server_url: 'https://mcp.example/sse' }] } } } }],
      [], [{ principalId: 'u1', principalType: 'User', scope: '/subscriptions/s', roleName: 'Azure AI User' }],
    );
    const v = agentView(g, agents(g)[0]!.id)!;
    expect(v.credentials[0]?.credential.kind).toBe('unknown');
    expect(v.callers).toHaveLength(1);
  });
});

describe('Entra Agent ID', () => {
  it('adds unclaimed identities as Other agents and keeps owner none vs unknown apart', () => {
    const g = applyAgentIdentities({ nodes: {}, edges: [] }, [
      { id: 'i1', displayName: 'orphan', owners: [] },
      { id: 'i2', displayName: 'no-owner-data' },
    ], true, null);
    const [a1, a2] = agents(g);
    expect(a1?.platform).toBe('other');
    expect(a1?.owner).toBeNull();
    expect(a2?.owner).toBe('unknown');
  });
});

describe('Azure reach', () => {
  it('ignores legacy access policies on RBAC vaults and reads them otherwise', () => {
    const g = { nodes: {}, edges: [] };
    const cred: CredentialNode = { id: 'c', type: 'credential', kind: 'managedIdentity', label: 'mi', principalId: 'p1', source: 'api' };
    (g.nodes as Record<string, CredentialNode>)['c'] = cred;
    applyAzureReach(g, [cred], [], [
      { id: '/subscriptions/s/resourceGroups/r/providers/Microsoft.KeyVault/vaults/kv-rbac', name: 'kv-rbac', rbac: true, objectId: 'p1', secrets: ['get'] },
      { id: '/subscriptions/s/resourceGroups/r/providers/Microsoft.KeyVault/vaults/kv-old', name: 'kv-old', rbac: false, objectId: 'P1', secrets: ['get', 'list'] },
    ], new Map());
    const res = Object.values(g.nodes).filter((n) => (n as { type: string }).type === 'resource');
    expect(res.map((r) => (r as { label: string }).label)).toEqual(['Key Vault kv-old']);
  });
  it('classifies roles and Graph permissions', () => {
    expect(azureRolePrivilege('Key Vault Secrets User', '/subscriptions/s/resourceGroups/r/providers/Microsoft.KeyVault/vaults/v')).toEqual({ privilege: 'critical', secrets: true });
    expect(azureRolePrivilege('Owner', '/subscriptions/s').privilege).toBe('critical');
    expect(azureRolePrivilege('Reader', '/subscriptions/s').privilege).toBe('low');
    expect(azureRolePrivilege('Storage Blob Data Reader', '/subscriptions/s').privilege).toBe('high');
    expect(graphPermissionPrivilege('Directory.Read.All')).toBe('critical');
    expect(graphPermissionPrivilege('Mail.Read')).toBe('high');
    expect(graphPermissionPrivilege('Sites.Selected')).toBe('low');
  });
});

describe('overrides', () => {
  const base = copilotStudioGraph([{ name: 'b', properties: { displayName: 'Sales', sharedWithViewers: { entireTenant: true }, powerPlatformConnectors: [{ connectorId: 'shared_tools-5fmcp', operations: [{ operationId: 'InvokeMCP' }] }] } }], null).graph;
  const file = parseOverrides(JSON.stringify({ version: 1, agents: [
    { agent: 'Sales', owner: 'Taylor Rasmussen', note: 'Approved by CISO until Q2', credentials: [{ connector: 'mcp', kind: 'servicePrincipal', label: 'MCP backend SP', reach: [{ label: 'Key Vault kv-mcp', privilege: 'critical', secrets: true }] }] },
    { agent: 'Missing agent' },
  ] }));

  it('replaces the unknown credential and is idempotent', () => {
    const once = applyOverrides(base, file);
    const twice = applyOverrides(once.graph, file);
    expect(once.unmatched).toEqual(['Missing agent']);
    const v1 = agentView(once.graph, 'agent:cs:b')!;
    const v2 = agentView(twice.graph, 'agent:cs:b')!;
    expect(v1.credentials.map((c) => c.credential.kind)).toEqual(['servicePrincipal']);
    expect(v2.credentials.length).toBe(v1.credentials.length);
    expect(v2.paths.length).toBe(v1.paths.length);
    expect(v1.agent.notes).toContain('Exception: Approved by CISO until Q2');
    expect(scoreAgent(v1, now).touchesSecrets).toBe(true);
    // Source graph is untouched.
    expect(agentView(base, 'agent:cs:b')!.credentials[0]?.credential.kind).toBe('unknown');
  });
  it('rejects malformed files with a readable message', () => {
    expect(() => parseOverrides('{"agents":[{"credentials":[]}]}')).toThrow(/agent/);
    expect(() => parseOverrides('{"agents":[{"agent":"x","credentials":[{"kind":"root"}]}]}')).toThrow(/kind/);
  });
});

describe('read-only clients', () => {
  const tok = async () => 't';
  it('refuse POSTs other than the query endpoints, and other hosts', async () => {
    const fetchImpl = (async () => new Response('{}', { status: 200 })) as typeof fetch;
    const arm = armClient(tok, fetchImpl);
    await expect(arm.post('https://management.azure.com/subscriptions/s/providers/Microsoft.Authorization/roleAssignments/x?api-version=1', {})).rejects.toThrow(/non-query/);
    await expect(arm.get('https://evil.example/x')).rejects.toThrow(/outside/);
    await expect(arm.post('https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01', {})).resolves.toEqual({});
    await expect(powerPlatformClient(tok, fetchImpl).post('https://api.powerplatform.com/environmentmanagement/environments?api-version=1', {})).rejects.toThrow(/non-query/);
    await expect(foundryClient(tok, fetchImpl).post('https://a.services.ai.azure.com/api/projects/p/agents?api-version=v1', {})).rejects.toThrow(/non-query/);
  });
  it('reports CORS/network failures as blocked', async () => {
    const fetchImpl = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
    await expect(foundryClient(tok, fetchImpl).get('https://a.services.ai.azure.com/api/projects/p/agents?api-version=v1')).rejects.toMatchObject({ blocked: true });
  });
});

describe('sample overrides file', () => {
  it('parses', () => {
    expect(parseOverrides(sample).agents).toHaveLength(2);
  });
});
