// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { afterEach, beforeEach, vi } from 'vitest';
import { run, type CliDeps, type Keychain } from '../src/index.ts';

export interface Seen {
  method: string;
  url: URL;
  headers: Headers;
  body: string;
}

export interface Harness {
  deps: CliDeps;
  seen: Seen[];
  out: string[];
  err: string[];
  stdout(): string;
  stderr(): string;
}

export type Responder = (seen: Seen, index: number) => Response | Promise<Response>;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'reatch-request-id': 'req_test', ...headers },
  });
}

export function emptyKeychain(stored: string | null = null): Keychain {
  return {
    get: async () => stored,
    set: async () => {},
    delete: async () => false,
    available: async () => false,
  };
}

export function harness(
  responder: Responder = () => json({ object: 'thing', id: 'x_1' }),
  options: { stdin?: string; keychain?: Keychain; isTTY?: boolean } = {},
): Harness {
  const seen: Seen[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const entry: Seen = { method: request.method, url: new URL(request.url), headers: request.headers, body: await request.text() };
    seen.push(entry);
    return responder(entry, seen.length - 1);
  }) as typeof fetch;
  const deps: CliDeps = {
    fetch: fetchImpl,
    stdin: options.stdin ?? '',
    stdout: { write: (s) => void out.push(typeof s === 'string' ? s : Buffer.from(s).toString('utf8')), isTTY: options.isTTY ?? false },
    stderr: { write: (s) => void err.push(s), isTTY: false },
    keychain: options.keychain ?? emptyKeychain(),
  };
  return { deps, seen, out, err, stdout: () => out.join(''), stderr: () => err.join('') };
}

export function useKey(): void {
  beforeEach(() => {
    vi.stubEnv('REATCH_API_KEY', 'rch_test_envkey');
    vi.stubEnv('REATCH_BASE_URL', '');
    vi.stubEnv('NO_COLOR', '');
  });
  afterEach(() => vi.unstubAllEnvs());
}

export async function reatch(h: Harness, ...argv: string[]): Promise<number> {
  return run(argv, h.deps);
}

export interface FakeKeychain extends Keychain {
  stored: string | null;
  calls: string[];
}

/** A keychain in memory; `availability` false makes `available()` answer false. */
export function fakeKeychain(stored: string | null = null, availability = true): FakeKeychain {
  const kc: FakeKeychain = {
    stored,
    calls: [],
    get: async () => {
      kc.calls.push('get');
      return kc.stored;
    },
    set: async (key) => {
      kc.calls.push('set');
      kc.stored = key;
    },
    delete: async () => {
      kc.calls.push('delete');
      const had = kc.stored !== null;
      kc.stored = null;
      return had;
    },
    available: async () => availability,
  };
  return kc;
}
