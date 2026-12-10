// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it } from 'vitest';
import { collectPages, createClient } from '../src/index.ts';
import { operations } from '../src/generated/operations.ts';

const list = operations.find((o) => o.sdkMethod === 'emails.list')!;

function pages(sizes: number[]) {
  const urls: URL[] = [];
  let n = 0;
  const fetchImpl = (async (input: string | URL | Request) => {
    urls.push(new URL(String(input)));
    const i = n++;
    const more = i < sizes.length - 1;
    const body = {
      object: 'list',
      data: Array.from({ length: sizes[i] ?? 0 }, (_, k) => ({ id: `em_${i}_${k}` })),
      has_more: more,
      next_cursor: more ? `c${i + 1}` : null,
    };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', 'reatch-request-id': `req_${i}` } });
  }) as typeof fetch;
  return { urls, client: createClient({ apiKey: 'rch_test_k' }, { fetch: fetchImpl }) };
}

describe('collectPages', () => {
  it('follows next_cursor and keeps filters on every request', async () => {
    const { urls, client } = pages([2, 2, 1]);
    const result = await collectPages(client, list, { status: 'delivered', limit: 2 });
    expect(result.items.map((i) => (i as { id: string }).id)).toEqual(['em_0_0', 'em_0_1', 'em_1_0', 'em_1_1', 'em_2_0']);
    expect(urls).toHaveLength(3);
    expect(urls.map((u) => u.searchParams.get('cursor'))).toEqual([null, 'c1', 'c2']);
    expect(urls.every((u) => u.searchParams.get('status') === 'delivered' && u.searchParams.get('limit') === '2')).toBe(true);
    expect(result.meta).toEqual({ status: 200, request_id: 'req_2', idempotent_replayed: false });
  });

  it('stops at maxItems', async () => {
    const { urls, client } = pages([2, 2, 1]);
    const result = await collectPages(client, list, {}, 2);
    expect(result.items).toHaveLength(2);
    expect(urls).toHaveLength(1);
  });
});
