/**
 * Agent blast radius score.
 *   path score  = 100 × exposure × credential × privilege
 *   agent score = worst path + bumps (no owner, inactive owner, inactive agent, unknown credential), capped at 100
 * Weights: config/agentRisk.ts.
 */
import { DEFAULT_AGENT_RISK, type AgentRiskConfig, type ExposureLevel } from '../config/agentRisk';
import { UNKNOWN, type Band } from '../types';
import { credentialMode, type PrincipalKind } from './model';
import type { AgentPath, AgentView } from './paths';

export interface AgentScore {
  score: number;
  level: Band;
  reasons: string[];
  exposure: ExposureLevel;
  runsAs: 'user' | 'itself' | 'unknown' | 'none';
  worstPath: AgentPath | null;
  touchesSecrets: boolean;
  wholeOrg: boolean;
}

const EXPOSURE_OF: Record<PrincipalKind, ExposureLevel> = {
  public: 'public', tenant: 'tenant', group: 'groups', user: 'groups', servicePrincipal: 'groups', owner: 'owner', unknown: 'unknown',
};

export const EXPOSURE_LABEL: Record<ExposureLevel, string> = {
  public: 'Public / anonymous', tenant: 'Everyone in org', groups: 'Specific people or groups', owner: 'Owner only', unknown: 'Unknown',
};

export function exposureOf(view: Pick<AgentView, 'callers'>, cfg: AgentRiskConfig = DEFAULT_AGENT_RISK): ExposureLevel {
  if (view.callers.length === 0) return 'unknown';
  let best: ExposureLevel = 'owner';
  for (const c of view.callers) {
    const lvl = EXPOSURE_OF[c.principal.kind];
    if (cfg.exposure[lvl] > cfg.exposure[best]) best = lvl;
  }
  return best;
}

export function levelOf(score: number, cfg: AgentRiskConfig = DEFAULT_AGENT_RISK): Band {
  if (score >= cfg.levels.critical) return 'critical';
  if (score >= cfg.levels.high) return 'high';
  if (score >= cfg.levels.medium) return 'medium';
  return 'low';
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function pathScore(exposure: ExposureLevel, p: AgentPath, cfg: AgentRiskConfig = DEFAULT_AGENT_RISK): number {
  const mode = credentialMode(p.credential.kind);
  return 100 * cfg.exposure[exposure] * cfg.credential[mode] * cfg.privilege[p.resource.privilege];
}

export function scoreAgent(view: AgentView, now: Date, cfg: AgentRiskConfig = DEFAULT_AGENT_RISK): AgentScore {
  const { agent } = view;
  const reasons: string[] = [];
  const exposure = exposureOf(view, cfg);
  reasons.push(`Who can talk to it: ${EXPOSURE_LABEL[exposure]} (×${cfg.exposure[exposure]})`);

  let worst: AgentPath | null = null;
  let base = 0;
  for (const p of view.paths) {
    const s = pathScore(exposure, p, cfg);
    if (worst === null || s > base) { base = s; worst = p; }
  }
  if (worst) {
    const mode = credentialMode(worst.credential.kind);
    reasons.push(`Runs as: ${mode === 'user' ? 'the end user' : mode === 'itself' ? 'itself' : 'unknown credential'} (${worst.credential.label}, ×${cfg.credential[mode]})`);
    reasons.push(`Can reach: ${worst.resource.label} (${worst.resource.privilege}, ×${cfg.privilege[worst.resource.privilege]})`);
  } else {
    reasons.push('No reachable resources found');
  }

  let score = base;
  const bump = (pts: number, why: string) => { if (pts) { score += pts; reasons.push(`${why} (+${pts})`); } };

  const owner = agent.owner;
  if (owner === null || owner === UNKNOWN) bump(cfg.bumps.noOwner, owner === null ? 'No owner' : 'Owner unknown');
  else if (owner.active === false) bump(cfg.bumps.ownerInactive, owner.deleted ? 'Owner account deleted' : 'Owner account disabled');

  if (agent.enabled !== false) {
    const la = agent.lastActivity;
    const days = la && la !== UNKNOWN ? (now.getTime() - new Date(la.date).getTime()) / 86_400_000 : null;
    if (la === null || (days !== null && days >= cfg.inactiveDays)) bump(cfg.bumps.inactive, `Enabled but no activity in ${cfg.inactiveDays}+ days`);
  }

  const hasUnknownCred = view.credentials.some((c) => c.credential.kind === 'unknown');
  if (hasUnknownCred) bump(cfg.bumps.unknownCredential, 'Uses a credential the APIs could not identify');

  score = Math.min(100, round1(score));

  // Runs-as summary from credentials that actually reach something (plus unknown ones).
  const relevant = view.credentials.filter((c) => c.reach.length > 0 || c.credential.kind === 'unknown');
  const modes = new Set(relevant.map((c) => credentialMode(c.credential.kind)));
  const runsAs: AgentScore['runsAs'] = modes.has('itself') ? 'itself' : modes.has('unknown') ? 'unknown' : modes.has('user') ? 'user' : 'none';

  return {
    score,
    level: levelOf(score, cfg),
    reasons,
    exposure,
    runsAs,
    worstPath: worst,
    touchesSecrets: view.paths.some((p) => p.resource.secrets),
    wholeOrg: exposure === 'tenant' || exposure === 'public',
  };
}
