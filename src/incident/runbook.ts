/**
 * Containment runbook for a compromised app, generated as a PowerShell script
 * (Microsoft Graph PowerShell SDK) for an operator to review and run.
 * The dashboard itself never makes these changes.
 */
import type { ScoredApp } from '../types';
import { isGuid } from './evidence';

export type ActionId = 'disableSp' | 'deactivateApp' | 'removeSecrets' | 'removeCerts' | 'removeGrants' | 'removeAppRoles' | 'removeDirRoles' | 'confirmCompromised';

export interface RunbookAction {
  id: ActionId;
  label: string;
  detail: string;
  scope: string;
  /** Why it can't apply to this app, if it can't. */
  unavailable?: string;
  defaultOn: boolean;
  warning?: string;
}

export function runbookActions(app: ScoredApp): RunbookAction[] {
  const ownReg = !!app.appObjectId;
  const secrets = app.credentials.filter((c) => c.kind === 'secret').length;
  const certs = app.credentials.filter((c) => c.kind === 'certificate');
  const appPerms = app.permissions.filter((p) => p.type === 'application').length;
  const delegated = app.permissions.filter((p) => p.type === 'delegated').length;
  return [
    { id: 'disableSp', label: 'Disable the enterprise app (service principal)', detail: 'Sets accountEnabled to false. Blocks new tokens for this app in your tenant. Reversible.', scope: 'Application.ReadWrite.All', defaultOn: true,
      unavailable: app.spId ? undefined : 'No service principal in this tenant.' },
    { id: 'deactivateApp', label: 'Deactivate the app registration', detail: 'Sets isDisabled to true on the app registration (Graph beta). Blocks new tokens in every tenant. Configuration is kept and it can be reactivated.', scope: 'Application.ReadWrite.All', defaultOn: true,
      unavailable: ownReg ? undefined : 'The app registration lives in the publisher\'s tenant. Disable the service principal and contact the vendor.' },
    { id: 'removeSecrets', label: `Remove client secrets (${secrets} listed)`, detail: 'Removes every client secret from the app registration and the service principal. Anything using them stops working.', scope: 'Application.ReadWrite.All', defaultOn: true },
    { id: 'removeCerts', label: `Remove certificates (${certs.length} listed)`, detail: 'Clears keyCredentials on the app registration and the service principal.', scope: 'Application.ReadWrite.All', defaultOn: true,
      warning: certs.some((c) => c.usage === 'samlSigning') ? 'This removes the SAML signing certificate too, so SSO to this app breaks until a new one is added.' : undefined },
    { id: 'removeGrants', label: `Remove delegated permission grants (${delegated} listed)`, detail: 'Deletes admin and user consents, so the app can no longer act for users.', scope: 'DelegatedPermissionGrant.ReadWrite.All', defaultOn: delegated > 0,
      unavailable: app.spId ? undefined : 'No service principal in this tenant.' },
    { id: 'removeAppRoles', label: `Remove application permissions (${appPerms} listed)`, detail: 'Deletes the app role assignments the app holds (its app-only permissions).', scope: 'AppRoleAssignment.ReadWrite.All', defaultOn: appPerms > 0,
      unavailable: app.spId ? undefined : 'No service principal in this tenant.' },
    { id: 'removeDirRoles', label: `Remove directory roles (${app.directoryRoles.length} listed)`, detail: 'Deletes directory role assignments held by the service principal.', scope: 'RoleManagement.ReadWrite.Directory', defaultOn: app.directoryRoles.length > 0,
      unavailable: app.spId ? undefined : 'No service principal in this tenant.' },
    { id: 'confirmCompromised', label: 'Mark the service principal as compromised', detail: 'Identity Protection confirmCompromised: sets risk to high, which a risk-based Conditional Access policy can block, and Microsoft documents it as revoking tokens through continuous access evaluation. Needs Workload Identities Premium.', scope: 'IdentityRiskyServicePrincipal.ReadWrite.All', defaultOn: false,
      unavailable: app.spId ? undefined : 'No service principal in this tenant.' },
  ];
}

