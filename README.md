# Entra App Governance Dashboard

A browser-only, read-only dashboard for the security posture of Microsoft Entra enterprise apps and app registrations. It shows which apps carry real risk, which need cleanup, and how governed the app estate is overall, then turns that into action lists and reports.

**Live demo (synthetic data, no sign-in):** https://e-reycs.github.io/EntraAppDashboard/

![Overview in demo mode](docs/screenshots/overview.png)

## Privacy

> **All data stays in your browser. No backend. Read-only. Delegated.**

- The site is static files. Nothing is sent anywhere except Microsoft Graph and the Microsoft sign-in endpoint. There's no telemetry.
- Sign-in uses delegated permissions (MSAL, authorization code flow with PKCE), so the dashboard sees only what your account can see. There's no client secret and no application permission.
- Every scope is read-only, and the app never changes anything in your tenant.
- Tenant data lives in memory for the session. Optional metadata and trend snapshots are stored in this browser's IndexedDB. Settings live in localStorage. Tokens are kept in sessionStorage.

See [SECURITY.md](SECURITY.md) for the full security model, including the Content Security Policy.

## What it does

| Section | What you get |
|---|---|
| **Overview** | Posture score (0–100) with its components, KPIs, top 20 risks, risk bands, SSO modes, posture trend and recent app-management changes |
| **Inventory** | Every app with filters, search, column picker, sorting and CSV/XLSX export |
| **Permissions Risk** | High and Critical permissions, application vs delegated, admin vs user consent, and a permission heatmap |
| **Credentials** | Expired and expiring certificates and secrets, long-lived secrets, a 12-month expiry timeline |
| **SSO Health** | SAML signing certificate status and rollover readiness |
| **Provisioning (SCIM)** | Quarantined or failing provisioning jobs and recent failures |
| **Stale Apps** | Apps with no sign-ins for 30 to 365+ days, dead apps, and a suggested action for each |
| **Ownership & Governance** | Technical owners (who can manage the app) kept separate from business owners (who is accountable), departed owners, review status |
| **Third-Party / Vendors** | Apps grouped by vendor, with verification, permissions, consents and review status |
| **Modernization** | Apps with users that lack SSO, MFA or Conditional Access, ranked P1 to P3 with remediation steps |
| **Reports** | Executive Scorecard (PDF, PPTX), Operations (XLSX), Governance (PDF, XLSX), Audit Export (CSV, XLSX) |
| **Settings** | Tenant connection, scoring weights, permission tiers, metadata import/export, custom security attribute mapping, snapshots |

Click any app to open its detail panel: the risk breakdown, every finding with a recommended action and a deep link into the Entra admin center, owners, permissions, credentials and editable metadata.

![App detail panel](docs/screenshots/app-detail.png)

### Scores

- **Risk** (per app, 0–100): could this app hurt the business? Driven by permission tier, application vs delegated, directory roles, consent and publisher.
- **Hygiene** (per app, 0–100): how much cleanup it needs, such as expired credentials, missing owners, no SSO, stale.
- **Posture** (tenant, 0–100): weighted pass rates for ownership, SSO, MFA, CA, permission risk, credential hygiene and reviews.

Unknown values are shown as **Unknown** and never count as passing. Every weight is configurable. [docs/scoring.md](docs/scoring.md) explains each score and weight.

### Metadata that isn't in Graph

Business owner, criticality, internet-facing, documentation status, SSO-capable and last review date can't come from Graph. You can:

- edit them in the app detail panel (saved in IndexedDB, keyed by application ID)
- import and export them as JSON or CSV in Settings, so a team can keep them in a shared file
- optionally read them from Entra **custom security attributes** by mapping attribute names in Settings

### Accessibility

Keyboard navigation (skip link, focus-trapped detail panel, Escape to close), visible focus, light and dark themes. Every chart has a screen-reader table and color is never the only signal. Each section passes an automated axe scan (WCAG 2 A/AA) in both themes.

### Demo mode

