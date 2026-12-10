// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { ToolOperation } from '@reatch/tools-core';
import type { OptionSpec } from './args.ts';
import { stdinFlag } from './credentials.ts';
import { credentialProps, type FlagSpec } from './flags.ts';

/** Flags every command takes. */
export const GLOBAL_OPTIONS: Record<string, OptionSpec> = {
  'api-key': { type: 'string' },
  'base-url': { type: 'string' },
  json: { type: 'boolean' },
  meta: { type: 'boolean' },
  'max-retries': { type: 'string' },
  timeout: { type: 'string' },
  color: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
};

/** A hand-written flag of one command, on top of the generated ones. */
export interface Convenience {
  name: string;
  /** The value's name in help, or `null` for a switch. */
  arg: string | null;
  description: string;
  multiple: boolean;
}

export function conveniencesFor(op: ToolOperation): Convenience[] {
  const found: Convenience[] = [];
  if (op.sdkMethod === 'emails.send') {
    found.push(
      { name: 'html-file', arg: 'path', description: 'read the HTML body from a UTF-8 file', multiple: false },
      { name: 'text-file', arg: 'path', description: 'read the plain-text body from a UTF-8 file', multiple: false },
      { name: 'attach', arg: 'path', description: 'attach a file (repeatable)', multiple: true },
      { name: 'tag', arg: 'name=value', description: 'add a tag (repeatable)', multiple: true },
      { name: 'header', arg: 'Name: value', description: 'add an email header (repeatable)', multiple: true },
    );
  }
  if (op.response === 'binary') found.push({ name: 'output', arg: 'path', description: 'write the download to a file (- is stdout)', multiple: false });
  for (const wire of credentialProps(op)) {
    found.push({ name: stdinFlag(wire), arg: null, description: `read ${wire} from stdin (never from --data)`, multiple: false });
  }
  return found;
}

/** Every flag a command accepts: global, `--data`, paging, `--idempotency-key`, generated and hand-written. */
export function leafOptions(op: ToolOperation, specs: readonly FlagSpec[]): Record<string, OptionSpec> {
  const options: Record<string, OptionSpec> = { ...GLOBAL_OPTIONS, data: { type: 'string' } };
  if (op.method === 'POST') options['idempotency-key'] = { type: 'string' };
  if (op.response === 'page') {
    options.all = { type: 'boolean' };
    options['max-items'] = { type: 'string' };
  }
  for (const spec of specs) {
    options[spec.name] = spec.kind.type === 'boolean' ? { type: 'boolean' } : { type: 'string', ...(spec.kind.type === 'array' ? { multiple: true } : {}) };
  }
  for (const c of conveniencesFor(op)) options[c.name] = c.arg === null ? { type: 'boolean' } : { type: 'string', ...(c.multiple ? { multiple: true } : {}) };
  return options;
}
