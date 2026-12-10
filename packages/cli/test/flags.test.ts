// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { operations } from '@reatch/tools-core';
import { flagCollisions } from '../src/flags.ts';
import { harness, json, reatch, useKey } from './harness.ts';

useKey();

describe('flags', () => {
  it('turns query flags into the query string', async () => {
    const h = harness(() => json({ object: 'list', data: [], has_more: false, next_cursor: null }));
    expect(await reatch(h, 'emails', 'list', '--status', 'failed', '--limit', '5')).toBe(0);
    expect(h.seen[0]?.method).toBe('GET');
    expect(h.seen[0]?.url.pathname).toBe('/v1/emails');
    expect([...(h.seen[0]?.url.searchParams.entries() ?? [])].sort()).toEqual([['limit', '5'], ['status', 'failed']]);
  });

  it('keeps the wire name for kebab flags', async () => {
    const h = harness(() => json({ object: 'list', data: [], has_more: false, next_cursor: null }));
    await reatch(h, 'emails', 'list', '--domain-id', 'dom_1', '--created-after', '2026-12-10T09:00:00+01:00');
    expect(h.seen[0]?.url.searchParams.get('domain_id')).toBe('dom_1');
    expect(h.seen[0]?.url.searchParams.get('created_after')).toBe('2026-12-10T08:00:00.000Z');
  });

  it('handles booleans and their --no- form', async () => {
    const h = harness();
    await reatch(h, 'privacy', 'erasures', 'create', '--email', 'a@b.c', '--keep-suppression');
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ email: 'a@b.c', keep_suppression: true });
    await reatch(h, 'privacy', 'erasures', 'create', '--email', 'a@b.c', '--no-keep-suppression');
    expect(JSON.parse(h.seen[1]?.body ?? '')).toEqual({ email: 'a@b.c', keep_suppression: false });
  });

  it('collects a repeated array flag, including a scalar-or-array one', async () => {
    const h = harness();
    await reatch(h, 'webhooks', 'create', '--url', 'https://x.test/h', '--events', 'email.sent', '--events', 'email.bounced');
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ url: 'https://x.test/h', events: ['email.sent', 'email.bounced'] });
    await reatch(h, 'emails', 'send', '--from', 'a@b.c', '--to', 'x@y.z', '--to', 'q@y.z', '--subject', 'S');
    expect(JSON.parse(h.seen[1]?.body ?? '')).toMatchObject({ to: ['x@y.z', 'q@y.z'] });
  });

  it('parses numbers by schema and refuses garbage', async () => {
    const h = harness();
    expect(await reatch(h, 'privacy', 'retention', 'update', '--content-days', '30')).toBe(0);
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ content_days: 30 });
    expect(await reatch(h, 'privacy', 'retention', 'update', '--content-days', 'abc')).toBe(2);
    expect(await reatch(h, 'emails', 'list', '--limit', '1.5')).toBe(2);
    expect(h.seen).toHaveLength(1);
    expect(h.stderr()).toContain('--limit');
  });

  it('lets a flag override --data', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'send', '--data', '{"subject":"A","from":"a@b.c"}', '--subject', 'B')).toBe(0);
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ subject: 'B', from: 'a@b.c' });
  });

  it('reads --data @file and --data -', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'reatch-cli-'));
    const file = join(dir, 'in.json');
    writeFileSync(file, '{"name":"from-file"}');
    const h = harness();
    expect(await reatch(h, 'api-keys', 'create', '--data', `@${file}`)).toBe(0);
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ name: 'from-file' });
    const s = harness(undefined, { stdin: '{"name":"from-stdin"}' });
    expect(await reatch(s, 'api-keys', 'create', '--data', '-')).toBe(0);
    expect(JSON.parse(s.seen[0]?.body ?? '')).toEqual({ name: 'from-stdin' });
  });

  it('refuses invalid or non-object --data', async () => {
    const h = harness();
    expect(await reatch(h, 'api-keys', 'create', '--data', '{nope')).toBe(2);
    expect(await reatch(h, 'api-keys', 'create', '--data', '[1]')).toBe(2);
    expect(await reatch(h, 'api-keys', 'create', '--data', '@/nonexistent/file.json')).toBe(2);
    expect(h.seen).toHaveLength(0);
  });

  it('gives api_token no flag', async () => {
    const h = harness();
    expect(await reatch(h, 'domains', 'dns-setup', 'cloudflare', 'dom_1', '--api-token', 'secret')).toBe(2);
    expect(h.seen).toHaveLength(0);
  });

  it('refuses an unknown flag and a value-less flag', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'list', '--bogus')).toBe(2);
    expect(await reatch(h, 'emails', 'list', '--status')).toBe(2);
    expect(await reatch(h, 'emails', 'get', 'x', '--all')).toBe(2);
  });

  it('sends --idempotency-key on POST only', async () => {
    const h = harness();
    await reatch(h, 'api-keys', 'create', '--name', 'n', '--idempotency-key', 'idem-1');
    expect(h.seen[0]?.headers.get('idempotency-key')).toBe('idem-1');
    expect(await reatch(h, 'emails', 'list', '--idempotency-key', 'x')).toBe(2);
  });

  it('applies global flags', async () => {
    const h = harness();
    await reatch(h, '--api-key', 'rch_test_flag', 'emails', 'get', 'em_1', '--base-url', 'https://api.example.test');
    expect(h.seen[0]?.headers.get('authorization')).toBe('Bearer rch_test_flag');
    expect(h.seen[0]?.url.origin).toBe('https://api.example.test');
    expect(await reatch(h, 'emails', 'get', 'em_1', '--max-retries', '-1')).toBe(2);
    expect(await reatch(h, 'emails', 'get', 'em_1', '--max-retries', 'x')).toBe(2);
    expect(await reatch(h, 'emails', 'get', 'em_1', '--timeout', '0')).toBe(2);
    expect(await reatch(h, 'emails', 'get', 'em_1', '--timeout', '2.5')).toBe(0);
  });

  it('has no generated flag that collides with a global one', () => {
    expect(flagCollisions()).toEqual([]);
    expect(operations.length).toBe(54);
  });
});

