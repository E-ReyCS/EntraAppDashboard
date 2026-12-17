import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { Badge, UnknownBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { fmtDate } from '../../lib/dates';
import { triLabel } from '../../lib/format';
import { allOwners, governanceGaps, hasBusinessOwner, ownerCoverage, reviewStatus, type OwnerCoverage, type ReviewStatus } from '../../scoring';
import { useAppData } from '../../store/AppData';
import { UNKNOWN, type Owner, type ScoredApp } from '../../types';

const COVERAGE: Record<OwnerCoverage, { label: string; cls: string }> = {
  none: { label: 'No owner', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300' },
  allDeparted: { label: 'All departed', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300' },
  single: { label: 'Single owner', cls: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300' },
  multiple: { label: 'Multiple owners', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300' },
};
const REVIEW: Record<ReviewStatus, string> = { current: 'Current', overdue: 'Overdue', unknown: 'Unknown' };

function ownerList(list: Owner[]) {
  if (list.length === 0) return <span className="muted">—</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {list.map((o) => (
        <span key={o.id} className={o.enabled === false || o.deleted ? 'text-red-600 line-through dark:text-red-400' : ''} title={o.deleted ? 'Deleted' : o.enabled === false ? 'Disabled' : undefined}>
          {o.displayName}
        </span>
      ))}
    </span>
  );
}
const names = (l: Owner[]) => l.map((o) => `${o.displayName}${o.deleted ? ' (deleted)' : o.enabled === false ? ' (disabled)' : ''}`).join('; ');

function columns(now: Date): ColumnDef<ScoredApp, unknown>[] {
  return [
    { id: 'app', header: 'App', accessorFn: (a) => a.displayName, cell: ({ row }) => <span className="font-medium">{row.original.displayName}</span>, enableHiding: false },
    {
      id: 'coverage', header: 'Technical ownership', accessorFn: (a) => COVERAGE[ownerCoverage(a)].label,
      cell: ({ row }) => { const c = COVERAGE[ownerCoverage(row.original)]; return <Badge className={c.cls}>{c.label}</Badge>; },
    },
    { id: 'spOwners', header: 'Owners: enterprise app', accessorFn: (a) => names(a.technicalOwners.sp), cell: ({ row }) => ownerList(row.original.technicalOwners.sp) },
    { id: 'appOwners', header: 'Owners: app registration', accessorFn: (a) => names(a.technicalOwners.app), cell: ({ row }) => ownerList(row.original.technicalOwners.app) },
    {
      id: 'business', header: 'Business owner', accessorFn: (a) => (a.metadata.businessOwner === UNKNOWN ? 'Unknown' : a.metadata.businessOwner),
      cell: ({ row }) => (row.original.metadata.businessOwner === UNKNOWN ? <UnknownBadge /> : row.original.metadata.businessOwner),
    },
    {
      id: 'review', header: 'Last review', accessorFn: (a) => (a.metadata.lastReview === UNKNOWN ? '' : a.metadata.lastReview),
      cell: ({ row }) => {
        const r = row.original.metadata.lastReview;
        const s = reviewStatus(row.original, now);
        return r === UNKNOWN ? <UnknownBadge /> : <span className={s === 'overdue' ? 'text-red-600 dark:text-red-400' : ''}>{fmtDate(r)}</span>;
      },
      meta: { csv: (a: ScoredApp) => (a.metadata.lastReview === UNKNOWN ? 'Unknown' : fmtDate(a.metadata.lastReview)) },
    },
    { id: 'reviewStatus', header: 'Review status', accessorFn: (a) => REVIEW[reviewStatus(a, now)] },
    { id: 'documented', header: 'Documented', accessorFn: (a) => triLabel(a.metadata.documented) },
    {
      id: 'gaps', header: 'Gaps', accessorFn: (a) => governanceGaps(a, now).join('; '),
      cell: ({ row }) => { const g = governanceGaps(row.original, now); return <span className="block max-w-sm truncate text-xs" title={g.join('; ')}>{g.length ? g.join(' · ') : 'None'}</span>; },
    },
  ];
}

type View = 'gaps' | 'none' | 'single' | 'multiple' | 'departed' | 'noBusiness' | 'reviewDue' | 'mismatch' | 'all';

export function Ownership() {
  const { apps, now, openApp } = useAppData();
  const [view, setView] = useState<View>('gaps');
  const scope = useMemo(() => apps.filter((a) => a.appType !== 'microsoft'), [apps]);
  const cols = useMemo(() => columns(now), [now]);

  const tests: Record<View, (a: ScoredApp) => boolean> = {
    gaps: (a) => governanceGaps(a, now).length > 0,
    none: (a) => ownerCoverage(a) === 'none' || ownerCoverage(a) === 'allDeparted',
    single: (a) => ownerCoverage(a) === 'single',
    multiple: (a) => ownerCoverage(a) === 'multiple',
    departed: (a) => allOwners(a).some((o) => o.enabled === false || o.deleted),
    noBusiness: (a) => !hasBusinessOwner(a),
    reviewDue: (a) => reviewStatus(a, now) !== 'current',
    // Two owner lists that don't sync: flag apps where both exist and differ.
    mismatch: (a) => {
      const sp = a.technicalOwners.sp.map((o) => o.id).sort().join();
      const ap = a.technicalOwners.app.map((o) => o.id).sort().join();
      return !!a.spId && !!a.appObjectId && sp !== ap;
    },
    all: () => true,
  };
  const count = (v: View) => scope.filter(tests[v]).length;
  const pct = (n: number) => (scope.length ? `${Math.round((n / scope.length) * 100)}%` : '—');

  return (
    <div className="space-y-4">
      <PageHeader
        title="Ownership & Governance"
        description="Technical owners (Entra Owners field: who can manage the app) are separate from business owners (metadata: who is accountable). Microsoft first-party apps are excluded."
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="No technical owner" value={count('none')} tone="bad" onClick={() => setView('none')} active={view === 'none'} />
        <Stat label="Single owner" value={count('single')} tone="warn" onClick={() => setView('single')} active={view === 'single'} />
        <Stat label="Multiple owners" value={count('multiple')} tone="good" onClick={() => setView('multiple')} active={view === 'multiple'} />
        <Stat label="Departed owner listed" value={count('departed')} tone="bad" onClick={() => setView('departed')} active={view === 'departed'} />
        <Stat label="No business owner" value={count('noBusiness')} tone="warn" onClick={() => setView('noBusiness')} active={view === 'noBusiness'} />
        <Stat label="Review overdue/unknown" value={count('reviewDue')} tone="warn" onClick={() => setView('reviewDue')} active={view === 'reviewDue'} />
        <Stat label="Business owner coverage" value={pct(scope.length - count('noBusiness'))} />
      </div>
      <Chips
        label="Ownership view"
        value={view}
        onChange={(v) => setView(v as View)}
        options={[
          { id: 'gaps', label: 'Any gap', count: count('gaps') },
          { id: 'none', label: 'No owner', count: count('none') },
          { id: 'single', label: 'Single owner', count: count('single') },
          { id: 'departed', label: 'Departed owners', count: count('departed') },
          { id: 'noBusiness', label: 'No business owner', count: count('noBusiness') },
          { id: 'reviewDue', label: 'Review due', count: count('reviewDue') },
          { id: 'mismatch', label: 'Owner lists differ', count: count('mismatch') },
          { id: 'all', label: 'All', count: scope.length },
        ]}
      />
      <DataTable
        key={view}
        data={scope.filter(tests[view])}
        columns={cols}
        onRowClick={(a) => openApp(a.appId)}
        getRowLabel={(a) => a.displayName}
        initialHidden={['documented', 'reviewStatus']}
        exportName={`ownership-${view}`}
      />
    </div>
  );
}
