import { AlertTriangle, ChevronDown, ChevronUp, Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { useAppData } from '../store/AppData';

/** Collection progress, collection errors and per-source warnings (403s etc.). */
export function StatusBanners() {
  const { dataset, collecting, collectError } = useAppData();
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const warnings = dataset?.source === 'live' ? dataset.warnings : [];
  const warnKey = `${dataset?.asOf}|${warnings.length}`;

  return (
    <>
      {collecting && (
        <div role="status" aria-live="polite" className="flex items-center gap-2 bg-blue-50 px-4 py-2 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-200">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          <span>Reading from Microsoft Graph: {collecting.step}</span>
          {collecting.total > 0 ? (
            <>
              <span className="tabular-nums">{collecting.done} / {collecting.total}</span>
              <div className="h-1.5 w-40 rounded-full bg-blue-200 dark:bg-blue-900">
                <div className="h-1.5 rounded-full bg-blue-600" style={{ width: `${(collecting.done / collecting.total) * 100}%` }} />
              </div>
            </>
          ) : collecting.done > 0 ? <span className="tabular-nums">{collecting.done} items</span> : null}
        </div>
      )}
      {collectError && (
        <div role="alert" className="flex items-start gap-2 bg-red-50 px-4 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {collectError}
        </div>
      )}
      {warnings.length > 0 && dismissed !== warnKey && (
        <div className="bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            <span>Some data couldn't be read ({warnings.length}). Affected values show as Unknown or n/a.</span>
            <button className="inline-flex items-center gap-1 underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              {open ? 'Hide' : 'Details'} {open ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
            <button className="ml-auto" aria-label="Dismiss" onClick={() => setDismissed(warnKey)}><X className="size-4" /></button>
          </div>
          {open && <ul className="mt-2 list-disc space-y-1 pl-6">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </div>
      )}
    </>
  );
}
