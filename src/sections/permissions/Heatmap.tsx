import { TierBadge } from '../../components/Badge';
import { GRANT_KINDS, type GrantKind, type HeatRow } from '../../scoring';

const KIND_LABEL: Record<GrantKind, string> = {
  application: 'Application',
  delegatedAdmin: 'Delegated (admin consent)',
  delegatedUser: 'Delegated (user consent)',
};

// Single-hue sequential ramp (light -> dark blue) for magnitude.
const RAMP = ['#e8f1fc', '#c6dcf6', '#94bdee', '#5c98e2', '#2a78d6', '#1b5aa6', '#123f75'];

function shade(v: number, max: number): { bg: string; fg: string } {
  if (v === 0) return { bg: 'transparent', fg: 'inherit' };
  const i = Math.min(RAMP.length - 1, Math.ceil((v / max) * (RAMP.length - 1)));
  return { bg: RAMP[i]!, fg: i >= 4 ? '#ffffff' : '#0f172a' };
}

/** Permission x grant kind, cells = number of apps. Real table, so it's accessible as-is. */
export function Heatmap({ rows, onSelect }: { rows: HeatRow[]; onSelect: (permission: string, kind: GrantKind) => void }) {
  const max = Math.max(1, ...rows.flatMap((r) => GRANT_KINDS.map((k) => r.counts[k])));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Number of apps holding each permission, by grant type</caption>
        <thead className="text-left text-xs muted">
          <tr>
            <th scope="col" className="py-1">Permission</th>
            <th scope="col">Tier</th>
            {GRANT_KINDS.map((k) => <th key={k} scope="col" className="px-1 text-center">{KIND_LABEL[k]}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.permission} className="border-t border-slate-100 dark:border-slate-800">
              <th scope="row" className="py-1 pr-2 text-left font-mono text-xs font-normal">{r.permission}</th>
              <td className="pr-2"><TierBadge tier={r.tier} /></td>
              {GRANT_KINDS.map((k) => {
                const v = r.counts[k];
                const c = shade(v, max);
                return (
                  <td key={k} className="p-0.5">
                    <button
                      disabled={v === 0}
                      onClick={() => onSelect(r.permission, k)}
                      title={`${r.permission}, ${KIND_LABEL[k]}: ${v} app${v === 1 ? '' : 's'}`}
                      aria-label={`${r.permission}, ${KIND_LABEL[k]}: ${v} apps`}
                      className="h-7 w-full rounded text-xs tabular-nums enabled:hover:ring-2 enabled:hover:ring-blue-500 disabled:text-slate-300 dark:disabled:text-slate-600"
                      style={{ background: c.bg, color: v === 0 ? undefined : c.fg }}
                    >
                      {v || '·'}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
