// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it, vi } from 'vitest';
import { KEY, connect, json } from './harness.ts';

const VALIDATION = {
  error: { type: 'validation_error', code: 'invalid_parameter', message: 'to is not a valid address', param: 'to', details: null },
};

describe('tool calls', () => {
  it('identifies itself as reatch with the package version', async () => {
    const { client } = await connect();
    expect(client.getServerVersion()).toEqual({ name: 'reatch', version: '0.1.0' });
  });

  it('send_email sends POST /v1/emails with the arguments as the body and idempotency_key as the header', async () => {
    const created = { object: 'email', id: 'em_1' };
    const { call, seen } = await connect({}, () => json(created, 201, { 'idempotent-replayed': 'false' }));
    const args = { from: 'a@example.org', to: ['b@example.org'], subject: 'Hi', text: 'Hello', idempotency_key: 'key-1' };
    const result = await call('send_email', args);

    expect(seen).toHaveLength(1);
    expect(seen[0]!.method).toBe('POST');
    expect(seen[0]!.url).toBe('https://api.reatch.eu/v1/emails');
    expect(seen[0]!.body).toEqual({ from: 'a@example.org', to: ['b@example.org'], subject: 'Hi', text: 'Hello' });
    expect(seen[0]!.headers['idempotency-key']).toBe('key-1');
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${KEY}`);

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(created);
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(created) }]);
    expect(result._meta).toEqual({ reatch: { status: 201, request_id: 'req_1', idempotent_replayed: false } });
  });

  it('reports a replayed idempotent answer in _meta', async () => {
    const { call } = await connect({}, () => json({ object: 'email', id: 'em_1' }, 201, { 'idempotent-replayed': 'true' }));
    const result = await call('send_email', { from: 'a@example.org', to: 'b@example.org', subject: 'Hi', text: 'x', idempotency_key: 'k' });
    expect(result._meta).toEqual({ reatch: { status: 201, request_id: 'req_1', idempotent_replayed: true } });
  });

  it('turns a 422 into isError with the error JSON, a one-line text and _meta', async () => {
    const { call } = await connect({}, () => json(VALIDATION, 422));
    const result = await call('send_email', { from: 'a@example.org', to: 'nope', subject: 'Hi', text: 'x' });
    expect(result.isError).toBe(true);
    const error = (result.structuredContent as { error: Record<string, unknown> }).error;
    expect(error).toMatchObject({ status: 422, type: 'validation_error', code: 'invalid_parameter', param: 'to', message: 'to is not a valid address', request_id: 'req_1' });
    expect(Object.keys(error).sort()).toEqual(
      ['class', 'status', 'type', 'code', 'message', 'param', 'details', 'request_id', 'retry_after', 'tier', 'window', 'limit', 'period'].sort(),
    );
    expect(result.content).toEqual([{ type: 'text', text: `${String(error.class)}: to is not a valid address` }]);
    expect(result._meta).toEqual({ reatch: { status: 422, request_id: 'req_1', idempotent_replayed: false } });
  });

  it('hidden tool cannot be called', async () => {
    const { call, seen } = await connect();
    const result = await call('delete_domain', { id: 'dom_1' });
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { error: { class: string; message: string } }).error).toMatchObject({ class: 'UsageError', status: null });
    expect((result.structuredContent as { error: { message: string } }).error.message).toContain('--allow-destructive');
    expect(result._meta).toEqual({ reatch: { status: null, request_id: null, idempotent_replayed: false } });
    expect(seen).toHaveLength(0);

    const retention = await call('update_retention_policy', { content_days: 1 });
    expect(retention.isError).toBe(true);
    expect(seen).toHaveLength(0);
  });

  it('calls a destructive tool with --allow-destructive', async () => {
    const { call, seen } = await connect({ allowDestructive: true }, () => json({ object: 'domain', id: 'dom_1', deleted: true }));
    const result = await call('delete_domain', { id: 'dom_1' });
    expect(result.isError).toBeFalsy();
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual(['DELETE https://api.reatch.eu/v1/domains/dom_1']);
  });

  it('refuses an unknown tool without a request', async () => {
    const { call, seen } = await connect({ allowDestructive: true });
    const result = await call('no_such_tool');
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: 'UsageError: Unknown tool: no_such_tool' }]);
    expect(result._meta).toEqual({ reatch: { status: null, request_id: null, idempotent_replayed: false } });
    expect(seen).toHaveLength(0);
  });

  it('refuses an idempotency_key that is not a string, and a missing path parameter, without a request', async () => {
    const { call, seen } = await connect();
    const bad = await call('send_email', { from: 'a@example.org', to: 'b@example.org', subject: 'x', idempotency_key: 5 });
    expect((bad.structuredContent as { error: { class: string } }).error.class).toBe('UsageError');
    expect(bad._meta).toEqual({ reatch: { status: null, request_id: null, idempotent_replayed: false } });
    const missing = await call('get_email', {});
    expect(missing.isError).toBe(true);
    expect((missing.structuredContent as { error: { class: string; message: string } }).error).toMatchObject({ class: 'UsageError', message: 'Missing path parameter: id' });
    expect(seen).toHaveLength(0);
  });

  it('refuses a dot-segment id with an error result and sends nothing', async () => {
    const { call, seen } = await connect();
    const result = await call('get_email', { id: '..' });
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { error: { class: string; message: string } }).error.class).toBe('UsageError');
    expect(result.content).toEqual([{ type: 'text', text: expect.stringContaining('other than "." and ".."') }]);
    expect(result._meta).toEqual({ reatch: { status: null, request_id: null, idempotent_replayed: false } });
    expect(seen).toHaveLength(0);
  });

  it('adds the may-have-been-sent hint to a POST that times out or loses the connection, not to a GET', async () => {
    const hint = 'The request may have been sent; retry only with the same idempotency_key.';
    const lost = async (): Promise<Response> => {
      throw new TypeError('fetch failed');
    };
    const post = await connect({}, lost);
    const sent = await post.call('send_email', { from: 'a@example.org', to: 'b@example.org', subject: 'x', text: 'y' });
    expect(sent.isError).toBe(true);
    expect(sent.content).toEqual([{ type: 'text', text: expect.stringContaining(hint) }]);
    const get = await connect({}, lost);
    const read = await get.call('get_email', { id: 'em_1' });
    expect(read.isError).toBe(true);
    expect(JSON.stringify(read.content)).not.toContain(hint);
    const rejected = await connect({}, () => json(VALIDATION, 422));
    const refused = await rejected.call('send_email', { from: 'a@example.org', to: 'nope', subject: 'x', text: 'y' });
    expect(JSON.stringify(refused.content)).not.toContain(hint);
  });

  it('stops without a second request when the client cancels during a Retry-After wait', async () => {
    const { client, seen } = await connect({ maxRetries: 2 }, () => json({ error: { type: 'rate_limit_error', code: 'rate_limited', message: 'slow' } }, 429, { 'retry-after': '30' }));
    const controller = new AbortController();
    const pending = client.callTool(
      { name: 'send_email', arguments: { from: 'a@example.org', to: 'b@example.org', subject: 'x', text: 'y', idempotency_key: 'k' } },
      undefined,
      { signal: controller.signal },
    );
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    controller.abort();
    await expect(pending).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(seen).toHaveLength(1);
  });

  it('encodes path parameters, sends query parameters, and applies the date-time rule', async () => {
    const { call, seen } = await connect({}, () => json({ object: 'list', data: [], has_more: false }));
    await call('list_email_events', { id: 'em 1/2', limit: 5 });
    expect(seen[0]!.url).toBe('https://api.reatch.eu/v1/emails/em%201%2F2/events?limit=5');
    await call('search_emails', { recipient: 'b@example.org', created_after: '2026-12-10T09:00:00+01:00' });
    expect(seen[1]!.body).toEqual({ recipient: 'b@example.org', created_after: '2026-12-10T08:00:00.000Z' });
  });

  it('uses --base-url, else REATCH_BASE_URL', async () => {
    const fromOption = await connect({ baseUrl: 'http://127.0.0.1:9/' });
    await fromOption.call('get_usage');
    expect(fromOption.seen[0]!.url).toBe('http://127.0.0.1:9/v1/usage');
    const fromEnv = await connect({}, undefined, { REATCH_API_KEY: KEY, REATCH_BASE_URL: 'http://localhost:9' });
    await fromEnv.call('get_usage');
    expect(fromEnv.seen[0]!.url).toBe('http://localhost:9/v1/usage');
  });

  it('wraps a JSON answer that is not an object as { data }', async () => {
    const { call } = await connect({}, () => json([1, 2]));
    const result = await call('get_usage');
    expect(result.structuredContent).toEqual({ data: [1, 2] });
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({ data: [1, 2] }) }]);
  });

  it('turns a network failure into a ConnectionError result with an empty _meta', async () => {
    const { call } = await connect({}, () => {
      throw new TypeError('fetch failed');
    });
    const result = await call('get_usage');
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { error: { class: string; status: unknown } }).error).toMatchObject({ class: 'ConnectionError', status: null });
    expect(result._meta).toEqual({ reatch: { status: null, request_id: null, idempotent_replayed: false } });
  });

  it('missing key: the server starts, says so once on stderr, and every call is a ConfigurationError without a request', async () => {
    const { client, call, seen, stderr } = await connect({ allowDestructive: true }, undefined, {});
    expect(stderr).toEqual(['REATCH_API_KEY is not set: every tool call will fail until it is.\n']);
    expect((await client.listTools()).tools).toHaveLength(50);
    for (const [name, args] of [['get_usage', {}], ['send_email', { from: 'a@example.org', to: 'b@example.org', subject: 'x' }], ['delete_domain', { id: 'd' }]] as const) {
      const result = await call(name, args);
      expect(result.isError).toBe(true);
      const error = (result.structuredContent as { error: { class: string; message: string } }).error;
      expect(error.class).toBe('ConfigurationError');
      expect(error.message).toContain('REATCH_API_KEY');
      expect(result._meta).toEqual({ reatch: { status: null, request_id: null, idempotent_replayed: false } });
    }
    expect(seen).toHaveLength(0);
    expect(stderr).toHaveLength(1);
  });

  it('writes nothing on stderr when the key is set', async () => {
    const { stderr, call } = await connect({}, () => json({ object: 'usage' }));
    await call('get_usage');
    expect(stderr).toEqual([]);
  });
});
