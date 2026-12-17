import { describe, expect, it } from 'vitest';
import { cleanApp } from '../scoring/testUtils';
import { UNKNOWN } from '../types';
import { applyMetadata, cleanRecord, exportCsv, exportJson, importMetadata, parseCsv } from './metadata';
import { csaMetadata, EMPTY_CSA_MAPPING } from './csa';

describe('metadata', () => {
  it('overlays local values and leaves the rest as they were', () => {
    const app = cleanApp({ metadata: { ...cleanApp().metadata, businessOwner: UNKNOWN, criticality: UNKNOWN } });
    const [out] = applyMetadata([app], { 'app-1': { businessOwner: 'Pat', criticality: 'high' } });
    expect(out!.metadata.businessOwner).toBe('Pat');
    expect(out!.metadata.criticality).toBe('high');
    expect(out!.metadata.documented).toBe(true);
  });
  it('drops invalid values instead of guessing', () => {
    expect(cleanRecord({ criticality: 'super', internetFacing: 'maybe', lastReview: 'not a date', businessOwner: 'Unknown' })).toEqual({});
    expect(cleanRecord({ internetFacing: 'Yes', documented: false, lastReview: '2026-05-01' })).toEqual({ internetFacing: true, documented: false, lastReview: '2026-05-01T00:00:00.000Z' });
  });
  it('round-trips through JSON', () => {
    const map = { a: { businessOwner: 'Pat', criticality: 'low' as const, internetFacing: true } };
    expect(importMetadata(exportJson(map)).map).toEqual(map);
  });
  it('round-trips through CSV, including values that look like formulas', () => {
    const map = { a: { businessOwner: '=Pat, Jr.', ssoCapable: false, lastReview: '2026-03-04T00:00:00.000Z' } };
    const res = importMetadata(exportCsv(map, { a: 'App A' }));
    expect(res.map).toEqual(map);
  });
  it('imports a plain array and counts skipped rows', () => {
    const res = importMetadata(JSON.stringify([{ appId: 'x', criticality: 'high' }, { criticality: 'low' }, { appId: 'y' }]));
    expect(res).toEqual({ map: { x: { criticality: 'high' } }, imported: 1, skipped: 2 });
  });
  it('requires an appId column in CSV', () => {
    expect(() => importMetadata('name,criticality\nA,high')).toThrow(/appId/);
  });
  it('parses quoted CSV with embedded commas, quotes and newlines', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"\nthere']]);
  });
});

describe('custom security attributes', () => {
  const mapping = { ...EMPTY_CSA_MAPPING, attributeSet: 'AppGov', businessOwner: 'Owner', criticality: 'Crit', internetFacing: 'External' };
  it('maps attribute values and drops invalid ones', () => {
    const map = csaMetadata([
      { appId: 'a', customSecurityAttributes: { AppGov: { '@odata.type': '#microsoft.graph.customSecurityAttributeValue', Owner: 'Finance', Crit: ['High'], External: true } } },
      { appId: 'b', customSecurityAttributes: { AppGov: { Crit: 'bogus' } } },
      { appId: 'c', customSecurityAttributes: { Other: { Owner: 'x' } } },
    ], mapping);
    expect(map).toEqual({ a: { businessOwner: 'Finance', criticality: 'high', internetFacing: true } });
  });
  it('does nothing without an attribute set', () => {
    expect(csaMetadata([{ appId: 'a', customSecurityAttributes: { AppGov: { Owner: 'x' } } }], { ...mapping, attributeSet: '' })).toEqual({});
  });
});
