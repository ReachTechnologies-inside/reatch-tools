// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { JsonSchema, ToolOperation } from '@reatch/tools-core';
import { operations, UsageError } from '@reatch/tools-core';
import { kebab } from './commands.ts';

type Scalar = 'string' | 'number' | 'integer' | 'boolean';
export type FlagKind = { readonly type: Scalar } | { readonly type: 'array'; readonly item: Scalar };

export interface FlagSpec {
  /** Flag name without the leading dashes, kebab-case of the wire name. */
  readonly name: string;
  /** The key the value goes back under. */
  readonly wire: string;
  readonly kind: FlagKind;
  readonly description: string;
}

/** Flags every command accepts or the page/POST commands add; a generated flag may not reuse them (except `limit` and `cursor`). */
export const RESERVED_FLAGS: readonly string[] = [
  'api-key', 'base-url', 'json', 'meta', 'max-retries', 'timeout', 'no-color', 'color', 'data', 'idempotency-key',
  'limit', 'cursor', 'all', 'max-items', 'help', 'version',
];
const OWN_PAGING_FLAGS = ['limit', 'cursor'];
/** Body properties that carry a credential and get no flag. */
const CREDENTIAL_PROPERTIES = ['api_token'];

/** The credential body properties of an operation (they get a \`--<name>-stdin\` flag, never a value flag). */
export function credentialProps(op: ToolOperation): string[] {
  const properties = op.body?.properties;
  return isRecord(properties) ? CREDENTIAL_PROPERTIES.filter((p) => p in properties) : [];
}

function isRecord(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const SCALARS: readonly string[] = ['string', 'number', 'integer', 'boolean'];

function typeNames(schema: JsonSchema): string[] {
  const t = schema.type;
  if (typeof t === 'string') return [t];
  if (Array.isArray(t)) return t.filter((x): x is string => typeof x === 'string');
  return [];
}

function scalarOf(schema: JsonSchema): Scalar | null {
  if (Array.isArray(schema.enum) && schema.enum.length > 0 && schema.enum.every((v) => typeof v === 'string')) return 'string';
  const types = typeNames(schema).filter((t) => t !== 'null');
  const only = types[0];
  if (types.length === 1 && only !== undefined && SCALARS.includes(only)) return only as Scalar;
  return null;
}

/** The flag kind of a schema: a scalar, an enum, an array of scalars; a nullable one counts; anything else is `null`. */
export function kindOf(schema: JsonSchema): FlagKind | null {
  const scalar = scalarOf(schema);
  if (scalar !== null) return { type: scalar };
  const types = typeNames(schema).filter((t) => t !== 'null');
  if (types.length === 1 && types[0] === 'array') {
    const item = isRecord(schema.items) ? scalarOf(schema.items) : null;
    return item === null ? null : { type: 'array', item };
  }
  const branches = [schema.anyOf, schema.oneOf].find(Array.isArray);
  if (branches === undefined) return null;
  const kinds: FlagKind[] = [];
  for (const branch of branches) {
    if (!isRecord(branch)) return null;
    if (typeNames(branch).length > 0 && typeNames(branch).every((t) => t === 'null')) continue;
    const kind = kindOf(branch);
    if (kind === null) return null;
    kinds.push(kind);
  }
  const first = kinds[0];
  if (first === undefined) return null;
  const item = (k: FlagKind): Scalar => (k.type === 'array' ? k.item : k.type);
  if (!kinds.every((k) => item(k) === item(first))) return null;
  return kinds.some((k) => k.type === 'array') ? { type: 'array', item: item(first) } : first;
}

function describe(schema: JsonSchema): string {
  const text = typeof schema.description === 'string' ? schema.description : '';
  const first = text.split('\n')[0] ?? '';
  return first.length > 110 ? `${first.slice(0, 107)}...` : first;
}

const cache = new WeakMap<ToolOperation, readonly FlagSpec[]>();

function candidates(op: ToolOperation): FlagSpec[] {
  const found: FlagSpec[] = [];
  const add = (wire: string, schema: JsonSchema): void => {
    if (CREDENTIAL_PROPERTIES.includes(wire)) return;
    const kind = kindOf(schema);
    if (kind !== null) found.push({ name: kebab(wire.replace(/_/g, '-')), wire, kind, description: describe(schema) });
  };
  for (const param of op.query) add(param.name, param.schema);
  const properties = op.body?.properties;
  if (isRecord(properties)) {
    for (const [wire, schema] of Object.entries(properties)) if (isRecord(schema)) add(wire, schema);
  }
  return found;
}

/** Generated flags of an operation; one that would shadow a global flag (other than the operation's own `limit`/`cursor`) is left out. */
export function flagsFor(op: ToolOperation): readonly FlagSpec[] {
  let flags = cache.get(op);
  if (flags === undefined) {
    flags = candidates(op).filter((f) => !RESERVED_FLAGS.includes(f.name) || OWN_PAGING_FLAGS.includes(f.name));
    cache.set(op, flags);
  }
  return flags;
}

/** `sdkMethod: --flag` for every generated flag that had to be dropped because it collides with a global flag. */
export function flagCollisions(operationsToCheck: readonly ToolOperation[] = operations): string[] {
  const collisions: string[] = [];
  for (const op of operationsToCheck) {
    for (const f of candidates(op)) {
      if (RESERVED_FLAGS.includes(f.name) && !OWN_PAGING_FLAGS.includes(f.name)) collisions.push(`${op.sdkMethod}: --${f.name}`);
    }
  }
  return collisions;
}

function convert(spec: FlagSpec, type: Scalar, raw: string): string | number | boolean {
  if (type === 'string') return raw;
  if (type === 'boolean') return raw === 'true';
  const n = raw.trim() === '' ? Number.NaN : Number(raw);
  if (!Number.isFinite(n) || (type === 'integer' && !Number.isInteger(n))) {
    throw new UsageError(`--${spec.name} expects ${type === 'integer' ? 'an integer' : 'a number'}, got "${raw}"`);
  }
  return n;
}

/** Converts the parsed value of one flag by its schema type. */
export function flagValue(spec: FlagSpec, value: string | boolean | (string | boolean)[]): unknown {
  if (spec.kind.type === 'array') {
    const item = spec.kind.item;
    return (Array.isArray(value) ? value : [value]).map((v) => convert(spec, item, String(v)));
  }
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return convert(spec, spec.kind.type, String(value[value.length - 1]));
  return convert(spec, spec.kind.type, value);
}
