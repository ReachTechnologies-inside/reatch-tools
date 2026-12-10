// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { ToolOperation } from '@reatch/tools-core';
import { operations } from '@reatch/tools-core';

export interface Node {
  readonly children: Map<string, Node>;
  op?: ToolOperation;
}

export function kebab(segment: string): string {
  return segment.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** The command words of an operation: its SDK method segments, kebab-cased. */
export function commandWords(op: ToolOperation): string[] {
  return op.sdkMethod.split('.').map(kebab);
}

function buildTree(): Node {
  const root: Node = { children: new Map() };
  for (const op of operations) {
    let node = root;
    for (const word of commandWords(op)) {
      let next = node.children.get(word);
      if (next === undefined) {
        next = { children: new Map() };
        node.children.set(word, next);
      }
      node = next;
    }
    node.op = op;
  }
  return root;
}

export const tree: Node = buildTree();

/** Usage name of a path parameter: `delivery_id` is `<delivery-id>`. */
export function positionalName(param: string): string {
  return `<${param.replace(/_/g, '-')}>`;
}

export function helpRoot(): string {
  const groups = [...tree.children.entries()].map(([name, node]) => `  ${name.padEnd(14)}${countCommands(node)} command${countCommands(node) === 1 ? '' : 's'}`);
  return [
    'reatch: command line for the re@ch email API',
    '',
    'Usage: reatch <command> [arguments] [flags]',
    '',
    'Commands:',
    ...groups,
    '',
    'Global flags:',
    '  --api-key <key>        API key (default: REATCH_API_KEY, then the stored key)',
    '  --base-url <url>       API base URL (default: REATCH_BASE_URL)',
    '  --json                 print the API JSON only',
    '  --meta                 add request metadata (status, request id, replay)',
    '  --max-retries <n>      retries on transient failures',
    '  --timeout <seconds>    per-attempt timeout, decimals allowed',
    '  --no-color             never colour the output',
    '  --version              print the version',
    '',
    'Run `reatch <command> --help` for the subcommands and flags of a command.',
    '',
  ].join('\n');
}

function countCommands(node: Node): number {
  let count = node.op === undefined ? 0 : 1;
  for (const child of node.children.values()) count += countCommands(child);
  return count;
}

export function helpGroup(words: string[], node: Node): string {
  const lines = [...node.children.entries()].map(([name, child]) => {
    const summary = child.op?.summary ?? `${countCommands(child)} commands`;
    return `  ${name.padEnd(16)}${summary}`;
  });
  return [`Usage: reatch ${words.join(' ')} <command> [arguments] [flags]`, '', 'Commands:', ...lines, '', 'Run `reatch ' + words.join(' ') + ' <command> --help` for the flags of a command.', ''].join('\n');
}
