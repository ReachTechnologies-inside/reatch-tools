// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { ToolOperation } from '@reatch/tools-core';

export type Kind = 'read' | 'write' | 'destructive' | 'send';

/** The fixed last line of every description (design §6.3). */
export const KIND_LINES: Readonly<Record<Kind, string>> = {
  read: 'Read-only.',
  write: 'Changes your account.',
  destructive: 'Cannot be undone.',
  send: 'Sends real email with a live key; use a test key (`rch_test_…`) while trying things out.',
};

const BODIES_NOTE = 'The message bodies (`html`, `text`) are left out of the result unless the server was started with `--include-content`.';
const LINKS_NOTE = 'The `download_url` is left out of the result unless the server was started with `--include-content`.';

/**
 * Tools whose result schema holds an email with `html`/`text` or an attachment with `download_url` (the
 * content rule of design §6.4 removes them). A test checks this list against the pinned document.
 */
export const CONTENT_TOOLS: readonly string[] = ['get_email', 'update_email', 'cancel_email', 'get_email_attachment'];

const CONTENT_NOTES: Readonly<Record<string, string>> = {
  update_email: BODIES_NOTE,
  cancel_email: BODIES_NOTE,
  get_email_attachment: LINKS_NOTE,
};

/** Said of the tools treated as destructive although the document labels them `write` (RETENTION_AS_DESTRUCTIVE). */
const RETENTION_NOTE =
  'Shortening retention deletes existing emails and content at the next hourly run, and raising it again does not bring them back.';

const SUMMARIES_ONLY =
  'Items are summaries without message bodies; `get_email` returns one email in full (its `html` and `text` need the server started with `--include-content`).';

/** Hand-written text where agents need guidance; it replaces the document's summary and description. */
const OVERRIDES: Readonly<Record<string, string>> = {
  send_email: [
    'Send one email.',
    'Required: `from` (an address on one of your domains), `to` (an address or a list of addresses) and `subject`, plus a body: `html`, `text` or both (a plain-text part is generated from `html` when `text` is absent). Optional: `cc`, `bcc`, `reply_to`, `attachments` (each with a `filename` and Base64 `content`, up to 20), `tags` (an object of name to value, to find the email again later), `headers`, `category` (`transactional` by default, or `marketing`) and `scheduled_at` (an RFC 3339 date-time with a time zone, to send later; `update_email` reschedules and `cancel_email` cancels).',
    'Always pass an `idempotency_key` (for example a UUID you generate). If the call times out or fails with a network error, the email may already have been sent: retry only with the same `idempotency_key`, which returns the first result instead of sending again. The result holds the new email\'s `id`: follow it with `get_email`, `list_email_events` or `list_email_recipients`.',
  ].join('\n\n'),
  send_batch: [
    'Send up to 100 emails in one call.',
    '`emails` is a list of 1–100 emails, each with the fields of `send_email` except `attachments` (use `send_email` for an email with attachments). With `validation: "strict"` (the default) one invalid email refuses the whole batch with a 422 that lists every error; with `permissive` the valid emails are created and each invalid one returns its error in its place. The recipients of the whole batch must fit the quota and sending limits together: otherwise the call fails with 429 and nothing is created.',
    'One `idempotency_key` covers the whole batch. Always pass an `idempotency_key` (for example a UUID you generate). If the call times out or fails with a network error, the email may already have been sent: retry only with the same `idempotency_key`, which returns the first result instead of sending again.',
  ].join('\n\n'),
  list_emails: [
    'List emails, newest first, one page at a time.',
    'To find the emails sent to one address, use `search_emails` with `recipient` instead of paging through this list. Filters: `status`, `last_event`, `domain_id`, `tag`, `created_after` and `created_before` (RFC 3339). `limit` is 1–100 (default 20); pass the result\'s `next_cursor` as `cursor` for the next page, with the same filters. The list reaches back as far as the metadata retention of your team (7 days for test keys).',
    SUMMARIES_ONLY,
  ].join('\n\n'),
  search_emails: [
    'Find the emails of one recipient, newest first, one page at a time.',
    '`recipient` (required) is matched case-insensitively against every to, cc and bcc address. Prefer this to paging through `list_emails` when you look for the emails of one person. The filters of `list_emails` apply as well (`status`, `last_event`, `domain_id`, `tag`, `created_after`, `created_before`); `limit` is 1–100, and the result\'s `next_cursor` goes into `cursor` for the next page.',
    SUMMARIES_ONLY,
  ].join('\n\n'),
  get_email: [
    'Retrieve one email by `id`: sender, recipients, subject, tags, status, last event, schedule and attachment metadata.',
    'For what happened to each recipient, use `list_email_events` or `list_email_recipients`; for one attachment, `get_email_attachment`. ' + BODIES_NOTE,
  ].join('\n\n'),
};

/**
 * The description of a tool: the summary and description from the document (or the hand-written
 * override), the content note where the result can carry message content, the retention note for
 * the retention tool, then the kind line.
 */
export function describeTool(op: ToolOperation, name: string, kind: Kind, retention: boolean): string {
  const parts = OVERRIDES[name] !== undefined ? [OVERRIDES[name]] : [op.summary.trim(), op.description.trim()];
  const notes = [CONTENT_NOTES[name], retention ? RETENTION_NOTE : undefined].filter((n) => n !== undefined).join(' ');
  return [...parts, notes, KIND_LINES[kind]].filter((p) => p !== '').join('\n\n');
}
