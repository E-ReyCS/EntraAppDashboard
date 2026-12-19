import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { Badge, TierBadge, UnknownBadge } from '../../components/Badge';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { fmtDate } from '../../lib/dates';
import { TIER_LABEL } from '../../lib/format';
import { activeOwners, isDeadApp, staleAction, staleBucket, STALE_BUCKETS, tierRank, type StaleAction } from '../../scoring';
import { useAppData } from '../../store/AppData';
import { CleanupQueue } from './CleanupQueue';
import { UNKNOWN, type ScoredApp } from '../../types';

interface StaleRow { app: ScoredApp; action: StaleAction; days: number | null }

const ACTION_CLASS: Record<StaleAction, string> = {
  Remove: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  'Business validation required': 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  'Find an owner, then decide': 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300',
  'Confirm with owner': 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300',
  Monitor: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const ownersCell = (a: ScoredApp) => {
  const o = activeOwners(a);
  return o.length ? o.map((x) => x.displayName).join(', ') : 'None';
};

const staleColumns: ColumnDef<StaleRow, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (r) => r.app.displayName, cell: ({ row }) => <span className="font-medium">{row.original.app.displayName}</span>, enableHiding: false },
  {
    id: 'lastSignIn', header: 'Last sign-in', accessorFn: (r) => r.days ?? Number.MAX_SAFE_INTEGER, sortDescFirst: true,
    cell: ({ row }) => {
      const v = row.original.app.lastSignIn;
      return v === null ? <span className="muted">Never</span> : v === UNKNOWN ? <UnknownBadge /> : `${fmtDate(v)} (${row.original.days}d)`;
    },
    meta: { csv: (r: StaleRow) => (r.app.lastSignIn === null ? 'Never' : r.app.lastSignIn === UNKNOWN ? 'Unknown' : fmtDate(r.app.lastSignIn)) },
  },
  { id: 'owners', header: 'Owners', accessorFn: (r) => ownersCell(r.app) },
  { id: 'assigned', header: 'Assigned', accessorFn: (r) => r.app.assignedPrincipals, sortDescFirst: true },
  { id: 'perms', header: 'Permissions', accessorFn: (r) => r.app.permissions.length, sortDescFirst: true },
  {
    id: 'tier', header: 'Top tier', accessorFn: (r) => tierRank(r.app.topTier), sortDescFirst: true,
    cell: ({ row }) => <TierBadge tier={row.original.app.topTier} />, meta: { csv: (r: StaleRow) => (r.app.topTier ? TIER_LABEL[r.app.topTier] : 'None') },
  },
  {
    id: 'action', header: 'Recommended action', accessorFn: (r) => r.action,
    cell: ({ row }) => <Badge className={ACTION_CLASS[row.original.action]}>{row.original.action}</Badge>,
  },
];

const deadColumns: ColumnDef<ScoredApp, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (a) => a.displayName, cell: ({ row }) => <span className="font-medium">{row.original.displayName}</span>, enableHiding: false },
  { id: 'owners', header: 'Owners', accessorFn: ownersCell },
  { id: 'perms', header: 'Permissions', accessorFn: (a) => a.permissions.length },
  { id: 'created', header: 'Created', accessorFn: (a) => a.createdDateTime ?? '', cell: ({ getValue }) => fmtDate(String(getValue())) },
  { id: 'action', header: 'Recommended action', accessorFn: (a) => (activeOwners(a).length ? 'Ask owner: assign users or remove' : 'Remove'), },
];

type Bucket = (typeof STALE_BUCKETS)[number] | 'never';

export function Stale() {
  const { apps, now, settings, dataset, openApp } = useAppData();
  const [bucket, setBucket] = useState<Bucket>(90);
  const available = !!dataset?.availability.signInActivity;

  const rows = useMemo<StaleRow[]>(() => apps.map((app) => {
    const d = app.lastSignIn === UNKNOWN || app.lastSignIn === null ? null : Math.floor((now.getTime() - new Date(app.lastSignIn).getTime()) / 86_400_000);
    return { app, days: d, action: staleAction(app, now, settings.scoring.tiers) };
  }), [apps, now, settings.scoring.tiers]);

  const inBucket = (r: StaleRow, b: Bucket) => {
    const sb = staleBucket(r.app, now);
    if (sb === null) return false;
    if (b === 'never') return sb === 'never';
    return sb === 'never' || sb >= b;
  };
  const visible = rows.filter((r) => inBucket(r, bucket));
  const dead = apps.filter(isDeadApp);
  const removeCount = rows.filter((r) => r.action === 'Remove').length;

  const deadSection = (
      <section className="space-y-3" aria-labelledby="dead-h">
      <div>
        <h2 id="dead-h" className="font-medium">Dead apps ({dead.length})</h2>
        <p className="text-sm muted">Assignment is required but nobody is assigned, so nobody can sign in.</p>
      </div>
      <DataTable data={dead} columns={deadColumns} onRowClick={(a) => openApp(a.appId)} getRowLabel={(a) => a.displayName} pageSize={10} exportName="dead-apps" />
    </section>
  );

  if (!available) {
    return (
      <div className="space-y-4">
        <PageHeader title="Stale Apps & Cleanup" />
        <CleanupQueue />
        <div className="card text-sm">Sign-in activity isn't available for this tenant (it needs the right licence and role), so stale apps can't be identified. Dead apps are still listed below.</div>
        {deadSection}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Stale Apps & Cleanup" description="Unused and orphaned apps are attack surface to clean up. They're scored as hygiene, not high risk, unless they also hold risky permissions." />
      <CleanupQueue />
      <h2 className="pt-2 font-medium">By days since last sign-in</h2>
      <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
        {STALE_BUCKETS.map((b) => (
          <Stat key={b} label={`No sign-in ${b}d+`} value={rows.filter((r) => inBucket(r, b)).length} tone={b >= 90 ? 'warn' : 'neutral'} onClick={() => setBucket(b)} active={bucket === b} />
        ))}
        <Stat label="Never signed in" value={rows.filter((r) => inBucket(r, 'never')).length} tone="warn" onClick={() => setBucket('never')} active={bucket === 'never'} />
      </div>
      <p className="text-sm muted">
        {visible.length} apps {bucket === 'never' ? 'have never signed in' : `with no sign-in for ${bucket}+ days (includes never)`}. {removeCount} apps overall are recommended for removal.
      </p>
      <DataTable
        key={String(bucket)}
        data={visible}
        columns={staleColumns}
        onRowClick={(r) => openApp(r.app.appId)}
        getRowLabel={(r) => r.app.displayName}
        initialSorting={[{ id: 'lastSignIn', desc: true }]}
        exportName={`stale-${bucket}`}
      />
      {deadSection}
    </div>
  );
}
