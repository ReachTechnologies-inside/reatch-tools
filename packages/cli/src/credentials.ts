// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { UsageError } from '@reatch/tools-core';
import { readStdin } from './args.ts';
import { isTty } from './config.ts';
import { credentialProps } from './flags.ts';
import type { CliDeps } from './index.ts';
import { hiddenPrompt } from './prompt.ts';
import { kebab } from './commands.ts';
import type { ToolOperation } from '@reatch/tools-core';

/** Name of the flag that reads a credential body property from stdin: `api_token` is `--api-token-stdin`. */
export function stdinFlag(wire: string): string {
  return `${kebab(wire.replace(/_/g, '-'))}-stdin`;
}

/**
 * Credential body properties never come from `--data` or a flag. Each is read from stdin (`--<name>-stdin`) or, on a
 * terminal, from a hidden prompt; a required one without either is a usage error.
 */
export async function applyCredentials(op: ToolOperation, values: Record<string, unknown>, input: Record<string, unknown>, deps: CliDeps, dataFromStdin: boolean): Promise<void> {
  const required = new Set(op.bodyRequired);
  for (const wire of credentialProps(op)) {
    const flag = stdinFlag(wire);
    if (wire in input) throw new UsageError(`${wire} cannot be passed in --data (it would stay in your shell history). Use --${flag}.`);
    const asked = values[flag] === true;
    if (!asked && !required.has(wire)) continue;
    let secret: string;
    if (isTty(deps.stdin)) {
      secret = await hiddenPrompt(`${wire}: `, deps.stdin as NodeJS.ReadableStream, (s) => deps.stderr.write(s));
    } else if (asked) {
      if (dataFromStdin) throw new UsageError(`--${flag} and --data - both read stdin`);
      secret = await readStdin(deps.stdin);
    } else {
      throw new UsageError(`${wire} is required: pass --${flag} and pipe it in, or run on a terminal to be asked.`);
    }
    secret = secret.trim();
    if (secret === '') throw new UsageError(`${wire} is empty`);
    input[wire] = secret;
  }
}
