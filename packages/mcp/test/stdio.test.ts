// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// The built `reatch-mcp` as a real process: `beforeAll` builds the package (only this one, so it never
// races the CLI's process test), then the SDK's stdio client spawns `node packages/mcp/dist/bin.js` with
// REATCH_BASE_URL on a fake API on 127.0.0.1 (`node:http`). No other host is reached.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { spawnSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const BIN = fileURLToPath(new URL('../dist/bin.js', import.meta.url));
const KEY = 'rch_test_stdio000000';
const EMAIL = { object: 'email', id: 'em_1', subject: 'Hello', to: ['a@example.org'], html: '<p>hi</p>', text: 'hi' };

const seen: string[] = [];
let api: Server;
let baseUrl: string;

function cleanEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) if (!name.startsWith('REATCH_') && value !== undefined) env[name] = value;
  return { ...env, ...extra };
}

beforeAll(async () => {
  const build = spawnSync('npm', ['run', 'build', '-w', '@reatch/mcp'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' });
  if (build.status !== 0) throw new Error(`npm run build failed:\n${build.stdout}\n${build.stderr}`);
  api = createServer((req, res) => {
    seen.push(`${req.method} ${req.url} ${req.headers.authorization}`);
    const found = req.method === 'GET' && req.url === '/v1/emails/em_1';
    res.writeHead(found ? 200 : 404, { 'content-type': 'application/json', 'reatch-request-id': 'req_stdio' });
    res.end(JSON.stringify(found ? EMAIL : { error: { type: 'not_found_error', code: 'resource_not_found', message: 'No such email.' } }));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
}, 120_000);

afterAll(async () => {
  await new Promise<void>((resolve) => (api === undefined ? resolve() : api.close(() => resolve())));
});

describe('the built reatch-mcp over stdio', () => {
  it('initializes and answers tools/call get_email', async () => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [BIN], env: cleanEnv({ REATCH_API_KEY: KEY, REATCH_BASE_URL: baseUrl }), stderr: 'pipe' });
    let stderr = '';
    transport.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(transport);
    expect(client.getServerVersion()).toEqual({ name: 'reatch', version: '0.1.0' });
    const result = (await client.callTool({ name: 'get_email', arguments: { id: 'em_1' } })) as CallToolResult;
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ object: 'email', id: 'em_1', subject: 'Hello', to: ['a@example.org'] });
    expect(result._meta).toEqual({ reatch: { status: 200, request_id: 'req_stdio', idempotent_replayed: false } });
    expect(seen).toEqual([`GET /v1/emails/em_1 Bearer ${KEY}`]);
    await client.close();
    expect(stderr).toBe('');
  }, 20_000);

  it('prints the version and help on stdout, and exits 2 with the usage on stderr for an unknown flag', () => {
    const run = (...args: string[]) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: cleanEnv({}) });
    const version = run('--version');
    expect(version.status).toBe(0);
    expect(version.stdout).toBe('0.1.0\n');
    const help = run('--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('--allow-destructive');
    expect(help.stdout).toContain('REATCH_API_KEY');
    const bad = run('--nope');
    expect(bad.status).toBe(2);
    expect(bad.stdout).toBe('');
    expect(bad.stderr).toContain('--nope');
    expect(bad.stderr).toContain('Usage: reatch-mcp');
    const badTimeout = run('--timeout', 'soon');
    expect(badTimeout.status).toBe(2);
    expect(badTimeout.stderr).toContain('--timeout');
  });
});
