// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch

import type { LocalCommand } from './command.ts';
import { completion } from './completion.ts';
import { login, logout } from './login.ts';
import { openapi } from './openapi.ts';
import { verify } from './verify.ts';
import { whoami } from './whoami.ts';

/** The local commands by the names `LOCAL_COMMANDS` gives them. */
export const localCommands: Record<string, LocalCommand> = {
  login,
  logout,
  whoami,
  'webhooks verify': verify,
  openapi,
  completion,
};
