// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { ConfigurationError, ConnectionError, QuotaExceededError, RateLimitError, ReatchError, SendRateRestrictedError, TimeoutError, WebhookVerificationError } from '@reatch/sdk';

/** A mistake in what the user typed or sent to the tool (unknown flag, invalid JSON, missing path parameter). Exit code 2. */
export class UsageError extends Error {
  override name = 'UsageError';
}

export interface ErrorFields {
  class: string;
  status: number | null;
  type: string | null;
  code: string | null;
  message: string;
  param: string | null;
  details: unknown;
  request_id: string | null;
  retry_after: number | null;
  tier: string | null;
  window: string | null;
  limit: number | null;
  period: 'daily' | 'monthly' | null;
}

/** The error JSON both tools print: every field is present, absent ones are null. */
export function errorJson(error: unknown): { error: ErrorFields } {
  const fields: ErrorFields = {
    class: 'Error',
    status: null,
    type: null,
    code: null,
    message: '',
    param: null,
    details: null,
    request_id: null,
    retry_after: null,
    tier: null,
    window: null,
    limit: null,
    period: null,
  };
  if (!(error instanceof Error)) {
    fields.message = String(error);
    return { error: fields };
  }
  fields.class = error.name;
  fields.message = error.message;
  if (error instanceof ReatchError) {
    fields.status = error.status;
    fields.type = error.type;
    fields.code = error.code;
    fields.param = error.param;
    fields.details = error.details;
    fields.request_id = error.requestId;
  }
  if (error instanceof RateLimitError) fields.retry_after = error.retryAfter;
  if (error instanceof SendRateRestrictedError) {
    fields.tier = error.tier;
    fields.window = error.window;
    fields.limit = error.limit;
  }
  if (error instanceof QuotaExceededError) fields.period = error.period;
  return { error: fields };
}

/** CLI exit code of a failure: 1 API error (and anything unknown), 2 usage or configuration, 3 network, 4 webhook verification. */
export function exitCode(error: unknown): 1 | 2 | 3 | 4 {
  if (error instanceof WebhookVerificationError) return 4;
  if (error instanceof ConnectionError || error instanceof TimeoutError) return 3;
  if (error instanceof ConfigurationError || error instanceof UsageError || error instanceof TypeError) return 2;
  return 1;
}
