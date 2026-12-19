import { Download, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { OPTIONAL_SCOPES } from '../../config/scopes';
import { downloadText, fileStamp } from '../../lib/download';
import { csaConfigured, type CsaMapping } from '../../metadata/csa';
import { exportCsv, exportJson, importMetadata, type ImportResult } from '../../metadata/metadata';
import { useAppData } from '../../store/AppData';

const CSA_FIELDS: [keyof CsaMapping, string][] = [
  ['attributeSet', 'Attribute set'],
  ['businessOwner', 'Business owner attribute'],
  ['criticality', 'Criticality attribute'],
  ['internetFacing', 'Internet-facing attribute'],
  ['documented', 'Documented attribute'],
  ['ssoCapable', 'SSO-capable attribute'],
  ['lastReview', 'Last review attribute'],
];

export function LocalDataSettings({ Card }: { Card: (p: { title: string; children: ReactNode; action?: ReactNode }) => ReactNode }) {
  const { settings, updateSettings, localMetadata, importMetadata: applyImport, clearMetadata, allApps, snapshots, clearSnapshots, storageError, dataset, baselines, clearBaselines } = useAppData();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<ImportResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [csa, setCsa] = useState<CsaMapping>(settings.csa);
  const count = Object.keys(localMetadata).length;
  const names = Object.fromEntries(allApps.map((a) => [a.appId, a.displayName]));
  const liveSnaps = snapshots.filter((s) => s.source === 'live').length;

  const onFile = async (f: File | undefined) => {
    setMessage(null);
    setPending(null);
    if (!f) return;
    if (f.size > 5_000_000) { setMessage('File is larger than 5 MB.'); return; }
    try {
      const res = importMetadata(await f.text());
      if (!res.imported) setMessage(`No usable rows found${res.skipped ? ` (${res.skipped} skipped)` : ''}.`);
      else setPending(res);
    } catch (e) {
      setMessage(e instanceof Error ? `Could not read the file: ${e.message}` : 'Could not read the file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doImport = async (replace: boolean) => {
    if (!pending) return;
    try {
      await applyImport(pending.map, replace);
      const unmatched = Object.keys(pending.map).filter((id) => !names[id]).length;
      setMessage(`Imported ${pending.imported} apps${pending.skipped ? `, skipped ${pending.skipped}` : ''}${unmatched ? `. ${unmatched} don't match an app in the current data and are kept for later` : ''}.`);
    } catch {
      setMessage('Could not save to browser storage.');
    }
    setPending(null);
  };

  return (
    <>
      <Card title="Local metadata" action={<span className="text-xs muted">{count} apps edited in this browser</span>}>
        <p className="mb-3 text-sm muted">
          Business owner, criticality, internet-facing, documentation, SSO-capable and last review aren't in Graph. Edit them in an app's detail panel, or import a shared file.
          Stored only in this browser (IndexedDB), keyed by application ID. Import accepts this tool's JSON export or a CSV with an <code>appId</code> column.
        </p>
        {storageError && <p className="mb-3 text-sm text-amber-700 dark:text-amber-400" role="alert">{storageError}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={!count} onClick={() => downloadText(fileStamp('metadata', 'json'), exportJson(localMetadata), 'application/json')}><Download className="size-4" aria-hidden /> Export JSON</button>
          <button className="btn" disabled={!count} onClick={() => downloadText(fileStamp('metadata', 'csv'), '\ufeff' + exportCsv(localMetadata, names), 'text/csv;charset=utf-8')}><Download className="size-4" aria-hidden /> Export CSV</button>
          <button className="btn" disabled={!!storageError} onClick={() => fileRef.current?.click()}><Upload className="size-4" aria-hidden /> Import file…</button>
          <input ref={fileRef} type="file" accept=".json,.csv,application/json,text/csv" className="hidden" aria-label="Metadata file to import" onChange={(e) => void onFile(e.target.files?.[0])} />
          <button className="btn" disabled={!count} onClick={() => { if (window.confirm(`Delete local metadata for ${count} apps from this browser?`)) void clearMetadata().then(() => setMessage('Local metadata cleared.')); }}>Clear local metadata</button>
        </div>
        {pending && (
          <div className="mt-3 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700" role="status">
            Ready to import {pending.imported} apps{pending.skipped ? ` (${pending.skipped} rows skipped)` : ''}.
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => void doImport(false)}>Merge with existing</button>
              <button className="btn" onClick={() => void doImport(true)}>Replace all local metadata</button>
              <button className="btn" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
        {message && <p className="mt-2 text-sm" role="status">{message}</p>}
      </Card>

      <Card title="Custom security attributes" action={<span className="text-xs muted">{settings.features.customSecurityAttributes ? 'On' : 'Off'}</span>}>
        <p className="mb-3 text-sm muted">
          Optionally read metadata from Entra custom security attributes on enterprise apps. Turn on the feature under Data (it requests <code className="text-xs">{OPTIONAL_SCOPES.customSecurityAttributes}</code>; the signed-in user also needs the Attribute Assignment Reader role),
          then name the attribute set and attributes. Local edits take precedence over attribute values.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {CSA_FIELDS.map(([k, label]) => (
            <div key={k}>
              <label className="label" htmlFor={`csa-${k}`}>{label}</label>
              <input id={`csa-${k}`} className="input font-mono" value={csa[k]} maxLength={64} onChange={(e) => setCsa({ ...csa, [k]: e.target.value })} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button className="btn-primary" onClick={() => updateSettings({ csa })}>Save mapping</button>
          {settings.features.customSecurityAttributes && !csaConfigured(settings.csa) && <span className="text-xs text-amber-700 dark:text-amber-400">Feature is on but no attribute set or attribute is mapped.</span>}
          {dataset?.source === 'live' && settings.features.customSecurityAttributes && !dataset.csa && <span className="text-xs muted">Refresh the data to read attributes.</span>}
        </div>
      </Card>

      <Card title="Trend snapshots" action={<span className="text-xs muted">{liveSnaps} saved for this tenant</span>}>
        <p className="mb-3 text-sm muted">After each live collection, a dated summary (scores and counts only, no app details) can be saved in this browser so trend charts build up over time. Demo mode shows synthetic history.</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.saveSnapshots} onChange={(e) => updateSettings({ saveSnapshots: e.target.checked })} />
          Save a snapshot after each live collection
        </label>
        <button className="btn mt-3" onClick={() => { if (window.confirm('Delete all saved snapshots from this browser?')) void clearSnapshots(); }}>Delete all snapshots</button>
      </Card>

      <Card title="Drift baselines" action={<span className="text-xs muted">{baselines.filter((b) => b.source === 'live').length} saved for this tenant</span>}>
        <p className="mb-3 text-sm muted">
          A baseline records each app's credentials, permissions, owners, directory roles and risk band, so the Drift page can show what changed.
          One is saved automatically after each live collection (one per day, newest 12 kept). Baselines you save or import by hand are kept until you delete them.
          They stay in this browser and include app and owner names.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={settings.saveBaselines} onChange={(e) => updateSettings({ saveBaselines: e.target.checked })} />
          Save a baseline after each live collection
        </label>
        <button className="btn mt-3" onClick={() => { if (window.confirm('Delete all saved baselines (every tenant) from this browser?')) void clearBaselines(); }}>Delete all baselines</button>
      </Card>
    </>
  );
}
