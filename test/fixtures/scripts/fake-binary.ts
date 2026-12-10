// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Stands in for a standalone binary in the smoke-binary tests: the CLI from its sources, with a keychain
// kept in the file FAKE_KEYCHAIN_FILE (no OS keychain is touched) that is unavailable when FAKE_KEYCHAIN
// is "absent". The test's wrapper script also holds the marker of an embedded keyring binding.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { run, type Keychain } from '../../../packages/cli/src/index.ts';

const file = process.env.FAKE_KEYCHAIN_FILE as string;
const keychain: Keychain = {
  get: async () => (existsSync(file) ? readFileSync(file, 'utf8') : null),
  set: async (key) => writeFileSync(file, key),
  delete: async () => {
    const had = existsSync(file);
    rmSync(file, { force: true });
    return had;
  },
  available: async () => process.env.FAKE_KEYCHAIN !== 'absent',
};

process.exitCode = await run(process.argv.slice(2), { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, keychain });
