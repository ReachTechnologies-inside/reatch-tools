// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import crypto from 'node:crypto';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface HttpOptions {
  /** 0 picks a free port (tests). */
  port: number;
  /** `REATCH_MCP_TOKEN` when set: never printed. Otherwise a token is generated and printed once. */
  token?: string;
  stderr: { write(s: string): void };
}

export interface RunningHttp {
  url: string;
  close(): Promise<void>;
}

const HOST = '127.0.0.1';
const PATH = '/mcp';

function refuse(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

/** The scheme is matched case-insensitively (RFC 7235); the token in constant time, a different length refused without comparing. */
function tokenMatches(header: string | undefined, expected: Buffer): boolean {
  if (header === undefined || header.slice(0, 7).toLowerCase() !== 'bearer ') return false;
  const given = Buffer.from(header.slice(7), 'utf8');
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(given, expected);
}

/**
 * Streamable HTTP on 127.0.0.1 only, path `/mcp` (design §6.5). Before the MCP transport sees a request:
 * the Host must be `127.0.0.1:<port>` or `localhost:<port>` and an Origin, when present, the same with
 * `http://` (else 403); then `Authorization: Bearer <token>` (else 401). Stateless: every POST gets a
 * new server from `factory` and a new transport without sessions, answered as JSON (no SSE stream);
 * GET and DELETE, which only serve sessions and server-sent streams, get 405.
 */
export async function startHttp(factory: () => Server, options: HttpOptions): Promise<RunningHttp> {
  const generated = options.token === undefined || options.token === '';
  const token = generated ? crypto.randomBytes(32).toString('base64url') : (options.token as string);
  const expected = Buffer.from(token, 'utf8');
  let port = options.port;

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const hosts = [`${HOST}:${port}`, `localhost:${port}`];
    if (!hosts.includes((req.headers.host ?? '').toLowerCase())) return refuse(res, 403, 'Forbidden: unexpected Host header.');
    const origin = req.headers.origin;
    if (origin !== undefined && !hosts.map((h) => `http://${h}`).includes(origin.toLowerCase())) {
      return refuse(res, 403, 'Forbidden: unexpected Origin header.');
    }
    if (!tokenMatches(req.headers.authorization, expected)) {
      return refuse(res, 401, 'Unauthorized: send Authorization: Bearer <token>.', { 'www-authenticate': 'Bearer' });
    }
    if (new URL(req.url ?? '/', `http://${HOST}`).pathname !== PATH) return refuse(res, 404, 'Not found: the MCP endpoint is /mcp.');
    if (req.method !== 'POST') return refuse(res, 405, 'Method not allowed: this server is stateless and answers POST only.', { allow: 'POST' });

    const server = factory();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  };

  // Without requireHostHeader Node answers a missing Host with its own 400; the check below answers 403.
  const http = createHttpServer({ requireHostHeader: false }, (req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) refuse(res, 500, 'Internal error.');
      else res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, HOST, () => {
      http.off('error', reject);
      resolve();
    });
  });
  port = (http.address() as AddressInfo).port;
  const url = `http://${HOST}:${port}${PATH}`;
  options.stderr.write(`re@ch MCP server listening on ${url}\n`);
  options.stderr.write(generated ? `Bearer token: ${token}\n` : 'Bearer token: the value of REATCH_MCP_TOKEN.\n');

  return {
    url,
    close: () =>
      new Promise<void>((resolve, reject) => {
        http.close((error) => (error === undefined ? resolve() : reject(error)));
        http.closeAllConnections();
      }),
  };
}
