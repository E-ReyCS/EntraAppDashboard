import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { fold, makeIcs } from '../lib/ical';
import type { AppRecord, Credential } from '../types';
import { cleanupQueue, cleanupTickets } from './cleanup';
import { expiryByOwner, expiryEvents, NO_OWNER } from './expiry';
import { scoreApps } from './index';
import { ALL, NOW, cleanApp } from './testUtils';
import { credentialRows } from './views';

const tiers = DEFAULT_SCORING.tiers;
const score = (apps: AppRecord[]) => scoreApps(apps, DEFAULT_SCORING, NOW, ALL);
const cred = (id: string, end: string, over: Partial<Credential> = {}): Credential => ({ id, appId: 'x', source: 'app', kind: 'secret', usage: 'clientAuth', start: '2025-01-01T00:00:00Z', end, isActiveSigningCert: false, ...over });

describe('cleanupQueue', () => {
  it('ranks orphaned, unused apps with expired credentials first and skips healthy ones', () => {
    const apps = score([
      cleanApp({ appId: 'ok', displayName: 'Healthy' }),
      cleanApp({ appId: 'orphan', displayName: 'Orphan', technicalOwners: { sp: [], app: [] }, lastSignIn: null, credentials: [cred('c1', '2026-01-01T00:00:00Z')] }),
      cleanApp({ appId: 'old', displayName: 'Old', lastSignIn: '2026-06-01T00:00:00Z' }),
      cleanApp({ appId: 'leftover', displayName: 'Leftover', credentials: [cred('c2', '2026-01-01T00:00:00Z'), cred('c3', '2027-06-01T00:00:00Z')] }),
      cleanApp({ appId: 'ms', appType: 'microsoft', technicalOwners: { sp: [], app: [] } }),
    ]);
    const q = cleanupQueue(apps, NOW, tiers);
    expect(q.map((i) => i.app.appId)).toEqual(['orphan', 'old']);
    expect(q[0]).toMatchObject({ reasons: ['noOwner', 'neverSignedIn', 'allCredsExpired'], priority: 'P1' });
    expect(q[1]).toMatchObject({ reasons: ['stale'], priority: 'P3', action: 'Confirm with owner' });
  });

  it('makes ticket rows with a description and link', () => {
    const [i] = cleanupQueue(score([cleanApp({ technicalOwners: { sp: [{ id: 'u', displayName: 'Gone', enabled: false }], app: [] }, lastSignIn: '2026-01-01T00:00:00Z' })]), NOW, tiers);
    const rows = cleanupTickets([i!]);
    expect(rows[0]).toEqual(['Summary', 'Priority', 'Assignee', 'Description', 'Application ID', 'Labels', 'Link']);
    expect(rows[1]![0]).toBe('[App cleanup] Clean App: all owners departed, no recent sign-ins');
    expect(rows[1]![3]).toContain('Gone (departed)');
    expect(rows[1]![6]).toMatch(/^https:\/\/entra\.microsoft\.com\//);
  });
});

describe('expiry calendar', () => {
  const apps = score([
    cleanApp({ appId: 'a', displayName: 'A, Inc; "x"', technicalOwners: { sp: [{ id: 'u1', displayName: 'Ann', userPrincipalName: 'ann@x.test', enabled: true }, { id: 'u2', displayName: 'Bob', enabled: true }], app: [] },
      credentials: [cred('k1', '2027-01-10T00:00:00Z'), cred('k2', '2026-12-01T00:00:00Z')] }),
    cleanApp({ appId: 'b', displayName: 'B', technicalOwners: { sp: [], app: [] }, credentials: [cred('k3', '2027-02-01T00:00:00Z')] }),
  ]);
  const rows = credentialRows(apps, NOW);

  it('groups upcoming expiries by owner, unowned first, skipping expired', () => {
    const g = expiryByOwner(rows, 90);
    expect(g.map((x) => x.name)).toEqual([NO_OWNER, 'Ann', 'Bob']);
    expect(g[1]!.rows.map((r) => r.cred.id)).toEqual(['k1']);
  });

  it('writes a valid, escaped, folded calendar', () => {
    const ics = makeIcs(expiryEvents(rows.filter((r) => r.cred.id === 'k1')), 'Expiries', NOW);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270110');
    expect(ics).toContain('DTEND;VALUE=DATE:20270111');
    expect(ics).toContain('SUMMARY:Client secret expires: A\\, Inc\\; "x"');
    expect(ics).toContain('TRIGGER:-P14D');
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
  });

  it('folds multi-byte text without splitting characters', () => {
    const f = fold(`DESCRIPTION:${'é'.repeat(60)}`);
    expect(f.split('\r\n ').join('')).toBe(`DESCRIPTION:${'é'.repeat(60)}`);
  });
});
