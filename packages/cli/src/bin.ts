// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { run, type Keychain } from './index.ts';

// Placeholder until the OS keychain lands: no stored key, nothing available.
const keychain: Keychain = {
  get: async () => null,
  set: async () => {},
  delete: async () => false,
  available: async () => false,
};

process.exitCode = await run(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  keychain,
});
