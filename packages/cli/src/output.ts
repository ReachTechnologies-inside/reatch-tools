// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { CallMeta, ToolOperation } from '@reatch/tools-core';
import { columnsFor } from './columns.ts';

const BOLD = (s: string, color: boolean): string => (color ? `\u001b[1m${s}\u001b[22m` : s);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Collapses whitespace and drops control characters (C0, DEL, C1, so no escape sequence) from API text shown to a person. */
export function clean(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string') return clean(value);
  if (Array.isArray(value) && value.every((v) => typeof v !== 'object' || v === null)) return clean(value.map((v) => String(v)).join(', '));
  if (typeof value === 'object') return clean(JSON.stringify(value));
  return clean(String(value));
}

/** An object as a two-column key/value table; nested values are compact JSON. */
export function keyValueTable(data: Record<string, unknown>, color: boolean): string {
  const keys = Object.keys(data);
  const width = Math.max(0, ...keys.map((k) => k.length));
  return keys
    .map((key) => {
      const value = data[key];
      const text = clean(typeof value === 'string' ? value : value === null || value === undefined ? '-' : JSON.stringify(value));
      return `${BOLD(clean(key), color)}${' '.repeat(width - key.length + 2)}${text}`;
    })
    .join('\n');
}

/** Items as a table whose columns come from `columnsFor`. */
export function itemTable(op: ToolOperation, items: readonly unknown[], color: boolean): string {
  if (items.length === 0) return 'No results.';
  const columns = columnsFor(op.sdkMethod, items);
  const rows = items.map((item) => columns.map((c) => (isRecord(item) ? cell(item[c]) : cell(item))));
  const widths = columns.map((c, i) => Math.max(c.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[], style: (s: string) => string): string =>
    cells.map((text, i) => (i === cells.length - 1 ? style(text) : style(text) + ' '.repeat((widths[i] ?? 0) - text.length + 2))).join('');
  return [line(columns.map((c) => c.toUpperCase()), (s) => BOLD(s, color)), ...rows.map((r) => line(r, (s) => s))].join('\n');
}

/** The human rendering of one answer. */
export function humanOutput(op: ToolOperation, data: unknown, color: boolean): string {
  if (data === null || data === undefined) return '';
  if (isRecord(data) && Array.isArray(data.data) && (op.response === 'page' || data.object === 'list')) {
    let text = itemTable(op, data.data, color);
    if (data.has_more === true && typeof data.next_cursor === 'string' && data.next_cursor !== '') {
      text += `\nmore: --cursor ${data.next_cursor}`;
    }
    return `${text}\n`;
  }
  if (isRecord(data)) {
    let text = keyValueTable(data, color);
    if (op.sdkMethod === 'apiKeys.create' && typeof data.token === 'string') {
      text += '\n\nThis token will not be shown again. Store it now.';
    }
    return `${text}\n`;
  }
  return `${clean(typeof data === 'string' ? data : JSON.stringify(data))}\n`;
}

/** The human rendering of the items collected with `--all`. */
export function humanItems(op: ToolOperation, items: readonly unknown[], color: boolean): string {
  return `${itemTable(op, items, color)}\n`;
}

export function jsonOutput(data: unknown, meta: CallMeta | null): string {
  const value = meta === null ? data : { data, meta };
  return `${JSON.stringify(value === undefined ? null : value, null, 2)}\n`;
}

/** `Error: <message> (<type>, <code>, request <id>)` with the absent parts left out. */
export function humanError(error: { message: string; type: string | null; code: string | null; request_id: string | null }, color: boolean): string {
  const parts = [error.type, error.code, error.request_id === null ? null : `request ${error.request_id}`].filter((p): p is string => p !== null);
  const label = color ? '\u001b[31mError:\u001b[39m' : 'Error:';
  return `${label} ${clean(error.message)}${parts.length > 0 ? ` (${clean(parts.join(', '))})` : ''}\n`;
}
