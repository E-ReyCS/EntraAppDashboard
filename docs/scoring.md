# Scoring

The dashboard computes three scores. Every weight below is a default. You can change them in **Settings**, and they're stored in your browser (localStorage).

| Score | Scope | Range | Question it answers |
|---|---|---|---|
| **Risk** | per app | 0–100 | Could this app hurt the business if it were abused? |
| **Hygiene** (security debt) | per app | 0–100 (capped) | How much cleanup does this app need? |
| **Posture** | tenant | 0–100 | How well governed is the app estate overall? Higher is better. |

Risk and hygiene are deliberately separate. An unused app is attack surface to clean up, but on its own it isn't high risk, so stale apps raise hygiene, not risk.

## Unknown values

When a value can't be read (no data source, no permission, metadata not entered), it shows as **Unknown**. Unknown is never treated as passing:

- In **posture**, a per-app Unknown counts as failing.
- In **hygiene**, missing metadata (business owner, review date) raises the finding.
- If a **whole data source** is missing for the tenant (for example Conditional Access with no P1 licence or no permission), the posture components that depend on it become **n/a** and their weight is spread across the others. A banner says so.

## Permission tiers

Each permission falls into one tier. The app's **top tier** is the highest tier among its permissions. You can edit the tiers as JSON in Settings.

| Tier | Meaning | Default permissions |
|---|---|---|
| Critical | Can take over or break things | `Directory.ReadWrite.All`, `RoleManagement.ReadWrite.Directory`, `AppRoleAssignment.ReadWrite.All`, `Application.ReadWrite.All`, `User.ReadWrite.All`, `Group.ReadWrite.All`, `Policy.ReadWrite.ConditionalAccess`, Exchange `full_access_as_app` |
| High | Can leak or change data broadly | `Mail.ReadWrite`, `Mail.Send`, `Files.ReadWrite.All`, `Sites.ReadWrite.All`, `Sites.FullControl.All` |
| Sensitive | Can read sensitive data | `Mail.Read`, `Files.Read.All`, `Sites.Read.All`, `Calendars.Read`, `User.Read.All`, `Directory.Read.All`, `AuditLog.Read.All` |
| Other | Everything else | |

## Risk score

The base comes from the top tier. Modifiers then add or subtract points, and the result is clamped to 0–100. The brief didn't define point values, so these defaults are a proposal, which was approved for the first release.

| Factor | Points |
|---|---|
| Base: Critical-tier permission | 60 |
| Base: High-tier permission | 40 |
| Base: Sensitive-tier permission | 20 |
| A top-tier permission is **application** type (works with nobody signed in) | +15 |
| Tenant-wide admin consent on a High or Critical permission | +5 |
| Holds a directory role | +15 |
| Holds a **privileged** directory role (instead of the line above) | +25 |
| Unverified publisher on a third-party app | +10 |
| User-consented (not admin-reviewed) High or Critical delegated permission | +10 |
| Open to the whole tenant (no assignment required) with Sensitive or higher permissions | +5 |
| Owner privilege-escalation path: High or Critical application permission and at least one active owner, who could add a credential | +10 |
| Floor: any directory role holder scores at least | 40 |
| No sign-ins in 90+ days (only when sign-in data is available) | −10 (never below 0) |

Privileged roles come from Graph's `isPrivileged` flag, with a fallback list of well-known role template IDs.

**Bands:** 0–25 Low · 26–50 Medium · 51–75 High · 76–100 Critical.

The app detail panel shows the full breakdown for each app.

## Hygiene score

Hygiene is the sum of the findings below, capped at 100. The raw total is kept and shown when it's over the cap. Microsoft first-party apps skip ownership and review findings.

