// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { harness, json, reatch, useKey } from './harness.ts';

useKey();

function files(): { dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'reatch-cli-'));
  writeFileSync(join(dir, 'f.html'), '<p>Héllo</p>');
  writeFileSync(join(dir, 'f.txt'), 'Héllo');
  writeFileSync(join(dir, 'doc.pdf'), Buffer.from([0, 1, 2, 250, 255]));
  return { dir };
}

describe('emails send conveniences', () => {
  it('builds the body from files, attachments, tags and headers', async () => {
    const { dir } = files();
    const h = harness();
    const code = await reatch(
      h, 'emails', 'send', '--from', 'a@x.eu', '--to', 'b@y.eu', '--to', 'c@y.eu', '--subject', 'Hi',
      '--html-file', join(dir, 'f.html'), '--text-file', join(dir, 'f.txt'), '--attach', join(dir, 'doc.pdf'),
      '--tag', 'order=42', '--tag', 'note=a=b', '--header', 'X-Ref: 7', '--header', 'X-Url: http://x',
    );
    expect(code).toBe(0);
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({
      from: 'a@x.eu',
      to: ['b@y.eu', 'c@y.eu'],
      subject: 'Hi',
      html: '<p>Héllo</p>',
      text: 'Héllo',
      attachments: [{ filename: 'doc.pdf', content: Buffer.from([0, 1, 2, 250, 255]).toString('base64') }],
      tags: { order: '42', note: 'a=b' },
      headers: { 'X-Ref': '7', 'X-Url': 'http://x' },
    });
  });

  it('lets a convenience flag win over --data', async () => {
    const { dir } = files();
    const h = harness();
    const data = JSON.stringify({ from: 'a@x.eu', to: ['b@y.eu'], subject: 's', html: 'old', tags: { a: '1' } });
    expect(await reatch(h, 'emails', 'send', '--data', data, '--html-file', join(dir, 'f.html'), '--tag', 'b=2')).toBe(0);
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ from: 'a@x.eu', to: ['b@y.eu'], subject: 's', html: '<p>Héllo</p>', tags: { b: '2' } });
  });

  it('rejects a tag without = or a header without :', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'send', '--tag', 'order')).toBe(2);
    expect(await reatch(h, 'emails', 'send', '--header', 'nocolon')).toBe(2);
    expect(h.seen).toHaveLength(0);
  });

  it('rejects --html with --html-file and --text with --text-file', async () => {
    const { dir } = files();
    const h = harness();
    expect(await reatch(h, 'emails', 'send', '--html', 'x', '--html-file', join(dir, 'f.html'))).toBe(2);
    expect(await reatch(h, 'emails', 'send', '--text', 'x', '--text-file', join(dir, 'f.txt'))).toBe(2);
    expect(h.seen).toHaveLength(0);
  });

  it('reports an unreadable file as a usage error before any request', async () => {
    const h = harness();
    expect(await reatch(h, 'emails', 'send', '--attach', '/nonexistent/file.pdf')).toBe(2);
    expect(h.seen).toHaveLength(0);
  });
});

describe('binary and credential conveniences', () => {
  it('writes an export to stdout with --output -', async () => {
    const h = harness(() => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'application/zip' } }));
    expect(await reatch(h, 'privacy', 'exports', 'download', 'exp_1', '--output', '-')).toBe(0);
    expect(h.out.join('')).toBe(Buffer.from([1, 2, 3]).toString('utf8'));
  });

  it('puts the metadata of a download on stderr as JSON with --json --meta', async () => {
    const respond = () => new Response('a,b\n', { status: 200, headers: { 'content-type': 'text/csv', 'reatch-request-id': 'req_dl' } });
    const h = harness(respond);
    expect(await reatch(h, 'privacy', 'exports', 'download', 'exp_1', '--output', '-', '--json', '--meta')).toBe(0);
    expect(h.stdout()).toBe('a,b\n');
    expect(JSON.parse(h.stderr())).toEqual({ meta: { status: 200, request_id: 'req_dl', idempotent_replayed: false } });
    const { dir } = files();
    const f = harness(respond);
    expect(await reatch(f, 'privacy', 'exports', 'download', 'exp_1', '--output', join(dir, 'o.csv'), '--json', '--meta')).toBe(0);
    expect(f.stdout()).toBe('');
    expect(JSON.parse(f.stderr()).meta.request_id).toBe('req_dl');
  });

  it('keeps the saved note off stdout with --json', async () => {
    const { dir } = files();
    const h = harness(() => new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'application/zip' } }));
    expect(await reatch(h, 'privacy', 'exports', 'download', 'exp_1', '--output', join(dir, 'o.zip'), '--json')).toBe(0);
    expect(h.stdout()).toBe('');
    expect(h.stderr()).toContain('Saved 1 bytes');
  });

  it('writes an export to a file with --output', async () => {
    const { dir } = files();
    const target = join(dir, 'export.zip');
    const h = harness(() => new Response(new Uint8Array([9, 8, 7]), { status: 200, headers: { 'content-type': 'application/zip' } }));
    expect(await reatch(h, 'privacy', 'exports', 'download', 'exp_1', '--output', target)).toBe(0);
    const { readFileSync } = await import('node:fs');
    expect([...readFileSync(target)]).toEqual([9, 8, 7]);
  });

  it('refuses a terminal without --output, before the request', async () => {
    const h = harness(undefined, { isTTY: true });
    expect(await reatch(h, 'privacy', 'exports', 'download', 'exp_1')).toBe(2);
    expect(h.seen).toHaveLength(0);
  });

  it('reads the api token from stdin with --api-token-stdin', async () => {
    const h = harness(undefined, { stdin: ' cf_secret\n' });
    expect(await reatch(h, 'domains', 'dns-setup', 'cloudflare', 'dom_1', '--api-token-stdin')).toBe(0);
    expect(JSON.parse(h.seen[0]?.body ?? '')).toEqual({ api_token: 'cf_secret' });
  });

  it('refuses the api token without the flag on a non-terminal, and in --data', async () => {
    const h = harness(undefined, { stdin: 'cf_secret' });
    expect(await reatch(h, 'domains', 'dns-setup', 'cloudflare', 'dom_1')).toBe(2);
    expect(await reatch(h, 'domains', 'dns-setup', 'cloudflare', 'dom_1', '--data', '{"api_token":"x"}', '--api-token-stdin')).toBe(2);
    expect(h.seen).toHaveLength(0);
    expect(h.stderr()).not.toContain('cf_secret');
  });
});
