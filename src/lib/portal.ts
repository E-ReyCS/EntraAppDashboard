/**
 * Entra admin center deep links. Formats are best-effort and kept in one place
 * so they're easy to fix if the portal changes.
 */
const ENTRA = 'https://entra.microsoft.com/';

export const portal = {
  appRegistration: (appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/Overview/appId/${appId}`,
  appCredentials: (appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/Credentials/appId/${appId}`,
  appApiPermissions: (appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/CallAnAPI/appId/${appId}`,
  appOwners: (appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/Owners/appId/${appId}`,
  enterpriseApp: (spId: string, appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/Overview/objectId/${spId}/appId/${appId}`,
  enterpriseAppSso: (spId: string, appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/SignOn/objectId/${spId}/appId/${appId}`,
  enterpriseAppUsers: (spId: string, appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/Users/objectId/${spId}/appId/${appId}`,
  enterpriseAppPermissions: (spId: string, appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/Permissions/objectId/${spId}/appId/${appId}`,
  enterpriseAppProperties: (spId: string, appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/Properties/objectId/${spId}/appId/${appId}`,
  enterpriseAppProvisioning: (spId: string, appId: string) =>
    `${ENTRA}#view/Microsoft_AAD_IAM/ManagedAppMenuBlade/~/ProvisioningManagement/objectId/${spId}/appId/${appId}`,
  auditLogs: () => `${ENTRA}#view/Microsoft_AAD_IAM/ActiveDirectoryMenuBlade/~/Audit`,
  conditionalAccess: () => `${ENTRA}#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies`,
};
