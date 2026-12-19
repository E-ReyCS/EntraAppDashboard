import type { ScoringConfig } from '../config/defaults';
import type { AppRecord, ScoredApp, SourceAvailability } from '../types';
import { hygieneFindings, hygieneScore } from './hygiene';
import { riskScore } from './risk';

export * from './facts';
export * from './tiers';
export * from './risk';
export * from './hygiene';
export * from './posture';

export function scoreApp(app: AppRecord, cfg: ScoringConfig, now: Date, avail: SourceAvailability): ScoredApp {
  const risk = riskScore(app, cfg, now, avail);
  const findings = hygieneFindings(app, cfg, now, avail);
  return {
    ...app,
    topTier: risk.topTier,
    risk: { score: risk.score, band: risk.band, breakdown: risk.breakdown },
    hygiene: { ...hygieneScore(findings), findings },
  };
}

export function scoreApps(apps: AppRecord[], cfg: ScoringConfig, now: Date, avail: SourceAvailability): ScoredApp[] {
  return apps.map((a) => scoreApp(a, cfg, now, avail));
}
export * from './views';
export * from './sections';
export * from './cleanup';
export * from './expiry';
export * from './workloadCa';
export * from './vendorConsent';
