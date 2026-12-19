import { ExternalLink, Siren, X } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { findEscalationPaths } from '../escalation/paths';
import { BAND_CLASS, BAND_LABEL } from '../lib/format';
import { PathView } from '../sections/escalation/PathView';
import { daysUntil, fmtDate } from '../lib/dates';
import { APP_TYPE_LABEL, ssoLabel, textOrUnknown, triLabel } from '../lib/format';
import { portal } from '../lib/portal';
import { credStatus, tierOf } from '../scoring';
import { useAppData } from '../store/AppData';
import { UNKNOWN, type Owner } from '../types';
import { Badge, BandBadge, TierBadge, TypeBadge } from './Badge';
import { MetadataEditor } from './MetadataEditor';

export function AppDrawer() {
  const { allApps, selectedAppId, openApp, now, settings, dataset } = useAppData();
  const app = allApps.find((a) => a.appId === selectedAppId);
  const escalation = useMemo(
    () => (selectedAppId ? findEscalationPaths(allApps, dataset?.roleHolders, settings.scoring.tiers) : null),
    [selectedAppId, allApps, dataset?.roleHolders, settings.scoring.tiers],
  );
  const takeover = escalation?.targets.find((t) => t.app.appId === selectedAppId);
  const navigate = useNavigate();
  const closeRef = useRef<HTMLButtonElement>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const isOpen = !!app;
  useEffect(() => {
    if (!isOpen) return;
    // Remember what had focus, move focus into the dialog, keep Tab inside it, and restore on close.
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { openApp(null); return; }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      const first = items[0], last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [isOpen, openApp]);

  if (!app) return null;
  const owners = (list: Owner[]) =>
    list.length === 0 ? <span className="muted">None</span> : (
      <ul className="space-y-0.5">
        {list.map((o) => (
          <li key={o.id} className="flex items-center gap-2">
            {o.displayName}
            {o.deleted ? <Badge className="bg-red-100 text-red-800">Deleted</Badge> : o.enabled === false ? <Badge className="bg-red-100 text-red-800">Disabled</Badge> : null}
          </li>
        ))}
      </ul>
    );
  const m = app.metadata;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
      <button className="absolute inset-0 bg-slate-900/40" aria-label="Close details" onClick={() => openApp(null)} tabIndex={-1} />
      <div ref={panelRef} className="relative h-full w-full max-w-2xl overflow-y-auto bg-white shadow-xl dark:bg-slate-900">
        <div className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            <h2 id="drawer-title" className="truncate text-lg font-semibold">{app.displayName}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <Badge>{APP_TYPE_LABEL[app.appType]}</Badge>
              <span className="font-mono muted">{app.appId}</span>
            </div>
          </div>
          <button ref={closeRef} className="btn" onClick={() => openApp(null)} aria-label="Close details"><X className="size-4" /></button>
        </div>

        <div className="space-y-5 p-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div className="card">
              <div className="text-xs muted">Risk</div>
              <div className="mt-1"><BandBadge band={app.risk.band} score={app.risk.score} /></div>
            </div>
            <div className="card">
              <div className="text-xs muted">Hygiene (security debt)</div>
              <div className="mt-1 text-lg font-semibold">
                {app.hygiene.score}
                {app.hygiene.rawTotal > app.hygiene.score && <span className="ml-1 text-xs font-normal muted">(raw {app.hygiene.rawTotal}, capped)</span>}
              </div>
            </div>
          </div>

          <Section title="Links">
            <div className="flex flex-wrap gap-2">
              {app.spId && <PortalLink href={portal.enterpriseApp(app.spId, app.appId)}>Enterprise app</PortalLink>}
              {app.appObjectId && <PortalLink href={portal.appRegistration(app.appId)}>App registration</PortalLink>}
              {app.appObjectId && <PortalLink href={portal.appCredentials(app.appId)}>Certificates & secrets</PortalLink>}
              <button
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-red-300 px-2 py-0.5 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
                onClick={() => { openApp(null); navigate(`/incident/${app.appId}`); }}
              >
                <Siren className="size-4" aria-hidden /> Respond to compromise
              </button>
            </div>
          </Section>

          <Section title="Risk score breakdown">
            {app.risk.breakdown.length === 0 ? <p className="muted">No risk factors.</p> : (
              <table className="w-full">
                <tbody>
                  {app.risk.breakdown.map((l, i) => (
                    <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-1">{l.label}</td>
                      <td className="py-1 text-right tabular-nums">{l.points > 0 ? '+' : ''}{l.points}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-slate-300 font-semibold dark:border-slate-600">
                    <td className="py-1">Total (0–100)</td><td className="py-1 text-right">{app.risk.score}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </Section>

          <Section title={`Findings and recommended actions (${app.hygiene.findings.length})`}>
            {app.hygiene.findings.length === 0 ? <p className="muted">No hygiene findings.</p> : (
              <ul className="space-y-2">
                {app.hygiene.findings.map((f) => (
                  <li key={f.id} className="rounded-md border border-slate-200 p-2 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{f.title}</span>
                      <span className="ml-auto text-xs tabular-nums muted">+{f.weight}</span>
                    </div>
                    <div className="text-xs muted">{f.detail}</div>
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      <span>→ {f.recommendation}</span>
                      {f.portalLink && <PortalLink href={f.portalLink}>Open in Entra</PortalLink>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {takeover && (
            <Section title={`Takeover paths (${takeover.paths.length})`}>
              <p className="mb-2 text-sm muted">This is a Tier-0 app. Anyone below can add a credential to it and act as it, as can tenant-wide admins.</p>
              {takeover.findings.length > 0 && (
                <ul className="mb-2 space-y-1">
                  {takeover.findings.map((f, i) => <li key={i} className="flex items-center gap-2"><Badge className={BAND_CLASS[f.severity]}>{BAND_LABEL[f.severity]}</Badge>{f.text}</li>)}
                </ul>
              )}
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {takeover.paths.slice(0, 5).map((p) => <li key={p.id} className="py-1.5"><PathView path={p} /></li>)}
              </ul>
              <Link to="/escalation" className="mt-1 inline-block text-xs text-blue-600 hover:underline dark:text-blue-400" onClick={() => openApp(null)}>
                {takeover.paths.length > 5 ? `See all ${takeover.paths.length} paths` : 'See escalation paths'}
              </Link>
            </Section>
          )}

          <Section title="Owners">
            <div className="grid grid-cols-2 gap-4">
              <div><div className="label">Technical owners: enterprise app</div>{owners(app.technicalOwners.sp)}</div>
              <div><div className="label">Technical owners: app registration</div>{owners(app.technicalOwners.app)}</div>
              <div><div className="label">Business owner (metadata)</div>{textOrUnknown(m.businessOwner)}</div>
            </div>
          </Section>

          <Section title="Properties">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <Prop k="Publisher">{app.publisherName ?? 'Unknown'} {app.verifiedPublisher ? <Badge className="bg-emerald-100 text-emerald-800">Verified</Badge> : <Badge>Unverified</Badge>}</Prop>
              <Prop k="Sign-in audience">{app.signInAudience ?? 'Unknown'}</Prop>
              <Prop k="SSO mode">{ssoLabel(app.ssoMode)}</Prop>
              <Prop k="Assignment required">{app.assignmentRequired ? 'Yes' : 'No (open to tenant)'}</Prop>
              <Prop k="Assigned users/groups">{app.assignedPrincipals}</Prop>
              <Prop k="Last sign-in">{app.lastSignIn === UNKNOWN ? 'Unknown' : app.lastSignIn === null ? 'Never' : fmtDate(app.lastSignIn)}</Prop>
              <Prop k="CA: included">{triLabel(app.ca.included)}</Prop>
              <Prop k="CA: excluded">{triLabel(app.ca.excluded)}</Prop>
              <Prop k="MFA via CA">{triLabel(app.ca.mfaEnforced)}</Prop>
              <Prop k="Directory roles">{app.directoryRoles.length ? app.directoryRoles.map((r) => r.roleName).join(', ') : 'None'}</Prop>
            </dl>
          </Section>

          <Section title={`Permissions (${app.permissions.length})`}>
            {app.permissions.length === 0 ? <p className="muted">None.</p> : (
              <table className="w-full">
                <thead className="text-left text-xs muted"><tr><th className="py-1">Permission</th><th>Resource</th><th>Type</th><th>Consent</th><th>Tier</th></tr></thead>
                <tbody>
                  {app.permissions.map((p, i) => (
                    <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-1 font-mono text-xs">{p.value}</td>
                      <td className="text-xs">{p.resourceName}</td>
                      <td><TypeBadge type={p.type} /></td>
                      <td className="text-xs">{p.consent === 'admin' ? 'Admin (tenant)' : `User${p.userConsentCount ? ` (${p.userConsentCount})` : ''}`}</td>
                      <td><TierBadge tier={tierOf(p.value, settings.scoring.tiers)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          <Section title={`Credentials (${app.credentials.length})`}>
            {app.credentials.length === 0 ? <p className="muted">None.</p> : (
              <table className="w-full">
                <thead className="text-left text-xs muted"><tr><th className="py-1">Type</th><th>Usage</th><th>Expires</th><th>Days left</th><th>Status</th></tr></thead>
                <tbody>
                  {app.credentials.map((c) => {
                    const s = credStatus(c, now);
                    return (
                      <tr key={c.id} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="py-1">{c.kind === 'certificate' ? 'Certificate' : 'Secret'}{c.isActiveSigningCert && <Badge className="ml-1">Active signing</Badge>}</td>
                        <td className="text-xs">{c.usage === 'samlSigning' ? 'SAML signing' : c.usage === 'clientAuth' ? 'Client auth' : 'Other'}</td>
                        <td>{fmtDate(c.end)}</td>
                        <td className="tabular-nums">{daysUntil(c.end, now)}</td>
                        <td><Badge className={s === 'expired' ? 'bg-red-100 text-red-800' : s === 'ok' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}>{s === 'expired' ? 'Expired' : s === 'expiring30' ? '< 30 days' : s === 'expiring90' ? '< 90 days' : 'OK'}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Section>

          <Section title="Metadata (not in Graph)">
            <MetadataEditor key={app.appId} appId={app.appId} metadata={m} />
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide muted">{title}</h3>
      {children}
    </section>
  );
}

function Prop({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs muted">{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function PortalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400">
      {children} <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}
