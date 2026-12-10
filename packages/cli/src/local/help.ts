// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { ToolOperation } from '@reatch/tools-core';
import { positionalName } from '../commands.ts';
import type { FlagSpec } from '../flags.ts';
import { conveniencesFor } from '../options.ts';
import type { LocalCommand } from './command.ts';

/** The first sentence of a description, cut to about 80 characters. */
export function oneLine(text: string): string {
  const first = (/^.*?(?:(?<!\be\.g|\bi\.e)[.!?](?=\s)|$)/s.exec(text.replace(/\s+/g, ' ').trim())?.[0] ?? '').trim();
  return first.length > 80 ? `${first.slice(0, 77).trimEnd()}...` : first;
}

const flag = (name: string, text: string): string => `  ${name.padEnd(30)}${text}`.trimEnd();

function globalFlagLines(): string[] {
  return [
    flag('--json', 'print the API JSON only'),
    flag('--meta', 'add request metadata'),
    flag('--api-key <key>', 'API key'),
    flag('--base-url <url>', 'API base URL'),
    flag('--max-retries <n>', 'retries on transient failures'),
    flag('--timeout <seconds>', 'per-attempt timeout'),
    flag('--no-color', 'never colour the output'),
  ];
}

export function helpLeaf(words: string[], op: ToolOperation, specs: readonly FlagSpec[]): string {
  const positionals = op.pathParams.map(positionalName);
  const lines = [op.summary, '', `Usage: reatch ${[...words, ...positionals].join(' ')} [flags]`];
  const own = specs.map((s) => {
    const value = s.kind.type === 'boolean' ? '' : ` <${s.kind.type === 'array' ? s.kind.item : s.kind.type}>`;
    const label = s.kind.type === 'boolean' ? `--${s.name}, --no-${s.name}` : `--${s.name}${value}`;
    return flag(label + (s.kind.type === 'array' ? ' (repeatable)' : ''), oneLine(s.description));
  });
  lines.push('', 'Flags:');
  lines.push(flag('--data <json|@file|->', 'the whole request object; flags override its keys'));
  lines.push(...own);
  for (const c of conveniencesFor(op)) {
    lines.push(flag(`--${c.name}${c.arg === null ? '' : ` <${c.arg}>`}`, c.description));
  }
  if (op.method === 'POST') lines.push(flag('--idempotency-key <key>', 'make the request safe to retry'));
  if (op.response === 'page') {
    lines.push(flag('--all', 'follow every page and print all items'));
    lines.push(flag('--max-items <n>', 'with --all, stop after n items'));
  }
  lines.push(...globalFlagLines(), '');
  return lines.join('\n');
}

export function helpLocal(words: string[], summary: string, command: LocalCommand): string {
  const lines = [summary, '', `Usage: reatch ${[...words, ...command.positionals].join(' ')} [flags]`, '', 'Flags:'];
  for (const [label, text] of command.flags) lines.push(flag(label, text));
  lines.push(...globalFlagLines(), '');
  return lines.join('\n');
}
