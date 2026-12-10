// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { describe, expect, it } from 'vitest';
import { systemKeychain } from '../src/keychain.ts';

describe('systemKeychain', () => {
  it('pins the Linux entry to the Secret Service and uses the reatch service and default account', async () => {
    const made: unknown[][] = [];
    class FakeEntry {
      constructor(...args: unknown[]) {
        made.push(args);
      }
      getPassword(): string | null { return null; }
      setPassword(): void {}
      deletePassword(): boolean { return false; }
    }
    const kc = systemKeychain(async () => ({ Entry: FakeEntry }));
    expect(await kc.available()).toBe(true);
    expect(await kc.get()).toBeNull();
    expect(made).toEqual([['reatch', 'default', { linux: { store: 'secret-service' } }]]);
  });

  it('is unavailable when the backend refuses', async () => {
    class Refusing {
      constructor() {
        throw new Error('no secret service');
      }
    }
    expect(await systemKeychain(async () => ({ Entry: Refusing as never })).available()).toBe(false);
    expect(await systemKeychain(async () => { throw new Error('no binding'); }).available()).toBe(false);
  });
});
