#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Refreshes the vendored SDK tarball from a reatch-node checkout:
//
//   node scripts/vendor-sdk.mjs --from ../reatch-node
//
// Builds and packs the checkout, moves the tarball to vendor/reatch-sdk-<version>-<sha7>.tgz (older
// vendored SDK tarballs, including the pre-rename reatch-<version>-<sha7>.tgz, are removed) and writes vendor/SDK (`commit=<40-hex sha>`, `file=<name>`).
// Refuses a checkout with uncommitted changes. The "@reatch/sdk" dependency of every workspace package
// (file:../../vendor/<name>; a leftover "reatch" key is renamed) is rewritten to the new file name; run `npm install` afterwards.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  if (argv.length !== 2 || argv[0] !== '--from') throw new Error('usage: vendor-sdk.mjs --from <path to reatch-node>');
  return resolve(argv[1]);
}

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

function workspacePackageFiles() {
  const dir = join(root, 'packages');
  return readdirSync(dir)
    .map((name) => join(dir, name, 'package.json'))
    .filter((file) => existsSync(file));
}

function main() {
  const from = parseArgs(process.argv.slice(2));
  const dirty = run('git', ['status', '--porcelain'], from).trim();
  if (dirty) throw new Error(`${from} has uncommitted changes; commit or stash them first:\n${dirty}`);
  const commit = run('git', ['rev-parse', 'HEAD'], from).trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`unexpected commit ${commit}`);
  const version = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')).version;

  run('npm', ['run', 'build'], from);
  const packed = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', from], from));
  const tarball = join(from, packed[0].filename);

  const vendor = join(root, 'vendor');
  mkdirSync(vendor, { recursive: true });
  const file = `reatch-sdk-${version}-${commit.slice(0, 7)}.tgz`;
  copyFileSync(tarball, join(vendor, file)); // the new tarball is in place before any older one is removed
  rmSync(tarball);
  for (const name of readdirSync(vendor)) if (/^reatch-(sdk-)?\d.*\.tgz$/.test(name) && name !== file) rmSync(join(vendor, name));
  writeFileSync(join(vendor, 'SDK'), `commit=${commit}\nfile=${file}\n`);
  for (const pkg of workspacePackageFiles()) {
    const json = JSON.parse(readFileSync(pkg, 'utf8'));
    const deps = json.dependencies;
    if (deps === undefined || (deps['@reatch/sdk'] === undefined && deps.reatch === undefined)) continue;
    delete deps.reatch; // the pre-rename key
    deps['@reatch/sdk'] = `file:../../vendor/${file}`;
    json.dependencies = Object.fromEntries(Object.entries(deps).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    writeFileSync(pkg, `${JSON.stringify(json, null, 2)}\n`);
  }
  console.log(`vendored ${file} (commit ${commit})`);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
