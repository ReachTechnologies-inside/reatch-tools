// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// The release and CI scripts as processes, on fixture inputs (test/fixtures/scripts): check-pack on saved
// `npm pack --dry-run --json` listings, render-formula on small fixture binaries, smoke-binary on a fake
// binary whose keychain is a temporary file (never the OS keychain), check-readme on fixture READMEs with
// a fake CLI that records the arguments it is given.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES = join(ROOT, 'test', 'fixtures', 'scripts');

function script(name: string, args: string[], env: Record<string, string> = {}): { code: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts', name), ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env } });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

const temps: string[] = [];
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'reatch-scripts-'));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('check-pack', () => {
  it('passes a listing of dist/, README.md, LICENSE and package.json only', () => {
    const { code, stdout, stderr } = script('check-pack.mjs', ['--listing', join(FIXTURES, 'pack-ok.json')]);
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(stdout).toContain('@reatch/cli');
    expect(stdout).toContain('@reatch/mcp');
  });

  it('fails on any other file and names it', () => {
    const { code, stderr } = script('check-pack.mjs', ['--listing', join(FIXTURES, 'pack-extra.json')]);
    expect(code).toBe(1);
    expect(stderr).toContain('@reatch/cli ships src/index.ts');
    expect(stderr).toContain('@reatch/cli ships tsup.config.ts');
    expect(stderr).not.toContain('dist/bin.js');
  });

  it('fails when README.md or LICENSE is missing', () => {
    const { code, stderr } = script('check-pack.mjs', ['--listing', join(FIXTURES, 'pack-missing.json')]);
    expect(code).toBe(1);
    expect(stderr).toContain('@reatch/mcp does not ship README.md');
    expect(stderr).toContain('@reatch/mcp does not ship LICENSE');
    expect(stderr).not.toContain('does not ship package.json');
  });

  it('fails when repository.url or repository.directory is missing or wrong', () => {
    const root = temp();
    const write = (dir: string, repository?: unknown) => {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(join(root, dir, 'package.json'), JSON.stringify({ name: `@reatch/${dir.slice(9)}`, repository }));
    };
    write('packages/cli', { type: 'git', url: 'git+https://example.com/x.git', directory: 'packages/mcp' });
    write('packages/mcp');
    const { code, stderr } = script('check-pack.mjs', ['--listing', join(FIXTURES, 'pack-ok.json'), '--root', root]);
    expect(code).toBe(1);
    expect(stderr).toContain('@reatch/cli repository.directory is packages/mcp, expected packages/cli');
    expect(stderr).toContain('@reatch/mcp has no repository.url');
    expect(stderr).toContain('@reatch/mcp has no repository.directory');
  });

  it('fails on a listing that is not npm pack JSON', () => {
    const dir = temp();
    writeFileSync(join(dir, 'listing.json'), '{"files": []}');
    const { code, stderr } = script('check-pack.mjs', ['--listing', join(dir, 'listing.json')]);
    expect(code).toBe(2);
    expect(stderr).toContain('check-pack:');
  });
});

