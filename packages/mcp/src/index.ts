// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { callOperation, ConfigurationError, ConnectionError, createClient, errorJson, TimeoutError, UsageError, type CallMeta, type ToolDeps } from '@reatch/tools-core';
import type { Reatch } from '@reatch/sdk';
import { stripContent } from './content.ts';
import { allTools } from './tools.ts';
import pkg from '../package.json' with { type: 'json' };

export const VERSION: string = pkg.version;
export { stripContent } from './content.ts';
export { startHttp, type HttpOptions, type RunningHttp } from './http.ts';
export { RETENTION_AS_DESTRUCTIVE, inputSchema, toolName } from './tools.ts';

export interface McpOptions {
  allowDestructive: boolean;
  includeContent: boolean;
  baseUrl?: string;
  maxRetries?: number;
  timeoutSeconds?: number;
}

export interface McpDeps extends ToolDeps {
  stderr?: { write(s: string): void };
}

const MAYBE_SENT = 'The request may have been sent; retry only with the same idempotency_key.';
export const NO_KEY_LINE = 'REATCH_API_KEY is not set: every tool call will fail until it is.\n';
const NO_KEY_MESSAGE = 'No API key: set REATCH_API_KEY in the environment of the MCP server, then restart it.';

/** The key, from `REATCH_API_KEY` of the given environment only (never a flag: argument lists are visible to other processes). */
export function apiKeyFrom(env: Record<string, string | undefined>): string | undefined {
  const key = env.REATCH_API_KEY;
  return key === undefined || key.trim() === '' ? undefined : key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function metaOf(meta: CallMeta): CallToolResult['_meta'] {
  return { reatch: { status: meta.status, request_id: meta.request_id, idempotent_replayed: meta.idempotent_replayed } };
}

/**
 * An error result: the error JSON (under the content rule too, in case `details` ever echo a resource),
 * a one-line text, and `_meta.reatch` as on every result (`null`s and `false` when no answer came).
 */
function failure(error: unknown, includeContent: boolean, isPost = false): CallToolResult {
  const body = errorJson(error);
  const { status, request_id: requestId } = body.error;
  const hint = isPost && (error instanceof TimeoutError || error instanceof ConnectionError) ? ` ${MAYBE_SENT}` : '';
  return {
    isError: true,
    structuredContent: (includeContent ? body : stripContent(body)) as Record<string, unknown>,
    content: [{ type: 'text', text: `${body.error.class}: ${body.error.message}${hint}`.replace(/\s*[\r\n]+\s*/g, ' ') }],
    _meta: { reatch: { status, request_id: requestId, idempotent_replayed: false } },
  };
}

/**
 * The MCP server (the SDK's low-level `Server`): one tool per operation with an MCP kind, destructive
 * ones only with `allowDestructive`. The key comes only from `REATCH_API_KEY`; without it the server
 * still starts, says so once on stderr, and every call answers with a `ConfigurationError`.
 */
export function createServer(options: McpOptions, deps: McpDeps = {}): Server {
  const env = deps.env ?? process.env;
  const apiKey = apiKeyFrom(env);
  if (apiKey === undefined) (deps.stderr ?? process.stderr).write(NO_KEY_LINE);

  const tools = allTools();
  const visible = new Map(tools.filter((t) => options.allowDestructive || t.kind !== 'destructive').map((t) => [t.name, t]));
  const hidden = new Set(tools.filter((t) => !visible.has(t.name)).map((t) => t.name));

  let client: Reatch | undefined;
  const getClient = (): Reatch => {
    if (apiKey === undefined) throw new ConfigurationError(NO_KEY_MESSAGE);
    client ??= createClient(
      {
        apiKey,
        ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
        ...(options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries }),
        ...(options.timeoutSeconds === undefined ? {} : { timeoutSeconds: options.timeoutSeconds }),
      },
      { env, ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }) },
    );
    return client;
  };

  const server = new Server({ name: 'reatch', version: VERSION }, { capabilities: { tools: {} } });

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...visible.values()].map((t) => t.tool) }));

  server.setRequestHandler(CallToolRequestSchema, async (request, extra): Promise<CallToolResult> => {
    const { name } = request.params;
    try {
      const entry = visible.get(name);
      if (entry === undefined) {
        throw new UsageError(
          hidden.has(name) ? `${name} cannot be undone and is turned off: start the server with --allow-destructive to use it.` : `Unknown tool: ${name}`,
        );
      }
      const { idempotency_key: idempotencyKey, ...input } = request.params.arguments ?? {};
      if (idempotencyKey !== undefined && typeof idempotencyKey !== 'string') throw new UsageError('idempotency_key must be a string');
      const reatch = getClient();
      const { data, meta } = await callOperation(reatch, entry.op, input, {
        ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
        signal: extra.signal,
      });
      const shown = options.includeContent ? data : stripContent(data);
      const structured = isRecord(shown) ? shown : { data: shown ?? null };
      return { structuredContent: structured, content: [{ type: 'text', text: JSON.stringify(structured) }], _meta: metaOf(meta) };
    } catch (error) {
      return failure(error, options.includeContent, visible.get(name)?.op.method === 'POST');
    }
  });

  return server;
}
