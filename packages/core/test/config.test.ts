// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient, TimeoutError } from '../src/index.ts';

afterEach(() => vi.unstubAllEnvs());

function recorder() {
  const seen: { url: string; auth: string | null }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
    return new Response('{"object":"usage"}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { seen, fetchImpl };
}

describe('createClient', () => {
  it('prefers the given key over REATCH_API_KEY', async () => {
    vi.stubEnv('REATCH_API_KEY', 'rch_test_fromenv');
    const { seen, fetchImpl } = recorder();
    const client = createClient({ apiKey: 'rch_test_fromflag' }, { fetch: fetchImpl });
    await client.request('GET', '/usage');
    expect(seen[0]?.auth).toBe('Bearer rch_test_fromflag');
  });

  it('falls back to REATCH_API_KEY and REATCH_BASE_URL', async () => {
    vi.stubEnv('REATCH_API_KEY', 'rch_test_fromenv');
    vi.stubEnv('REATCH_BASE_URL', 'https://api.example.test');
    const { seen, fetchImpl } = recorder();
    await createClient({}, { fetch: fetchImpl, env: process.env }).request('GET', '/usage');
    expect(seen[0]?.auth).toBe('Bearer rch_test_fromenv');
    expect(seen[0]?.url.startsWith('https://api.example.test/v1/usage')).toBe(true);
  });

  it('base URL option beats REATCH_BASE_URL', async () => {
    vi.stubEnv('REATCH_BASE_URL', 'https://env.example.test');
    const { seen, fetchImpl } = recorder();
    await createClient({ apiKey: 'rch_test_k', baseUrl: 'https://flag.example.test' }, { fetch: fetchImpl }).request('GET', '/usage');
    expect(seen[0]?.url.startsWith('https://flag.example.test/v1/usage')).toBe(true);
  });

  it('passes timeoutSeconds to the SDK in milliseconds', async () => {
    const hang = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as typeof fetch;
    const client = createClient({ apiKey: 'rch_test_k', timeoutSeconds: 0.2, maxRetries: 0 }, { fetch: hang });
    const error = await client.request('GET', '/usage').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TimeoutError);
    expect((error as Error).message).toContain('200 ms');
  });
});
