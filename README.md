# Entra App Governance Dashboard

A browser-only, read-only dashboard for the security posture of Microsoft Entra enterprise apps and app registrations. It shows which apps carry real risk, which need cleanup, and how governed the app estate is overall, then turns that into action lists and reports.

**Live demo (synthetic data, no sign-in):** https://e-reycs.github.io/EntraAppDashboard/

![Overview in demo mode](docs/screenshots/overview.png)

## Privacy

> **All data stays in your browser. No backend. Read-only. Delegated.**

- The site is static files. Nothing is sent anywhere except Microsoft Graph and the Microsoft sign-in endpoint. There's no telemetry.
- Sign-in uses delegated permissions (MSAL, authorization code flow with PKCE), so the dashboard sees only what your account can see. There's no client secret and no application permission.
- Every scope is read-only, and the app never changes anything in your tenant.
- Tenant data lives in memory for the session. Optional metadata, trend snapshots and drift baselines are stored in this browser's IndexedDB. Settings live in localStorage. Tokens are kept in sessionStorage.

See [SECURITY.md](SECURITY.md) for the full security model, including the Content Security Policy.

## What it does

| Section | What you get |
|---|---|
| **Overview** | Posture score (0–100) with its components, KPIs, top 20 risks, risk bands, SSO modes, posture trend and recent app-management changes |
| **Drift since baseline** | What changed since a saved baseline: new apps, credentials, high-risk permissions, owners, directory roles and risk band moves, worst first. Baselines save after each live collection, and can be saved, exported and imported by hand |
| **Inventory** | Every app with filters, search, column picker, sorting and CSV/XLSX export |
| **Permissions Risk** | High and Critical permissions, application vs delegated, admin vs user consent, and a permission heatmap |
| **Permission Right-sizing** | Compares the Microsoft Graph permissions each app holds with the Graph calls it actually made (Microsoft Graph activity logs in Log Analytics), and suggests what to remove and the narrowest permission that still covers each call. Flags apps that made no Graph calls at all. Query the workspace from the dashboard or import the query result as CSV |
| **Escalation Paths** | Who can add a secret to a Tier-0 app and act as it: owners, owners of owner apps (up to 3 hops), admins scoped to the app, plus everyone who can take over any app. Flags people without an admin role on those paths |
| **Credentials** | Expired and expiring certificates and secrets, long-lived secrets, a 12-month expiry timeline, and an expiry calendar grouped by owner with iCal (.ics) export for everyone or one owner |
| **SSO Health** | SAML signing certificate status and rollover readiness |
| **Provisioning (SCIM)** | Quarantined or failing provisioning jobs and recent failures |
| **Stale Apps & Cleanup** | One ranked cleanup queue (no owner, no sign-ins for 90+ days, only expired credentials, nobody assigned) with P1–P3 priority and a ticket export (CSV for Jira, ServiceNow or Azure Boards), plus apps by days since sign-in and dead apps |
| **Ownership & Governance** | Technical owners (who can manage the app) kept separate from business owners (who is accountable), departed owners, review status |
| **Third-Party / Vendors** | Apps grouped by vendor, with verification, permissions, consents and review status, plus a consent timeline per vendor: who granted each permission and when, from consent audit events and grant dates |
| **Workload Identity CA** | Which of your own single-tenant apps that sign in as themselves are covered by a Conditional Access policy for workload identities, which are excluded or only in report-only policies, and which have no policy at all. Privileged gaps (High or Critical application permissions, or a directory role) come first. Needs Workload Identities Premium to enforce |
| **AI Agents: Blast Radius** | Every Copilot Studio, Foundry and Entra Agent ID agent ranked by what it could reach if abused, and who can make it do that. See [AI agents](#ai-agents-blast-radius) |
| **Modernization** | Apps with users that lack SSO, MFA or Conditional Access, ranked P1 to P3 with remediation steps |
| **Incident Response** | For an app you think is compromised: collects its sign-ins (user and app-only, with the credential used) and audit events into a zip evidence pack, flags credentials that aren't on the app any more, and generates a PowerShell containment runbook (dry run by default) plus KQL hunting queries. The dashboard itself changes nothing. Also reachable from **Respond to compromise** in any app's detail panel |
| **Reports** | Executive Scorecard (PDF, PPTX), Operations (XLSX), Governance (PDF, XLSX), Audit Export (CSV, XLSX) |
| **Settings** | Tenant connection, scoring weights, permission tiers, metadata import/export, custom security attribute mapping, snapshots, drift baselines |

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

### AI agents: blast radius

One question per agent: **if this agent gets abused, what can it reach, and who can make it do that?** A support user with little access of their own can still drive an agent that runs on a powerful identity.

- **Ranked list:** every agent with its platform, whether it runs as the **user** or as **itself**, who can talk to it, a short summary of its reach, risk score and level, owner and last activity. Filters for platform, runs-as, risk level, touches secrets and available to the whole org.
- **Detail view:** the path from callers → the agent (and whose credentials each connection uses) → what those credentials can touch, with the reason for every item, such as "Key Vault Secrets User on kv-prod-01 via Project managed identity". A plain-English summary sits on top.
- **Overview tile:** total agents, how many run as themselves, how many the whole org can reach, how many have a path to secrets, and the top 5.
- **Unknown is a finding.** When an API can't say whose credential a connection uses or who can call an agent, it shows as Unknown (dashed outline) and counts against the agent. Record what you know in **agent overrides** (Settings), for example an MCP server's backing credential. Overrides stay in your browser; see [docs/agent-overrides.sample.json](docs/agent-overrides.sample.json).
- **Read-only.** Nothing is ever written to Entra, Azure, Power Platform or Foundry. The only POST calls are to the two query endpoints (Azure Resource Graph and the Power Platform resource query), and the client refuses POST anywhere else.

![AI agents ranked by blast radius](docs/screenshots/agents-list.png)

![Agent detail: callers, credentials and reach](docs/screenshots/agents-detail.png)

Scoring is in [docs/scoring.md](docs/scoring.md#ai-agent-blast-radius). The data model is a small graph (Principal → Agent → Credential → Resource) in [src/agents/model.ts](src/agents/model.ts); each platform is a provider in [src/agents/providers/](src/agents/providers/), so self-hosted agents can be added as another provider later.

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
   | `RoleEligibilitySchedule.Read.Directory` | PIM-eligible admins on the Escalation Paths page (needs Entra ID P2) |
   | Log Analytics API `Data.Read` | Permission Right-sizing: querying Microsoft Graph activity logs in your Log Analytics workspace. You also need Log Analytics Reader on the workspace. Without it, copy the query, run it in the Azure portal and import the CSV |

   For **AI agents** (turn on in Settings → AI agents), add these delegated permissions. Each API is a separate token audience on the same app registration. If an API doesn't appear under **APIs my organization uses**, its service principal may need creating first (for the Power Platform API, `New-MgServicePrincipal -AppId 8578e004-a5c6-46e7-913e-12f58912df43`).

   | API | Delegated permission | Used for |
   |---|---|---|
   | Microsoft Graph | `AgentIdentity.Read.All` | Entra Agent ID agent identities and their owners |
   | Power Platform API | `ResourceQuery.Resources.Read` | Copilot Studio agents, sharing, authentication and connector credentials (tenant-wide inventory) |
   | Azure Service Management | `user_impersonation` | Azure Resource Graph: role assignments, Key Vaults and access policies, Foundry projects and their managed identities |
   | Azure AI services (`https://ai.azure.com`) | `user_impersonation` | Foundry project agents and connections |

5. Select **Grant admin consent**.
6. Copy the **Application (client) ID** and the **Directory (tenant) ID**.

### 2. Connect

Open the dashboard, go to **Settings**, paste both IDs and select **Save**, then **Sign in**. The first collection takes from a few seconds to a few minutes, depending on tenant size. Use **Refresh** to collect again.

### Required role

The signed-in account needs a directory role that can read this data. **Global Reader** is the recommended minimum and covers everything except custom security attributes, which need **Attribute Assignment Reader**. Sign-in activity and Conditional Access need **Entra ID P1**. If something can't be read, the dashboard says which permission or role is missing and marks the affected scores as n/a rather than guessing.

**For AI agents**, full data also needs:

| Source | Role |
|---|---|
| Entra agent identities | **Agent ID Administrator** is the least-privileged role Microsoft documents for listing agent identities. Without it, the dashboard falls back to looking up only the identities that Copilot Studio and Foundry point to, one by one, and says so. Agent identities not linked to either platform are then not shown. |
| Copilot Studio | **Global Reader**, Power Platform Administrator, Dynamics 365 Administrator, or **AI Reader** (sees agents only) |
| Azure roles and Key Vaults | **Reader** on the subscriptions to cover. Resource Graph only returns what you can read. |
| Foundry agents | A data-plane role on each project, such as **Azure AI User** |

### Known gaps in the agent APIs (checked December 2026)

Microsoft's agent APIs are new and changing. Where an API can't tell us something, the dashboard shows Unknown rather than guessing.

- **Browser access (CORS) is unverified on a real tenant** for the Power Platform API and Foundry project endpoints. The dashboard calls them straight from the browser. If the browser blocks a call, that source shows as "Blocked by browser" and its agents are missing or Unknown.
- **Copilot Studio group names.** The inventory gives counts ("3 groups"), not which groups. Names need each environment's Dataverse `bot` record (`authorizedsecuritygroupids`), which is a separate token per environment and not read yet.
- **Copilot Studio maker connections.** We know a connector runs on the maker's stored connection and which connector, but not exactly what that connection can reach, so it's scored on the connector type (for example, the Key Vault connector counts as secrets).
- **Copilot Studio MCP servers** appear as connectors. A connector is flagged as MCP when its ID or operation mentions MCP. Their backing credential is only known when the inventory reports User or Maker.
- **Foundry callers.** Published agent applications and their channels (Teams, Microsoft 365) have no documented list API, so callers come from Azure roles on the project only.
- **Foundry agent identity.** The agents API doesn't document where the agent's own identity ID appears. The dashboard looks for an identity field on the agent object; if none is found, add `identityId` in overrides.
- **Foundry tool reach.** What an MCP server or OpenAPI tool exposes isn't discoverable, so those resources show as Unknown privilege. Connection auth types (agentic identity, project managed identity, API key, OAuth, user token) are mapped from the documented names.
- Several Copilot Studio inventory fields (authentication, channels, sharing, connectors) are marked **Preview** by Microsoft.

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
