// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The content rule (design §6.4): a copy of `value` without the `html` and `text` of every object whose
 * `object` is `"email"` and without the `download_url` of every object whose `object` is `"attachment"`,
 * at any depth. Nothing else is removed and the input is never mutated.
 */
export function stripContent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripContent);
  if (!isRecord(value)) return value;
  const removed: readonly string[] = value.object === 'email' ? ['html', 'text'] : value.object === 'attachment' ? ['download_url'] : [];
  // fromEntries defines own properties, so a `__proto__` key from JSON stays data.
  return Object.fromEntries(Object.entries(value).filter(([key]) => !removed.includes(key)).map(([key, child]) => [key, stripContent(child)]));
}
