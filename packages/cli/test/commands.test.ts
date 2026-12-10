// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it } from 'vitest';
import { operations } from '@reatch/tools-core';
import { commandWords } from '../src/commands.ts';
import { harness, json, reatch, useKey } from './harness.ts';

useKey();

function kebab(segment: string): string {
  return segment.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

describe('command tree', () => {
  it('has the named commands', async () => {
    const h = harness();
    expect(await reatch(h, 'api-keys', 'create', '--name', 'ci')).toBe(0);
    expect(h.seen[0]).toMatchObject({ method: 'POST' });
    expect(h.seen[0]?.url.pathname).toBe('/v1/api-keys');
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ name: 'ci' });

    await reatch(h, 'webhooks', 'deliveries', 'attempts', 'list', 'wh_1', 'dl_2');
    expect(h.seen[1]?.url.pathname).toBe('/v1/webhooks/wh_1/deliveries/dl_2/attempts');

    await reatch(h, 'webhooks', 'rotate-secret', 'wh_1');
    expect(h.seen[2]).toMatchObject({ method: 'POST' });
    expect(h.seen[2]?.url.pathname).toBe('/v1/webhooks/wh_1/rotate-secret');

    const withToken = harness(undefined, { stdin: 'tok\n' });
    await reatch(withToken, 'domains', 'dns-setup', 'cloudflare', 'dom_1', '--api-token-stdin');
    expect(withToken.seen[0]?.url.pathname).toBe('/v1/domains/dom_1/dns-setup/cloudflare');
  });

  it('reaches all 54 SDK methods', async () => {
    expect(operations).toHaveLength(54);
    for (const op of operations) {
      const words = op.sdkMethod.split('.').map(kebab);
      expect(commandWords(op)).toEqual(words);
      const h = harness(() => json({ object: 'list', data: [], has_more: false, next_cursor: null }));
      const code = await reatch(h, ...words, ...op.pathParams.map((p) => `${p}_v`), '--help');
      expect(code, op.sdkMethod).toBe(0);
      expect(h.stdout()).toContain(op.summary);
      expect(h.seen).toHaveLength(0);
    }
  });

  it('sends a request for every operation with its positionals', async () => {
    for (const op of operations) {
      if (op.response === 'binary') continue;
      const h = harness(() => json({ object: 'list', data: [], has_more: false, next_cursor: null }), { stdin: 'secret\n' });
      const words = op.sdkMethod.split('.').map(kebab);
      const credential = op.sdkMethod === 'domains.dnsSetup.cloudflare' ? ['--api-token-stdin'] : [];
      const code = await reatch(h, ...words, ...op.pathParams.map((p) => `${p}_v`), '--data', '{}', ...credential);
      expect(code, op.sdkMethod).toBe(0);
      expect(h.seen, op.sdkMethod).toHaveLength(1);
      expect(h.seen[0]?.method).toBe(op.method);
    }
  });

  it('rejects an unknown command with a hint', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'frobnicate')).toBe(2);
    expect(h.stderr()).toContain('reatch help');
    expect(h.stdout()).toBe('');
    expect(await reatch(h, 'nope')).toBe(2);
    expect(h.stderr()).toContain('reatch help');
  });

  it('rejects a missing positional', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'get')).toBe(2);
    expect(h.stderr()).toContain('<id>');
    expect(h.seen).toHaveLength(0);
  });

  it('rejects an extra positional', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'get', 'a', 'b')).toBe(2);
    expect(h.seen).toHaveLength(0);
  });

  it('lists groups on help', async () => {
    const h = harness();
    expect(await reatch(h, '--help')).toBe(0);
    expect(h.stdout()).toContain('api-keys');
    expect(h.stdout()).toContain('webhooks');
    const g = harness();
    expect(await reatch(g, 'help', 'webhooks')).toBe(0);
    expect(g.stdout()).toContain('rotate-secret');
  });

  it('prints the version', async () => {
    const h = harness();
    expect(await reatch(h, '--version')).toBe(0);
    expect(h.stdout().trim()).toBe('0.1.0');
  });
});
