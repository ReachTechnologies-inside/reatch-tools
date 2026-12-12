// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { Reatch } from '@reatch/sdk';

export interface ToolConfig {
  apiKey?: string | null;
  baseUrl?: string;
  maxRetries?: number;
  /** Per-attempt timeout in seconds (decimals allowed); the SDK takes milliseconds. */
  timeoutSeconds?: number;
}

export interface ToolDeps {
  fetch?: typeof fetch;
  /**
   * Where the key and base URL are looked up; defaults to `process.env`. The SDK itself still falls back
   * to `process.env` for a key or base URL left unresolved, so this cannot hide variables set there.
   */
  env?: Record<string, string | undefined>;
}

function nonEmpty(value: string | null | undefined): string | undefined {
  return value === undefined || value === null || value === '' ? undefined : value;
}

/** Builds the SDK client: key and base URL from the config, then from `REATCH_API_KEY` / `REATCH_BASE_URL`. */
export function createClient(config: ToolConfig, deps: ToolDeps = {}): Reatch {
  const env = deps.env ?? process.env;
  const apiKey = nonEmpty(config.apiKey) ?? nonEmpty(env.REATCH_API_KEY);
  const baseUrl = nonEmpty(config.baseUrl) ?? nonEmpty(env.REATCH_BASE_URL);
  return new Reatch(apiKey, {
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(config.maxRetries === undefined ? {} : { maxRetries: config.maxRetries }),
    ...(config.timeoutSeconds === undefined ? {} : { timeout: Math.round(config.timeoutSeconds * 1000) }),
    ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
  });
}
