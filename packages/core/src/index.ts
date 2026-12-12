// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

export { createClient, type ToolConfig, type ToolDeps } from './config.ts';
export { errorJson, exitCode, UsageError, type ErrorFields } from './errors.ts';
export { operations, type JsonSchema, type ToolOperation } from './generated/operations.ts';
export { collectPages } from './paging.ts';
export { buildRequest, callOperation, type BuiltRequest, type CallMeta, type CallResult } from './request.ts';
// The SDK classes the tools branch on, re-exported so the tools import them from one place.
export {
  ApiError,
  AuthenticationError,
  ConfigurationError,
  ConnectionError,
  QuotaExceededError,
  RateLimitError,
  ReatchError,
  SendRateRestrictedError,
  TimeoutError,
  WebhookVerificationError,
} from '@reatch/sdk';
