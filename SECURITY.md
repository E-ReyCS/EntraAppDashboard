# Security

## Design

The Entra App Governance Dashboard is a static, browser-only app. Its security model is simple by design:

- **No backend, no database, no telemetry.** The site is static files. Graph data is held in memory for the session. Optional local metadata, trend snapshots and drift baselines go into this browser's IndexedDB. Drift baselines hold app names, credential IDs and expiry dates, permission names and owner names (never secret values); an exported baseline file should be handled like any other directory export. Nothing is sent anywhere except Microsoft Graph (`graph.microsoft.com`) and the Microsoft sign-in endpoint (`login.microsoftonline.com`).
- **Delegated permissions only.** Sign-in uses MSAL.js with the authorization code flow and PKCE. There's no client secret and no application permission. The app can only see what the signed-in user can see.
- **Read-only.** Every Graph scope the app requests is `*.Read.*`. The code only issues GET requests (plus `$batch` POSTs containing GET requests). The Graph client refuses any URL that isn't Graph.
- **Incident response stays read-only.** The Incident Response page reads sign-in and audit logs (`AuditLog.Read.All`) and *generates* a PowerShell runbook for an operator to review and run under their own admin session. The dashboard never requests write scopes and never runs the runbook. App names are escaped before they go into the script, and IDs must be GUIDs.
- **Tokens stay in session storage.** The MSAL cache uses `sessionStorage`, so tokens are gone when the tab closes.
- **Strict Content Security Policy** in the production build:
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://login.microsoftonline.com https://graph.microsoft.com https://management.azure.com https://api.powerplatform.com https://*.services.ai.azure.com https://api.loganalytics.io; frame-src https://login.microsoftonline.com; object-src 'none'; base-uri 'self'; form-action 'self'`.
  `style-src 'unsafe-inline'` is there for chart libraries that set inline styles. Scripts are never inline.
- **No CDNs.** Every dependency is bundled at build time.
- **Export safety.** CSV exports prefix cells that start with `=`, `+`, `-`, `@`, tab or carriage return, which stops spreadsheet formula injection. XLSX cells are written as plain values, never formulas.
- **No tenant details in the code.** The client ID and tenant ID are entered in Settings and stored in this browser's localStorage. Optional `VITE_` build variables can provide fallbacks; don't commit a real `.env`.

## Recommendations for operators

- Register the app as a **Single-page application** with only the documented delegated permissions, and grant admin consent only for those.
- The Escalation Paths page reads role assignments and resolves the names of admins holding app-takeover roles (`/directoryObjects/{id}`, GET only). PIM-eligible assignments need the optional `RoleEligibilitySchedule.Read.Directory` scope.
- Permission Right-sizing sends one read-only query to the Log Analytics query API (`api.loganalytics.io`, POST to `/v1/workspaces/{id}/query` only, with the optional `Data.Read` scope). The client refuses any other host or endpoint. The result stays in memory and is never saved.
- Sign in with a least-privileged account. **Global Reader** is enough for everything except custom security attributes (which need **Attribute Assignment Reader**).
- Consider requiring user assignment on the enterprise app, so that only the governance team can sign in to it.
- Exported reports contain tenant data. Store and share them the same way you'd treat any other directory export.
- If you fork and host your own copy, keep the CSP and keep Dependabot enabled.

## Dependencies

Dependabot watches npm and GitHub Actions. Some known advisories affect Node-only code inside the export libraries (exceljs, pptxgenjs), such as archive reading and image size detection. Those code paths don't run in the browser build, and they're re-checked whenever those libraries release an update.

## Reporting a vulnerability

Please report a vulnerability privately. On this repository's **Security** tab, choose **Report a vulnerability** (if private reporting isn't turned on, contact the maintainer through their GitHub profile instead). Don't open a public issue. Include steps to reproduce and the impact. You'll get an acknowledgement as soon as possible.
