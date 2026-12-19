import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { agentApis, apiTokenGetter, getMsal, logAnalyticsTokenGetter, signIn as msalSignIn, signOut as msalSignOut, tokenGetter, type AuthConfig } from '../auth/msal';
import type { ReadClient } from '../api/readClient';
import { demoGraphUsage } from '../demo/graphUsage';
import type { GraphUsageData } from '../rightsizing/analyze';
import { logAnalyticsClient } from '../rightsizing/source';
import { armClient, foundryClient, powerPlatformClient } from '../api/readClient';
import { collectAgents } from '../agents/collect';
import { agents as agentNodes, type AgentGraph, type AgentNode } from '../agents/model';
import { applyOverrides, type AgentOverridesFile } from '../agents/overrides';
import { agentView, indexGraph, type AgentView } from '../agents/paths';
import { scoreAgent, type AgentScore } from '../agents/score';
import { callersSummary, reachSummary } from '../agents/summary';
import { collectTenant, type Progress } from '../collectors';
import { demoDataset } from '../demo/generate';
import { GraphClient, GraphError } from '../graph/client';
import { normalizeTenant, workloadPolicies } from '../normalize';
import { normalizeAudits, normalizeProvisioning } from '../normalize/events';
import { postureScore, scoreApps, type PostureResult } from '../scoring';
import { csaMetadata } from '../metadata/csa';
import { applyMetadata, cleanRecord, type MetadataMap } from '../metadata/metadata';
import { dedupeDaily, makeSnapshot, syntheticHistory, type Snapshot } from '../snapshots/snapshots';
import { demoBaseline } from '../snapshots/demoBaseline';
import { autoToPrune, makeBaseline, type Baseline } from '../snapshots/fingerprint';
import { idb } from '../storage/idb';
import type { AppMetadata, Dataset, ScoredApp } from '../types';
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
  /** Local metadata overrides (IndexedDB), keyed by appId. */
  localMetadata: MetadataMap;
  saveMetadata: (appId: string, rec: Partial<AppMetadata>) => Promise<void>;
  importMetadata: (map: MetadataMap, replace: boolean) => Promise<void>;
  clearMetadata: () => Promise<void>;
  /** Trend history, oldest first. Synthetic in demo mode. */
  snapshots: Snapshot[];
  clearSnapshots: () => Promise<void>;
  storageError: string | null;
  /** Drift: the current data as a baseline, and saved baselines for this tenant (newest first). Synthetic in demo mode. */
  currentBaseline: Baseline | null;
  baselines: Baseline[];
  saveBaseline: (label: string) => Promise<void>;
  importBaseline: (b: Baseline) => Promise<void>;
  deleteBaseline: (id: string) => Promise<void>;
  clearBaselines: () => Promise<void>;
  /** A read-only Graph client for the signed-in user, or null in demo mode / signed out. */
  getGraphClient: () => GraphClient | null;
  /** Right-sizing: Graph usage for the current dataset (synthetic in demo mode), kept in memory only. */
  graphUsage: GraphUsageData | null;
  setGraphUsage: (u: GraphUsageData | null) => void;
  /** Read-only Log Analytics query client, or null when signed out, in demo mode or not enabled in Settings. */
  getLogAnalyticsClient: () => ReadClient | null;
  /** Agent blast radius: graph after overrides, and one scored row per agent (highest score first). */
  agentGraph: AgentGraph | null;
  agentRows: AgentRow[];
  agentOverrides: AgentOverridesFile | null;
  agentOverridesUnmatched: string[];
  saveAgentOverrides: (file: AgentOverridesFile | null) => Promise<void>;
}

