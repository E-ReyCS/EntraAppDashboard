import { ArrowRight } from 'lucide-react';
import { Badge } from '../../components/Badge';
import { EDGE_LABEL, kindLabel, type PathPrincipal, type TakeoverPath } from '../../escalation/paths';
import { useAppData } from '../../store/AppData';

function Who({ p }: { p: PathPrincipal }) {
  const { openApp } = useAppData();
  const gone = p.deleted || p.enabled === false;
  const label = (
    <>
      <span className={gone ? 'line-through' : undefined}>{p.name}</span>
      <span className="ml-1 text-xs font-normal muted">{kindLabel(p.kind)}{gone ? ', disabled' : ''}</span>
    </>
  );
  return p.appId
    ? <button className="font-medium text-blue-600 hover:underline dark:text-blue-400" onClick={() => openApp(p.appId!)}>{label}</button>
    : <span className="font-medium" title={p.upn}>{label}</span>;
}

/** One takeover path as a readable chain: who → how → app → how → target. */
export function PathView({ path, adminIds }: { path: TakeoverPath; adminIds?: Set<string> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
      <Who p={path.origin} />
      {path.origin.kind === 'user' && adminIds?.has(path.origin.id) && <Badge>admin</Badge>}
      {path.steps.map((s, i) => (
        <span key={i} className="contents">
          <ArrowRight className="size-3.5 shrink-0 muted" aria-hidden />
          <span className="text-xs muted">
            {EDGE_LABEL[s.via]}
            {s.detail && <> ({s.detail})</>}
            {s.indirect && <> after one extra step</>}
          </span>
          <ArrowRight className="size-3.5 shrink-0 muted" aria-hidden />
          {i < path.steps.length - 1
            ? <Who p={path.steps[i + 1]!.from} />
            : <span className="font-medium">{s.toName}</span>}
        </span>
      ))}
    </div>
  );
}
