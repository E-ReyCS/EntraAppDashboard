import type { NavItem } from '../app/nav';

export function Placeholder({ item }: { item: NavItem }) {
  return (
    <div>
      <h1 className="text-xl font-semibold">{item.label}</h1>
      <div className="card mt-4 text-sm muted">This section is built in phase {item.phase}.</div>
    </div>
  );
}
