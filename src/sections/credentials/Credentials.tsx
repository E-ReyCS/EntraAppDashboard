import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { BarList } from '../../components/BarList';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { ExtLink } from '../../components/ExtLink';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { fmtDate } from '../../lib/dates';
import { credentialRows, expiryTimeline, type CredentialRow } from '../../scoring';
import type { CredStatus } from '../../scoring';
import { useAppData } from '../../store/AppData';
import { ExpiryCalendar } from './ExpiryCalendar';

const STATUS: Record<CredStatus, { label: string; cls: string }> = {
  expired: { label: 'Expired', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300' },
  expiring30: { label: '< 30 days', cls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300' },
  expiring90: { label: '< 90 days', cls: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300' },
  ok: { label: 'OK', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300' },
};

const USAGE = { samlSigning: 'SAML signing', clientAuth: 'Client auth', other: 'Other' } as const;

const columns: ColumnDef<CredentialRow, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (r) => r.app.displayName, cell: ({ row }) => <span className="font-medium">{row.original.app.displayName}</span>, enableHiding: false },
  { id: 'type', header: 'Type', accessorFn: (r) => (r.cred.kind === 'certificate' ? 'Certificate' : 'Secret') },
  {
    id: 'usage', header: 'Usage', accessorFn: (r) => USAGE[r.cred.usage],
    cell: ({ row }) => <>{USAGE[row.original.cred.usage]}{row.original.cred.isActiveSigningCert && <Badge className="ml-1">Active</Badge>}</>,
  },
  { id: 'on', header: 'On', accessorFn: (r) => (r.cred.source === 'app' ? 'App registration' : 'Enterprise app') },
  { id: 'start', header: 'Start', accessorFn: (r) => r.cred.start, cell: ({ getValue }) => fmtDate(String(getValue())), meta: { csv: (r: CredentialRow) => fmtDate(r.cred.start) } },
  { id: 'expiry', header: 'Expiry', accessorFn: (r) => r.cred.end, cell: ({ getValue }) => fmtDate(String(getValue())), meta: { csv: (r: CredentialRow) => fmtDate(r.cred.end) } },
  {
    id: 'days', header: 'Days remaining', accessorFn: (r) => r.daysRemaining,
    cell: ({ row }) => <span className={`tabular-nums ${row.original.daysRemaining < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{row.original.daysRemaining}</span>,
  },
  { id: 'age', header: 'Age (days)', accessorFn: (r) => r.ageDays, sortDescFirst: true },
  { id: 'lifetime', header: 'Lifetime (days)', accessorFn: (r) => r.lifetimeDays, sortDescFirst: true },
  {
    id: 'status', header: 'Status', accessorFn: (r) => STATUS[r.status].label,
    sortingFn: (a, b) => a.original.daysRemaining - b.original.daysRemaining,
    cell: ({ row }) => <Badge className={STATUS[row.original.status].cls}>{STATUS[row.original.status].label}</Badge>,
  },
  { id: 'rec', header: 'Recommendation', accessorFn: (r) => r.recommendation, cell: ({ getValue }) => <span className="block max-w-sm truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
  {
    id: 'link', header: 'Portal', accessorFn: (r) => r.link ?? '', enableSorting: false,
    cell: ({ row }) => (row.original.link ? <ExtLink href={row.original.link}>Certificates & secrets</ExtLink> : null),
  },
];

type View = 'attention' | 'expired' | 'expiring30' | 'expiring90' | 'secrets' | 'signing' | 'all';

export function Credentials() {
  const { apps, now, openApp } = useAppData();
  const [view, setView] = useState<View>('attention');
  const all = useMemo(() => credentialRows(apps, now), [apps, now]);
  const tests: Record<View, (r: CredentialRow) => boolean> = {
    attention: (r) => r.status !== 'ok',
    expired: (r) => r.status === 'expired',
    expiring30: (r) => r.status === 'expiring30',
    expiring90: (r) => r.status === 'expiring90',
    secrets: (r) => r.cred.kind === 'secret',
    signing: (r) => r.cred.usage === 'samlSigning',
    all: () => true,
  };
  const count = (v: View) => all.filter(tests[v]).length;
  const rows = all.filter(tests[view]);
  const timeline = expiryTimeline(all, now);
  const longSecrets = all.filter((r) => r.cred.kind === 'secret' && r.lifetimeDays > 365).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Credentials" description="Certificates and client secrets, one row per credential. Sort by days remaining to see what expires next." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Total credentials" value={all.length} onClick={() => setView('all')} active={view === 'all'} />
        <Stat label="Expired" value={count('expired')} tone="bad" onClick={() => setView('expired')} active={view === 'expired'} />
        <Stat label="Expiring < 30 days" value={count('expiring30')} tone="bad" onClick={() => setView('expiring30')} active={view === 'expiring30'} />
        <Stat label="Expiring 30–90 days" value={count('expiring90')} tone="warn" onClick={() => setView('expiring90')} active={view === 'expiring90'} />
        <Stat label="Secrets valid > 1 year" value={longSecrets} tone="warn" onClick={() => setView('secrets')} active={view === 'secrets'} />
      </div>
      <section className="card" aria-labelledby="timeline-h">
        <h2 id="timeline-h" className="mb-2 font-medium">Expiry timeline (next 12 months)</h2>
        <BarList title="Credentials by expiry month" data={timeline} />
      </section>
      <ExpiryCalendar rows={all} />
      <Chips
        label="Credential view"
        value={view}
        onChange={(v) => setView(v as View)}
        options={[
          { id: 'attention', label: 'Needs attention', count: count('attention') },
          { id: 'expired', label: 'Expired', count: count('expired') },
          { id: 'expiring30', label: '< 30 days', count: count('expiring30') },
          { id: 'expiring90', label: '30–90 days', count: count('expiring90') },
          { id: 'secrets', label: 'Secrets', count: count('secrets') },
          { id: 'signing', label: 'SAML signing', count: count('signing') },
          { id: 'all', label: 'All', count: all.length },
        ]}
      />
      <DataTable
        key={view}
        data={rows}
        columns={columns}
        onRowClick={(r) => openApp(r.app.appId)}
        getRowLabel={(r) => r.app.displayName}
        initialSorting={[{ id: 'days', desc: false }]}
        initialHidden={['start', 'lifetime', 'on']}
        exportName={`credentials-${view}`}
      />
    </div>
  );
}
