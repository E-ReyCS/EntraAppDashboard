import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { Badge, TierBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { ssoLabel, TIER_LABEL, textOrUnknown, triLabel } from '../../lib/format';
import { modernizationItems, tierRank, type ModernizationItem } from '../../scoring';
import { useAppData } from '../../store/AppData';

const PRI_CLS = {
  P1: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  P2: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  P3: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
} as const;

const columns: ColumnDef<ModernizationItem, unknown>[] = [
  { id: 'rank', header: '#', accessorFn: (_i, idx) => idx + 1, enableHiding: false },
  { id: 'app', header: 'App', accessorFn: (i) => i.app.displayName, cell: ({ row }) => <span className="font-medium">{row.original.app.displayName}</span>, enableHiding: false },
  { id: 'priority', header: 'Priority', accessorFn: (i) => i.priority, cell: ({ row }) => <Badge className={PRI_CLS[row.original.priority]}>{row.original.priority}</Badge> },
  { id: 'gaps', header: 'Missing', accessorFn: (i) => i.gaps.join(', '), cell: ({ row }) => <span className="flex gap-1">{row.original.gaps.map((g) => <Badge key={g}>{g}</Badge>)}</span> },
  { id: 'users', header: 'Users', accessorFn: (i) => i.users, sortDescFirst: true },
  { id: 'crit', header: 'Criticality', accessorFn: (i) => textOrUnknown(i.app.metadata.criticality) },
  {
    id: 'tier', header: 'Top tier', accessorFn: (i) => tierRank(i.app.topTier), sortDescFirst: true,
    cell: ({ row }) => <TierBadge tier={row.original.app.topTier} />, meta: { csv: (i: ModernizationItem) => (i.app.topTier ? TIER_LABEL[i.app.topTier] : 'None') },
  },
  { id: 'internet', header: 'Internet-facing', accessorFn: (i) => triLabel(i.app.metadata.internetFacing) },
  { id: 'sso', header: 'SSO mode', accessorFn: (i) => ssoLabel(i.app.ssoMode) },
  { id: 'rem', header: 'Recommended remediation', accessorFn: (i) => i.remediation, cell: ({ getValue }) => <span className="block max-w-md truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
  { id: 'reduction', header: 'Hygiene points removed', accessorFn: (i) => i.scoreReduction, sortDescFirst: true, cell: ({ getValue }) => <span className="tabular-nums">−{String(getValue())}</span> },
];

type View = 'all' | 'P1' | 'SSO' | 'MFA' | 'CA';

export function Modernization() {
  const { apps, openApp } = useAppData();
  const [view, setView] = useState<View>('all');
  const items = useMemo(() => modernizationItems(apps), [apps]);
  const tests: Record<View, (i: ModernizationItem) => boolean> = {
    all: () => true,
    P1: (i) => i.priority === 'P1',
    SSO: (i) => i.gaps.includes('SSO'),
    MFA: (i) => i.gaps.includes('MFA'),
    CA: (i) => i.gaps.includes('CA'),
  };
  const count = (v: View) => items.filter(tests[v]).length;
  const totalReduction = items.reduce((s, i) => s + i.scoreReduction, 0);

  return (
    <div className="space-y-4">
      <PageHeader title="Modernization" description="Apps people use that lack SSO, MFA or Conditional Access coverage. Ranked by users, then business criticality, permission tier and internet exposure. Users = active users where known, otherwise assigned users and groups." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Apps to modernize" value={items.length} />
        <Stat label="P1" value={count('P1')} tone="bad" />
        <Stat label="Missing SSO" value={count('SSO')} tone="warn" />
        <Stat label="Missing MFA" value={count('MFA')} tone="warn" />
        <Stat label="Total hygiene points removed if all fixed" value={`−${totalReduction}`} tone="good" />
      </div>
      <Chips label="Modernization view" value={view} onChange={(v) => setView(v as View)} options={[
        { id: 'all', label: 'All', count: items.length },
        { id: 'P1', label: 'P1 only', count: count('P1') },
        { id: 'SSO', label: 'Missing SSO', count: count('SSO') },
        { id: 'MFA', label: 'Missing MFA', count: count('MFA') },
        { id: 'CA', label: 'Missing CA', count: count('CA') },
      ]} />
      <DataTable key={view} data={items.filter(tests[view])} columns={columns} onRowClick={(i) => openApp(i.app.appId)} getRowLabel={(i) => i.app.displayName}
        initialHidden={['internet', 'sso']} exportName={`modernization-${view}`} />
    </div>
  );
}
