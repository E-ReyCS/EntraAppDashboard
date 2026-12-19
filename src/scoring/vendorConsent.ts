/** When each vendor app was consented to, and by whom, from audit events and app role assignment dates. */
import type { AuditEvent, ScoredApp } from '../types';

export interface ConsentEvent {
  time: string;
  appId: string;
  appName: string;
  who: string;
  what: string;
  source: 'audit' | 'grant';
}

export function consentTimeline(apps: ScoredApp[], audits: AuditEvent[] | null | undefined): ConsentEvent[] {
  const bySp = new Map(apps.filter((a) => a.spId).map((a) => [a.spId!, a]));
  const out: ConsentEvent[] = [];
  for (const e of audits ?? []) {
    if (e.kind !== 'consent' || e.result !== 'success' || !e.targetId) continue;
    const app = bySp.get(e.targetId);
    if (app) out.push({ time: e.time, appId: app.appId, appName: app.displayName, who: e.initiatedBy, what: e.activity, source: 'audit' });
  }
  for (const app of apps) {
    for (const p of app.permissions) {
      if (p.type === 'application' && p.grantedAt) {
        out.push({ time: p.grantedAt, appId: app.appId, appName: app.displayName, who: 'An admin', what: `Application permission granted: ${p.resourceName} ${p.value}`, source: 'grant' });
      }
    }
  }
  return out.sort((a, b) => b.time.localeCompare(a.time));
}

export function latestConsent(apps: ScoredApp[], audits: AuditEvent[] | null | undefined): string | null {
  return consentTimeline(apps, audits)[0]?.time ?? null;
}
