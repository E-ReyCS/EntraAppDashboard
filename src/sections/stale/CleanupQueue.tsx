import type { ColumnDef } from '@tanstack/react-table';
import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, BandBadge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { Stat } from '../../components/Stat';
import { downloadCsv } from '../../lib/csv';
import { fileStamp } from '../../lib/download';
import { CLEANUP_REASON_LABEL, cleanupQueue, cleanupTickets, type CleanupItem, type CleanupPriority } from '../../scoring';
import { useAppData } from '../../store/AppData';

const PRIORITY_CLASS: Record<CleanupPriority, string> = {
  P1: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  P2: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  P3: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const columns: ColumnDef<CleanupItem, unknown>[] = [
  { id: 'priority', header: 'Priority', accessorFn: (i) => i.points, sortDescFirst: true, cell: ({ row }) => <Badge className={PRIORITY_CLASS[row.original.priority]}>{row.original.priority}</Badge>, meta: { csv: (i: CleanupItem) => i.priority } },
  { id: 'app', header: 'App', accessorFn: (i) => i.app.displayName, enableHiding: false, cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  {
    id: 'reasons', header: 'Why', accessorFn: (i) => i.reasons.map((r) => CLEANUP_REASON_LABEL[r]).join('; '),
    cell: ({ row }) => <span className="flex flex-wrap gap-1">{row.original.reasons.map((r) => <Badge key={r}>{CLEANUP_REASON_LABEL[r]}</Badge>)}</span>,
  },
  { id: 'action', header: 'Suggested action', accessorFn: (i) => i.action },
  { id: 'assignee', header: 'Assign to', accessorFn: (i) => i.assignee || '—' },
  { id: 'risk', header: 'Risk', accessorFn: (i) => i.app.risk.score, sortDescFirst: true, cell: ({ row }) => <BandBadge band={row.original.app.risk.band} score={row.original.app.risk.score} /> },
  { id: 'points', header: 'Points', accessorFn: (i) => i.points, sortDescFirst: true },
];

type Filter = 'all' | CleanupPriority;

/** One ranked list across orphaned, unused and expired-credential apps, exportable as tickets. */
export function CleanupQueue() {
  const { apps, now, settings, openApp } = useAppData();
  const [filter, setFilter] = useState<Filter>('all');
  const queue = useMemo(() => cleanupQueue(apps, now, settings.scoring.tiers), [apps, now, settings.scoring.tiers]);
  const n = (p: CleanupPriority) => queue.filter((i) => i.priority === p).length;
  const shown = queue.filter((i) => filter === 'all' || i.priority === filter);

  return (
    <section className="space-y-3" aria-labelledby="cleanup-h">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="cleanup-h" className="font-medium">Cleanup queue ({queue.length})</h2>
          <p className="text-sm muted">Apps with no owner, no sign-ins for 90+ days, only expired credentials, or nobody assigned, in one list. Risky leftovers rank first. Export it as tickets for Jira, ServiceNow or Azure Boards.</p>
        </div>
        <button className="btn" disabled={!shown.length} onClick={() => downloadCsv(fileStamp(`cleanup-tickets${filter === 'all' ? '' : `-${filter}`}`, 'csv'), cleanupTickets(shown))}>
          <Download className="size-4" aria-hidden /> Export as tickets (CSV)
        </button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="P1: act now" value={n('P1')} tone="bad" onClick={() => setFilter('P1')} active={filter === 'P1'} />
        <Stat label="P2: this quarter" value={n('P2')} tone="warn" onClick={() => setFilter('P2')} active={filter === 'P2'} />
        <Stat label="P3: tidy up" value={n('P3')} onClick={() => setFilter('P3')} active={filter === 'P3'} />
      </div>
      <Chips label="Priority" value={filter} onChange={(v) => setFilter(v as Filter)} options={[
        { id: 'all', label: 'All', count: queue.length }, { id: 'P1', label: 'P1', count: n('P1') }, { id: 'P2', label: 'P2', count: n('P2') }, { id: 'P3', label: 'P3', count: n('P3') },
      ]} />
      <DataTable key={filter} data={shown} columns={columns} onRowClick={(i) => openApp(i.app.appId)} getRowLabel={(i) => i.app.displayName}
        initialSorting={[{ id: 'priority', desc: true }]} pageSize={10} exportName={`cleanup-queue-${filter}`} />
    </section>
  );
}
