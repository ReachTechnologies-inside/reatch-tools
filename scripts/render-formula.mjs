#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Renders the Homebrew formula (Formula/reatch.rb.template) for one release: the version, the base URL
// of the release's assets and the sha256 of each macOS and Linux binary, read from a directory that holds
// reatch-darwin-arm64, reatch-darwin-x64, reatch-linux-arm64 and reatch-linux-x64 (other files are
// ignored). Prints the formula, or writes it to --output. Exits 1 when a binary is missing or the template
// has a placeholder this script does not fill, 2 on a usage error.
//
//   node scripts/render-formula.mjs --version 0.1.0 \
//     --base-url https://github.com/<owner>/reatch-tools/releases/download/cli-v0.1.0 \
//     --binaries <dir> [--template Formula/reatch.rb.template] [--output reatch.rb]

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TARGETS = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64'];
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
// Characters of a plain https URL only: nothing that could close a Ruby string or interpolate (" \ #{).
const BASE_URL = /^https:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[A-Za-z0-9._~%+@=&-]*)*$/;

function usage(message) {
  console.error(`render-formula: ${message}`);
  process.exit(2);
}

function fail(message) {
  console.error(`render-formula: ${message}`);
  process.exit(1);
}

let values;
try {
  ({ values } = parseArgs({
    options: {
      version: { type: 'string' },
      'base-url': { type: 'string' },
      binaries: { type: 'string' },
      template: { type: 'string', default: join(ROOT, 'Formula', 'reatch.rb.template') },
      output: { type: 'string' },
    },
    strict: true,
  }));
} catch (error) {
  usage(error.message);
}

const { version, binaries, template, output } = values;
const baseUrl = values['base-url']?.replace(/\/+$/, '');
if (version === undefined || baseUrl === undefined || binaries === undefined) {
  usage('usage: node scripts/render-formula.mjs --version <x.y.z> --base-url <https URL> --binaries <dir> [--template <file>] [--output <file>]');
}
if (!SEMVER.test(version)) usage(`--version must be a semantic version without a leading v, got "${version}"`);
if (!BASE_URL.test(baseUrl)) usage(`--base-url must be a plain https URL, got "${baseUrl}"`);

const fills = { VERSION: version, BASE_URL: baseUrl };
for (const target of TARGETS) {
  const file = join(binaries, `reatch-${target}`);
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    fail(`cannot read the ${target} binary ${file}: ${error.message}`);
  }
  fills[`SHA256_${target.toUpperCase().replace('-', '_')}`] = createHash('sha256').update(bytes).digest('hex');
}

let text;
try {
  text = readFileSync(template, 'utf8');
} catch (error) {
  usage(`cannot read the template ${template}: ${error.message}`);
}
const unknown = new Set();
const rendered = text.replace(/\{\{([A-Z0-9_]+)\}\}/g, (placeholder, name) => {
  if (!(name in fills)) unknown.add(placeholder);
  return fills[name] ?? placeholder;
});
if (unknown.size > 0) fail(`the template has placeholders this script does not fill: ${[...unknown].join(', ')}`);
if (/\{\{|\}\}/.test(rendered)) fail('the rendered formula still holds "{{" or "}}": check the template');

if (output === undefined) process.stdout.write(rendered);
else writeFileSync(output, rendered);
