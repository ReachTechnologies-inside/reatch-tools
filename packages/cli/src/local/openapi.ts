// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import document from '../../../../openapi/openapi.json' with { type: 'json' };
import { GLOBAL_OPTIONS } from '../options.ts';
import type { LocalCommand } from './command.ts';

export const openapi: LocalCommand = {
  positionals: [],
  options: GLOBAL_OPTIONS,
  flags: [],
  async run() {
    return { stdout: `${JSON.stringify(document, null, 2)}\n`, stderr: '' };
  },
};
