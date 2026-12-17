/**
 * File writers. Each export library is loaded on demand (its own chunk), so
 * the dashboard itself stays small. Everything runs in the browser.
 */
import { toCsv } from '../lib/csv';
import type { Cell, Kpi, Sheet } from './data';

const BLUE = '2A78D6';
const INK = '1E293B';
const MUTED = '64748B';

// ---------- CSV ----------

export function sheetToCsv(sheet: Sheet): Blob {
  const rows = [sheet.columns.map((c) => c.header), ...sheet.rows.map((r) => r.map((v) => (v === null ? '' : String(v))))];
  return new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
}

// ---------- XLSX ----------

/** Excel limits sheet names to 31 chars and forbids []:*?/\ */
export function safeSheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
  let n = base, i = 2;
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${i++}`;
  used.add(n.toLowerCase());
  return n;
}

export async function sheetsToXlsx(sheets: Sheet[], note: string, summary?: { title: string; rows: [string, Cell][] }): Promise<Blob> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Entra App Dashboard';
  wb.created = new Date();
  const used = new Set<string>();

  if (summary) {
    const ws = wb.addWorksheet(safeSheetName('Summary', used));
    ws.addRow([summary.title]).font = { bold: true, size: 14 };
    ws.addRow([note]).font = { italic: true, color: { argb: 'FF' + MUTED } };
    ws.addRow([]);
    for (const r of summary.rows) ws.addRow(r);
    ws.getColumn(1).width = 34;
    ws.getColumn(2).width = 18;
  }

  for (const s of sheets) {
    const ws = wb.addWorksheet(safeSheetName(s.name, used), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({ header: c.header, width: c.width ?? Math.max(12, Math.min(40, c.header.length + 4)) }));
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + BLUE } };
    head.alignment = { vertical: 'middle', wrapText: true };
    // Values are written as plain strings/numbers; exceljs never turns a string into a formula.
    for (const r of s.rows) ws.addRow(r);
    if (s.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.columns.length } };
    else ws.addRow(['No items.']);
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- PDF ----------

export interface PdfSection { sheet: Sheet; maxRows?: number }

export async function buildPdf(opts: {
  title: string;
  note: string;
  score?: number;
  kpis?: Kpi[];
  trend?: { date: string; score: number }[];
  sections: PdfSection[];
}): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const M = 40;
  let y = M;

  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(`#${INK}`).text(opts.title, M, y + 10);
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(`#${MUTED}`).text(opts.note, M, y + 26);
  y += 44;

  if (opts.score !== undefined) {
    doc.setFontSize(10).setTextColor(`#${MUTED}`).text('Enterprise App Security Posture', M, y + 8);
    doc.setFont('helvetica', 'bold').setFontSize(40).setTextColor(`#${INK}`).text(String(opts.score), M, y + 48);
    const sw = doc.getTextWidth(String(opts.score));
    doc.setFont('helvetica', 'normal').setFontSize(12).setTextColor(`#${MUTED}`).text('/ 100', M + sw + 6, y + 48);
  }
  if (opts.kpis?.length) {
    const x0 = M + 180, cw = (W - x0 - M) / 4;
    opts.kpis.forEach((k, i) => {
      const x = x0 + (i % 4) * cw, yy = y + Math.floor(i / 4) * 34;
      doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(`#${INK}`).text(String(k.value), x, yy + 14);
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(`#${MUTED}`).text(k.label, x, yy + 26);
    });
  }
  if (opts.score !== undefined || opts.kpis?.length) y += 80;

  if (opts.trend && opts.trend.length > 1) {
    y = drawTrend(doc, opts.trend, M, y, W - 2 * M, 110) + 16;
  }

  for (const { sheet, maxRows } of opts.sections) {
    const rows = maxRows ? sheet.rows.slice(0, maxRows) : sheet.rows;
    if (y > doc.internal.pageSize.getHeight() - 100) { doc.addPage(); y = M; }
    doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(`#${INK}`).text(sheet.title, M, y + 10);
    const tw = doc.getTextWidth(sheet.title);
    if (maxRows && sheet.rows.length > maxRows) {
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(`#${MUTED}`).text(`First ${maxRows} of ${sheet.rows.length}. Full list in the XLSX report.`, M + tw + 12, y + 10);
    }
    autoTable(doc, {
      startY: y + 18,
      head: [sheet.columns.map((c) => c.header)],
      body: rows.length ? rows.map((r) => r.map((v) => (v === null ? '' : String(v)))) : [['No items.']],
      margin: { left: M, right: M },
      styles: { fontSize: 7.5, cellPadding: 3, overflow: 'linebreak', textColor: `#${INK}` },
      headStyles: { fillColor: `#${BLUE}`, textColor: '#ffffff', fontStyle: 'bold' },
      alternateRowStyles: { fillColor: '#f1f5f9' },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 24;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(`#${MUTED}`)
      .text(`Generated in the browser by Entra App Dashboard · page ${i} of ${pages}`, M, doc.internal.pageSize.getHeight() - 16);
  }
  return doc.output('blob');
}

type Doc = InstanceType<typeof import('jspdf').jsPDF>;

function drawTrend(doc: Doc, data: { date: string; score: number }[], x: number, y: number, w: number, h: number): number {
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(`#${INK}`).text('Posture trend', x, y + 10);
  const top = y + 22, left = x + 24, plotW = w - 30, plotH = h - 34;
  doc.setDrawColor('#e2e8f0').setLineWidth(0.5);
  doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(`#${MUTED}`);
  for (const t of [0, 50, 100]) {
    const yy = top + plotH - (t / 100) * plotH;
    doc.line(left, yy, left + plotW, yy);
    doc.text(String(t), x, yy + 2);
  }
  const px = (i: number) => left + (data.length === 1 ? 0 : (i / (data.length - 1)) * plotW);
  const py = (v: number) => top + plotH - (v / 100) * plotH;
  doc.setDrawColor(`#${BLUE}`).setLineWidth(2);
  for (let i = 1; i < data.length; i++) doc.line(px(i - 1), py(data[i - 1]!.score), px(i), py(data[i]!.score));
  doc.setFillColor(`#${BLUE}`);
  data.forEach((d, i) => doc.circle(px(i), py(d.score), 2.5, 'F'));
  const first = data[0]!, last = data.at(-1)!;
  doc.text(first.date, left, top + plotH + 12);
  doc.text(last.date, left + plotW - doc.getTextWidth(last.date), top + plotH + 12);
  doc.setFont('helvetica', 'bold').setTextColor(`#${INK}`).text(String(last.score), px(data.length - 1) + 5, py(last.score) - 4);
  return top + plotH + 16;
}

// ---------- PPTX ----------

export async function buildExecutivePptx(opts: {
  note: string;
  score: number;
  components: { label: string; value: string }[];
  kpis: Kpi[];
  top: Sheet;
  trend: { date: string; score: number }[];
}): Promise<Blob> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
  pptx.title = 'Executive Scorecard';
  const footer = (s: ReturnType<typeof pptx.addSlide>) =>
    s.addText(opts.note, { x: 0.5, y: 7.0, w: 12.3, h: 0.3, fontSize: 9, color: MUTED });

  // 1. Score + KPIs
  const s1 = pptx.addSlide();
  s1.addText('Enterprise App Security Posture', { x: 0.5, y: 0.35, w: 12, h: 0.6, fontSize: 26, bold: true, color: INK });
  s1.addText([{ text: String(opts.score), options: { fontSize: 72, bold: true, color: INK } }, { text: ' / 100', options: { fontSize: 20, color: MUTED } }], { x: 0.5, y: 1.2, w: 4, h: 1.4 });
  s1.addTable(
    opts.components.map((c) => [{ text: c.label, options: { color: INK } }, { text: c.value, options: { align: 'right', color: INK } }]),
    { x: 0.5, y: 2.8, w: 4.2, fontSize: 11, border: { type: 'none' }, rowH: 0.32 },
  );
  opts.kpis.forEach((k, i) => {
    const x = 5.2 + (i % 4) * 2.0, y = 1.3 + Math.floor(i / 4) * 1.5;
    s1.addShape(pptx.ShapeType.roundRect, { x, y, w: 1.85, h: 1.3, fill: { color: 'F1F5F9' }, line: { color: 'E2E8F0' }, rectRadius: 0.08 });
    s1.addText(String(k.value), { x, y: y + 0.12, w: 1.85, h: 0.6, fontSize: 26, bold: true, color: INK, align: 'center' });
    s1.addText(k.label, { x: x + 0.05, y: y + 0.72, w: 1.75, h: 0.5, fontSize: 10, color: MUTED, align: 'center' });
  });
  footer(s1);

  // 2. Top risks
  const s2 = pptx.addSlide();
  s2.addText(opts.top.title, { x: 0.5, y: 0.35, w: 12, h: 0.6, fontSize: 24, bold: true, color: INK });
  const headRow = opts.top.columns.map((c) => ({ text: c.header, options: { bold: true, color: 'FFFFFF', fill: { color: BLUE } } }));
  const body = opts.top.rows.map((r) => r.map((v) => ({ text: v === null ? '' : String(v), options: { color: INK } })));
  s2.addTable([headRow, ...body], { x: 0.5, y: 1.1, w: 12.3, fontSize: 11, colW: [3.4, 0.8, 1.1, 1.2, 1.0, 4.8], border: { type: 'solid', color: 'E2E8F0', pt: 0.5 }, autoPage: false });
  footer(s2);

  // 3. Trend (native chart, editable in PowerPoint)
  if (opts.trend.length > 1) {
    const s3 = pptx.addSlide();
    s3.addText('Posture trend', { x: 0.5, y: 0.35, w: 12, h: 0.6, fontSize: 24, bold: true, color: INK });
    s3.addChart(pptx.ChartType.line, [{ name: 'Posture score', labels: opts.trend.map((t) => t.date), values: opts.trend.map((t) => t.score) }], {
      x: 0.5, y: 1.1, w: 12.3, h: 5.6, chartColors: [BLUE], lineSize: 2, lineDataSymbolSize: 8,
      valAxisMinVal: 0, valAxisMaxVal: 100, valAxisMajorUnit: 25, showLegend: false,
      catAxisLabelColor: MUTED, valAxisLabelColor: MUTED, valGridLine: { color: 'E2E8F0', size: 0.5 }, catGridLine: { style: 'none' },
    });
    footer(s3);
  }
  return (await pptx.write({ outputType: 'blob' })) as Blob;
}
