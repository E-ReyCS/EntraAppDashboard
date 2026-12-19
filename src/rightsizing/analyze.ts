/**
 * Permission right-sizing: compare the Microsoft Graph permissions an app holds
 * with the Graph calls it actually made (Microsoft Graph activity logs).
 */
import { MS_GRAPH_APP_ID, type TierMap } from '../config/defaults';
import { NOT_RIGHTSIZED, findRule, isReadCall, normalizeGraphPath, permMatches } from '../config/graphPermissionMap';
import { tierOf, tierRank } from '../scoring/tiers';
import type { PermTier, ScoredApp } from '../types';

export type GrantKind = 'application' | 'delegated';

/** One aggregated row of the activity log query. */
export interface GraphUsageRow {
  appId: string;
  kind: GrantKind;
  method: string;
  path: string;
  calls: number;
  lastSeen: string;
}

export interface GraphUsageData {
  source: 'workspace' | 'csv' | 'demo';
  /** How many days of logs the rows cover. */
  days: number;
  fetchedAt: string;
  rows: GraphUsageRow[];
}

export type PermVerdict = 'used' | 'narrower' | 'unused' | 'unknown';

export interface PermAssessment {
  value: string;
  type: GrantKind;
  tier: PermTier;
  verdict: PermVerdict;
  /** For "narrower": the permissions that would cover the same calls. */
  replacement: string[];
  /** Calls this permission allowed. */
  calls: number;
}

export interface CallSummary {
  kind: GrantKind;
  method: string;
  path: string;
  calls: number;
  lastSeen: string;
  rule: string | null;
  /** Least privileged permission that allows the call; null when the call isn't mapped. */
  needs: string | null;
  /** Granted permissions that allow it. */
  grantedBy: string[];
}

export type Confidence = 'high' | 'partial' | 'noCalls';

export interface RightSizeRow {
  app: ScoredApp;
  kind: GrantKind;
  confidence: Confidence;
  granted: string[];
  perms: PermAssessment[];
  calls: CallSummary[];
  unmappedCalls: number;
  suggested: string[];
  remove: string[];
  add: string[];
  /** Highest tier among the permissions to remove. */
  removeTopTier: PermTier | null;
}

const KIND_LABEL: Record<GrantKind, string> = { application: 'Application', delegated: 'Delegated' };
export const grantKindLabel = (k: GrantKind) => KIND_LABEL[k];

function aggregate(rows: GraphUsageRow[]): Map<string, Map<string, { method: string; path: string; calls: number; lastSeen: string; kind: GrantKind }>> {
  const byApp = new Map<string, Map<string, { method: string; path: string; calls: number; lastSeen: string; kind: GrantKind }>>();
  for (const row of rows) {
    const appKey = `${row.appId.toLowerCase()}|${row.kind}`;
    const method = row.method.toUpperCase();
    const path = normalizeGraphPath(row.path);
    const key = `${method} ${path}`;
    let m = byApp.get(appKey);
    if (!m) byApp.set(appKey, (m = new Map()));
    const cur = m.get(key);
    if (cur) {
      cur.calls += row.calls;
      if (row.lastSeen > cur.lastSeen) cur.lastSeen = row.lastSeen;
    } else m.set(key, { method, path, calls: row.calls, lastSeen: row.lastSeen, kind: row.kind });
  }
  return byApp;
}

/** Pick a concrete permission to suggest from a rule list (skips "Prefix.*" unless a granted one matches). */
function leastOf(allowed: string[], granted: string[]): string | null {
  for (const e of allowed) {
    if (!e.endsWith('.*')) return e;
    const g = granted.find((x) => permMatches(e, x));
    if (g) return g;
  }
  return null;
}

