// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { operations, type JsonSchema, type ToolOperation } from '@reatch/tools-core';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { describeTool, type Kind } from './descriptions.ts';

/**
 * Tools the document labels `write` that the server treats as destructive (project lead, 2026-12-10):
 * shortening retention makes the next hourly run delete existing emails and content. Emptied once the
 * API labels the operation itself.
 */
export const RETENTION_AS_DESTRUCTIVE: readonly string[] = ['update_retention_policy'];

/** The tool name of an operation: its operationId in snake_case (`sendEmail` → `send_email`, `getAPIKey` → `get_api_key`). */
export function toolName(op: Pick<ToolOperation, 'operationId'>): string {
  return op.operationId
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

export type InputSchema = {
  type: 'object';
  properties: Record<string, JsonSchema>;
  required: string[];
  additionalProperties: false;
};

/**
 * One JSON Schema object with wire names: path parameters (strings, required), query parameters, the
 * body's properties and required list, and an optional `idempotency_key` on POST tools. A name used
 * twice is a startup error: the call could not tell where its value goes.
 */
export function inputSchema(op: ToolOperation): InputSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  const add = (name: string, schema: JsonSchema, isRequired: boolean): void => {
    if (Object.hasOwn(properties, name)) throw new Error(`${op.operationId}: the input name "${name}" is used twice`);
    properties[name] = schema;
    if (isRequired) required.push(name);
  };
  for (const name of op.pathParams) add(name, { type: 'string' }, true);
  for (const param of op.query) add(param.name, param.schema, param.required);
  const body = op.body?.properties;
  if (typeof body === 'object' && body !== null) {
    for (const [name, schema] of Object.entries(body as Record<string, JsonSchema>)) add(name, schema, false);
  }
  required.push(...op.bodyRequired.filter((name) => !required.includes(name)));
  if (op.method === 'POST') add('idempotency_key', { type: 'string' }, false);
  return { type: 'object', properties, required, additionalProperties: false };
}

export interface ToolEntry {
  name: string;
  op: ToolOperation;
  kind: Kind;
  tool: Tool;
}

/** The kind the server applies: the document's label, except for RETENTION_AS_DESTRUCTIVE. */
function kindOf(op: ToolOperation, name: string): Kind | null {
  if (op.mcp === null) return null;
  return RETENTION_AS_DESTRUCTIVE.includes(name) ? 'destructive' : op.mcp;
}

/** Every MCP tool (50), listed or not; built once at startup, so a schema conflict stops the server. */
export function allTools(): ToolEntry[] {
  const entries: ToolEntry[] = [];
  for (const op of operations) {
    const name = toolName(op);
    const kind = kindOf(op, name);
    if (kind === null) continue;
    const annotations: NonNullable<Tool['annotations']> = {
      title: op.summary,
      readOnlyHint: kind === 'read',
      ...(kind === 'read' ? {} : { destructiveHint: kind === 'destructive' }),
      idempotentHint: op.method === 'GET',
      openWorldHint: kind === 'send',
    };
    entries.push({
      name,
      op,
      kind,
      tool: {
        name,
        description: describeTool(op, name, kind, RETENTION_AS_DESTRUCTIVE.includes(name)),
        inputSchema: inputSchema(op),
        annotations,
      },
    });
  }
  return entries;
}
