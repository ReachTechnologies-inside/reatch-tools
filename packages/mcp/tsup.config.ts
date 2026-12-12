// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/bin.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  clean: true,
  banner: { js: '#!/usr/bin/env node' },
  noExternal: ['@reatch/tools-core'],
  external: ['@reatch/sdk', /^@modelcontextprotocol\/sdk/],
});