The dashboard opens in demo mode with about 150 made-up apps that cover every finding type. A banner shows while demo data is on screen. Everything works without signing in, including reports.

## Set up for your tenant

### 1. Register the app

1. Go to **Entra admin center → Identity → Applications → App registrations → New registration**.
2. Name it (for example "App Governance Dashboard"). Supported account types: **this organizational directory only**.
3. Platform: **Single-page application**. Redirect URIs:
   - `https://<user>.github.io/<repo>/redirect.html` for GitHub Pages
   - `http://localhost:5173/redirect.html` for local development

   The redirect URI points at `redirect.html` because MSAL.js v5 needs a small redirect bridge page. **Settings** shows the exact URI for wherever you're running it.
4. **API permissions → Add a permission → Microsoft Graph → Delegated permissions:**

   | Permission | Used for |
   |---|---|
   | `Application.Read.All` | Enterprise apps, app registrations, owners, credentials, assignments |
   | `Directory.Read.All` | Permission grants, directory roles, owner account status |
   | `AuditLog.Read.All` | Sign-in activity, provisioning logs, app-management audit events |
   | `Policy.Read.All` | Conditional Access policies |

   Optional, only requested if you turn them on in Settings:

   | Permission | Used for |
   |---|---|
   | `Synchronization.Read.All` | Provisioning (SCIM) job status |
   | `CustomSecAttributeAssignment.Read.All` | Reading metadata from custom security attributes |

5. Select **Grant admin consent**.
6. Copy the **Application (client) ID** and the **Directory (tenant) ID**.

### 2. Connect

Open the dashboard, go to **Settings**, paste both IDs and select **Save**, then **Sign in**. The first collection takes from a few seconds to a few minutes, depending on tenant size. Use **Refresh** to collect again.

### Required role

The signed-in account needs a directory role that can read this data. **Global Reader** is the recommended minimum and covers everything except custom security attributes, which need **Attribute Assignment Reader**. Sign-in activity and Conditional Access need **Entra ID P1**. If something can't be read, the dashboard says which permission or role is missing and marks the affected scores as n/a rather than guessing.

## Fork and deploy your own copy

1. Fork this repository. GitHub Pages needs a public repository, or a paid plan for a private one.
2. In your fork, go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. Push to `main` (or run the **Deploy to GitHub Pages** workflow). The site is published at `https://<user>.github.io/<repo>/`. The workflow sets the base path from the repository name.
4. Register the app as above, using your own Pages URL in the redirect URI.

You can host `dist/` anywhere else that serves static files. The build uses a relative base path by default; set `VITE_BASE` to override it. Optional build-time fallbacks for the IDs are in [.env.example](.env.example). Values entered in Settings take precedence.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run lint
npm run typecheck
npm test           # Vitest: scoring, collectors, normalization, metadata, reports
npm run build      # production build in dist/ (with the CSP)
npm run preview    # serve the production build
```

Stack: Vite, React, TypeScript (strict), Tailwind CSS, TanStack Table, Recharts and MSAL.js. Reports use exceljs, jsPDF and PptxGenJS, which load only when a report is generated.

The data layer is modular, so new sources can be added without a rewrite:

```
src/collectors/  Graph calls (paging, $batch, throttling and 403 handling)
src/normalize/   raw Graph objects → AppRecord
src/scoring/     risk, hygiene, posture and section views (pure, unit tested)
src/sections/    one folder per dashboard section
src/reports/     report tables and file writers
```

## Roadmap

- **Scheduled reports.** These are out of scope for a browser-only app, because delegated sign-in needs someone present. Scheduling would need an app-only backend, such as an Azure Function or Logic App with a managed identity, that runs the same collectors and scoring on a timer.
- ServiceNow CMDB import for business metadata
- PIM analytics for privileged role holders
- Access Reviews integration for review status
- Defender for Cloud Apps app risk signals
- Microsoft Purview signals
- AI-generated remediation notes

## License

[MIT](LICENSE)
