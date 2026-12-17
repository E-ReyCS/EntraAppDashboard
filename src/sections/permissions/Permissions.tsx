import type { ColumnDef } from '@tanstack/react-table';
import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BandBadge, TierBadge, TypeBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { APP_TYPE_LABEL, TIER_LABEL } from '../../lib/format';
import { grantKind, permissionHeatmap, permissionRows, tierRank, type GrantKind, type PermissionRow } from '../../scoring';
import { useAppData } from '../../store/AppData';
import type { ScoredApp } from '../../types';
import { Heatmap } from './Heatmap';

const findingColumns: ColumnDef<PermissionRow, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (r) => r.app.displayName, cell: ({ row }) => <span className="font-medium">{row.original.app.displayName}</span>, enableHiding: false },
  { id: 'permission', header: 'Permission', accessorFn: (r) => r.grant.value, cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  { id: 'resource', header: 'Resource', accessorFn: (r) => r.grant.resourceName },
  { id: 'type', header: 'Type', accessorFn: (r) => r.grant.type, cell: ({ row }) => <TypeBadge type={row.original.grant.type} /> },
  {
    id: 'consent', header: 'Consent',
    accessorFn: (r) => (r.grant.consent === 'admin' ? 'Admin (tenant-wide)' : `User${r.grant.userConsentCount ? ` (${r.grant.userConsentCount} users)` : ''}`),
  },
  {
    id: 'tier', header: 'Tier', accessorFn: (r) => tierRank(r.tier), sortDescFirst: true,
    cell: ({ row }) => <TierBadge tier={row.original.tier} />, meta: { csv: (r: PermissionRow) => TIER_LABEL[r.tier] },
  },
  { id: 'publisher', header: 'Publisher', accessorFn: (r) => `${APP_TYPE_LABEL[r.app.appType]}${r.app.verifiedPublisher ? '' : ' (unverified)'}` },
  {
    id: 'risk', header: 'App risk', accessorFn: (r) => r.app.risk.score, sortDescFirst: true,
    cell: ({ row }) => <BandBadge band={row.original.app.risk.band} score={row.original.app.risk.score} />,
  },
];

