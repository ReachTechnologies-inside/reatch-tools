// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { UsageError } from '@reatch/tools-core';
import type { ParsedValues } from './args.ts';

function many(value: ParsedValues[string]): string[] {
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).map(String);
}

async function read(path: string): Promise<Buffer> {
  try {
    return await readFile(path);
  } catch (error) {
    throw new UsageError(`Cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Splits `entry` at the first `separator`; both halves must be non-empty after trimming the name (and the value, for headers). */
function pair(flag: string, entry: string, separator: string, shape: string): [string, string] {
  const at = entry.indexOf(separator);
  const name = at < 0 ? '' : entry.slice(0, at).trim();
  if (name === '') throw new UsageError(`--${flag} expects ${shape}, got "${entry}"`);
  return [name, entry.slice(at + 1)];
}

/**
 * `emails send` conveniences: `--html-file`, `--text-file`, `--attach`, `--tag`, `--header`. They are merged into the
 * request `input` after `--data` and the generated flags, so they win over the same key.
 */
export async function applyEmailsSend(values: ParsedValues, input: Record<string, unknown>): Promise<void> {
  for (const body of ['html', 'text']) {
    if (values[body] !== undefined && values[`${body}-file`] !== undefined) throw new UsageError(`--${body} and --${body}-file cannot be used together`);
    const file = values[`${body}-file`];
    if (typeof file === 'string') input[body] = (await read(file)).toString('utf8');
  }
  const attach = many(values.attach);
  if (attach.length > 0) {
    input.attachments = await Promise.all(attach.map(async (path) => ({ filename: basename(path), content: (await read(path)).toString('base64') })));
  }
  const tags = many(values.tag);
  if (tags.length > 0) {
    const map: Record<string, string> = {};
    for (const entry of tags) {
      const [name, value] = pair('tag', entry, '=', 'name=value');
      map[name] = value;
    }
    input.tags = map;
  }
  const headers = many(values.header);
  if (headers.length > 0) {
    const map: Record<string, string> = {};
    for (const entry of headers) {
      const [name, value] = pair('header', entry, ':', '"Name: value"');
      map[name] = value.trim();
    }
    input.headers = map;
  }
}
