// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it, vi } from 'vitest';
import { emptyKeychain, harness, json, reatch, useKey } from './harness.ts';

useKey();

const apiError = (status: number) =>
  json({ error: { type: 'invalid_request_error', code: 'validation_failed', message: 'Subject is required', param: 'subject' } }, status);

describe('errors', () => {
  it('json error keeps stdout empty', async () => {
    const h = harness(() => apiError(422));
    expect(await reatch(h, 'emails', 'send', '--json', '--from', 'a@b.c')).toBe(1);
    expect(h.stdout()).toBe('');
    const body = JSON.parse(h.stderr());
    expect(body.error).toMatchObject({ status: 422, code: 'validation_failed', request_id: 'req_test' });
    expect(Object.keys(body.error)).toHaveLength(13);
  });

  it('prints the human error line', async () => {
    const h = harness(() => apiError(422));
    expect(await reatch(h, 'emails', 'send', '--from', 'a@b.c')).toBe(1);
    expect(h.stderr().trim()).toBe('Error: Subject is required (invalid_request_error, validation_failed, request req_test)');
    expect(h.stdout()).toBe('');
  });

  it('exits 3 on a connection failure', async () => {
    const h = harness(() => {
      throw new TypeError('fetch failed');
    });
    expect(await reatch(h, 'emails', 'get', 'em_1', '--max-retries', '0')).toBe(3);
    expect(h.stdout()).toBe('');
    expect(h.stderr()).toContain('Error:');
  });

  it('refuses dot segments as path values and sends nothing', async () => {
    for (const value of ['..', '.']) {
      const h = harness();
      expect(await reatch(h, 'emails', 'get', value), value).toBe(2);
      expect(h.stderr()).toContain('must be a non-empty string other than "." and ".."');
      expect(h.seen).toHaveLength(0);
    }
  });

  it('refuses without a key and names both remedies', async () => {
    vi.stubEnv('REATCH_API_KEY', '');
    const h = harness(undefined, { keychain: emptyKeychain() });
    expect(await reatch(h, 'emails', 'get', 'em_1')).toBe(2);
    expect(h.stderr()).toContain('REATCH_API_KEY');
    expect(h.stderr()).toContain('reatch login');
    expect(h.seen).toHaveLength(0);
  });

  it('reports a missing key as the SDK ConfigurationError, like the SDKs', async () => {
    vi.stubEnv('REATCH_API_KEY', '');
    const h = harness(undefined, { keychain: emptyKeychain() });
    expect(await reatch(h, 'domains', 'list', '--json')).toBe(2);
    const { error } = JSON.parse(h.stderr());
    expect(error.class).toBe('ConfigurationError');
    expect(error.message).toContain('REATCH_API_KEY');
    expect(h.seen).toHaveLength(0);
  });

  it('falls back to the keychain, below flag and environment', async () => {
    vi.stubEnv('REATCH_API_KEY', '');
    const kc = harness(undefined, { keychain: emptyKeychain('rch_test_stored') });
    expect(await reatch(kc, 'emails', 'get', 'em_1')).toBe(0);
    expect(kc.seen[0]?.headers.get('authorization')).toBe('Bearer rch_test_stored');
    vi.stubEnv('REATCH_API_KEY', 'rch_test_env');
    const env = harness(undefined, { keychain: emptyKeychain('rch_test_stored') });
    await reatch(env, 'emails', 'get', 'em_1');
    expect(env.seen[0]?.headers.get('authorization')).toBe('Bearer rch_test_env');
    await reatch(env, 'emails', 'get', 'em_1', '--api-key', 'rch_test_flag');
    expect(env.seen[1]?.headers.get('authorization')).toBe('Bearer rch_test_flag');
  });

  it('prints usage errors as JSON with --json', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'nope', '--json')).toBe(2);
    expect(h.stdout()).toBe('');
    expect(JSON.parse(h.stderr()).error.class).toBe('UsageError');
  });

  it('--all failure prints nothing', async () => {
    const h = harness((_s, i) =>
      i < 2 ? json({ object: 'list', data: [{ id: `em_${i}` }], has_more: true, next_cursor: `c${i + 1}` }) : json({ error: { type: 'api_error', code: 'internal', message: 'boom' } }, 500),
    );
    expect(await reatch(h, 'emails', 'list', '--all', '--max-retries', '0')).toBe(1);
    expect(h.stdout()).toBe('');
    expect(h.stderr()).toContain('boom');
    const j = harness((_s, i) => (i < 2 ? json({ object: 'list', data: [{ id: 'x' }], has_more: true, next_cursor: 'c' }) : apiError(500)));
    expect(await reatch(j, 'emails', 'list', '--all', '--json', '--max-retries', '0')).toBe(1);
    expect(j.stdout()).toBe('');
  });
});

describe('review fixes: errors', () => {
  it('reports a keychain failure as a configuration problem', async () => {
    vi.stubEnv('REATCH_API_KEY', '');
    const kc = { ...emptyKeychain(), get: async () => { throw new Error('secret rch_live_leak'); } };
    const h = harness(undefined, { keychain: kc });
    expect(await reatch(h, 'emails', 'get', 'em_1')).toBe(2);
    expect(h.stderr()).toContain('keychain');
    expect(h.stderr()).not.toContain('No API key');
    expect(h.stderr()).not.toContain('rch_live_leak');
    expect(h.seen).toHaveLength(0);
    const j = harness(undefined, { keychain: kc });
    expect(await reatch(j, 'emails', 'get', 'em_1', '--json')).toBe(2);
    expect(JSON.parse(j.stderr()).error.class).toBe('ConfigurationError');
  });

  it('refuses a binary download to a terminal before any request', async () => {
    const h = harness(undefined, { isTTY: true });
    expect(await reatch(h, 'privacy', 'exports', 'download', 'ex_1')).toBe(2);
    expect(h.seen).toHaveLength(0);
    expect(h.stdout()).toBe('');
  });

  it('a bare group with --json is a usage error', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', '--json')).toBe(2);
    expect(h.stdout()).toBe('');
    expect(JSON.parse(h.stderr()).error.class).toBe('UsageError');
    const plain = harness();
    expect(await reatch(plain, 'emails')).toBe(0);
  });
});
