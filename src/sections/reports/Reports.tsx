import { FileSpreadsheet, FileText, Loader2, Presentation, Table } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { TrendChart, TrendNote } from '../../components/TrendChart';
import { downloadBlob, fileStamp } from '../../lib/download';
import {
  auditSheet, executiveKpis, governanceSheets, inventorySheet, operationsSheets, postureSheet, sourceNote, topRisksSheet, trendSheet,
  type ReportInput,
} from '../../reports/data';
import { useAppData } from '../../store/AppData';

type Format = 'pdf' | 'pptx' | 'xlsx' | 'csv';
const ICON: Record<Format, ReactNode> = {
  pdf: <FileText className="size-4" aria-hidden />,
  pptx: <Presentation className="size-4" aria-hidden />,
  xlsx: <FileSpreadsheet className="size-4" aria-hidden />,
  csv: <Table className="size-4" aria-hidden />,
};

export function Reports() {
  const { apps, posture, snapshots, dataset, settings, now } = useAppData();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!dataset) return null;

  const input: ReportInput = {
    apps, posture, snapshots, audits: dataset.audits, tiers: settings.scoring.tiers, now, source: dataset.source, asOf: dataset.asOf,
  };
  const note = sourceNote(input);
  const trend = snapshots.map((s) => ({ date: s.asOf.slice(0, 10), score: s.posture }));

  const run = async (key: string, make: () => Promise<{ name: string; blob: Blob }>) => {
    setBusy(key);
    setError(null);
    try {
      const { name, blob } = await make();
      downloadBlob(name, blob);
    } catch (e) {
      setError(`Could not generate the report: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setBusy(null);
    }
  };

  const w = () => import('../../reports/writers');
  const reports: { id: string; title: string; description: string; formats: [Format, () => Promise<{ name: string; blob: Blob }>][] }[] = [
    {
      id: 'executive', title: 'Executive Scorecard', description: 'Posture score, key indicators, top 10 risks and the posture trend.',
      formats: [
        ['pdf', async () => ({
          name: fileStamp('executive-scorecard', 'pdf'),
          blob: await (await w()).buildPdf({
            title: 'Executive Scorecard', note, score: posture?.score, kpis: executiveKpis(input), trend,
            sections: [{ sheet: topRisksSheet(input) }, { sheet: postureSheet(input) }],
          }),
        })],
        ['pptx', async () => ({
          name: fileStamp('executive-scorecard', 'pptx'),
          blob: await (await w()).buildExecutivePptx({
            note, score: posture?.score ?? 0, kpis: executiveKpis(input), top: topRisksSheet(input), trend,
            components: (posture?.components ?? []).map((c) => ({ label: c.label, value: c.passRate === null ? 'n/a' : `${Math.round(c.passRate * 100)}%` })),
          }),
        })],
      ],
    },
    {
      id: 'operations', title: 'Operations Report', description: 'One sheet per section action list: credentials, permissions, stale apps, ownership, SSO health, provisioning, vendors and modernization.',
      formats: [
        ['xlsx', async () => {
          const sheets = operationsSheets(input);
          return {
            name: fileStamp('operations', 'xlsx'),
            blob: await (await w()).sheetsToXlsx(sheets, note, { title: 'Operations Report', rows: sheets.map((s) => [s.title, s.rows.length]) }),
          };
        }],
      ],
    },
    {
      id: 'governance', title: 'Governance Report', description: 'Ownership gaps, reviews that are overdue or unknown, and documentation gaps.',
      formats: [
        ['pdf', async () => ({
          name: fileStamp('governance', 'pdf'),
          blob: await (await w()).buildPdf({ title: 'Governance Report', note, sections: governanceSheets(input).map((sheet) => ({ sheet, maxRows: 60 })) }),
        })],
        ['xlsx', async () => {
          const sheets = governanceSheets(input);
          return {
            name: fileStamp('governance', 'xlsx'),
            blob: await (await w()).sheetsToXlsx(sheets, note, { title: 'Governance Report', rows: sheets.map((s) => [s.title, s.rows.length]) }),
          };
        }],
      ],
    },
    {
      id: 'audit', title: 'Audit Export', description: 'Full inventory with scores, risk factors, findings and recommended actions. The XLSX also includes audit events and the trend.',
      formats: [
        ['csv', async () => ({ name: fileStamp('inventory', 'csv'), blob: (await w()).sheetToCsv(inventorySheet(input)) })],
        ['xlsx', async () => {
          const audit = auditSheet(input);
          const sheets = [inventorySheet(input), postureSheet(input), trendSheet(input), ...(audit ? [audit] : [])];
          return {
            name: fileStamp('audit-export', 'xlsx'),
            blob: await (await w()).sheetsToXlsx(sheets, note, {
              title: 'Audit Export',
              rows: [['Posture score', posture?.score ?? null], ...executiveKpis(input).map((k): [string, string | number] => [k.label, k.value])],
            }),
          };
        }],
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="Generated in your browser on demand. Nothing is uploaded. Reports follow the current filters (Microsoft first-party apps are hidden when that toggle is on)." />
      {dataset.source === 'demo' && <p className="text-sm text-amber-700 dark:text-amber-400">Demo mode: reports contain synthetic data.</p>}
      {error && <p className="text-sm text-red-700 dark:text-red-400" role="alert">{error}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {reports.map((r) => (
          <section key={r.id} className="card flex flex-col" aria-labelledby={`rep-${r.id}`}>
            <h2 id={`rep-${r.id}`} className="font-medium">{r.title}</h2>
            <p className="mt-1 flex-1 text-sm muted">{r.description}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {r.formats.map(([fmt, make]) => {
                const key = `${r.id}-${fmt}`;
                return (
                  <button key={fmt} className="btn" disabled={!!busy} onClick={() => void run(key, make)} aria-label={`Download ${r.title} as ${fmt.toUpperCase()}`}>
                    {busy === key ? <Loader2 className="size-4 animate-spin" aria-hidden /> : ICON[fmt]} {fmt.toUpperCase()}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <section className="card" aria-labelledby="trend-h2">
        <h2 id="trend-h2" className="mb-2 font-medium">Posture trend</h2>
        {snapshots.length > 1 && <TrendChart snapshots={snapshots} height={240} />}
        <TrendNote snapshots={snapshots} />
        {snapshots.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase muted">
                <tr>{trendSheet(input).columns.map((c) => <th key={c.header} className="py-1 pr-3">{c.header}</th>)}</tr>
              </thead>
              <tbody>
                {[...trendSheet(input).rows].reverse().map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    {r.map((v, j) => <td key={j} className="py-1 pr-3 tabular-nums">{v}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-xs muted">Scheduled reports aren't available: delegated sign-in needs someone present. See the README roadmap.</p>
    </div>
  );
}
