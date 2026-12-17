/** All delegated Microsoft Graph scopes the app may request, in one place. */
export const BASE_SCOPES = [
  'Application.Read.All',
  'Directory.Read.All',
  'AuditLog.Read.All', // sign-in activity, directory audits, provisioning logs
  'Policy.Read.All', // Conditional Access
] as const;

/** Requested only when the matching feature is turned on in Settings. */
export const OPTIONAL_SCOPES = {
  provisioningJobs: 'Synchronization.Read.All',
  customSecurityAttributes: 'CustomSecAttributeAssignment.Read.All',
} as const;

// Note: the brief listed Reports.Read.All. It is not needed: the sign-in activity
// report (servicePrincipalSignInActivities) lists AuditLog.Read.All as least privileged.
