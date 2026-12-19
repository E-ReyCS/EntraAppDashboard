import {
  AlertTriangle, Bot, Scissors, Cpu, GitCompare, Route as RouteIcon, Siren, Boxes, Building2, Clock, FileBarChart, Gauge, KeyRound, LayoutGrid, LogIn, RefreshCcw,
  Rocket, Settings as SettingsIcon, Users,
  type LucideIcon,
} from 'lucide-react';
import type { SectionId } from '../types';

export interface NavItem {
  id: SectionId;
  path: string;
  label: string;
  icon: LucideIcon;
}

export const NAV: NavItem[] = [
  { id: 'overview', path: '/', label: 'Overview', icon: Gauge },
  { id: 'drift', path: '/drift', label: 'Drift since baseline', icon: GitCompare },
  { id: 'inventory', path: '/inventory', label: 'Inventory', icon: LayoutGrid },
  { id: 'permissions', path: '/permissions', label: 'Permissions Risk', icon: AlertTriangle },
  { id: 'rightSizing', path: '/right-sizing', label: 'Permission Right-sizing', icon: Scissors },
  { id: 'escalation', path: '/escalation', label: 'Escalation Paths', icon: RouteIcon },
  { id: 'credentials', path: '/credentials', label: 'Credentials', icon: KeyRound },
  { id: 'sso', path: '/sso', label: 'SSO Health', icon: LogIn },
  { id: 'workloadCa', path: '/workload-ca', label: 'Workload Identity CA', icon: Cpu },
  { id: 'agents', path: '/agents', label: 'AI Agents: Blast Radius', icon: Bot },
  { id: 'provisioning', path: '/provisioning', label: 'Provisioning (SCIM)', icon: RefreshCcw },
  { id: 'stale', path: '/stale', label: 'Stale Apps & Cleanup', icon: Clock },
  { id: 'ownership', path: '/ownership', label: 'Ownership & Governance', icon: Users },
  { id: 'vendors', path: '/vendors', label: 'Third-Party / Vendors', icon: Building2 },
  { id: 'modernization', path: '/modernization', label: 'Modernization', icon: Rocket },
  { id: 'incident', path: '/incident', label: 'Incident Response', icon: Siren },
  { id: 'reports', path: '/reports', label: 'Reports', icon: FileBarChart },
  { id: 'settings', path: '/settings', label: 'Settings', icon: SettingsIcon },
];

export const APP_ICON = Boxes;
