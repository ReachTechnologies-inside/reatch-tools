// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it, vi } from 'vitest';
import { fakeKeychain, harness, json, reatch, useKey } from './harness.ts';

useKey();

const USAGE = { object: 'usage', plan: { name: 'free', volume: 3000 }, monthly: { used: 12, limit: 3000 } };
const problem = (status: number, type: string): Response => json({ error: { type, code: type, message: 'no' } }, status);

describe('login', () => {
  it('login trims the key', async () => {
    const kc = fakeKeychain();
    const h = harness(() => json(USAGE), { stdin: '  rch_test_abc\n', keychain: kc });
    expect(await reatch(h, 'login')).toBe(0);
    expect(kc.stored).toBe('rch_test_abc');
    expect(h.seen).toHaveLength(1);
    expect(h.seen[0]?.url.pathname).toBe('/v1/usage');
    expect(h.seen[0]?.headers.get('authorization')).toBe('Bearer rch_test_abc');
    expect(h.stdout() + h.stderr()).not.toContain('rch_test_abc');
  });

  it('says on stderr that REATCH_API_KEY takes precedence, only when it is set', async () => {
    const note = 'REATCH_API_KEY is set and takes precedence over the stored key.';
    const withEnv = harness(() => json(USAGE), { stdin: 'rch_test_abc\n', keychain: fakeKeychain() });
    expect(await reatch(withEnv, 'login')).toBe(0);
    expect(withEnv.stderr()).toContain(note);
    vi.stubEnv('REATCH_API_KEY', '');
    const without = harness(() => json(USAGE), { stdin: 'rch_test_abc\n', keychain: fakeKeychain() });
    expect(await reatch(without, 'login')).toBe(0);
    expect(without.stderr()).not.toContain(note);
  });

  it('login refuses bad prefix', async () => {
    for (const stdin of ['sk_123\n', '', '   \n', 'rch_live_\n', 'rch_test_  \n']) {
      const kc = fakeKeychain();
      const h = harness(() => json(USAGE), { stdin, keychain: kc });
      expect(await reatch(h, 'login'), stdin).toBe(2);
      expect(kc.calls.filter((c) => c === 'set')).toEqual([]);
      expect(h.seen).toHaveLength(0);
      expect(h.stderr()).not.toContain('sk_123');
    }
  });

  it('stores nothing on 401', async () => {
    const kc = fakeKeychain();
    const h = harness(() => problem(401, 'authentication_error'), { stdin: 'rch_live_bad\n', keychain: kc });
    expect(await reatch(h, 'login')).toBe(1);
    expect(kc.stored).toBeNull();
  });

  it('stores a restricted key on 403 and says so', async () => {
    const kc = fakeKeychain();
    const h = harness(() => problem(403, 'permission_denied'), { stdin: 'rch_live_send\n', keychain: kc });
    expect(await reatch(h, 'login')).toBe(0);
    expect(kc.stored).toBe('rch_live_send');
    expect(h.stdout()).toMatch(/restricted/);
    expect(h.stdout()).toMatch(/sending-only/);
  });

  it('exits 2 pointing to REATCH_API_KEY without a keychain, before any request', async () => {
    const kc = fakeKeychain(null, false);
    const h = harness(() => json(USAGE), { stdin: 'rch_test_abc\n', keychain: kc });
    expect(await reatch(h, 'login')).toBe(2);
    expect(h.stderr()).toContain('REATCH_API_KEY');
    expect(h.seen).toHaveLength(0);
  });
});

describe('login and logout without a usable backend or with --api-key', () => {
  it('refuses --api-key', async () => {
    const kc = fakeKeychain();
    const h = harness(() => json(USAGE), { stdin: 'rch_test_abc\n', keychain: kc });
    expect(await reatch(h, 'login', '--api-key', 'rch_test_abc')).toBe(2);
    expect(h.seen).toHaveLength(0);
    expect(kc.stored).toBeNull();
    expect(h.stderr()).not.toContain('rch_test_abc');
  });

  it('logout without a keychain exits 2 with the same hint', async () => {
    const h = harness(undefined, { keychain: fakeKeychain(null, false) });
    expect(await reatch(h, 'logout')).toBe(2);
    expect(h.stderr()).toContain('REATCH_API_KEY');
  });
});

describe('logout', () => {
  it('deletes, then says nothing was stored', async () => {
    const kc = fakeKeychain('rch_test_abc');
    const h = harness(undefined, { keychain: kc });
    expect(await reatch(h, 'logout')).toBe(0);
    expect(h.stdout()).toContain('Logged out');
    expect(kc.stored).toBeNull();
    const h2 = harness(undefined, { keychain: kc });
    expect(await reatch(h2, 'logout')).toBe(0);
    expect(h2.stdout()).toContain('No key was stored');
  });
});
