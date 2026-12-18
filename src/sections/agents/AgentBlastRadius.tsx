import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, BandBadge, UnknownBadge } from '../../components/Badge';
import { DataTable } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { PLATFORM_LABEL, type Platform } from '../../agents/model';
import { fmtDate } from '../../lib/dates';
import { BAND_LABEL } from '../../lib/format';
import { useAppData, type AgentRow } from '../../store/AppData';
import { UNKNOWN, type Band } from '../../types';
import { AgentDrawer } from './AgentDrawer';
import { RUNS_AS_LABEL } from './labels';
import { SourceStatusList } from './shared';

const BAND_RANK: Record<Band, number> = { low: 0, medium: 1, high: 2, critical: 3 };

function ownerText(r: AgentRow): string {
  const o = r.agent.owner;
  if (o === null) return 'None';
  if (o === UNKNOWN) return 'Unknown';
  return `${o.displayName}${o.active === false ? (o.deleted ? ' (deleted)' : ' (disabled)') : ''}`;
}

function activityText(r: AgentRow): string {
  const la = r.agent.lastActivity;
  if (la === null) return 'Never';
  if (la === UNKNOWN) return 'Unknown';
  return `${fmtDate(la.date)}${la.kind === 'signIn' ? '' : la.kind === 'published' ? ' (published)' : ' (created)'}`;
}

const columns: ColumnDef<AgentRow, unknown>[] = [
  { id: 'name', header: 'Agent', accessorFn: (r) => r.agent.label, cell: ({ row }) => <span className="font-medium">{row.original.agent.label}</span>, enableHiding: false },
  { id: 'platform', header: 'Platform', accessorFn: (r) => PLATFORM_LABEL[r.agent.platform] },
  {
    id: 'runsAs', header: 'Runs as', accessorFn: (r) => RUNS_AS_LABEL[r.score.runsAs],
    cell: ({ row }) => {
      const v = row.original.score.runsAs;
      return v === 'unknown' ? <UnknownBadge /> : <Badge className={v === 'itself' ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300' : v === 'user' ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300' : undefined}>{RUNS_AS_LABEL[v]}</Badge>;
    },
  },
  { id: 'callers', header: 'Who can talk to it', accessorFn: (r) => r.callers, cell: ({ row }) => (row.original.callers === 'Unknown' ? <UnknownBadge /> : row.original.callers) },
  { id: 'reach', header: 'What it can reach', accessorFn: (r) => r.reach, cell: ({ row }) => <span className="text-xs">{row.original.reach === 'Unknown' ? <UnknownBadge /> : row.original.reach}</span> },
  {
    id: 'score', header: 'Risk', accessorFn: (r) => r.score.score, sortDescFirst: true,
    cell: ({ row }) => <BandBadge band={row.original.score.level} score={row.original.score.score} />,
    meta: { csv: (r: AgentRow) => r.score.score },
  },
  { id: 'level', header: 'Risk level', accessorFn: (r) => BAND_RANK[r.score.level], cell: ({ row }) => BAND_LABEL[row.original.score.level], meta: { csv: (r: AgentRow) => BAND_LABEL[r.score.level] } },
  { id: 'owner', header: 'Owner', accessorFn: ownerText, cell: ({ row }) => { const t = ownerText(row.original); return t === 'Unknown' ? <UnknownBadge /> : <span className={row.original.agent.owner === null || (row.original.agent.owner !== UNKNOWN && row.original.agent.owner.active === false) ? 'text-red-700 dark:text-red-400' : ''}>{t}</span>; } },
  { id: 'activity', header: 'Last activity', accessorFn: activityText, cell: ({ row }) => { const t = activityText(row.original); return t === 'Unknown' ? <UnknownBadge /> : <span className="text-xs">{t}</span>; } },
];

type Filter = { platform: 'all' | Platform; runsAs: 'all' | AgentRow['score']['runsAs']; level: 'all' | Band; secrets: boolean; wholeOrg: boolean };

