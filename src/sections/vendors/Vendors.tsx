import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { Badge, TierBadge, UnknownBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { fmtDate } from '../../lib/dates';
import { TIER_LABEL } from '../../lib/format';
import { tierRank, vendorGroups, type VendorGroup } from '../../scoring';
import { useAppData } from '../../store/AppData';
import { UNKNOWN } from '../../types';

const columns: ColumnDef<VendorGroup, unknown>[] = [
  {
    id: 'vendor', header: 'Vendor', accessorFn: (v) => v.name, enableHiding: false,
    cell: ({ row }) => (
      <span className="font-medium">
        {row.original.name}
        {row.original.priority && <Badge className="ml-2 bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300">Priority</Badge>}
      </span>
    ),
  },
  { id: 'apps', header: 'Apps', accessorFn: (v) => v.apps.length, sortDescFirst: true },
  {
    id: 'verified', header: 'Publisher', accessorFn: (v) => (v.verified ? 'Verified' : 'Unverified'),
    cell: ({ row }) => (row.original.verified
      ? <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">Verified</Badge>
      : <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">Unverified</Badge>),
  },
  {
    id: 'tier', header: 'Highest tier', accessorFn: (v) => tierRank(v.topTier), sortDescFirst: true,
    cell: ({ row }) => <TierBadge tier={row.original.topTier} />, meta: { csv: (v: VendorGroup) => (v.topTier ? TIER_LABEL[v.topTier] : 'None') },
  },
  { id: 'admin', header: 'Admin consents', accessorFn: (v) => v.adminConsents, sortDescFirst: true },
  { id: 'user', header: 'User consents', accessorFn: (v) => v.userConsents, sortDescFirst: true },
  {
    id: 'signin', header: 'Last sign-in', accessorFn: (v) => (typeof v.lastSignIn === 'string' && v.lastSignIn !== UNKNOWN ? v.lastSignIn : ''), sortDescFirst: true,
    cell: ({ row }) => { const s = row.original.lastSignIn; return s === UNKNOWN ? <UnknownBadge /> : s === null ? <span className="muted">Never</span> : fmtDate(s); },
  },
  {
    id: 'review', header: 'Last review', accessorFn: (v) => v.lastReview ?? '',
    cell: ({ row }) => (row.original.lastReview ? fmtDate(row.original.lastReview) : <UnknownBadge />),
  },
  { id: 'risk', header: 'Max app risk', accessorFn: (v) => v.maxRisk, sortDescFirst: true },
  { id: 'reasons', header: 'Why priority', accessorFn: (v) => v.reasons.join('; '), cell: ({ getValue }) => <span className="block max-w-sm truncate text-xs" title={String(getValue())}>{String(getValue()) || '—'}</span> },
];

type View = 'priority' | 'unverified' | 'all';

export function Vendors() {
  const { apps, settings, openApp } = useAppData();
  const [view, setView] = useState<View>('priority');
  const groups = useMemo(() => vendorGroups(apps, settings.scoring.tiers), [apps, settings.scoring.tiers]);
  const [selected, setSelected] = useState<string | null>(null);
  const tests: Record<View, (v: VendorGroup) => boolean> = {
    priority: (v) => v.priority,
    unverified: (v) => !v.verified,
    all: () => true,
  };
  const sel = groups.find((g) => g.key === selected);

  return (
    <div className="space-y-4">
      <PageHeader title="Third-Party / Vendors" description="Third-party apps grouped by publisher tenant. Priority vendors hold High/Critical or application permissions, are unverified with sensitive access, or have user-consented sensitive scopes." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Vendors" value={groups.length} />
        <Stat label="Third-party apps" value={groups.reduce((s, g) => s + g.apps.length, 0)} />
        <Stat label="Priority vendors" value={groups.filter((g) => g.priority).length} tone="bad" />
        <Stat label="Unverified publishers" value={groups.filter((g) => !g.verified).length} tone="warn" />
      </div>
      <Chips label="Vendor view" value={view} onChange={(v) => setView(v as View)} options={[
        { id: 'priority', label: 'Priority', count: groups.filter(tests.priority).length },
        { id: 'unverified', label: 'Unverified', count: groups.filter(tests.unverified).length },
        { id: 'all', label: 'All', count: groups.length },
      ]} />
      <DataTable key={view} data={groups.filter(tests[view])} columns={columns} onRowClick={(v) => setSelected(v.key)} getRowLabel={(v) => v.name}
        initialSorting={[{ id: 'risk', desc: true }]} exportName={`vendors-${view}`} />
      {sel && (
        <section className="card" aria-labelledby="vendor-apps-h">
          <div className="mb-2 flex items-center">
            <h2 id="vendor-apps-h" className="font-medium">{sel.name}: {sel.apps.length} app{sel.apps.length === 1 ? '' : 's'}</h2>
            <button className="btn ml-auto" onClick={() => setSelected(null)}>Close</button>
          </div>
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {sel.apps.map((a) => (
              <li key={a.appId}>
                <button className="flex w-full items-center gap-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => openApp(a.appId)}>
                  <span className="flex-1 font-medium">{a.displayName}</span>
                  <TierBadge tier={a.topTier} />
                  <span className="tabular-nums muted">risk {a.risk.score}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
