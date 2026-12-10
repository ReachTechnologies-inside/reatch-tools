// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { OptionSpec, ParsedValues } from '../args.ts';
import type { Env } from '../config.ts';
import type { CliDeps } from '../index.ts';

export interface Outcome {
  stdout: string | Uint8Array;
  stderr: string;
}

export interface LocalContext {
  values: ParsedValues;
  positionals: string[];
  deps: CliDeps;
  env: Env;
}

/** A command that is not an API operation. */
export interface LocalCommand {
  /** Positional arguments in help, e.g. `<bash|zsh|fish>`; one entry per required argument. */
  positionals: readonly string[];
  options: Record<string, OptionSpec>;
  /** Help lines for the flags the command adds, as [label, description]. */
  flags: ReadonlyArray<readonly [string, string]>;
  run(context: LocalContext): Promise<Outcome>;
}
