import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { NAV_ENTRIES, matchesPath, type NavGroup, type NavItem } from './nav';

const STORAGE_KEY = 'entra-dashboard.nav.openGroups.v1';

function groupFor(pathname: string): string | undefined {
  for (const e of NAV_ENTRIES) {
    if (e.kind === 'group' && e.group.items.some((i) => matchesPath(i.path, pathname))) return e.group.id;
  }
  return undefined;
}

function loadOpen(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch {
    // ignore unreadable state
  }
  return new Set();
}

/**
 * Sidebar navigation with accordion groups. The group holding the current page
 * opens whenever you navigate into it; other groups keep whatever state you left
 * them in (remembered in localStorage).
 */
export function SidebarNav({ onNavigate }: { onNavigate: () => void }) {
  const { pathname } = useLocation();
  const activeGroup = groupFor(pathname);
  const [open, setOpen] = useState<Set<string>>(() => {
    const s = loadOpen();
    if (activeGroup) s.add(activeGroup);
    return s;
  });

  // Navigating into a group (from a link, the drawer, a deep link) expands it.
  // Adjusted during render rather than in an effect, per React's guidance.
  const [seenGroup, setSeenGroup] = useState(activeGroup);
  if (activeGroup !== seenGroup) {
    setSeenGroup(activeGroup);
    if (activeGroup && !open.has(activeGroup)) setOpen(new Set(open).add(activeGroup));
  }

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...open]));
    } catch {
      // storage full or blocked: state just won't persist
    }
  }, [open]);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <nav aria-label="Sections" className="p-2">
      <ul className="space-y-0.5">
        {NAV_ENTRIES.map((e) =>
          e.kind === 'link' ? (
            <li key={e.item.id}>
              <ItemLink item={e.item} onNavigate={onNavigate} />
            </li>
          ) : (
            <li key={e.group.id}>
              <Group
                group={e.group}
                open={open.has(e.group.id)}
                containsActive={activeGroup === e.group.id}
                onToggle={() => toggle(e.group.id)}
                onNavigate={onNavigate}
              />
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}

function Group({
  group,
  open,
  containsActive,
  onToggle,
  onNavigate,
}: {
  group: NavGroup;
  open: boolean;
  containsActive: boolean;
  onToggle: () => void;
  onNavigate: () => void;
}) {
  const panelId = `nav-group-${group.id}`;
  const Icon = group.icon;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className={clsx(
          'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm',
          containsActive && !open
            ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300'
            : 'font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
        )}
      >
        <Icon className="size-4" aria-hidden />
        <span className="flex-1">{group.label}</span>
        <ChevronRight className={clsx('size-4 text-slate-400 transition-transform', open && 'rotate-90')} aria-hidden />
      </button>
      <ul id={panelId} hidden={!open} className="mt-0.5 space-y-0.5 border-l border-slate-200 pl-2 ml-5 dark:border-slate-700">
        {group.items.map((i) => (
          <li key={i.id}>
            <ItemLink item={i} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
    </>
  );
}

function ItemLink({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  return (
    <NavLink
      to={item.path}
      end={item.path === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        clsx(
          'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm',
          isActive
            ? 'bg-blue-50 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300'
            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
        )
      }
    >
      <item.icon className="size-4" aria-hidden />
      <span className="flex-1">{item.label}</span>
    </NavLink>
  );
}
