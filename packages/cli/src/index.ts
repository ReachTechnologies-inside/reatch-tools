// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import {
  callOperation,
  collectPages,
  createClient,
  errorJson,
  exitCode,
  UsageError,
  type CallMeta,
  type ToolConfig,
  type ToolDeps,
  type ToolOperation,
} from '@reatch/tools-core';
import { GLOBAL_FLAGS, VALUE_GLOBALS, parseOptions, parseRetries, parseSeconds, readData, splitWords, type OptionSpec, type ParsedValues } from './args.ts';
import { helpGroup, helpRoot, positionalName, tree, commandWords, type Node } from './commands.ts';
import { flagsFor, flagValue, type FlagSpec } from './flags.ts';
import { humanError, humanItems, humanOutput, jsonOutput } from './output.ts';

export const VERSION = '0.1.0';

export interface Keychain {
  get(): Promise<string | null>;
  set(key: string): Promise<void>;
  delete(): Promise<boolean>;
  available(): Promise<boolean>;
}

export interface CliDeps extends ToolDeps {
  stdin: NodeJS.ReadableStream | string;
  stdout: { write(s: string | Uint8Array): void; isTTY?: boolean };
  stderr: { write(s: string): void; isTTY?: boolean };
  keychain: Keychain;
  now?: () => number;
}

interface Outcome {
  stdout: string | Uint8Array;
  stderr: string;
}

const HELP_HINT = 'Run `reatch help` to list the commands.';
const ENV_HINT = 'No API key. Set REATCH_API_KEY, run `reatch login`, or pass --api-key.';

function asString(value: ParsedValues[string]): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function leafOptions(op: ToolOperation, specs: readonly FlagSpec[]): Record<string, OptionSpec> {
  const options: Record<string, OptionSpec> = {
    'api-key': { type: 'string' },
    'base-url': { type: 'string' },
    json: { type: 'boolean' },
    meta: { type: 'boolean' },
    'max-retries': { type: 'string' },
    timeout: { type: 'string' },
    color: { type: 'boolean' },
    data: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  };
  if (op.method === 'POST') options['idempotency-key'] = { type: 'string' };
  if (op.response === 'page') {
    options.all = { type: 'boolean' };
    options['max-items'] = { type: 'string' };
  }
  for (const spec of specs) {
    options[spec.name] = spec.kind.type === 'boolean' ? { type: 'boolean' } : { type: 'string', ...(spec.kind.type === 'array' ? { multiple: true } : {}) };
  }
  return options;
}

function helpLeaf(words: string[], op: ToolOperation, specs: readonly FlagSpec[]): string {
  const positionals = op.pathParams.map(positionalName);
  const lines = [op.summary, '', `Usage: reatch ${[...words, ...positionals].join(' ')} [flags]`];
  const flag = (name: string, text: string): string => `  ${name.padEnd(30)}${text}`.trimEnd();
  const own = [...specs].map((s) => {
    const value = s.kind.type === 'boolean' ? '' : ` <${s.kind.type === 'array' ? s.kind.item : s.kind.type}>`;
    const label = s.kind.type === 'boolean' ? `--${s.name}, --no-${s.name}` : `--${s.name}${value}`;
    return flag(label + (s.kind.type === 'array' ? ' (repeatable)' : ''), s.description);
  });
  lines.push('', 'Flags:');
  lines.push(flag('--data <json|@file|->', 'the whole request object; flags override its keys'));
  lines.push(...own);
  if (op.method === 'POST') lines.push(flag('--idempotency-key <key>', 'make the request safe to retry'));
  if (op.response === 'page') {
    lines.push(flag('--all', 'follow every page and print all items'));
    lines.push(flag('--max-items <n>', 'with --all, stop after n items'));
  }
  lines.push(flag('--json', 'print the API JSON only'), flag('--meta', 'add request metadata'), flag('--api-key <key>', 'API key'), flag('--base-url <url>', 'API base URL'));
  lines.push(flag('--max-retries <n>', 'retries on transient failures'), flag('--timeout <seconds>', 'per-attempt timeout'), flag('--no-color', 'never colour the output'), '');
  return lines.join('\n');
}

async function resolveKey(flagKey: string | undefined, env: Record<string, string | undefined>, keychain: Keychain): Promise<string> {
  if (flagKey !== undefined && flagKey !== '') return flagKey;
  const fromEnv = env.REATCH_API_KEY;
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  let stored: string | null = null;
  try {
    stored = await keychain.get();
  } catch (error) {
    const kind = error instanceof Error ? error.name : 'error';
    throw new UsageError(`Could not read the stored key from the keychain (${kind}). Set REATCH_API_KEY instead, or pass --api-key.`);
  }
  if (stored !== null && stored !== '') return stored;
  throw new UsageError(ENV_HINT);
}

