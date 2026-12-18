import { AlertTriangle } from 'lucide-react';
import { BandBadge, TierBadge } from '../../components/Badge';
import { BarList } from '../../components/BarList';
import { KpiTile } from '../../components/KpiTile';
import { TrendChart, TrendNote } from '../../components/TrendChart';
import { BAND_LABEL, ssoLabel } from '../../lib/format';
import { useAppData } from '../../store/AppData';
import type { Band } from '../../types';
import { countMatching } from '../inventory/filters';
import { AgentSummaryTile } from './AgentSummaryTile';
import { RecentChanges } from './RecentChanges';

export function Overview() {
  const { apps, posture, now, dataset, openApp, snapshots } = useAppData();
  const ctx = { now, signInAvailable: !!dataset?.availability.signInActivity };
  const n = (id: string) => countMatching(apps, id, ctx);
  const inv = (id: string) => `/inventory?f=${id}`;

  const top20 = [...apps].sort((a, b) => b.risk.score - a.risk.score || b.hygiene.score - a.hygiene.score).slice(0, 20);
  const bands: Band[] = ['critical', 'high', 'medium', 'low'];
  const bandData = bands.map((b) => ({ label: BAND_LABEL[b], value: apps.filter((a) => a.risk.band === b).length }));
  const ssoCounts = new Map<string, number>();
  for (const a of apps) ssoCounts.set(ssoLabel(a.ssoMode), (ssoCounts.get(ssoLabel(a.ssoMode)) ?? 0) + 1);
  const ssoData = [...ssoCounts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const scimFailures = apps.reduce((s, a) => s + (a.provisioning?.failures7d ?? 0), 0);

  const score = posture?.score ?? 0;
  const scoreTone = score >= 75 ? 'text-emerald-600 dark:text-emerald-400' : score >= 50 ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400';

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Overview</h1>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-1" aria-labelledby="posture-h">
          <h2 id="posture-h" className="text-sm font-medium muted">Enterprise App Security Posture</h2>
          <div className={`mt-2 text-5xl font-bold tabular-nums ${scoreTone}`}>
            {score}<span className="text-lg font-normal muted"> / 100</span>
          </div>
          <p className="mt-1 text-xs muted">Microsoft first-party apps excluded. Unknown values count as failing.</p>
          {posture?.warnings.map((w) => (
            <p key={w} className="mt-2 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />{w}</p>
          ))}
          <ul className="mt-4 space-y-2">
            {posture?.components.map((c) => (
              <li key={c.key}>
                <div className="flex justify-between text-xs">
                  <span>{c.label} <span className="muted">({Math.round(c.effectiveWeight)}%)</span></span>
                  <span className="tabular-nums">
                    {c.passRate === null ? 'n/a' : `${Math.round(c.passRate * 100)}%`}
                    {c.unknown > 0 && <span className="muted"> · {c.unknown} unknown</span>}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800" role="presentation">
                  <div className="h-1.5 rounded-full bg-blue-600" style={{ width: `${(c.passRate ?? 0) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:col-span-2 lg:grid-cols-4" aria-label="Key indicators">
          <KpiTile label="Total apps" value={apps.length} to="/inventory" />
          <KpiTile label="Active (90d)" value={n('active')} to={inv('active')} tone="good" />
          <KpiTile label="Stale (90d+)" value={n('stale')} to={inv('stale')} tone="warn" />
          <KpiTile label="High / Critical risk" value={n('highRisk')} to={inv('highRisk')} tone="bad" />
          <KpiTile label="No technical owner" value={n('noTechOwner')} to={inv('noTechOwner')} tone="bad" />
          <KpiTile label="No business owner" value={n('noBizOwner')} to={inv('noBizOwner')} tone="warn" hint="Unknown counts as missing" />
          <KpiTile label="Expired credentials" value={n('expired')} to={inv('expired')} tone="bad" />
          <KpiTile label="Expiring 30d / 90d" value={`${n('expiring30')} / ${n('expiring90')}`} to={inv('expiring90')} tone="warn" />
          <KpiTile label="Admin-consented" value={n('adminConsent')} to={inv('adminConsent')} />
          <KpiTile label="Critical-tier permissions" value={n('criticalPerms')} to={inv('criticalPerms')} tone="bad" />
          <KpiTile label="SCIM failures (7d)" value={scimFailures} to={inv('scimFail')} tone={scimFailures ? 'bad' : 'good'} hint={`${n('scimFail')} apps`} />
          <KpiTile label="Open to tenant + sensitive" value={n('openSensitive')} to={inv('openSensitive')} tone="warn" />
        </section>
      </div>

      <AgentSummaryTile />

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2" aria-labelledby="top-h">
          <h2 id="top-h" className="mb-2 font-medium">Top 20 risks</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase muted">
                <tr><th className="py-1">App</th><th>Risk</th><th>Top tier</th><th>Hygiene</th><th>Main factor</th></tr>
              </thead>
              <tbody>
                {top20.map((a) => (
                  <tr
                    key={a.appId}
                    tabIndex={0}
                    className="cursor-pointer border-t border-slate-100 hover:bg-blue-50/50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                    onClick={() => openApp(a.appId)}
                    onKeyDown={(e) => { if (e.key === 'Enter') openApp(a.appId); }}
                    aria-label={`Open details for ${a.displayName}`}
                  >
                    <td className="py-1.5 font-medium">{a.displayName}</td>
                    <td><BandBadge band={a.risk.band} score={a.risk.score} /></td>
                    <td><TierBadge tier={a.topTier} /></td>
                    <td className="tabular-nums">{a.hygiene.score}</td>
                    <td className="max-w-xs truncate text-xs muted">{[...a.risk.breakdown].filter((l) => !l.label.startsWith('Base')).sort((x, y) => y.points - x.points)[0]?.label ?? a.risk.breakdown[0]?.label ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div className="space-y-4">
          <section className="card" aria-labelledby="bands-h">
            <h2 id="bands-h" className="mb-2 font-medium">Apps by risk band</h2>
            <BarList title="Apps by risk band" data={bandData} />
          </section>
          <section className="card" aria-labelledby="sso-h">
            <h2 id="sso-h" className="mb-2 font-medium">SSO mode</h2>
            <BarList title="Apps by SSO mode" data={ssoData} />
          </section>
          <section className="card" aria-labelledby="trend-h">
            <h2 id="trend-h" className="mb-2 font-medium">Posture trend</h2>
            {snapshots.length > 1 && <TrendChart snapshots={snapshots} />}
            <TrendNote snapshots={snapshots} />
          </section>
        </div>
      </div>
      <RecentChanges />
    </div>
  );
}
