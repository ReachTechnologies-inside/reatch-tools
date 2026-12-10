// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { Keychain } from './index.ts';

const SERVICE = 'reatch';
const ACCOUNT = 'default';

interface Entry {
  getPassword(): string | null;
  setPassword(password: string): void;
  deletePassword(): boolean;
}

/** The OS keychain (service `reatch`, account `default`). The native module loads on first use, so a missing binding means "not available". */
export function systemKeychain(): Keychain {
  let entry: Promise<Entry> | undefined;
  const open = (): Promise<Entry> => {
    entry ??= import('@napi-rs/keyring').then((m) => new m.Entry(SERVICE, ACCOUNT));
    return entry;
  };
  return {
    get: async () => (await open()).getPassword(),
    set: async (key) => (await open()).setPassword(key),
    delete: async () => (await open()).deletePassword(),
    available: async () => {
      try {
        // A missing entry reads as null; any thrown error means the backend is unusable.
        (await open()).getPassword();
        return true;
      } catch {
        return false;
      }
    },
  };
}
