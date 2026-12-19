import { MS_GRAPH_APP_ID } from '../config/defaults';
import { addDays } from '../lib/dates';
import {
  UNKNOWN,
  type AppMetadata,
  type AppRecord,
  type AppType,
  type Credential,
  type Criticality,
  type Dataset,
  type Owner,
  type PermissionGrant,
} from '../types';
import { demoAgents } from './agents';
import { demoEscalation } from './escalation';
import { demoEvents } from './events';
import { demoConsentsAndCa } from './workload';
import { createRng, type Rng } from './rng';

/**
 * Synthetic demo tenant: ~150 made-up apps covering every finding type.
 * All names are invented. Dates are relative to `now` so the data stays fresh.
 */

const PREFIX = ['Aster', 'Bramble', 'Cobalt', 'Driftwood', 'Ember', 'Fennel', 'Granite', 'Harbor', 'Indigo', 'Juniper',
  'Kestrel', 'Lumen', 'Marlow', 'Nettle', 'Onyx', 'Pallas', 'Quarry', 'Rook', 'Saffron', 'Tamarind', 'Umber', 'Vesper',
  'Willow', 'Yarrow', 'Zephyr', 'Alder', 'Basalt', 'Cinder', 'Dune', 'Fjord'];
const PRODUCT = ['HR Portal', 'Payroll', 'Expense Hub', 'Wiki', 'Ticketing', 'CRM', 'Ledger', 'Asset Tracker',
  'Learning', 'Recruiting', 'Travel Desk', 'Contracts', 'Inventory', 'Analytics', 'Status Page', 'Dev Portal',
  'Signage', 'Visitor Log', 'Forms', 'Survey', 'Backup Agent', 'Mail Relay', 'Sync Service', 'Reporting Job',
  'Badge System', 'Design Studio', 'Chat Bridge', 'Data Export', 'Compliance Scanner', 'Scheduler'];
const VENDOR = ['Quillmark Software', 'Tidewater Labs', 'Brightpine Systems', 'Copperleaf Cloud', 'Northgale Apps',
  'Silverbirch Inc.', 'Moonrake Digital', 'Redfern Analytics', 'Glasswing Tools', 'Oakhollow SaaS',
  'Pebblestone Data', 'Starling Works'];
const FIRST = ['Avery', 'Jordan', 'Riley', 'Morgan', 'Casey', 'Quinn', 'Rowan', 'Sage', 'Emerson', 'Harper', 'Reese',
  'Skyler', 'Dakota', 'Finley', 'Kendall', 'Logan', 'Parker', 'Taylor', 'Hayden', 'Jamie'];
const LAST = ['Ashby', 'Brennan', 'Calloway', 'Delacroix', 'Ellison', 'Fairbanks', 'Garrity', 'Holloway', 'Iverson',
  'Jessup', 'Kincaid', 'Lockhart', 'Merriweather', 'Northcott', 'Okafor', 'Pemberton', 'Quintero', 'Rasmussen'];
const MS_SERVICES = ['Platform Mail Service', 'Platform Files Service', 'Platform Teams Service', 'Platform Search',
  'Platform Device Management', 'Platform Identity Protection', 'Platform Audit Service', 'Platform Calendar',
  'Platform Forms', 'Platform Planner', 'Platform Whiteboard', 'Platform Video', 'Platform Notes',
  'Platform Bookings', 'Platform Analytics', 'Platform Compliance', 'Platform Defender Sync', 'Platform Power Flows',
  'Platform Lists', 'Platform To Do'];

const RES = {
  graph: { id: MS_GRAPH_APP_ID, name: 'Microsoft Graph' },
  exo: { id: '00000002-0000-0ff1-ce00-000000000000', name: 'Office 365 Exchange Online' },
  spo: { id: '00000003-0000-0ff1-ce00-000000000000', name: 'Office 365 SharePoint Online' },
};

