import clsx from 'clsx';

/** Non-navigating KPI used inside sections; optional click selects a filter. */
export function Stat({ label, value, tone = 'neutral', onClick, active }: {
  label: string;
  value: number | string;
  tone?: 'neutral' | 'good' | 'warn' | 'bad';
  onClick?: () => void;
  active?: boolean;
}) {
  const body = (
    <>
      <div className="text-xs font-medium muted">{label}</div>
      <div className={clsx('mt-1 text-2xl font-semibold tabular-nums',
        tone === 'bad' && 'text-red-600 dark:text-red-400',
        tone === 'warn' && 'text-amber-600 dark:text-amber-400',
        tone === 'good' && 'text-emerald-600 dark:text-emerald-400')}>{value}</div>
    </>
  );
  if (!onClick) return <div className="card">{body}</div>;
  return (
    <button onClick={onClick} aria-pressed={active} className={clsx('card text-left transition hover:border-blue-400', active && 'border-blue-600 ring-1 ring-blue-600')}>
      {body}
    </button>
  );
}
