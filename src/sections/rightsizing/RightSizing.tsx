import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useRef, useState } from 'react';
import { Badge, TierBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { ExtLink } from '../../components/ExtLink';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { fmtDate } from '../../lib/dates';
import { portal } from '../../lib/portal';
import { grantKindLabel, rightSize, appsWithGraphPermissions, type Confidence, type PermVerdict, type RightSizeRow } from '../../rightsizing/analyze';
import { parseUsageCsv, queryWorkspace, usageQuery, isWorkspaceId } from '../../rightsizing/source';
import { atLeast } from '../../scoring/tiers';
import { useAppData } from '../../store/AppData';

const CONF: Record<Confidence, { label: string; cls: string; title: string }> = {
  high: { label: 'Every call mapped', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300', title: 'Every Graph call was matched to the permissions that allow it.' },
  partial: { label: 'Some calls not mapped', cls: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300', title: 'Some calls could not be matched, so permissions they might need are left alone.' },
  noCalls: { label: 'No Graph calls', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300', title: 'The app made no successful Graph calls of this kind in the period.' },
};
const VERDICT: Record<PermVerdict, { label: string; cls: string }> = {
  used: { label: 'Needed', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300' },
  narrower: { label: 'Replace with narrower', cls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300' },
  unused: { label: 'Not used', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300' },
  unknown: { label: 'Unclear', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};
const CONF_ORDER: Record<Confidence, number> = { noCalls: 0, high: 1, partial: 2 };
const totalCalls = (r: RightSizeRow) => r.calls.reduce((s, c) => s + c.calls, 0);

const columns: ColumnDef<RightSizeRow, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (r) => r.app.displayName, enableHiding: false, cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  { id: 'kind', header: 'Permission type', accessorFn: (r) => grantKindLabel(r.kind) },
  { id: 'confidence', header: 'Evidence', accessorFn: (r) => CONF_ORDER[r.confidence], cell: ({ row }) => <Badge className={CONF[row.original.confidence].cls} title={CONF[row.original.confidence].title}>{CONF[row.original.confidence].label}</Badge>, meta: { csv: (r: RightSizeRow) => CONF[r.confidence].label } },
  { id: 'tier', header: 'Highest tier removed', accessorFn: (r) => (r.removeTopTier ? ['other', 'sensitive', 'high', 'critical'].indexOf(r.removeTopTier) : -1), sortDescFirst: true, cell: ({ row }) => (row.original.removeTopTier ? <TierBadge tier={row.original.removeTopTier} /> : <span className="muted">—</span>), meta: { csv: (r: RightSizeRow) => r.removeTopTier ?? '' } },
  { id: 'remove', header: 'Remove', accessorFn: (r) => r.remove.join(', ') || '—', cell: ({ getValue }) => <span className="block max-w-xs truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
  { id: 'add', header: 'Add instead', accessorFn: (r) => r.add.join(', ') || '—', cell: ({ getValue }) => <span className="block max-w-xs truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
  { id: 'granted', header: 'Held', accessorFn: (r) => r.granted.length },
  { id: 'calls', header: 'Calls', accessorFn: totalCalls, sortDescFirst: true, cell: ({ getValue }) => <span className="tabular-nums">{Number(getValue()).toLocaleString()}</span> },
];

type Filter = 'changes' | 'privileged' | 'noCalls' | 'all';

/** Which Microsoft Graph permissions each app holds but doesn't use, from Graph activity logs. */
export function RightSizing() {
  const { apps, dataset, settings, graphUsage } = useAppData();
  const [filter, setFilter] = useState<Filter>('privileged');
  const [selected, setSelected] = useState<string | null>(null);
  const rows = useMemo(() => (graphUsage ? rightSize(apps, graphUsage, settings.scoring.tiers) : []), [apps, graphUsage, settings.scoring.tiers]);
  const tests: Record<Filter, (r: RightSizeRow) => boolean> = {
    changes: (r) => r.remove.length > 0,
    privileged: (r) => atLeast(r.removeTopTier, 'high'),
    noCalls: (r) => r.confidence === 'noCalls',
    all: () => true,
  };
  const sel = rows.find((r) => `${r.app.appId}|${r.kind}` === selected);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Permission Right-sizing"
        description="Compares the Microsoft Graph permissions each app holds with the Graph calls it actually made, from Microsoft Graph activity logs. Suggests what to remove and the narrowest permission that would still cover each call."
      />
      <UsageSource />
      {!dataset ? null : !graphUsage ? null : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="App permission sets" value={rows.length} onClick={() => setFilter('all')} active={filter === 'all'} />
            <Stat label="High or Critical to remove" value={rows.filter(tests.privileged).length} tone="bad" onClick={() => setFilter('privileged')} active={filter === 'privileged'} />
            <Stat label="With permissions to remove" value={rows.filter(tests.changes).length} tone="warn" onClick={() => setFilter('changes')} active={filter === 'changes'} />
            <Stat label="No Graph calls at all" value={rows.filter(tests.noCalls).length} tone="warn" onClick={() => setFilter('noCalls')} active={filter === 'noCalls'} />
            <Stat label="Permissions to remove" value={rows.reduce((s, r) => s + r.remove.length, 0)} />
          </div>
          <Chips label="Right-sizing view" value={filter} onChange={(v) => setFilter(v as Filter)} options={[
            { id: 'privileged', label: 'High or Critical to remove', count: rows.filter(tests.privileged).length },
            { id: 'changes', label: 'Any change', count: rows.filter(tests.changes).length },
            { id: 'noCalls', label: 'No Graph calls', count: rows.filter(tests.noCalls).length },
            { id: 'all', label: 'All', count: rows.length },
          ]} />
          <DataTable key={filter} data={rows.filter(tests[filter])} columns={columns} onRowClick={(r) => setSelected(`${r.app.appId}|${r.kind}`)} getRowLabel={(r) => `${r.app.displayName} (${grantKindLabel(r.kind)})`}
            initialSorting={[{ id: 'tier', desc: true }]} exportName={`right-sizing-${filter}`} />
          {sel && <Detail row={sel} days={graphUsage.days} onClose={() => setSelected(null)} />}
          <p className="text-xs muted">
            Only Microsoft Graph permissions are checked. Suggestions use application permission names; for delegated permissions the narrowest option can differ (for example User.ReadBasic.All). A permission used less often than once in {graphUsage.days} days, such as a yearly job, will look unused: check with the app owner before removing it.
          </p>
        </>
      )}
    </div>
  );
}

function Detail({ row, days, onClose }: { row: RightSizeRow; days: number; onClose: () => void }) {
  const { openApp } = useAppData();
  return (
    <section className="card space-y-3" aria-labelledby="rs-detail-h">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="rs-detail-h" className="font-medium">{row.app.displayName}: {grantKindLabel(row.kind).toLowerCase()} permissions</h2>
        <button className="btn" onClick={() => openApp(row.app.appId)}>App details</button>
        {row.app.appObjectId && <ExtLink href={portal.appApiPermissions(row.app.appId)}>API permissions</ExtLink>}
        <button className="btn ml-auto" onClick={onClose}>Close</button>
      </div>
      {row.confidence === 'noCalls' && <p className="text-sm">No successful Graph calls with {row.kind} permissions in the last {days} days, so none of these Graph permissions were needed in that time.</p>}
      <table className="w-full text-sm">
        <caption className="sr-only">Permissions held and whether the calls needed them</caption>
        <thead><tr className="text-left text-xs muted"><th className="py-1 pr-3 font-medium">Permission</th><th className="py-1 pr-3 font-medium">Tier</th><th className="py-1 pr-3 font-medium">Verdict</th><th className="py-1 pr-3 font-medium">Calls it allowed</th></tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {row.perms.map((p) => (
            <tr key={p.value}>
              <td className="py-1.5 pr-3 font-mono text-xs">{p.value}</td>
              <td className="py-1.5 pr-3"><TierBadge tier={p.tier} /></td>
              <td className="py-1.5 pr-3">
                <Badge className={VERDICT[p.verdict].cls}>{VERDICT[p.verdict].label}</Badge>
                {p.replacement.length > 0 && <span className="ml-2 text-xs">use {p.replacement.join(', ')}</span>}
              </td>
              <td className="py-1.5 pr-3 tabular-nums">{p.calls.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {row.suggested.length > 0 && <p className="text-sm">Narrowest set that covers every mapped call: <span className="font-mono text-xs">{row.suggested.join(', ')}</span></p>}
      {row.calls.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Graph calls ({row.calls.length})</summary>
          <ul className="mt-2 max-h-80 divide-y divide-slate-100 overflow-auto text-xs dark:divide-slate-800">
            {row.calls.map((c) => (
              <li key={`${c.method} ${c.path}`} className="flex flex-wrap gap-x-3 py-1">
                <span className="w-14 shrink-0 font-mono">{c.method}</span>
                <span className="min-w-0 flex-1 break-all font-mono">{c.path}</span>
                <span className="tabular-nums">{c.calls.toLocaleString()}×</span>
                <span className="w-64 muted">{c.rule === null ? 'not mapped' : c.needs ? `needs ${c.needs}` : 'no permission needed'}</span>
                <span className="w-24 tabular-nums muted">{fmtDate(c.lastSeen)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Where the usage data comes from, and the controls to load it. */
function UsageSource() {
  const { apps, dataset, settings, updateSettings, graphUsage, setGraphUsage, getLogAnalyticsClient } = useAppData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const days = settings.rightSizing.days;
  const query = useMemo(() => usageQuery(appsWithGraphPermissions(apps), days), [apps, days]);
  const client = getLogAnalyticsClient();
  const ws = settings.rightSizing.workspaceId.trim();

  const run = async () => {
    if (!client) return;
    setBusy(true); setError(null);
    try {
      setGraphUsage(await queryWorkspace(client, ws, appsWithGraphPermissions(apps), days));
    } catch (e) {
      const blocked = e && typeof e === 'object' && 'blocked' in e && (e as { blocked: boolean }).blocked;
      setError(blocked
        ? 'The browser could not reach the Log Analytics API (blocked by CORS or the network). Copy the query, run it in the Azure portal, export the result as CSV and import it here.'
        : e instanceof Error ? e.message : 'The query failed.');
    } finally { setBusy(false); }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const rows = parseUsageCsv(await f.text());
      setGraphUsage({ source: 'csv', days, fetchedAt: new Date().toISOString(), rows });
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read the file.'); }
    if (fileRef.current) fileRef.current.value = '';
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(query); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setError('Copy failed. Select the query text and copy it.'); }
  };

  const sourceText = !graphUsage ? 'No Graph usage loaded yet.'
    : graphUsage.source === 'demo' ? `Demo data: synthetic Graph activity for the last ${graphUsage.days} days.`
    : `${graphUsage.source === 'workspace' ? 'Queried from the workspace' : 'Imported from CSV'} on ${fmtDate(graphUsage.fetchedAt)}: ${graphUsage.rows.length.toLocaleString()} rows, last ${graphUsage.days} days.`;

  return (
    <section className="card space-y-3 text-sm" aria-labelledby="rs-src-h">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="rs-src-h" className="font-medium">Graph usage</h2>
        <span className="muted">{sourceText}</span>
      </div>
      {!dataset ? <p className="muted">Load demo data or sign in first.</p> : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="label">Period</span>
              <select className="input" value={days} onChange={(e) => updateSettings({ rightSizing: { ...settings.rightSizing, days: Number(e.target.value) } })}>
                {[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}
              </select>
            </label>
            {dataset.source === 'live' && (
              <label className="flex flex-col gap-1">
                <span className="label">Log Analytics workspace ID</span>
                <input className="input w-80 font-mono text-xs" value={settings.rightSizing.workspaceId} placeholder="00000000-0000-0000-0000-000000000000"
                  onChange={(e) => updateSettings({ rightSizing: { ...settings.rightSizing, workspaceId: e.target.value } })} />
              </label>
            )}
            {dataset.source === 'live' && (
              <button className="btn btn-primary" onClick={() => void run()} disabled={busy || !client || !isWorkspaceId(ws)}
                title={!settings.features.logAnalytics ? 'Turn on "Graph activity logs" in Settings first' : undefined}>
                {busy ? 'Querying…' : 'Query workspace'}
              </button>
            )}
            <button className="btn" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy query'}</button>
            <button className="btn" onClick={() => fileRef.current?.click()}>Import CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void onFile(e.target.files?.[0])} />
            {graphUsage && graphUsage.source !== 'demo' && <button className="btn" onClick={() => setGraphUsage(null)}>Clear</button>}
          </div>
          {dataset.source === 'live' && !settings.features.logAnalytics && (
            <p className="muted">To query the workspace from here, turn on <strong>Graph activity logs</strong> in Settings (adds the Log Analytics <code className="text-xs">Data.Read</code> permission) and sign in again. Or copy the query, run it in the workspace in the Azure portal, export the result as CSV and import it.</p>
          )}
          {error && <p className="text-red-700 dark:text-red-400" role="alert">{error}</p>}
          <details>
            <summary className="cursor-pointer font-medium">Query and prerequisites</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Microsoft Graph activity logs must already go to a Log Analytics workspace (Entra ID diagnostic setting, category <code className="text-xs">MicrosoftGraphActivityLogs</code>, needs Entra ID P1). Logs only exist from the day that was turned on.</li>
              <li>Your account needs Log Analytics Reader (or Reader) on the workspace.</li>
              <li>The query counts successful calls only, and only for apps that hold Graph permissions.</li>
            </ul>
            <pre className="mt-2 max-h-64 overflow-auto rounded bg-slate-50 p-2 text-xs dark:bg-slate-900" tabIndex={0} aria-label="Kusto query">{query}</pre>
          </details>
        </>
      )}
    </section>
  );
}
