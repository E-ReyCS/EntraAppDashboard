import type { ColumnDef } from '@tanstack/react-table';
import clsx from 'clsx';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, BandBadge, UnknownBadge } from '../../components/Badge';
import { DataTable } from '../../components/DataTable';
import { fmtDate } from '../../lib/dates';
import { APP_TYPE_LABEL, ssoLabel, triLabel } from '../../lib/format';
import { activeOwners } from '../../scoring';
import { useAppData } from '../../store/AppData';
import { UNKNOWN, type ScoredApp } from '../../types';
import { CHIP_IDS, FILTERS, filterById } from './filters';

function caCoverage(a: ScoredApp): string {
  if (a.interactive === false) return 'n/a';
  if (a.ca.excluded === true) return 'Excluded';
  return triLabel(a.ca.included, 'Covered', 'Not covered');
}

function lastSignInSort(a: ScoredApp): number {
  if (a.lastSignIn === UNKNOWN) return -2;
  if (a.lastSignIn === null) return -1;
  return new Date(a.lastSignIn).getTime();
}

const columns: ColumnDef<ScoredApp, unknown>[] = [
  { id: 'name', header: 'Name', accessorFn: (a) => a.displayName, cell: ({ row }) => <span className="font-medium">{row.original.displayName}</span>, enableHiding: false },
  { id: 'appId', header: 'App ID', accessorFn: (a) => a.appId, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  { id: 'publisher', header: 'Publisher', accessorFn: (a) => a.publisherName ?? '' },
  { id: 'verified', header: 'Verified', accessorFn: (a) => (a.verifiedPublisher ? 'Yes' : 'No') },
  { id: 'type', header: 'Type', accessorFn: (a) => APP_TYPE_LABEL[a.appType] },
  {
    id: 'techOwner', header: 'Technical owner',
    accessorFn: (a) => activeOwners(a).map((o) => o.displayName).join('; '),
    cell: ({ row }) => {
      const o = activeOwners(row.original);
      if (row.original.appType === 'microsoft') return <span className="muted">n/a</span>;
      return o.length ? `${o[0]!.displayName}${o.length > 1 ? ` +${o.length - 1}` : ''}` : <Badge className="bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300">None</Badge>;
    },
  },
  {
    id: 'bizOwner', header: 'Business owner',
    accessorFn: (a) => (a.metadata.businessOwner === UNKNOWN ? 'Unknown' : a.metadata.businessOwner),
    cell: ({ row }) => (row.original.metadata.businessOwner === UNKNOWN ? <UnknownBadge /> : row.original.metadata.businessOwner),
  },
  { id: 'sso', header: 'SSO mode', accessorFn: (a) => ssoLabel(a.ssoMode) },
  { id: 'mfa', header: 'MFA via CA', accessorFn: (a) => (a.interactive === false ? 'n/a' : triLabel(a.ca.mfaEnforced)) },
  { id: 'ca', header: 'CA coverage', accessorFn: caCoverage },
  { id: 'assignReq', header: 'Assignment required', accessorFn: (a) => (a.assignmentRequired ? 'Yes' : 'No') },
  { id: 'assigned', header: 'Assigned users', accessorFn: (a) => a.assignedPrincipals, sortDescFirst: true },
  {
    id: 'lastSignIn', header: 'Last sign-in', accessorFn: lastSignInSort,
    cell: ({ row }) => {
      const v = row.original.lastSignIn;
      return v === UNKNOWN ? <UnknownBadge /> : v === null ? <span className="muted">Never</span> : fmtDate(v);
    },
    meta: { csv: (a: ScoredApp) => (a.lastSignIn === UNKNOWN ? 'Unknown' : a.lastSignIn === null ? 'Never' : fmtDate(a.lastSignIn)) },
    sortDescFirst: true,
  },
  {
    id: 'risk', header: 'Risk', accessorFn: (a) => a.risk.score,
    cell: ({ row }) => <BandBadge band={row.original.risk.band} score={row.original.risk.score} />, sortDescFirst: true,
  },
  { id: 'hygiene', header: 'Hygiene', accessorFn: (a) => a.hygiene.score, sortDescFirst: true },
];

export function Inventory() {
  const { apps, openApp, now, dataset } = useAppData();
  const [params, setParams] = useSearchParams();
  const activeKey = params.getAll('f').join(',');
  const signInAvailable = !!dataset?.availability.signInActivity;

  const active = useMemo(() => (activeKey ? activeKey.split(',') : []), [activeKey]);
  const rows = useMemo(() => {
    const fs = active.map(filterById).filter((f) => !!f);
    return apps.filter((a) => fs.every((f) => f.test(a, { now, signInAvailable })));
  }, [apps, active, now, signInAvailable]);

  const toggle = (id: string) => {
    const next = active.includes(id) ? active.filter((x) => x !== id) : [...active, id];
    setParams(next.map((f): [string, string] => ['f', f]));
  };
  const chips = [...CHIP_IDS, ...active.filter((id) => !CHIP_IDS.includes(id))];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Inventory</h1>
        <p className="text-sm muted">Every app in scope. Filters combine (all must match). Click a row for details.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filters">
        {chips.map((id) => {
          const f = FILTERS.find((x) => x.id === id);
          if (!f) return null;
          const on = active.includes(id);
          return (
            <button
              key={id}
              aria-pressed={on}
              onClick={() => toggle(id)}
              className={clsx('rounded-full border px-3 py-1 text-sm', on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800')}
            >
              {f.label}
            </button>
          );
        })}
        {active.length > 0 && <button className="text-sm text-blue-600 underline" onClick={() => setParams([])}>Clear filters</button>}
      </div>
      <DataTable
        data={rows}
        columns={columns}
        onRowClick={(a) => openApp(a.appId)}
        getRowLabel={(a) => a.displayName}
        initialSorting={[{ id: 'risk', desc: true }]}
        initialHidden={['appId', 'publisher', 'verified', 'assignReq']}
        exportName="inventory"
      />
    </div>
  );
}
