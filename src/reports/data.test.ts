import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { demoDataset } from '../demo/generate';
import { postureScore, scoreApps } from '../scoring';
import { makeSnapshot, syntheticHistory } from '../snapshots/snapshots';
import { auditSheet, executiveKpis, governanceSheets, inventorySheet, operationsSheets, topRisksSheet, trendSheet, type ReportInput } from './data';
import { safeSheetName, sheetToCsv } from './writers';

const ds = demoDataset();
const now = new Date(ds.asOf);
const apps = scoreApps(ds.apps, DEFAULT_SCORING, now, ds.availability).filter((a) => a.appType !== 'microsoft');
const posture = postureScore(apps, DEFAULT_SCORING.posture, ds.availability, now);
const input: ReportInput = {
  apps, posture, snapshots: syntheticHistory(makeSnapshot(apps, posture, ds.asOf, 'demo')), audits: ds.audits,
  tiers: DEFAULT_SCORING.tiers, now, source: 'demo', asOf: ds.asOf,
};

describe('report data', () => {
  it('every sheet row matches its column count', () => {
    const sheets = [inventorySheet(input), ...operationsSheets(input), ...governanceSheets(input), topRisksSheet(input), trendSheet(input), auditSheet(input)!];
    for (const s of sheets) for (const r of s.rows) expect(r.length, s.name).toBe(s.columns.length);
  });
  it('operations has one non-empty sheet per section on demo data', () => {
    const sheets = operationsSheets(input);
    expect(sheets.map((s) => s.name)).toEqual(['Credentials', 'Permissions', 'Stale', 'Ownership', 'SSO Health', 'Provisioning', 'Vendors', 'Modernization']);
    for (const s of sheets) expect(s.rows.length, s.name).toBeGreaterThan(0);
  });
  it('inventory covers every app, highest risk first', () => {
    const inv = inventorySheet(input);
    expect(inv.rows).toHaveLength(apps.length);
    const scores = inv.rows.map((r) => r[9] as number);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });
  it('top risks has 10 rows and KPIs are numbers', () => {
    expect(topRisksSheet(input).rows).toHaveLength(10);
    for (const k of executiveKpis(input)) expect(typeof k.value).toBe('number');
  });
  it('audit sheet is null when audits are unavailable', () => {
    expect(auditSheet({ ...input, audits: null })).toBeNull();
  });
});

describe('writers', () => {
  it('makes Excel-safe, unique sheet names', () => {
    const used = new Set<string>();
    expect(safeSheetName('a/b:c', used)).toBe('a b c');
    expect(safeSheetName('A B C', used)).toBe('A B C 2');
    expect(safeSheetName('x'.repeat(40), used)).toHaveLength(31);
  });
  it('CSV guards formula injection', async () => {
    const blob = sheetToCsv({ name: 'T', title: 'T', columns: [{ header: 'App' }], rows: [['=HYPERLINK("x")']] });
    const text = await blob.text();
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
