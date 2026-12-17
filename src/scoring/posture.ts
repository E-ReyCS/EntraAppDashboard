import type { PostureWeights } from '../config/defaults';
import { UNKNOWN, type ScoredApp, type SourceAvailability } from '../types';
import { activeOwners, hasBusinessOwner, isMicrosoft, lastReviewDays, worstCredStatus } from './facts';

export type ComponentKey = keyof PostureWeights;

export interface PostureComponent {
  key: ComponentKey;
  label: string;
  /** null = n/a (whole data source missing); weight spread across the rest. */
  passRate: number | null;
  pass: number;
  total: number;
  unknown: number;
  configuredWeight: number;
  effectiveWeight: number;
}

export interface PostureResult {
  score: number;
  components: PostureComponent[];
  warnings: string[];
}

type Verdict = boolean | typeof UNKNOWN | 'skip';

const LABELS: Record<ComponentKey, string> = {
  ownership: 'Ownership coverage',
  sso: 'SSO adoption',
  mfa: 'MFA coverage',
  ca: 'CA coverage',
  permissionRisk: 'Permission risk',
  credentialHygiene: 'Credential hygiene',
  governance: 'Governance reviews',
};

/**
 * Enterprise Application Security Posture Score (0-100).
 * Per-app Unknowns count as failing. A tenant-wide missing source makes that
 * component n/a and its weight is redistributed.
 */
export function postureScore(
  apps: ScoredApp[],
  weights: PostureWeights,
  avail: SourceAvailability,
  now: Date,
): PostureResult {
  const scope = apps.filter((a) => !isMicrosoft(a));
  const interactive = scope.filter((a) => a.interactive !== false);

  const evaluators: Record<ComponentKey, { apps: ScoredApp[]; available: boolean; test: (a: ScoredApp) => Verdict }> = {
    ownership: {
      apps: scope, available: true,
      test: (a) => {
        if (activeOwners(a).length === 0) return false;
        if (a.metadata.businessOwner === UNKNOWN) return UNKNOWN;
        return hasBusinessOwner(a);
      },
    },
    sso: {
      apps: interactive, available: true,
      test: (a) => {
        if (a.metadata.ssoCapable === false) return 'skip';
        if (a.ssoMode === UNKNOWN) return UNKNOWN;
        return a.ssoMode === 'saml' || a.ssoMode === 'oidc' || a.ssoMode === 'linked';
      },
    },
    mfa: { apps: interactive, available: avail.conditionalAccess, test: (a) => a.ca.mfaEnforced },
    ca: {
      apps: interactive, available: avail.conditionalAccess,
      test: (a) => {
        if (a.ca.excluded === true) return false;
        return a.ca.included;
      },
    },
    permissionRisk: { apps: scope, available: true, test: (a) => a.risk.score < 51 },
    credentialHygiene: {
      apps: scope, available: true,
      test: (a) => {
        const w = worstCredStatus(a, now);
        return w === null || w === 'ok' || w === 'expiring90';
      },
    },
    governance: {
      apps: scope, available: true,
      test: (a) => {
        const r = lastReviewDays(a, now);
        if (r === null) return UNKNOWN;
        return r <= 365;
      },
    },
  };

  const warnings: string[] = [];
  const comps: PostureComponent[] = (Object.keys(LABELS) as ComponentKey[]).map((key) => {
    const ev = evaluators[key];
    let pass = 0, total = 0, unknown = 0;
    if (ev.available) {
      for (const a of ev.apps) {
        const v = ev.test(a);
        if (v === 'skip') continue;
        total++;
        if (v === true) pass++;
        else if (v === UNKNOWN) unknown++;
      }
    }
    const na = !ev.available || total === 0;
    if (!ev.available) warnings.push(`${LABELS[key]} is n/a: the data source isn't available.`);
    return {
      key, label: LABELS[key],
      passRate: na ? null : pass / total,
      pass, total, unknown,
      configuredWeight: weights[key],
      effectiveWeight: 0,
    };
  });

  const availableWeight = comps.filter((c) => c.passRate !== null).reduce((s, c) => s + c.configuredWeight, 0);
  let score = 0;
  for (const c of comps) {
    if (c.passRate === null || availableWeight === 0) continue;
    c.effectiveWeight = (c.configuredWeight / availableWeight) * 100;
    score += c.passRate * c.effectiveWeight;
  }
  return { score: Math.round(score), components: comps, warnings };
}
