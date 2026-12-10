// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it, vi } from 'vitest';
import { fakeKeychain, harness, json, reatch } from './harness.ts';

const USAGE = { object: 'usage', plan: { name: 'free', volume: 3000 }, monthly: { used: 12, limit: 3000 } };
const FORBIDDEN = (): Response => json({ error: { type: 'permission_denied', code: 'permission_denied', message: 'no' } }, 403);

describe('whoami', () => {
  it('reports a key from the flag', async () => {
    vi.stubEnv('REATCH_API_KEY', 'rch_test_envkey0000');
    vi.stubEnv('REATCH_BASE_URL', '');
    const h = harness(() => json(USAGE));
    expect(await reatch(h, 'whoami', '--api-key', 'rch_live_flagkey1234')).toBe(0);
    expect(h.stdout()).toContain('flag');
    expect(h.stdout()).toContain('rch_live_…1234');
    expect(h.stdout()).toContain('live');
    expect(h.stdout()).toContain('https://api.reatch.eu');
    expect(h.stdout() + h.stderr()).not.toContain('flagkey');
    vi.unstubAllEnvs();
  });

  it('reports the environment and the usage', async () => {
    vi.stubEnv('REATCH_API_KEY', 'rch_test_envkey0000');
    vi.stubEnv('REATCH_BASE_URL', 'http://127.0.0.1:9');
    const h = harness(() => json(USAGE));
    expect(await reatch(h, 'whoami', '--json')).toBe(0);
    expect(JSON.parse(h.stdout())).toEqual({
      source: 'environment', key: 'rch_test_…0000', mode: 'test', base_url: 'http://127.0.0.1:9', usage: USAGE,
    });
    expect(h.stdout() + h.stderr()).not.toContain('envkey');
    vi.unstubAllEnvs();
  });

  it('reports the keychain, and a sending-only key on 403', async () => {
    vi.stubEnv('REATCH_API_KEY', '');
    vi.stubEnv('REATCH_BASE_URL', '');
    const h = harness(FORBIDDEN, { keychain: fakeKeychain('rch_live_stored9876') });
    expect(await reatch(h, 'whoami')).toBe(0);
    expect(h.stdout()).toContain('keychain');
    expect(h.stdout()).toContain('sending-only key');
    const j = harness(FORBIDDEN, { keychain: fakeKeychain('rch_live_stored9876') });
    expect(await reatch(j, 'whoami', '--json')).toBe(0);
    expect(JSON.parse(j.stdout())).toMatchObject({ source: 'keychain', usage: null });
    vi.unstubAllEnvs();
  });

  it('exits 2 without a key', async () => {
    vi.stubEnv('REATCH_API_KEY', '');
    const h = harness();
    expect(await reatch(h, 'whoami')).toBe(2);
    expect(h.seen).toHaveLength(0);
    vi.unstubAllEnvs();
  });
});