| Finding | Points | Condition |
|---|---|---|
| No technical owner | 25 | No owners on the enterprise app or app registration |
| Disabled or deleted owner | 20 | An owner account is disabled or deleted (only when there are owners) |
| No business owner | 15 | Metadata business owner is missing or Unknown |
| No SSO | 20 | Interactive app using password SSO or none, unless marked "not SSO-capable" |
| No MFA via Conditional Access | 20 | Interactive app where CA doesn't enforce MFA (needs CA data) |
| Not covered by Conditional Access | 15 | Interactive app not included in, or excluded from, CA (needs CA data) |
| Expired credential | 20 | At least one expired certificate or secret |
| Credential expiring in under 30 days | 15 | Only the worst expiry counts; these three don't stack |
| Credential expiring in under 90 days | 10 | |
| Uses client secrets | 5 | Any client secret |
| Secret lifetime over 1 year | 5 | |
| More than 2 active credentials | 5 | |
| Admin consent granted | 15 | Admin consent on a Sensitive or higher permission |
| High or Critical permission | 25 | Top tier is High or Critical |
| Stale | 10 | No sign-ins in 90+ days (needs sign-in data) |
| Dead app | 10 | Assignment required but nobody assigned |
| Open to tenant | 5 | Interactive app with no assignment required |
| Open to tenant with sensitive permissions | 15 | As above with Sensitive or higher permissions (replaces the 5) |
| No review in 12 months | 15 | Metadata review date missing or older than 365 days |

These weights add up quickly, so many risky apps reach the 100 cap. Sort by the raw total, or lower the weights in Settings, if you need more spread.

## Posture score

Posture is a weighted average of pass rates, excluding Microsoft first-party apps. Components marked *interactive* only count apps that users sign in to.

| Component | Weight | An app passes when |
|---|---|---|
| Ownership coverage | 20 | It has an active technical owner **and** a business owner |
| SSO adoption | 20 | *Interactive:* it uses SAML, OIDC or linked SSO (apps marked "not SSO-capable" are skipped) |
| MFA coverage | 15 | *Interactive:* Conditional Access enforces MFA |
| CA coverage | 15 | *Interactive:* it's included in Conditional Access and not excluded |
| Permission risk | 15 | Its risk score is 50 or less |
| Credential hygiene | 10 | No credential expired or expiring within 30 days |
| Governance reviews | 5 | Reviewed in the last 365 days |

`score = Σ (pass rate × weight) / Σ weight of available components`, rounded. If the weights you set don't add up to 100, they're normalized.

## AI agent blast radius

Answers: if this agent gets abused, what can it reach, and who can make it do that? Weights live in one file, [src/config/agentRisk.ts](../src/config/agentRisk.ts). They're proposed defaults and aren't editable in Settings yet.

Each path from a caller to a resource gets a score, and the agent takes its worst path:

```
path score  = 100 × exposure × credential × privilege
agent score = worst path score + bumps, capped at 100
```

Scoring the worst path matters: an agent that reads SharePoint as the user but writes to SQL through the maker's connection is scored on the SQL path.

| Factor | Value | Weight |
|---|---|---|
| Exposure (who can talk to it) | Public / anonymous (authentication None) | 1.0 |
| | Everyone in the org | 0.8 |
| | Specific users, groups or service principals | 0.5 |
| | Owner only | 0.2 |
| | Unknown | 0.8 |
| Credential (whose credentials) | Runs as itself: agent identity, managed identity, service principal, maker's stored connection, API key | 1.0 |
| | Acts as the end user (delegated, on behalf of) | 0.3 |
| | Unknown | 1.0 |
| Privilege (what it can reach) | Critical: secrets (Key Vault, credential stores), write or admin Graph permissions (`*.ReadWrite.All`, `Directory.*`, `RoleManagement.*`, `Mail.Send`), Owner or Contributor on a subscription or resource group | 1.0 |
| | High: broad read of mail, files or the directory (`*.Read.All`), data roles at subscription or resource group scope | 0.7 |
| | Low: scoped read of one site or dataset, `Reader` | 0.3 |
| | Unknown | 0.7 |

| Bump | Points |
|---|---|
| No owner, or owner unknown | +10 |
| Owner disabled or deleted | +10 |
| Enabled but no activity in 90+ days | +5 |
| Any connection uses a credential the APIs couldn't identify | +10 |

