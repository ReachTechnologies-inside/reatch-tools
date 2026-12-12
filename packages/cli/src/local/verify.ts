// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { readFile } from 'node:fs/promises';
import { Reatch } from '@reatch/sdk';
import { UsageError } from '@reatch/tools-core';
import { readStdin } from '../args.ts';
import { asString, isTty } from '../config.ts';
import { GLOBAL_OPTIONS } from '../options.ts';
import type { LocalCommand } from './command.ts';

function headerMap(entries: string[]): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const entry of entries) {
    const at = entry.indexOf(':');
    const name = at < 0 ? '' : entry.slice(0, at).trim().toLowerCase();
    if (name === '') throw new UsageError(`--header expects "Name: value", got "${entry}"`);
    headers[name] = entry.slice(at + 1).trim();
  }
  return headers;
}

export const verify: LocalCommand = {
  positionals: [],
  options: { ...GLOBAL_OPTIONS, secret: { type: 'string' }, 'payload-file': { type: 'string' }, header: { type: 'string', multiple: true } },
  flags: [
    ['--secret <whsec_…>', 'signing secret (default: REATCH_WEBHOOK_SECRET)'],
    ['--payload-file <path>', 'the raw request body (default: stdin)'],
    ['--header "Name: value"', 'a request header, repeatable (webhook-id, webhook-timestamp, webhook-signature)'],
  ],
  async run({ values, deps, env }) {
    const secret = asString(values.secret) ?? ((env.REATCH_WEBHOOK_SECRET ?? '') !== '' ? env.REATCH_WEBHOOK_SECRET : undefined);
    if (secret === undefined) throw new UsageError('No signing secret. Set REATCH_WEBHOOK_SECRET or pass --secret.');
    const entries = values.header === undefined ? [] : (Array.isArray(values.header) ? values.header : [values.header]).map(String);
    const headers = headerMap(entries);

    const file = asString(values['payload-file']);
    let payload: string;
    if (file !== undefined) {
      try {
        payload = await readFile(file, 'utf8');
      } catch (error) {
        throw new UsageError(`Cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      if (isTty(deps.stdin)) throw new UsageError('Pipe the raw request body into this command, or pass --payload-file <path>.');
      payload = await readStdin(deps.stdin);
    }

    // The SDK reads the clock through Date.now; show it the injected time for the duration of the call only.
    const realNow = Date.now;
    if (deps.now !== undefined) Date.now = deps.now;
    try {
      new Reatch(undefined).webhooks.verify({ payload, headers, secret });
    } finally {
      Date.now = realNow;
    }
    return { stdout: `${payload}\n`, stderr: '' };
  },
};
