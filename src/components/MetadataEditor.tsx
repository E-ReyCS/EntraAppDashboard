import { Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { fmtDate } from '../lib/dates';
import { textOrUnknown, triLabel } from '../lib/format';
import { useAppData } from '../store/AppData';
import { UNKNOWN, type AppMetadata, type Tri } from '../types';
import { Badge } from './Badge';

type TriStr = 'unknown' | 'yes' | 'no';
const toTriStr = (t: Tri): TriStr => (t === true ? 'yes' : t === false ? 'no' : 'unknown');
const fromTriStr = (s: TriStr): Tri => (s === 'yes' ? true : s === 'no' ? false : UNKNOWN);

interface Form {
  businessOwner: string;
  criticality: string;
  internetFacing: TriStr;
  documented: TriStr;
  ssoCapable: TriStr;
  lastReview: string;
  notes: string;
}

function toForm(m: AppMetadata): Form {
  return {
    businessOwner: m.businessOwner === UNKNOWN ? '' : m.businessOwner,
    criticality: m.criticality === UNKNOWN ? '' : m.criticality,
    internetFacing: toTriStr(m.internetFacing),
    documented: toTriStr(m.documented),
    ssoCapable: toTriStr(m.ssoCapable),
    lastReview: m.lastReview === UNKNOWN ? '' : m.lastReview.slice(0, 10),
    notes: m.notes ?? '',
  };
}

export function MetadataEditor({ appId, metadata }: { appId: string; metadata: AppMetadata }) {
  const { localMetadata, saveMetadata, storageError } = useAppData();
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasLocal = !!localMetadata[appId];
  const m = metadata;

  const save = async (rec: Partial<AppMetadata>) => {
    setError(null);
    try {
      await saveMetadata(appId, rec);
      setForm(null);
    } catch {
      setError('Could not save to browser storage.');
    }
  };

  if (!form) {
    return (
      <div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <Prop k="Business owner">{textOrUnknown(m.businessOwner)}</Prop>
          <Prop k="Business criticality">{m.criticality === UNKNOWN ? 'Unknown' : m.criticality[0]!.toUpperCase() + m.criticality.slice(1)}</Prop>
          <Prop k="Internet-facing">{triLabel(m.internetFacing)}</Prop>
          <Prop k="Documented">{triLabel(m.documented)}</Prop>
          <Prop k="SSO-capable">{triLabel(m.ssoCapable)}</Prop>
          <Prop k="Last review">{m.lastReview === UNKNOWN ? 'Unknown' : fmtDate(m.lastReview)}</Prop>
          {m.notes && <div className="col-span-2"><dt className="text-xs muted">Notes</dt><dd className="whitespace-pre-wrap">{m.notes}</dd></div>}
        </dl>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn" onClick={() => setForm(toForm(m))} disabled={!!storageError}>
            <Pencil className="size-4" aria-hidden /> Edit metadata
          </button>
          {hasLocal && <Badge>Edited in this browser</Badge>}
          {hasLocal && <button className="btn" onClick={() => void save({})}>Remove local edits</button>}
        </div>
        {storageError && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{storageError}</p>}
      </div>
    );
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const tri = (k: 'internetFacing' | 'documented' | 'ssoCapable', label: string) => (
    <Field label={label} id={`md-${k}`}>
      <select id={`md-${k}`} className="input" value={form[k]} onChange={(e) => set(k, e.target.value as TriStr)}>
        <option value="unknown">Unknown</option><option value="yes">Yes</option><option value="no">No</option>
      </select>
    </Field>
  );

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save({
          businessOwner: form.businessOwner.trim() || UNKNOWN,
          criticality: (form.criticality || UNKNOWN) as AppMetadata['criticality'],
          internetFacing: fromTriStr(form.internetFacing),
          documented: fromTriStr(form.documented),
          ssoCapable: fromTriStr(form.ssoCapable),
          lastReview: form.lastReview || UNKNOWN,
          notes: form.notes,
        });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Business owner" id="md-owner">
          <input id="md-owner" className="input" value={form.businessOwner} maxLength={200} placeholder="Unknown" onChange={(e) => set('businessOwner', e.target.value)} />
        </Field>
        <Field label="Business criticality" id="md-crit">
          <select id="md-crit" className="input" value={form.criticality} onChange={(e) => set('criticality', e.target.value)}>
            <option value="">Unknown</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option>
          </select>
        </Field>
        {tri('internetFacing', 'Internet-facing')}
        {tri('documented', 'Documented')}
        {tri('ssoCapable', 'SSO-capable')}
        <Field label="Last review" id="md-review">
          <input id="md-review" type="date" className="input" value={form.lastReview} onChange={(e) => set('lastReview', e.target.value)} />
        </Field>
        <div className="col-span-2">
          <Field label="Notes" id="md-notes">
            <textarea id="md-notes" className="input min-h-16" maxLength={2000} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
        </div>
      </div>
      <p className="text-xs muted">Saved in this browser only (IndexedDB). Choosing Unknown removes the local value; a value from Entra custom security attributes then shows again.</p>
      {error && <p className="text-xs text-red-700 dark:text-red-400" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary">Save</button>
        <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
      </div>
    </form>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      {children}
    </div>
  );
}

function Prop({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs muted">{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}