Levels: **Critical** 70 and up, **High** 45 to 69, **Medium** 20 to 44, **Low** under 20. Each factor and bump appears in the agent's "Why this score" list.

Examples (tested in [src/agents/score.test.ts](../src/agents/score.test.ts)):

- Whole org + runs as itself + Key Vault: 0.8 × 1.0 × 1.0 = **80, Critical**.
- Acts as the user + reads one SharePoint site, shared with a group: 0.5 × 0.3 × 0.3 = **4.5, Low**.
- Whole org + unknown credential + broad read: 0.8 × 1.0 × 0.7 + 10 = **66, High**.

"Runs as" in the list is **Itself** when any credential that reaches something runs as the agent, **Unknown** when an unidentified credential is involved, and **User** when everything acts as the caller.

## Modernization priority

Apps with users that lack SSO, MFA or CA coverage get priority points:

- Users: 500 or more +2, 100 or more +1
- Criticality (metadata): high or critical +2, medium +1
- Top permission tier: High or Critical +2, Sensitive +1
- Internet-facing (metadata): +1
- Two or more gaps: +1

4 or more points is **P1**, 2–3 is **P2**, and below that is **P3**. The list is sorted by users, then criticality, then tier, then internet-facing. "Score reduction" is the hygiene points that fixing every gap would remove.

## Trend snapshots

After each live collection, the dashboard can save a summary (the posture score, component pass rates and a few counts, with no app details) to IndexedDB. It keeps one per day per tenant. Demo mode shows synthetic weekly history, labelled as such.

## Drift baselines

A baseline records each app's credentials (ID, type, expiry; never the secret), permissions, owners, directory roles, audience, publisher and risk band. The Drift page compares a baseline with the data on screen. By default it picks the newest baseline that is at least 6 days old, or the oldest one if none is.

One baseline is saved automatically after each live collection (one per day per tenant, newest 12 kept). Baselines saved or imported by hand are never pruned. Demo mode shows a synthetic baseline from 7 days earlier.

Each change gets a severity:

| Change | Severity |
|---|---|
| New permission | Its tier: Critical, High, Sensitive = Medium, Other = Low |
| New credential, new owner, app went multi-tenant, app re-enabled | The app's top permission tier when Critical or High, else Medium (re-enabled: Low) |
| New app | Its top tier when Critical or High, else Medium if it has permissions or credentials, else Low |
| New directory role | Critical if privileged, else High |
| Risk band went up | The new band when High or Critical, else Medium |
| Publisher lost verification or changed | Medium |
| Last owner removed | Medium |
| Removals (app, credential, permission, owner, role), app disabled, risk band went down | Low |

The tier used for permission changes comes from the current tier settings, so changing tiers in Settings re-rates old baselines too.

## Escalation paths

Whoever can add a secret or certificate to an app can sign in as it and use all its permissions. The Escalation Paths page finds who can do that to Tier-0 apps.

**Tier-0 app**: holds a Critical-tier application permission, or a privileged directory role. A toggle adds apps with High-tier application permissions.

**App-specific paths** (walked backwards up to 3 steps, never in a loop):

- Owners of the app registration, and owners of the enterprise app (service principal). Someone who owns both is listed once.
- When an owner is another app, that app's owners, and so on.
- Application Administrator, Cloud Application Administrator or Global Administrator scoped to that app.

**Can take over any app** (listed once, not per app):

- Global Administrator, Application Administrator, Cloud Application Administrator (direct).
- Privileged Role Administrator (after assigning itself one of those roles).
- Apps with the application permission Application.ReadWrite.All (direct), AppRoleAssignment.ReadWrite.All or RoleManagement.ReadWrite.Directory (after granting itself more), and apps holding the roles above. Their owners are listed as paths too.

PIM-eligible assignments are included only when the optional `RoleEligibilitySchedule.Read.Directory` scope is turned on in Settings (needs Entra ID P2). Group members are not expanded: a group on a path means every member inherits it.

Each Tier-0 app gets the worst severity of its findings:

