#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Runs the conformance suite against one tool's harness (conformance/<tool>-harness.ts) with its
// not-applicable list (conformance/<tool>-not-applicable.json). The suite is the sibling checkout
// ../reatch-sdk-conformance, built (`npm run build` there), or REATCH_CONFORMANCE_DIR. Further
// arguments go to `reatch-conformance run` (`--group retries`, `--id resources/emails-get`, `--json`).
//
//   node scripts/conformance.mjs cli|mcp [--group <group>] [--id <id>]

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const [tool, ...rest] = process.argv.slice(2);

function fail(message) {
  console.error(`conformance: ${message}`);
  process.exit(2);
}

if (tool !== 'cli' && tool !== 'mcp') fail('usage: node scripts/conformance.mjs cli|mcp [reatch-conformance run arguments]');
const harness = join(ROOT, 'conformance', `${tool}-harness.ts`);
const notApplicable = join(ROOT, 'conformance', `${tool}-not-applicable.json`);

const suite = resolve(ROOT, process.env.REATCH_CONFORMANCE_DIR || '../reatch-sdk-conformance');
const runner = join(suite, 'dist', 'cli.js');
if (!existsSync(runner)) fail(`no conformance runner at ${runner}: check out reatch-sdk-conformance there and run \`npm run build\`, or set REATCH_CONFORMANCE_DIR`);

// The runner splits the harness command shell-style; JSON quoting keeps paths with spaces whole.
const command = [process.execPath, '--experimental-strip-types', '--disable-warning=ExperimentalWarning', harness].map((w) => JSON.stringify(w)).join(' ');
const result = spawnSync(process.execPath, [runner, 'run', '--harness', command, '--not-applicable', notApplicable, ...rest], { cwd: suite, stdio: 'inherit' });
if (result.error) fail(result.error.message);
process.exitCode = result.status ?? 2;
