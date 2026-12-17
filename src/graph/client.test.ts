import { describe, expect, it, vi } from 'vitest';
import { GraphClient, GraphError, retryDelay } from './client';

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function client(fetchImpl: typeof fetch) {
  const sleep = vi.fn(async () => {});
  return { c: new GraphClient({ getToken: async () => 'tok', fetchImpl, sleep }), sleep };
}

describe('GraphClient', () => {
  it('follows @odata.nextLink', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json(200, { value: [1, 2], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/x?$skiptoken=a' }))
      .mockResolvedValueOnce(json(200, { value: [3] }));
    const { c } = client(f);
    expect(await c.getAll<number>('/v1.0/x')).toEqual([1, 2, 3]);
    expect(f.mock.calls[1]![0]).toBe('https://graph.microsoft.com/v1.0/x?$skiptoken=a');
  });

  it('honours Retry-After on 429', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(json(429, {}, { 'Retry-After': '7' }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const { c, sleep } = client(f);
    expect(await c.get('/v1.0/x')).toEqual({ ok: true });
    expect(sleep).toHaveBeenCalledWith(7000);
  });

  it('uses exponential backoff without Retry-After', () => {
    expect(retryDelay(0, null)).toBeGreaterThanOrEqual(1000);
    expect(retryDelay(3, null)).toBeGreaterThanOrEqual(8000);
    expect(retryDelay(20, null)).toBeLessThan(33_000);
  });

  it('throws a GraphError with status and code on 403', async () => {
    const f = vi.fn().mockResolvedValue(json(403, { error: { code: 'Authorization_RequestDenied', message: 'nope' } }));
    const { c } = client(f);
    const err = (await c.get('/v1.0/x').catch((e: unknown) => e)) as GraphError;
    expect(err).toBeInstanceOf(GraphError);
    expect(err.status).toBe(403);
    expect(err.isForbidden).toBe(true);
    expect(err.code).toBe('Authorization_RequestDenied');
  });

  it('refuses non-Graph URLs', async () => {
    const { c } = client(vi.fn());
    await expect(c.get('https://evil.example/x')).rejects.toThrow(/non-Graph/);
  });

  it('batches in groups of 20 and retries throttled items', async () => {
    const reqs = Array.from({ length: 25 }, (_, i) => ({ id: String(i), url: `/servicePrincipals/${i}/owners` }));
    let call = 0;
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      call++;
      const body = JSON.parse(String(init.body)) as { requests: { id: string }[] };
      return json(200, {
        responses: body.requests.map((r) => (call === 1 && r.id === '3'
          ? { id: r.id, status: 429, headers: { 'Retry-After': '1' } }
          : { id: r.id, status: 200, body: { value: [r.id] } })),
      });
    });
    const { c, sleep } = client(f as unknown as typeof fetch);
    const { values, errors } = await c.batchAll<string>(reqs);
    expect(values.size).toBe(25);
    expect(errors.size).toBe(0);
    expect(values.get('3')).toEqual(['3']);
    // 1st batch (20, one throttled) + retry of 1 + 2nd batch (5)
    expect(f).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String((f.mock.calls[0]![1] as RequestInit).body)).requests).toHaveLength(20);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it('reports per-request errors from a batch without failing the rest', async () => {
    const f = vi.fn(async () => json(200, { responses: [
      { id: 'a', status: 200, body: { value: [1] } },
      { id: 'b', status: 403, body: { error: { code: 'Forbidden' } } },
    ] }));
    const { c } = client(f as unknown as typeof fetch);
    const { values, errors } = await c.batchAll<number>([{ id: 'a', url: '/a' }, { id: 'b', url: '/b' }]);
    expect(values.get('a')).toEqual([1]);
    expect(errors.get('b')?.status).toBe(403);
  });
});
