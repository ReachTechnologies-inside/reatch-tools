// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harness, reatch, useKey } from './harness.ts';

useKey();

describe('local commands', () => {
  it('prints the pinned OpenAPI document', async () => {
    const h = harness();
    expect(await reatch(h, 'openapi')).toBe(0);
    const pinned = JSON.parse(readFileSync(new URL('../../../openapi/openapi.json', import.meta.url), 'utf8')) as { info: { version: string } };
    const printed = JSON.parse(h.stdout()) as { info: { version: string } };
    expect(printed.info.version).toBe(pinned.info.version);
    expect(h.seen).toHaveLength(0);
  });

  it('prints a completion script for each shell', async () => {
    for (const shell of ['bash', 'zsh', 'fish']) {
      const h = harness();
      expect(await reatch(h, 'completion', shell), shell).toBe(0);
      expect(h.stdout(), shell).toContain('emails');
      expect(h.stdout(), shell).toContain('send');
      expect(h.stdout(), shell).toContain(shell === 'fish' ? 'html-file' : '--html-file');
    }
  });

  it('rejects an unknown shell', async () => {
    const h = harness();
    expect(await reatch(h, 'completion', 'powershell')).toBe(2);
    expect(await reatch(h, 'completion')).toBe(2);
  });

  it('prints the version', async () => {
    const h = harness();
    expect(await reatch(h, '--version')).toBe(0);
    expect(h.stdout()).toBe('0.1.0\n');
  });

  it('documents the convenience flags in help', async () => {
    for (const argv of [['help', 'emails', 'send'], ['emails', 'send', '--help']]) {
      const h = harness();
      expect(await reatch(h, ...argv)).toBe(0);
      for (const flag of ['--html-file', '--text-file', '--attach', '--tag', '--header']) expect(h.stdout()).toContain(flag);
      expect(h.stdout()).toContain('Usage: reatch emails send');
    }
    const login = harness();
    expect(await reatch(login, 'login', '--help')).toBe(0);
    expect(login.stdout()).toContain('Usage: reatch login');
    const group = harness();
    expect(await reatch(group, 'webhooks', '--help')).toBe(0);
    expect(group.stdout()).toContain('verify');
  });

  it('keeps help descriptions to one short sentence', async () => {
    const h = harness();
    await reatch(h, 'emails', 'send', '--help');
    for (const line of h.stdout().split('\n')) expect(line.length).toBeLessThanOrEqual(30 + 2 + 84);
  });
});

describe('completion safety', () => {
  it('only puts plain words into the scripts', async () => {
    const { checkWords, scriptFor } = await import('../src/local/completion.ts');
    for (const shell of ['bash', 'zsh', 'fish']) expect(scriptFor(shell).length).toBeGreaterThan(100);
    expect(() => checkWords([{ path: 'a', leaf: false, words: ['ok', '$(touch x)'], flags: [] }])).toThrow(/Refusing/);
    expect(() => checkWords([{ path: 'a; rm', leaf: false, words: [], flags: [] }])).toThrow(/Refusing/);
  });

  it('zsh script parses', async () => {
    const { execFileSync } = await import('node:child_process');
    const { scriptFor } = await import('../src/local/completion.ts');
    try {
      execFileSync('zsh', ['-n', '/dev/stdin'], { input: scriptFor('zsh') });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
  });
});
