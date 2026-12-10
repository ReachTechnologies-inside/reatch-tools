#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Operation coverage of one tool against the conformance suite: writes the SDK methods the tool exposes
// to a JSON file and runs `reatch-conformance coverage --sdk-methods <file>` on it.
//   --tool cli: the SDK method of every CLI command that calls the API (each maps to one operation).
//   --tool mcp: the SDK method of every MCP tool, listed by default or not, with `--scope mcp`.
// The suite is the sibling checkout ../reatch-sdk-conformance, built (`npm run build` there), or
// REATCH_CONFORMANCE_DIR. Exits with the suite's code (0 = every operation covered), 2 on a usage error.
// Loads the CLI or the MCP server from its TypeScript sources (Node 22.18+, or 22.6+ with --experimental-strip-types).
//
//   node --experimental-strip-types scripts/coverage.mjs --tool cli

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function fail(message) {
  console.error(`coverage: ${message}`);
  process.exit(2);
}

let tool;
try {
  ({ values: { tool } } = parseArgs({ options: { tool: { type: 'string' } }, strict: true }));
} catch (error) {
  fail(error.message);
}
if (tool !== 'cli' && tool !== 'mcp') fail('usage: node scripts/coverage.mjs --tool cli|mcp');

/** The SDK method of every node of the CLI command tree that runs an API operation. */
async function cliMethods() {
  const { tree } = await import('../packages/cli/src/commands.ts');
  const methods = [];
  const walk = (node) => {
    if (node.op !== undefined) methods.push(node.op.sdkMethod);
    for (const child of node.children.values()) walk(child);
  };
  walk(tree);
  return methods;
}

/** The SDK method of every MCP tool (all of them, whatever `--allow-destructive` hides). */
async function mcpMethods() {
  const { allTools } = await import('../packages/mcp/src/tools.ts');
  return allTools().map((entry) => entry.op.sdkMethod);
}

const methods = tool === 'mcp' ? await mcpMethods() : await cliMethods();
const scope = tool === 'mcp' ? ['--scope', 'mcp'] : [];

const suite = resolve(ROOT, process.env.REATCH_CONFORMANCE_DIR || '../reatch-sdk-conformance');
const runner = join(suite, 'dist', 'cli.js');
if (!existsSync(runner)) fail(`no conformance runner at ${runner}: check out reatch-sdk-conformance there and run \`npm run build\`, or set REATCH_CONFORMANCE_DIR`);

const dir = mkdtempSync(join(tmpdir(), 'reatch-coverage-'));
try {
  const file = join(dir, `${tool}-methods.json`);
  writeFileSync(file, `${JSON.stringify([...new Set(methods)].sort(), null, 2)}\n`);
  console.log(`${tool}: ${new Set(methods).size} SDK methods`);
  const result = spawnSync(process.execPath, [runner, 'coverage', '--sdk-methods', file, ...scope], { stdio: 'inherit' });
  if (result.error) fail(result.error.message);
  process.exitCode = result.status ?? 2;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
