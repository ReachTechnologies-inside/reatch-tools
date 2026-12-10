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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function systemKeychain(load: () => Promise<{ Entry: new (service: string, account: string, options?: any) => Entry }> = () => import('@napi-rs/keyring')): Keychain {
  let entry: Promise<Entry> | undefined;
  const open = (): Promise<Entry> => {
    entry ??= load().then(
      // On Linux, pin the entry to the Secret Service: the default would fall back to the in-memory kernel keyring, which is lost at reboot.
      (m) => new m.Entry(SERVICE, ACCOUNT, { linux: { store: 'secret-service' } }),
    );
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
