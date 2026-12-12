// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { Reatch } from '@reatch/sdk';
import { UsageError } from './errors.ts';
import type { JsonSchema, ToolOperation } from './generated/operations.ts';

export interface BuiltRequest {
  path: string;
  query?: Record<string, unknown>;
  body?: unknown;
}

export interface CallMeta {
  status: number;
  request_id: string | null;
  idempotent_replayed: boolean;
}

export interface CallResult {
  data: unknown;
  meta: CallMeta;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const NUMERIC_OFFSET = /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?[+-]\d{2}(?::?\d{2})?$/i;

/** A date-time string with a numeric UTC offset becomes the same instant in UTC (`Z`); anything else is unchanged. */
function normaliseDateTime(value: string): string {
  if (!NUMERIC_OFFSET.test(value)) return value;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? value : time.toISOString();
}

/** Applies the date-time rule along `schema`. Map positions (additionalProperties without properties) are never entered. */
function normalise(value: unknown, schema: JsonSchema | undefined): unknown {
  if (schema === undefined || value === null || value === undefined) return value;
  let result: unknown = value;
  if (typeof result === 'string') {
    if (schema.format === 'date-time') result = normaliseDateTime(result);
  } else if (Array.isArray(result)) {
    const items = schema.items;
    if (isRecord(items)) result = result.map((item) => normalise(item, items));
  } else if (isRecord(result)) {
    const properties = schema.properties;
    if (isRecord(properties)) {
      const copy: Record<string, unknown> = { ...result };
      for (const [key, sub] of Object.entries(properties)) {
        if (key in copy && isRecord(sub)) copy[key] = normalise(copy[key], sub);
      }
      result = copy;
    }
  }
  for (const key of ['allOf', 'anyOf', 'oneOf'] as const) {
    const branches = schema[key];
    if (Array.isArray(branches)) {
      for (const branch of branches) if (isRecord(branch)) result = normalise(result, branch);
    }
  }
  return result;
}

/**
 * Turns one wire-form input object into a request: path parameters fill the path (URI-encoded), keys
 * naming query parameters go to `query`, the rest is the body (an unknown key on an operation without
 * a body is a usage error naming it). The date-time rule is applied to query and body by schema.
 */
export function buildRequest(op: ToolOperation, input: Record<string, unknown>): BuiltRequest {
  const rest: Record<string, unknown> = { ...input };
  let path = op.path;
  for (const name of op.pathParams) {
    const value = rest[name];
    delete rest[name];
    if (value === undefined || value === null || value === '') throw new UsageError(`Missing path parameter: ${name}`);
    if (value === '.' || value === '..') {
      throw new UsageError(`${op.sdkMethod}: the path parameter ${name} must be a non-empty string other than "." and "..".`);
    }
    path = path.replace(`{${name}}`, encodeURIComponent(String(value)));
  }

  const query: Record<string, unknown> = {};
  for (const param of op.query) {
    if (rest[param.name] === undefined) continue;
    query[param.name] = normalise(rest[param.name], param.schema);
    delete rest[param.name];
  }

  const built: BuiltRequest = { path };
  if (Object.keys(query).length > 0) built.query = query;
  const extra = Object.keys(rest);
  if (op.body === null || op.method === 'GET' || op.method === 'DELETE') {
    if (extra.length > 0) {
      throw new UsageError(`Unknown ${extra.length > 1 ? 'keys' : 'key'} for ${op.sdkMethod}: ${extra.join(', ')}`);
    }
  } else if (extra.length > 0 || op.bodyRequired.length > 0 || op.method === 'POST') {
    built.body = normalise(rest, op.body);
  }
  return built;
}

/** Sends the request through `client.request` and returns the wire-form answer with its metadata. */
export async function callOperation(
  client: Reatch,
  op: ToolOperation,
  input: Record<string, unknown>,
  options: { idempotencyKey?: string; signal?: AbortSignal } = {},
): Promise<CallResult> {
  const { path, query, body } = buildRequest(op, input);
  const params: { query?: Record<string, unknown>; body?: unknown } = {};
  if (query !== undefined) params.query = query;
  if (body !== undefined) params.body = body;
  const requestOptions: { idempotencyKey?: string; signal?: AbortSignal } = {};
  if (options.idempotencyKey !== undefined) requestOptions.idempotencyKey = options.idempotencyKey;
  if (options.signal !== undefined) requestOptions.signal = options.signal;
  const { data, response } = await client.request(op.method, path, params, requestOptions).withResponse();
  return {
    data,
    meta: { status: response.status, request_id: response.requestId ?? null, idempotent_replayed: response.idempotentReplayed },
  };
}
