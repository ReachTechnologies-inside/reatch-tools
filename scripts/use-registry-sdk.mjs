#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Switches the SDK dependency from the vendored tarball to the published npm package:
//
//   node scripts/use-registry-sdk.mjs --version 0.1.0 [--root <dir>]
//
// Run it once @reatch/sdk@<version> is on npm. It
//   - sets "@reatch/sdk": "<version>" (exact) in every packages/*/package.json that has the dependency,
//   - removes vendor/ (the tarball and vendor/SDK),
//   - removes scripts/vendor-sdk.mjs and the "vendor-sdk" npm script (nothing is vendored any more),
//   - rewrites the README sentence about the vendor/ tarball and drops the Beta prerequisite that asks for this switch.
// Idempotent: a second run changes nothing. Afterwards run `npm install` (updates package-lock.json) and the checks.
// --root (default: the repository) exists for the tests.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const README_VENDOR =
  /Both packages depend on the SDK through a tarball in `vendor\/` \(`vendor\/SDK` names the `reatch-node` commit it was packed from\); `npm run vendor-sdk` replaces it\./;
const README_REGISTRY = 'Both packages depend on the published `@reatch/sdk` on npm, with an exact version.';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!['--version', '--root'].includes(argv[i]) || argv[i + 1] === undefined) {
      throw new Error(`usage: use-registry-sdk.mjs --version <x.y.z> [--root <dir>] (bad argument ${argv[i]})`);
    }
    args[argv[i].slice(2)] = argv[i + 1];
  }
  if (!SEMVER.test(args.version ?? '')) throw new Error(`--version must be an exact version like 0.1.0 (got ${args.version})`);
  return args;
}

function writeIfChanged(file, text) {
  if (readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
}

export function useRegistrySdk(root, version) {
  const dir = join(root, 'packages');
  let changed = 0;
  for (const name of readdirSync(dir)) {
    const file = join(dir, name, 'package.json');
    if (!existsSync(file)) continue;
    const json = JSON.parse(readFileSync(file, 'utf8'));
    if (json.dependencies?.['@reatch/sdk'] === undefined) continue;
    json.dependencies['@reatch/sdk'] = version;
    const text = `${JSON.stringify(json, null, 2)}\n`;
    if (readFileSync(file, 'utf8') !== text) changed += 1;
    writeIfChanged(file, text);
  }
  rmSync(join(root, 'vendor'), { recursive: true, force: true });
  rmSync(join(root, 'scripts', 'vendor-sdk.mjs'), { force: true });
  const rootPkg = join(root, 'package.json');
  writeIfChanged(rootPkg, readFileSync(rootPkg, 'utf8').replace(/^ *"vendor-sdk": "node scripts\/vendor-sdk\.mjs",\n/m, ''));
  const readme = join(root, 'README.md');
  if (existsSync(readme)) {
    let text = readFileSync(readme, 'utf8').replace(README_VENDOR, README_REGISTRY);
    // Beta prerequisite 1 ("switches the SDK dependency ...") is done: drop it and renumber the items after it.
    const step = /^1\. switches the SDK dependency .*\n/m;
    if (step.test(text)) {
      text = text.replace(step, '');
      text = text.replace(/^([2-9])\. (?=makes the repository public|sets `RELEASE_PLEASE_TOKEN`|sets `RELEASE_ENABLED`)/gm, (_, n) => `${Number(n) - 1}. `);
    }
    writeIfChanged(readme, text);
  }
  return changed;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = resolve(args.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  useRegistrySdk(root, args.version);
  console.log(`@reatch/sdk ${args.version} from npm; run \`npm install\` and the checks.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
