// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { ConfigurationError, type ToolConfig } from '@reatch/tools-core';
import { parseRetries, parseSeconds, type ParsedValues } from './args.ts';
import type { Keychain } from './index.ts';

export type Env = Record<string, string | undefined>;
export type KeySource = 'flag' | 'environment' | 'keychain';

export const DEFAULT_BASE_URL = 'https://api.reatch.eu';
export const ENV_HINT = 'No API key. Set REATCH_API_KEY, run `reatch login`, or pass --api-key.';

export function asString(value: ParsedValues[string]): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function isTty(stream: NodeJS.ReadableStream | string): boolean {
  return typeof stream !== 'string' && (stream as { isTTY?: boolean }).isTTY === true;
}

/** The key (`--api-key`, then `REATCH_API_KEY`, then the keychain) and where it came from; none is the SDK's `ConfigurationError`. */
export async function resolveKey(flagKey: string | undefined, env: Env, keychain: Keychain): Promise<{ key: string; source: KeySource }> {
  if (flagKey !== undefined && flagKey !== '') return { key: flagKey, source: 'flag' };
  const fromEnv = env.REATCH_API_KEY;
  if (fromEnv !== undefined && fromEnv !== '') return { key: fromEnv, source: 'environment' };
  let stored: string | null = null;
  try {
    stored = await keychain.get();
  } catch (error) {
    const kind = error instanceof Error ? error.name : 'error';
    throw new ConfigurationError(`Could not read the stored key from the keychain (${kind}). Set REATCH_API_KEY instead, or pass --api-key.`);
  }
  if (stored !== null && stored !== '') return { key: stored, source: 'keychain' };
  throw new ConfigurationError(ENV_HINT);
}

/** `--base-url`, `--max-retries` and `--timeout` as a client configuration. */
export function toolConfig(values: ParsedValues): ToolConfig {
  const config: ToolConfig = {};
  const baseUrl = asString(values['base-url']);
  if (baseUrl !== undefined) config.baseUrl = baseUrl;
  const retries = asString(values['max-retries']);
  if (retries !== undefined) config.maxRetries = parseRetries(retries);
  const timeout = asString(values.timeout);
  if (timeout !== undefined) config.timeoutSeconds = parseSeconds(timeout);
  return config;
}
