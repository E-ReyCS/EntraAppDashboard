/**
 * Where Graph usage comes from: a Log Analytics workspace that receives
 * Microsoft Graph activity logs (queried live, read-only), or the same query
 * run in the Azure portal and exported as CSV.
 */
import { parseCsv } from '../metadata/metadata';
import type { GraphUsageData, GraphUsageRow, GrantKind } from './analyze';
import { ReadClient } from '../api/readClient';

export const LOG_ANALYTICS = 'https://api.loganalytics.io';

/** Read-only Log Analytics client: POST only to the query endpoint. */
export function logAnalyticsClient(getToken: () => Promise<string>, fetchImpl?: typeof fetch) {
  return new ReadClient({
    allow: /^https:\/\/api\.loganalytics\.io\/v1\/workspaces\//,
    postAllow: [/^https:\/\/api\.loganalytics\.io\/v1\/workspaces\/[0-9a-f-]{36}\/query$/i],
    getToken, fetchImpl,
  });
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isWorkspaceId = (s: string) => GUID.test(s.trim());

/**
 * KQL that aggregates successful Graph calls per app, kind, method and path.
 * IDs are collapsed in the query so the result stays small.
 */
export function usageQuery(appIds: string[], days: number): string {
  const ids = appIds.filter((a) => GUID.test(a)).map((a) => `"${a.toLowerCase()}"`);
  return [
    'MicrosoftGraphActivityLogs',
    `| where TimeGenerated > ago(${Math.max(1, Math.min(90, Math.round(days)))}d)`,
    '| where ResponseStatusCode between (200 .. 399)',
    ...(ids.length ? [`| where tolower(AppId) in (${ids.join(', ')})`] : []),
    '| extend Kind = iff(isempty(UserId), "application", "delegated")',
    '| extend Path = tolower(tostring(split(RequestUri, "?")[0]))',
    '| extend Path = replace_regex(Path, @"^https://[^/]+/(v1\\.0|beta)", "")',
    '| extend Path = replace_regex(Path, @"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "{id}")',
    '| extend Path = replace_regex(Path, @"/[^/]*@[^/]*", "/{id}")',
    '| summarize Calls = count(), LastSeen = max(TimeGenerated) by AppId, Kind, RequestMethod, Path',
    '| top 30000 by Calls',
  ].join('\n');
}

function toRow(appId: unknown, kind: unknown, method: unknown, path: unknown, calls: unknown, lastSeen: unknown): GraphUsageRow | null {
  const a = String(appId ?? '').trim();
  const p = String(path ?? '').trim();
  const m = String(method ?? '').trim().toUpperCase();
  const n = Number(String(calls ?? '').replace(/[,\s]/g, ''));
  if (!a || !p || !m || !Number.isFinite(n)) return null;
  const k: GrantKind = String(kind ?? '').toLowerCase().startsWith('deleg') ? 'delegated' : 'application';
  const t = new Date(String(lastSeen ?? ''));
  return { appId: a, kind: k, method: m, path: p, calls: n, lastSeen: Number.isNaN(t.getTime()) ? '' : t.toISOString() };
}

interface Cols { a: number; k: number; m: number; p: number; c: number; l: number }

/** Column positions by name (case-insensitive); null when a required one is missing. */
function columns(names: string[]): Cols | null {
  const lower = names.map((n) => n.trim().toLowerCase().replace(/\s*\[.*\]$/, ''));
  const i = (n: string) => lower.indexOf(n.toLowerCase());
  const c: Cols = { a: i('AppId'), k: i('Kind'), m: i('RequestMethod'), p: i('Path'), c: i('Calls'), l: i('LastSeen') };
  return c.a < 0 || c.m < 0 || c.p < 0 || c.c < 0 ? null : c;
}

const rowFrom = (r: unknown[], c: Cols) => toRow(r[c.a], c.k >= 0 ? r[c.k] : '', r[c.m], r[c.p], r[c.c], c.l >= 0 ? r[c.l] : '');
const isRow = (x: GraphUsageRow | null): x is GraphUsageRow => !!x;

interface LaResponse { tables?: { columns: { name: string }[]; rows: unknown[][] }[] }

export function parseQueryResponse(res: LaResponse): GraphUsageRow[] {
  const t = res.tables?.[0];
  if (!t) return [];
  const c = columns(t.columns.map((x) => x.name));
  if (!c) throw new Error('The query result is missing AppId, RequestMethod, Path or Calls.');
  return t.rows.map((r) => rowFrom(r, c)).filter(isRow);
}

/** CSV exported from the query in the Azure portal (column names as in usageQuery). */
export function parseUsageCsv(text: string): GraphUsageRow[] {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const head = rows[0];
  if (!head) throw new Error('The file is empty.');
  const c = columns(head);
  if (!c) throw new Error('Expected columns AppId, Kind, RequestMethod, Path, Calls and LastSeen. Export the result of the query shown here.');
  return rows.slice(1).map((r) => rowFrom(r, c)).filter(isRow);
}

export async function queryWorkspace(client: ReadClient, workspaceId: string, appIds: string[], days: number): Promise<GraphUsageData> {
  const id = workspaceId.trim();
  if (!isWorkspaceId(id)) throw new Error('The workspace ID must be a GUID (Log Analytics workspace > Overview > Workspace ID).');
  const res = await client.post<LaResponse>(`${LOG_ANALYTICS}/v1/workspaces/${id}/query`, { query: usageQuery(appIds, days), timespan: `P${days}D` });
  return { source: 'workspace', days, fetchedAt: new Date().toISOString(), rows: parseQueryResponse(res) };
}
