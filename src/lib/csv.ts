import { downloadBlob } from './download';

export function toCsv(rows: string[][]): string {
  return rows
    .map((r) => r.map((v) => {
      // Neutralise spreadsheet formula injection, then quote.
      const safe = /^[=+@\t\r]|^-(?!\d)/.test(v) ? `'${v}` : v;
      return /[",\n\r]/.test(safe) || safe !== v ? `"${safe.replace(/"/g, '""')}"` : safe;
    }).join(','))
    .join('\r\n');
}

export function downloadCsv(filename: string, rows: string[][]): void {
  downloadBlob(filename, new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
}
