# Entra App Governance Dashboard

A browser-only, read-only dashboard for the security posture of Microsoft Entra enterprise apps and app registrations.

**Status:** Phase 1 of 6. Overview, Inventory, app details and Settings work on synthetic demo data. Tenant sign-in arrives in phase 3.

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
