import { describe, expect, it } from 'vitest';
import { crc32, makeZip } from './zip';
import { readZip } from './zipTestUtils';

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('writes entries that read back intact', () => {
    const zip = makeZip([{ name: 'README.txt', data: 'hello' }, { name: 'logs/sign-ins.csv', data: 'a,b\n1,2\n' }, { name: 'ünïcode.json', data: '{"x":"é"}' }]);
    const files = readZip(zip);
    expect([...files.keys()]).toEqual(['README.txt', 'logs/sign-ins.csv', 'ünïcode.json']);
    expect(files.get('ünïcode.json')).toBe('{"x":"é"}');
  });
});
