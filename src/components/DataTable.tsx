import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Download } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { downloadCsv } from '../lib/csv';
import { downloadBlob } from '../lib/download';

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  onRowClick?: (row: T) => void;
  initialSorting?: SortingState;
  initialHidden?: string[];
  toolbar?: ReactNode;
  exportName?: string;
  /** Plain-text value per column id for CSV export; falls back to the accessor value. */
  pageSize?: number;
  getRowLabel?: (row: T) => string;
}

export function DataTable<T>({
  data, columns, onRowClick, initialSorting = [], initialHidden = [], toolbar, exportName, pageSize = 25, getRowLabel,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = useState('');
  const [visibility, setVisibility] = useState<VisibilityState>(
    Object.fromEntries(initialHidden.map((id) => [id, false])),
  );
  const [showCols, setShowCols] = useState(false);

  // TanStack Table returns functions that React Compiler can't memoize; that's expected here.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter, columnVisibility: visibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
    sortDescFirst: false,
  });

  const exportRows = () => {
    const cols = table.getVisibleLeafColumns().filter((c) => c.id !== 'actions');
    const header = cols.map((c) => (typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id));
    const rows = table.getSortedRowModel().rows.filter((r) => table.getFilteredRowModel().rowsById[r.id]).map((r) =>
      cols.map((c) => {
        const meta = c.columnDef.meta as { csv?: (row: T) => unknown } | undefined;
        const v = meta?.csv ? meta.csv(r.original) : r.getValue(c.id);
        return v === null || v === undefined ? '' : typeof v === 'number' ? v : String(v);
      }),
    );
    return { header, rows };
  };
  const exportCsv = () => {
    const { header, rows } = exportRows();
    downloadCsv(`${exportName ?? 'export'}.csv`, [header, ...rows.map((r) => r.map(String))]);
  };
  const [xlsxBusy, setXlsxBusy] = useState(false);
  const exportXlsx = async () => {
    setXlsxBusy(true);
    try {
      const { header, rows } = exportRows();
      const { sheetsToXlsx } = await import('../reports/writers');
      const name = exportName ?? 'export';
      const blob = await sheetsToXlsx([{ name: name.replace(/^entra-apps-/, '').slice(0, 31), title: name, columns: header.map((h) => ({ header: h })), rows }], '');
      downloadBlob(`${name}.xlsx`, blob);
    } finally {
      setXlsxBusy(false);
    }
  };

  const filteredCount = table.getFilteredRowModel().rows.length;
  const { pageIndex, pageSize: size } = table.getState().pagination;

  return (
    <div className="card p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
        <input
          className="input max-w-xs"
          placeholder="Search…"
          aria-label="Search table"
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
        />
        {toolbar}
        <div className="relative ml-auto flex gap-2">
          <button className="btn" onClick={() => setShowCols((s) => !s)} aria-expanded={showCols}>
            <Columns3 className="size-4" aria-hidden /> Columns
          </button>
          {exportName && (
            <button className="btn" onClick={exportCsv}>
              <Download className="size-4" aria-hidden /> CSV
            </button>
          )}
          {exportName && (
            <button className="btn" onClick={() => void exportXlsx()} disabled={xlsxBusy}>
              <Download className="size-4" aria-hidden /> XLSX
            </button>
          )}
          {showCols && (
            <div className="absolute right-0 top-10 z-20 w-56 rounded-md border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-800">
              {table.getAllLeafColumns().filter((c) => c.getCanHide()).map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-1 py-0.5 text-sm">
                  <input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />
                  {typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const sorted = h.column.getIsSorted();
                  return (
                    <th
                      key={h.id}
                      scope="col"
                      className="whitespace-nowrap px-3 py-2 font-medium"
                      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                    >
                      {h.isPlaceholder ? null : h.column.getCanSort() ? (
                        <button className="inline-flex items-center gap-1 uppercase" onClick={h.column.getToggleSortingHandler()}>
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {sorted === 'asc' ? <ArrowUp className="size-3" /> : sorted === 'desc' ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr
                key={r.id}
                className={onRowClick ? 'cursor-pointer border-t border-slate-100 hover:bg-blue-50/50 dark:border-slate-800 dark:hover:bg-slate-800/50' : 'border-t border-slate-100 dark:border-slate-800'}
                onClick={onRowClick ? () => onRowClick(r.original) : undefined}
                onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(r.original); } } : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                aria-label={onRowClick && getRowLabel ? `Open details for ${getRowLabel(r.original)}` : undefined}
              >
                {r.getVisibleCells().map((c) => (
                  <td key={c.id} className="whitespace-nowrap px-3 py-2">
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
              </tr>
            ))}
            {filteredCount === 0 && (
              <tr><td colSpan={columns.length} className="px-3 py-8 text-center muted">No matching rows.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3 border-t border-slate-200 p-3 text-sm dark:border-slate-800">
        <span className="muted">
          {filteredCount === 0 ? 0 : pageIndex * size + 1}–{Math.min((pageIndex + 1) * size, filteredCount)} of {filteredCount}
        </span>
        <select className="input w-auto" value={size} aria-label="Rows per page" onChange={(e) => table.setPageSize(Number(e.target.value))}>
          {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
        </select>
        <div className="ml-auto flex gap-2">
          <button className="btn" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>Previous</button>
          <button className="btn" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next</button>
        </div>
      </div>
    </div>
  );
}
