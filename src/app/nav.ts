import {
  AlertTriangle, Bot, Scissors, Cpu, GitCompare, Route as RouteIcon, Siren, Boxes, Building2, Clock, FileBarChart, Gauge, KeyRound, LayoutGrid, LogIn, RefreshCcw,
  Rocket, Settings as SettingsIcon, ShieldAlert, Sparkles, Users,
  type LucideIcon,
} from 'lucide-react';
import type { SectionId } from '../types';

export interface NavItem {
  id: SectionId;
  path: string;
  label: string;
  icon: LucideIcon;
}

const ITEMS = new Map<SectionId, NavItem>(
  ([
    { id: 'overview', path: '/', label: 'Overview', icon: Gauge },
    { id: 'inventory', path: '/inventory', label: 'Inventory', icon: LayoutGrid },
    { id: 'permissions', path: '/permissions', label: 'Permissions Risk', icon: AlertTriangle },
    { id: 'rightSizing', path: '/right-sizing', label: 'Right-sizing', icon: Scissors },
    { id: 'escalation', path: '/escalation', label: 'Escalation Paths', icon: RouteIcon },
    { id: 'credentials', path: '/credentials', label: 'Credentials & Expiry', icon: KeyRound },
    { id: 'sso', path: '/sso', label: 'SSO Health', icon: LogIn },
    { id: 'workloadCa', path: '/workload-ca', label: 'Workload Identity CA', icon: Cpu },
    { id: 'provisioning', path: '/provisioning', label: 'Provisioning (SCIM)', icon: RefreshCcw },
    { id: 'stale', path: '/stale', label: 'Stale Apps & Cleanup', icon: Clock },
    { id: 'drift', path: '/drift', label: 'Drift since baseline', icon: GitCompare },
    { id: 'ownership', path: '/ownership', label: 'Ownership & Governance', icon: Users },
    { id: 'vendors', path: '/vendors', label: 'Third-Party / Vendors', icon: Building2 },
    { id: 'modernization', path: '/modernization', label: 'Modernization', icon: Rocket },
    { id: 'agents', path: '/agents', label: 'AI Agents: Blast Radius', icon: Bot },
    { id: 'incident', path: '/incident', label: 'Incident Response', icon: Siren },
    { id: 'reports', path: '/reports', label: 'Reports', icon: FileBarChart },
    { id: 'settings', path: '/settings', label: 'Settings', icon: SettingsIcon },
  ] satisfies NavItem[]).map((n) => [n.id, n] as const),
);

export interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

/** A sidebar entry: a plain link, or a collapsible group of links. */
export type NavEntry = { kind: 'link'; item: NavItem } | { kind: 'group'; group: NavGroup };

function item(id: SectionId): NavItem {
  const n = ITEMS.get(id);
  if (!n) throw new Error(`No nav item for section ${id}`);
  return n;
}

const link = (id: SectionId): NavEntry => ({ kind: 'link', item: item(id) });
const group = (id: string, label: string, icon: LucideIcon, ids: SectionId[]): NavEntry => ({
  kind: 'group',
  group: { id, label, icon, items: ids.map(item) },
});

export const NAV_ENTRIES: NavEntry[] = [
  link('overview'),
  link('inventory'),
  group('permissions', 'Permissions', ShieldAlert, ['permissions', 'rightSizing', 'escalation']),
  group('access', 'Credentials & Access', KeyRound, ['credentials', 'sso', 'workloadCa', 'provisioning']),
  group('hygiene', 'Hygiene', Sparkles, ['stale', 'drift', 'ownership', 'vendors', 'modernization']),
  link('agents'),
  link('incident'),
  link('reports'),
  link('settings'),
];

/** Flat list of every page, in sidebar order. */
export const NAV: NavItem[] = NAV_ENTRIES.flatMap((e) => (e.kind === 'link' ? [e.item] : e.group.items));

/** True when `pathname` is the page at `path` (or a sub-page of it). */
export function matchesPath(path: string, pathname: string): boolean {
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(path + '/');
}

export const APP_ICON = Boxes;
