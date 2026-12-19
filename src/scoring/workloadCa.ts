/**
 * Conditional Access coverage for workload identities (service principals).
 * Microsoft applies these policies only to single-tenant service principals
 * registered in your tenant; multi-tenant, third-party apps and managed identities
 * are out of scope. Needs Workload Identities Premium.
 */
import type { TierMap } from '../config/defaults';
import type { ScoredApp, WorkloadPolicy } from '../types';
import { atLeast, tierOf } from './tiers';

export type WorkloadCaStatus = 'enforced' | 'reportOnly' | 'excluded' | 'filterOnly' | 'none';

export const WORKLOAD_STATUS_LABEL: Record<WorkloadCaStatus, string> = {
  enforced: 'Covered',
  reportOnly: 'Report-only',
  excluded: 'Excluded',
  filterOnly: 'Attribute filter (not evaluated)',
  none: 'Not covered',
};

export interface WorkloadCaRow {
  app: ScoredApp;
  status: WorkloadCaStatus;
  policies: string[];
  /** Holds High or Critical application permissions, or a directory role. */
  privileged: boolean;
  appOnly: boolean;
}

export interface WorkloadCaResult {
  rows: WorkloadCaRow[];
  outOfScope: { app: ScoredApp; reason: string }[];
  policies: WorkloadPolicy[];
}

const ALL_SPS = 'ServicePrincipalsInMyTenant';

export function workloadScopeReason(app: ScoredApp): string | null {
  if (app.appType === 'microsoft') return 'Microsoft first-party';
  if (app.appType === 'thirdParty') return 'Registered in another tenant';
  if (!app.spId) return 'No service principal';
  if (!app.appObjectId) return 'Not registered in this tenant';
  if (app.signInAudience && app.signInAudience !== 'AzureADMyOrg') return 'Multi-tenant app';
  return null;
}

export function workloadCaCoverage(apps: ScoredApp[], policies: WorkloadPolicy[], tiers: TierMap): WorkloadCaResult {
  const live = policies.filter((p) => p.state !== 'disabled');
  const rows: WorkloadCaRow[] = [];
  const outOfScope: WorkloadCaResult['outOfScope'] = [];
  for (const app of apps) {
    const reason = workloadScopeReason(app);
    if (reason) { outOfScope.push({ app, reason }); continue; }
    const appOnly = app.credentials.some((c) => c.usage === 'clientAuth') || app.permissions.some((p) => p.type === 'application') || app.interactive === false;
    if (!appOnly) { outOfScope.push({ app, reason: 'No app-only sign-in (no client credentials or application permissions)' }); continue; }
    const id = app.spId!;
    const hits: { p: WorkloadPolicy; excluded: boolean; viaFilter: boolean }[] = [];
    for (const p of live) {
      const included = p.include.includes(ALL_SPS) || p.include.includes(id);
      if (!included) continue;
      hits.push({ p, excluded: p.exclude.includes(id), viaFilter: p.hasFilter });
    }
    const applying = hits.filter((h) => !h.excluded);
    const status: WorkloadCaStatus = applying.some((h) => h.p.state === 'enabled' && !h.viaFilter) ? 'enforced'
      : applying.some((h) => h.p.state === 'reportOnly' && !h.viaFilter) ? 'reportOnly'
      : applying.some((h) => h.viaFilter) ? 'filterOnly'
      : hits.some((h) => h.excluded) ? 'excluded'
      : 'none';
    const privileged = app.directoryRoles.length > 0 || app.permissions.some((p) => p.type === 'application' && atLeast(tierOf(p.value, tiers), 'high'));
    rows.push({ app, status, policies: (applying.length ? applying : hits).map((h) => `${h.p.name}${h.p.state === 'reportOnly' ? ' (report-only)' : ''}${h.excluded ? ' (excluded)' : ''}`), privileged, appOnly });
  }
  const order: Record<WorkloadCaStatus, number> = { none: 0, excluded: 1, filterOnly: 2, reportOnly: 3, enforced: 4 };
  rows.sort((a, b) => order[a.status] - order[b.status] || Number(b.privileged) - Number(a.privileged) || b.app.risk.score - a.app.risk.score);
  return { rows, outOfScope, policies };
}
