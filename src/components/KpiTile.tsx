import clsx from 'clsx';
import { Link } from 'react-router-dom';

export function KpiTile({ label, value, to, tone = 'neutral', hint }: {
  label: string;
  value: number | string;
  to: string;
  tone?: 'neutral' | 'good' | 'warn' | 'bad';
  hint?: string;
}) {
  return (
    <Link
      to={to}
      title={hint}
      className="card group block transition hover:border-blue-400 hover:shadow-md focus-visible:border-blue-500"
    >
      <div className="text-xs font-medium muted">{label}</div>
      <div
        className={clsx(
          'mt-1 text-2xl font-semibold tabular-nums',
          tone === 'bad' && 'text-red-600 dark:text-red-400',
          tone === 'warn' && 'text-amber-600 dark:text-amber-400',
          tone === 'good' && 'text-emerald-600 dark:text-emerald-400',
        )}
      >
        {value}
      </div>
    </Link>
  );
}
