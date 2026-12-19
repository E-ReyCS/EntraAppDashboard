import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING, MS_GRAPH_APP_ID } from '../config/defaults';
import { findRule, normalizeGraphPath } from '../config/graphPermissionMap';
import { demoGraphUsage } from '../demo/graphUsage';
import { demoDataset } from '../demo/generate';
import { scoreApps } from '../scoring';
import { ALL, NOW, cleanApp } from '../scoring/testUtils';
import type { AppRecord, PermissionGrant } from '../types';
import { rightSize, type GraphUsageData, type GraphUsageRow } from './analyze';
import { parseQueryResponse, parseUsageCsv, usageQuery } from './source';

const tiers = DEFAULT_SCORING.tiers;
const g = (value: string, type: PermissionGrant['type'] = 'application'): PermissionGrant => ({ resourceAppId: MS_GRAPH_APP_ID, resourceName: 'Microsoft Graph', value, type, consent: 'admin' });
const app = (id: string, perms: PermissionGrant[]): AppRecord => cleanApp({ appId: id, spId: `sp-${id}`, permissions: perms });
const usage = (rows: Partial<GraphUsageRow>[]): GraphUsageData => ({
  source: 'csv', days: 30, fetchedAt: NOW.toISOString(),
  rows: rows.map((r) => ({ appId: 'a', kind: 'application', method: 'GET', path: '/users', calls: 10, lastSeen: '2026-12-10T00:00:00Z', ...r })),
});
const run = (apps: AppRecord[], u: GraphUsageData) => rightSize(scoreApps(apps, DEFAULT_SCORING, NOW, ALL), u, tiers);

describe('normalizeGraphPath', () => {
  it('strips host, version and query, and collapses IDs', () => {
    expect(normalizeGraphPath('https://graph.microsoft.com/v1.0/users/8a7d6c5b-1234-4abc-9def-0123456789ab/messages?$top=5')).toBe('/users/{id}/messages');
    expect(normalizeGraphPath('/beta/users/jo@contoso.com/mailFolders/inbox')).toBe('/users/{id}/mailfolders/inbox');
    expect(normalizeGraphPath('/v1.0/sites/contoso.sharepoint.com,{id},{id}/lists')).toBe('/sites/{id}/lists');
    expect(normalizeGraphPath('/v1.0/drives/b!abcdefghijklmnopqrstuvwxyz/root:/a/b.txt:/content')).toBe('/drives/{id}/root');
    expect(normalizeGraphPath('/v1.0/me')).toBe('/users/{me}');
    expect(normalizeGraphPath('/v1.0/me/messages')).toBe('/users/{id}/messages');
    expect(normalizeGraphPath("/v1.0/users('jo@contoso.com')")).toBe('/users/{id}');
  });

  it('matches specific rules before generic ones', () => {
    expect(findRule('POST', '/users/{id}/sendmail')?.id).toBe('sendMail');
    expect(findRule('GET', '/users/{id}/messages')?.id).toBe('mail');
    expect(findRule('GET', '/users/{id}')?.id).toBe('users');
    expect(findRule('POST', '/groups')?.id).toBe('groupCreate');
    expect(findRule('GET', '/groups')?.id).toBe('groups');
    expect(findRule('GET', '/print/printers')).toBeNull();
  });
});

