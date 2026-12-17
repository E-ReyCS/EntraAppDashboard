import { DEFAULT_SCORING, type ScoringConfig } from '../config/defaults';

export interface Settings {
  clientId: string;
  tenantId: string;
  hideMicrosoft: boolean;
  theme: 'light' | 'dark' | 'system';
  features: { provisioningJobs: boolean; customSecurityAttributes: boolean };
  scoring: ScoringConfig;
}

const KEY = 'entra-dashboard.settings.v1';

export function defaultSettings(): Settings {
  return {
    clientId: import.meta.env.VITE_CLIENT_ID ?? '',
    tenantId: import.meta.env.VITE_TENANT_ID ?? '',
    hideMicrosoft: true,
    theme: 'system',
    features: { provisioningJobs: false, customSecurityAttributes: false },
    scoring: structuredClone(DEFAULT_SCORING),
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
