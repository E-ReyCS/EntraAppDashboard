import { Check, Copy, Download, FileArchive, Loader2, Siren } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge, BandBadge, TierBadge } from '../../components/Badge';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { findEscalationPaths } from '../../escalation/paths';
import { collectEvidence, demoEvidence, summarizeEvidence, type Evidence } from '../../incident/evidence';
import { buildEvidencePack } from '../../incident/pack';
import { generateRunbook, huntingQueries, runbookActions, type ActionId } from '../../incident/runbook';
import { fmtDate } from '../../lib/dates';
import { downloadBlob, downloadText } from '../../lib/download';
import { activeCredentials, tierOf } from '../../scoring';
import { useAppData } from '../../store/AppData';
import type { ScoredApp } from '../../types';
import { PathView } from '../escalation/PathView';

const WINDOWS = [7, 14, 30] as const;

function stamp(d: Date) { return d.toISOString().slice(0, 16).replace(/[-:T]/g, ''); }

/** Compromised-app response: collect evidence, then hand over a containment runbook. The dashboard changes nothing. */
export function IncidentResponse() {
  const { appId } = useParams();
  const navigate = useNavigate();
  const { allApps, apps } = useAppData();
  const app = allApps.find((a) => a.appId === appId);
  const [query, setQuery] = useState('');

  const header = (
    <PageHeader
      title="Incident response"
      description="For an app you believe is compromised: collect its sign-ins and audit events into an evidence pack, and get a containment runbook to review and run. The dashboard stays read-only and changes nothing in your tenant."
    />
  );

  if (!app) {
    const q = query.trim().toLowerCase();
    const list = apps
      .filter((a) => !q || a.displayName.toLowerCase().includes(q) || a.appId.toLowerCase().includes(q))
      .sort((a, b) => b.risk.score - a.risk.score)
      .slice(0, 25);
    return (
      <div className="space-y-4">
        {header}
        <section className="card space-y-3" aria-labelledby="pick-h">
          <h2 id="pick-h" className="font-medium">Which app?</h2>
          <label className="label" htmlFor="ir-search">Search by name or application ID</label>
          <input id="ir-search" className="input max-w-lg" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. Payroll Sync" />
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {list.map((a) => (
              <li key={a.appId}>
                <button className="flex w-full items-center gap-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50" onClick={() => navigate(`/incident/${a.appId}`)}>
                  <span className="flex-1 font-medium">{a.displayName}</span>
                  <TierBadge tier={a.topTier} />
                  <BandBadge band={a.risk.band} score={a.risk.score} />
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="py-3 muted">No matching apps.</li>}
          </ul>
        </section>
      </div>
    );
  }
  return <Responder key={app.appId} app={app} header={header} />;
}

function Responder({ app: a, header }: { app: ScoredApp; header: ReactNode }) {
    const navigate = useNavigate();
    const { allApps, dataset, settings, now, getGraphClient, account, openApp } = useAppData();
    const live = dataset?.source === 'live';
    const [days, setDays] = useState<number>(30);
    const [evidence, setEvidence] = useState<Evidence | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const actions = useMemo(() => runbookActions(a), [a]);
    const [chosen, setChosen] = useState<Set<ActionId>>(() => new Set(actions.filter((x) => x.defaultOn && !x.unavailable).map((x) => x.id)));
    const [copied, setCopied] = useState(false);

    const sum = useMemo(() => (evidence ? summarizeEvidence(evidence, a) : null), [evidence, a]);
    const runbook = useMemo(() => {
      try {
        return generateRunbook({ app: a, tenantId: live ? settings.tenantId : undefined, actions: [...chosen], days, generatedAt: new Date() });
      } catch (e) { return `# ${e instanceof Error ? e.message : 'Could not generate the runbook.'}`; }
    }, [a, chosen, days, live, settings.tenantId]);
    const takeover = useMemo(() => findEscalationPaths(allApps, dataset?.roleHolders, settings.scoring.tiers).targets.find((t) => t.app.appId === a.appId), [a.appId, allApps, dataset?.roleHolders, settings.scoring.tiers]);
    const owners = [...a.technicalOwners.app, ...a.technicalOwners.sp].filter((o, i, arr) => arr.findIndex((x) => x.id === o.id) === i);
    const riskyPerms = a.permissions.filter((p) => ['critical', 'high'].includes(tierOf(p.value, settings.scoring.tiers)));

    const collect = async () => {
      setError(null);
      setBusy('Starting');
      try {
        if (!live) {
          setEvidence(demoEvidence(a, days, now));
        } else {
          const client = getGraphClient();
          if (!client) throw new Error('Sign in again to collect live evidence.');
          setEvidence(await collectEvidence(client, a, days, new Date(), setBusy));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Collection failed.');
      } finally {
        setBusy(null);
      }
    };
    const downloadPack = () => {
      if (!evidence || !sum) return;
      const zip = buildEvidencePack(a, evidence, sum, runbook, account?.username);
      downloadBlob(`incident-${a.displayName.replace(/[^\w.-]+/g, '-').slice(0, 40)}-${stamp(new Date(evidence.collectedAt))}.zip`, new Blob([zip as BlobPart], { type: 'application/zip' }));
    };
    const copy = async () => {
      try { await navigator.clipboard.writeText(runbook); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
    };
    const toggle = (id: ActionId) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

    return (
      <div className="space-y-4">
        {header}

        <section className="card flex flex-wrap items-center gap-3 border-red-300 dark:border-red-900" aria-labelledby="ir-app-h">
          <Siren className="size-6 text-red-600 dark:text-red-400" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 id="ir-app-h" className="text-lg font-semibold">{a.displayName}</h2>
            <p className="font-mono text-xs muted">{a.appId}</p>
          </div>
          <BandBadge band={a.risk.band} score={a.risk.score} />
          <TierBadge tier={a.topTier} />
          {!a.accountEnabled && <Badge>Already disabled</Badge>}
          <button className="btn" onClick={() => openApp(a.appId)}>App details</button>
          <button className="btn" onClick={() => navigate('/incident')}>Pick another app</button>
        </section>

        <section className="card space-y-2" aria-labelledby="ir-blast-h">
          <h2 id="ir-blast-h" className="font-medium">What an attacker holding this app can do</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>{riskyPerms.length ? <>High or Critical permissions: <span className="font-mono text-xs">{riskyPerms.map((p) => `${p.value} (${p.type})`).join(', ')}</span></> : 'No High or Critical permissions.'}</li>
            <li>{a.directoryRoles.length ? `Directory roles: ${a.directoryRoles.map((r) => r.roleName).join(', ')}` : 'No directory roles.'}</li>
            <li>{activeCredentials(a, now).length} active credential{activeCredentials(a, now).length === 1 ? '' : 's'} listed. An attacker may have added one that has since been removed: compare with the credentials used in sign-ins below.</li>
            <li>{owners.length ? `Owners who could have added a credential: ${owners.map((o) => o.displayName).join(', ')}.` : 'No owners listed.'}{takeover ? ` ${takeover.paths.length} takeover path${takeover.paths.length === 1 ? '' : 's'} in total.` : ''}</li>
          </ul>
          {takeover && takeover.paths.some((p) => p.steps.length > 1) && (
            <details className="text-sm">
              <summary className="cursor-pointer text-blue-600 dark:text-blue-400">Show paths through other apps</summary>
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">{takeover.paths.filter((p) => p.steps.length > 1).map((p) => <li key={p.id} className="py-1.5"><PathView path={p} /></li>)}</ul>
            </details>
          )}
        </section>

        <section className="card space-y-3" aria-labelledby="ir-ev-h">
          <h2 id="ir-ev-h" className="font-medium">1. Collect evidence</h2>
          <p className="text-sm muted">
            {live
              ? 'Reads this app\'s interactive, non-interactive and service principal sign-ins, plus audit events that touched the app or that it performed. Uses AuditLog.Read.All, which you already granted. Sign-in logs keep 30 days (7 without Entra ID P1).'
              : 'Demo mode: the evidence below is synthetic.'}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="label" htmlFor="ir-days">Look back</label>
              <select id="ir-days" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {WINDOWS.map((d) => <option key={d} value={d}>{d} days</option>)}
              </select>
            </div>
            <button className="btn-primary" onClick={() => void collect()} disabled={!!busy}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileArchive className="size-4" aria-hidden />}
              {busy ? `Collecting: ${busy}…` : evidence ? 'Collect again' : 'Collect evidence'}
            </button>
            {evidence && <button className="btn" onClick={downloadPack}><Download className="size-4" aria-hidden /> Download evidence pack (.zip)</button>}
          </div>
          {error && <p className="text-sm text-red-700 dark:text-red-400" role="alert">{error}</p>}
          {evidence && sum && (
            <div className="space-y-3" role="status">
              {evidence.warnings.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">{evidence.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              )}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <Stat label="App-only sign-ins" value={sum.signIns.servicePrincipal} />
                <Stat label="User sign-ins" value={sum.signIns.interactive + sum.signIns.nonInteractive} />
                <Stat label="Failed sign-ins" value={sum.failures} tone={sum.failures ? 'warn' : 'neutral'} />
                <Stat label="Distinct IPs" value={sum.ips.length} />
                <Stat label="Actions by the app" value={sum.actionsByApp} tone={sum.actionsByApp ? 'warn' : 'neutral'} />
              </div>
              {sum.credentialsUsed.length > 0 && (
                <div>
                  <h3 className="mb-1 text-sm font-medium">Credentials used to sign in as the app</h3>
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs muted"><tr><th className="py-1">Key ID</th><th>Sign-ins</th><th>Last used</th><th>Matches</th></tr></thead>
                    <tbody>
                      {sum.credentialsUsed.map((c) => (
                        <tr key={c.keyId} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="py-1 font-mono text-xs">{c.keyId}</td>
                          <td className="tabular-nums">{c.count}</td>
                          <td>{fmtDate(c.lastUsed)}</td>
                          <td>{c.known ? c.label : <Badge className="bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300">{c.label}</Badge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {sum.ips.length > 0 && (
                <p className="text-sm"><span className="font-medium">Top IPs:</span> {sum.ips.slice(0, 6).map((x) => `${x.ip} (${x.count}${x.location ? `, ${x.location}` : ''})`).join('; ')}</p>
              )}
              <div>
                <h3 className="mb-1 text-sm font-medium">Credential, owner, consent and role changes ({sum.suspicious.length}), and actions the app performed</h3>
                <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                  {evidence.audits.filter((x) => x.byApp || sum.suspicious.includes(x)).map((x) => (
                    <li key={x.id} className="flex flex-wrap gap-x-3 py-1.5">
                      <span className="w-36 shrink-0 text-xs tabular-nums muted">{new Date(x.time).toLocaleString()}</span>
                      {x.byApp && <Badge className="bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300">by the app</Badge>}
                      <span className="min-w-0 flex-1">{x.activity}{x.targets ? <span className="muted">: {x.targets}</span> : null}</span>
                      <span className="text-xs muted">{x.initiatedBy}</span>
                    </li>
                  ))}
                  {evidence.audits.length === 0 && <li className="py-2 muted">No audit events in this window.</li>}
                </ul>
              </div>
            </div>
          )}
        </section>

        <section className="card space-y-3" aria-labelledby="ir-rb-h">
          <h2 id="ir-rb-h" className="font-medium">2. Contain: review and run the runbook</h2>
          <p className="text-sm muted">
            A PowerShell script (Microsoft Graph PowerShell SDK) to run as a Cloud Application Administrator or higher. It saves the app's current state first, does a dry run unless you pass <code>-Execute</code>, logs a transcript, and exports logs.
          </p>
          <fieldset className="space-y-1.5">
            <legend className="label">Steps to include</legend>
            {actions.map((x) => (
              <label key={x.id} className={`flex items-start gap-2 text-sm ${x.unavailable ? 'opacity-60' : ''}`}>
                <input type="checkbox" className="mt-1" checked={chosen.has(x.id) && !x.unavailable} disabled={!!x.unavailable} onChange={() => toggle(x.id)} />
                <span>
                  <span className="font-medium">{x.label}</span> <code className="text-xs muted">{x.scope}</code>
                  <span className="block text-xs muted">{x.unavailable ?? x.detail}</span>
                  {x.warning && chosen.has(x.id) && <span className="block text-xs text-amber-700 dark:text-amber-400">{x.warning}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => void copy()}>{copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? 'Copied' : 'Copy script'}</button>
            <button className="btn" onClick={() => downloadText(`contain-${a.appId}.ps1`, '\ufeff' + runbook.replace(/\n/g, '\r\n'), 'text/plain;charset=utf-8')}><Download className="size-4" aria-hidden /> Download .ps1</button>
            <button className="btn" onClick={() => downloadText(`hunting-${a.appId}.kql`, huntingQueries(a, days), 'text/plain;charset=utf-8')}><Download className="size-4" aria-hidden /> Hunting queries (.kql)</button>
          </div>
          <pre className="max-h-96 overflow-auto rounded-md bg-slate-900 p-3 text-xs leading-relaxed text-slate-100" tabIndex={0} aria-label="Runbook script">{runbook}</pre>
          {!live && <p className="text-xs muted">Demo mode: the IDs in this script are made up, and the tenant ID is a placeholder.</p>}
        </section>

        <section className="card space-y-2" aria-labelledby="ir-after-h">
          <h2 id="ir-after-h" className="font-medium">3. After containment</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Tokens issued before you disabled the app stay valid until they expire, usually about an hour, unless the app was marked compromised.</li>
            <li>Run the hunting queries in Log Analytics to see what the app read or changed through Microsoft Graph. They need Graph activity logs sent to a workspace.</li>
            <li>Check the sign-ins and MFA methods of each owner{owners.some((o) => o.kind !== 'servicePrincipal') ? ` (${owners.filter((o) => o.kind !== 'servicePrincipal').map((o) => o.displayName).join(', ')})` : ''}. One of them may have added the rogue credential.</li>
            <li>Undo what the app changed: audit events marked "by the app" above are a starting point.</li>
            <li>Rotate secrets the app could read, such as Key Vault secrets, mailbox data and SharePoint content.</li>
            <li>Before turning the app back on, issue a new credential, store it safely, and keep the permissions to the minimum it needs.</li>
          </ul>
        </section>
      </div>
    );
}
