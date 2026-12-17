# Entra App Governance Dashboard

A browser-only, read-only dashboard for the security posture of Microsoft Entra enterprise apps and app registrations.

**Status:** Phase 3 of 6. Demo mode and live tenant sign-in both work. SSO Health, Provisioning, Vendors, Modernization, Reports and metadata editing are still to come.

## Connect your tenant (short version)

1. Entra admin center → App registrations → New registration. Platform: **Single-page application**. Redirect URI: `https://<user>.github.io/<repo>/redirect.html` (and `http://localhost:5173/redirect.html` for dev). The exact URI is shown in the app's Settings.
2. API permissions → Microsoft Graph → Delegated: `Application.Read.All`, `Directory.Read.All`, `AuditLog.Read.All`, `Policy.Read.All`. Grant admin consent.
3. Copy the Application (client) ID and Directory (tenant) ID into Settings, then sign in.
4. Your account needs a role that can read this data. Global Reader is the recommended minimum. Sign-in activity and Conditional Access need Entra ID P1.

The redirect URI points at `redirect.html` because MSAL.js v5 requires a redirect bridge page.

**Privacy:** all data stays in your browser. There's no backend and no telemetry, the app is read-only, and it uses delegated permissions only.

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # scoring unit tests
npm run build    # production build in dist/
```

The build uses a relative base path, so it works from any URL. Set `VITE_BASE` to override it.

Full setup, app registration steps and scoring docs come in phase 6.
