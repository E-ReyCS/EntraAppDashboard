/**
 * Local metadata (not in Graph): business owner, criticality, internet-facing,
 * documentation, SSO-capable, last review. Keyed by appId. Unknown is explicit.
 */
import { toCsv } from '../lib/csv';
import { UNKNOWN, type AppMetadata, type AppRecord, type Criticality, type Tri } from '../types';

export type MetadataMap = Record<string, Partial<AppMetadata>>;

export const METADATA_FIELDS = ['businessOwner', 'criticality', 'internetFacing', 'documented', 'ssoCapable', 'lastReview', 'notes'] as const;

/** Overlay local metadata on apps. Local values win over values from Graph (custom security attributes). */
export function applyMetadata(apps: AppRecord[], local: MetadataMap): AppRecord[] {
  return apps.map((a) => {
    const m = local[a.appId];
    if (!m) return a;
    const merged: AppMetadata = { ...a.metadata };
    for (const [k, v] of Object.entries(m) as [keyof AppMetadata, AppMetadata[keyof AppMetadata]][]) {
      if (v !== undefined && v !== UNKNOWN && v !== '') (merged as unknown as Record<string, unknown>)[k] = v;
    }
    return { ...a, metadata: merged };
  });
}

function parseTri(v: string): Tri | undefined {
  const s = v.trim().toLowerCase();
  if (['yes', 'true', 'y', '1'].includes(s)) return true;
  if (['no', 'false', 'n', '0'].includes(s)) return false;
  if (s === '' ) return undefined;
  return UNKNOWN;
}

const CRIT: Criticality[] = ['low', 'medium', 'high', 'critical'];

/** Validate and clean one record (from JSON or CSV). Invalid values are dropped, not guessed. */
export function cleanRecord(raw: Record<string, unknown>): Partial<AppMetadata> {
  const out: Partial<AppMetadata> = {};
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'boolean' ? String(v) : '');
  const bo = str(raw.businessOwner);
  if (bo && bo.toLowerCase() !== 'unknown') out.businessOwner = bo;
  const c = str(raw.criticality).toLowerCase();
  if (CRIT.includes(c as Criticality)) out.criticality = c as Criticality;
  for (const k of ['internetFacing', 'documented', 'ssoCapable'] as const) {
    const t = typeof raw[k] === 'boolean' ? (raw[k] as boolean) : parseTri(str(raw[k]));
    if (t !== undefined && t !== UNKNOWN) out[k] = t;
  }
  const r = str(raw.lastReview);
  if (r && !Number.isNaN(new Date(r).getTime())) out.lastReview = new Date(r).toISOString();
  const n = str(raw.notes);
  if (n) out.notes = n.slice(0, 2000);
  return out;
}

export function exportJson(map: MetadataMap): string {
  return JSON.stringify({ format: 'entra-app-dashboard-metadata', version: 1, apps: map }, null, 2);
}

export function exportCsv(map: MetadataMap, names: Record<string, string> = {}): string {
  const header = ['appId', 'displayName', ...METADATA_FIELDS];
  const rows = Object.entries(map).map(([appId, m]) => [
    appId, names[appId] ?? '',
    ...METADATA_FIELDS.map((f) => {
      const v = m[f];
      if (v === undefined || v === UNKNOWN) return '';
      if (typeof v === 'boolean') return v ? 'yes' : 'no';
      return f === 'lastReview' ? String(v).slice(0, 10) : String(v);
    }),
  ]);
  return toCsv([header, ...rows]);
}

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const t = text.replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export interface ImportResult { map: MetadataMap; imported: number; skipped: number }

/** Import JSON (our export format, or a plain {appId: {...}} object / array) or CSV with an appId column. */
export function importMetadata(text: string): ImportResult {
  const map: MetadataMap = {};
  let skipped = 0;
  const add = (appId: unknown, rec: Record<string, unknown>) => {
    if (typeof appId !== 'string' || !appId.trim()) { skipped++; return; }
    const c = cleanRecord(rec);
    if (Object.keys(c).length) map[appId.trim()] = c; else skipped++;
  };
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed) as unknown;
    const obj = (data as { apps?: unknown }).apps ?? data;
    if (Array.isArray(obj)) for (const r of obj as Record<string, unknown>[]) add(r.appId, r);
    else for (const [k, v] of Object.entries(obj as Record<string, Record<string, unknown>>)) add(k, v ?? {});
  } else {
    const rows = parseCsv(trimmed);
    const header = (rows.shift() ?? []).map((h) => h.trim());
    const idx = header.indexOf('appId');
    if (idx < 0) throw new Error('CSV needs an "appId" column.');
    // Strip the formula-injection guard our CSV export adds.
    const unguard = (v: string) => (v.startsWith("'") && /^'[=+@\t\r-]/.test(v) ? v.slice(1) : v);
    for (const r of rows) add(r[idx], Object.fromEntries(header.map((h, i) => [h, unguard(r[i] ?? '')])));
  }
  return { map, imported: Object.keys(map).length, skipped };
}
