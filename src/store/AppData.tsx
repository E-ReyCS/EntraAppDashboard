import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getMsal, signIn as msalSignIn, signOut as msalSignOut, tokenGetter, type AuthConfig } from '../auth/msal';
import { collectTenant, type Progress } from '../collectors';
import { demoDataset } from '../demo/generate';
import { GraphClient, GraphError } from '../graph/client';
import { normalizeTenant } from '../normalize';
import { normalizeAudits, normalizeProvisioning } from '../normalize/events';
import { postureScore, scoreApps, type PostureResult } from '../scoring';
import type { Dataset, ScoredApp } from '../types';
import { loadSettings, saveSettings, type Settings } from './settings';

interface AppDataValue {
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  replaceSettings: (s: Settings) => void;
  dataset: Dataset | null;
  /** All scored apps, including Microsoft first-party. */
  allApps: ScoredApp[];
  /** Apps in scope given the "hide Microsoft first-party" toggle. */
  apps: ScoredApp[];
  posture: PostureResult | null;
  now: Date;
  loadDemo: () => void;
  refresh: () => void;
  clear: () => void;
  selectedAppId: string | null;
  openApp: (appId: string | null) => void;
  account: { name: string; username: string } | null;
  authReady: boolean;
  signIn: () => void;
  signOut: () => void;
  collecting: Progress | null;
  collectError: string | null;
  collectLive: () => void;
}

const Ctx = createContext<AppDataValue | null>(null);
const MODE_KEY = 'entra-dashboard.mode';

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [dataset, setDataset] = useState<Dataset | null>(() =>
    sessionStorage.getItem(MODE_KEY) === 'live' ? null : demoDataset(),
  );
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [account, setAccount] = useState<{ name: string; username: string } | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [collecting, setCollecting] = useState<Progress | null>(null);
  const [collectError, setCollectError] = useState<string | null>(null);

  const authCfg = useMemo<AuthConfig | null>(
    () => (settings.clientId && settings.tenantId ? { clientId: settings.clientId, tenantId: settings.tenantId, features: settings.features } : null),
    [settings.clientId, settings.tenantId, settings.features],
  );

  const collectLive = useCallback(async () => {
    if (!authCfg || collecting) return;
    setCollectError(null);
    setCollecting({ step: 'Starting', done: 0, total: 0 });
    try {
      const client = new GraphClient({ getToken: tokenGetter(authCfg) });
      const started = new Date();
      const res = await collectTenant(client, authCfg.tenantId, setCollecting, started, { syncJobs: authCfg.features.provisioningJobs });
      const norm = normalizeTenant(res.raw);
      sessionStorage.setItem(MODE_KEY, 'live');
      setDataset({
        source: 'live', asOf: started.toISOString(), apps: norm.apps, availability: res.availability,
        warnings: [...res.warnings, ...norm.warnings],
        audits: res.raw.audits ? normalizeAudits(res.raw.audits) : null,
        provisioningEvents: res.raw.provisioning ? normalizeProvisioning(res.raw.provisioning) : null,
      });
    } catch (e) {
      setCollectError(e instanceof GraphError && e.isForbidden
        ? 'Access denied reading enterprise apps. The app registration needs Application.Read.All (with admin consent) and your account needs a reader role such as Global Reader.'
        : e instanceof Error ? e.message : 'Collection failed.');
    } finally {
      setCollecting(null);
    }
  }, [authCfg, collecting]);

  // Finish any pending sign-in redirect, then collect if the user chose live mode.
  useEffect(() => {
    if (!authCfg) return;
    let cancelled = false;
    getMsal(authCfg).ready.then((acc) => {
      if (cancelled) return;
      setAccount(acc ? { name: acc.name ?? acc.username, username: acc.username } : null);
      setAuthReady(true);
    }).catch((e: unknown) => {
      if (cancelled) return;
      setAuthReady(true);
      setCollectError(e instanceof Error ? `Sign-in failed: ${e.message}` : 'Sign-in failed.');
    });
    return () => { cancelled = true; };
  }, [authCfg]);

  const autoCollected = useRef(false);
  useEffect(() => {
    if (authCfg && account && !dataset && !autoCollected.current && sessionStorage.getItem(MODE_KEY) === 'live') {
      autoCollected.current = true;
      void collectLive();
    }
  }, [authCfg, account, dataset, collectLive]);

  useEffect(() => saveSettings(settings), [settings]);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', dark);
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  const now = useMemo(() => (dataset ? new Date(dataset.asOf) : new Date()), [dataset]);

  const allApps = useMemo(
    () => (dataset ? scoreApps(dataset.apps, settings.scoring, now, dataset.availability) : []),
    [dataset, settings.scoring, now],
  );
  const apps = useMemo(
    () => (settings.hideMicrosoft ? allApps.filter((a) => a.appType !== 'microsoft') : allApps),
    [allApps, settings.hideMicrosoft],
  );
  const posture = useMemo(
    () => (dataset ? postureScore(allApps, settings.scoring.posture, dataset.availability, now) : null),
    [allApps, dataset, settings.scoring.posture, now],
  );

  const loadDemo = useCallback(() => {
    sessionStorage.setItem(MODE_KEY, 'demo');
    setDataset(demoDataset());
  }, []);
  const refresh = useCallback(() => {
    if (dataset?.source === 'live') void collectLive();
    else setDataset(demoDataset());
  }, [dataset, collectLive]);
  const clear = useCallback(() => {
    sessionStorage.setItem(MODE_KEY, 'live');
    setDataset(null);
  }, []);

  const value: AppDataValue = {
    settings,
    updateSettings: (patch) => setSettings((s) => ({ ...s, ...patch })),
    replaceSettings: setSettings,
    dataset, allApps, apps, posture, now,
    loadDemo, refresh, clear,
    selectedAppId,
    openApp: setSelectedAppId,
    account: authCfg ? account : null,
    authReady: authCfg ? authReady : true,
    collecting, collectError,
    collectLive: () => void collectLive(),
    signIn: () => {
      if (!authCfg) return;
      sessionStorage.setItem(MODE_KEY, 'live');
      msalSignIn(authCfg).catch((e: unknown) => setCollectError(e instanceof Error ? `Sign-in failed: ${e.message}` : 'Sign-in failed.'));
    },
    signOut: () => {
      if (!authCfg) return;
      sessionStorage.removeItem(MODE_KEY);
      setDataset(null);
      void msalSignOut(authCfg);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAppData(): AppDataValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData must be used inside AppDataProvider');
  return v;
}