describe('render-formula', () => {
  const BASE = 'https://github.com/example/reatch-tools/releases/download/cli-v0.1.0';
  const HASHES = {
    'darwin-arm64': 'feedfa1eaee49b7ccfb940dc68de739b4cb994cf5abb581e911145924bc0c544',
    'darwin-x64': '2c61f189fb1646cc130402bab73a4853a61a98d4b49031638ef8000a3e6b0037',
    'linux-arm64': '6c661f21c77d6f3d24dd01b282d05ed0a6a21b4fea8101b58b1c3ee95271afa3',
    'linux-x64': '83bf34ce66122403b060d8fd4890027d13e95fb1ee0bdda012223ae69a851c99',
  };

  it('fills the template with the version, the URLs and the sha256 of each binary', () => {
    const { code, stdout, stderr } = script('render-formula.mjs', ['--version', '0.1.0', '--base-url', `${BASE}/`, '--binaries', join(FIXTURES, 'binaries')]);
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(stdout).toContain('class Reatch < Formula');
    expect(stdout).toContain('homepage "https://reatch.eu"');
    expect(stdout).toContain('license "MIT"');
    expect(stdout).toContain('version "0.1.0"');
    expect(stdout).toMatch(/^ {2}desc "[^"]+"$/m);
    for (const [target, sha] of Object.entries(HASHES)) {
      // Each URL is followed by the hash of that very binary.
      expect(stdout).toContain(`url "${BASE}/reatch-${target}"\n      sha256 "${sha}"`);
    }
    expect(stdout).not.toContain('windows');
    expect(stdout).toContain('bin.install');
    expect(stdout).toMatch(/test do\n.*reatch --version/s);
    expect(stdout).not.toMatch(/\{\{|\}\}/);
  });

  it('writes the formula to --output', () => {
    const out = join(temp(), 'reatch.rb');
    const { code } = script('render-formula.mjs', ['--version', '1.2.3-beta.1', '--base-url', BASE, '--binaries', join(FIXTURES, 'binaries'), '--output', out]);
    expect(code).toBe(0);
    expect(readFileSync(out, 'utf8')).toContain('version "1.2.3-beta.1"');
  });

  it('fails when a macOS or Linux binary is missing', () => {
    const dir = temp();
    for (const target of ['darwin-arm64', 'darwin-x64', 'linux-arm64']) copyFileSync(join(FIXTURES, 'binaries', `reatch-${target}`), join(dir, `reatch-${target}`));
    const { code, stdout, stderr } = script('render-formula.mjs', ['--version', '0.1.0', '--base-url', BASE, '--binaries', dir]);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('reatch-linux-x64');
  });

  it('refuses a version that is not semver and a base URL that is not https', () => {
    const bad = [
      ['--version', 'v0.1.0', '--base-url', BASE],
      ['--version', '0.1.0', '--base-url', 'http://example.org/download'],
      ['--version', '0.1.0', '--base-url', 'https://example.org/"; system "x'],
      ['--base-url', BASE],
    ];
    for (const args of bad) {
      const { code, stderr } = script('render-formula.mjs', [...args, '--binaries', join(FIXTURES, 'binaries')]);
      expect(code, args.join(' ')).toBe(2);
      expect(stderr, args.join(' ')).toContain('render-formula:');
    }
  });

  it('fails on a template placeholder it does not know', () => {
    const template = join(temp(), 'reatch.rb.template');
    writeFileSync(template, 'version "{{VERSION}}"\nurl "{{BASE_URL}}/x"\nsha256 "{{SHA256_PLAN9_X64}}"\n');
    const { code, stderr } = script('render-formula.mjs', ['--version', '0.1.0', '--base-url', BASE, '--binaries', join(FIXTURES, 'binaries'), '--template', template]);
    expect(code).toBe(1);
    expect(stderr).toContain('{{SHA256_PLAN9_X64}}');
  });
});

