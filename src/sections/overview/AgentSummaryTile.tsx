import { Bot } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BandBadge } from '../../components/Badge';
import { PLATFORM_LABEL } from '../../agents/model';
import { useAppData } from '../../store/AppData';

/** Executive summary of agent blast radius for the Overview page. */
export function AgentSummaryTile() {
  const { agentRows, dataset, settings } = useAppData();
  if (!dataset?.agents) {
    if (dataset?.source !== 'live') return null;
    return (
      <section className="card text-sm" aria-labelledby="agents-h">
        <h2 id="agents-h" className="flex items-center gap-2 font-medium"><Bot className="size-4" aria-hidden /> AI agents</h2>
        <p className="mt-1 muted">{settings.agents.enabled ? "Agent data wasn't collected. See the warnings, then refresh." : <>Agent blast radius is off. Turn it on in <Link className="text-blue-700 underline dark:text-blue-400" to="/settings">Settings</Link>.</>}</p>
      </section>
    );
  }
  const total = agentRows.length;
  const itself = agentRows.filter((r) => r.score.runsAs === 'itself').length;
  const org = agentRows.filter((r) => r.score.wholeOrg).length;
  const secrets = agentRows.filter((r) => r.score.touchesSecrets).length;
  const top = agentRows.slice(0, 5);
  const stat = (label: string, value: number, bad?: boolean) => (
    <Link to="/agents" className="rounded-md border border-slate-200 p-2 hover:border-blue-400 dark:border-slate-700">
      <div className="text-xs muted">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${bad && value ? 'text-red-600 dark:text-red-400' : ''}`}>{value}</div>
    </Link>
  );
  return (
    <section className="card" aria-labelledby="agents-h">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="agents-h" className="flex items-center gap-2 font-medium"><Bot className="size-4" aria-hidden /> AI agents: blast radius</h2>
        <Link to="/agents" className="ml-auto text-xs text-blue-700 underline dark:text-blue-400">Open section</Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="grid grid-cols-2 gap-2">
          {stat('Agents', total)}
          {stat('Run as themselves', itself, true)}
          {stat('Reachable by whole org', org, true)}
          {stat('Path to secrets', secrets, true)}
        </div>
        <div>
          <div className="mb-1 text-xs font-medium muted">Top 5 by risk</div>
          <ol className="space-y-1">
            {top.map((r) => (
              <li key={r.agent.id}>
                <Link to={`/agents?agent=${encodeURIComponent(r.agent.id)}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-blue-50/50 dark:hover:bg-slate-800/50">
                  <BandBadge band={r.score.level} score={r.score.score} />
                  <span className="truncate font-medium">{r.agent.label}</span>
                  <span className="ml-auto shrink-0 text-xs muted">{PLATFORM_LABEL[r.agent.platform]} · {r.callers}</span>
                </Link>
              </li>
            ))}
            {top.length === 0 && <li className="text-sm muted">No agents found.</li>}
          </ol>
        </div>
      </div>
    </section>
  );
}
