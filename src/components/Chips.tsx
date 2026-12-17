import clsx from 'clsx';

export interface ChipOption { id: string; label: string; count?: number }

/** Single-select chip group (radio semantics). */
export function Chips({ options, value, onChange, label }: {
  options: ChipOption[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={clsx(
              'rounded-full border px-3 py-1 text-sm',
              on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800',
            )}
          >
            {o.label}
            {o.count !== undefined && <span className={clsx('ml-1.5 tabular-nums', on ? 'text-blue-100' : 'muted')}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
