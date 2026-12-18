import { Download, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { parseOverrides } from '../../agents/overrides';
import { AGENT_API_SCOPES, OPTIONAL_SCOPES } from '../../config/scopes';
import { downloadText, fileStamp } from '../../lib/download';
import { useAppData } from '../../store/AppData';

const SAMPLE_URL = 'https://github.com/E-ReyCS/EntraAppDashboard/blob/main/docs/agent-overrides.sample.json';

export function AgentSettings({ Card }: { Card: (p: { title: string; children: ReactNode; action?: ReactNode }) => ReactNode }) {
  const { settings, updateSettings, agentOverrides, saveAgentOverrides, agentOverridesUnmatched, storageError } = useAppData();
  const a = settings.agents;
  const set = (patch: Partial<typeof a>) => updateSettings({ agents: { ...a, ...patch } });
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);

  const onFile = async (f: File | undefined) => {
    setMessage(null);
    if (!f) return;
    try {
      const parsed = parseOverrides(await f.text());
      await saveAgentOverrides(parsed);
      setMessage(`Imported overrides for ${parsed.agents.length} agents. Entries with a principalId are looked up on the next refresh.`);
    } catch (e) {
      setMessage(e instanceof Error ? `Could not import: ${e.message}` : 'Could not import the file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const box = (checked: boolean, onChange: (v: boolean) => void, label: ReactNode, disabled = false) => (
    <label className={`mt-1 flex items-start gap-2 ${disabled ? 'opacity-50' : ''}`}>
      <input type="checkbox" className="mt-1" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  return (
    <Card title="AI agents (blast radius)" action={<span className="text-xs muted">{a.enabled ? 'On' : 'Off'}</span>}>
      <p className="mb-2 text-sm muted">
        Reads AI agents and what they can reach. Read-only and delegated: each source adds a delegated permission to the app registration, which needs admin consent.
        After changing these, sign out and in again so the new consent is requested, then refresh.
      </p>
      <div className="text-sm">
        {box(a.enabled, (v) => set({ enabled: v }), <>Collect AI agents <code className="text-xs">{OPTIONAL_SCOPES.agentIdentities}</code> (Graph)</>)}
        <div className="ml-6">
          {box(a.copilotStudio, (v) => set({ copilotStudio: v }), <>Copilot Studio <code className="text-xs">{AGENT_API_SCOPES.powerPlatform}</code></>, !a.enabled)}
          {box(a.foundry, (v) => set({ foundry: v }), <>Foundry <code className="text-xs">{AGENT_API_SCOPES.foundry}</code> and <code className="text-xs">{AGENT_API_SCOPES.arm}</code></>, !a.enabled)}
          {box(a.azure, (v) => set({ azure: v }), <>Azure roles and Key Vault access <code className="text-xs">{AGENT_API_SCOPES.arm}</code></>, !a.enabled)}
        </div>
      </div>

      <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="label">Agent overrides</div>
        <p className="mb-2 text-sm muted">
          Record what the APIs can't see: an MCP server's backing credential, a known owner, extra reach, an exception note.
          Stored only in this browser. <a className="text-blue-700 underline dark:text-blue-400" href={SAMPLE_URL} target="_blank" rel="noopener noreferrer">Sample file</a>.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={!!storageError} onClick={() => fileRef.current?.click()}><Upload className="size-4" aria-hidden /> Import overrides…</button>
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" aria-label="Agent overrides file" onChange={(e) => void onFile(e.target.files?.[0])} />
          <button className="btn" disabled={!agentOverrides} onClick={() => downloadText(fileStamp('agent-overrides', 'json'), JSON.stringify(agentOverrides, null, 2), 'application/json')}><Download className="size-4" aria-hidden /> Export</button>
          <button className="btn" disabled={!agentOverrides} onClick={() => { if (window.confirm('Delete agent overrides from this browser?')) void saveAgentOverrides(null).then(() => setMessage('Agent overrides cleared.')); }}>Clear</button>
          <span className="self-center text-xs muted">{agentOverrides ? `${agentOverrides.agents.length} entries loaded` : 'None loaded'}</span>
        </div>
        {agentOverridesUnmatched.length > 0 && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Not matched to any agent in the current data: {agentOverridesUnmatched.join(', ')}</p>}
        {message && <p className="mt-2 text-sm" role="status">{message}</p>}
      </div>
    </Card>
  );
}
