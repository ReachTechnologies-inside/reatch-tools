// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { ToolOperation } from '@reatch/tools-core';
import { operations } from '@reatch/tools-core';

export interface Node {
  readonly children: Map<string, Node>;
  op?: ToolOperation;
  /** A command that is not an API operation: its key in the local command table. */
  local?: string;
  summary?: string;
}

export function kebab(segment: string): string {
  return segment.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** The command words of an operation: its SDK method segments, kebab-cased. */
export function commandWords(op: ToolOperation): string[] {
  return op.sdkMethod.split('.').map(kebab);
}

/** Commands that run on this machine: command words, local name, summary. */
export const LOCAL_COMMANDS: ReadonlyArray<readonly [readonly string[], string, string]> = [
  [['login'], 'login', 'Store an API key in the OS keychain'],
  [['logout'], 'logout', 'Remove the stored API key'],
  [['whoami'], 'whoami', 'Show which key, mode and base URL are in use'],
  [['webhooks', 'verify'], 'webhooks verify', 'Verify a webhook request signature locally'],
  [['openapi'], 'openapi', 'Print the OpenAPI document this CLI was built from'],
  [['completion'], 'completion', 'Print a shell completion script (bash, zsh or fish)'],
];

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
  for (const [words, local, summary] of LOCAL_COMMANDS) {
    let node = root;
    for (const word of words) {
      let next = node.children.get(word);
      if (next === undefined) {
        next = { children: new Map() };
        node.children.set(word, next);
      }
      node = next;
    }
    node.local = local;
    node.summary = summary;
  }
  return root;
}

export const tree: Node = buildTree();

/** Usage name of a path parameter: `delivery_id` is `<delivery-id>`. */
export function positionalName(param: string): string {
  return `<${param.replace(/_/g, '-')}>`;
}

export function helpRoot(): string {
  const groups = [...tree.children.entries()].map(([name, node]) =>
    node.local !== undefined ? `  ${name.padEnd(14)}${node.summary ?? ''}` : `  ${name.padEnd(14)}${countCommands(node)} command${countCommands(node) === 1 ? '' : 's'}`,
  );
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
    'Run `reatch help <command>` or `reatch <command> --help` for the subcommands and flags of a command.',
    '',
  ].join('\n');
}

function countCommands(node: Node): number {
  let count = node.op === undefined && node.local === undefined ? 0 : 1;
  for (const child of node.children.values()) count += countCommands(child);
  return count;
}

export function helpGroup(words: string[], node: Node): string {
  const lines = [...node.children.entries()].map(([name, child]) => {
    const summary = child.op?.summary ?? child.summary ?? `${countCommands(child)} commands`;
    return `  ${name.padEnd(16)}${summary}`;
  });
  return [`Usage: reatch ${words.join(' ')} <command> [arguments] [flags]`, '', 'Commands:', ...lines, '', 'Run `reatch ' + words.join(' ') + ' <command> --help` for the flags of a command.', ''].join('\n');
}
