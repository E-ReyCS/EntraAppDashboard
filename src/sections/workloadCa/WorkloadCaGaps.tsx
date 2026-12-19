import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { Badge, BandBadge, TierBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { ExtLink } from '../../components/ExtLink';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { portal } from '../../lib/portal';
import { WORKLOAD_STATUS_LABEL, workloadCaCoverage, type WorkloadCaRow, type WorkloadCaStatus } from '../../scoring';
import { useAppData } from '../../store/AppData';

const STATUS_CLASS: Record<WorkloadCaStatus, string> = {
  none: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  excluded: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  filterOnly: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300',
  reportOnly: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300',
  enforced: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
};
const ORDER: Record<WorkloadCaStatus, number> = { none: 0, excluded: 1, filterOnly: 2, reportOnly: 3, enforced: 4 };

const columns: ColumnDef<WorkloadCaRow, unknown>[] = [
  { id: 'status', header: 'Coverage', accessorFn: (r) => ORDER[r.status], cell: ({ row }) => <Badge className={STATUS_CLASS[row.original.status]}>{WORKLOAD_STATUS_LABEL[row.original.status]}</Badge>, meta: { csv: (r: WorkloadCaRow) => WORKLOAD_STATUS_LABEL[r.status] } },
  { id: 'app', header: 'Service principal', accessorFn: (r) => r.app.displayName, enableHiding: false, cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  { id: 'privileged', header: 'Privileged', accessorFn: (r) => (r.privileged ? 'Yes' : 'No'), sortDescFirst: true },
  { id: 'tier', header: 'Top tier', accessorFn: (r) => r.app.topTier ?? '', cell: ({ row }) => <TierBadge tier={row.original.app.topTier} /> },
  { id: 'risk', header: 'Risk', accessorFn: (r) => r.app.risk.score, sortDescFirst: true, cell: ({ row }) => <BandBadge band={row.original.app.risk.band} score={row.original.app.risk.score} /> },
  { id: 'policies', header: 'Policies', accessorFn: (r) => r.policies.join('; ') || '—', cell: ({ getValue }) => <span className="block max-w-sm truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
];

type Filter = 'gaps' | 'privilegedGaps' | 'all';

/** Which single-tenant service principals no Conditional Access policy for workload identities covers. */
export function WorkloadCaGaps() {
  const { apps, dataset, settings, openApp } = useAppData();
  const [filter, setFilter] = useState<Filter>('privilegedGaps');
  const policies = dataset?.workloadPolicies;
  const res = useMemo(() => workloadCaCoverage(apps, policies ?? [], settings.scoring.tiers), [apps, policies, settings.scoring.tiers]);
  const gap = (r: WorkloadCaRow) => r.status === 'none' || r.status === 'excluded';
  const tests: Record<Filter, (r: WorkloadCaRow) => boolean> = { gaps: gap, privilegedGaps: (r) => gap(r) && r.privileged, all: () => true };
  const count = (s: WorkloadCaStatus) => res.rows.filter((r) => r.status === s).length;

  const header = (
    <PageHeader
      title="Workload Identity CA"
      description="Conditional Access for workload identities can block a service principal outside trusted locations or when it's risky. Microsoft applies it only to single-tenant apps registered in your tenant, and it needs a Workload Identities Premium licence."
    >
      <ExtLink href={portal.conditionalAccess()}>Conditional Access policies</ExtLink>
    </PageHeader>
  );

  if (policies === null || policies === undefined) {
    return <div className="space-y-4">{header}<div className="card text-sm">Conditional Access policies couldn't be read (they need Policy.Read.All, a reader role and Entra ID P1). See the warnings banner.</div></div>;
  }

  return (
    <div className="space-y-4">
      {header}
      {policies.length === 0 && (
        <div className="card text-sm" role="status">No Conditional Access policy targets workload identities, so every service principal below is uncovered. Creating one needs Workload Identities Premium.</div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="In scope" value={res.rows.length} onClick={() => setFilter('all')} active={filter === 'all'} />
        <Stat label="Privileged, not covered" value={res.rows.filter(tests.privilegedGaps).length} tone="bad" onClick={() => setFilter('privilegedGaps')} active={filter === 'privilegedGaps'} />
        <Stat label="Not covered or excluded" value={count('none') + count('excluded')} tone="warn" onClick={() => setFilter('gaps')} active={filter === 'gaps'} />
        <Stat label="Report-only" value={count('reportOnly')} tone="warn" />
        <Stat label="Covered" value={count('enforced')} tone="good" />
      </div>
      <Chips label="Coverage view" value={filter} onChange={(v) => setFilter(v as Filter)} options={[
        { id: 'privilegedGaps', label: 'Privileged gaps', count: res.rows.filter(tests.privilegedGaps).length },
        { id: 'gaps', label: 'All gaps', count: res.rows.filter(tests.gaps).length },
        { id: 'all', label: 'All in scope', count: res.rows.length },
      ]} />
      <DataTable key={filter} data={res.rows.filter(tests[filter])} columns={columns} onRowClick={(r) => openApp(r.app.appId)} getRowLabel={(r) => r.app.displayName}
        initialSorting={[{ id: 'status', desc: false }]} exportName={`workload-ca-${filter}`} />

      <section className="card space-y-2" aria-labelledby="wl-pol-h">
        <h2 id="wl-pol-h" className="font-medium">Workload identity policies ({policies.length})</h2>
        {policies.length === 0 ? <p className="text-sm muted">None.</p> : (
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {policies.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="font-medium">{p.name}</span>
                <Badge className={p.state === 'enabled' ? STATUS_CLASS.enforced : p.state === 'reportOnly' ? STATUS_CLASS.reportOnly : undefined}>{p.state === 'reportOnly' ? 'Report-only' : p.state === 'enabled' ? 'On' : 'Off'}</Badge>
                <span className="text-xs muted">
                  {p.include.includes('ServicePrincipalsInMyTenant') ? 'All service principals' : `${p.include.length} service principal${p.include.length === 1 ? '' : 's'}`}
                  {p.exclude.length ? `, ${p.exclude.length} excluded` : ''}
                  {p.hasFilter ? ', attribute filter' : ''}
                  {p.conditions.length ? ` · ${p.conditions.join(', ')}` : ''}
                  {p.controls.length ? ` · ${p.controls.join(', ')}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs muted">Policies with a custom security attribute filter can't be evaluated here, so apps they might cover show as "Attribute filter (not evaluated)".</p>
      </section>

      <details className="card text-sm">
        <summary className="cursor-pointer font-medium">Out of scope ({res.outOfScope.length})</summary>
        <p className="mt-2 muted">Microsoft doesn't apply workload identity policies to these: multi-tenant and third-party apps, apps without app-only sign-in, and Microsoft first-party apps. Managed identities aren't collected by this dashboard.</p>
        <ul className="mt-2 columns-1 gap-6 md:columns-2">
          {res.outOfScope.slice(0, 200).map((o) => <li key={o.app.appId} className="break-inside-avoid py-0.5"><span className="font-medium">{o.app.displayName}</span> <span className="text-xs muted">{o.reason}</span></li>)}
        </ul>
      </details>
    </div>
  );
}
