// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it } from 'vitest';
import { buildRequest, UsageError } from '../src/index.ts';
import { operations } from '../src/generated/operations.ts';

function op(sdkMethod: string) {
  const found = operations.find((o) => o.sdkMethod === sdkMethod);
  if (!found) throw new Error(`no operation ${sdkMethod}`);
  return found;
}

describe('buildRequest', () => {
  it('normalises nested date-time', () => {
    const batch = buildRequest(op('batch.send'), { emails: [{ scheduled_at: '2026-12-10T09:00:00+01:00' }] });
    expect(batch.body).toEqual({ emails: [{ scheduled_at: '2026-12-10T08:00:00.000Z' }] });
    const list = buildRequest(op('emails.list'), { created_after: '2026-12-10T09:00:00+01:00' });
    expect(list.query).toEqual({ created_after: '2026-12-10T08:00:00.000Z' });
  });

  it('refuses empty and dot-segment path values', () => {
    for (const id of ['', '.', '..']) expect(() => buildRequest(op('emails.get'), { id }), id).toThrow(UsageError);
    expect(() => buildRequest(op('emails.get'), { id: '..' })).toThrow('the path parameter id must be a non-empty string other than "." and ".."');
    expect(buildRequest(op('emails.get'), { id: '...' }).path).toBe('/emails/...');
  });

  it('leaves map values alone', () => {
    const { body } = buildRequest(op('emails.send'), { tags: { when: '2026-12-10T09:00:00+01:00' } });
    expect(body).toEqual({ tags: { when: '2026-12-10T09:00:00+01:00' } });
  });

  it('leaves Z and unparseable values unchanged', () => {
    const z = buildRequest(op('emails.list'), { created_after: '2026-12-10T09:00:00Z' });
    expect(z.query).toEqual({ created_after: '2026-12-10T09:00:00Z' });
    const bad = buildRequest(op('emails.list'), { created_after: 'next tuesday+01:00' });
    expect(bad.query).toEqual({ created_after: 'next tuesday+01:00' });
  });

  it('leaves date-only values alone and reads offsets without seconds', () => {
    expect(buildRequest(op('emails.list'), { created_after: '2026-12-10' }).query).toEqual({ created_after: '2026-12-10' });
    expect(buildRequest(op('emails.list'), { created_after: '2026-12' }).query).toEqual({ created_after: '2026-12' });
    expect(buildRequest(op('emails.list'), { created_after: '2026-12-10T09:00+01:00' }).query).toEqual({
      created_after: '2026-12-10T08:00:00.000Z',
    });
  });

  it('encodes path parameters', () => {
    expect(buildRequest(op('emails.get'), { id: 'a/b' }).path).toBe('/emails/a%2Fb');
  });

  it('refuses a missing or empty path parameter', () => {
    expect(() => buildRequest(op('emails.get'), {})).toThrow(UsageError);
    expect(() => buildRequest(op('emails.get'), { id: '' })).toThrow(UsageError);
  });

  it('names an unknown key on a GET', () => {
    expect(() => buildRequest(op('emails.list'), { bogus: 1 })).toThrow(/bogus/);
  });

  it('puts the rest of a POST input in the body', () => {
    const r = buildRequest(op('emails.send'), { from: 'a@b.c', to: ['d@e.f'], subject: 's' });
    expect(r).toEqual({ path: '/emails', body: { from: 'a@b.c', to: ['d@e.f'], subject: 's' } });
  });
});
