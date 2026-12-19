import { CalendarPlus, ChevronDown, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { fmtDate } from '../../lib/dates';
import { downloadText, fileStamp } from '../../lib/download';
import { makeIcs } from '../../lib/ical';
import { expiryByOwner, expiryEvents, NO_OWNER, type CredentialRow } from '../../scoring';
import { useAppData } from '../../store/AppData';

const HORIZONS = [30, 90, 180, 365] as const;

/** Upcoming expiries grouped by owner, with an iCal file per owner or for everything. */
export function ExpiryCalendar({ rows }: { rows: CredentialRow[] }) {
  const { openApp } = useAppData();
  const [horizon, setHorizon] = useState<number>(90);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const groups = useMemo(() => expiryByOwner(rows, horizon), [rows, horizon]);
  const upcoming = rows.filter((r) => r.daysRemaining >= 0 && r.daysRemaining <= horizon);

  const ics = (list: CredentialRow[], name: string, file: string) =>
    downloadText(fileStamp(file, 'ics'), makeIcs(expiryEvents(list), name), 'text/calendar;charset=utf-8');
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <section className="card space-y-3" aria-labelledby="cal-h">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="cal-h" className="font-medium">Expiry calendar by owner</h2>
          <p className="text-sm muted">Who has credentials expiring soon. Download a calendar file (.ics) for everything or for one owner. Each event reminds 14 days and 1 day before.</p>
        </div>
        <div>
          <label className="label" htmlFor="cal-horizon">Next</label>
          <select id="cal-horizon" className="input" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
            {HORIZONS.map((h) => <option key={h} value={h}>{h} days</option>)}
          </select>
        </div>
        <button className="btn" disabled={!upcoming.length} onClick={() => ics(upcoming, `App credential expiries (next ${horizon} days)`, `credential-expiries-${horizon}d`)}>
          <CalendarPlus className="size-4" aria-hidden /> All ({upcoming.length}) as .ics
        </button>
      </div>
      {groups.length === 0 ? <p className="text-sm muted">Nothing expires in the next {horizon} days.</p> : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {groups.map((g) => {
            const isOpen = open.has(g.key);
            return (
              <li key={g.key} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={isOpen} onClick={() => toggle(g.key)}>
                    {isOpen ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
                    <span className={g.key === NO_OWNER ? 'font-medium text-amber-700 dark:text-amber-400' : 'font-medium'}>{g.name}</span>
                    {g.upn && <span className="truncate text-xs muted">{g.upn}</span>}
                    <Badge>{g.rows.length}</Badge>
                    <span className="text-xs muted">next {fmtDate(g.next)}</span>
                  </button>
                  <button className="btn" onClick={() => ics(g.rows, `App credential expiries: ${g.name}`, `credential-expiries-${(g.upn ?? g.name).replace(/[^\w.@-]+/g, '-').slice(0, 40)}`)}>
                    <CalendarPlus className="size-4" aria-hidden /> .ics
                  </button>
                </div>
                {isOpen && (
                  <ul className="mt-2 space-y-1 pl-6 text-sm">
                    {g.rows.map((r) => (
                      <li key={`${r.cred.id}:${r.app.appId}`} className="flex flex-wrap items-center gap-x-3">
                        <span className="w-24 tabular-nums">{fmtDate(r.cred.end)}</span>
                        <span className="w-16 text-xs tabular-nums muted">{r.daysRemaining}d</span>
                        <button className="font-medium text-blue-600 hover:underline dark:text-blue-400" onClick={() => openApp(r.app.appId)}>{r.app.displayName}</button>
                        <span className="text-xs muted">{r.cred.usage === 'samlSigning' ? 'SAML signing certificate' : r.cred.kind === 'secret' ? 'Client secret' : 'Certificate'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
