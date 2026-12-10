// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// An MCP client connected to `createServer` over the SDK's in-memory transport, with an injected `fetch`
// that records every request and answers from a handler. No host is reached.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createServer, type McpOptions } from '../src/index.ts';

export const KEY = 'rch_test_mcp00000000';

export interface Seen {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'reatch-request-id': 'req_1', ...headers },
  });
}

export interface Connected {
  client: Client;
  seen: Seen[];
  stderr: string[];
  call(name: string, args?: Record<string, unknown>): Promise<CallToolResult>;
}

export async function connect(
  options: Partial<McpOptions> = {},
  answer: (req: Seen) => Response | Promise<Response> = () => json({ object: 'ok' }),
  env: Record<string, string | undefined> = { REATCH_API_KEY: KEY },
): Promise<Connected> {
  const seen: Seen[] = [];
  const stderr: string[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => (headers[name] = value));
    const raw = init?.body;
    const req: Seen = { method: init?.method ?? 'GET', url: String(input), headers, body: typeof raw === 'string' ? JSON.parse(raw) : undefined };
    seen.push(req);
    return answer(req);
  };
  const server = createServer(
    { allowDestructive: false, includeContent: false, maxRetries: 0, ...options },
    { fetch: fetch as typeof globalThis.fetch, env, stderr: { write: (s: string) => void stderr.push(s) } },
  );
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  return {
    client,
    seen,
    stderr,
    call: async (name, args = {}) => (await client.callTool({ name, arguments: args })) as CallToolResult,
  };
}
