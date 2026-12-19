/** Upcoming credential expiries, grouped by owner, and as calendar events. */
import type { CalEvent } from '../lib/ical';
import { portal } from '../lib/portal';
import { activeOwners } from './facts';
import type { CredentialRow } from './views';

export const NO_OWNER = '(no active owner)';

export interface OwnerExpiries {
  key: string;
  name: string;
  upn?: string;
  rows: CredentialRow[];
  next: string;
}

/** Credentials expiring in the next `horizon` days (not already expired), grouped under each active owner. */
export function expiryByOwner(rows: CredentialRow[], horizon: number): OwnerExpiries[] {
  const groups = new Map<string, OwnerExpiries>();
  for (const r of rows) {
    if (r.daysRemaining < 0 || r.daysRemaining > horizon) continue;
    const owners = activeOwners(r.app).filter((o) => o.kind !== 'servicePrincipal');
    const keys = owners.length ? owners.map((o) => ({ key: o.id, name: o.displayName, upn: o.userPrincipalName })) : [{ key: NO_OWNER, name: NO_OWNER, upn: undefined }];
    for (const k of keys) {
      const g = groups.get(k.key) ?? { ...k, rows: [], next: r.cred.end };
      g.rows.push(r);
      if (r.cred.end < g.next) g.next = r.cred.end;
      groups.set(k.key, g);
    }
  }
  for (const g of groups.values()) g.rows.sort((a, b) => a.cred.end.localeCompare(b.cred.end));
  return [...groups.values()].sort((a, b) => (a.key === NO_OWNER ? -1 : b.key === NO_OWNER ? 1 : a.next.localeCompare(b.next) || a.name.localeCompare(b.name)));
}

const KIND = { secret: 'Client secret', certificate: 'Certificate' } as const;

export function expiryEvents(rows: CredentialRow[], alarms = [14, 1]): CalEvent[] {
  return rows.map((r) => {
    const owners = activeOwners(r.app);
    const what = r.cred.usage === 'samlSigning' ? 'SAML signing certificate' : KIND[r.cred.kind];
    return {
      uid: `${r.cred.id}-${r.app.appId}@entra-app-dashboard`,
      date: r.cred.end,
      summary: `${what} expires: ${r.app.displayName}`,
      description: [
        `${what}${r.cred.displayName ? ` "${r.cred.displayName}"` : ''} on ${r.app.displayName} (${r.app.appId}) expires ${r.cred.end.slice(0, 10)}.`,
        `Owners: ${owners.map((o) => o.userPrincipalName ?? o.displayName).join(', ') || 'none'}`,
        r.recommendation,
      ].join('\n'),
      url: r.app.appObjectId ? portal.appCredentials(r.app.appId) : r.app.spId ? portal.enterpriseAppSso(r.app.spId, r.app.appId) : undefined,
      alarms,
    };
  });
}
