import type { AgentSources } from '../auth/msal';
import { DEFAULT_SCORING, type ScoringConfig } from '../config/defaults';
import { EMPTY_CSA_MAPPING, type CsaMapping } from '../metadata/csa';

export interface Settings {
  clientId: string;
  tenantId: string;
  hideMicrosoft: boolean;
  theme: 'light' | 'dark' | 'system';
  features: { provisioningJobs: boolean; customSecurityAttributes: boolean; roleEligibility: boolean; logAnalytics: boolean };
  /** Right-sizing: Log Analytics workspace that receives Microsoft Graph activity logs. */
  rightSizing: { workspaceId: string; days: number };
  /** Agent blast radius sources. Off by default: each source adds a delegated scope. */
  agents: AgentSources;
  scoring: ScoringConfig;
  /** Custom security attribute names to read metadata from (optional feature). */
  csa: CsaMapping;
  /** Save a dated score summary to IndexedDB after each live collection. */
  saveSnapshots: boolean;
  /** Save a per-app baseline (for the drift view) after each live collection. */
  saveBaselines: boolean;
}

const KEY = 'entra-dashboard.settings.v1';

export function defaultSettings(): Settings {
  return {
    clientId: import.meta.env.VITE_CLIENT_ID ?? '',
    tenantId: import.meta.env.VITE_TENANT_ID ?? '',
    hideMicrosoft: true,
    theme: 'system',
    features: { provisioningJobs: false, customSecurityAttributes: false, roleEligibility: false, logAnalytics: false },
    rightSizing: { workspaceId: '', days: 30 },
    agents: { enabled: false, copilotStudio: true, foundry: true, azure: true },
    scoring: structuredClone(DEFAULT_SCORING),
    csa: { ...EMPTY_CSA_MAPPING },
    saveSnapshots: true,
    saveBaselines: true,
  };
}

/** Merge stored values over defaults so new settings keys get their defaults. */
export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      ...d,
      ...s,
      clientId: s.clientId || d.clientId,
      tenantId: s.tenantId || d.tenantId,
      features: { ...d.features, ...s.features },
      agents: { ...d.agents, ...s.agents },
      rightSizing: { ...d.rightSizing, ...s.rightSizing },
      csa: { ...d.csa, ...s.csa },
      scoring: {
        tiers: { ...d.scoring.tiers, ...s.scoring?.tiers },
        hygiene: { ...d.scoring.hygiene, ...s.scoring?.hygiene },
        risk: { ...d.scoring.risk, ...s.scoring?.risk },
        posture: { ...d.scoring.posture, ...s.scoring?.posture },
      },
    };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}
