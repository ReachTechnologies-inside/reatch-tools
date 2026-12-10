// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// MCP conformance harness (design §7.1; reatch-sdk-conformance README, "Harness contract"). It builds one
// server per scenario in process through `createServer(options, deps)` with destructive tools on and
// content kept, connects an MCP client to it over the SDK's in-memory transport and calls the tool of
// `call.method`. One scenario is one server, so per-call `options` (retries, timeout) become server
// options. The server has no key option: `config.apiKey: arg` puts the argument key in REATCH_API_KEY.
// Params go to the tool as they are (wire form; the server's core applies the date-time rule) plus
// `idempotency_key`; the outcome is `structuredContent` and `_meta.reatch`.
// Scenarios the server cannot express are in conformance/mcp-not-applicable.json.
//
//   reatch-conformance run --harness "node --experimental-strip-types conformance/mcp-harness.ts" \
//     --not-applicable conformance/mcp-not-applicable.json

import process from 'node:process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createServer, type McpDeps, type McpOptions } from '../packages/mcp/src/index.ts';
import { allTools } from '../packages/mcp/src/tools.ts';
import { ARG_API_KEY, printOutcome, readScenario, redirectingFetch, type HarnessMeta, type HarnessOutcome, type Json, type Scenario } from './shared.ts';

function isRecord(value: unknown): value is Record<string, Json> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Server options from `config`, per-call `options` winning. */
function serverOptions(scenario: Scenario): McpOptions {
  const { config, call } = scenario;
  const options: McpOptions = { allowDestructive: true, includeContent: true };
  if (config.baseUrl.via === 'option') options.baseUrl = config.baseUrl.value as string;
  const maxRetries = call.options?.maxRetries ?? config.maxRetries;
  if (maxRetries !== undefined) options.maxRetries = maxRetries;
  const timeoutMs = call.options?.timeoutMs ?? config.timeoutMs;
  if (timeoutMs !== undefined) options.timeoutSeconds = timeoutMs / 1000;
  return options;
}

async function perform(scenario: Scenario, mockUrl: string): Promise<HarnessOutcome> {
  const { config, call } = scenario;
  const entry = allTools().find((tool) => tool.op.sdkMethod === call.method);
  if (entry === undefined) throw new Error(`the MCP server has no tool for ${call.method}`);

  // The server reads the key only from REATCH_API_KEY; the runner set it to the environment key.
  if (config.apiKey === 'arg') process.env.REATCH_API_KEY = ARG_API_KEY;
  const deps: McpDeps = { env: process.env, stderr: process.stderr };
  if (config.baseUrl.via === 'default') deps.fetch = redirectingFetch(mockUrl);
  const server = createServer(serverOptions(scenario), deps);

  const client = new Client({ name: 'reatch-conformance', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  try {
    const args: Record<string, unknown> = { ...call.params };
    if (call.options?.idempotencyKey !== undefined) args.idempotency_key = call.options.idempotencyKey;
    process.stderr.write(`tools/call ${entry.name} ${JSON.stringify(args)}\n`);
    // The MCP client's own 60 s request timeout is lifted: the retry-after-60 scenarios wait about 60 s,
    // and the scenario's timeouts are the server's to enforce.
    const result = (await client.callTool({ name: entry.name, arguments: args }, undefined, { timeout: 600_000 })) as CallToolResult;
    process.stderr.write(`${JSON.stringify(result)}\n`);

    const structured = result.structuredContent;
    if (!isRecord(structured)) throw new Error('the tool result has no structuredContent object');
    if (result.isError === true) {
      if (!isRecord(structured.error)) throw new Error('the error result has no error object');
      return { ok: false, error: structured.error };
    }
    const meta = result._meta?.reatch;
    if (!isRecord(meta)) throw new Error('the tool result has no _meta.reatch');
    return { ok: true, value: structured, meta: meta as unknown as HarnessMeta };
  } finally {
    await client.close();
  }
}

const { scenario, mockUrl } = await readScenario();
let outcome: HarnessOutcome;
try {
  outcome = await perform(scenario, mockUrl);
} catch (error) {
  // A harness fault, not an SDK outcome: reported under a class no scenario expects.
  outcome = { ok: false, error: { class: 'HarnessError', message: error instanceof Error ? error.message : String(error) } };
}
printOutcome(outcome);
