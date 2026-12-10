// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { UsageError } from '@reatch/tools-core';

/**
 * Asks for a secret on a terminal without echoing it: the question goes to `write`, the typed text is read with the
 * readline output muted. Only used when stdin is a TTY; the unit tests do not cover it (no terminal in CI).
 */
export function hiddenPrompt(question: string, stdin: NodeJS.ReadableStream, write: (text: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    write(question);
    const muted = new Writable({ write: (_chunk, _encoding, done) => done() });
    const rl = createInterface({ input: stdin, output: muted, terminal: true });
    let answered = false;
    rl.once('close', () => {
      if (!answered) {
        write('\n');
        reject(new UsageError('Cancelled.'));
      }
    });
    rl.question('', (answer) => {
      answered = true;
      write('\n');
      rl.close();
      resolve(answer);
    });
  });
}
