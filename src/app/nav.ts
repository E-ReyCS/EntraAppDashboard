import {
  AlertTriangle, Boxes, Building2, Clock, FileBarChart, Gauge, KeyRound, LayoutGrid, LogIn, RefreshCcw,
  Rocket, Settings as SettingsIcon, Users,
  type LucideIcon,
} from 'lucide-react';
import type { SectionId } from '../types';

export interface NavItem {
  id: SectionId;
  path: string;
  label: string;
  icon: LucideIcon;
  phase?: number; // phase that fills the section in; undefined = available now
}

export const NAV: NavItem[] = [
  { id: 'overview', path: '/', label: 'Overview', icon: Gauge },
  { id: 'inventory', path: '/inventory', label: 'Inventory', icon: LayoutGrid },
  { id: 'permissions', path: '/permissions', label: 'Permissions Risk', icon: AlertTriangle, phase: 2 },
  { id: 'credentials', path: '/credentials', label: 'Credentials', icon: KeyRound, phase: 2 },
  { id: 'sso', path: '/sso', label: 'SSO Health', icon: LogIn, phase: 4 },
  { id: 'provisioning', path: '/provisioning', label: 'Provisioning (SCIM)', icon: RefreshCcw, phase: 4 },
  { id: 'stale', path: '/stale', label: 'Stale Apps', icon: Clock, phase: 2 },
  { id: 'ownership', path: '/ownership', label: 'Ownership & Governance', icon: Users, phase: 2 },
  { id: 'vendors', path: '/vendors', label: 'Third-Party / Vendors', icon: Building2, phase: 4 },
  { id: 'modernization', path: '/modernization', label: 'Modernization', icon: Rocket, phase: 4 },
  { id: 'reports', path: '/reports', label: 'Reports', icon: FileBarChart, phase: 5 },
  { id: 'settings', path: '/settings', label: 'Settings', icon: SettingsIcon },
];

export const APP_ICON = Boxes;
