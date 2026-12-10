// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

/** Hand-written column sets of the list commands; any other list shows `id` plus the first five scalar properties. */
const EMAILS = ['id', 'to', 'subject', 'last_event', 'created_at'];
const COLUMNS: Readonly<Record<string, readonly string[]>> = {
  'emails.list': EMAILS,
  'emails.search': EMAILS,
  'domains.list': ['id', 'name', 'status', 'tls', 'created_at'],
  'webhooks.list': ['id', 'url', 'status', 'events', 'created_at'],
  'apiKeys.list': ['id', 'name', 'permission', 'mode', 'display_prefix', 'last_used_at'],
  'suppressions.list': ['id', 'email', 'reason', 'created_at', 'expires_at'],
};

function isScalar(value: unknown): boolean {
  return typeof value !== 'object' || value === null;
}

/** Column keys for the items of a list: the hand-written set, else `id` plus the first five scalar properties of the first item. */
export function columnsFor(sdkMethod: string, items: readonly unknown[]): string[] {
  const fixed = COLUMNS[sdkMethod];
  if (fixed !== undefined) return [...fixed];
  const first = items[0];
  if (typeof first !== 'object' || first === null || Array.isArray(first)) return ['id'];
  const keys = Object.entries(first)
    .filter(([key, value]) => key !== 'id' && key !== 'object' && isScalar(value))
    .map(([key]) => key)
    .slice(0, 5);
  return ['id', ...keys];
}
