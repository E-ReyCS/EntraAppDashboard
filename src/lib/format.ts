import { UNKNOWN, type AppType, type Band, type PermTier, type SsoMode, type Tri } from '../types';

export const APP_TYPE_LABEL: Record<AppType, string> = {
  microsoft: 'Microsoft first-party',
  internal: 'Your org',
  thirdParty: 'Third-party',
};

export const SSO_LABEL: Record<Exclude<SsoMode, typeof UNKNOWN>, string> = {
  saml: 'SAML',
  oidc: 'OIDC',
  password: 'Password',
  linked: 'Linked',
  notSupported: 'n/a (no users)',
  none: 'None',
};

export function ssoLabel(m: SsoMode): string {
  return m === UNKNOWN ? 'Unknown' : SSO_LABEL[m];
}

export function triLabel(v: Tri, yes = 'Yes', no = 'No'): string {
  return v === UNKNOWN ? 'Unknown' : v ? yes : no;
}

export function textOrUnknown(v: string | typeof UNKNOWN | undefined | null): string {
  return v === UNKNOWN || v === undefined || v === null || v === '' ? 'Unknown' : v;
}

export const BAND_LABEL: Record<Band, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };

export const TIER_LABEL: Record<PermTier, string> = { critical: 'Critical', high: 'High', sensitive: 'Sensitive', other: 'Other' };

export const BAND_CLASS: Record<Band, string> = {
  low: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  medium: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300',
  high: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300',
  critical: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
};

export const TIER_CLASS: Record<PermTier, string> = {
  critical: BAND_CLASS.critical,
  high: BAND_CLASS.high,
  sensitive: BAND_CLASS.medium,
  other: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export const NEUTRAL_CLASS = 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
