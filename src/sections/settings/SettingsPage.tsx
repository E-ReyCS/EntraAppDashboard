import { useState, type ReactNode } from 'react';
import { redirectUri } from '../../auth/msal';
import { BASE_SCOPES, LOG_ANALYTICS_SCOPE, OPTIONAL_SCOPES } from '../../config/scopes';
import { DEFAULT_SCORING, type ScoringConfig, type TierMap } from '../../config/defaults';
import { useAppData } from '../../store/AppData';
import { LocalDataSettings } from './LocalDataSettings';
import { AgentSettings } from './AgentSettings';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function humanize(key: string): string {
  return key.replace(/([A-Z0-9]+)/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

export function SettingsPage() {
  const { settings, updateSettings, dataset, loadDemo, clear } = useAppData();
  const [clientId, setClientId] = useState(settings.clientId);
  const [tenantId, setTenantId] = useState(settings.tenantId);
  const [tiersText, setTiersText] = useState(JSON.stringify(settings.scoring.tiers, null, 2));
  const [tiersError, setTiersError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const idsValid = (clientId === '' || GUID.test(clientId)) && (tenantId === '' || GUID.test(tenantId));
  const saveTenant = () => {
    updateSettings({ clientId: clientId.trim(), tenantId: tenantId.trim() });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const setScoring = <K extends keyof ScoringConfig>(group: K, key: keyof ScoringConfig[K], value: number) => {
    updateSettings({
      scoring: { ...settings.scoring, [group]: { ...settings.scoring[group], [key]: value } },
    });
  };

  const applyTiers = () => {
    try {
      const parsed = JSON.parse(tiersText) as TierMap;
      for (const k of ['critical', 'high', 'sensitive'] as const) {
        if (!Array.isArray(parsed[k]) || !parsed[k].every((v) => typeof v === 'string')) throw new Error(`"${k}" must be a list of permission names`);
      }
      updateSettings({ scoring: { ...settings.scoring, tiers: parsed } });
      setTiersError(null);
    } catch (e) {
      setTiersError(e instanceof Error ? e.message : 'Invalid JSON');
    }
  };

  const resetScoring = () => {
    updateSettings({ scoring: structuredClone(DEFAULT_SCORING) });
    setTiersText(JSON.stringify(DEFAULT_SCORING.tiers, null, 2));
    setTiersError(null);
  };

  const postureTotal = Object.values(settings.scoring.posture).reduce((s, v) => s + v, 0);

  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-xl font-semibold">Settings</h1>

      <Card title="Tenant connection">
        <p className="mb-3 text-sm muted">
          Register a single-page application in your own tenant, then paste its IDs here. They're stored only in this browser (localStorage).
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="clientId">Application (client) ID</label>
            <input id="clientId" className="input font-mono" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" />
          </div>
          <div>
            <label className="label" htmlFor="tenantId">Directory (tenant) ID</label>
            <input id="tenantId" className="input font-mono" value={tenantId} onChange={(e) => setTenantId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" />
          </div>
        </div>
        {!idsValid && <p className="mt-2 text-sm text-red-600" role="alert">IDs must be GUIDs.</p>}
        <div className="mt-3 flex items-center gap-2">
          <button className="btn-primary" disabled={!idsValid} onClick={saveTenant}>Save</button>
          {saved && <span className="text-sm text-emerald-600" role="status">Saved</span>}
        </div>
        <div className="mt-4 text-sm">
          <div className="label">Redirect URI to register (platform: Single-page application)</div>
          <code className="block rounded bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{redirectUri()}</code>
        </div>
        <div className="mt-4 text-sm">
          <div className="label">Delegated permissions to add to the app registration</div>
          <ul className="flex flex-wrap gap-1.5">
            {BASE_SCOPES.map((s) => <li key={s} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">{s}</li>)}
          </ul>
          <p className="mt-2 muted">The signed-in user also needs a directory role that can read this data. Global Reader is the recommended minimum.</p>
        </div>
      </Card>

      <Card title="Data">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="muted">Current: {dataset ? (dataset.source === 'demo' ? 'Demo data' : 'Live tenant') : 'None'}</span>
          <button className="btn" onClick={loadDemo}>Load demo data</button>
          <button className="btn" onClick={clear} disabled={!dataset}>Clear data</button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.hideMicrosoft} onChange={(e) => updateSettings({ hideMicrosoft: e.target.checked })} />
          Hide Microsoft first-party apps
        </label>
        <div className="mt-3 text-sm">
          <div className="label">Optional features (request extra scopes)</div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.features.provisioningJobs} onChange={(e) => updateSettings({ features: { ...settings.features, provisioningJobs: e.target.checked } })} />
            Provisioning job status <code className="text-xs">{OPTIONAL_SCOPES.provisioningJobs}</code>
          </label>
          <label className="mt-1 flex items-center gap-2">
            <input type="checkbox" checked={settings.features.customSecurityAttributes} onChange={(e) => updateSettings({ features: { ...settings.features, customSecurityAttributes: e.target.checked } })} />
            Custom security attributes <code className="text-xs">{OPTIONAL_SCOPES.customSecurityAttributes}</code>
          </label>
          <label className="mt-1 flex items-center gap-2">
            <input type="checkbox" checked={settings.features.roleEligibility} onChange={(e) => updateSettings({ features: { ...settings.features, roleEligibility: e.target.checked } })} />
            PIM-eligible admins in escalation paths <code className="text-xs">{OPTIONAL_SCOPES.roleEligibility}</code>
          </label>
          <label className="mt-1 flex items-center gap-2">
            <input type="checkbox" checked={settings.features.logAnalytics} onChange={(e) => updateSettings({ features: { ...settings.features, logAnalytics: e.target.checked } })} />
            Graph activity logs for right-sizing <code className="text-xs">{LOG_ANALYTICS_SCOPE}</code>
          </label>
        </div>
      </Card>

      <AgentSettings Card={Card} />

      <LocalDataSettings Card={Card} />

      <Card title="Posture score weights" action={<span className={`text-xs ${postureTotal === 100 ? 'muted' : 'text-amber-600'}`}>Total {postureTotal} (normalized to 100)</span>}>
        <WeightGrid values={settings.scoring.posture} onChange={(k, v) => setScoring('posture', k, v)} />
      </Card>

      <Card title="Risk score points">
        <p className="mb-3 text-sm muted">Proposed defaults (the brief didn't define these). Base points come from the highest permission tier; the rest are modifiers. The result is clamped to 0–100.</p>
        <WeightGrid values={settings.scoring.risk} onChange={(k, v) => setScoring('risk', k, v)} allowNegative />
      </Card>

      <Card title="Hygiene finding weights">
        <p className="mb-3 text-sm muted">The hygiene score is the sum of findings, capped at 100.</p>
        <WeightGrid values={settings.scoring.hygiene} onChange={(k, v) => setScoring('hygiene', k, v)} />
      </Card>

      <Card title="Permission tiers (JSON)">
        <textarea
          className="input h-64 font-mono text-xs"
          value={tiersText}
          onChange={(e) => setTiersText(e.target.value)}
          aria-label="Permission tiers JSON"
          spellCheck={false}
        />
        {tiersError && <p className="mt-1 text-sm text-red-600" role="alert">{tiersError}</p>}
        <div className="mt-2 flex gap-2">
          <button className="btn-primary" onClick={applyTiers}>Apply tiers</button>
        </div>
      </Card>

      <div className="flex gap-2">
        <button className="btn" onClick={resetScoring}>Reset all scoring to defaults</button>
      </div>
    </div>
  );
}

function Card({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="card">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function WeightGrid<T extends object>({ values, onChange, allowNegative }: {
  values: T;
  onChange: (key: keyof T, value: number) => void;
  allowNegative?: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {(Object.entries(values) as [keyof T & string, number][]).map(([k, v]) => (
        <div key={k}>
          <label className="label" htmlFor={`w-${k}`}>{humanize(k)}</label>
          <input
            id={`w-${k}`}
            type="number"
            className="input"
            value={v}
            min={allowNegative ? -100 : 0}
            max={100}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChange(k, n);
            }}
          />
        </div>
      ))}
    </div>
  );
}
