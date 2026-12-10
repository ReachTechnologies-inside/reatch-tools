// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { harness, reatch } from './harness.ts';

// Vectors copied from reatch-sdk-conformance/vectors/standard-webhooks.json (Standard Webhooks, Apache-2.0).
const SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const ID = 'msg_p5jXN8AQM9LWM0D4loKWxJek';
const TIMESTAMP = 1614265330;
const PAYLOAD = '{"test": 2432232314}';
const SIGNATURE = 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=';

function headers(signature = SIGNATURE): string[] {
  return ['--header', `webhook-id: ${ID}`, '--header', `webhook-timestamp: ${TIMESTAMP}`, '--header', `webhook-signature: ${signature}`];
}

function verifying(stdin: string, now = TIMESTAMP * 1000) {
  const h = harness(undefined, { stdin });
  h.deps.now = () => now;
  return h;
}

beforeEach(() => {
  vi.stubEnv('REATCH_WEBHOOK_SECRET', SECRET);
});
afterEach(() => vi.unstubAllEnvs());

describe('webhooks verify', () => {
  it('prints the payload as signed on success', async () => {
    const h = verifying(PAYLOAD);
    expect(await reatch(h, 'webhooks', 'verify', ...headers())).toBe(0);
    expect(h.stdout()).toBe(`${PAYLOAD}\n`);
    const j = verifying(PAYLOAD);
    expect(await reatch(j, 'webhooks', 'verify', '--json', ...headers())).toBe(0);
    expect(j.stdout()).toBe(`${PAYLOAD}\n`);
  });

  it('reads the payload from a file and the secret from --secret', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'reatch-cli-'));
    writeFileSync(join(dir, 'p.json'), PAYLOAD);
    vi.stubEnv('REATCH_WEBHOOK_SECRET', '');
    const h = verifying('');
    expect(await reatch(h, 'webhooks', 'verify', '--payload-file', join(dir, 'p.json'), '--secret', SECRET, ...headers())).toBe(0);
    expect(h.stdout()).toBe(`${PAYLOAD}\n`);
  });

  it('exits 4 on a tampered body and on a stale timestamp', async () => {
    const realNow = Date.now;
    const h = verifying(PAYLOAD.replace('2432232314', '2432232315'));
    expect(await reatch(h, 'webhooks', 'verify', ...headers())).toBe(4);
    expect(h.stdout()).toBe('');
    expect(Date.now).toBe(realNow);
    const stale = verifying(PAYLOAD, (TIMESTAMP + 3600) * 1000);
    expect(await reatch(stale, 'webhooks', 'verify', ...headers())).toBe(4);
  });

  it('exits 2 on a malformed secret or a missing one', async () => {
    vi.stubEnv('REATCH_WEBHOOK_SECRET', 'whsec_!!!');
    expect(await reatch(verifying(PAYLOAD), 'webhooks', 'verify', ...headers())).toBe(2);
    vi.stubEnv('REATCH_WEBHOOK_SECRET', '');
    expect(await reatch(verifying(PAYLOAD), 'webhooks', 'verify', ...headers())).toBe(2);
  });

  it('exits 2 for a terminal stdin without --payload-file, and restores Date.now', async () => {
    const real = Date.now;
    const h = verifying(PAYLOAD);
    await reatch(h, 'webhooks', 'verify', ...headers());
    expect(Date.now).toBe(real);
    const tty = harness();
    (tty.deps as { stdin: unknown }).stdin = Object.assign(new (await import('node:stream')).PassThrough(), { isTTY: true });
    expect(await reatch(tty, 'webhooks', 'verify', ...headers())).toBe(2);
  });
});
