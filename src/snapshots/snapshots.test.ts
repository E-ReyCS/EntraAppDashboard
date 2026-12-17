import { describe, expect, it } from 'vitest';
import { postureScore, scoreApps } from '../scoring';
import { DEFAULT_SCORING } from '../config/defaults';
import { ALL, NOW, cleanApp } from '../scoring/testUtils';
import { dedupeDaily, makeSnapshot, syntheticHistory } from './snapshots';

const apps = scoreApps([cleanApp(), cleanApp({ appId: 'b', technicalOwners: { sp: [], app: [] } }), cleanApp({ appId: 'ms', appType: 'microsoft' })], DEFAULT_SCORING, NOW, ALL);
const posture = postureScore(apps, DEFAULT_SCORING.posture, ALL, NOW);

describe('snapshots', () => {
  it('summarises posture and counts, excluding Microsoft apps', () => {
    const s = makeSnapshot(apps, posture, NOW.toISOString(), 'live', 't1');
    expect(s.counts.apps).toBe(2);
    expect(s.counts.noOwner).toBe(1);
    expect(s.posture).toBe(posture.score);
    expect(s.id).toBe(`live:t1:${NOW.toISOString()}`);
  });
  it('synthetic history ends at the current snapshot and is deterministic', () => {
    const cur = makeSnapshot(apps, posture, NOW.toISOString(), 'demo');
    const h1 = syntheticHistory(cur, 8);
    const h2 = syntheticHistory(cur, 8);
    expect(h1).toHaveLength(8);
    expect(h1.at(-1)).toBe(cur);
    expect(h1).toEqual(h2);
    expect(h1[0]!.asOf < h1[1]!.asOf).toBe(true);
    for (const s of h1) expect(s.posture).toBeGreaterThanOrEqual(0);
  });
  it('keeps the newest snapshot per day', () => {
    const base = makeSnapshot(apps, posture, '2026-12-01T08:00:00Z', 'live', 't');
    const later = { ...base, asOf: '2026-12-01T18:00:00Z', posture: 99 };
    const next = { ...base, asOf: '2026-12-02T08:00:00Z' };
    const out = dedupeDaily([later, next, base]);
    expect(out.map((s) => s.posture)).toEqual([99, base.posture]);
  });
});
