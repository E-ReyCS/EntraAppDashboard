import clsx from 'clsx';
import type { ReactNode } from 'react';
import { BAND_CLASS, BAND_LABEL, NEUTRAL_CLASS, TIER_CLASS, TIER_LABEL } from '../lib/format';
import type { Band, PermTier } from '../types';

export function Badge({ className, children, title }: { className?: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={clsx('inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium', className ?? NEUTRAL_CLASS)}>
      {children}
    </span>
  );
}

export function BandBadge({ band, score }: { band: Band; score?: number }) {
  return <Badge className={BAND_CLASS[band]}>{score !== undefined ? `${score} · ` : ''}{BAND_LABEL[band]}</Badge>;
}

export function TierBadge({ tier }: { tier: PermTier | null }) {
  if (!tier) return <Badge>None</Badge>;
  return <Badge className={TIER_CLASS[tier]}>{TIER_LABEL[tier]}</Badge>;
}

export function UnknownBadge() {
  return <Badge className="bg-slate-100 italic text-slate-600 dark:bg-slate-800 dark:text-slate-300">Unknown</Badge>;
}

export function TypeBadge({ type }: { type: 'application' | 'delegated' }) {
  return type === 'application'
    ? <Badge className="bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300" title="Works tenant-wide with nobody signed in">Application</Badge>
    : <Badge className="bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300" title="Acts as the signed-in user">Delegated</Badge>;
}
