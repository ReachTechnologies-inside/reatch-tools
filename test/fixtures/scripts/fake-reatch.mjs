// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Stands in for the built CLI in the check-readme tests: appends its arguments (one JSON line) to the
// file named by FAKE_REATCH_LOG, and exits 2 like an unknown command when an argument is "nope".

import { appendFileSync } from 'node:fs';

const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_REATCH_LOG, `${JSON.stringify({ args, key: process.env.REATCH_API_KEY ?? null })}\n`);
if (args.includes('nope')) {
  process.stderr.write('Error: Unknown command: nope. Run `reatch help` to list the commands.\n');
  process.exit(2);
}
