// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it } from 'vitest';
import { stripContent } from '../src/content.ts';
import { connect, json } from './harness.ts';

const EMAIL = {
  object: 'email',
  id: 'em_1',
  from: 'a@example.org',
  to: ['b@example.org'],
  subject: 'Your invoice',
  tags: { kind: 'invoice' },
  html: '<p>secret</p>',
  text: 'secret',
  attachments: [{ id: 'att_1', filename: 'invoice.pdf', content_type: 'application/pdf', size: 10 }],
};

const ATTACHMENTS = {
  object: 'list',
  data: [
    { object: 'attachment', id: 'att_1', filename: 'a.pdf', download_url: 'https://files.example/a', expires_at: '2026-12-10T10:00:00Z' },
    { object: 'attachment', id: 'att_2', filename: 'b.pdf', download_url: null, expires_at: null },
  ],
};

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe('stripContent', () => {
  it('removes html and text of email objects and download_url of attachment objects at any depth, nothing else', () => {
    const input = deepFreeze({
      object: 'wrapper',
      html: 'kept: not an email',
      nested: { list: [EMAIL, { object: 'attachment', id: 'att_9', download_url: 'u', text: 'kept' }] },
      other: { object: 'domain', text: 'kept', download_url: 'kept' },
    });
    const { html, text, ...emailRest } = EMAIL;
    void html;
    void text;
    expect(stripContent(input)).toEqual({
      object: 'wrapper',
      html: 'kept: not an email',
      nested: { list: [emailRest, { object: 'attachment', id: 'att_9', text: 'kept' }] },
      other: { object: 'domain', text: 'kept', download_url: 'kept' },
    });
  });

  it('never mutates its input and passes scalars and null through', () => {
    const input = deepFreeze(structuredClone(ATTACHMENTS));
    const before = JSON.stringify(input);
    stripContent(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(stripContent(null)).toBeNull();
    expect(stripContent('text')).toBe('text');
    expect(stripContent([1, { object: 'email', html: 'x' }])).toEqual([1, { object: 'email' }]);
  });
});

describe('content in tool results', () => {
  it('get_email has no html or text by default and keeps subject, to and tags', async () => {
    const { call } = await connect({}, () => json(EMAIL));
    const result = await call('get_email', { id: 'em_1' });
    const content = result.structuredContent as Record<string, unknown>;
    expect(content).not.toHaveProperty('html');
    expect(content).not.toHaveProperty('text');
    expect(content).toMatchObject({ subject: 'Your invoice', to: ['b@example.org'], tags: { kind: 'invoice' }, attachments: EMAIL.attachments });
    expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toEqual(content);
  });

  it('list_email_attachments items lose download_url by default', async () => {
    const { call } = await connect({}, () => json(ATTACHMENTS));
    const result = await call('list_email_attachments', { id: 'em_1' });
    const items = (result.structuredContent as typeof ATTACHMENTS).data;
    for (const item of items) {
      expect(item).not.toHaveProperty('download_url');
      expect(item).toHaveProperty('expires_at');
    }
    expect((result.content as { text: string }[])[0]!.text).not.toContain('files.example');
  });

  it('applies to error results too: an email in the error details loses html and text', async () => {
    const conflict = { error: { type: 'conflict_error', code: 'already_sent', message: 'Already sent.', param: null, details: { email: EMAIL } } };
    const stripped = await connect({}, () => json(conflict, 409));
    const result = await stripped.call('update_email', { id: 'em_1', scheduled_at: '2026-12-11T09:00:00Z' });
    expect(result.isError).toBe(true);
    const details = (result.structuredContent as { error: { details: { email: Record<string, unknown> } } }).error.details;
    expect(details.email).not.toHaveProperty('html');
    expect(details.email).not.toHaveProperty('text');
    expect(details.email).toMatchObject({ subject: 'Your invoice', to: ['b@example.org'] });

    const kept = await connect({ includeContent: true }, () => json(conflict, 409));
    const full = await kept.call('update_email', { id: 'em_1', scheduled_at: '2026-12-11T09:00:00Z' });
    expect((full.structuredContent as { error: { details: unknown } }).error.details).toEqual({ email: EMAIL });
  });

  it('keeps everything with includeContent', async () => {
    const email = await connect({ includeContent: true }, () => json(EMAIL));
    expect((await email.call('get_email', { id: 'em_1' })).structuredContent).toEqual(EMAIL);
    const attachments = await connect({ includeContent: true }, () => json(ATTACHMENTS));
    expect((await attachments.call('list_email_attachments', { id: 'em_1' })).structuredContent).toEqual(ATTACHMENTS);
  });
});
