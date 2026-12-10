#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Smoke test of a standalone `reatch` binary (ci.yml and release.yml, job binaries), against a fake API
// on 127.0.0.1 (node:http): no other host is reached.
//   1. `--version` prints packages/cli/package.json's version; `help` lists the commands.
//   2. `emails get` reaches the fake API with the key from REATCH_API_KEY (HTTP works in the binary).
//   3. The keychain module is embedded: the binary holds the platform's `keyring.<napi>*.node`.
//   4. --keychain round-trip: `login` (key on stdin) stores the key, `whoami` reads it back from the
//      keychain, `logout` deletes it, `whoami` then has no key. Refuses to start if a key is already stored.
//      --keychain absent (no OS keychain on the runner): `login` refuses with exit 2.
//      --keychain skip: no keychain command at all (a local run must not touch the developer's keychain).
// Exits 0 when every check passes, 1 otherwise, 2 on a usage error.
//
//   node scripts/smoke-binary.mjs --bin <path> --napi darwin-arm64|darwin-x64|linux-x64-gnu|... --keychain round-trip|absent|skip

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const KEY = 'rch_test_smokebinary0042';
const MASKED = 'rch_test_…0042';

function usage(message) {
  console.error(`smoke-binary: ${message}`);
  process.exit(2);
}

let values;
try {
  ({ values } = parseArgs({ options: { bin: { type: 'string' }, napi: { type: 'string' }, keychain: { type: 'string' } }, strict: true }));
} catch (error) {
  usage(error.message);
}
const { napi, keychain } = values;
const bin = values.bin === undefined ? undefined : resolve(values.bin);
if (bin === undefined || napi === undefined || !['round-trip', 'absent', 'skip'].includes(keychain ?? '')) {
  usage('usage: node scripts/smoke-binary.mjs --bin <path> --napi <target> --keychain round-trip|absent|skip');
}
if (!/^[a-z0-9-]+$/.test(napi)) usage(`--napi must be a napi target such as darwin-arm64, got "${napi}"`);

const seen = [];
const server = createServer((req, res) => {
  seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
  req.resume();
  req.on('end', () => {
    const ok = (body) => {
      res.writeHead(200, { 'content-type': 'application/json', 'reatch-request-id': `req_smoke_${seen.length}` });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && req.url === '/v1/usage') return ok({ object: 'usage', plan: { name: 'Free' }, monthly: { used: 1, limit: 3000 } });
    if (req.method === 'GET' && req.url === '/v1/emails/em_smoke') return ok({ object: 'email', id: 'em_smoke', subject: 'Smoke', to: ['a@example.org'] });
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { type: 'not_found_error', code: 'resource_not_found', message: 'Not found.', param: null } }));
  });
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

/** Runs the binary with none of this process's REATCH_* variables, plus `env`. */
function reatch(args, { env = {}, stdin = '' } = {}) {
  const childEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('REATCH_')));
  Object.assign(childEnv, { NO_COLOR: '1', REATCH_BASE_URL: baseUrl }, env);
  return new Promise((done, reject) => {
    // A keychain that waits for a dialog would hang the job: each command gets a minute.
    const child = spawn(bin, args, { env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000 });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (s) => (stdout += s));
    child.stderr.setEncoding('utf8').on('data', (s) => (stderr += s));
    child.on('error', reject);
    child.on('close', (code, signal) => done({ code, signal, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

let failures = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`ok   ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL ${name}`);
    if (detail !== undefined) console.log(`     ${JSON.stringify(detail)}`);
  }
}

try {
  const expected = JSON.parse(readFileSync(new URL('../packages/cli/package.json', import.meta.url), 'utf8')).version;
  const version = await reatch(['--version']);
  check(`--version prints ${expected}`, version.code === 0 && version.stdout === `${expected}\n`, version);

  const help = await reatch(['help']);
  check('help lists the commands', help.code === 0 && help.stdout.includes('Usage: reatch <command>') && help.stdout.includes('emails'), help);

  const get = await reatch(['emails', 'get', 'em_smoke', '--json'], { env: { REATCH_API_KEY: KEY } });
  const call = seen.at(-1);
  check(
    'emails get reaches the API with the key',
    get.code === 0 && JSON.parse(get.stdout || 'null')?.id === 'em_smoke' && call?.authorization === `Bearer ${KEY}`,
    { ...get, call },
  );

  const binary = readFileSync(bin).toString('latin1');
  const pattern = new RegExp(`keyring\\.${napi}(?:-[a-z0-9]+)?\\.node`);
  check(`the binary embeds keyring.${napi}.node`, pattern.test(binary));

  if (keychain === 'skip') {
    console.log('skip the keychain round trip (--keychain skip)');
  } else if (keychain === 'absent') {
    const login = await reatch(['login'], { stdin: `${KEY}\n` });
    check('login refuses with exit 2 without an OS keychain', login.code === 2 && login.stderr.includes('No OS keychain is available'), login);
  } else {
    const before = await reatch(['whoami', '--json']);
    if (before.code !== 2) {
      check('no key is stored before the round trip (refusing to overwrite one)', false, before);
    } else {
      const login = await reatch(['login'], { stdin: `${KEY}\n` });
      check('login stores the key in the keychain', login.code === 0 && login.stdout.includes(`Logged in with ${MASKED}`), login);

      const whoami = await reatch(['whoami', '--json']);
      let info = null;
      try {
        info = JSON.parse(whoami.stdout);
      } catch {
        // reported below
      }
      check('whoami reads the key back from the keychain', whoami.code === 0 && info?.source === 'keychain' && info?.key === MASKED, whoami);

      const logout = await reatch(['logout']);
      check('logout deletes the stored key', logout.code === 0 && logout.stdout.includes('The stored key was removed'), logout);

      const after = await reatch(['whoami', '--json']);
      check('whoami has no key after logout', after.code === 2, after);
    }
  }
} catch (error) {
  failures += 1;
  console.log(`FAIL ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  server.close();
}

if (failures > 0) {
  console.log(`smoke-binary: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('smoke-binary: every check passed');
