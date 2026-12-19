import type { ColumnDef } from '@tanstack/react-table';
import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { downloadCsv } from '../../lib/csv';
import { fileStamp } from '../../lib/download';
import { BAND_CLASS, BAND_LABEL } from '../../lib/format';
import { describePath, findEscalationPaths, kindLabel, type TargetResult, type TenantController } from '../../escalation/paths';
import { useAppData } from '../../store/AppData';
import { PathView } from './PathView';

const BAND_RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;

const targetColumns: ColumnDef<TargetResult, unknown>[] = [
  {
    id: 'severity', header: 'Severity', accessorFn: (t) => BAND_RANK[t.severity], sortDescFirst: true,
    cell: ({ row }) => <Badge className={BAND_CLASS[row.original.severity]}>{BAND_LABEL[row.original.severity]}</Badge>,
    meta: { csv: (t: TargetResult) => BAND_LABEL[t.severity] },
  },
  { id: 'app', header: 'Tier-0 app', accessorFn: (t) => t.app.displayName, enableHiding: false, cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  {
    id: 'why', header: 'Why Tier-0', accessorFn: (t) => t.why.join('; '),
    cell: ({ getValue }) => <span className="block max-w-xs truncate text-xs" title={String(getValue())}>{String(getValue())}</span>,
  },
  { id: 'paths', header: 'Paths', accessorFn: (t) => t.paths.length, sortDescFirst: true },
  { id: 'nonAdmins', header: 'People without admin role', accessorFn: (t) => t.nonAdminPeople.length, sortDescFirst: true },
  { id: 'ownerApps', header: 'Owner apps', accessorFn: (t) => t.ownerApps, sortDescFirst: true },
  {
    id: 'finding', header: 'Top finding', accessorFn: (t) => t.findings[0]?.text ?? 'Only tenant-wide admins',
    cell: ({ getValue }) => <span className="block max-w-sm truncate text-xs" title={String(getValue())}>{String(getValue())}</span>,
  },
];

const twColumns: ColumnDef<TenantController, unknown>[] = [
  { id: 'who', header: 'Who', accessorFn: (c) => c.principal.name, enableHiding: false, cell: ({ row }) => <span className="font-medium" title={row.original.principal.upn}>{row.original.principal.name}</span> },
  { id: 'kind', header: 'Type', accessorFn: (c) => kindLabel(c.principal.kind) },
  { id: 'how', header: 'How', accessorFn: (c) => c.detail },
  { id: 'mode', header: 'Takeover', accessorFn: (c) => (c.indirect ? 'After one extra step' : 'Direct') },
  { id: 'paths', header: 'Paths to it', accessorFn: (c) => c.paths.length, sortDescFirst: true },
];

/** Who can add a credential to a Tier-0 app, directly or through owner chains. */
export function EscalationPaths() {
  const { allApps, dataset, settings, openApp } = useAppData();
  const [includeHigh, setIncludeHigh] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedTw, setSelectedTw] = useState<string | null>(null);

  const res = useMemo(
    () => findEscalationPaths(allApps, dataset?.roleHolders, settings.scoring.tiers, { includeHigh }),
    [allApps, dataset?.roleHolders, settings.scoring.tiers, includeHigh],
  );
  const targets = settings.hideMicrosoft ? res.targets.filter((t) => t.app.appType !== 'microsoft') : res.targets;
  const adminIds = useMemo(() => new Set((dataset?.roleHolders ?? []).filter((h) => h.scope === '/').map((h) => h.principalId)), [dataset?.roleHolders]);
  const nonAdmins = new Set(targets.flatMap((t) => t.nonAdminPeople.filter((p) => p.enabled !== false && !p.deleted).map((p) => p.id)));
  const sel = targets.find((t) => t.app.appId === selected);
  const twKey = (c: TenantController) => `${c.principal.id}|${c.detail}`;
  const selTw = res.tenantWide.find((c) => twKey(c) === selectedTw);

  const exportPaths = () => {
    const rows = [['Target app', 'Severity', 'Path', 'Steps', 'Origin', 'Origin type', 'Origin UPN', 'Origin is tenant-wide admin']];
    for (const t of targets) for (const p of t.paths) {
      rows.push([t.app.displayName, BAND_LABEL[t.severity], describePath(p), String(p.steps.length), p.origin.name, kindLabel(p.origin.kind), p.origin.upn ?? '', adminIds.has(p.origin.id) ? 'Yes' : 'No']);
    }
    for (const c of res.tenantWide) {
      rows.push(['(every app)', 'Critical', `${c.principal.name} → ${c.detail}`, c.indirect ? '2' : '1', c.principal.name, kindLabel(c.principal.kind), c.principal.upn ?? '', c.via === 'tenantRole' ? 'Yes' : 'No']);
      for (const p of c.paths) rows.push(['(every app)', 'Critical', `${describePath(p)} → ${c.detail}`, String(p.steps.length + 1), p.origin.name, kindLabel(p.origin.kind), p.origin.upn ?? '', adminIds.has(p.origin.id) ? 'Yes' : 'No']);
    }
    downloadCsv(fileStamp('escalation-paths', 'csv'), rows);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Privilege escalation paths"
        description="Anyone who can add a secret or certificate to an app can act as that app. This page lists who can do that to Tier-0 apps: owners, owners of owner apps, and admins scoped to the app. Tenant-wide admins are listed once, below."
      >
        <button className="btn" onClick={exportPaths}><Download className="size-4" aria-hidden /> Export all paths (CSV)</button>
      </PageHeader>

      {!res.roleDataAvailable && (
        <div className="card text-sm" role="status">Admin role holders couldn't be read, so only owners, app permissions and roles held by apps are shown. See the warnings banner.</div>
      )}

      <Chips label="Targets" value={includeHigh ? 'high' : 't0'} onChange={(v) => { setIncludeHigh(v === 'high'); setSelected(null); }} options={[
        { id: 't0', label: 'Tier-0: Critical application permissions or privileged roles' },
        { id: 'high', label: 'Also High-tier application permissions' },
      ]} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Target apps" value={targets.length} />
        <Stat label="Reachable by people without an admin role" value={targets.filter((t) => t.nonAdminPeople.some((p) => p.enabled !== false && !p.deleted)).length} tone="bad" />
        <Stat label="People without an admin role on a path" value={nonAdmins.size} tone={nonAdmins.size ? 'bad' : 'good'} />
        <Stat label="Owned by another app" value={targets.filter((t) => t.ownerApps > 0).length} tone="warn" />
        <Stat label="Can take over any app" value={res.tenantWide.length} tone="warn" />
      </div>

      <DataTable
        key={String(includeHigh)}
        data={targets}
        columns={targetColumns}
        onRowClick={(t) => setSelected(t.app.appId)}
        getRowLabel={(t) => t.app.displayName}
        initialSorting={[{ id: 'severity', desc: true }]}
        exportName="escalation-targets"
      />

      {sel && (
        <section className="card space-y-3" aria-labelledby="target-h">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="target-h" className="font-medium">{sel.app.displayName}: {sel.paths.length} path{sel.paths.length === 1 ? '' : 's'}</h2>
            <Badge className={BAND_CLASS[sel.severity]}>{BAND_LABEL[sel.severity]}</Badge>
            <button className="btn ml-auto" onClick={() => openApp(sel.app.appId)}>Open app</button>
            <button className="btn" onClick={() => setSelected(null)}>Close</button>
          </div>
          <p className="text-sm muted">Tier-0 because of {sel.why.join(', ')}.</p>
          {sel.findings.length > 0 && (
            <ul className="space-y-1 text-sm">
              {sel.findings.map((f, i) => (
                <li key={i} className="flex items-center gap-2"><Badge className={BAND_CLASS[f.severity]}>{BAND_LABEL[f.severity]}</Badge>{f.text}</li>
              ))}
            </ul>
          )}
          {sel.paths.length === 0
            ? <p className="text-sm muted">No owners or scoped admins. Only the tenant-wide controllers below can take it over.</p>
            : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {sel.paths.map((p) => <li key={p.id} className="py-2"><PathView path={p} adminIds={adminIds} /></li>)}
              </ul>
            )}
        </section>
      )}

      <section className="space-y-3" aria-labelledby="tw-h">
        <div>
          <h2 id="tw-h" className="font-medium">Can take over any app ({res.tenantWide.length})</h2>
          <p className="text-sm muted">
            Global, Application and Cloud Application Administrators can add credentials to any app. Privileged Role Administrators, and apps holding RoleManagement.ReadWrite.Directory or AppRoleAssignment.ReadWrite.All, can grant themselves that power first.
            Keep this list short{settings.features.roleEligibility || dataset?.roleEligibilityCollected ? '' : '. PIM-eligible admins are left out unless you turn them on in Settings'}.
          </p>
        </div>
        <DataTable
          data={res.tenantWide}
          columns={twColumns}
          onRowClick={(c) => setSelectedTw(twKey(c))}
          getRowLabel={(c) => c.principal.name}
          pageSize={10}
          exportName="escalation-tenant-wide"
        />
        {selTw && (
          <div className="card space-y-2">
            <div className="flex items-center gap-2">
              <h3 className="font-medium">{selTw.principal.name}: {selTw.detail}</h3>
              {selTw.principal.appId && <button className="btn ml-auto" onClick={() => openApp(selTw.principal.appId!)}>Open app</button>}
              <button className={selTw.principal.appId ? 'btn' : 'btn ml-auto'} onClick={() => setSelectedTw(null)}>Close</button>
            </div>
            {selTw.paths.length === 0
              ? <p className="text-sm muted">{selTw.principal.appId ? 'This app has no owners, so only admins can reach it.' : 'A person or group holding the role directly.'}</p>
              : <ul className="divide-y divide-slate-100 dark:divide-slate-800">{selTw.paths.map((p) => <li key={p.id} className="py-2"><PathView path={p} adminIds={adminIds} /></li>)}</ul>}
          </div>
        )}
      </section>
    </div>
  );
}