const appColumns: ColumnDef<ScoredApp, unknown>[] = [
  { id: 'name', header: 'App', accessorFn: (a) => a.displayName, cell: ({ row }) => <span className="font-medium">{row.original.displayName}</span>, enableHiding: false },
  { id: 'risk', header: 'Risk', accessorFn: (a) => a.risk.score, sortDescFirst: true, cell: ({ row }) => <BandBadge band={row.original.risk.band} score={row.original.risk.score} /> },
  { id: 'tier', header: 'Top tier', accessorFn: (a) => tierRank(a.topTier), sortDescFirst: true, cell: ({ row }) => <TierBadge tier={row.original.topTier} />, meta: { csv: (a: ScoredApp) => (a.topTier ? TIER_LABEL[a.topTier] : 'None') } },
  { id: 'app', header: 'Application perms', accessorFn: (a) => a.permissions.filter((p) => p.type === 'application').length, sortDescFirst: true },
  { id: 'del', header: 'Delegated perms', accessorFn: (a) => a.permissions.filter((p) => p.type === 'delegated').length, sortDescFirst: true },
  { id: 'roles', header: 'Directory roles', accessorFn: (a) => a.directoryRoles.map((r) => r.roleName).join(', ') || '—' },
  { id: 'factors', header: 'Risk factors', accessorFn: (a) => a.risk.breakdown.filter((l) => l.points > 0 && !l.label.startsWith('Base')).map((l) => l.label).join('; '), cell: ({ getValue }) => <span className="block max-w-md truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
];

type View = 'critical' | 'high' | 'sensitive' | 'application' | 'userConsent' | 'all';

export function Permissions() {
  const { apps, settings, openApp } = useAppData();
  const [view, setView] = useState<View>('critical');
  const [cell, setCell] = useState<{ permission: string; kind: GrantKind } | null>(null);
  const tiers = settings.scoring.tiers;

  const rows = useMemo(() => permissionRows(apps, tiers), [apps, tiers]);
  const heat = useMemo(() => permissionHeatmap(rows), [rows]);
  const tests: Record<View, (r: PermissionRow) => boolean> = {
    critical: (r) => r.tier === 'critical',
    high: (r) => r.tier === 'high',
    sensitive: (r) => r.tier === 'sensitive',
    application: (r) => r.grant.type === 'application',
    userConsent: (r) => r.grant.consent === 'user',
    all: () => true,
  };
  const count = (v: View) => rows.filter(tests[v]).length;
  const visible = cell
    ? rows.filter((r) => r.grant.value === cell.permission && grantKind(r.grant) === cell.kind)
    : rows.filter(tests[view]);

  const mostPrivileged = useMemo(
    () => apps.filter((a) => tierRank(a.topTier) >= tierRank('high') || a.directoryRoles.length > 0),
    [apps],
  );
  const appsWith = (t: 'critical' | 'high') => apps.filter((a) => a.topTier === t).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Permissions Risk" description="API permissions by tier. Application permissions work tenant-wide with nobody signed in, so they weigh more than delegated ones." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Apps with Critical-tier perms" value={appsWith('critical')} tone="bad" />
        <Stat label="Apps with High-tier perms" value={appsWith('high')} tone="warn" />
        <Stat label="SPs holding directory roles" value={apps.filter((a) => a.directoryRoles.length > 0).length} tone="bad" />
        <Stat label="User-consented risky grants" value={count('userConsent')} tone="warn" />
      </div>

      <section className="card" aria-labelledby="heat-h">
        <h2 id="heat-h" className="font-medium">Permission heatmap</h2>
        <p className="mb-3 text-xs muted">Number of apps holding each Sensitive-or-higher permission. Click a cell to list those grants below.</p>
        <Heatmap rows={heat} onSelect={(permission, kind) => setCell({ permission, kind })} />
      </section>

      <section className="space-y-3" aria-labelledby="findings-h">
        <h2 id="findings-h" className="font-medium">Tiered findings</h2>
        {cell ? (
          <div className="flex items-center gap-2 text-sm">
            Showing <span className="font-mono">{cell.permission}</span> ({cell.kind === 'application' ? 'application' : cell.kind === 'delegatedAdmin' ? 'delegated, admin consent' : 'delegated, user consent'})
            <button className="btn" onClick={() => setCell(null)}><X className="size-3" aria-hidden /> Clear</button>
          </div>
        ) : (
          <Chips
            label="Permission view"
            value={view}
            onChange={(v) => setView(v as View)}
            options={[
              { id: 'critical', label: 'Critical', count: count('critical') },
              { id: 'high', label: 'High', count: count('high') },
              { id: 'sensitive', label: 'Sensitive', count: count('sensitive') },
              { id: 'application', label: 'Application type', count: count('application') },
              { id: 'userConsent', label: 'User consent', count: count('userConsent') },
              { id: 'all', label: 'All', count: rows.length },
            ]}
          />
        )}
        <DataTable
          key={cell ? `${cell.permission}-${cell.kind}` : view}
          data={visible}
          columns={findingColumns}
          onRowClick={(r) => openApp(r.app.appId)}
          getRowLabel={(r) => `${r.app.displayName} ${r.grant.value}`}
          initialSorting={[{ id: 'risk', desc: true }]}
          initialHidden={['resource']}
          exportName="permission-findings"
        />
      </section>

      <section className="space-y-3" aria-labelledby="priv-h">
        <h2 id="priv-h" className="font-medium">Most-privileged apps</h2>
        <DataTable
          data={mostPrivileged}
          columns={appColumns}
          onRowClick={(a) => openApp(a.appId)}
          getRowLabel={(a) => a.displayName}
          initialSorting={[{ id: 'risk', desc: true }]}
          pageSize={10}
          exportName="most-privileged-apps"
        />
      </section>
    </div>
  );
}
