// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { UsageError } from '@reatch/tools-core';

export const VALUE_GLOBALS = ['--api-key', '--base-url', '--max-retries', '--timeout'];
export const GLOBAL_FLAGS = ['--json', '--meta', '--no-color', '--help', '-h', '--version'];

/**
 * Splits the leading command words off `argv`, letting global flags come first (`reatch --json emails list`).
 * Returns the words matched, and the remaining arguments in their original order.
 */
export function splitWords(argv: readonly string[], hasChild: (words: string[], next: string) => boolean): { words: string[]; rest: string[] } {
  const words: string[] = [];
  const pre: string[] = [];
  let i = 0;
  while (i < argv.length) {
    const token = argv[i] as string;
    if (token.startsWith('-')) {
      if (VALUE_GLOBALS.includes(token)) {
        pre.push(token);
        if (i + 1 < argv.length) pre.push(argv[i + 1] as string);
        i += 2;
      } else if (GLOBAL_FLAGS.includes(token) || VALUE_GLOBALS.some((g) => token.startsWith(`${g}=`))) {
        pre.push(token);
        i += 1;
      } else break;
    } else if (hasChild(words, token)) {
      words.push(token);
      i += 1;
    } else break;
  }
  return { words, rest: [...pre, ...argv.slice(i)] };
}

const NOT_NEGATABLE = ['json', 'meta', 'all', 'help', 'color'];

export interface OptionSpec {
  type: 'string' | 'boolean';
  multiple?: boolean;
  short?: string;
}

export type ParsedValues = Record<string, string | boolean | (string | boolean)[] | undefined>;

/** Parses flags and positionals strictly; a parser failure becomes a usage error. */
export function parseOptions(args: readonly string[], options: Record<string, OptionSpec>, help: string): { values: ParsedValues; positionals: string[] } {
  for (const token of args) {
    if (token === '--') break;
    if (!token.startsWith('--')) continue;
    const name = token.slice(2).split('=')[0] ?? '';
    const base = name.startsWith('no-') ? name.slice(3) : null;
    const bad = name === 'color' || (base !== null && base !== 'color' && (NOT_NEGATABLE.includes(base) || options[base]?.type !== 'boolean'));
    if (bad) throw new UsageError(`Unknown option '--${name}'. ${help}`);
  }
  try {
    const { values, positionals } = parseArgs({ args: [...args], options, allowPositionals: true, allowNegative: true, strict: true });
    return { values: values as ParsedValues, positionals };
  } catch (error) {
    if (error instanceof Error && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS')) {
      const first = error.message.split(/\.\s/)[0] ?? error.message;
      throw new UsageError(`${first}. ${help}`);
    }
    throw error;
  }
}

export async function readStdin(stdin: NodeJS.ReadableStream | string): Promise<string> {
  if (typeof stdin === 'string') return stdin;
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString('utf8');
}

/** `--data <json>`, `--data @file.json` or `--data -`: the whole wire-form object. */
export async function readData(source: string, stdin: NodeJS.ReadableStream | string): Promise<Record<string, unknown>> {
  let text: string;
  if (source === '-') {
    if (typeof stdin !== 'string' && (stdin as { isTTY?: boolean }).isTTY === true) throw new UsageError('--data - reads JSON from a pipe');
    text = await readStdin(stdin);
  }
  else if (source.startsWith('@')) {
    const path = source.slice(1);
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      throw new UsageError(`Cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else text = source;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new UsageError(`--data is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new UsageError('--data must be a JSON object');
  return parsed as Record<string, unknown>;
}

export function parseRetries(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new UsageError(`--max-retries expects an integer of 0 or more, got "${raw}"`);
  return Number(raw);
}

export function parseSeconds(raw: string): number {
  const n = raw.trim() === '' ? Number.NaN : Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new UsageError(`--timeout expects a positive number of seconds, got "${raw}"`);
  return n;
}
