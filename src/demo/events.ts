import { addDays } from '../lib/dates';
import type { AppRecord, AuditEvent, AuditKind, ProvisioningEventRec } from '../types';
import { createRng } from './rng';

const ACTIVITIES: Record<Exclude<AuditKind, 'other'>, string[]> = {
  newApp: ['Add application', 'Add service principal'],
  consent: ['Consent to application', 'Add delegated permission grant', 'Add app role assignment to service principal'],
  owner: ['Add owner to application', 'Remove owner from application', 'Add owner to service principal'],
  credential: ['Update application – Certificates and secrets management', 'Add service principal credentials'],
};
const ADMINS = ['admin.one@example.test', 'iam.ops@example.test', 'app.team@example.test', 'service-desk@example.test'];
const ERRORS = [
  'The target system rejected the request: duplicate userName.',
  'Invalid credentials for the SCIM endpoint (HTTP 401).',
  'Required attribute "emails" is missing on the source user.',
  'The SCIM endpoint timed out.',
];
const IDENTITIES = ['user0412', 'user1189', 'user0057', 'user2231', 'user0904', 'user1766'];

/** Synthetic audit and provisioning events for demo mode. */
export function demoEvents(apps: AppRecord[], now: Date, seed = 4242): { audits: AuditEvent[]; provisioning: ProvisioningEventRec[] } {
  const rng = createRng(seed);
  const candidates = apps.filter((a) => a.appType !== 'microsoft');
  const audits: AuditEvent[] = [];
  for (let i = 0; i < 40; i++) {
    const app = rng.pick(candidates);
    const kind = rng.pick(['newApp', 'consent', 'consent', 'owner', 'credential', 'credential'] as const);
    audits.push({
      id: `audit-${i}`,
      time: addDays(now, -rng.next() * 30).toISOString(),
      activity: rng.pick(ACTIVITIES[kind]),
      kind,
      targetName: app.displayName,
      targetId: app.spId,
      initiatedBy: rng.pick(ADMINS),
      result: rng.chance(0.95) ? 'success' : 'failure',
    });
  }
  const provisioning: ProvisioningEventRec[] = [];
  let n = 0;
  for (const app of apps) {
    // Cap per app so the list stays readable; the app record keeps the full count.
    const count = Math.min(app.provisioning?.failures7d ?? 0, 12);
    for (let k = 0; k < count; k++) {
      provisioning.push({
        id: `prov-${n++}`,
        time: addDays(now, -rng.next() * 7).toISOString(),
        spId: app.spId,
        appName: app.displayName,
        action: rng.pick(['create', 'update', 'update', 'delete']),
        status: 'failure',
        error: rng.pick(ERRORS),
        identity: rng.pick(IDENTITIES),
      });
    }
  }
  const byTime = (a: { time: string }, b: { time: string }) => b.time.localeCompare(a.time);
  return { audits: audits.sort(byTime), provisioning: provisioning.sort(byTime) };
}
