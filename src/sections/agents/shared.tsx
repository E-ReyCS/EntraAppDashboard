import type { AgentSourceResult, FactSource } from '../../agents/model';
import { Badge } from '../../components/Badge';


const STATUS_CLASS: Record<AgentSourceResult['status'], string> = {
  ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  partial: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
  denied: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  blocked: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  error: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  off: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};
const STATUS_LABEL: Record<AgentSourceResult['status'], string> = { ok: 'OK', partial: 'Partial', denied: 'Access denied', blocked: 'Blocked by browser', error: 'Error', off: 'Off' };

export function SourceStatusList({ sources }: { sources: AgentSourceResult[] }) {
  return (
    <ul className="space-y-1">
      {sources.map((s) => (
        <li key={s.id} className="flex flex-wrap items-baseline gap-2 text-xs">
          <Badge className={STATUS_CLASS[s.status]}>{STATUS_LABEL[s.status]}</Badge>
          <span className="font-medium">{s.label}</span>
          {s.detail && <span className="muted">{s.detail}</span>}
        </li>
      ))}
    </ul>
  );
}


export function SourceTag({ source }: { source: FactSource }) {
  if (source === 'override') return <Badge className="bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-300" title="Recorded manually in agent overrides">Manual</Badge>;
  if (source === 'unknown') return <Badge className="bg-slate-100 italic text-slate-600 dark:bg-slate-800 dark:text-slate-300" title="The API couldn't tell us. Unknown is a finding, not a blank.">Unknown</Badge>;
  return null;
}
