// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { UsageError } from '@reatch/tools-core';
import { tree, type Node } from '../commands.ts';
import { flagsFor } from '../flags.ts';
import { GLOBAL_OPTIONS, leafOptions } from '../options.ts';
import type { LocalCommand } from './command.ts';
import { localCommands } from './index.ts';

const SHELLS = ['bash', 'zsh', 'fish'];

export interface Entry {
  path: string;
  /** A command that takes arguments: matched by prefix. */
  leaf: boolean;
  words: string[];
  flags: string[];
}

function flagNames(options: Record<string, unknown>): string[] {
  const names = Object.keys(options).map((k) => (k === 'color' ? '--no-color' : `--${k}`));
  return names.sort();
}

function collect(node: Node, words: string[], out: Entry[]): void {
  if (words.length > 0 && node.children.size === 0) {
    let flags: string[] = [];
    let extra: string[] = [];
    if (node.op !== undefined) flags = flagNames(leafOptions(node.op, flagsFor(node.op)));
    else if (node.local !== undefined) {
      flags = flagNames((localCommands[node.local] as LocalCommand).options);
      if (node.local === 'completion') extra = SHELLS;
    }
    out.push({ path: words.join(' '), leaf: true, words: [...extra, ...flags], flags });
    return;
  }
  const names = [...node.children.keys()];
  if (words.length === 0) names.push('help');
  out.push({ path: words.join(' '), leaf: false, words: names, flags: [] });
  for (const [name, child] of node.children) collect(child, [...words, name], out);
}

/** Every group and command with the words to offer after it. */
function entries(): Entry[] {
  const out: Entry[] = [];
  collect(tree, [], out);
  const root = out.find((e) => e.path === '');
  if (root !== undefined) root.words.push(...flagNames(GLOBAL_OPTIONS), '--version');
  return out;
}

const SAFE = /^-{0,2}[a-z0-9-]+$/;

/** Every word that goes into a script must be plain; anything else is refused so no document can inject shell code. */
export function checkWords(list: readonly Entry[]): void {
  for (const e of list) {
    for (const word of [...e.path.split(' ').filter((w) => w !== ''), ...e.words]) {
      if (!SAFE.test(word)) throw new Error(`Refusing to put "${word}" in a completion script`);
    }
  }
}

export function scriptFor(shell: string): string {
  const list = entries();
  checkWords(list);
  return shell === 'bash' ? bash(list) : shell === 'zsh' ? zsh(list) : fish(list);
}

function bash(list: Entry[]): string {
  const cases = list.map((e) => `    "${e.path === '' ? '' : ` ${e.path}`}"${e.leaf ? '*' : ''}) words="${e.words.join(' ')}" ;;`);
  return [
    '# bash completion for reatch',
    '_reatch() {',
    '  local cur="${COMP_WORDS[COMP_CWORD]}" path="" w i words=""',
    '  for ((i = 1; i < COMP_CWORD; i++)); do',
    '    w="${COMP_WORDS[i]}"',
    '    case "$w" in -*) ;; *) path="$path $w" ;; esac',
    '  done',
    '  case "$path" in',
    ...cases,
    '  esac',
    '  COMPREPLY=($(compgen -W "$words" -- "$cur"))',
    '}',
    'complete -F _reatch reatch',
    '',
  ].join('\n');
}

function zsh(list: Entry[]): string {
  const cases = list.map((e) => `    "${e.path === '' ? '' : ` ${e.path}`}"${e.leaf ? '*' : ''}) candidates=(${e.words.join(' ')}) ;;`);
  return [
    '#compdef reatch',
    '# zsh completion for reatch',
    '_reatch() {',
    '  local path_="" w',
    '  local -a candidates',
    '  for w in "${(@)words[2,CURRENT-1]}"; do',
    '    [[ "$w" == -* ]] || path_="$path_ $w"',
    '  done',
    '  case "$path_" in',
    ...cases,
    '  esac',
    '  compadd -a candidates',
    '}',
    'if [ "$funcstack[1]" = "_reatch" ]; then',
    '  _reatch "$@"',
    'else',
    '  compdef _reatch reatch',
    'fi',
    '',
  ].join('\n');
}

function fish(list: Entry[]): string {
  const lines = [
    '# fish completion for reatch',
    'function __reatch_path',
    '  set -l tokens (commandline -opc)',
    '  set -e tokens[1]',
    '  set -l out',
    '  for t in $tokens',
    "    string match -q -- '-*' $t; or set -a out $t",
    '  end',
    "  string join ' ' -- $out",
    'end',
    'function __reatch_at',
    '  test "$(__reatch_path)" = "$argv[1]"',
    'end',
    'function __reatch_under',
    '  string match -q -- "$argv[1]*" "$(__reatch_path)"',
    'end',
    'complete -c reatch -f',
  ];
  for (const e of list) {
    const condition = e.leaf ? `__reatch_under "${e.path}"` : `__reatch_at "${e.path}"`;
    const plain = e.words.filter((w) => !w.startsWith('--'));
    if (plain.length > 0) lines.push(`complete -c reatch -n '${condition}' -a '${plain.join(' ')}'`);
    for (const f of e.words.filter((w) => w.startsWith('--'))) lines.push(`complete -c reatch -n '${condition}' -l ${f.slice(2)}`);
  }
  lines.push('');
  return lines.join('\n');
}

export const completion: LocalCommand = {
  positionals: ['<bash|zsh|fish>'],
  options: GLOBAL_OPTIONS,
  flags: [],
  async run({ positionals }) {
    const shell = positionals[0] as string;
    if (!SHELLS.includes(shell)) throw new UsageError(`Unknown shell "${shell}". Choose one of: ${SHELLS.join(', ')}.`);
    return { stdout: scriptFor(shell), stderr: '' };
  },
};