describe('rightSize', () => {
  it('suggests narrower permissions and flags unused ones', () => {
    const row = run([app('a', [g('Directory.Read.All'), g('Mail.ReadWrite'), g('Sites.Read.All')])], usage([
      { path: '/v1.0/users' },
      { path: '/v1.0/users/8a7d6c5b-1234-4abc-9def-0123456789ab/messages' },
    ]))[0]!;
    expect(row.confidence).toBe('high');
    expect(row.suggested.sort()).toEqual(['Mail.Read', 'User.Read.All']);
    const v = Object.fromEntries(row.perms.map((p) => [p.value, p])) as Record<string, (typeof row.perms)[number]>;
    expect(v['Directory.Read.All']!.verdict).toBe('narrower');
    expect(v['Directory.Read.All']!.replacement).toEqual(['User.Read.All']);
    expect(v['Mail.ReadWrite']!.verdict).toBe('narrower');
    expect(v['Sites.Read.All']!.verdict).toBe('unused');
    expect(row.remove.sort()).toEqual(['Directory.Read.All', 'Mail.ReadWrite', 'Sites.Read.All']);
    expect(row.add.sort()).toEqual(['Mail.Read', 'User.Read.All']);
  });

  it('keeps a write permission when the app writes, and reuses one permission across calls', () => {
    const row = run([app('a', [g('User.ReadWrite.All'), g('User.Read.All')])], usage([
      { path: '/v1.0/users' }, { method: 'PATCH', path: '/v1.0/users/8a7d6c5b-1234-4abc-9def-0123456789ab' },
    ]))[0]!;
    expect(row.suggested).toEqual(['User.ReadWrite.All']);
    expect(row.perms.find((p) => p.value === 'User.Read.All')?.verdict).toBe('narrower');
    expect(row.add).toEqual([]);
  });

  it('does not call permissions unused when some calls are not mapped', () => {
    const row = run([app('a', [g('Mail.Send'), g('Printer.Read.All')])], usage([
      { method: 'POST', path: '/v1.0/users/x@y.com/sendMail' }, { path: '/v1.0/print/printers' },
    ]))[0]!;
    expect(row.confidence).toBe('partial');
    expect(row.unmappedCalls).toBe(10);
    expect(row.perms.find((p) => p.value === 'Printer.Read.All')?.verdict).toBe('unknown');
    expect(row.remove).toEqual([]);
  });

  it('marks everything unused when the app made no Graph calls, and splits delegated from application', () => {
    const rows = run([app('a', [g('Mail.Read'), g('User.Read', 'delegated'), g('Calendars.Read', 'delegated')])], usage([
      { kind: 'delegated', path: '/v1.0/me' },
    ]));
    const appRow = rows.find((r) => r.kind === 'application')!;
    expect(appRow.confidence).toBe('noCalls');
    expect(appRow.remove).toEqual(['Mail.Read']);
    const del = rows.find((r) => r.kind === 'delegated')!;
    // GET /me is explained by User.Read, which is never right-sized.
    expect(del.confidence).toBe('high');
    expect(del.granted).toEqual(['Calendars.Read']);
    expect(del.remove).toEqual(['Calendars.Read']);
  });
});

describe('usage sources', () => {
  it('builds a query limited to the given apps', () => {
    const q = usageQuery(['8A7D6C5B-1234-4ABC-9DEF-0123456789AB', 'not-a-guid'], 30);
    expect(q).toContain('ago(30d)');
    expect(q).toContain('"8a7d6c5b-1234-4abc-9def-0123456789ab"');
    expect(q).not.toContain('not-a-guid');
  });

  it('parses the query API response and a portal CSV export', () => {
    const api = parseQueryResponse({ tables: [{ columns: ['AppId', 'Kind', 'RequestMethod', 'Path', 'Calls', 'LastSeen'].map((name) => ({ name })), rows: [['a', 'application', 'get', '/users', 5, '2026-12-10T00:00:00Z']] }] });
    expect(api).toEqual([{ appId: 'a', kind: 'application', method: 'GET', path: '/users', calls: 5, lastSeen: '2026-12-10T00:00:00.000Z' }]);
    const csv = parseUsageCsv('\uFEFFAppId,Kind,RequestMethod,Path,Calls,"LastSeen [UTC]"\na,delegated,GET,/me,"1,204",12/10/2026 10:00:00 AM\n');
    expect(csv[0]!.kind).toBe('delegated');
    expect(csv[0]!.lastSeen).not.toBe('');
    expect(() => parseUsageCsv('foo,bar\n1,2')).toThrow(/Expected columns/);
  });
});

describe('demo', () => {
  it('produces a mix of verdicts', () => {
    const ds = demoDataset(NOW);
    const rows = rightSize(scoreApps(ds.apps, DEFAULT_SCORING, NOW, ALL), demoGraphUsage(ds.apps, NOW), tiers);
    const verdicts = new Set(rows.flatMap((r) => r.perms.map((p) => p.verdict)));
    expect([...verdicts].sort()).toEqual(['narrower', 'unknown', 'unused', 'used']);
    expect(rows.some((r) => r.confidence === 'noCalls')).toBe(true);
  });
});
