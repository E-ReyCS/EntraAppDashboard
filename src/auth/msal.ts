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
import { BASE_SCOPES, OPTIONAL_SCOPES } from '../config/scopes';

export interface AuthConfig {
  clientId: string;
  tenantId: string;
  features: { provisioningJobs: boolean; customSecurityAttributes: boolean };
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
  await pca.loginRedirect({ scopes: scopesFor(cfg), redirectStartPage: appBaseUrl() });
}

export async function signOut(cfg: AuthConfig): Promise<void> {
  const { pca, ready } = getMsal(cfg);
  await ready;
  await pca.logoutRedirect({ account: pca.getActiveAccount() ?? undefined });
}

/** Silent token (refresh token in sessionStorage); falls back to a redirect when interaction is needed. */
export function tokenGetter(cfg: AuthConfig): () => Promise<string> {
  return async () => {
    const { pca, ready } = getMsal(cfg);
    await ready;
    const account = pca.getActiveAccount();
    if (!account) throw new Error('Not signed in');
    try {
      const r = await pca.acquireTokenSilent({ scopes: scopesFor(cfg), account });
      return r.accessToken;
    } catch (e) {
      if (e instanceof InteractionRequiredAuthError) {
        await pca.acquireTokenRedirect({ scopes: scopesFor(cfg), account, redirectStartPage: appBaseUrl() });
      }
      throw e;
    }
  };
}
