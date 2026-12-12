#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Checks what each published package would ship: `npm pack --dry-run --json` in packages/cli and
// packages/mcp must list only dist/**, README.md, LICENSE and package.json, and each of README.md,
// LICENSE, package.json and at least one dist/ file. Run after `npm run build`.
// --listing <file> checks a saved `npm pack --dry-run --json` output instead (the tests' fixtures).
// Also checks each package's package.json for repository.url and repository.directory (npm provenance needs
// them) and that the directory is the package's path. --root <dir> reads packages from another tree (tests).
// Exits 0 when every package passes, 1 when one does not, 2 on a usage error.
//
//   node scripts/check-pack.mjs [--listing <file>] [--root <dir>]

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

let ROOT = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES = ['packages/cli', 'packages/mcp'];
const REQUIRED = ['package.json', 'README.md', 'LICENSE'];

function fail(message) {
  console.error(`check-pack: ${message}`);
  process.exit(2);
}

/** The problems of one package's listing: files it should not ship, files it should and does not. */
function problems(entry) {
  const paths = entry.files.map((file) => file.path.replace(/\\/g, '/'));
  const found = [];
  for (const path of paths) {
    if (!REQUIRED.includes(path) && !path.startsWith('dist/')) found.push(`${entry.name} ships ${path}`);
  }
  for (const path of REQUIRED) {
    if (!paths.includes(path)) found.push(`${entry.name} does not ship ${path}`);
  }
  if (!paths.some((path) => path.startsWith('dist/'))) found.push(`${entry.name} ships no dist/ file (run \`npm run build\` first)`);
  return found;
}

/** Problems with the repository metadata of the package in dir (npm provenance requires it). */
function metadataProblems(dir) {
  let json;
  try {
    json = JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8'));
  } catch (error) {
    return [`${dir}/package.json cannot be read: ${error.message}`];
  }
  const repo = json.repository;
  const found = [];
  if (typeof repo?.url !== 'string' || repo.url === '') found.push(`${json.name} has no repository.url`);
  if (typeof repo?.directory !== 'string' || repo.directory === '') found.push(`${json.name} has no repository.directory`);
  else if (repo.directory !== dir) found.push(`${json.name} repository.directory is ${repo.directory}, expected ${dir}`);
  return found;
}

function parseListing(text, source) {
  let listing;
  try {
    listing = JSON.parse(text);
  } catch (error) {
    fail(`${source} is not JSON: ${error.message}`);
  }
  const valid = Array.isArray(listing) && listing.length > 0 && listing.every((e) => typeof e?.name === 'string' && Array.isArray(e.files) && e.files.every((f) => typeof f?.path === 'string'));
  if (!valid) fail(`${source} is not the output of \`npm pack --dry-run --json\``);
  return listing;
}

let listingFile;
try {
  const { values } = parseArgs({ options: { listing: { type: 'string' }, root: { type: 'string' } }, strict: true });
  listingFile = values.listing;
  if (values.root !== undefined) ROOT = resolve(values.root);
} catch (error) {
  fail(error.message);
}

const entries = [];
if (listingFile !== undefined) {
  let text;
  try {
    text = readFileSync(listingFile, 'utf8');
  } catch (error) {
    fail(`cannot read ${listingFile}: ${error.message}`);
  }
  entries.push(...parseListing(text, listingFile));
} else {
  for (const dir of PACKAGES) {
    const result = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: join(ROOT, dir), encoding: 'utf8', shell: process.platform === 'win32' });
    if (result.status !== 0) fail(`npm pack --dry-run failed in ${dir}:\n${result.stderr}`);
    entries.push(...parseListing(result.stdout, `npm pack --dry-run --json in ${dir}`));
  }
}

const found = [...entries.flatMap(problems), ...PACKAGES.flatMap(metadataProblems)];
if (found.length > 0) {
  for (const problem of found) console.error(`check-pack: ${problem}`);
  console.error('check-pack: a published package ships only dist/, README.md, LICENSE and package.json (its "files" field), and its package.json names the repository and its directory.');
  process.exit(1);
}
for (const entry of entries) console.log(`${entry.name}: ${entry.files.map((f) => f.path).join(', ')}`);
