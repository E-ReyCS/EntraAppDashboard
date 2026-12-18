/**
 * Read-only REST client for the non-Graph APIs the agent section uses
 * (Azure Resource Manager, Power Platform API, Foundry project endpoints).
 *
 * Read-only by construction: GET is always allowed; POST is allowed only to
 * an explicit list of query endpoints (Resource Graph, Power Platform resource
 * query), which read data and change nothing. Any other host or method throws.
 */
import { retryDelay } from '../graph/client';

export class ApiError extends Error {
  status: number;
  code?: string;
  url: string;
  /** true when the browser blocked the call (CORS / network), so no HTTP status exists. */
  blocked: boolean;
  constructor(status: number, url: string, code?: string, message?: string, blocked = false) {
    super(message ?? (blocked ? `Request blocked by the browser (CORS or network): ${url}` : `HTTP ${status} on ${url}`));
    this.status = status;
    this.code = code;
    this.url = url;
    this.blocked = blocked;
  }
  get isForbidden() { return this.status === 401 || this.status === 403; }
}

export interface ReadClientOptions {
  /** Allowed origin pattern, e.g. /^https:\/\/management\.azure\.com\//. */
  allow: RegExp;
  /** Exact path prefixes (after the origin) where POST is permitted. */
  postAllow?: RegExp[];
  getToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

const RETRYABLE = new Set([429, 502, 503, 504]);

export class ReadClient {
  private o: Required<Omit<ReadClientOptions, 'postAllow'>> & { postAllow: RegExp[] };
  constructor(opts: ReadClientOptions) {
    this.o = {
      postAllow: [],
      fetchImpl: (...a) => fetch(...a),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      maxRetries: 5,
      ...opts,
    };
  }

  private check(method: 'GET' | 'POST', url: string) {
    if (!this.o.allow.test(url)) throw new Error(`Refusing URL outside the allowed host: ${url}`);
    if (method === 'POST' && !this.o.postAllow.some((r) => r.test(url))) throw new Error(`Refusing POST to a non-query endpoint: ${url}`);
  }

  async request<T>(method: 'GET' | 'POST', url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    this.check(method, url);
    for (let attempt = 0; ; attempt++) {
      const token = await this.o.getToken();
      let res: Response;
      try {
        res = await this.o.fetchImpl(url, {
          method,
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (e) {
        // fetch() rejects with TypeError when CORS blocks the response or the network fails.
        throw new ApiError(0, url, undefined, e instanceof Error ? `Blocked by the browser (CORS or network): ${e.message}` : undefined, true);
      }
      if (res.ok) return (await res.json()) as T;
      if (RETRYABLE.has(res.status) && attempt < this.o.maxRetries) {
        await this.o.sleep(retryDelay(attempt, res.headers.get('Retry-After')));
        continue;
      }
      let code: string | undefined;
      let message: string | undefined;
      try {
        const j = (await res.json()) as { error?: { code?: string; message?: string } };
        code = j.error?.code;
        message = j.error?.message;
      } catch { /* not JSON */ }
      throw new ApiError(res.status, url, code, message);
    }
  }

  get<T>(url: string, headers?: Record<string, string>) { return this.request<T>('GET', url, undefined, headers); }
  post<T>(url: string, body: unknown) { return this.request<T>('POST', url, body); }

  /**
   * Follow pages across the envelopes these APIs use:
   * Azure `{ value, nextLink }` and OpenAI-style `{ data, has_more, last_id }`.
   */
  async getAll<T>(url: string, opts: { maxItems?: number; headers?: Record<string, string> } = {}): Promise<T[]> {
    const out: T[] = [];
    let next: string | undefined = url;
    while (next) {
      const page: { value?: T[]; data?: T[]; nextLink?: string; '@odata.nextLink'?: string; has_more?: boolean; last_id?: string } = await this.get(next, opts.headers);
      const items = page.value ?? page.data ?? [];
      out.push(...items);
      if (opts.maxItems && out.length >= opts.maxItems) break;
      if (page.nextLink || page['@odata.nextLink']) next = page.nextLink ?? page['@odata.nextLink'];
      else if (page.has_more && page.last_id) {
        const u = new URL(url);
        u.searchParams.set('after', page.last_id);
        next = u.toString();
      } else next = undefined;
    }
    return out;
  }
}

// ---- concrete clients -------------------------------------------------------

export const ARM = 'https://management.azure.com';
export const POWER_PLATFORM = 'https://api.powerplatform.com';

export function armClient(getToken: () => Promise<string>, fetchImpl?: typeof fetch) {
  return new ReadClient({
    allow: /^https:\/\/management\.azure\.com\//,
    postAllow: [/^https:\/\/management\.azure\.com\/providers\/Microsoft\.ResourceGraph\/resources\?/],
    getToken, fetchImpl,
  });
}

export function powerPlatformClient(getToken: () => Promise<string>, fetchImpl?: typeof fetch) {
  return new ReadClient({
    allow: /^https:\/\/api\.powerplatform\.com\//,
    postAllow: [/^https:\/\/api\.powerplatform\.com\/resourcequery\/resources\/query\?/],
    getToken, fetchImpl,
  });
}

/** Foundry project endpoints: https://<account>.services.ai.azure.com/api/projects/<project>. GET only. */
export function foundryClient(getToken: () => Promise<string>, fetchImpl?: typeof fetch) {
  return new ReadClient({ allow: /^https:\/\/[a-z0-9-]+\.services\.ai\.azure\.com\/api\/projects\//i, getToken, fetchImpl });
}

/** Azure Resource Graph query with $skipToken paging. Only reads. */
export async function resourceGraph<T>(arm: ReadClient, query: string, maxRows = 20_000): Promise<T[]> {
  const out: T[] = [];
  let skipToken: string | undefined;
  do {
    const res: { data?: T[]; $skipToken?: string } = await arm.post(`${ARM}/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01`, {
      query,
      options: { resultFormat: 'objectArray', $top: 1000, ...(skipToken ? { $skipToken: skipToken } : {}) },
    });
    out.push(...(res.data ?? []));
    skipToken = res.$skipToken;
  } while (skipToken && out.length < maxRows);
  return out;
}

/** Power Platform inventory query (Azure Resource Graph behind the API), with SkipToken paging. */
export async function powerPlatformQuery<T>(pp: ReadClient, body: { TableName: string; Clauses: unknown[] }, maxRows = 20_000): Promise<T[]> {
  const out: T[] = [];
  let skipToken = '';
  do {
    const res: { data?: T[]; skipToken?: string } = await pp.post(`${POWER_PLATFORM}/resourcequery/resources/query?api-version=2024-10-01`, {
      ...body,
      Options: { Top: 1000, Skip: 0, SkipToken: skipToken },
    });
    out.push(...(res.data ?? []));
    skipToken = res.skipToken ?? '';
  } while (skipToken && out.length < maxRows);
  return out;
}
