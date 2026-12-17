import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { demoDataset } from '../demo/generate';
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
}

const Ctx = createContext<AppDataValue | null>(null);
const MODE_KEY = 'entra-dashboard.mode';

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [dataset, setDataset] = useState<Dataset | null>(() =>
    sessionStorage.getItem(MODE_KEY) === 'live' ? null : demoDataset(),
  );
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);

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
    // Live refresh arrives with the Graph collectors (Phase 3).
    if (dataset?.source !== 'live') setDataset(demoDataset());
  }, [dataset]);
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
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAppData(): AppDataValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData must be used inside AppDataProvider');
  return v;
}
