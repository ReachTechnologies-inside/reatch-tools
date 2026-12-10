// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// The built `reatch` as a real process (design §7.1): `beforeAll` builds the CLI (only it, so it never
// races the MCP stdio test's build), so the test always runs the bundle the sources make today, then each case spawns `node packages/cli/dist/bin.js` against a
// fake API on 127.0.0.1 (`node:http`), named through REATCH_BASE_URL. No other host is reached.

import { spawn, spawnSync } from 'node:child_process';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = fileURLToPath(new URL('../packages/cli/dist/bin.js', import.meta.url));
const KEY = 'rch_test_process0000';

interface Seen {
  method: string;
  url: string;
  authorization: string | undefined;
}

const seen: Seen[] = [];
let server: Server;
let baseUrl: string;

function answer(req: IncomingMessage): { status: number; body: unknown } {
  if (req.method === 'GET' && req.url === '/v1/emails/em_1') {
    return { status: 200, body: { object: 'email', id: 'em_1', subject: 'Hello', to: ['a@example.org'] } };
  }
  return { status: 404, body: { error: { type: 'not_found_error', code: 'resource_not_found', message: 'No email with this id.', param: null } } };
}

beforeAll(async () => {
  const build = spawnSync('npm', ['run', 'build', '-w', '@reatch/cli'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' });
  if (build.status !== 0) throw new Error(`npm run build failed:\n${build.stdout}\n${build.stderr}`);

  server = createServer((req, res) => {
    seen.push({ method: req.method ?? '', url: req.url ?? '', authorization: req.headers.authorization });
    req.resume();
    req.on('end', () => {
      const { status, body } = answer(req);
      res.writeHead(status, { 'content-type': 'application/json', 'reatch-request-id': `req_${seen.length}` });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);

afterAll(async () => {
  await new Promise<void>((resolve) => (server === undefined ? resolve() : server.close(() => resolve())));
});

/** Runs the built CLI with the fake API's URL and a test key in the environment (none of the parent's REATCH_*). */
function reatch(...args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const env: Record<string, string | undefined> = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('REATCH_')));
  Object.assign(env, { REATCH_API_KEY: KEY, REATCH_BASE_URL: baseUrl, NO_COLOR: '1' });
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (s: string) => (stdout += s));
    child.stderr.setEncoding('utf8').on('data', (s: string) => (stderr += s));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

describe('the built reatch', () => {
  it('prints the API JSON of `emails get em_1 --json` and exits 0', async () => {
    seen.length = 0;
    const { code, stdout, stderr } = await reatch('emails', 'get', 'em_1', '--json');
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ object: 'email', id: 'em_1', subject: 'Hello', to: ['a@example.org'] });
    expect(seen).toEqual([{ method: 'GET', url: '/v1/emails/em_1', authorization: `Bearer ${KEY}` }]);
  });

  it('exits 1 on a 404, with the error JSON on stderr and nothing on stdout', async () => {
    const { code, stdout, stderr } = await reatch('emails', 'get', 'em_404', '--json');
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(JSON.parse(stderr).error).toMatchObject({ class: 'NotFoundError', status: 404, code: 'resource_not_found', request_id: expect.stringMatching(/^req_/) });
  });

  it('prints the version with --version', async () => {
    const { code, stdout } = await reatch('--version');
    expect(code).toBe(0);
    expect(stdout).toBe('0.1.0\n');
  });
});
