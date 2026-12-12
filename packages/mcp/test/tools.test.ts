// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { operations, type ToolOperation } from '@reatch/tools-core';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT_TOOLS } from '../src/descriptions.ts';
import { RETENTION_AS_DESTRUCTIVE, inputSchema, toolName } from '../src/index.ts';
import { connect } from './harness.ts';

const KIND_LINES = {
  read: 'Read-only.',
  write: 'Changes your account.',
  destructive: 'Cannot be undone.',
  send: 'Sends real email with a live key; use a test key (`rch_test_…`) while trying things out.',
} as const;

// Sub-processors and competitors a customer must never read about in a tool description. The delivery
// partner's name is kept out of this file's text (stored reversed); more names can come from the
// comma-separated REATCH_FORBIDDEN_NAMES environment variable.
const PARTNER = [...'ogeews'].reverse().join('');
const EXTRA = (process.env.REATCH_FORBIDDEN_NAMES ?? '').split(',').map((n) => n.trim()).filter((n) => n !== '');
const THIRD_PARTY = new RegExp(
  [PARTNER, ...EXTRA, 'resend|postmark|sendgrid|mailgun|mailjet|brevo|sparkpost|mandrill|amazon|\\baws\\b|\\bses\\b|scaleway|\\bovh|hetzner|cloudflare|google|microsoft|twilio'].join('|'),
  'i',
);

const mcpOps = operations.filter((op) => op.mcp !== null);

async function listTools(allowDestructive: boolean): Promise<Tool[]> {
  const { client } = await connect({ allowDestructive });
  return (await client.listTools()).tools;
}

function byName(tools: Tool[], name: string): Tool {
  const tool = tools.find((t) => t.name === name);
  if (tool === undefined) throw new Error(`no tool ${name}`);
  return tool;
}

function kindOf(op: ToolOperation): keyof typeof KIND_LINES {
  return RETENTION_AS_DESTRUCTIVE.includes(toolName(op)) ? 'destructive' : (op.mcp as keyof typeof KIND_LINES);
}

describe('toolName', () => {
  it('turns operationIds into snake_case', () => {
    const name = (operationId: string): string => toolName({ operationId } as ToolOperation);
    expect(name('sendEmail')).toBe('send_email');
    expect(name('setUpDomainDnsCloudflare')).toBe('set_up_domain_dns_cloudflare');
    expect(name('replayWebhookDelivery')).toBe('replay_webhook_delivery');
    expect(name('getAPIKey')).toBe('get_api_key');
    expect(name('listV2Things')).toBe('list_v2_things');
    expect(name('getDNSRecords2')).toBe('get_dns_records2');
  });

  it('gives every operation a unique name made of lowercase letters, digits and underscores', () => {
    const names = operations.map(toolName);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
  });
});

