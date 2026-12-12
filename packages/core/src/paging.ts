// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { Reatch } from '@reatch/sdk';
import type { ToolOperation } from './generated/operations.ts';
import { callOperation, type CallMeta } from './request.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Follows `next_cursor` (sent as `cursor`, every other input key kept) until `has_more` is false or `maxItems` is reached. */
export async function collectPages(
  client: Reatch,
  op: ToolOperation,
  input: Record<string, unknown>,
  maxItems?: number,
): Promise<{ items: unknown[]; meta: CallMeta }> {
  const items: unknown[] = [];
  let cursor = input.cursor;
  for (;;) {
    const pageInput = cursor === undefined ? input : { ...input, cursor };
    const { data, meta } = await callOperation(client, op, pageInput);
    const page = isRecord(data) ? data : {};
    if (Array.isArray(page.data)) items.push(...page.data);
    const next = page.next_cursor;
    const done = page.has_more !== true || typeof next !== 'string' || next === '';
    if (maxItems !== undefined && items.length >= maxItems) return { items: items.slice(0, maxItems), meta };
    if (done) return { items, meta };
    cursor = next;
  }
}