describe('smoke-binary', () => {
  /** A POSIX wrapper around fake-binary.ts that holds the marker of an embedded darwin-arm64 binding. */
  function fakeBinary(): { bin: string; store: string } {
    const dir = temp();
    const bin = join(dir, 'reatch');
    const source = join(FIXTURES, 'fake-binary.ts');
    writeFileSync(
      bin,
      `#!/bin/sh\n# /$bunfs/root/keyring.darwin-arm64-abc123.node\nexec "${process.execPath}" --experimental-strip-types --disable-warning=ExperimentalWarning "${source}" "$@"\n`,
      { mode: 0o755 },
    );
    return { bin, store: join(dir, 'keychain.txt') };
  }

  it.skipIf(process.platform === 'win32')('passes the round trip, and leaves the keychain empty', () => {
    const { bin, store } = fakeBinary();
    const { code, stdout } = script('smoke-binary.mjs', ['--bin', bin, '--napi', 'darwin-arm64', '--keychain', 'round-trip'], { FAKE_KEYCHAIN_FILE: store });
    expect(stdout).toContain('ok   login stores the key in the keychain');
    expect(stdout).toContain('ok   whoami reads the key back from the keychain');
    expect(stdout).toContain('ok   logout deletes the stored key');
    expect(stdout).not.toContain('FAIL');
    expect(code).toBe(0);
    expect(existsSync(store)).toBe(false);
  }, 30_000);

  it.skipIf(process.platform === 'win32')('refuses to overwrite a stored key', () => {
    const { bin, store } = fakeBinary();
    writeFileSync(store, 'rch_live_somebodyskey9999');
    const { code, stdout } = script('smoke-binary.mjs', ['--bin', bin, '--napi', 'darwin-arm64', '--keychain', 'round-trip'], { FAKE_KEYCHAIN_FILE: store });
    expect(code).toBe(1);
    expect(stdout).toContain('FAIL no key is stored before the round trip');
    expect(stdout).not.toContain('somebodyskey');
    expect(readFileSync(store, 'utf8')).toBe('rch_live_somebodyskey9999');
  }, 30_000);

  it.skipIf(process.platform === 'win32')('checks that login refuses without a keychain, and that the binding is embedded', () => {
    const { bin, store } = fakeBinary();
    const absent = script('smoke-binary.mjs', ['--bin', bin, '--napi', 'darwin-arm64', '--keychain', 'absent'], { FAKE_KEYCHAIN_FILE: store, FAKE_KEYCHAIN: 'absent' });
    expect(absent.stdout).toContain('ok   login refuses with exit 2 without an OS keychain');
    expect(absent.code).toBe(0);

    const other = script('smoke-binary.mjs', ['--bin', bin, '--napi', 'linux-x64-gnu', '--keychain', 'skip'], { FAKE_KEYCHAIN_FILE: store });
    expect(other.stdout).toContain('FAIL the binary embeds keyring.linux-x64-gnu.node');
    expect(other.code).toBe(1);
  }, 30_000);
});

describe('check-readme', () => {
  function check(readme: string): { code: number | null; stdout: string; stderr: string; calls: { args: string[]; key: string | null }[] } {
    const log = join(temp(), 'calls.jsonl');
    writeFileSync(log, '');
    const result = script('check-readme.mjs', ['--readme', join(FIXTURES, readme), '--bin', join(FIXTURES, 'fake-reatch.mjs')], {
      FAKE_REATCH_LOG: log,
      REATCH_API_KEY: 'rch_test_parent',
    });
    const calls = readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { args: string[]; key: string | null });
    return { ...result, calls };
  }

  it('runs `<command line> --help` for every reatch command line of the shell code blocks', () => {
    const { code, stdout, stderr, calls } = check('readme-ok.md');
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(calls.map((c) => c.args)).toEqual([
      ['login', '--help'],
      ['emails', 'send', '--from', 'you@example.org', '--to', 'them@example.org', '--subject', 'Hello there', '--text', 'It works', '--help'],
      ['whoami', '--json', '--help'],
      ['emails', 'get', 'em_123', '--json', '--help'],
      ['completion', 'zsh', '--help'],
      ['webhooks', 'verify', '--header', 'webhook-id: $ID', '--help'],
      ['help', 'emails', '--help'],
      ['--version', '--help'],
      ['emails', 'list', '--all', '--json', '--help'],
      ['emails', 'send', '--data', '$(cat email.json)', '--help'],
    ]);
    // The parent's REATCH_* variables do not reach the CLI.
    expect(calls.every((c) => c.key === null)).toBe(true);
    expect(stdout).toContain('10 command lines');
  });

  it('fails on a command the CLI does not know, with the README line', () => {
    const { code, stderr, calls } = check('readme-bad.md');
    expect(code).toBe(1);
    expect(calls).toHaveLength(2);
    expect(stderr).toContain('readme-bad.md:5: reatch nope send');
    expect(stderr).toContain('Unknown command: nope');
    expect(stderr).not.toContain(':4:');
  });

  it('fails on a README without any reatch command line', () => {
    const { code, stderr, calls } = check('readme-none.md');
    expect(code).toBe(1);
    expect(calls).toHaveLength(0);
    expect(stderr).toContain('no `reatch` command line');
  });
});

