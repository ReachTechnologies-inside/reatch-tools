#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Checks that every `reatch …` command line in the shell code blocks of the CLI README names a command
// that exists, with flags it accepts: each one runs as `reatch <arguments> --help` against the built CLI
// (`--help` answers before any key, file or network is needed) and must exit 0. Run after `npm run build`.
//
// Shell blocks are fenced blocks tagged sh, bash, shell, zsh or console, or untagged. In a console block
// only `$ ` lines are commands. A line ending in `\` continues on the next. Each line is split like a
// shell would (quotes, `#` comments, `|`, `&&`, `||`, `;`, redirections); every simple command whose first
// word, after any `NAME=value` assignments, is `reatch` is checked. Nothing is expanded: `$VAR` and
// `$(…)` stay literal arguments. Exits 1 when a command line fails or there is none, 2 on a usage error.
//
//   node scripts/check-readme.mjs [--readme packages/cli/README.md] [--bin packages/cli/dist/bin.js]

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHELL_LANGUAGES = new Set(['', 'sh', 'bash', 'shell', 'zsh', 'console']);

function usage(message) {
  console.error(`check-readme: ${message}`);
  process.exit(2);
}

/** Fenced shell blocks: their command lines with the README line number each starts on. */
function commandLines(markdown) {
  const lines = markdown.split(/\r?\n/);
  const found = [];
  let fence = null;
  let language = '';
  let pending = null;
  lines.forEach((raw, index) => {
    const open = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)/.exec(raw);
    if (fence === null) {
      if (open !== null) {
        fence = open[1];
        language = open[2].toLowerCase();
      }
      return;
    }
    if (open !== null && raw.trim().startsWith(fence) && raw.trim().replace(/[`~]/g, '') === '') {
      fence = null;
      pending = null;
      return;
    }
    if (!SHELL_LANGUAGES.has(language)) return;
    let text = raw;
    if (pending === null) {
      if (language === 'console') {
        if (!text.startsWith('$ ')) return;
        text = text.slice(2);
      } else if (text.startsWith('$ ')) {
        text = text.slice(2);
      }
    }
    const continues = /\\$/.test(text);
    if (continues) text = text.slice(0, -1);
    pending = pending === null ? { line: index + 1, text } : { line: pending.line, text: `${pending.text} ${text.trimStart()}` };
    if (!continues) {
      found.push(pending);
      pending = null;
    }
  });
  return found;
}

/** Shell words and operators of one line, without expansion; a `#` that starts a word ends the line. */
function tokenize(line) {
  const tokens = [];
  let word = null;
  const end = () => {
    if (word !== null) tokens.push({ word });
    word = null;
  };
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (word === null) {
      const redirect = /^(?:\d*(?:>>|>&|<&|>|<)(?:&?\d+|-)?|&>>?)/.exec(line.slice(i));
      if (redirect !== null) {
        const op = redirect[0];
        tokens.push({ redirect: op, target: !/[<>]&(?:\d+|-)$/.test(op) });
        i += op.length;
        continue;
      }
    }
    if (c === ' ' || c === '\t') {
      end();
      i += 1;
    } else if (c === '#' && word === null) {
      break;
    } else if (c === '|' || c === ';' || c === '&') {
      end();
      const op = /^(?:\|\||&&|\||;|&)/.exec(line.slice(i))[0];
      tokens.push({ op });
      i += op.length;
    } else if (c === '>' || c === '<') {
      end();
    } else if (c === "'") {
      const close = line.indexOf("'", i + 1);
      word = (word ?? '') + line.slice(i + 1, close < 0 ? line.length : close);
      i = close < 0 ? line.length : close + 1;
    } else if (c === '"') {
      let j = i + 1;
      let value = '';
      while (j < line.length && line[j] !== '"') {
        if (line[j] === '\\' && '"\\$`'.includes(line[j + 1] ?? '')) j += 1;
        value += line[j];
        j += 1;
      }
      word = (word ?? '') + value;
      i = j + 1;
    } else if (c === '\\') {
      word = (word ?? '') + (line[i + 1] ?? '');
      i += 2;
    } else if (c === '$' && line[i + 1] === '(') {
      let depth = 0;
      let j = i + 1;
      for (; j < line.length; j += 1) {
        if (line[j] === '(') depth += 1;
        else if (line[j] === ')' && --depth === 0) break;
      }
      word = (word ?? '') + line.slice(i, j + 1);
      i = j + 1;
    } else {
      word = (word ?? '') + c;
      i += 1;
    }
  }
  end();
  return tokens;
}

/** The arguments of each `reatch` invocation on a line. */
function invocations(line) {
  const commands = [[]];
  for (const token of tokenize(line)) {
    if (token.op !== undefined) commands.push([]);
    else commands.at(-1).push(token);
  }
  const found = [];
  for (const tokens of commands) {
    const words = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.redirect !== undefined) {
        if (token.target) i += 1;
      } else {
        words.push(token.word);
      }
    }
    while (words.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words.shift();
    if (words[0] === 'reatch') found.push(words.slice(1));
  }
  return found;
}

let values;
try {
  ({ values } = parseArgs({
    options: {
      readme: { type: 'string', default: join(ROOT, 'packages', 'cli', 'README.md') },
      bin: { type: 'string', default: join(ROOT, 'packages', 'cli', 'dist', 'bin.js') },
    },
    strict: true,
  }));
} catch (error) {
  usage(error.message);
}
if (!existsSync(values.bin)) usage(`no CLI at ${values.bin}: run \`npm run build\` first`);
let markdown;
try {
  markdown = readFileSync(values.readme, 'utf8');
} catch (error) {
  usage(`cannot read ${values.readme}: ${error.message}`);
}

// The CLI sees none of this shell's REATCH_* variables: help needs no key and must not use one.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('REATCH_')));
env.NO_COLOR = '1';
const shown = relative(process.cwd(), values.readme) || values.readme;

let checked = 0;
let failed = 0;
for (const { line, text } of commandLines(markdown)) {
  for (const args of invocations(text)) {
    checked += 1;
    const result = spawnSync(process.execPath, [values.bin, ...args, '--help'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 });
    if (result.status !== 0) {
      failed += 1;
      const why = (result.stderr || result.error?.message || `exit ${result.status ?? result.signal}`).trim().split('\n')[0];
      console.error(`${shown}:${line}: reatch ${args.join(' ')}: ${why}`);
    }
  }
}
if (checked === 0) {
  console.error(`check-readme: ${shown} has no \`reatch\` command line in a shell code block`);
  process.exit(1);
}
if (failed > 0) {
  console.error(`check-readme: ${failed} of ${checked} command lines fail \`reatch <arguments> --help\``);
  process.exit(1);
}
console.log(`check-readme: ${checked} command lines of ${shown} name existing commands`);
