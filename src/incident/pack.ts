/** Evidence pack: one zip with the summary, logs (CSV + JSON), the app's current state, runbook and hunting queries. */
import { toCsv } from '../lib/csv';
import { makeZip, type ZipEntry } from '../lib/zip';
import type { ScoredApp } from '../types';
import type { Evidence, EvidenceSummary } from './evidence';
import { huntingQueries } from './runbook';

export function readme(app: ScoredApp, ev: Evidence, sum: EvidenceSummary, collectedBy?: string): string {
  const lines = [
    `Evidence pack: ${app.displayName}`,
    '='.repeat(60),
    `App ID:            ${app.appId}`,
    `Service principal: ${app.spId ?? 'none in this tenant'}`,
    `App registration:  ${app.appObjectId ?? 'in another tenant'}`,
    `Collected:         ${ev.collectedAt}${collectedBy ? ` by ${collectedBy}` : ''}`,
    `Window:            ${ev.since} to ${ev.collectedAt} (${ev.days} days)`,
    `Source:            ${ev.source === 'demo' ? 'DEMO DATA (synthetic, not a real tenant)' : 'Microsoft Graph, read-only'}`,
    '',
    'Sign-ins',
    `  Interactive user:     ${sum.signIns.interactive}`,
    `  Non-interactive user: ${sum.signIns.nonInteractive}`,
    `  Service principal:    ${sum.signIns.servicePrincipal}`,
    `  Failed:               ${sum.failures}`,
    `  Distinct IPs:         ${sum.ips.length}`,
    `  Locations:            ${sum.countries.join(', ') || 'none recorded'}`,
    '',
    'Credentials used by the app',
    ...(sum.credentialsUsed.length ? sum.credentialsUsed.map((c) => `  ${c.keyId}  ${c.count} sign-ins, last ${c.lastUsed}  ${c.known ? c.label : `!! ${c.label}`}`) : ['  none recorded']),
    '',
    `Audit events: ${ev.audits.length} (${sum.actionsByApp} performed by the app itself, ${sum.suspicious.length} credential, owner, consent or role changes)`,
    ...sum.suspicious.map((a) => `  ${a.time}  ${a.activity}  by ${a.initiatedBy}`),
    '',
    ...(ev.warnings.length ? ['Gaps (sources that could not be read)', ...ev.warnings.map((w) => `  - ${w}`), ''] : []),
    'Files',
    '  timeline.csv            sign-ins and audit events in one list, oldest first',
    '  signins.csv             every sign-in collected',
    '  audits.csv              every audit event collected',
    '  app.json                the app as the dashboard saw it (no secret values)',
    '  raw/*.json              raw Graph responses',
    '  containment-runbook.ps1 reviewed-before-run PowerShell to contain the app (dry run by default)',
    '  hunting.kql             queries for Graph activity logs and Entra logs in Log Analytics',
    '',
    'The dashboard is read-only and made no changes to the tenant.',
  ];
  return lines.join('\r\n') + '\r\n';
}

export function timelineRows(ev: Evidence): string[][] {
  const rows: { time: string; r: string[] }[] = [
    ...ev.signIns.map((s) => ({ time: s.time, r: [s.time, `sign-in (${s.kind})`, s.success ? 'success' : `failure ${s.error ?? ''}`.trim(), s.user ?? '', s.ip ?? '', s.location ?? '', s.resource ?? '', s.credentialKeyId ?? ''] })),
    ...ev.audits.map((a) => ({ time: a.time, r: [a.time, `audit: ${a.activity}`, a.result, a.initiatedBy, '', '', a.targets, ''] })),
  ];
  rows.sort((a, b) => a.time.localeCompare(b.time));
  return [['Time (UTC)', 'Event', 'Result', 'Who', 'IP', 'Location', 'Resource or target', 'Credential key ID'], ...rows.map((x) => x.r)];
}

export function buildEvidencePack(app: ScoredApp, ev: Evidence, sum: EvidenceSummary, runbook: string, collectedBy?: string): Uint8Array {
  const bom = '\ufeff';
  const entries: ZipEntry[] = [
    { name: 'README.txt', data: readme(app, ev, sum, collectedBy) },
    { name: 'timeline.csv', data: bom + toCsv(timelineRows(ev)) },
    { name: 'signins.csv', data: bom + toCsv([
      ['Time (UTC)', 'Type', 'Success', 'Error', 'User', 'IP', 'Location', 'Resource', 'Client app', 'Credential key ID', 'Credential thumbprint'],
      ...ev.signIns.map((s) => [s.time, s.kind, s.success ? 'yes' : 'no', s.error ?? '', s.user ?? '', s.ip ?? '', s.location ?? '', s.resource ?? '', s.clientApp ?? '', s.credentialKeyId ?? '', s.credentialThumbprint ?? '']),
    ]) },
    { name: 'audits.csv', data: bom + toCsv([
      ['Time (UTC)', 'Activity', 'Category', 'Result', 'Initiated by', 'By the app', 'Targets'],
      ...ev.audits.map((a) => [a.time, a.activity, a.category ?? '', a.result, a.initiatedBy, a.byApp ? 'yes' : 'no', a.targets]),
    ]) },
    { name: 'app.json', data: JSON.stringify(app, null, 2) },
    { name: 'containment-runbook.ps1', data: bom + runbook.replace(/\n/g, '\r\n') },
    { name: 'hunting.kql', data: huntingQueries(app, ev.days) },
    ...Object.entries(ev.raw).map(([k, v]) => ({ name: `raw/${k}.json`, data: JSON.stringify(v, null, 1) })),
  ];
  return makeZip(entries, new Date(ev.collectedAt));
}
