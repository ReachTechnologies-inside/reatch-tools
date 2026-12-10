// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { run } from './index.ts';
import { systemKeychain } from './keychain.ts';

// A closed pipe (`reatch openapi | head`) is not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

process.exitCode = await run(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  keychain: systemKeychain(),
});
