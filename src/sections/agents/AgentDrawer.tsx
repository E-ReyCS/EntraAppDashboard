import clsx from 'clsx';
import { ArrowRight, Bot, ExternalLink, KeyRound, Users, Wrench, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { CREDENTIAL_LABEL, PLATFORM_LABEL, credentialMode, type OwnerRef } from '../../agents/model';
import type { CredentialUse } from '../../agents/paths';
import { plainSummary } from '../../agents/summary';
import { Badge, BandBadge, UnknownBadge } from '../../components/Badge';
import { fmtDate } from '../../lib/dates';
import { useAppData } from '../../store/AppData';
import { UNKNOWN, type Unknown } from '../../types';
import { PRIV_CLASS } from './labels';
import { SourceTag } from './shared';

export function AgentDrawer({ agentId, onClose }: { agentId: string | null; onClose: () => void }) {
  const { agentRows, now } = useAppData();
  const row = agentRows.find((r) => r.agent.id === agentId);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isOpen = !!row;

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
      const first = items[0], last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, [isOpen, onClose]);

  if (!row) return null;
  const { agent: a, view, score } = row;
  const itselfCreds = view.credentials.filter((c) => credentialMode(c.credential.kind) !== 'user');
  const userCreds = view.credentials.filter((c) => credentialMode(c.credential.kind) === 'user');

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="agent-title">
      <button className="absolute inset-0 bg-slate-900/40" aria-label="Close details" onClick={onClose} tabIndex={-1} />
      <div ref={panelRef} className="relative h-full w-full max-w-6xl overflow-y-auto bg-white shadow-xl dark:bg-slate-900">
        <div className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            <h2 id="agent-title" className="truncate text-lg font-semibold">{a.label}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <Badge>{PLATFORM_LABEL[a.platform]}</Badge>
              {a.container && <span className="muted">{a.container}</span>}
              <BandBadge band={score.level} score={score.score} />
              {a.portalUrl && <a className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400" href={a.portalUrl} target="_blank" rel="noopener noreferrer">Open in portal <ExternalLink className="size-3" aria-hidden /></a>}
            </div>
          </div>
          <button ref={closeRef} className="btn" onClick={onClose} aria-label="Close details"><X className="size-4" /></button>
        </div>

        <div className="space-y-5 p-4 text-sm">
          <p className="rounded-md border-l-4 border-blue-600 bg-blue-50 p-3 text-base dark:bg-slate-800">{plainSummary(view, score)}</p>

          <section aria-labelledby="path-h">
            <h3 id="path-h" className="mb-2 font-medium">Path: who can talk to it → the agent → what it can touch</h3>
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.1fr)_auto_minmax(0,1.6fr)]">
              {/* Left: callers */}
              <Column title="Who can talk to it" icon={<Users className="size-4" aria-hidden />}>
                {view.callers.length === 0 ? <UnknownCard text="No caller data. Who can invoke this agent is unknown." /> : view.callers.map(({ principal: p, edge }) => (
                  <Item key={p.id} unknown={p.kind === 'unknown'} tone={p.kind === 'public' || p.kind === 'tenant' ? 'bad' : undefined}>
                    <div className="flex items-center gap-2 font-medium">{p.label}<SourceTag source={edge.source === 'api' ? p.source : edge.source} /></div>
                    {edge.channel && <div className="text-xs muted">Via {edge.channel}</div>}
                    <div className="text-xs muted">{edge.reason}</div>
                  </Item>
                ))}
              </Column>
              <Arrow />
              {/* Middle: the agent and its credentials */}
              <Column title="The agent and whose credentials it uses" icon={<Bot className="size-4" aria-hidden />}>
                <Item>
                  <div className="font-medium">{a.label}</div>
                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
                    <dt className="muted">Platform</dt><dd>{PLATFORM_LABEL[a.platform]}</dd>
                    <dt className="muted">Owner</dt><dd><OwnerText o={a.owner} /></dd>
                    {a.maker !== undefined && <><dt className="muted">Maker</dt><dd><OwnerText o={a.maker} /></dd></>}
                    <dt className="muted">Auth</dt><dd>{a.authMode === UNKNOWN ? <UnknownBadge /> : a.authMode}</dd>
                    <dt className="muted">Identity</dt><dd className="break-all font-mono">{a.identityId ?? <UnknownBadge />}</dd>
                    {a.channels?.length ? <><dt className="muted">Channels</dt><dd>{a.channels.join(', ')}</dd></> : null}
                  </dl>
                </Item>
                {view.credentials.length === 0 && <div className="text-xs muted">No connections or identities found.</div>}
                {[...itselfCreds, ...userCreds].map((c) => <CredentialCard key={c.credential.id} use={c} />)}
              </Column>
              <Arrow />
              {/* Right: reach */}
              <Column title="What it can touch" icon={<KeyRound className="size-4" aria-hidden />}>
                {view.paths.length === 0 && <div className="text-xs muted">No reachable resources found.</div>}
                {[...itselfCreds, ...userCreds].filter((c) => c.reach.length).map((c) => (
                  <div key={c.credential.id} className="space-y-1.5">
                    <div className="text-xs font-medium muted">Via {c.credential.label}</div>
                    {[...c.reach].sort((x, y) => rank(y.resource.privilege) - rank(x.resource.privilege)).map(({ resource: r, edge }) => (
                      <Item key={r.id + edge.role} unknown={r.source === 'unknown'} tone={r.privilege === 'critical' && credentialMode(c.credential.kind) !== 'user' ? 'bad' : undefined}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{r.label}</span>
                          <Badge className={PRIV_CLASS[r.privilege]}>{r.privilege === 'unknown' ? 'Unknown' : r.privilege[0]!.toUpperCase() + r.privilege.slice(1)}</Badge>
                          {r.secrets && <Badge className="bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300">Secrets</Badge>}
                          <SourceTag source={edge.source === 'api' ? r.source : edge.source} />
                        </div>
                        <div className="text-xs muted">{edge.reason}</div>
                      </Item>
                    ))}
                  </div>
                ))}
              </Column>
            </div>
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section className="card">
              <h3 className="mb-2 font-medium">Why this score</h3>
              <ul className="space-y-1">{score.reasons.map((r) => <li key={r} className="text-xs">{r}</li>)}</ul>
              <p className="mt-2 text-xs muted">Score = 100 × exposure × credential × privilege on the worst path, plus bumps, capped at 100.</p>
            </section>
            <section className="card">
              <h3 className="mb-2 font-medium">Details</h3>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="muted">Last activity</dt>
                <dd>{a.lastActivity === null ? 'Never' : a.lastActivity === UNKNOWN ? <UnknownBadge /> : activityLine(a.lastActivity, now)}</dd>
                <dt className="muted">Enabled</dt><dd>{a.enabled === UNKNOWN ? <UnknownBadge /> : a.enabled ? 'Yes' : 'No'}</dd>
                <dt className="muted">Tools and connectors</dt>
                <dd>{view.connectors.length ? <ul>{view.connectors.map((c) => <li key={c.id} className="flex items-center gap-1"><Wrench className="size-3" aria-hidden />{c.label}{c.kind === 'mcp' && <Badge>MCP</Badge>}</li>)}</ul> : 'None'}</dd>
                <dt className="muted">Agent ID</dt><dd className="break-all font-mono" title="Use this in agent overrides">{a.id}</dd>
              </dl>
              {a.notes?.length ? <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{a.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

function activityLine(la: { date: string; kind: string }, now: Date): string {
  const d = Math.max(0, Math.floor((now.getTime() - new Date(la.date).getTime()) / 86_400_000));
  return `${fmtDate(la.date)} (${la.kind === 'signIn' ? 'sign-in' : la.kind}, ${d === 1 ? '1 day' : `${d} days`} ago)`;
}

const rank = (p: string) => ({ critical: 3, high: 2, unknown: 1, low: 0 } as Record<string, number>)[p] ?? 0;

function OwnerText({ o }: { o: OwnerRef | Unknown | null | undefined }) {
  if (o === null) return <span className="text-red-700 dark:text-red-400">None</span>;
  if (o === undefined || o === UNKNOWN) return <UnknownBadge />;
  return <span className={o.active === false ? 'text-red-700 dark:text-red-400' : ''}>{o.displayName}{o.active === false ? (o.deleted ? ' (deleted)' : ' (disabled)') : ''}</span>;
}

function CredentialCard({ use }: { use: CredentialUse }) {
  const c = use.credential;
  const mode = credentialMode(c.kind);
  return (
    <Item unknown={c.kind === 'unknown'} tone={mode === 'itself' && use.reach.length ? 'warn' : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge className={mode === 'itself' ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300' : mode === 'user' ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300' : undefined}>
          {mode === 'itself' ? 'Runs as itself' : mode === 'user' ? 'Acts as the user' : 'Unknown'}
        </Badge>
        <span className="font-medium">{CREDENTIAL_LABEL[c.kind]}</span>
        <SourceTag source={c.source} />
      </div>
      <div className="text-xs">{c.label}</div>
      {use.connectors.length > 0 && <div className="text-xs muted">For: {use.connectors.map((x) => x.label).join(', ')}</div>}
      <div className="text-xs muted">{use.edges[0]?.reason}</div>
    </Item>
  );
}

function Column({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-950/40">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase muted">{icon}{title}</div>
      {children}
    </div>
  );
}

function Arrow() {
  return <div className="hidden items-center justify-center lg:flex" aria-hidden><ArrowRight className="size-5 text-slate-400" /></div>;
}

function Item({ children, unknown, tone }: { children: ReactNode; unknown?: boolean; tone?: 'bad' | 'warn' }) {
  return (
    <div className={clsx('rounded-md border bg-white p-2 dark:bg-slate-900',
      unknown ? 'border-dashed border-slate-400 dark:border-slate-500' : tone === 'bad' ? 'border-red-300 dark:border-red-800' : tone === 'warn' ? 'border-amber-300 dark:border-amber-800' : 'border-slate-200 dark:border-slate-700')}>
      {children}
    </div>
  );
}

function UnknownCard({ text }: { text: string }) {
  return <Item unknown><div className="flex items-center gap-2"><UnknownBadge /><span className="text-xs">{text}</span></div></Item>;
}