export interface AgentRow {
  agent: AgentNode;
  view: AgentView;
  score: AgentScore;
  callers: string;
  reach: string;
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
  const [localMetadata, setLocalMetadata] = useState<MetadataMap>({});
  const [storedSnaps, setStoredSnaps] = useState<Snapshot[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [agentOverrides, setAgentOverrides] = useState<AgentOverridesFile | null>(null);
  const [storedBaselines, setStoredBaselines] = useState<Baseline[]>([]);
  const [loadedUsage, setLoadedUsage] = useState<{ ds: Dataset | null; data: GraphUsageData | null } | null>(null);

  // Load local metadata and snapshots from IndexedDB once.
  useEffect(() => {
    Promise.all([idb.entries<Partial<AppMetadata>>('metadata'), idb.entries<Snapshot>('snapshots'), idb.get<AgentOverridesFile>('agentOverrides', 'file')])
      .then(([meta, snaps, overrides]) => {
        setLocalMetadata(Object.fromEntries(meta));
        setStoredSnaps(snaps.map(([, v]) => v));
        setAgentOverrides(overrides ?? null);
      })
      .then(() => idb.entries<Baseline>('baselines'))
      .then((bs) => setStoredBaselines(bs.map(([, v]) => v)))
      .catch(() => setStorageError('Browser storage (IndexedDB) is unavailable, so metadata edits and snapshots will not be saved. Private browsing can cause this.'));
  }, []);

  const authCfg = useMemo<AuthConfig | null>(
    () => (settings.clientId && settings.tenantId ? { clientId: settings.clientId, tenantId: settings.tenantId, features: settings.features, agents: settings.agents } : null),
    [settings.clientId, settings.tenantId, settings.features, settings.agents],
  );

  const agentOverridesRef = useRef<AgentOverridesFile | null>(null);
  useEffect(() => { agentOverridesRef.current = agentOverrides; }, [agentOverrides]);

  const collectLive = useCallback(async () => {
    if (!authCfg || collecting) return;
    setCollectError(null);
    setCollecting({ step: 'Starting', done: 0, total: 0 });
    try {
      const client = new GraphClient({ getToken: tokenGetter(authCfg) });
      const started = new Date();
      const res = await collectTenant(client, authCfg.tenantId, setCollecting, started, {
        syncJobs: authCfg.features.provisioningJobs,
        customSecurityAttributes: authCfg.features.customSecurityAttributes,
        roleEligibility: authCfg.features.roleEligibility,
      });
      const norm = normalizeTenant(res.raw);

      // Agent blast radius (optional). Its failures never block the main dataset.
      let agentData: Dataset['agents'] = null;
      if (authCfg.agents?.enabled) {
        const apis = agentApis(authCfg);
        const tok = (api: Parameters<typeof apiTokenGetter>[1]) => apiTokenGetter(authCfg, api);
        try {
          agentData = await collectAgents({
            graph: client,
            arm: apis.includes('arm') ? armClient(tok('arm')) : null,
            pp: apis.includes('powerPlatform') ? powerPlatformClient(tok('powerPlatform')) : null,
            foundry: apis.includes('foundry') ? foundryClient(tok('foundry')) : null,
            azureReach: !!authCfg.agents.azure,
            now: started,
            signInByAppId: res.raw.signIns ? new Map(res.raw.signIns.flatMap((x) => (x.lastSignInActivity?.lastSignInDateTime ? [[x.appId, x.lastSignInActivity.lastSignInDateTime] as [string, string]] : []))) : null,
            overrides: agentOverridesRef.current,
            onProgress: (step, done = 0, total = 0) => setCollecting({ step, done, total }),
          });
        } catch (e) {
          res.warnings.push(`AI agents: ${e instanceof Error ? e.message : 'collection failed'}.`);
        }
      }
      sessionStorage.setItem(MODE_KEY, 'live');
      setDataset({
        source: 'live', asOf: started.toISOString(), apps: norm.apps, availability: res.availability,
        warnings: [...res.warnings, ...norm.warnings],
        audits: res.raw.audits ? normalizeAudits(res.raw.audits) : null,
        provisioningEvents: res.raw.provisioning ? normalizeProvisioning(res.raw.provisioning) : null,
        csa: res.raw.csa,
        roleHolders: res.raw.roleHolders ?? null,
        workloadPolicies: workloadPolicies(res.raw.caPolicies),
        roleEligibilityCollected: res.raw.roleEligibilityCollected,
        agents: agentData,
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

  // Metadata precedence: local edits > custom security attributes > collected/demo values.
  const enriched = useMemo(() => {
    if (!dataset) return [];
    const fromCsa = dataset.csa && settings.features.customSecurityAttributes ? csaMetadata(dataset.csa, settings.csa) : {};
    return applyMetadata(applyMetadata(dataset.apps, fromCsa), localMetadata);
  }, [dataset, settings.csa, settings.features.customSecurityAttributes, localMetadata]);

  const demoUsage = useMemo(() => (dataset?.source === 'demo' ? demoGraphUsage(dataset.apps, new Date(dataset.asOf)) : null), [dataset]);
  // Loaded usage belongs to the dataset it was loaded for; a new collection drops it.
  const graphUsage = loadedUsage && loadedUsage.ds === dataset ? loadedUsage.data : demoUsage;

  const allApps = useMemo(
    () => (dataset ? scoreApps(enriched, settings.scoring, now, dataset.availability) : []),
    [dataset, enriched, settings.scoring, now],
  );
  const apps = useMemo(
    () => (settings.hideMicrosoft ? allApps.filter((a) => a.appType !== 'microsoft') : allApps),
    [allApps, settings.hideMicrosoft],
  );
  const posture = useMemo(
    () => (dataset ? postureScore(allApps, settings.scoring.posture, dataset.availability, now) : null),
    [allApps, dataset, settings.scoring.posture, now],
  );

  const currentSnap = useMemo(
    () => (dataset && posture ? makeSnapshot(allApps, posture, dataset.asOf, dataset.source, dataset.source === 'live' ? settings.tenantId : undefined) : null),
    [allApps, posture, dataset, settings.tenantId],
  );

  // Save a dated summary after each live collection (overwritten if metadata edits change the scores).
  useEffect(() => {
    if (!currentSnap || currentSnap.source !== 'live' || !settings.saveSnapshots) return;
    idb.put('snapshots', currentSnap.id, currentSnap)
      .then(() => setStoredSnaps((prev) => [...prev.filter((s) => s.id !== currentSnap.id), currentSnap]))
      .catch(() => {});
  }, [currentSnap, settings.saveSnapshots]);

  const snapshots = useMemo(() => {
    if (!currentSnap) return [];
    if (currentSnap.source === 'demo') return syntheticHistory(currentSnap);
    const mine = storedSnaps.filter((s) => s.source === 'live' && s.tenantId === currentSnap.tenantId && s.id !== currentSnap.id);
    return dedupeDaily([...mine, currentSnap]);
  }, [currentSnap, storedSnaps]);

  const baselineTenant = dataset?.source === 'live' ? settings.tenantId : undefined;
  const currentBaseline = useMemo(
    () => (dataset ? makeBaseline(allApps, dataset.asOf, dataset.source, { tenantId: baselineTenant }) : null),
    [allApps, dataset, baselineTenant],
  );

  const storedBaselinesRef = useRef<Baseline[]>([]);
  useEffect(() => { storedBaselinesRef.current = storedBaselines; }, [storedBaselines]);

  // Save an automatic per-app baseline after each live collection (one per day, newest 12 kept).
  useEffect(() => {
    if (!currentBaseline || currentBaseline.source !== 'live' || !settings.saveBaselines) return;
    const b = currentBaseline;
    idb.put('baselines', b.id, b)
      .then(async () => {
        const prune = new Set(autoToPrune([...storedBaselinesRef.current.filter((x) => x.id !== b.id), b], b.tenantId));
        for (const id of prune) await idb.del('baselines', id);
        setStoredBaselines((prev) => [...prev.filter((x) => x.id !== b.id && !prune.has(x.id)), b]);
      })
      .catch(() => {});
  }, [currentBaseline, settings.saveBaselines]);

  const baselines = useMemo(() => {
    if (!currentBaseline) return [];
    const mine = storedBaselines.filter((b) => b.source === currentBaseline.source && b.tenantId === currentBaseline.tenantId && b.id !== currentBaseline.id);
    const list = currentBaseline.source === 'demo' ? [demoBaseline(currentBaseline, settings.scoring.tiers), ...mine] : mine;
    return list.sort((a, b) => b.asOf.localeCompare(a.asOf));
  }, [currentBaseline, storedBaselines, settings.scoring.tiers]);

  const saveBaseline = useCallback(async (label: string) => {
    if (!currentBaseline) return;
    const b: Baseline = { ...currentBaseline, kind: 'manual', id: `manual:${currentBaseline.source}:${currentBaseline.tenantId ?? 'demo'}:${new Date().toISOString()}`, label: label.trim() || `Saved ${new Date().toISOString().slice(0, 10)}` };
    await idb.put('baselines', b.id, b);
    setStoredBaselines((prev) => [...prev, b]);
  }, [currentBaseline]);
  const importBaseline = useCallback(async (b: Baseline) => {
    await idb.put('baselines', b.id, b);
    setStoredBaselines((prev) => [...prev.filter((x) => x.id !== b.id), b]);
  }, []);
  const deleteBaseline = useCallback(async (id: string) => {
    await idb.del('baselines', id);
    setStoredBaselines((prev) => prev.filter((x) => x.id !== id));
  }, []);
  const clearBaselines = useCallback(async () => {
    await idb.clear('baselines');
    setStoredBaselines([]);
  }, []);

  const agentResult = useMemo(() => (dataset?.agents ? applyOverrides(dataset.agents.graph, agentOverrides) : null), [dataset, agentOverrides]);
  const agentRows = useMemo<AgentRow[]>(() => {
    if (!agentResult) return [];
    const g = agentResult.graph;
    const idx = indexGraph(g);
    return agentNodes(g).flatMap((agent) => {
      const view = agentView(g, agent.id, idx);
      if (!view) return [];
      return [{ agent, view, score: scoreAgent(view, now), callers: callersSummary(view), reach: reachSummary(view) }];
    }).sort((a, b) => b.score.score - a.score.score || a.agent.label.localeCompare(b.agent.label));
  }, [agentResult, now]);
  const saveAgentOverrides = useCallback(async (file: AgentOverridesFile | null) => {
    if (file) await idb.put('agentOverrides', 'file', file);
    else await idb.del('agentOverrides', 'file');
    setAgentOverrides(file);
  }, []);

  const saveMetadata = useCallback(async (appId: string, rec: Partial<AppMetadata>) => {
    const clean = cleanRecord(rec as Record<string, unknown>);
    if (Object.keys(clean).length) await idb.put('metadata', appId, clean);
    else await idb.del('metadata', appId);
    setLocalMetadata((m) => {
      const next = { ...m };
      if (Object.keys(clean).length) next[appId] = clean; else delete next[appId];
      return next;
    });
  }, []);
  const importMeta = useCallback(async (map: MetadataMap, replace: boolean) => {
    if (replace) await idb.clear('metadata');
    const base = replace ? {} : localMetadata;
    const next: MetadataMap = { ...base };
    for (const [id, rec] of Object.entries(map)) {
      next[id] = replace ? rec : { ...base[id], ...rec };
      await idb.put('metadata', id, next[id]);
    }
    setLocalMetadata(next);
  }, [localMetadata]);
  const clearMetadata = useCallback(async () => {
    await idb.clear('metadata');
    setLocalMetadata({});
  }, []);
  const clearSnapshots = useCallback(async () => {
    await idb.clear('snapshots');
    setStoredSnaps([]);
  }, []);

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
    localMetadata, saveMetadata, importMetadata: importMeta, clearMetadata,
    snapshots, clearSnapshots, storageError,
    currentBaseline, baselines, saveBaseline, importBaseline, deleteBaseline, clearBaselines,
    agentGraph: agentResult?.graph ?? null, agentRows, agentOverrides, agentOverridesUnmatched: agentResult?.unmatched ?? [], saveAgentOverrides,
    graphUsage,
    setGraphUsage: (data) => setLoadedUsage({ ds: dataset, data }),
    getLogAnalyticsClient: () => (authCfg && account && dataset?.source === 'live' && settings.features.logAnalytics ? logAnalyticsClient(logAnalyticsTokenGetter(authCfg)) : null),
    getGraphClient: () => (authCfg && account && dataset?.source === 'live' ? new GraphClient({ getToken: tokenGetter(authCfg) }) : null),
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
