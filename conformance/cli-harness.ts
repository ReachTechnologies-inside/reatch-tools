// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// CLI conformance harness (design §7.1; reatch-sdk-conformance README, "Harness contract"). It turns one
// scenario into a `reatch` argument list and runs the CLI in process through `run(argv, deps)`, with a
// keychain that holds nothing, captured stdio and, for `baseUrl.via: default`, a fetch that sends the
// default API origin to the mock. The CLI never converts names, so params go to `--data` as they are
// (wire form) and the outcome is the CLI's own JSON: `{ data, meta }` on stdout or the error JSON on stderr.
//
//   reatch-conformance run --harness "node --experimental-strip-types conformance/cli-harness.ts"

import process from 'node:process';
import { operations } from '@reatch/tools-core';
import { run, commandWords, type CliDeps, type Keychain } from '../packages/cli/src/index.ts';
import { stdinFlag } from '../packages/cli/src/credentials.ts';
import { credentialProps } from '../packages/cli/src/flags.ts';
import { ARG_API_KEY, printOutcome, readScenario, redirectingFetch, type HarnessMeta, type HarnessOutcome, type Json, type Scenario } from './shared.ts';

const emptyKeychain: Keychain = {
  get: async () => null,
  set: async () => {},
  delete: async () => false,
  available: async () => false,
};

interface Invocation {
  argv: string[];
  stdin: string;
  now?: () => number;
}

/** Client flags from `config`, per-call `options` winning. */
function clientFlags(scenario: Scenario): string[] {
  const { config, call } = scenario;
  const argv: string[] = [];
  if (config.apiKey === 'arg') argv.push('--api-key', ARG_API_KEY);
  if (config.baseUrl.via === 'option') argv.push('--base-url', config.baseUrl.value as string);
  const maxRetries = call.options?.maxRetries ?? config.maxRetries;
  if (maxRetries !== undefined) argv.push('--max-retries', String(maxRetries));
  const timeoutMs = call.options?.timeoutMs ?? config.timeoutMs;
  if (timeoutMs !== undefined) argv.push('--timeout', String(timeoutMs / 1000));
  return argv;
}

function invocation(scenario: Scenario): Invocation {
  const { call } = scenario;
  const params = call.params ?? {};

  if (call.method === 'webhooks.verify') {
    const { payload, headers, secret, now } = params as { payload: string; headers: Record<string, string>; secret: string; now: number };
    const argv = ['webhooks', 'verify', '--secret', secret];
    for (const [name, value] of Object.entries(headers)) argv.push('--header', `${name}: ${value}`);
    return { argv: [...argv, ...clientFlags(scenario), '--json', '--meta'], stdin: payload, now: () => now * 1000 };
  }

  const op = operations.find((candidate) => candidate.sdkMethod === call.method);
  if (op === undefined) throw new Error(`the CLI has no command for ${call.method}`);
  const argv = [...commandWords(op), ...op.pathParams.map((name) => String(params[name]))];
  const data: Record<string, unknown> = Object.fromEntries(Object.entries(params).filter(([key]) => !op.pathParams.includes(key)));

  // A credential never goes through --data: the CLI reads it from stdin.
  let stdin = '';
  for (const wire of credentialProps(op)) {
    if (!(wire in data)) continue;
    stdin = String(data[wire]);
    delete data[wire];
    argv.push(`--${stdinFlag(wire)}`);
  }
  if (Object.keys(data).length > 0) argv.push('--data', JSON.stringify(data));
  if (call.options?.idempotencyKey !== undefined) argv.push('--idempotency-key', call.options.idempotencyKey);
  if (call.iterate !== undefined) argv.push('--all', '--max-items', String(call.iterate.maxItems));
  if (op.response === 'binary') argv.push('--output', '-');
  return { argv: [...argv, ...clientFlags(scenario), '--json', '--meta'], stdin };
}

function parse(text: string, what: string): Record<string, Json> {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, Json>;
  } catch {
    // reported below
  }
  throw new Error(`${what} is not a JSON object: ${JSON.stringify(text.slice(0, 500))}`);
}

async function perform(scenario: Scenario, mockUrl: string): Promise<HarnessOutcome> {
  const { argv, stdin, now } = invocation(scenario);
  const out: Buffer[] = [];
  const err: string[] = [];
  const deps: CliDeps = {
    stdin,
    stdout: { write: (s) => void out.push(typeof s === 'string' ? Buffer.from(s, 'utf8') : Buffer.from(s)), isTTY: false },
    stderr: { write: (s) => void err.push(s), isTTY: false },
    keychain: emptyKeychain,
    env: process.env,
  };
  if (scenario.config.baseUrl.via === 'default') deps.fetch = redirectingFetch(mockUrl);
  if (now !== undefined) deps.now = now;

  const code = await run(argv, deps);
  const stdout = Buffer.concat(out).toString('utf8');
  const stderr = err.join('');
  process.stderr.write(`reatch ${argv.map((a) => JSON.stringify(a)).join(' ')}\nexit ${code}\n${stderr}`);

  if (code !== 0) {
    const { error } = parse(stderr, 'stderr');
    if (typeof error !== 'object' || error === null || Array.isArray(error)) throw new Error('stderr has no error object');
    return { ok: false, error };
  }
  if (scenario.call.method === 'webhooks.verify') {
    // The CLI prints the verified payload as received: the event in wire form.
    return { ok: true, value: parse(stdout, 'stdout') };
  }
  const op = operations.find((candidate) => candidate.sdkMethod === scenario.call.method);
  if (op?.response === 'binary') {
    // stdout carries the file; with --json --meta the CLI puts the metadata on stderr.
    const { meta } = parse(stderr, 'stderr');
    return { ok: true, value: stdout, meta: meta as unknown as HarnessMeta };
  }
  const { data, meta } = parse(stdout, 'stdout');
  return { ok: true, value: data ?? null, meta: meta as unknown as HarnessMeta };
}

const { scenario, mockUrl } = await readScenario();
let outcome: HarnessOutcome;
try {
  outcome = await perform(scenario, mockUrl);
} catch (error) {
  // A harness fault, not an SDK outcome: reported under a class no scenario expects.
  outcome = { ok: false, error: { class: 'HarnessError', message: error instanceof Error ? error.message : String(error) } };
}
printOutcome(outcome);