describe('use-registry-sdk', () => {
  function fixtureRepo(): string {
    const dir = temp();
    const w = (rel: string, text: string) => {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), text);
    };
    const dep = '"@reatch/sdk": "file:../../vendor/reatch-sdk-0.1.0-abc1234.tgz"';
    w('package.json', '{\n  "scripts": {\n    "gen": "x",\n    "vendor-sdk": "node scripts/vendor-sdk.mjs",\n    "build": "y"\n  }\n}\n');
    w('packages/cli/package.json', `{\n  "name": "@reatch/cli",\n  "dependencies": {\n    "@napi-rs/keyring": "2.1.2",\n    ${dep}\n  }\n}\n`);
    w('packages/core/package.json', `{\n  "name": "core",\n  "dependencies": {\n    ${dep}\n  }\n}\n`);
    w('packages/other/package.json', '{\n  "name": "other"\n}\n');
    w('vendor/SDK', 'commit=x\n');
    w('vendor/reatch-sdk-0.1.0-abc1234.tgz', 'tgz');
    w('scripts/vendor-sdk.mjs', '//');
    w('README.md', 'a. Both packages depend on the SDK through a tarball in `vendor/` (`vendor/SDK` names the `reatch-node` commit it was packed from); `npm run vendor-sdk` replaces it. b\n1. switches the SDK dependency of x (the build job).\n2. makes the repository public\n3. sets `RELEASE_PLEASE_TOKEN`\n4. sets `RELEASE_ENABLED`\n');
    return dir;
  }
  const files = ['package.json', 'README.md', 'packages/cli/package.json', 'packages/core/package.json'];

  it('pins the exact version, removes the vendored files and is idempotent', () => {
    const dir = fixtureRepo();
    const first = script('use-registry-sdk.mjs', ['--version', '0.1.0', '--root', dir]);
    expect(first.stderr).toBe('');
    expect(first.code).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, 'packages/cli/package.json'), 'utf8')).dependencies).toEqual({ '@napi-rs/keyring': '2.1.2', '@reatch/sdk': '0.1.0' });
    expect(JSON.parse(readFileSync(join(dir, 'packages/core/package.json'), 'utf8')).dependencies).toEqual({ '@reatch/sdk': '0.1.0' });
    expect(readFileSync(join(dir, 'packages/other/package.json'), 'utf8')).toBe('{\n  "name": "other"\n}\n');
    expect(existsSync(join(dir, 'vendor'))).toBe(false);
    expect(existsSync(join(dir, 'scripts/vendor-sdk.mjs'))).toBe(false);
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).not.toContain('vendor-sdk');
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toContain('depend on the published `@reatch/sdk` on npm');
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toContain('\n1. makes the repository public\n2. sets `RELEASE_PLEASE_TOKEN`\n3. sets `RELEASE_ENABLED`\n');
    const snapshot = files.map((f) => readFileSync(join(dir, f), 'utf8'));
    expect(script('use-registry-sdk.mjs', ['--version', '0.1.0', '--root', dir]).code).toBe(0);
    expect(files.map((f) => readFileSync(join(dir, f), 'utf8'))).toEqual(snapshot);
  });

  it('refuses a version that is not exact', () => {
    const { code, stderr } = script('use-registry-sdk.mjs', ['--version', '^0.1.0', '--root', temp()]);
    expect(code).toBe(1);
    expect(stderr).toContain('exact version');
  });
});
