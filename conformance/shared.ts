// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// What the CLI and MCP conformance harnesses share (reatch-sdk-conformance README, "Harness contract"):
// the scenario on stdin, the redirect of the default API origin to the mock, and the one outcome line.

import process from 'node:process';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Scenario {
  id: string;
  config: {
    apiKey: 'arg' | 'env' | 'none';
    baseUrl: { via: 'option' | 'env' | 'default'; value?: string };
    maxRetries?: number;
    timeoutMs?: number;
  };
  call: {
    method: string;
    params?: Record<string, unknown>;
    options?: { idempotencyKey?: string; timeoutMs?: number; maxRetries?: number };
    iterate?: { maxItems: number };
    mapPaths?: string[];
    datePaths?: string[];
  };
}

export interface HarnessMeta {
  status: number;
  request_id: string | null;
  idempotent_replayed: boolean;
}

export type HarnessOutcome =
  | { ok: true; value: Json; meta?: HarnessMeta }
  | { ok: false; error: { [key: string]: Json } };

/** The key the harnesses pass when `config.apiKey` is `arg`. */
export const ARG_API_KEY = 'rch_test_conformance_argument';
/** The SDK's default origin, redirected to the mock for `baseUrl.via: default`. */
export const DEFAULT_ORIGIN = 'https://api.reatch.eu';

/** Reads the runner's input document from stdin. */
export async function readScenario(): Promise<{ scenario: Scenario; mockUrl: string }> {
  let input = '';
  for await (const chunk of process.stdin) input += String(chunk);
  return JSON.parse(input) as { scenario: Scenario; mockUrl: string };
}

/** A `fetch` that sends requests addressed to `https://api.reatch.eu` to the mock instead, path kept; nothing else is rewritten. */
export function redirectingFetch(mockUrl: string): typeof fetch {
  const target = mockUrl.replace(/\/+$/, '');
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(`${DEFAULT_ORIGIN}/`)) return fetch(input, init);
    const redirected = `${target}${url.slice(DEFAULT_ORIGIN.length)}`;
    return input instanceof Request ? fetch(new Request(redirected, input), init) : fetch(redirected, init);
  };
}

/** Prints the outcome as the last line of stdout. */
export function printOutcome(outcome: HarnessOutcome): void {
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
}
