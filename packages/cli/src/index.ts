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
import { writeFile } from 'node:fs/promises';
import { GLOBAL_FLAGS, VALUE_GLOBALS, parseOptions, readData, splitWords } from './args.ts';
import { helpGroup, helpRoot, positionalName, tree, commandWords, type Node } from './commands.ts';
import { asString, resolveKey, toolConfig } from './config.ts';
import { applyCredentials } from './credentials.ts';
import { applyEmailsSend } from './emails-send.ts';
import { flagsFor, flagValue } from './flags.ts';
import type { LocalCommand, Outcome } from './local/command.ts';
import { helpLeaf, helpLocal } from './local/help.ts';
import { localCommands } from './local/index.ts';
import { leafOptions } from './options.ts';
import { humanError, humanItems, humanOutput, jsonOutput } from './output.ts';
import pkg from '../package.json' with { type: 'json' };

export const VERSION: string = pkg.version;
export { systemKeychain } from './keychain.ts';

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

const HELP_HINT = 'Run `reatch help` to list the commands.';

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
  const output = asString(values.output);
  const toStdout = output === undefined || output === '-';
  if (op.response === 'binary' && toStdout && deps.stdout.isTTY === true) {
    throw new UsageError('Refusing to write binary data to a terminal. Redirect the output to a file.');
  }

  const config = toolConfig(values);

  const dataSource = asString(values.data);
  const input: Record<string, unknown> = dataSource === undefined ? {} : await readData(dataSource, deps.stdin);
  for (const spec of specs) {
    const raw = values[spec.name];
    if (raw !== undefined) input[spec.wire] = flagValue(spec, raw);
  }
  if (op.sdkMethod === 'emails.send') await applyEmailsSend(values, input);
  await applyCredentials(op, values, input, deps, dataSource === '-');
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

  config.apiKey = (await resolveKey(asString(values['api-key']), env, deps.keychain)).key;
  const clientDeps: ToolDeps = { env };
  if (deps.fetch !== undefined) clientDeps.fetch = deps.fetch;
  const client = createClient(config, clientDeps);

  const useColor = deps.stdout.isTTY === true && !(env.NO_COLOR ?? '') && values.color !== false;
  const asJson = values.json === true;
  let data: unknown;
  let meta: CallMeta;
  let text: string | Uint8Array;
  let saved = '';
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
      if (output !== undefined && output !== '-') {
        try {
          await writeFile(output, data);
        } catch (error) {
          throw new UsageError(`Cannot write ${output}: ${error instanceof Error ? error.message : String(error)}`);
        }
        text = '';
        saved = `Saved ${data.length} bytes to ${output}\n`;
      } else {
        if (deps.stdout.isTTY === true) throw new UsageError('Refusing to write binary data to a terminal. Redirect the output to a file.');
        text = data;
      }
    } else {
      text = asJson ? jsonOutput(data, values.meta === true ? meta : null) : humanOutput(op, data, useColor);
    }
  }
  if (values.meta === true && asJson && data instanceof Uint8Array) {
    // stdout is the file (or nothing, with --output <path>): the metadata goes to stderr as JSON instead.
    return { stdout: text, stderr: `${JSON.stringify({ meta }, null, 2)}\n` };
  }
  const stderr = values.meta === true && !asJson && meta.request_id !== null ? `request ${meta.request_id}\n` : '';
  return { stdout: text, stderr: saved + stderr };
}

async function runLocal(words: string[], node: Node, rest: string[], deps: CliDeps, env: Record<string, string | undefined>): Promise<Outcome> {
  const command = localCommands[node.local as string] as LocalCommand;
  const { values, positionals } = parseOptions(rest, command.options, `Run \`reatch ${words.join(' ')} --help\` for the flags.`);
  if (values.help === true) return { stdout: helpLocal(words, node.summary ?? '', command), stderr: '' };
  const usage = `reatch ${[...words, ...command.positionals].join(' ')}`;
  if (positionals.length < command.positionals.length) throw new UsageError(`Missing ${command.positionals[positionals.length]}. Usage: ${usage}`);
  if (positionals.length > command.positionals.length) throw new UsageError(`Unexpected argument "${positionals[command.positionals.length]}". Usage: ${usage}`);
  return command.run({ values, positionals, deps, env });
}

async function dispatch(argv: string[], deps: CliDeps, env: Record<string, string | undefined>): Promise<Outcome> {
  let args = argv;
  if (args[0] === 'help') args = [...args.slice(1), '--help'];
  const { words, rest } = splitWords(args, (done, next) => nodeAt(done)?.children.has(next) === true);
  const node = nodeAt(words) as Node;
  if (node.op !== undefined) return runLeaf(words, node.op, rest, deps, env);
  if (node.local !== undefined) return runLocal(words, node, rest, deps, env);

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
