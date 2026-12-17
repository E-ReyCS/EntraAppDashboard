/**
 * Minimal typed Microsoft Graph client: paging, throttling and JSON batching.
 * Read-only: only GET requests are ever sent (batch wraps GETs too).
 */

export const GRAPH = 'https://graph.microsoft.com';

export class GraphError extends Error {
  status: number;
  code?: string;
  path: string;
  constructor(status: number, path: string, code?: string, message?: string) {
    super(message ?? `Graph ${status} on ${path}`);
    this.status = status;
    this.code = code;
    this.path = path;
  }
  get isForbidden() { return this.status === 401 || this.status === 403; }
}

export interface GraphClientOptions {
  getToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
  /** Injected for tests so retries don't wait. */
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

interface Page<T> { value: T[]; '@odata.nextLink'?: string }

export interface BatchRequest { id: string; url: string; headers?: Record<string, string> }
export interface BatchResponse<T = unknown> { id: string; status: number; body?: T & { error?: { code?: string; message?: string } }; headers?: Record<string, string> }

const RETRYABLE = new Set([429, 502, 503, 504]);

export function retryDelay(attempt: number, retryAfter?: string | null): number {
  const s = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(s) && s >= 0) return Math.min(s, 120) * 1000;
  // Exponential backoff with jitter: 1s, 2s, 4s, 8s... capped at 32s.
  return Math.min(32_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

export class GraphClient {
  private getToken: () => Promise<string>;
  private fetchImpl: typeof fetch;
  private sleep: (ms: number) => Promise<void>;
  private maxRetries: number;

  constructor(opts: GraphClientOptions) {
    this.getToken = opts.getToken;
    this.fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a));
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxRetries = opts.maxRetries ?? 6;
  }

  private abs(path: string): string {
    if (path.startsWith('https://')) {
      // Only ever talk to Graph (nextLinks come from Graph, but check anyway).
      if (!path.startsWith(`${GRAPH}/`)) throw new Error(`Refusing non-Graph URL: ${path}`);
      return path;
    }
    return `${GRAPH}${path.startsWith('/') ? '' : '/'}${path}`;
  }

  private async request(method: 'GET' | 'POST', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<unknown> {
    const url = this.abs(path);
    for (let attempt = 0; ; attempt++) {
      const token = await this.getToken();
      const res = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.ok) return res.json();
      if (RETRYABLE.has(res.status) && attempt < this.maxRetries) {
        await this.sleep(retryDelay(attempt, res.headers.get('Retry-After')));
        continue;
      }
      let code: string | undefined;
      let message: string | undefined;
      try {
        const j = (await res.json()) as { error?: { code?: string; message?: string } };
        code = j.error?.code;
        message = j.error?.message;
      } catch { /* not JSON */ }
      throw new GraphError(res.status, path, code, message);
    }
  }

  get<T>(path: string, headers?: Record<string, string>): Promise<T> {
    return this.request('GET', path, undefined, headers) as Promise<T>;
  }

  /** Follow @odata.nextLink until done. */
  async getAll<T>(path: string, opts: { headers?: Record<string, string>; maxItems?: number; onPage?: (n: number) => void } = {}): Promise<T[]> {
    const out: T[] = [];
    let next: string | undefined = path;
    while (next) {
      const page: Page<T> = await this.get<Page<T>>(next, opts.headers);
      out.push(...page.value);
      opts.onPage?.(out.length);
      if (opts.maxItems && out.length >= opts.maxItems) break;
      next = page['@odata.nextLink'];
    }
    return out;
  }

  /**
   * JSON batching: 20 GET requests per $batch call. Individual 429/5xx
   * responses are retried (honouring Retry-After). Returns one response per request.
   */
  async batch<T>(requests: BatchRequest[], onProgress?: (done: number) => void): Promise<Map<string, BatchResponse<T>>> {
    const results = new Map<string, BatchResponse<T>>();
    for (let i = 0; i < requests.length; i += 20) {
      let pending = requests.slice(i, i + 20);
      for (let attempt = 0; pending.length > 0; attempt++) {
        const res = (await this.request('POST', '/v1.0/$batch', {
          requests: pending.map((r) => ({ id: r.id, method: 'GET', url: r.url, headers: r.headers })),
        })) as { responses: BatchResponse<T>[] };
        const retry: BatchRequest[] = [];
        let wait = 0;
        for (const r of res.responses) {
          if (RETRYABLE.has(r.status) && attempt < this.maxRetries) {
            const req = pending.find((p) => p.id === r.id);
            if (req) retry.push(req);
            wait = Math.max(wait, retryDelay(attempt, r.headers?.['Retry-After'] ?? r.headers?.['retry-after']));
          } else {
            results.set(r.id, r);
          }
        }
        pending = retry;
        if (pending.length) await this.sleep(wait);
      }
      onProgress?.(Math.min(i + 20, requests.length));
    }
    return results;
  }

  /** Batch requests that each return a collection, following nextLinks individually. */
  async batchAll<T>(requests: BatchRequest[], onProgress?: (done: number) => void): Promise<{ values: Map<string, T[]>; errors: Map<string, GraphError> }> {
    const responses = await this.batch<Page<T>>(requests, onProgress);
    const values = new Map<string, T[]>();
    const errors = new Map<string, GraphError>();
    for (const req of requests) {
      const r = responses.get(req.id);
      if (!r) continue;
      if (r.status >= 400 || !r.body) {
        errors.set(req.id, new GraphError(r.status, req.url, r.body?.error?.code, r.body?.error?.message));
        continue;
      }
      const items = [...(r.body.value ?? [])];
      let next = r.body['@odata.nextLink'];
      while (next) {
        const page: Page<T> = await this.get<Page<T>>(next);
        items.push(...page.value);
        next = page['@odata.nextLink'];
      }
      values.set(req.id, items);
    }
    return { values, errors };
  }
}
