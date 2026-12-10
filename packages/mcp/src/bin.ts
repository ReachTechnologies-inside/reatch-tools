// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// `reatch-mcp`. In stdio mode stdout carries the MCP protocol only: every message of this file goes to
// stderr, except `--help` and `--version`, which do not start a server.

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { parseArgs } from 'node:util';
import { NO_KEY_LINE, VERSION, apiKeyFrom, createServer, startHttp, type McpOptions } from './index.ts';

const USAGE = `Usage: reatch-mcp [--http [--port <port>]] [--allow-destructive] [--include-content]
                  [--base-url <url>] [--max-retries <n>] [--timeout <seconds>]

The local re@ch MCP server. It speaks MCP over stdio, or over HTTP on 127.0.0.1 with --http.

Options:
  --http               Serve Streamable HTTP on http://127.0.0.1:<port>/mcp instead of stdio.
  --port <port>        Port for --http (default 3100).
  --allow-destructive  Also offer the tools that cannot be undone (deleting, cancelling, rotating
                       secrets, API keys, erasures, retention changes).
  --include-content    Keep message bodies (html, text) and attachment download links in results.
  --base-url <url>     API base URL (default: REATCH_BASE_URL, else the public API).
  --max-retries <n>    Retries of a failed request.
  --timeout <seconds>  Per-attempt timeout in seconds (decimals allowed).
  --version            Print the version.
  --help               Print this help.

Environment:
  REATCH_API_KEY       The API key (required for tool calls; there is no flag for it).
  REATCH_BASE_URL      API base URL when --base-url is not given.
  REATCH_MCP_TOKEN     Bearer token for --http; without it a token is generated and printed on stderr.
`;

class Usage extends Error {}

function number(flag: string, raw: string | undefined, check: (n: number) => boolean, what: string): number | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim() === '' ? Number.NaN : Number(raw);
  if (!check(value)) throw new Usage(`${flag} must be ${what}, got "${raw}".`);
  return value;
}

function parse(argv: string[]) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        http: { type: 'boolean' },
        port: { type: 'string' },
        'allow-destructive': { type: 'boolean' },
        'include-content': { type: 'boolean' },
        'base-url': { type: 'string' },
        'max-retries': { type: 'string' },
        timeout: { type: 'string' },
        version: { type: 'boolean' },
        help: { type: 'boolean' },
      },
    });
  } catch (error) {
    throw new Usage(error instanceof Error ? error.message : String(error));
  }
  const v = parsed.values;
  const port = number('--port', v.port, (n) => Number.isInteger(n) && n >= 0 && n <= 65535, 'an integer from 0 to 65535');
  if (port !== undefined && v.http !== true) throw new Usage('--port needs --http.');
  const maxRetries = number('--max-retries', v['max-retries'], (n) => Number.isInteger(n) && n >= 0, 'a whole number of at least 0');
  const timeoutSeconds = number('--timeout', v.timeout, (n) => Number.isFinite(n) && n > 0, 'a number of seconds above 0');
  const options: McpOptions = {
    allowDestructive: v['allow-destructive'] === true,
    includeContent: v['include-content'] === true,
    ...(v['base-url'] === undefined ? {} : { baseUrl: v['base-url'] }),
    ...(maxRetries === undefined ? {} : { maxRetries }),
    ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }),
  };
  return { options, http: v.http === true, port: port ?? 3100, version: v.version === true, help: v.help === true };
}

async function main(): Promise<void> {
  let args;
  try {
    args = parse(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof Usage)) throw error;
    process.stderr.write(`reatch-mcp: ${error.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (args.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (args.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  if (!args.http) {
    await createServer(args.options).connect(new StdioServerTransport());
    return;
  }

  // One server per request (stateless), so the missing-key line is written here, once.
  if (apiKeyFrom(process.env) === undefined) process.stderr.write(NO_KEY_LINE);
  const quiet = { write: (): void => {} };
  const token = process.env.REATCH_MCP_TOKEN;
  const running = await startHttp(() => createServer(args.options, { stderr: quiet }), {
    port: args.port,
    ...(token === undefined || token === '' ? {} : { token }),
    stderr: process.stderr,
  });
  const stop = (): void => {
    void running.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

main().catch((error: unknown) => {
  process.stderr.write(`reatch-mcp: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
