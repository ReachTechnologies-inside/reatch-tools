#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Writes conformance/mcp-not-applicable.json (design §7.2) from the scenario files of the conformance
// suite and the MCP server's tools, so no id is typed by hand. A scenario is not applicable, first rule
// that matches, when:
//   1. it calls webhooks.verify: no webhook verification tool;
//   2. it has `call.iterate`: tools return one page;
//   3. it is configuration/key-from-argument: the server reads the key only from REATCH_API_KEY;
//   4. its method has no MCP tool.
// --check compares instead of writing and exits 1 on drift. The suite is the sibling checkout
// ../reatch-sdk-conformance, built (`npm run build` there), or REATCH_CONFORMANCE_DIR.
// Loads the MCP server from its TypeScript sources (Node 22.18+, or 22.6+ with --experimental-strip-types).
//
//   node --experimental-strip-types scripts/mcp-not-applicable.mjs [--check]

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUTPUT = join(ROOT, 'conformance', 'mcp-not-applicable.json');

const REASONS = {
  verify: 'no webhook verification tool: agents do not receive webhooks',
  iterate: 'tools return one page; the agent pages with cursor',
  keyArgument: 'the server reads the key only from REATCH_API_KEY',
  noTool: 'no MCP tool for this operation',
};

function fail(message) {
  console.error(`mcp-not-applicable: ${message}`);
  process.exit(2);
}

let check;
try {
  ({ values: { check } } = parseArgs({ options: { check: { type: 'boolean', default: false } }, strict: true }));
} catch (error) {
  fail(error.message);
}

const suite = resolve(ROOT, process.env.REATCH_CONFORMANCE_DIR || '../reatch-sdk-conformance');
const loader = join(suite, 'dist', 'scenario.js');
if (!existsSync(loader)) fail(`no conformance suite at ${suite}: check out reatch-sdk-conformance there and run \`npm run build\`, or set REATCH_CONFORMANCE_DIR`);

const { loadScenarios } = await import(pathToFileURL(loader).href);
const { allTools } = await import('../packages/mcp/src/tools.ts');
const withTool = new Set(allTools().map((tool) => tool.op.sdkMethod));

function reason(scenario) {
  const { method, iterate } = scenario.call;
  if (method === 'webhooks.verify') return REASONS.verify;
  if (iterate !== undefined) return REASONS.iterate;
  if (scenario.id === 'configuration/key-from-argument') return REASONS.keyArgument;
  if (!withTool.has(method)) return REASONS.noTool;
  return undefined;
}

const list = {};
for (const scenario of [...loadScenarios(join(suite, 'scenarios'))].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
  const why = reason(scenario);
  if (why !== undefined) list[scenario.id] = why;
}
const text = `${JSON.stringify(list, null, 2)}\n`;

if (check) {
  const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : '';
  if (current !== text) {
    console.error('mcp-not-applicable: conformance/mcp-not-applicable.json is out of date: run `node --experimental-strip-types scripts/mcp-not-applicable.mjs`');
    process.exit(1);
  }
  console.log(`mcp-not-applicable: up to date (${Object.keys(list).length} scenarios)`);
} else {
  writeFileSync(OUTPUT, text);
  console.log(`mcp-not-applicable: wrote ${Object.keys(list).length} scenarios to conformance/mcp-not-applicable.json`);
}