describe('tools/list', () => {
  it('lists 38 tools by default and 50 with --allow-destructive', async () => {
    expect(mcpOps).toHaveLength(50);
    const listed = await listTools(false);
    expect(listed).toHaveLength(38);
    const all = await listTools(true);
    expect(all).toHaveLength(50);
    expect(all.map((t) => t.name).sort()).toEqual(mcpOps.map(toolName).sort());
    for (const tool of listed) expect(kindOf(mcpOps.find((op) => toolName(op) === tool.name)!)).not.toBe('destructive');
  });

  it('treats update_retention_policy as destructive: hidden by default, listed with the flag', async () => {
    expect(RETENTION_AS_DESTRUCTIVE).toEqual(['update_retention_policy']);
    expect((await listTools(false)).map((t) => t.name)).not.toContain('update_retention_policy');
    const tool = byName(await listTools(true), 'update_retention_policy');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tool.description).toMatch(/Cannot be undone\.$/);
    expect(tool.description).toContain('Shortening retention deletes existing emails and content at the next hourly run');
  });

  it('builds input schemas with wire names, required path parameters and an optional idempotency_key on POST tools', async () => {
    const tools = await listTools(true);
    const getEmail = byName(tools, 'get_email');
    expect(getEmail.inputSchema).toEqual({ type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false });

    const attachment = byName(tools, 'get_email_attachment').inputSchema;
    expect(attachment.required).toEqual(['id', 'attachment_id']);

    const send = byName(tools, 'send_email').inputSchema;
    expect(Object.keys(send.properties ?? {})).toEqual(expect.arrayContaining(['from', 'to', 'subject', 'html', 'text', 'reply_to', 'scheduled_at', 'idempotency_key']));
    expect(send.properties?.idempotency_key).toEqual({ type: 'string' });
    expect(send.required).toEqual(['from', 'to', 'subject']);

    const deliveries = byName(tools, 'list_webhook_deliveries').inputSchema;
    expect(Object.keys(deliveries.properties ?? {})).toEqual(['id', 'limit', 'cursor', 'status', 'event_type']);
    expect(deliveries.required).toEqual(['id']);

    for (const op of mcpOps) {
      const schema = byName(tools, toolName(op)).inputSchema;
      expect(schema.type).toBe('object');
      expect((schema as { additionalProperties?: unknown }).additionalProperties).toBe(false);
      expect('idempotency_key' in (schema.properties ?? {})).toBe(op.method === 'POST');
      expect(schema.required ?? []).not.toContain('idempotency_key');
      for (const param of op.pathParams) {
        expect(schema.properties?.[param]).toEqual({ type: 'string' });
        expect(schema.required).toContain(param);
      }
      for (const name of op.bodyRequired) expect(schema.required).toContain(name);
    }
  });

  it('finds no name shared between path, query and body today, and refuses one at startup', () => {
    for (const op of operations) expect(() => inputSchema(op)).not.toThrow();
    const getEmail = operations.find((op) => op.operationId === 'getEmail')!;
    expect(() => inputSchema({ ...getEmail, query: [{ name: 'id', schema: { type: 'string' }, required: false }] })).toThrow(/id/);
    const send = operations.find((op) => op.operationId === 'sendEmail')!;
    expect(() => inputSchema({ ...send, body: { type: 'object', properties: { idempotency_key: { type: 'string' } } } })).toThrow(/idempotency_key/);
  });

  it('annotates per kind (spec §6.3)', async () => {
    const tools = await listTools(true);
    for (const op of mcpOps) {
      const tool = byName(tools, toolName(op));
      const kind = kindOf(op);
      expect(tool.annotations?.title).toBe(op.summary);
      expect(tool.annotations?.readOnlyHint).toBe(kind === 'read');
      expect(tool.annotations?.destructiveHint).toBe(kind === 'read' ? undefined : kind === 'destructive');
      expect(tool.annotations?.idempotentHint).toBe(op.method === 'GET');
      expect(tool.annotations?.openWorldHint).toBe(kind === 'send');
    }
  });

  it('every MCP operation answers with an object or a page', () => {
    for (const op of mcpOps) expect(['object', 'page']).toContain(op.response);
  });
});

