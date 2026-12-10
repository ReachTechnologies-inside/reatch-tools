// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it, vi } from 'vitest';
import { harness, json, reatch, useKey } from './harness.ts';

useKey();

const email = { object: 'email', id: 'em_1', to: ['a@b.c', 'd@e.f'], subject: 'Hi', last_event: 'delivered', created_at: '2026-12-10T08:00:00Z', unknown_field: { x: 1 } };
const page = (more: boolean) => ({ object: 'list', data: [email], has_more: more, next_cursor: more ? 'cur_2' : null, prev_cursor: null });

describe('--json', () => {
  it('prints exactly the response JSON', async () => {
    const h = harness(() => json(email));
    expect(await reatch(h, 'emails', 'get', 'em_1', '--json')).toBe(0);
    expect(JSON.parse(h.stdout())).toEqual(email);
    expect(h.stderr()).toBe('');
  });

  it('prints a page as its envelope', async () => {
    const h = harness(() => json(page(true)));
    await reatch(h, 'emails', 'list', '--json');
    expect(JSON.parse(h.stdout())).toEqual(page(true));
  });

  it('prints --all as an array of items', async () => {
    const h = harness((_s, i) => json({ ...page(i === 0), data: [{ id: `em_${i}` }] }));
    expect(await reatch(h, 'emails', 'list', '--all', '--json')).toBe(0);
    expect(JSON.parse(h.stdout())).toEqual([{ id: 'em_0' }, { id: 'em_1' }]);
    expect(h.seen).toHaveLength(2);
  });

  it('stops --all at --max-items', async () => {
    const h = harness((_s, i) => json({ ...page(true), data: [{ id: `a${i}` }, { id: `b${i}` }] }));
    await reatch(h, 'emails', 'list', '--all', '--max-items', '3', '--json');
    expect(JSON.parse(h.stdout())).toHaveLength(3);
    expect(await reatch(h, 'emails', 'list', '--max-items', '3')).toBe(2);
  });

  it('wraps data and meta with --meta', async () => {
    const h = harness(() => json(email, 200, { 'idempotent-replayed': 'true' }));
    await reatch(h, 'emails', 'get', 'em_1', '--json', '--meta');
    expect(JSON.parse(h.stdout())).toEqual({ data: email, meta: { status: 200, request_id: 'req_test', idempotent_replayed: true } });
  });

  it('prints a request line on stderr for --meta without --json', async () => {
    const h = harness(() => json(email));
    await reatch(h, 'emails', 'get', 'em_1', '--meta');
    expect(h.stderr()).toContain('request req_test');
    expect(h.stdout()).not.toContain('request req_test');
  });
});

describe('human output', () => {
  it('shows an object as a key/value table with nested JSON', async () => {
    const h = harness(() => json(email));
    await reatch(h, 'emails', 'get', 'em_1');
    const lines = h.stdout().trimEnd().split('\n');
    expect(lines.find((l) => l.startsWith('id'))).toMatch(/^id\s+em_1$/);
    expect(lines.find((l) => l.startsWith('to'))).toContain('["a@b.c","d@e.f"]');
    expect(lines.find((l) => l.startsWith('unknown_field'))).toContain('{"x":1}');
  });

  it('uses the email column set for emails list', async () => {
    const h = harness(() => json(page(false)));
    await reatch(h, 'emails', 'list');
    const [header, row] = h.stdout().split('\n');
    expect(header?.trim().split(/\s{2,}/)).toEqual(['ID', 'TO', 'SUBJECT', 'LAST_EVENT', 'CREATED_AT']);
    expect(row).toContain('a@b.c, d@e.f');
    expect(row).toContain('delivered');
    expect(h.stdout()).not.toContain('more:');
  });

  it('uses id plus the first five scalar properties otherwise', async () => {
    const item = { object: 'x', id: 'i_1', a: 1, nested: { z: 1 }, b: 'two', c: true, d: null, e: 'five', f: 'six' };
    const h = harness(() => json({ object: 'list', data: [item], has_more: false, next_cursor: null }));
    await reatch(h, 'privacy', 'requests', 'list');
    const header = h.stdout().split('\n')[0] ?? '';
    expect(header.trim().split(/\s{2,}/)).toEqual(['ID', 'A', 'B', 'C', 'D', 'E']);
  });

  it('prints the more line when there is a next page', async () => {
    const h = harness(() => json(page(true)));
    await reatch(h, 'emails', 'list');
    expect(h.stdout().trimEnd().split('\n').pop()).toBe('more: --cursor cur_2');
  });

  it('says an api key token is shown once', async () => {
    const h = harness(() => json({ object: 'api_key', id: 'k_1', name: 'ci', token: 'rch_live_abc' }, 201));
    await reatch(h, 'api-keys', 'create', '--name', 'ci');
    expect(h.stdout()).toContain('rch_live_abc');
    expect(h.stdout()).toMatch(/will not be shown again/i);
  });

  it('has no ANSI codes off a terminal, and none with NO_COLOR or --no-color', async () => {
    const plain = harness(() => json(page(false)));
    await reatch(plain, 'emails', 'list');
    expect(plain.stdout()).not.toContain('\u001b');
    const tty = harness(() => json(page(false)), { isTTY: true });
    await reatch(tty, 'emails', 'list');
    expect(tty.stdout()).toContain('\u001b[');
    const off = harness(() => json(page(false)), { isTTY: true });
    await reatch(off, 'emails', 'list', '--no-color');
    expect(off.stdout()).not.toContain('\u001b');
    vi.stubEnv('NO_COLOR', '1');
    const env = harness(() => json(page(false)), { isTTY: true });
    await reatch(env, 'emails', 'list');
    expect(env.stdout()).not.toContain('\u001b');
  });
});

describe('review fixes: output', () => {
  it('--all --json --meta wraps the items', async () => {
    const h = harness((_s, i) => json({ ...page(i === 0), data: [{ id: `em_${i}` }] }));
    await reatch(h, 'emails', 'list', '--all', '--json', '--meta');
    expect(JSON.parse(h.stdout())).toEqual({ data: [{ id: 'em_0' }, { id: 'em_1' }], meta: { status: 200, request_id: 'req_test', idempotent_replayed: false } });
  });

  it('strips control characters and newlines from human output only', async () => {
    const evil = { object: 'email', id: 'em_1', subject: 'a\nb\u001b[31mred\u009b', note: 'x\u001b]0;t\u0007y' };
    const h = harness(() => json(evil));
    await reatch(h, 'emails', 'get', 'em_1');
    expect(h.stdout()).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    expect(h.stdout()).toContain('a b[31mred');
    const l = harness(() => json({ ...page(false), data: [evil] }));
    await reatch(l, 'emails', 'list');
    expect(l.stdout()).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    const j = harness(() => json(evil));
    await reatch(j, 'emails', 'get', 'em_1', '--json');
    expect(JSON.parse(j.stdout())).toEqual(evil);
  });
});