/** Escape text for a single-quoted PowerShell string. PowerShell also treats curly single quotes as quotes. */
export function psq(s: string): string {
  return `'${s.replace(/[\r\n\u2028\u2029\0]/g, ' ').replace(/['\u2018\u2019\u201A\u201B]/g, "''")}'`;
}
/** Text safe inside a PowerShell comment line or block comment. */
export function psComment(s: string): string {
  return s.replace(/[\r\n\u2028\u2029\0]/g, ' ').replace(/#>|<#/g, '# >');
}

export interface RunbookInput {
  app: ScoredApp;
  tenantId?: string;
  actions: ActionId[];
  days: number;
  generatedAt: Date;
}

export function generateRunbook({ app, tenantId, actions, days, generatedAt }: RunbookInput): string {
  if (!isGuid(app.appId)) throw new Error('The app ID is not a GUID, so a runbook cannot be generated safely.');
  const spId = isGuid(app.spId) ? app.spId : undefined;
  const objId = isGuid(app.appObjectId) ? app.appObjectId : undefined;
  const tenant = isGuid(tenantId) ? tenantId : undefined;
  const available = new Set(runbookActions(app).filter((a) => !a.unavailable).map((a) => a.id));
  const on = (id: ActionId) => actions.includes(id) && available.has(id);
  const scopes = new Set(['AuditLog.Read.All', 'Application.Read.All']);
  for (const a of runbookActions(app)) if (on(a.id)) scopes.add(a.scope);

  const L: string[] = [];
  const push = (...lines: string[]) => L.push(...lines);
  push(
    '#Requires -Modules Microsoft.Graph.Authentication, Microsoft.Graph.Applications, Microsoft.Graph.Identity.SignIns, Microsoft.Graph.Reports, Microsoft.Graph.Identity.Governance',
    '<#',
    '  Containment runbook for a compromised app',
    `  App:        ${psComment(app.displayName)}`,
    `  App ID:     ${app.appId}`,
    `  Generated:  ${generatedAt.toISOString()} by the Entra App Governance Dashboard (read-only; it made no changes)`,
    '',
    '  Read every step before you run it. By default the script only saves the',
    '  current state and prints what it would do. Run it with -Execute to make the changes.',
    '  Every change is logged to a transcript in the output folder.',
    '#>',
    '[CmdletBinding()]',
    'param(',
    '  # Make the changes. Without it, this is a dry run.',
    '  [switch]$Execute,',
    `  # How many days of sign-ins and audit events to export.`,
    `  [int]$Days = ${Math.max(1, Math.min(30, Math.round(days)))}`,
    ')',
    "$ErrorActionPreference = 'Stop'",
    '$DryRun = -not $Execute',
    '',
    `$TenantId            = ${tenant ? psq(tenant) : "'<your-tenant-id>'  # fill in"}`,
    `$AppId               = ${psq(app.appId)}`,
    `$ServicePrincipalId  = ${spId ? psq(spId) : '$null'}`,
    `$ApplicationObjectId = ${objId ? psq(objId) : "$null  # app registration is in another tenant"}`,
    `$AppName             = ${psq(app.displayName)}`,
    '',
    "$OutDir = Join-Path (Get-Location) (\"incident-$AppId-\" + (Get-Date -Format 'yyyyMMdd-HHmmss'))",
    'New-Item -ItemType Directory -Path $OutDir | Out-Null',
    "Start-Transcript -Path (Join-Path $OutDir 'transcript.txt') | Out-Null",
    "function Save-Json($Object, [string]$Name) { $Object | ConvertTo-Json -Depth 10 | Set-Content -Encoding utf8 (Join-Path $OutDir $Name) }",
    'function Invoke-Step([string]$Name, [scriptblock]$Action) {',
    "  if ($DryRun) { Write-Host \"[dry run] $Name\" -ForegroundColor Yellow; return }",
    "  Write-Host \"==> $Name\" -ForegroundColor Cyan",
    '  try { & $Action; Write-Host "    done" -ForegroundColor Green }',
    '  catch { Write-Warning "    failed: $($_.Exception.Message)" }',
    '}',
    '',
    `Connect-MgGraph -TenantId $TenantId -NoWelcome -Scopes @(${[...scopes].map(psq).join(', ')})`,
    "Write-Host \"Responding to $AppName ($AppId). Dry run: $DryRun\"",
    '',
    '# --- 1. Save the current state before changing anything ---------------------',
  );
  if (spId) {
    push(
      '$sp = Get-MgServicePrincipal -ServicePrincipalId $ServicePrincipalId',
      "Save-Json $sp 'servicePrincipal.before.json'",
      "Save-Json (Get-MgServicePrincipalOwner -ServicePrincipalId $ServicePrincipalId -All) 'servicePrincipal.owners.json'",
      "Save-Json (Get-MgServicePrincipalOauth2PermissionGrant -ServicePrincipalId $ServicePrincipalId -All) 'delegatedGrants.before.json'",
      "Save-Json (Get-MgServicePrincipalAppRoleAssignment -ServicePrincipalId $ServicePrincipalId -All) 'appRoleAssignments.before.json'",
      "Save-Json (Get-MgRoleManagementDirectoryRoleAssignment -Filter \"principalId eq '$ServicePrincipalId'\" -All) 'directoryRoles.before.json'",
    );
  }
  if (objId) {
    push(
      '$app = Get-MgApplication -ApplicationId $ApplicationObjectId',
      "Save-Json $app 'application.before.json'",
      "Save-Json (Get-MgApplicationOwner -ApplicationId $ApplicationObjectId -All) 'application.owners.json'",
    );
  }
  push('', '# --- 2. Contain ---------------------------------------------------------------');
  if (on('disableSp')) {
    push("Invoke-Step 'Disable the service principal (accountEnabled = false)' {", '  Update-MgServicePrincipal -ServicePrincipalId $ServicePrincipalId -AccountEnabled:$false', '}');
  }
  if (on('deactivateApp')) {
    push(
      "Invoke-Step 'Deactivate the app registration (isDisabled = true, Graph beta)' {",
      '  Invoke-MgGraphRequest -Method PATCH -Uri "https://graph.microsoft.com/beta/applications/$ApplicationObjectId" -Body @{ isDisabled = $true }',
      '}',
    );
  }
  if (on('removeSecrets')) {
    if (objId) push("Invoke-Step 'Remove client secrets from the app registration' {", '  foreach ($p in $app.PasswordCredentials) { Remove-MgApplicationPassword -ApplicationId $ApplicationObjectId -KeyId $p.KeyId }', '}');
    if (spId) push("Invoke-Step 'Remove client secrets from the service principal' {", '  foreach ($p in $sp.PasswordCredentials) { Remove-MgServicePrincipalPassword -ServicePrincipalId $ServicePrincipalId -KeyId $p.KeyId }', '}');
  }
  if (on('removeCerts')) {
    if (objId) push("Invoke-Step 'Remove certificates from the app registration' {", '  Update-MgApplication -ApplicationId $ApplicationObjectId -KeyCredentials @()', '}');
    if (spId) push("Invoke-Step 'Remove certificates from the service principal' {", '  Update-MgServicePrincipal -ServicePrincipalId $ServicePrincipalId -KeyCredentials @()', '}');
  }
  if (on('removeGrants')) {
    push(
      "Invoke-Step 'Remove delegated permission grants (consents)' {",
      '  Get-MgServicePrincipalOauth2PermissionGrant -ServicePrincipalId $ServicePrincipalId -All | ForEach-Object { Remove-MgOauth2PermissionGrant -OAuth2PermissionGrantId $_.Id }',
      '}',
    );
  }
  if (on('removeAppRoles')) {
    push(
      "Invoke-Step 'Remove application permissions (app role assignments)' {",
      '  Get-MgServicePrincipalAppRoleAssignment -ServicePrincipalId $ServicePrincipalId -All | ForEach-Object { Remove-MgServicePrincipalAppRoleAssignment -ServicePrincipalId $ServicePrincipalId -AppRoleAssignmentId $_.Id }',
      '}',
    );
  }
  if (on('removeDirRoles')) {
    push(
      "Invoke-Step 'Remove directory role assignments held by the app' {",
      "  Get-MgRoleManagementDirectoryRoleAssignment -Filter \"principalId eq '$ServicePrincipalId'\" -All | ForEach-Object { Remove-MgRoleManagementDirectoryRoleAssignment -UnifiedRoleAssignmentId $_.Id }",
      '}',
    );
  }
  if (on('confirmCompromised')) {
    push(
      '# Needs Workload Identities Premium. Sets the service principal risk to high.',
      "Invoke-Step 'Mark the service principal as compromised (Identity Protection)' {",
      "  Invoke-MgGraphRequest -Method POST -Uri 'https://graph.microsoft.com/v1.0/identityProtection/riskyServicePrincipals/confirmCompromised' -Body @{ servicePrincipalIds = @($ServicePrincipalId) }",
      '}',
    );
  }
  push(
    '',
    '# --- 3. Export logs for review (read-only, runs in dry run too) --------------',
    "$Since = (Get-Date).ToUniversalTime().AddDays(-$Days).ToString('yyyy-MM-ddTHH:mm:ssZ')",
    "Save-Json (Get-MgAuditLogSignIn -Filter \"appId eq '$AppId' and createdDateTime ge $Since\" -All) 'signins.interactive.json'",
    "foreach ($type in 'nonInteractiveUser', 'servicePrincipal') {",
    "  $uri = \"https://graph.microsoft.com/beta/auditLogs/signIns?`$filter=appId eq '$AppId' and createdDateTime ge $Since and signInEventTypes/any(t: t eq '$type')&`$top=999\"",
    '  $rows = @(); do { $page = Invoke-MgGraphRequest -Method GET -Uri $uri; $rows += $page.value; $uri = $page.\'@odata.nextLink\' } while ($uri)',
    '  Save-Json $rows "signins.$type.json"',
    '}',
  );
  for (const [id, name] of [[spId, 'servicePrincipal'], [objId, 'application']] as const) {
    if (id) push(`Save-Json (Get-MgAuditLogDirectoryAudit -Filter "activityDateTime ge $Since and targetResources/any(t: t/id eq '${id}')" -All) 'audits.${name}.json'`);
  }
  push(
    "Save-Json (Get-MgAuditLogDirectoryAudit -Filter \"activityDateTime ge $Since and initiatedBy/app/appId eq '$AppId'\" -All) 'audits.initiatedByApp.json'",
    '',
    '# --- 4. Next steps ---------------------------------------------------------',
    '# - Access tokens issued before step 2 stay valid until they expire (usually about an hour).',
    "# - Run the queries in hunting.kql against Graph activity logs to see what the app read or changed.",
    '# - Check the sign-ins of every owner listed in *.owners.json: one of them may have added the rogue credential.',
    '# - Rotate any secret the app could read (Key Vault, mailboxes, SharePoint) and review changes it made.',
    'Stop-Transcript | Out-Null',
    "Write-Host \"Saved to $OutDir\"",
  );
  return L.join('\n') + '\n';
}

/** KQL for a Log Analytics workspace that receives Entra and Graph activity logs. */
export function huntingQueries(app: ScoredApp, days: number): string {
  if (!isGuid(app.appId)) return '';
  const id = app.appId;
  const sp = isGuid(app.spId) ? app.spId : '';
  const d = Math.max(1, Math.min(90, Math.round(days)));
  return `// Hunting queries for ${psComment(app.displayName)} (${id}).
// Run in the Log Analytics workspace that receives Entra ID diagnostic logs and Microsoft Graph activity logs.

// 1. What the app called in Microsoft Graph (needs Graph activity logs)
MicrosoftGraphActivityLogs
| where TimeGenerated > ago(${d}d)
| where AppId == "${id}"
| summarize Calls = count(), Failures = countif(ResponseStatusCode >= 400), FirstCall = min(TimeGenerated), LastCall = max(TimeGenerated)
    by IPAddress, RequestMethod, RequestUri = tostring(split(RequestUri, "?")[0])
| order by Calls desc

// 2. Writes by the app (POST, PATCH, PUT, DELETE)
MicrosoftGraphActivityLogs
| where TimeGenerated > ago(${d}d)
| where AppId == "${id}" and RequestMethod in ("POST", "PATCH", "PUT", "DELETE")
| project TimeGenerated, RequestMethod, RequestUri, ResponseStatusCode, IPAddress, UserAgent

// 3. Service principal sign-ins, by credential and IP
AADServicePrincipalSignInLogs
| where TimeGenerated > ago(${d}d)
| where AppId == "${id}"
| summarize SignIns = count(), Failures = countif(ResultType != "0"), FirstSeen = min(TimeGenerated), LastSeen = max(TimeGenerated)
    by ServicePrincipalCredentialKeyId, IPAddress, Location
| order by FirstSeen asc

// 4. Changes to the app, and changes the app made
AuditLogs
| where TimeGenerated > ago(${d}d)
| where TargetResources has "${id}"${sp ? ` or TargetResources has "${sp}"` : ''} or tostring(InitiatedBy.app.appId) == "${id}"
| project TimeGenerated, OperationName, Result, InitiatedBy = coalesce(tostring(InitiatedBy.user.userPrincipalName), tostring(InitiatedBy.app.displayName)), TargetResources
| order by TimeGenerated asc
`;
}
