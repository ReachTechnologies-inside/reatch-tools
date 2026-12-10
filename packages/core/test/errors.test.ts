// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it } from 'vitest';
import {
  ApiError,
  AuthenticationError,
  ConfigurationError,
  ConnectionError,
  errorJson,
  exitCode,
  QuotaExceededError,
  RateLimitError,
  ReatchError,
  SendRateRestrictedError,
  TimeoutError,
  UsageError,
  WebhookVerificationError,
} from '../src/index.ts';

const KEYS = ['class', 'status', 'type', 'code', 'message', 'param', 'details', 'request_id', 'retry_after', 'tier', 'window', 'limit', 'period'];

describe('errorJson', () => {
  it('fills the 13 fields for an API error', () => {
    const e = new ApiError('boom', { status: 500, type: 'api_error', code: 'internal', param: 'x', details: [{ a: 1 }], requestId: 'req_1' });
    const { error } = errorJson(e);
    expect(Object.keys(error)).toEqual(KEYS);
    expect(error).toMatchObject({ class: 'ApiError', status: 500, type: 'api_error', code: 'internal', message: 'boom', param: 'x', request_id: 'req_1' });
    expect(error.details).toEqual([{ a: 1 }]);
    expect([error.retry_after, error.tier, error.window, error.limit, error.period]).toEqual([null, null, null, null, null]);
  });

  it('adds rate-limit, tier and quota fields', () => {
    const rate = errorJson(new RateLimitError('slow', { status: 429, retryAfter: 7 })).error;
    expect(rate).toMatchObject({ class: 'RateLimitError', retry_after: 7, tier: null });
    const send = errorJson(
      new SendRateRestrictedError('cap', { status: 429, code: 'send_rate_restricted', details: { tier: 'new', window: 'hour', limit: 20 } }),
    ).error;
    expect(send).toMatchObject({ class: 'SendRateRestrictedError', tier: 'new', window: 'hour', limit: 20, period: null });
    const quota = errorJson(new QuotaExceededError('quota', { status: 429, code: 'daily_quota_exceeded' })).error;
    expect(quota).toMatchObject({ class: 'QuotaExceededError', period: 'daily', retry_after: null });
  });

  it('keeps absent fields null for client-side errors and other values', () => {
    expect(errorJson(new ConnectionError()).error).toMatchObject({ class: 'ConnectionError', status: null, request_id: null });
    expect(errorJson(new UsageError('bad flag')).error).toMatchObject({ class: 'UsageError', message: 'bad flag', status: null });
    expect(errorJson('plain').error).toMatchObject({ class: 'Error', message: 'plain' });
    expect(Object.keys(errorJson(new TypeError('x')).error)).toEqual(KEYS);
  });
});

describe('exitCode', () => {
  it('maps classes to exit codes', () => {
    expect(exitCode(new AuthenticationError('no', { status: 401 }))).toBe(1);
    expect(exitCode(new RateLimitError('slow', { status: 429 }))).toBe(1);
    expect(exitCode(new ApiError('boom', { status: 500 }))).toBe(1);
    expect(exitCode(new ConfigurationError('no key'))).toBe(2);
    expect(exitCode(new UsageError('bad'))).toBe(2);
    expect(exitCode(new TypeError('secret'))).toBe(2);
    expect(exitCode(new ConnectionError())).toBe(3);
    expect(exitCode(new TimeoutError(1000))).toBe(3);
    expect(exitCode(new WebhookVerificationError('bad signature'))).toBe(4);
  });

  it('returns 1 for a bare ReatchError and for unknown errors', () => {
    expect(exitCode(new ReatchError('x'))).toBe(1);
    expect(exitCode(new Error('x'))).toBe(1);
    expect(exitCode('x')).toBe(1);
  });
});
