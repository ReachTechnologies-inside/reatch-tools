// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { ReatchError, callOperation, createClient, operations, UsageError } from '@reatch/tools-core';
import { readStdin } from '../args.ts';
import { asString, isTty, toolConfig } from '../config.ts';
import { GLOBAL_OPTIONS } from '../options.ts';
import { hiddenPrompt } from '../prompt.ts';
import type { Keychain } from '../index.ts';
import type { LocalCommand } from './command.ts';

const KEY_SHAPE = /^rch_(?:live|test)_\S+$/;
const USAGE_OP = operations.find((op) => op.sdkMethod === 'usage.get');

/** `rch_live_…` or `rch_test_…` and the last four characters; never the whole key. */
export function maskKey(key: string): string {
  const prefix = /^rch_(?:live|test)_/.exec(key)?.[0] ?? '';
  return `${prefix}…${key.slice(-4)}`;
}

export async function requireKeychain(keychain: Keychain): Promise<void> {
  if (!(await keychain.available())) {
    throw new UsageError('No OS keychain is available here, so no key can be stored. Set REATCH_API_KEY instead.');
  }
}

export const login: LocalCommand = {
  positionals: [],
  options: GLOBAL_OPTIONS,
  flags: [['--base-url <url>', 'API base URL used to check the key']],
  async run({ values, deps, env }) {
    if (asString(values['api-key']) !== undefined) {
      throw new UsageError('Do not pass the key with --api-key (it would stay in your shell history). Pipe it in instead: `reatch login < keyfile`, or run `reatch login` on a terminal.');
    }
    await requireKeychain(deps.keychain);
    const raw = isTty(deps.stdin)
      ? await hiddenPrompt('API key: ', deps.stdin as NodeJS.ReadableStream, (s) => deps.stderr.write(s))
      : await readStdin(deps.stdin);
    const key = raw.trim();
    if (!KEY_SHAPE.test(key)) throw new UsageError('That is not a re@ch API key: it starts with rch_live_ or rch_test_.');
    if (USAGE_OP === undefined) throw new Error('usage.get is missing from the operation table');

    const config = toolConfig(values);
    config.apiKey = key;
    const client = createClient(config, { env, ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }) });
    let restricted = false;
    try {
      await callOperation(client, USAGE_OP, {});
    } catch (error) {
      if (error instanceof ReatchError && error.status === 403) restricted = true;
      else throw error;
    }
    await deps.keychain.set(key);
    const lines = [`Logged in with ${maskKey(key)}. The key is stored in the OS keychain.`];
    if (restricted) lines.push('This is a restricted (sending-only) key: it can send email but not read usage or manage the account.');
    const envKey = env.REATCH_API_KEY;
    const stderr = envKey !== undefined && envKey.trim() !== '' ? 'REATCH_API_KEY is set and takes precedence over the stored key.\n' : '';
    return { stdout: `${lines.join('\n')}\n`, stderr };
  },
};

export const logout: LocalCommand = {
  positionals: [],
  options: GLOBAL_OPTIONS,
  flags: [],
  async run({ deps }) {
    await requireKeychain(deps.keychain);
    const had = await deps.keychain.delete();
    return { stdout: had ? 'Logged out. The stored key was removed.\n' : 'No key was stored.\n', stderr: '' };
  },
};
