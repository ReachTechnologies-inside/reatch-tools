// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { ReatchError, callOperation, createClient, operations } from '@reatch/tools-core';
import { asString, DEFAULT_BASE_URL, resolveKey, toolConfig } from '../config.ts';
import { keyValueTable } from '../output.ts';
import { GLOBAL_OPTIONS } from '../options.ts';
import type { LocalCommand } from './command.ts';
import { maskKey } from './login.ts';

const USAGE_OP = operations.find((op) => op.sdkMethod === 'usage.get');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One line of the usage object for people: plan and the month's recipients. */
function usageLine(usage: unknown): string {
  if (!isRecord(usage)) return '-';
  const plan = isRecord(usage.plan) && typeof usage.plan.name === 'string' ? usage.plan.name : null;
  const monthly = isRecord(usage.monthly) ? usage.monthly : null;
  const used = typeof monthly?.used === 'number' ? monthly.used : null;
  const limit = typeof monthly?.limit === 'number' ? monthly.limit : null;
  const parts = [plan === null ? null : `plan ${plan}`, used === null || limit === null ? null : `${used} of ${limit} recipients this month`].filter((p) => p !== null);
  return parts.length > 0 ? parts.join(', ') : JSON.stringify(usage);
}

export const whoami: LocalCommand = {
  positionals: [],
  options: GLOBAL_OPTIONS,
  flags: [],
  async run({ values, deps, env }) {
    if (USAGE_OP === undefined) throw new Error('usage.get is missing from the operation table');
    const { key, source } = await resolveKey(asString(values['api-key']), env, deps.keychain);
    const config = toolConfig(values);
    config.apiKey = key;
    const baseUrl = config.baseUrl ?? ((env.REATCH_BASE_URL ?? '') !== '' ? (env.REATCH_BASE_URL as string) : DEFAULT_BASE_URL);
    const client = createClient(config, { env, ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }) });
    let usage: unknown = null;
    try {
      usage = (await callOperation(client, USAGE_OP, {})).data;
    } catch (error) {
      if (!(error instanceof ReatchError && error.status === 403)) throw error;
    }
    const mode = key.startsWith('rch_live_') ? 'live' : key.startsWith('rch_test_') ? 'test' : null;
    const info = { source, key: maskKey(key), mode, base_url: baseUrl, usage };
    if (values.json === true) return { stdout: `${JSON.stringify(info, null, 2)}\n`, stderr: '' };
    const human = { ...info, mode: mode ?? '-', usage: usage === null ? 'sending-only key' : usageLine(usage) };
    return { stdout: `${keyValueTable(human, false)}\n`, stderr: '' };
  },
};