export function AgentBlastRadius() {
  const { agentRows, dataset, settings } = useAppData();
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState<Filter>({ platform: 'all', runsAs: 'all', level: 'all', secrets: false, wholeOrg: false });
  const selected = params.get('agent');
  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('agent', id); else next.delete('agent');
    setParams(next, { replace: !id });
  };

  const rows = useMemo(() => agentRows.filter((r) =>
    (f.platform === 'all' || r.agent.platform === f.platform)
    && (f.runsAs === 'all' || r.score.runsAs === f.runsAs)
    && (f.level === 'all' || r.score.level === f.level)
    && (!f.secrets || r.score.touchesSecrets)
    && (!f.wholeOrg || r.score.wholeOrg)), [agentRows, f]);

  const ag = dataset?.agents;
  if (!ag) {
    return (
      <div className="space-y-4">
        <PageHeader title="AI Agents: Blast Radius" description="If an agent gets abused, what can it reach, and who can make it do that?" />
        <div className="card text-sm">
          {dataset?.source === 'live' && !settings.agents.enabled
            ? <>Agent collection is off. Turn it on under <Link className="text-blue-700 underline dark:text-blue-400" to="/settings">Settings → AI agents</Link>, grant admin consent for the extra scopes, then refresh.</>
            : <>Agent data wasn't collected. Check the warnings above, then refresh.</>}
        </div>
      </div>
    );
  }

  const itself = agentRows.filter((r) => r.score.runsAs === 'itself').length;
  const org = agentRows.filter((r) => r.score.wholeOrg).length;
  const secrets = agentRows.filter((r) => r.score.touchesSecrets).length;
  const crit = agentRows.filter((r) => r.score.level === 'critical' || r.score.level === 'high').length;
  const set = (patch: Partial<Filter>) => setF((x) => ({ ...x, ...patch }));
  const sel = 'input w-auto py-1 text-sm';

  return (
    <div className="space-y-4">
      <PageHeader title="AI Agents: Blast Radius" description="If an agent gets abused, what can it reach, and who can make it do that? Ranked by risk. Read-only." />

      {ag.sources.some((s) => s.status !== 'ok') && (
        <div className="card border-amber-300 text-sm dark:border-amber-700" role="status">
          <div className="mb-1 flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300"><AlertTriangle className="size-4" aria-hidden /> Some sources are incomplete, so some values show as Unknown</div>
          <SourceStatusList sources={ag.sources} />
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label="Agent indicators">
        <Stat label="Agents found" value={agentRows.length} />
        <Stat label="High / Critical" value={crit} tone={crit ? 'bad' : 'good'} onClick={() => set({ level: f.level === 'critical' ? 'all' : 'critical' })} active={f.level === 'critical'} />
        <Stat label="Run as themselves" value={itself} tone="warn" onClick={() => set({ runsAs: f.runsAs === 'itself' ? 'all' : 'itself' })} active={f.runsAs === 'itself'} />
        <Stat label="Reachable by whole org" value={org} tone="warn" onClick={() => set({ wholeOrg: !f.wholeOrg })} active={f.wholeOrg} />
        <Stat label="Path to secrets" value={secrets} tone={secrets ? 'bad' : 'good'} onClick={() => set({ secrets: !f.secrets })} active={f.secrets} />
      </section>

      <DataTable
        data={rows}
        columns={columns}
        initialSorting={[{ id: 'score', desc: true }]}
        initialHidden={['level']}
        exportName="agent-blast-radius"
        onRowClick={(r) => open(r.agent.id)}
        getRowLabel={(r) => `Open blast radius for ${r.agent.label}`}
        toolbar={(
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="sr-only" htmlFor="f-platform">Platform</label>
            <select id="f-platform" className={sel} value={f.platform} onChange={(e) => set({ platform: e.target.value as Filter['platform'] })}>
              <option value="all">All platforms</option>
              <option value="copilotStudio">Copilot Studio</option>
              <option value="foundry">Foundry</option>
              <option value="other">Other</option>
            </select>
            <label className="sr-only" htmlFor="f-runs">Runs as</label>
            <select id="f-runs" className={sel} value={f.runsAs} onChange={(e) => set({ runsAs: e.target.value as Filter['runsAs'] })}>
              <option value="all">Runs as: any</option>
              <option value="itself">Itself</option>
              <option value="user">User</option>
              <option value="unknown">Unknown</option>
              <option value="none">Nothing found</option>
            </select>
            <label className="sr-only" htmlFor="f-level">Risk level</label>
            <select id="f-level" className={sel} value={f.level} onChange={(e) => set({ level: e.target.value as Filter['level'] })}>
              <option value="all">Any risk level</option>
              {(['critical', 'high', 'medium', 'low'] as Band[]).map((b) => <option key={b} value={b}>{BAND_LABEL[b]}</option>)}
            </select>
            <label className="flex items-center gap-1"><input type="checkbox" checked={f.secrets} onChange={(e) => set({ secrets: e.target.checked })} /> Touches secrets</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={f.wholeOrg} onChange={(e) => set({ wholeOrg: e.target.checked })} /> Available to whole org</label>
          </div>
        )}
      />
      {ag.warnings.length > 0 && (
        <details className="card text-sm">
          <summary className="cursor-pointer font-medium">Collection warnings ({ag.warnings.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">{ag.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}
      <AgentDrawer agentId={selected} onClose={() => open(null)} />
    </div>
  );
}