const CRITICAL_PERMS = ['Directory.ReadWrite.All', 'RoleManagement.ReadWrite.Directory', 'AppRoleAssignment.ReadWrite.All',
  'Application.ReadWrite.All', 'User.ReadWrite.All', 'Group.ReadWrite.All', 'Policy.ReadWrite.ConditionalAccess'];
const HIGH_PERMS = ['Mail.ReadWrite', 'Mail.Send', 'Files.ReadWrite.All', 'Sites.ReadWrite.All', 'Sites.FullControl.All'];
const SENSITIVE_PERMS = ['Mail.Read', 'Files.Read.All', 'Sites.Read.All', 'Calendars.Read', 'User.Read.All',
  'Directory.Read.All', 'AuditLog.Read.All'];
const LOW_PERMS = ['User.Read', 'openid', 'profile', 'email', 'offline_access', 'Group.Read.All'];

/** Stable fake tenant id per vendor, so a vendor's apps group together. */
function vendorTenant(vendor: string): string {
  return `5e0d0000-0000-4000-8000-${String(VENDOR.indexOf(vendor)).padStart(12, '0')}`;
}

const OUR_TENANT = '11111111-2222-4333-8444-555555555555';
const MS_TENANT = 'f8cdef31-a31e-4b4a-93e4-5f571e91255a';

type Archetype = 'lobSaml' | 'lobOidc' | 'daemon' | 'saasVerified' | 'saasUnverified' | 'legacyPassword'
  | 'scim' | 'abandoned' | 'microsoft' | 'privileged';

const PLAN: [Archetype, number][] = [
  ['microsoft', 20], ['lobSaml', 22], ['lobOidc', 22], ['daemon', 18], ['saasVerified', 22],
  ['saasUnverified', 12], ['legacyPassword', 10], ['scim', 8], ['abandoned', 12], ['privileged', 4],
];

function person(rng: Rng, enabled: boolean | 'deleted' = true): Owner {
  const f = rng.pick(FIRST), l = rng.pick(LAST);
  return {
    id: rng.uuid(),
    displayName: `${f} ${l}`,
    userPrincipalName: `${f}.${l}@example.test`.toLowerCase(),
    enabled: enabled === 'deleted' ? false : enabled,
    deleted: enabled === 'deleted' ? true : undefined,
  };
}

function owners(rng: Rng, profile: 'good' | 'single' | 'none' | 'departed'): Owner[] {
  if (profile === 'none') return [];
  if (profile === 'single') return [person(rng)];
  if (profile === 'departed') return rng.chance(0.5) ? [person(rng, false)] : [person(rng), person(rng, 'deleted')];
  return [person(rng), person(rng)];
}

function cred(rng: Rng, appId: string, now: Date, kind: 'certificate' | 'secret', usage: Credential['usage'],
  endInDays: number, lifetimeDays: number, source: 'sp' | 'app'): Credential {
  const end = addDays(now, endInDays);
  const start = addDays(end, -lifetimeDays);
  return {
    id: rng.uuid(), appId, source, kind, usage,
    displayName: kind === 'certificate' ? (usage === 'samlSigning' ? 'SAML signing' : 'Client cert') : 'Client secret',
    thumbprint: kind === 'certificate' ? rng.uuid().replace(/-/g, '').toUpperCase().slice(0, 40) : undefined,
    start: start.toISOString(), end: end.toISOString(), isActiveSigningCert: false,
  };
}

/** Days until expiry, weighted to produce every credential state. */
function expiryDays(rng: Rng): number {
  const r = rng.next();
  if (r < 0.12) return -rng.int(1, 400); // expired
  if (r < 0.22) return rng.int(0, 29); // < 30d
  if (r < 0.34) return rng.int(30, 89); // < 90d
  return rng.int(90, 700);
}

function grant(res: { id: string; name: string }, value: string, type: PermissionGrant['type'],
  consent: PermissionGrant['consent'], userConsentCount?: number): PermissionGrant {
  return { resourceAppId: res.id, resourceName: res.name, value, type, consent, userConsentCount };
}

