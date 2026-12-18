import type { Privilege } from '../../agents/model';
import type { AgentScore } from '../../agents/score';

export const RUNS_AS_LABEL: Record<AgentScore['runsAs'], string> = { itself: 'Itself', user: 'User', unknown: 'Unknown', none: 'Nothing found' };

export const PRIV_CLASS: Record<Privilege, string> = {
  critical: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
  high: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  low: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  unknown: 'bg-slate-100 italic text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};