| Finding | Severity |
|---|---|
| The app can itself take over other apps | Critical |
| People without a tenant-wide admin role can take it over | High |
| Owned by another app | High |
| Disabled or deleted owner still listed | Medium |
| Reachable through a group | Medium |
| Admin role scoped to the app | Medium |

## Cleanup queue

An app (not Microsoft first-party) joins the queue when it has no active owner, no sign-ins for 90+ days (or never), only expired credentials, or requires assignment with nobody assigned. Points rank the queue:

| Reason | Points |
|---|---|
| Never signed in | 30 |
| No owner, or every owner disabled or deleted | 25 |
| No sign-in for 90+ days | 25 |
| All credentials expired | 20 |
| Nobody assigned (assignment required) | 15 |
| Some expired credentials left behind | 5 |
| Disabled but not removed | 5 |
| Risk band: Critical / High / Medium | +25 / +15 / +5 |

60 or more is **P1**, 35–59 is **P2**, below that **P3**. The suggested action reuses the Stale Apps rules for unused apps, otherwise "Find an owner", "Assign users or remove" or "Remove expired credentials". The ticket export assigns each ticket to the first active technical owner, else the business owner from metadata.

## Expiry calendar

Credentials that expire within the chosen window (30–365 days) are grouped under each active owner that is a person. Credentials on apps with no such owner are listed first under "(no active owner)". The .ics export holds one all-day event per credential on its expiry date, with reminders 14 days and 1 day before, and a link to the app's certificates and secrets page.


## Workload identity Conditional Access

Microsoft applies Conditional Access for workload identities only to single-tenant service principals registered in your tenant. Microsoft apps, apps from other tenants, multi-tenant apps and apps with no app-only sign-in (no client credential, no application permission) are listed as out of scope with the reason.

Each in-scope app gets one status, from the best policy that applies to it. Disabled policies are ignored.

| Status | Meaning |
| --- | --- |
| Covered | Included by an enabled policy (directly or through "all service principals") and not excluded |
| Report-only | Only report-only policies include it |
| Excluded | Every policy that includes it also excludes it |
| Attribute filter (not evaluated) | Only reached through a custom security attribute filter, which the dashboard can't evaluate |
| Not covered | No policy includes it |

An app is a privileged gap when it isn't covered and holds a High or Critical application permission or a directory role.

## Vendor consent timeline

For each vendor, the timeline merges successful consent, permission grant and app role assignment audit events that target one of its apps (as far back as the audit log goes, 30 days at most) with the creation date of each application permission grant, which goes back further. Delegated grants have no creation date in Graph, so older delegated consents show without a date.

## Permission right-sizing

Source: Microsoft Graph activity logs (`MicrosoftGraphActivityLogs` in Log Analytics), successful calls only (status 200–399), aggregated by app, permission type (application when the call has no user, delegated otherwise), method and path. Paths are normalized: host, version and query string removed, IDs replaced with `{id}`, `/me` treated as `/users/{id}`.

Each call is matched to the first rule in [src/config/graphPermissionMap.ts](../src/config/graphPermissionMap.ts), which lists the permissions that allow it from least to most privileged. GET is a read; POST, PATCH, PUT and DELETE are writes, except POSTs that only read (such as `getByIds` or running a hunting query).

For each app and permission type:

- **Suggested set**: the calls with the fewest options are covered first, each by the least privileged permission that allows it, reusing a permission already picked when it covers the call.
- **Needed**: the permission is in the suggested set.
- **Replace with narrower**: the permission allowed some calls, but the suggested set covers them with narrower permissions.
- **Not used**: no call needed it.
- **Unclear**: no mapped call needed it, but some calls couldn't be mapped, so it might be needed.

Calls that match no rule, or that no held permission explains, make the evidence "Some calls not mapped" and nothing is called unused. `openid`, `profile`, `email`, `offline_access` and `User.Read` are never flagged. Only Microsoft Graph permissions are checked; other APIs (Exchange, SharePoint REST) aren't in these logs.
