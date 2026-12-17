import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { BarList } from '../../components/BarList';
import { Chips } from '../../components/Chips';
import { DataTable } from '../../components/DataTable';
import { ExtLink } from '../../components/ExtLink';
import { PageHeader } from '../../components/PageHeader';
import { Stat } from '../../components/Stat';
import { fmtDate } from '../../lib/dates';
import { ssoLabel, triLabel } from '../../lib/format';
import { portal } from '../../lib/portal';
import { signingStatus, type SigningStatus } from '../../scoring';
import { useAppData } from '../../store/AppData';
import type { ScoredApp } from '../../types';

const SIGN: Record<SigningStatus, { label: string; cls: string }> = {
  expired: { label: 'Expired', cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300' },
  expiring30: { label: '< 30 days', cls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300' },
  expiring90: { label: '< 90 days', cls: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300' },
  ok: { label: 'OK', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300' },
  missing: { label: 'No signing cert', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};

interface SamlRow { app: ScoredApp; sign: ReturnType<typeof signingStatus> }

function samlRecommendation(r: SamlRow): string {
  const { status, hasNext } = r.sign;
  if (status === 'expired') return 'SSO is likely broken: create and activate a new signing cert, then update the vendor.';
  if (status === 'expiring30' || status === 'expiring90') return hasNext ? 'A new cert exists: activate it and send the vendor new metadata.' : 'Create a new signing cert and coordinate the switch with the vendor.';
  if (status === 'missing') return 'No active signing cert found: check the SAML configuration.';
  return 'No action needed.';
}

const samlColumns: ColumnDef<SamlRow, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (r) => r.app.displayName, cell: ({ row }) => <span className="font-medium">{row.original.app.displayName}</span>, enableHiding: false },
  {
    id: 'status', header: 'Signing cert', accessorFn: (r) => r.sign.daysRemaining ?? Number.MAX_SAFE_INTEGER,
    cell: ({ row }) => <Badge className={SIGN[row.original.sign.status].cls}>{SIGN[row.original.sign.status].label}</Badge>,
    meta: { csv: (r: SamlRow) => SIGN[r.sign.status].label },
  },
  { id: 'expiry', header: 'Expires', accessorFn: (r) => r.sign.cert?.end ?? '', cell: ({ getValue }) => fmtDate(String(getValue()) || null) },
  { id: 'days', header: 'Days remaining', accessorFn: (r) => r.sign.daysRemaining ?? Number.MAX_SAFE_INTEGER, cell: ({ row }) => row.original.sign.daysRemaining ?? '—' },
  { id: 'next', header: 'Rollover cert ready', accessorFn: (r) => (r.sign.hasNext ? 'Yes' : 'No') },
  { id: 'thumb', header: 'Thumbprint', accessorFn: (r) => r.sign.cert?.thumbprint ?? '', cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue()).slice(0, 12)}…</span> },
  { id: 'assign', header: 'Assignment required', accessorFn: (r) => (r.app.assignmentRequired ? 'Yes' : 'No') },
  { id: 'mfa', header: 'MFA via CA', accessorFn: (r) => triLabel(r.app.ca.mfaEnforced) },
  { id: 'rec', header: 'Recommendation', accessorFn: samlRecommendation, cell: ({ getValue }) => <span className="block max-w-sm truncate text-xs" title={String(getValue())}>{String(getValue())}</span> },
  {
    id: 'link', header: 'Portal', accessorFn: () => '', enableSorting: false,
    cell: ({ row }) => (row.original.app.spId ? <ExtLink href={portal.enterpriseAppSso(row.original.app.spId, row.original.app.appId)}>Single sign-on</ExtLink> : null),
  },
];

const appColumns: ColumnDef<ScoredApp, unknown>[] = [
  { id: 'app', header: 'App', accessorFn: (a) => a.displayName, cell: ({ row }) => <span className="font-medium">{row.original.displayName}</span>, enableHiding: false },
  { id: 'sso', header: 'SSO mode', accessorFn: (a) => ssoLabel(a.ssoMode) },
  { id: 'capable', header: 'SSO-capable', accessorFn: (a) => triLabel(a.metadata.ssoCapable) },
  { id: 'users', header: 'Assigned', accessorFn: (a) => a.assignedPrincipals, sortDescFirst: true },
  { id: 'mfa', header: 'MFA via CA', accessorFn: (a) => triLabel(a.ca.mfaEnforced) },
  {
    id: 'assignReq', header: 'Assignment required', accessorFn: (a) => (a.assignmentRequired ? 'Yes' : 'No'),
  },
];

type View = 'attention' | 'all';

export function SsoHealth() {
  const { apps, now, openApp } = useAppData();
  const [view, setView] = useState<View>('attention');
  const saml = useMemo(() => apps.filter((a) => a.ssoMode === 'saml').map((app) => ({ app, sign: signingStatus(app, now) })), [apps, now]);
  const attention = saml.filter((r) => r.sign.status !== 'ok');
  const noSso = apps.filter((a) => a.interactive !== false && (a.ssoMode === 'password' || a.ssoMode === 'none'));

  const modeCounts = new Map<string, number>();
  for (const a of apps) modeCounts.set(ssoLabel(a.ssoMode), (modeCounts.get(ssoLabel(a.ssoMode)) ?? 0) + 1);
  const modeData = [...modeCounts].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const count = (s: SigningStatus) => saml.filter((r) => r.sign.status === s).length;

  return (
    <div className="space-y-4">
      <PageHeader title="SSO Health" description="SAML signing certificates (the active cert matched to the app's preferred signing thumbprint), SSO mode across apps, and apps still on password SSO or none." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="SAML apps" value={saml.length} />
        <Stat label="Signing cert expired" value={count('expired')} tone="bad" />
        <Stat label="Expiring < 30 days" value={count('expiring30')} tone="bad" />
        <Stat label="Expiring 30–90 days" value={count('expiring90')} tone="warn" />
        <Stat label="Password SSO / none" value={noSso.length} tone="warn" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="space-y-3 lg:col-span-2" aria-labelledby="saml-h">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="saml-h" className="font-medium">SAML signing certificates</h2>
            <Chips label="SAML view" value={view} onChange={(v) => setView(v as View)} options={[
              { id: 'attention', label: 'Needs attention', count: attention.length },
              { id: 'all', label: 'All SAML apps', count: saml.length },
            ]} />
          </div>
          <DataTable
            key={view}
            data={view === 'attention' ? attention : saml}
            columns={samlColumns}
            onRowClick={(r) => openApp(r.app.appId)}
            getRowLabel={(r) => r.app.displayName}
            initialSorting={[{ id: 'days', desc: false }]}
            initialHidden={['thumb', 'assign', 'mfa']}
            pageSize={10}
            exportName="saml-signing-certs"
          />
        </section>
        <section className="card" aria-labelledby="mode-h">
          <h2 id="mode-h" className="mb-2 font-medium">SSO mode distribution</h2>
          <BarList title="Apps by SSO mode" data={modeData} />
        </section>
      </div>
      <section className="space-y-3" aria-labelledby="pwd-h">
        <div>
          <h2 id="pwd-h" className="font-medium">Apps on password SSO or no SSO ({noSso.length})</h2>
          <p className="text-sm muted">Candidates to move to SAML or OIDC. See Modernization for a ranked list.</p>
        </div>
        <DataTable data={noSso} columns={appColumns} onRowClick={(a) => openApp(a.appId)} getRowLabel={(a) => a.displayName}
          initialSorting={[{ id: 'users', desc: true }]} pageSize={10} exportName="password-sso-apps" />
      </section>
    </div>
  );
}