function meta(rng: Rng, now: Date, quality: 'good' | 'partial' | 'none', ssoCapable: boolean | 'unknown' = true): AppMetadata {
  if (quality === 'none') {
    return { businessOwner: UNKNOWN, criticality: UNKNOWN, internetFacing: UNKNOWN, documented: UNKNOWN,
      ssoCapable: ssoCapable === 'unknown' ? UNKNOWN : ssoCapable, lastReview: UNKNOWN };
  }
  const known = (p: number) => quality === 'good' || rng.chance(p);
  return {
    businessOwner: known(0.5) ? `${rng.pick(FIRST)} ${rng.pick(LAST)}` : UNKNOWN,
    criticality: known(0.6) ? rng.pick<Criticality>(['low', 'medium', 'high', 'critical']) : UNKNOWN,
    internetFacing: known(0.5) ? rng.chance(0.4) : UNKNOWN,
    documented: known(0.5) ? rng.chance(0.6) : UNKNOWN,
    ssoCapable: ssoCapable === 'unknown' ? UNKNOWN : ssoCapable,
    lastReview: known(0.5) ? addDays(now, -rng.int(10, quality === 'good' ? 330 : 700)).toISOString() : UNKNOWN,
  };
}

function lastSignIn(rng: Rng, now: Date, profile: 'active' | 'mixed' | 'stale'): string | null {
  if (profile === 'active') return addDays(now, -rng.int(0, 20)).toISOString();
  if (profile === 'stale') return rng.chance(0.25) ? null : addDays(now, -rng.int(95, 600)).toISOString();
  const r = rng.next();
  if (r < 0.7) return addDays(now, -rng.int(0, 29)).toISOString();
  if (r < 0.8) return addDays(now, -rng.int(30, 59)).toISOString();
  if (r < 0.9) return addDays(now, -rng.int(60, 89)).toISOString();
  return addDays(now, -rng.int(90, 400)).toISOString();
}

export function generateDemoApps(seed = 20261217, now = new Date()): AppRecord[] {
  const rng = createRng(seed);
  const apps: AppRecord[] = [];
  const usedNames = new Set<string>();
  const uniqueName = (make: () => string) => {
    for (let i = 0; i < 50; i++) {
      const n = make();
      if (!usedNames.has(n)) { usedNames.add(n); return n; }
    }
    const n = `${make()} ${usedNames.size}`;
    usedNames.add(n);
    return n;
  };

  for (const [arch, count] of PLAN) {
    for (let i = 0; i < count; i++) apps.push(makeApp(rng, arch, now, i, uniqueName));
  }
  return apps;
}