describe('review fixes: flags', () => {
  it('flag replaces --data for arrays and booleans', async () => {
    const h = harness();
    await reatch(h, 'emails', 'send', '--data', '{"to":["a@b.c"]}', '--to', 'x@y.z');
    expect(JSON.parse(h.seen[0]?.body ?? '').to).toEqual(['x@y.z']);
    await reatch(h, 'privacy', 'erasures', 'create', '--data', '{"email":"a@b.c","keep_suppression":true}', '--no-keep-suppression');
    expect(JSON.parse(h.seen[1]?.body ?? '').keep_suppression).toBe(false);
  });

  it('refuses meaningless negated and positive forms', async () => {
    for (const flag of ['--color', '--no-json', '--no-meta', '--no-all', '--no-help', '--no-status', '--no-limit']) {
      const h = harness();
      expect(await reatch(h, 'emails', 'list', flag), flag).toBe(2);
      expect(h.seen).toHaveLength(0);
    }
    const ok = harness();
    expect(await reatch(ok, 'emails', 'list', '--no-color')).toBe(0);
  });

  it('refuses --data - on a terminal', async () => {
    const h = harness(undefined, { stdin: '' });
    h.deps.stdin = Object.assign(Object.create(null), { isTTY: true }) as unknown as NodeJS.ReadableStream;
    expect(await reatch(h, 'api-keys', 'create', '--data', '-')).toBe(2);
    expect(h.stderr()).toContain('reads JSON from a pipe');
    expect(h.seen).toHaveLength(0);
  });

  it('refuses --all with --idempotency-key', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'search', '--all', '--idempotency-key', 'k')).toBe(2);
    expect(h.seen).toHaveLength(0);
  });
});
