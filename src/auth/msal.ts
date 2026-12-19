/**
 * MSAL (auth code + PKCE, delegated only). Cache lives in sessionStorage.
 * MSAL v5 needs a redirect bridge page (redirect.html) as the redirect URI.
 */
import {
  BrowserCacheLocation,
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from '@azure/msal-browser';
import { AGENT_API_SCOPES, BASE_SCOPES, LOG_ANALYTICS_SCOPE, OPTIONAL_SCOPES, type AgentApi } from '../config/scopes';

export interface AuthConfig {
  clientId: string;
  tenantId: string;
  features: { provisioningJobs: boolean; customSecurityAttributes: boolean; roleEligibility?: boolean; logAnalytics?: boolean };
  /** Agent blast radius sources (each adds a delegated scope). */
  agents?: AgentSources;
}

export interface AgentSources {
  enabled: boolean;
  copilotStudio: boolean;
  foundry: boolean;
  azure: boolean;
}

/** Non-Graph APIs the agent section needs, given the enabled sources. */
export function agentApis(cfg: AuthConfig): AgentApi[] {
  const a = cfg.agents;
  if (!a?.enabled) return [];
  const out: AgentApi[] = [];
  if (a.copilotStudio) out.push('powerPlatform');
  if (a.azure || a.foundry) out.push('arm');
  if (a.foundry) out.push('foundry');
  return out;
}

/** The app's base URL (no hash, no file name), e.g. https://user.github.io/repo/ */
export function appBaseUrl(): string {
  const u = new URL(window.location.href);
  u.hash = '';
  u.search = '';
  u.pathname = u.pathname.replace(/[^/]*$/, '');
  return u.toString();
}

export function redirectUri(): string {
  return new URL('redirect.html', appBaseUrl()).toString();
}

export function scopesFor(cfg: AuthConfig): string[] {
  const s: string[] = [...BASE_SCOPES];
  if (cfg.features.provisioningJobs) s.push(OPTIONAL_SCOPES.provisioningJobs);
  if (cfg.features.customSecurityAttributes) s.push(OPTIONAL_SCOPES.customSecurityAttributes);
  if (cfg.features.roleEligibility) s.push(OPTIONAL_SCOPES.roleEligibility);
  if (cfg.agents?.enabled) s.push(OPTIONAL_SCOPES.agentIdentities);
  return s.map((x) => `https://graph.microsoft.com/${x}`);
}

let instance: { key: string; pca: PublicClientApplication; ready: Promise<AccountInfo | null> } | null = null;

/** One PublicClientApplication per client/tenant pair; handles any pending redirect response. */
export function getMsal(cfg: AuthConfig): { pca: PublicClientApplication; ready: Promise<AccountInfo | null> } {
  const key = `${cfg.clientId}|${cfg.tenantId}`;
  if (instance?.key === key) return instance;
  const pca = new PublicClientApplication({
    auth: {
      clientId: cfg.clientId,
      authority: `https://login.microsoftonline.com/${cfg.tenantId}`,
      redirectUri: redirectUri(),
      postLogoutRedirectUri: appBaseUrl(),
    },
    cache: { cacheLocation: BrowserCacheLocation.SessionStorage },
  });
  const ready = (async () => {
    await pca.initialize();
    const result = await pca.handleRedirectPromise();
    if (result?.account) pca.setActiveAccount(result.account);
    const account = pca.getActiveAccount() ?? pca.getAllAccounts()[0] ?? null;
    if (account) pca.setActiveAccount(account);
    return account;
  })();
  instance = { key, pca, ready };
  return instance;
}

export async function signIn(cfg: AuthConfig): Promise<void> {
  const { pca, ready } = getMsal(cfg);
  await ready;
  // Ask for consent to the other APIs up front so later silent token calls work.
  const extra: string[] = agentApis(cfg).map((a) => AGENT_API_SCOPES[a]);
  if (cfg.features.logAnalytics) extra.push(LOG_ANALYTICS_SCOPE);
  await pca.loginRedirect({ scopes: scopesFor(cfg), extraScopesToConsent: extra.length ? extra : undefined, redirectStartPage: appBaseUrl() });
}

export async function signOut(cfg: AuthConfig): Promise<void> {
  const { pca, ready } = getMsal(cfg);
  await ready;
  await pca.logoutRedirect({ account: pca.getActiveAccount() ?? undefined });
}

/** Silent token (refresh token in sessionStorage); falls back to a redirect when interaction is needed. */
export function tokenGetter(cfg: AuthConfig): () => Promise<string> {
  return tokenFor(cfg, scopesFor(cfg), true);
}

/** Token for one of the non-Graph APIs (one audience per token). */
export function apiTokenGetter(cfg: AuthConfig, api: AgentApi): () => Promise<string> {
  // No redirect here: a missing consent for an optional source becomes a warning, not a page reload.
  return tokenFor(cfg, [AGENT_API_SCOPES[api]], false);
}

/** Token for the Log Analytics query API (right-sizing). */
export function logAnalyticsTokenGetter(cfg: AuthConfig): () => Promise<string> {
  return tokenFor(cfg, [LOG_ANALYTICS_SCOPE], false);
}

function tokenFor(cfg: AuthConfig, scopes: string[], redirect: boolean): () => Promise<string> {
  return async () => {
    const { pca, ready } = getMsal(cfg);
    await ready;
    const account = pca.getActiveAccount();
    if (!account) throw new Error('Not signed in');
    try {
      const r = await pca.acquireTokenSilent({ scopes, account });
      return r.accessToken;
    } catch (e) {
      if (e instanceof InteractionRequiredAuthError && redirect) {
        await pca.acquireTokenRedirect({ scopes, account, redirectStartPage: appBaseUrl() });
      }
      throw e;
    }
  };
}