function makeApp(rng: Rng, arch: Archetype, now: Date, i: number, uniqueName: (f: () => string) => string): AppRecord {
  const appId = rng.uuid();
  const spId = rng.uuid();
  const internal = ['lobSaml', 'lobOidc', 'daemon', 'legacyPassword', 'abandoned', 'privileged'].includes(arch);
  const appType: AppType = arch === 'microsoft' ? 'microsoft' : internal ? 'internal' : 'thirdParty';
  const vendor = rng.pick(VENDOR);
  const displayName = arch === 'microsoft'
    ? (MS_SERVICES[i] ?? `Platform Service ${i}`)
    : uniqueName(() => internal ? `${rng.pick(PREFIX)} ${rng.pick(PRODUCT)}` : `${vendor.split(' ')[0]} ${rng.pick(PRODUCT)}`);

  const base: AppRecord = {
    appId, spId,
    appObjectId: internal ? rng.uuid() : undefined,
    displayName,
    publisherName: arch === 'microsoft' ? 'Microsoft Services' : internal ? 'Demo Org' : vendor,
    verifiedPublisher: arch === 'microsoft' || arch === 'saasVerified' || (internal && rng.chance(0.3)),
    appOwnerOrganizationId: arch === 'microsoft' ? MS_TENANT : internal ? OUR_TENANT : vendorTenant(vendor),
    appType,
    signInAudience: internal ? (rng.chance(0.85) ? 'AzureADMyOrg' : 'AzureADMultipleOrgs') : 'AzureADMultipleOrgs',
    accountEnabled: true,
    createdDateTime: addDays(now, -rng.int(60, 2400)).toISOString(),
    ssoMode: 'oidc',
    assignmentRequired: rng.chance(0.5),
    assignedPrincipals: rng.int(1, 400),
    interactive: true,
    activeUsers: rng.int(5, 900),
    credentials: [],
    permissions: [],
    directoryRoles: [],
    technicalOwners: { sp: [], app: [] },
    ca: { included: true, excluded: false, mfaEnforced: rng.chance(0.75), policyIds: ['ca-001'] },
    lastSignIn: lastSignIn(rng, now, 'mixed'),
    metadata: meta(rng, now, rng.pick(['good', 'partial', 'partial', 'none'] as const)),
  };
  const caGap = () => {
    const r = rng.next();
    if (r < 0.12) base.ca = { included: false, excluded: false, mfaEnforced: false, policyIds: [] };
    else if (r < 0.18) base.ca = { included: true, excluded: true, mfaEnforced: false, policyIds: ['ca-002'] };
  };

  switch (arch) {
    case 'microsoft': {
      base.technicalOwners = { sp: [], app: [] };
      base.assignmentRequired = false;
      base.assignedPrincipals = 0;
      base.ssoMode = 'oidc';
      base.metadata = meta(rng, now, 'none');
      base.lastSignIn = rng.chance(0.85) ? addDays(now, -rng.int(0, 10)).toISOString() : addDays(now, -rng.int(100, 300)).toISOString();
      if (rng.chance(0.5)) base.permissions = [grant(RES.graph, rng.pick(SENSITIVE_PERMS), 'delegated', 'admin')];
      break;
    }
    case 'lobSaml': {
      base.ssoMode = 'saml';
      base.assignmentRequired = rng.chance(0.75);
      const own = owners(rng, rng.pick(['good', 'good', 'single', 'none', 'departed'] as const));
      base.technicalOwners = { sp: own, app: rng.chance(0.5) ? own.slice(0, 1) : [] };
      const signing = cred(rng, appId, now, 'certificate', 'samlSigning', expiryDays(rng), 1095, 'sp');
      signing.isActiveSigningCert = true;
      base.preferredTokenSigningKeyThumbprint = signing.thumbprint;
      base.credentials = [signing];
      if (rng.chance(0.3)) base.credentials.push(cred(rng, appId, now, 'certificate', 'samlSigning', rng.int(200, 1000), 1095, 'sp'));
      base.permissions = [grant(RES.graph, 'User.Read', 'delegated', 'admin')];
      base.metadata.ssoCapable = true;
      caGap();
      break;
    }
    case 'lobOidc': {
      base.ssoMode = 'oidc';
      const own = owners(rng, rng.pick(['good', 'single', 'single', 'none', 'departed'] as const));
      base.technicalOwners = { sp: rng.chance(0.4) ? own : [], app: own };
      const n = rng.int(1, 4);
      for (let k = 0; k < n; k++) {
        const kind = rng.chance(0.6) ? 'secret' : 'certificate';
        base.credentials.push(cred(rng, appId, now, kind, 'clientAuth', expiryDays(rng), kind === 'secret' ? rng.pick([180, 365, 730]) : 730, 'app'));
      }
      base.permissions = [
        grant(RES.graph, 'User.Read', 'delegated', 'admin'),
        ...(rng.chance(0.5) ? [grant(RES.graph, rng.pick(SENSITIVE_PERMS), 'delegated', 'admin')] : []),
        ...(rng.chance(0.25) ? [grant(RES.graph, rng.pick(HIGH_PERMS), 'delegated', 'admin')] : []),
      ];
      caGap();
      break;
    }
    case 'daemon': {
      base.interactive = false;
      base.ssoMode = 'notSupported';
      base.activeUsers = 0;
      base.assignmentRequired = false;
      base.assignedPrincipals = 0;
      base.metadata.ssoCapable = false;
      base.ca = { included: false, excluded: false, mfaEnforced: false, policyIds: [] };
      base.lastSignIn = lastSignIn(rng, now, rng.chance(0.2) ? 'stale' : 'active');
      const own = owners(rng, rng.pick(['good', 'single', 'none', 'departed', 'single'] as const));
      base.technicalOwners = { sp: [], app: own };
      const r = rng.next();
      const appPerms = r < 0.3 ? rng.sample(CRITICAL_PERMS, rng.int(1, 2)) : r < 0.6 ? rng.sample(HIGH_PERMS, rng.int(1, 2)) : rng.sample(SENSITIVE_PERMS, rng.int(1, 3));
      base.permissions = appPerms.map((p) => grant(RES.graph, p, 'application', 'admin'));
      if (rng.chance(0.15)) base.permissions.push(grant(RES.exo, 'full_access_as_app', 'application', 'admin'));
      const n = rng.int(1, 3);
      for (let k = 0; k < n; k++) {
        const kind = rng.chance(0.55) ? 'secret' : 'certificate';
        base.credentials.push(cred(rng, appId, now, kind, 'clientAuth', expiryDays(rng), kind === 'secret' ? rng.pick([365, 730, 730]) : 730, 'app'));
      }
      break;
    }
    case 'saasVerified':
    case 'saasUnverified': {
      base.ssoMode = rng.chance(0.6) ? 'saml' : 'oidc';
      base.technicalOwners = { sp: owners(rng, rng.pick(['good', 'single', 'none', 'none'] as const)), app: [] };
      if (base.ssoMode === 'saml') {
        const signing = cred(rng, appId, now, 'certificate', 'samlSigning', expiryDays(rng), 1095, 'sp');
        signing.isActiveSigningCert = true;
        base.preferredTokenSigningKeyThumbprint = signing.thumbprint;
        base.credentials = [signing];
      }
      const userConsent = arch === 'saasUnverified' && rng.chance(0.6);
      base.permissions = [grant(RES.graph, 'User.Read', 'delegated', userConsent ? 'user' : 'admin', userConsent ? rng.int(1, 40) : undefined)];
      if (rng.chance(0.6)) {
        const v = rng.chance(0.4) ? rng.pick(HIGH_PERMS) : rng.pick(SENSITIVE_PERMS);
        base.permissions.push(grant(RES.graph, v, 'delegated', userConsent ? 'user' : 'admin', userConsent ? rng.int(1, 25) : undefined));
      }
      if (rng.chance(0.15)) base.permissions.push(grant(RES.graph, rng.pick([...HIGH_PERMS, ...SENSITIVE_PERMS]), 'application', 'admin'));
      caGap();
      break;
    }
    case 'legacyPassword': {
      base.ssoMode = rng.chance(0.6) ? 'password' : 'none';
      base.metadata.ssoCapable = rng.pick([true, true, false, UNKNOWN] as const);
      base.technicalOwners = { sp: owners(rng, rng.pick(['single', 'none', 'departed'] as const)), app: [] };
      base.permissions = [grant(RES.graph, 'User.Read', 'delegated', 'admin')];
      base.ca = { included: rng.chance(0.5), excluded: false, mfaEnforced: false, policyIds: [] };
      base.activeUsers = rng.int(20, 1500);
      break;
    }
    case 'scim': {
      base.ssoMode = 'saml';
      base.technicalOwners = { sp: owners(rng, rng.pick(['good', 'single'] as const)), app: [] };
      const signing = cred(rng, appId, now, 'certificate', 'samlSigning', expiryDays(rng), 1095, 'sp');
      signing.isActiveSigningCert = true;
      base.preferredTokenSigningKeyThumbprint = signing.thumbprint;
      base.credentials = [signing];
      base.assignmentRequired = true;
      base.permissions = [grant(RES.graph, 'User.Read', 'delegated', 'admin')];
      const r = rng.next();
      base.provisioning = r < 0.25 ? { status: 'quarantine', failures7d: rng.int(50, 400) }
        : r < 0.5 ? { status: 'error', failures7d: rng.int(5, 60) }
        : { status: 'ok', failures7d: rng.chance(0.3) ? rng.int(1, 4) : 0 };
      break;
    }
    case 'abandoned': {
      base.lastSignIn = lastSignIn(rng, now, 'stale');
      base.activeUsers = 0;
      base.technicalOwners = { sp: [], app: owners(rng, rng.pick(['none', 'none', 'departed', 'single'] as const)) };
      base.metadata = meta(rng, now, 'none');
      base.assignmentRequired = rng.chance(0.6);
      base.assignedPrincipals = base.assignmentRequired && rng.chance(0.6) ? 0 : rng.int(0, 20);
      base.ssoMode = rng.pick(['oidc', 'saml', 'none'] as const);
      base.credentials = [cred(rng, appId, now, 'secret', 'clientAuth', -rng.int(10, 500), 730, 'app')];
      if (rng.chance(0.5)) base.permissions = [grant(RES.graph, rng.pick([...SENSITIVE_PERMS, ...HIGH_PERMS]), rng.chance(0.5) ? 'application' : 'delegated', 'admin')];
      caGap();
      break;
    }
    case 'privileged': {
      base.interactive = false;
      base.ssoMode = 'notSupported';
      base.activeUsers = 0;
      base.assignmentRequired = false;
      base.assignedPrincipals = 0;
      base.metadata.ssoCapable = false;
      base.ca = { included: false, excluded: false, mfaEnforced: false, policyIds: [] };
      base.lastSignIn = addDays(now, -rng.int(0, 5)).toISOString();
      base.technicalOwners = { sp: [], app: owners(rng, rng.pick(['single', 'good'] as const)) };
      base.directoryRoles = [rng.chance(0.5)
        ? { roleName: rng.pick(['Global Administrator', 'Privileged Role Administrator', 'Application Administrator']), privileged: true }
        : { roleName: rng.pick(['User Administrator', 'Groups Administrator', 'Exchange Administrator']), privileged: false }];
      base.permissions = rng.sample(CRITICAL_PERMS, 1).map((p) => grant(RES.graph, p, 'application', 'admin'));
      base.credentials = [cred(rng, appId, now, 'secret', 'clientAuth', expiryDays(rng), 730, 'app')];
      break;
    }
  }

  // Sprinkle low-tier delegated grants for realism
  if (base.interactive !== false && rng.chance(0.4)) {
    base.permissions.push(grant(RES.graph, rng.pick(LOW_PERMS), 'delegated', 'admin'));
  }
  if (rng.chance(0.08) && arch !== 'microsoft') base.permissions.push(grant(RES.spo, 'Sites.Read.All', 'delegated', 'admin'));
  // Dedupe by value+type
  const seen = new Set<string>();
  base.permissions = base.permissions.filter((p) => {
    const k = `${p.resourceAppId}|${p.value}|${p.type}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (base.assignmentRequired && base.assignedPrincipals === 0 && arch !== 'abandoned') base.assignedPrincipals = rng.int(1, 50);
  return base;
}

export function demoDataset(now = new Date()): Dataset {
  const esc = demoEscalation(generateDemoApps(20261217, now));
  const roleHolders = esc.roleHolders;
  const events = demoEvents(esc.apps, now);
  const extra = demoConsentsAndCa(esc.apps, now);
  const apps = extra.apps;
  return {
    source: 'demo',
    asOf: now.toISOString(),
    apps,
    availability: { signInActivity: true, conditionalAccess: true, provisioning: true, metadata: true },
    warnings: [],
    audits: [...events.audits, ...extra.audits].sort((a, b) => b.time.localeCompare(a.time)),
    workloadPolicies: extra.workloadPolicies,
    provisioningEvents: events.provisioning,
    roleHolders,
    roleEligibilityCollected: true,
    agents: demoAgents(now),
  };
}