export function analyzeApp(app: ScoredApp, kind: GrantKind, calls: { method: string; path: string; calls: number; lastSeen: string }[], tiers: TierMap): RightSizeRow | null {
  const held = [...new Set(app.permissions.filter((p) => p.resourceAppId === MS_GRAPH_APP_ID && p.type === kind).map((p) => p.value))];
  const granted = held.filter((v) => !NOT_RIGHTSIZED.has(v));
  // Sign-in basics such as User.Read are never right-sized, but still explain calls like GET /me.
  const basics = held.filter((v) => NOT_RIGHTSIZED.has(v));
  if (!granted.length) return null;

  const summaries: CallSummary[] = [];
  const mapped: { allowed: string[]; summary: CallSummary }[] = [];
  let unmappedCalls = 0;
  for (const c of calls) {
    const rule = findRule(c.method, c.path);
    if (rule && !rule.read.length && !rule.write.length) {
      summaries.push({ kind, ...c, rule: rule.id, needs: null, grantedBy: [] });
      continue;
    }
    const allowed = rule ? (isReadCall(c.method, rule) ? rule.read : rule.write) : [];
    const grantedBy = granted.filter((g) => allowed.some((e) => permMatches(e, g)));
    if (!grantedBy.length && basics.some((g) => allowed.some((e) => permMatches(e, g)))) {
      summaries.push({ kind, ...c, rule: rule?.id ?? null, needs: basics.find((g) => allowed.includes(g)) ?? null, grantedBy: [] });
      continue;
    }
    const summary: CallSummary = { kind, ...c, rule: rule?.id ?? null, needs: rule ? leastOf(allowed, granted) : null, grantedBy };
    summaries.push(summary);
    // A call no granted permission explains is a gap in the map (or a permission on
    // another resource); treat it like an unmapped call.
    if (!rule || !allowed.length || !grantedBy.length) { unmappedCalls += c.calls; continue; }
    mapped.push({ allowed, summary });
  }

  // Greedy cover: most constrained calls first, reuse a chosen permission when it covers.
  const suggested: string[] = [];
  for (const { allowed, summary } of [...mapped].sort((a, b) => a.allowed.length - b.allowed.length)) {
    if (suggested.some((s) => allowed.some((e) => permMatches(e, s)))) continue;
    const pick = summary.needs ?? summary.grantedBy[0];
    if (pick) suggested.push(pick);
  }

  const confidence: Confidence = calls.length === 0 ? 'noCalls' : unmappedCalls > 0 ? 'partial' : 'high';
  const perms: PermAssessment[] = granted.map((value) => {
    const covered = mapped.filter((m) => m.summary.grantedBy.includes(value));
    const n = covered.reduce((s, m) => s + m.summary.calls, 0);
    let verdict: PermVerdict;
    let replacement: string[] = [];
    if (suggested.includes(value)) verdict = 'used';
    else if (covered.length) {
      verdict = 'narrower';
      replacement = suggested.filter((s) => covered.some((m) => m.allowed.some((e) => permMatches(e, s))));
    } else verdict = confidence === 'partial' ? 'unknown' : 'unused';
    return { value, type: kind, tier: tierOf(value, tiers), verdict, replacement, calls: n };
  }).sort((a, b) => tierRank(b.tier) - tierRank(a.tier) || a.value.localeCompare(b.value));

  const remove = perms.filter((p) => p.verdict === 'unused' || p.verdict === 'narrower').map((p) => p.value);
  const add = suggested.filter((s) => !granted.includes(s));
  const removeTopTier = perms.filter((p) => remove.includes(p.value)).reduce<PermTier | null>((t, p) => (tierRank(p.tier) > tierRank(t) ? p.tier : t), null);
  return {
    app, kind, confidence, granted, perms,
    calls: summaries.sort((a, b) => b.calls - a.calls),
    unmappedCalls, suggested, remove, add, removeTopTier,
  };
}

/** One row per app and grant kind that holds Graph permissions. */
export function rightSize(apps: ScoredApp[], usage: GraphUsageData, tiers: TierMap): RightSizeRow[] {
  const byApp = aggregate(usage.rows);
  const out: RightSizeRow[] = [];
  for (const app of apps) {
    for (const kind of ['application', 'delegated'] as const) {
      const calls = [...(byApp.get(`${app.appId.toLowerCase()}|${kind}`)?.values() ?? [])];
      const row = analyzeApp(app, kind, calls, tiers);
      if (row) out.push(row);
    }
  }
  return out;
}

/** App IDs worth querying: apps that hold any Microsoft Graph permission. */
export function appsWithGraphPermissions(apps: ScoredApp[]): string[] {
  return apps.filter((a) => a.permissions.some((p) => p.resourceAppId === MS_GRAPH_APP_ID && !NOT_RIGHTSIZED.has(p.value))).map((a) => a.appId);
}