describe('descriptions', () => {
  it('end with the kind line and name no third party', async () => {
    const tools = await listTools(true);
    for (const op of mcpOps) {
      const description = byName(tools, toolName(op)).description ?? '';
      expect(description.endsWith(`\n\n${KIND_LINES[kindOf(op)]}`), toolName(op)).toBe(true);
      expect(description, toolName(op)).not.toMatch(THIRD_PARTY);
    }
  });

  it('are the summary, the description and the kind line, unless written by hand', async () => {
    const tools = await listTools(true);
    const domain = operations.find((o) => o.operationId === 'getDomain')!;
    expect(byName(tools, 'get_domain').description).toBe([domain.summary, domain.description.trim(), 'Read-only.'].filter((s) => s !== '').join('\n\n'));
    const webhook = operations.find((o) => o.operationId === 'createWebhook')!;
    expect(byName(tools, 'create_webhook').description).toBe(`${webhook.summary}\n\n${webhook.description.trim()}\n\nChanges your account.`);
    for (const name of ['send_email', 'send_batch', 'list_emails', 'search_emails', 'get_email']) {
      const op = mcpOps.find((o) => toolName(o) === name)!;
      const fromDocument = [op.summary, op.description.trim()].filter((s) => s !== '').join('\n\n');
      expect(byName(tools, name).description?.startsWith(`${fromDocument}\n\n`), name).toBe(false);
    }
    expect(byName(tools, 'list_emails').description).toContain('search_emails');
    expect(byName(tools, 'send_email').description).toContain('rch_test_');
    const retry =
      'Always pass an `idempotency_key` (for example a UUID you generate). If the call times out or fails with a network error, the email may already have been sent: retry only with the same `idempotency_key`, which returns the first result instead of sending again.';
    for (const name of ['send_email', 'send_batch']) {
      const description = byName(tools, name).description ?? '';
      expect(description, name).toContain(retry);
      expect(description.split('rch_test_').length - 1, name).toBe(1);
    }
  });

  it('say that bodies need --include-content on get_email and list_emails', async () => {
    const tools = await listTools(true);
    expect(byName(tools, 'get_email').description).toContain('--include-content');
    expect(byName(tools, 'list_emails').description).toContain('--include-content');
  });

  it('carry the content note exactly on the tools whose result schema holds email bodies or download links', async () => {
    expect([...CONTENT_TOOLS].sort()).toEqual(contentToolsFromDocument());
    const tools = await listTools(true);
    for (const name of CONTENT_TOOLS) expect(byName(tools, name).description, name).toContain('--include-content');
  });
});

/** Tools whose 2xx JSON answer holds an `object: email` with `html`/`text` or an `object: attachment` with `download_url`. */
function contentToolsFromDocument(): string[] {
  type Schema = { [key: string]: unknown };
  const doc = JSON.parse(readFileSync(new URL('../../../openapi/openapi.json', import.meta.url), 'utf8')) as {
    paths: Record<string, Record<string, { operationId?: string; responses?: Record<string, { content?: Record<string, { schema?: Schema }> }> }>>;
    components: { schemas: Record<string, Schema> };
  };
  const resolve = (schema: Schema): Schema => (typeof schema.$ref === 'string' ? doc.components.schemas[schema.$ref.split('/').pop()!]! : schema);
  // Flattens allOf into one view of properties, then walks properties and items.
  const carries = (schema: Schema | undefined, seen: Set<Schema>): boolean => {
    if (schema === undefined) return false;
    const s = resolve(schema);
    if (seen.has(s)) return false;
    const next = new Set(seen).add(s);
    const parts = [s, ...((s.allOf as Schema[] | undefined) ?? []).map(resolve)];
    const props: Record<string, Schema> = Object.assign({}, ...parts.map((p) => (p.properties as Record<string, Schema> | undefined) ?? {}));
    const object = props.object === undefined ? [] : ((props.object.enum as unknown[] | undefined) ?? [props.object.const]);
    if (object.includes('email') && ('html' in props || 'text' in props)) return true;
    if (object.includes('attachment') && 'download_url' in props) return true;
    const children = [...Object.values(props), ...parts.flatMap((p) => [p.items, p.additionalProperties, ...((p.anyOf as Schema[]) ?? []), ...((p.oneOf as Schema[]) ?? [])])];
    return children.some((c) => typeof c === 'object' && c !== null && carries(c as Schema, next));
  };
  const names: string[] = [];
  for (const op of mcpOps) {
    const entry = doc.paths[op.path]?.[op.method.toLowerCase()];
    const responses = Object.entries(entry?.responses ?? {}).filter(([code]) => code.startsWith('2'));
    if (responses.some(([, r]) => carries(r.content?.['application/json']?.schema, new Set()))) names.push(toolName(op));
  }
  return names.sort();
}
