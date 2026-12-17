import type { ColumnDef } from '@tanstack/react-table';
import { useMemo } from 'react';
import { Badge } from '../../components/Badge';
import { DataTable } from '../../components/DataTable';
import { ExtLink } from '../../components/ExtLink';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { portal } from '../../lib/portal';
import { provisioningApps } from '../../scoring';
import { useAppData } from '../../store/AppData';
import type { ProvisioningEventRec, ScoredApp } from '../../types';

const STATUS_CLS = {
  quarantine: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  error: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  unknown: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
} as const;
const STATUS_LABEL = { quarantine: 'Quarantine', error: 'Errors', ok: 'Running', unknown: 'Unknown' } as const;

function recommendation(a: ScoredApp): string {
  const s = a.provisioning?.status;
  if (s === 'quarantine') return 'Job is in quarantine: fix the cause (often expired SCIM credentials), then restart provisioning.';
  if (s === 'error') return 'Review the failed events below and fix attribute mappings or target-side errors.';
  return 'Occasional failures: review the events below.';
}

const appColumns: ColumnDef<ScoredApp, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (a) => a.displayName, cell: ({ row }) => <span className="font-medium">{row.original.displayName}</span>, enableHiding: false },
  {
    id: 'status', header: 'Status', accessorFn: (a) => a.provisioning?.status ?? 'unknown',
    cell: ({ row }) => { const s = row.original.provisioning?.status ?? 'unknown'; return <Badge className={STATUS_CLS[s]}>{STATUS_LABEL[s]}</Badge>; },
  },
  { id: 'failures', header: 'Failures (7d)', accessorFn: (a) => a.provisioning?.failures7d ?? 0, sortDescFirst: true },
  { id: 'rec', header: 'Recommendation', accessorFn: recommendation, cell: ({ getValue }) => <span className="block max-w-md truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
  {
    id: 'link', header: 'Portal', accessorFn: () => '', enableSorting: false,
    cell: ({ row }) => (row.original.spId ? <ExtLink href={portal.enterpriseAppProvisioning(row.original.spId, row.original.appId)}>Provisioning</ExtLink> : null),
  },
];

const eventColumns: ColumnDef<ProvisioningEventRec, unknown>[] = [
  { id: 'time', header: 'Time', accessorFn: (e) => e.time, cell: ({ getValue }) => new Date(String(getValue())).toLocaleString(), sortDescFirst: true },
  { id: 'app', header: 'App', accessorFn: (e) => e.appName },
  { id: 'action', header: 'Action', accessorFn: (e) => e.action },
  { id: 'identity', header: 'Identity', accessorFn: (e) => e.identity ?? '' },
  { id: 'error', header: 'Error', accessorFn: (e) => e.error ?? '', cell: ({ getValue }) => <span className="block max-w-md truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
];

export function Provisioning() {
  const { apps, dataset, openApp, allApps } = useAppData();
  const failing = useMemo(() => provisioningApps(apps), [apps]);
  const events = dataset?.provisioningEvents;
  const available = dataset?.availability.provisioning;
  const total = failing.reduce((s, a) => s + (a.provisioning?.failures7d ?? 0), 0);

  if (!available) {
    return (
      <div className="space-y-4">
        <PageHeader title="Provisioning (SCIM)" />
        <div className="card text-sm">Provisioning logs couldn't be read for this tenant. Check the warnings banner for the missing scope or role.</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Provisioning (SCIM)" description="Failed provisioning events in the last 7 days and jobs in quarantine or error. Job status needs the optional Synchronization.Read.All scope (Settings)." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Failed events (7d)" value={total} tone={total ? 'bad' : 'good'} />
        <Stat label="Apps with failures" value={failing.filter((a) => (a.provisioning?.failures7d ?? 0) > 0).length} tone="warn" />
        <Stat label="Jobs in quarantine" value={failing.filter((a) => a.provisioning?.status === 'quarantine').length} tone="bad" />
        <Stat label="Jobs in error" value={failing.filter((a) => a.provisioning?.status === 'error').length} tone="warn" />
      </div>
      <section className="space-y-3" aria-labelledby="papps-h">
        <h2 id="papps-h" className="font-medium">Apps needing attention</h2>
        <DataTable data={failing} columns={appColumns} onRowClick={(a) => openApp(a.appId)} getRowLabel={(a) => a.displayName}
          initialSorting={[{ id: 'failures', desc: true }]} pageSize={10} exportName="provisioning-apps" />
      </section>
      <section className="space-y-3" aria-labelledby="pevents-h">
        <h2 id="pevents-h" className="font-medium">Failed events{events ? ` (${events.length})` : ''}</h2>
        {events ? (
          <DataTable data={events} columns={eventColumns}
            onRowClick={(e) => { const a = allApps.find((x) => x.spId === e.spId); if (a) openApp(a.appId); }}
            getRowLabel={(e) => `${e.appName} ${e.action}`}
            initialSorting={[{ id: 'time', desc: true }]} exportName="provisioning-failures" />
        ) : <div className="card text-sm muted">No event details available.</div>}
      </section>
    </div>
  );
}
