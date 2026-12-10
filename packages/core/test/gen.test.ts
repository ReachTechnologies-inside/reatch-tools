// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { operations } from '../src/generated/operations.ts';

const root = resolve(import.meta.dirname, '..', '..', '..');

function byId(id: string) {
  const op = operations.find((o) => o.operationId === id);
  if (!op) throw new Error(`no operation ${id}`);
  return op;
}

describe('operation table', () => {
  it('has 54 operations', () => {
    expect(operations).toHaveLength(54);
  });

  it('describes emails.send', () => {
    const op = operations.find((o) => o.sdkMethod === 'emails.send');
    expect(op).toBeDefined();
    expect(op).toMatchObject({ method: 'POST', path: '/emails', response: 'object', mcp: 'send' });
    expect(op?.bodyRequired).toEqual(expect.arrayContaining(['from', 'to', 'subject']));
    expect(op?.body).toMatchObject({ type: 'object' });
  });

  it('classifies responses', () => {
    expect(operations.find((o) => o.sdkMethod === 'emails.list')?.response).toBe('page');
    expect(operations.find((o) => o.sdkMethod === 'privacy.exports.download')?.response).toBe('binary');
  });

  it('counts operations by mcp label', () => {
    const count = (label: string | null) => operations.filter((o) => o.mcp === label).length;
    expect([count('read'), count('send'), count('write'), count('destructive'), count(null)]).toEqual([25, 2, 12, 11, 4]);
  });

  it('keeps path parameters in path order and query parameters by name', () => {
    const op = operations.find((o) => o.sdkMethod === 'emails.get');
    expect(op?.pathParams).toEqual(['id']);
    const list = operations.find((o) => o.sdkMethod === 'emails.list');
    expect(list?.query.map((q) => q.name)).toContain('created_after');
    expect(list?.query.find((q) => q.name === 'created_after')?.schema).toMatchObject({ format: 'date-time' });
    expect(byId(list?.operationId ?? '').query.find((q) => q.name === 'limit')?.required).toBe(false);
  });

  it('resolves every $ref inline', () => {
    expect(JSON.stringify(operations)).not.toContain('$ref');
  });
});

describe('generator', () => {
  it('skips operations above phase 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'reatch-gen-'));
    try {
      cpSync(join(root, 'openapi'), join(dir, 'openapi'), { recursive: true });
      const file = join(dir, 'openapi', 'openapi.json');
      const doc = JSON.parse(readFileSync(file, 'utf8'));
      doc.paths['/emails'].post['x-reatch-phase'] = 2;
      const text = JSON.stringify(doc);
      writeFileSync(file, text);
      writeFileSync(join(dir, 'openapi', 'PINNED'), `tag=test\nsha256=${createHash('sha256').update(text).digest('hex')}\n`);
      const run = spawnSync(process.execPath, [join(root, 'scripts', 'gen.mjs'), '--root', dir], { encoding: 'utf8' });
      expect(run.status).toBe(0);
      const out = readFileSync(join(dir, 'packages', 'core', 'src', 'generated', 'operations.ts'), 'utf8');
      expect(out).not.toContain('"sdkMethod": "emails.send"');
      expect(out).toContain('"sdkMethod": "emails.get"');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a tampered document', () => {
    const dir = mkdtempSync(join(tmpdir(), 'reatch-gen-'));
    try {
      cpSync(join(root, 'openapi'), join(dir, 'openapi'), { recursive: true });
      const file = join(dir, 'openapi', 'openapi.json');
      writeFileSync(file, readFileSync(file, 'utf8').replace('"openapi"', ' "openapi"'));
      const run = spawnSync(process.execPath, [join(root, 'scripts', 'gen.mjs'), '--root', dir], { encoding: 'utf8' });
      expect(run.status).toBe(1);
      expect(run.stderr).toContain('sha256');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
