// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// `--http` on 127.0.0.1 with an ephemeral port. Raw requests go through `node:http` so the test controls
// the Host and Origin headers; the round trip uses the SDK's Streamable HTTP client.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import crypto from 'node:crypto';
import { request } from 'node:http';
import { connect as netConnect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, startHttp } from '../src/index.ts';

const TOKEN = 'a-token-set-in-the-environment-0123456789';
const INIT = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '0' } },
};

let running: { url: string; close(): Promise<void> } | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await running?.close();
  running = undefined;
});

/** Starts the server with TOKEN, or with a generated token when `token` is null. */
async function start(token: string | null = TOKEN): Promise<{ url: string; port: number; stderr: string[] }> {
  const stderr: string[] = [];
  const factory = () => createServer({ allowDestructive: false, includeContent: false }, { env: { REATCH_API_KEY: 'rch_test_x' }, stderr: { write: () => {} } });
  running = await startHttp(factory, { port: 0, ...(token === null ? {} : { token }), stderr: { write: (s: string) => void stderr.push(s) } });
  return { url: running.url, port: Number(new URL(running.url).port), stderr };
}

function raw(port: number, headers: Record<string, string>, options: { path?: string; method?: string; host?: string } = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: options.path ?? '/mcp',
        method: options.method ?? 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
        setHost: false,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8').on('data', (s: string) => (body += s));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on('error', reject);
    req.end(options.method === 'GET' ? undefined : JSON.stringify(INIT));
  });
}

describe('--http', () => {
  it('answers an authorised initialize on /mcp', async () => {
    const { port } = await start();
    const res = await raw(port, { host: `127.0.0.1:${port}`, authorization: `Bearer ${TOKEN}` });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).result.serverInfo).toEqual({ name: 'reatch', version: '0.1.0' });
    const viaLocalhost = await raw(port, { host: `localhost:${port}`, origin: `http://localhost:${port}`, authorization: `Bearer ${TOKEN}` });
    expect(viaLocalhost.status).toBe(200);
  });

  it('http refuses bad host', async () => {
    const { port } = await start();
    expect((await raw(port, { host: 'evil.test:3100', authorization: `Bearer ${TOKEN}` })).status).toBe(403);
    expect((await raw(port, { host: `evil.test:${port}`, authorization: `Bearer ${TOKEN}` })).status).toBe(403);
    expect((await raw(port, { host: '127.0.0.1', authorization: `Bearer ${TOKEN}` })).status).toBe(403);
    expect((await raw(port, { authorization: `Bearer ${TOKEN}` })).status).toBe(403);
  });

  it('http refuses foreign origin', async () => {
    const { port } = await start();
    const host = `127.0.0.1:${port}`;
    expect((await raw(port, { host, origin: 'http://evil.test', authorization: `Bearer ${TOKEN}` })).status).toBe(403);
    expect((await raw(port, { host, origin: `https://127.0.0.1:${port}`, authorization: `Bearer ${TOKEN}` })).status).toBe(403);
    expect((await raw(port, { host, origin: 'null', authorization: `Bearer ${TOKEN}` })).status).toBe(403);
    expect((await raw(port, { host, origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${TOKEN}` })).status).toBe(200);
  });

  it('http refuses bad token', async () => {
    const spy = vi.spyOn(crypto, 'timingSafeEqual');
    const { port } = await start();
    const host = `127.0.0.1:${port}`;
    expect((await raw(port, { host })).status).toBe(401);
    expect((await raw(port, { host, authorization: 'Bearer short' })).status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
    const sameLength = `${TOKEN.slice(0, -1)}X`;
    expect((await raw(port, { host, authorization: `Bearer ${sameLength}` })).status).toBe(401);
    expect(spy).toHaveBeenCalledTimes(1);
    const [a, b] = spy.mock.calls[0]!;
    expect((a as Buffer).length).toBe((b as Buffer).length);
    expect((await raw(port, { host, authorization: `Basic ${TOKEN}` })).status).toBe(401);
    expect((await raw(port, { host, authorization: TOKEN })).status).toBe(401);
  });

  it('accepts the Bearer scheme in any case (RFC 7235)', async () => {
    const { port } = await start();
    const host = `127.0.0.1:${port}`;
    expect((await raw(port, { host, authorization: `bearer ${TOKEN}` })).status).toBe(200);
    expect((await raw(port, { host, authorization: `BEARER ${TOKEN}` })).status).toBe(200);
  });

  it('serves only POST on /mcp', async () => {
    const { port } = await start();
    const auth = { host: `127.0.0.1:${port}`, authorization: `Bearer ${TOKEN}` };
    expect((await raw(port, auth, { path: '/other' })).status).toBe(404);
    expect((await raw(port, auth, { method: 'GET' })).status).toBe(405);
  });

  it('round-trips initialize and tools/list with the right token', async () => {
    const { url } = await start();
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } } }));
    expect(client.getServerVersion()).toEqual({ name: 'reatch', version: '0.1.0' });
    expect((await client.listTools()).tools).toHaveLength(38);
    await client.close();
  });

  it('prints a generated token once on stderr and never prints a set one', async () => {
    const generated = await start(null);
    const text = generated.stderr.join('');
    const token = /Bearer token: (\S+)/.exec(text)?.[1];
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(text.split(token!).length - 1).toBe(1);
    expect(text).toContain(generated.url);
    const ok = await raw(generated.port, { host: `127.0.0.1:${generated.port}`, authorization: `Bearer ${token}` });
    expect(ok.status).toBe(200);
    await running?.close();

    const set = await start(TOKEN);
    const setText = set.stderr.join('');
    expect(setText).toContain(set.url);
    expect(setText).not.toContain(TOKEN);
  });

  it('listens on 127.0.0.1 only', async () => {
    const { port } = await start();
    const others = Object.values(networkInterfaces())
      .flat()
      .filter((i) => i !== undefined && !i.internal && i.family === 'IPv4')
      .map((i) => i!.address);
    for (const address of [...others, '::1']) {
      const reached = await new Promise<boolean>((resolve) => {
        const socket = netConnect({ host: address, port, timeout: 1000 });
        socket.on('connect', () => (socket.destroy(), resolve(true)));
        socket.on('error', () => resolve(false));
        socket.on('timeout', () => (socket.destroy(), resolve(false)));
      });
      expect(reached, address).toBe(false);
    }
  });
});
