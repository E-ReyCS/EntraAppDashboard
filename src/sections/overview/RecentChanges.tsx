import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { Chips } from '../../components/Chips';
import { ExtLink } from '../../components/ExtLink';
import { portal } from '../../lib/portal';
import { AUDIT_LABEL, auditCounts } from '../../scoring';
import { useAppData } from '../../store/AppData';
import type { AuditKind } from '../../types';

const KIND_CLS: Record<AuditKind, string> = {
  newApp: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300',
  consent: 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300',
  owner: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
  credential: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  other: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

/** Last 30 days of app-management audit events. */
export function RecentChanges() {
  const { dataset, allApps, openApp } = useAppData();
  const [kind, setKind] = useState<AuditKind | 'all'>('all');
  const [limit, setLimit] = useState(10);
  const events = dataset?.audits;

  if (events === null || events === undefined) {
    return (
      <section className="card" aria-labelledby="changes-h">
        <h2 id="changes-h" className="font-medium">Recent changes (30 days)</h2>
        <p className="mt-1 text-sm muted">Audit events couldn't be read. See the warnings banner.</p>
      </section>
    );
  }
  const counts = auditCounts(events);
  const shown = events.filter((e) => kind === 'all' || e.kind === kind);

  return (
    <section className="card" aria-labelledby="changes-h">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 id="changes-h" className="font-medium">Recent changes (30 days)</h2>
        <Chips label="Change type" value={kind} onChange={(k) => { setKind(k as AuditKind | 'all'); setLimit(10); }} options={[
          { id: 'all', label: 'All', count: events.length },
          { id: 'newApp', label: 'New apps', count: counts.newApp },
          { id: 'consent', label: 'Consents', count: counts.consent },
          { id: 'owner', label: 'Owner changes', count: counts.owner },
          { id: 'credential', label: 'Credentials', count: counts.credential },
        ]} />
        <span className="ml-auto flex gap-3 text-xs">
          <Link to="/drift" className="text-blue-600 hover:underline dark:text-blue-400">Compare with a baseline</Link>
          <ExtLink href={portal.auditLogs()}>Audit logs</ExtLink>
        </span>
      </div>
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {shown.slice(0, limit).map((e) => {
          const app = allApps.find((a) => a.spId === e.targetId || a.appObjectId === e.targetId);
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="w-36 shrink-0 text-xs tabular-nums muted">{new Date(e.time).toLocaleString()}</span>
              <Badge className={KIND_CLS[e.kind]}>{AUDIT_LABEL[e.kind]}</Badge>
              <span className="min-w-0 flex-1 truncate">
                {e.activity}:{' '}
                {app ? <button className="font-medium text-blue-600 hover:underline dark:text-blue-400" onClick={() => openApp(app.appId)}>{e.targetName}</button> : <span className="font-medium">{e.targetName}</span>}
              </span>
              <span className="text-xs muted">{e.initiatedBy}</span>
              {e.result !== 'success' && <Badge className="bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300">{e.result}</Badge>}
            </li>
          );
        })}
        {shown.length === 0 && <li className="py-4 text-center muted">No events.</li>}
      </ul>
      {shown.length > limit && <button className="btn mt-2" onClick={() => setLimit((l) => l + 20)}>Show more ({shown.length - limit} left)</button>}
    </section>
  );
}