async function runLeaf(words: string[], op: ToolOperation, rest: string[], deps: CliDeps, env: Record<string, string | undefined>): Promise<Outcome> {
  const specs = flagsFor(op);
  const { values, positionals } = parseOptions(rest, leafOptions(op, specs), `Run \`reatch ${words.join(' ')} --help\` for the flags.`);
  if (values.help === true) return { stdout: helpLeaf(words, op, specs), stderr: '' };

  const usage = `reatch ${[...words, ...op.pathParams.map(positionalName)].join(' ')}`;
  if (positionals.length < op.pathParams.length) {
    throw new UsageError(`Missing ${op.pathParams.slice(positionals.length).map(positionalName).join(' ')}. Usage: ${usage}`);
  }
  if (positionals.length > op.pathParams.length) throw new UsageError(`Unexpected argument "${positionals[op.pathParams.length]}". Usage: ${usage}`);

  const all = values.all === true;
  if (all && values['idempotency-key'] !== undefined) throw new UsageError('--idempotency-key cannot be used with --all');
  if (op.response === 'binary' && deps.stdout.isTTY === true) {
    throw new UsageError('Refusing to write binary data to a terminal. Redirect the output to a file.');
  }

  const config: ToolConfig = {};
  const baseUrl = asString(values['base-url']);
  if (baseUrl !== undefined) config.baseUrl = baseUrl;
  const retries = asString(values['max-retries']);
  if (retries !== undefined) config.maxRetries = parseRetries(retries);
  const timeout = asString(values.timeout);
  if (timeout !== undefined) config.timeoutSeconds = parseSeconds(timeout);

  const dataSource = asString(values.data);
  const input: Record<string, unknown> = dataSource === undefined ? {} : await readData(dataSource, deps.stdin);
  for (const spec of specs) {
    const raw = values[spec.name];
    if (raw !== undefined) input[spec.wire] = flagValue(spec, raw);
  }
  op.pathParams.forEach((param, i) => {
    input[param] = positionals[i];
  });

  const maxItemsRaw = asString(values['max-items']);
  if (maxItemsRaw !== undefined && !all) throw new UsageError('--max-items needs --all');
  let maxItems: number | undefined;
  if (maxItemsRaw !== undefined) {
    if (!/^[1-9]\d*$/.test(maxItemsRaw)) throw new UsageError(`--max-items expects a positive integer, got "${maxItemsRaw}"`);
    maxItems = Number(maxItemsRaw);
  }

  config.apiKey = await resolveKey(asString(values['api-key']), env, deps.keychain);
  const clientDeps: ToolDeps = { env };
  if (deps.fetch !== undefined) clientDeps.fetch = deps.fetch;
  const client = createClient(config, clientDeps);

  const useColor = deps.stdout.isTTY === true && !(env.NO_COLOR ?? '') && values.color !== false;
  const asJson = values.json === true;
  let data: unknown;
  let meta: CallMeta;
  let text: string | Uint8Array;
  if (all) {
    const collected = await collectPages(client, op, input, maxItems);
    meta = collected.meta;
    data = collected.items;
    text = asJson ? jsonOutput(collected.items, values.meta === true ? meta : null) : humanItems(op, collected.items, useColor);
  } else {
    const key = asString(values['idempotency-key']);
    const result = await callOperation(client, op, input, key === undefined ? {} : { idempotencyKey: key });
    data = result.data;
    meta = result.meta;
    if (data instanceof Uint8Array) {
      if (deps.stdout.isTTY === true) throw new UsageError('Refusing to write binary data to a terminal. Redirect the output to a file.');
      text = data;
    } else {
      text = asJson ? jsonOutput(data, values.meta === true ? meta : null) : humanOutput(op, data, useColor);
    }
  }
  const stderr = values.meta === true && !asJson && meta.request_id !== null ? `request ${meta.request_id}\n` : '';
  return { stdout: text, stderr };
}

async function dispatch(argv: string[], deps: CliDeps, env: Record<string, string | undefined>): Promise<Outcome> {
  let args = argv;
  if (args[0] === 'help') args = [...args.slice(1), '--help'];
  const { words, rest } = splitWords(args, (done, next) => nodeAt(done)?.children.has(next) === true);
  const node = nodeAt(words) as Node;
  if (node.op !== undefined) return runLeaf(words, node.op, rest, deps, env);

  if (words.length === 0 && rest.includes('--version')) return { stdout: `${VERSION}\n`, stderr: '' };
  const wantsHelp = rest.includes('--help') || rest.includes('-h');
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i] as string;
    if (VALUE_GLOBALS.includes(token)) i += 1;
    else if (!token.startsWith('-')) throw new UsageError(`Unknown command: ${[...words, token].join(' ')}. ${HELP_HINT}`);
    else if (!wantsHelp && !GLOBAL_FLAGS.includes(token) && !VALUE_GLOBALS.some((g) => token.startsWith(`${g}=`))) {
      throw new UsageError(`Unknown flag: ${token}. ${HELP_HINT}`);
    }
  }
  if (words.length > 0 && !wantsHelp && argv.includes('--json')) {
    throw new UsageError(`Missing command after "${words.join(' ')}". ${HELP_HINT}`);
  }
  return { stdout: words.length === 0 ? helpRoot() : helpGroup(words, node), stderr: '' };
}

function nodeAt(words: readonly string[]): Node | undefined {
  let node: Node | undefined = tree;
  for (const word of words) node = node?.children.get(word);
  return node;
}

/** Runs the CLI; returns the exit code and never calls `process.exit`. Expected failures print on stderr only. */
export async function run(argv: string[], deps: CliDeps): Promise<number> {
  const env = deps.env ?? process.env;
  const asJson = argv.includes('--json');
  const color = deps.stderr.isTTY === true && !(env.NO_COLOR ?? '') && !argv.includes('--no-color');
  try {
    const outcome = await dispatch(argv, deps, env);
    if (outcome.stdout.length > 0) deps.stdout.write(outcome.stdout);
    if (outcome.stderr !== '') deps.stderr.write(outcome.stderr);
    return 0;
  } catch (error) {
    const { error: fields } = errorJson(error);
    deps.stderr.write(asJson ? `${JSON.stringify({ error: fields }, null, 2)}\n` : humanError(fields, color));
    return exitCode(error);
  }
}

export { commandWords };
