import type { TierMap } from '../config/defaults';
import type { PermissionGrant, PermTier } from '../types';

const ORDER: PermTier[] = ['other', 'sensitive', 'high', 'critical'];

export function tierRank(t: PermTier | null): number {
  return t === null ? -1 : ORDER.indexOf(t);
}

export function tierOf(value: string, tiers: TierMap): PermTier {
  if (tiers.critical.includes(value)) return 'critical';
  if (tiers.high.includes(value)) return 'high';
  if (tiers.sensitive.includes(value)) return 'sensitive';
  return 'other';
}

/** Highest tier among the grants, or null when there are no grants. */
export function topTier(perms: PermissionGrant[], tiers: TierMap): PermTier | null {
  let best: PermTier | null = null;
  for (const p of perms) {
    const t = tierOf(p.value, tiers);
    if (tierRank(t) > tierRank(best)) best = t;
  }
  return best;
}

export function atLeast(t: PermTier | null, min: PermTier): boolean {
  return tierRank(t) >= tierRank(min);
}
