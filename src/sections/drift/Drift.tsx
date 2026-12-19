import type { ColumnDef } from '@tanstack/react-table';
import { Download, Save, Trash2, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Badge, TierBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { fmtDate } from '../../lib/dates';
import { downloadText, fileStamp } from '../../lib/download';
import { APP_TYPE_LABEL, BAND_CLASS, BAND_LABEL, TIER_LABEL } from '../../lib/format';
import { CHANGE_GROUP, CHANGE_LABEL, diffBaselines, summarize, type Change, type ChangeGroup } from '../../snapshots/diff';
import { defaultBaseline, parseBaseline } from '../../snapshots/fingerprint';
import { useAppData } from '../../store/AppData';

const BAND_RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;

const columns: ColumnDef<Change, unknown>[] = [
  {
    id: 'severity', header: 'Severity', accessorFn: (c) => BAND_RANK[c.severity], sortDescFirst: true,
    cell: ({ row }) => <Badge className={BAND_CLASS[row.original.severity]}>{BAND_LABEL[row.original.severity]}</Badge>,
    meta: { csv: (c: Change) => BAND_LABEL[c.severity] },
  },
  {
    id: 'app', header: 'App', accessorFn: (c) => c.appName, enableHiding: false,
    cell: ({ row }) => (
      <span className="font-medium">
        {row.original.appName}
        {!row.original.present && <span className="ml-2 text-xs font-normal muted">(deleted)</span>}
      </span>
    ),
  },
  { id: 'change', header: 'Change', accessorFn: (c) => CHANGE_LABEL[c.kind] },
  {
    id: 'detail', header: 'Detail', accessorFn: (c) => c.detail,
    cell: ({ getValue }) => <span className="block max-w-xl truncate text-sm" title={String(getValue())}>{String(getValue())}</span>,
  },
  {
    id: 'tier', header: 'Tier', accessorFn: (c) => BAND_RANK[c.tier === 'sensitive' ? 'medium' : c.tier === 'other' || !c.tier ? 'low' : c.tier], sortDescFirst: true,
    cell: ({ row }) => <TierBadge tier={row.original.tier} />,
    meta: { csv: (c: Change) => (c.tier ? TIER_LABEL[c.tier] : 'None') },
  },
  { id: 'type', header: 'App type', accessorFn: (c) => APP_TYPE_LABEL[c.appType] },
];

type GroupFilter = ChangeGroup | 'all' | 'serious';

/** What changed between a saved baseline and the data on screen now. */
export function Drift() {
  const { currentBaseline, baselines, saveBaseline, importBaseline, deleteBaseline, settings, allApps, openApp, now, dataset, storageError } = useAppData();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<GroupFilter>('all');
  const [label, setLabel] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const base = baselines.find((b) => b.id === chosenId) ?? defaultBaseline(baselines, now);
  const changes = useMemo(() => {
    if (!base || !currentBaseline) return [];
    const all = diffBaselines(base, currentBaseline, settings.scoring.tiers);
    return settings.hideMicrosoft ? all.filter((c) => c.appType !== 'microsoft') : all;
  }, [base, currentBaseline, settings.scoring.tiers, settings.hideMicrosoft]);
  const sum = summarize(changes);
  const presentIds = useMemo(() => new Set(allApps.map((a) => a.appId)), [allApps]);

  const count = (g: GroupFilter) => (g === 'all' ? changes.length : g === 'serious' ? sum.serious : changes.filter((c) => CHANGE_GROUP[c.kind] === g).length);
  const shown = changes.filter((c) => filter === 'all' || (filter === 'serious' ? c.severity === 'high' || c.severity === 'critical' : CHANGE_GROUP[c.kind] === filter));

  const onSave = async () => {
    try {
      await saveBaseline(label);
      setLabel('');
      setMessage('Baseline saved in this browser.');
    } catch {
      setMessage('Could not save to browser storage.');
    }
  };
  const onFile = async (f: File | undefined) => {
    setMessage(null);
    if (!f) return;
    try {
      if (f.size > 20_000_000) throw new Error('File is larger than 20 MB.');
      const b = parseBaseline(await f.text());
      if (b.source !== currentBaseline?.source || b.tenantId !== currentBaseline?.tenantId) {
        throw new Error(b.source === 'demo' ? 'That baseline is from demo data.' : 'That baseline is from a different tenant (or from live data while demo data is loaded).');
      }
      await importBaseline(b);
      setChosenId(b.id);
      setMessage(`Imported "${b.label}" (${b.apps.length} apps).`);
    } catch (e) {
      setMessage(e instanceof Error ? `Could not import: ${e.message}` : 'Could not import.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const header = (
    <PageHeader
      title="Drift since baseline"
      description="What changed since a saved baseline: new apps, credentials, high-risk permissions, owners and directory roles. Baselines save automatically after each live collection and stay in this browser."
    />
  );

  if (!dataset || !currentBaseline) return <div className="space-y-4">{header}<div className="card text-sm">Load data first.</div></div>;

  return (
    <div className="space-y-4">
      {header}

      <section className="card space-y-3" aria-labelledby="baseline-h">
        <h2 id="baseline-h" className="sr-only">Baseline</h2>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64">
            <label className="label" htmlFor="baseline-pick">Compare with</label>
            <select id="baseline-pick" className="input" value={base?.id ?? ''} onChange={(e) => setChosenId(e.target.value)} disabled={!baselines.length}>
              {!baselines.length && <option value="">No baselines yet</option>}
              {baselines.map((b) => <option key={b.id} value={b.id}>{b.label} ({fmtDate(b.asOf)}, {b.apps.length} apps)</option>)}
            </select>
          </div>
          <span className="pb-2 text-sm muted">to the data from {fmtDate(currentBaseline.asOf)}</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <button className="btn" disabled={!base} onClick={() => base && downloadText(fileStamp(`baseline-${base.asOf.slice(0, 10)}`, 'json'), JSON.stringify(base, null, 1), 'application/json')}>
              <Download className="size-4" aria-hidden /> Export baseline
            </button>
            <button className="btn" disabled={!!storageError} onClick={() => fileRef.current?.click()}><Upload className="size-4" aria-hidden /> Import…</button>
            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" aria-label="Baseline file to import" onChange={(e) => void onFile(e.target.files?.[0])} />
            {base && base.id !== 'demo:baseline' && (
              <button className="btn" onClick={() => { if (window.confirm(`Delete the baseline "${base.label}" from this browser?`)) { void deleteBaseline(base.id); setChosenId(null); } }}>
                <Trash2 className="size-4" aria-hidden /> Delete
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="min-w-64 flex-1">
            <label className="label" htmlFor="baseline-label">Save the current data as a baseline</label>
            <input id="baseline-label" className="input" placeholder="e.g. Before Q1 cleanup" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <button className="btn-primary" disabled={!!storageError} onClick={() => void onSave()}><Save className="size-4" aria-hidden /> Save baseline</button>
        </div>
        <p className="text-xs muted">Exported baselines include app names and owner names. Treat the file as internal.</p>
        {storageError && <p className="text-sm text-amber-700 dark:text-amber-400" role="alert">{storageError}</p>}
        {message && <p className="text-sm" role="status">{message}</p>}
      </section>

      {!base ? (
        <div className="card text-sm">
          No baseline for this tenant yet. One is saved automatically after each live collection{settings.saveBaselines ? '' : ' (turned off in Settings)'}, so the next refresh gives you something to compare against. You can also save one now.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="New apps" value={sum.newApps} tone={sum.newApps ? 'warn' : 'neutral'} onClick={() => setFilter('apps')} active={filter === 'apps'} />
            <Stat label="New credentials" value={sum.newCreds} tone={sum.newCreds ? 'warn' : 'neutral'} onClick={() => setFilter('credentials')} active={filter === 'credentials'} />
            <Stat label="New high-risk permissions" value={sum.newHighPerms} tone={sum.newHighPerms ? 'bad' : 'neutral'} onClick={() => setFilter('permissions')} active={filter === 'permissions'} />
            <Stat label="New owners" value={sum.newOwners} tone={sum.newOwners ? 'warn' : 'neutral'} onClick={() => setFilter('owners')} active={filter === 'owners'} />
            <Stat label="High or critical changes" value={sum.serious} tone={sum.serious ? 'bad' : 'good'} onClick={() => setFilter('serious')} active={filter === 'serious'} />
          </div>
          <Chips label="Change type" value={filter} onChange={(v) => setFilter(v as GroupFilter)} options={[
            { id: 'all', label: 'All', count: count('all') },
            { id: 'serious', label: 'High or critical', count: count('serious') },
            { id: 'apps', label: 'Apps', count: count('apps') },
            { id: 'credentials', label: 'Credentials', count: count('credentials') },
            { id: 'permissions', label: 'Permissions', count: count('permissions') },
            { id: 'owners', label: 'Owners', count: count('owners') },
            { id: 'roles', label: 'Directory roles', count: count('roles') },
            { id: 'risk', label: 'Risk band', count: count('risk') },
          ]} />
          {changes.length === 0
            ? <div className="card text-sm">No changes since {fmtDate(base.asOf)}.</div>
            : (
              <DataTable
                key={`${base.id}:${filter}`}
                data={shown}
                columns={columns}
                onRowClick={(c) => { if (presentIds.has(c.appId)) openApp(c.appId); }}
                getRowLabel={(c) => `${c.appName}: ${CHANGE_LABEL[c.kind]}`}
                initialSorting={[{ id: 'severity', desc: true }]}
                exportName={`drift-since-${base.asOf.slice(0, 10)}`}
              />
            )}
        </>
      )}
    </div>
  );
}
