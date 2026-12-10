// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'test/**/*.test.ts'],
    testTimeout: 10_000,
  },
});
