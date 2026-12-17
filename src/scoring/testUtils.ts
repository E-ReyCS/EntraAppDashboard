import { UNKNOWN, type AppRecord, type SourceAvailability } from '../types';

export const NOW = new Date('2026-12-17T00:00:00Z');
export const ALL: SourceAvailability = { signInActivity: true, conditionalAccess: true, provisioning: true, metadata: true };

/** A clean, well-governed internal app. Tests change one thing at a time. */
export function cleanApp(over: Partial<AppRecord> = {}): AppRecord {
  return {
    appId: 'app-1', spId: 'sp-1', appObjectId: 'obj-1',
    displayName: 'Clean App', publisherName: 'Demo Org', verifiedPublisher: true,
    appType: 'internal', accountEnabled: true, ssoMode: 'saml',
    assignmentRequired: true, assignedPrincipals: 10, interactive: true, activeUsers: 10,
    credentials: [], permissions: [], directoryRoles: [],
    technicalOwners: { sp: [{ id: 'u1', displayName: 'A', enabled: true }], app: [] },
    ca: { included: true, excluded: false, mfaEnforced: true, policyIds: ['p'] },
    lastSignIn: '2026-12-10T00:00:00Z',
    metadata: { businessOwner: 'Owner', criticality: 'medium', internetFacing: false, documented: true, ssoCapable: true, lastReview: '2026-06-01T00:00:00Z' },
    ...over,
  };
}

export { UNKNOWN };
