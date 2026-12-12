# reatch-tools

The `reatch` command line and the local MCP server for the re@ch email API, built on the `@reatch/sdk` TypeScript SDK.

| Package | What it is | Documentation |
|---|---|---|
| [`@reatch/cli`](packages/cli) | The `reatch` command: every API operation as a command, `login` with the OS keychain, `webhooks verify`, shell completion. Also built as standalone binaries and a Homebrew formula. | [packages/cli/README.md](packages/cli/README.md) |
| [`@reatch/mcp`](packages/mcp) | `reatch-mcp`: the API's operations as MCP tools for AI agents, over stdio or loopback HTTP. | [packages/mcp/README.md](packages/mcp/README.md) |
| `packages/core` | `@reatch/tools-core`, shared by both: the operation table generated from the pinned OpenAPI document, the client, paging and the error JSON. Bundled into each package, never published. | |

## Development

Node.js 22.4 or later.

```sh
npm ci
npm run gen:check   # packages/core/src/generated matches the pinned OpenAPI document (openapi/)
npm run typecheck
npm test            # unit tests of the three packages and of scripts/
npm run build       # packages/cli/dist and packages/mcp/dist
node scripts/check-pack.mjs     # each package ships only dist/, README.md, LICENSE and package.json
node scripts/check-readme.mjs   # every `reatch …` line of the CLI README is a command of the built CLI
```

`npm run pin-openapi` pins a new API document and `npm run gen` regenerates the operation table. Both packages depend on the SDK through a tarball in `vendor/` (`vendor/SDK` names the `reatch-node` commit it was packed from); `npm run vendor-sdk` replaces it.

### Conformance

The conformance suite (`reatch-sdk-conformance`) runs its scenarios through `conformance/cli-harness.ts` and `conformance/mcp-harness.ts`, each with its not-applicable list (`conformance/<tool>-not-applicable.json`). With the suite checked out and built next to this repository (or at `REATCH_CONFORMANCE_DIR`):

```sh
(cd ../reatch-sdk-conformance && npm ci)
npm run conformance:cli
npm run conformance:mcp
npm run coverage -- --tool cli          # every CLI operation is a command (54)
npm run coverage -- --tool mcp          # every MCP operation is a tool (50)
npm run conformance:mcp:check-na        # the MCP not-applicable list is current
```

### Standalone binaries

The binaries are the built CLI compiled by Bun (`bun build --compile`), which embeds the Bun runtime and the keychain module's native binding for the platform it runs on, so each platform is built on its own machine:

```sh
npm ci && npm run build -w @reatch/cli
bun build --compile packages/cli/dist/bin.js --outfile dist-bin/reatch
node scripts/smoke-binary.mjs --bin dist-bin/reatch --napi darwin-arm64 --keychain skip
```

`--keychain skip` leaves your keychain alone; CI runs the full `login`, `whoami`, `logout` round trip on throwaway runners.

### CI

`.github/workflows/ci.yml` runs on every push and pull request: the checks above on Node 22 and 24, the conformance suite and coverage on Node 22 and 24 for both tools, and, on pushes to `main`, the binaries (`binaries.yml`) for macOS arm64 and x64, Linux x64 and arm64 and Windows x64, each built and smoke-tested on its own runner and kept as a workflow artifact. The conformance repository is checked out with the `CONFORMANCE_READ_TOKEN` secret; without it the conformance job is skipped with a notice.

## Releasing

Releases are off until beta. `.github/workflows/release.yml` has two switches, both unset:

| Switch | Turns on |
|---|---|
| Repository variable `RELEASE_ENABLED=true` | **release-please** on every push to `main`: one release pull request for both packages from the conventional commits (versions in `packages/*/package.json`, `packages/*/CHANGELOG.md`), and the tags `cli-v<version>` and `mcp-v<version>` with their GitHub releases when it is merged. Then, from the released tag and after every check and the full conformance suite pass there: the five CLI binaries, the rendered Homebrew formula `reatch.rb` and a CycloneDX SBOM attached to the CLI release, and an SBOM attached to the MCP server release. |
| Repository variable `PUBLISH_ENABLED=true` | **npm publish** of a released version that is not on npm yet. The **build** job (read-only) runs the checks and the conformance suite on the released tag and packs the tarball; the **publish** job (`id-token: write`) checks out nothing and runs no project code: it checks the tarball's `package.json` (name, version, not `private`, no `file:` dependency) and runs `npm publish <tarball> --provenance --access public`. Needs `RELEASE_ENABLED`. |

The first release is pinned to `0.1.0` by `"release-as"` in `release-please-config.json` (the manifest already says `0.1.0` and there are no tags yet, so release-please would otherwise propose `0.2.0` or `0.1.1`). Remove both `release-as` lines in a commit right after the `0.1.0` release is tagged, or every later release pull request would propose `0.1.0` again.

release-please counts a commit for a package when it touches that package's directory: a change in `packages/core` alone does not release anything, so a fix there that should ship goes with a commit that touches `packages/cli` or `packages/mcp` (or carries a `Release-As:` footer).

- **Tokens.** Opening release pull requests needs a `RELEASE_PLEASE_TOKEN` secret with permission to create pull requests (the organisation does not let workflows open them with their own token). Building needs the `CONFORMANCE_READ_TOKEN` secret: without it nothing is attached or published.
- **npm.** Publishing authenticates with npm trusted publishing (OIDC): on npmjs.com, add this repository and `release.yml` as the trusted publisher of `@reatch/cli` and of `@reatch/mcp`. No npm token is stored.

### Beta prerequisites

Before switching releases on, a maintainer:

1. switches the SDK dependency of `packages/cli` and `packages/mcp` (and `packages/core`) from the `vendor/` tarball to the published `@reatch/sdk` on npm, with an exact version (the build job refuses a `file:` dependency);
2. makes the repository public, so the release assets download without credentials (the install instructions in `packages/cli/README.md` fetch them from the `cli-v<version>` release; release-please keeps the version there current). A Homebrew tap is not set up yet: when one is, copy each release's `reatch.rb` there as `Formula/reatch.rb` and add the `brew install` line back to that README;
3. sets `RELEASE_PLEASE_TOKEN` and configures the npm trusted publishers;
4. sets `RELEASE_ENABLED` and `PUBLISH_ENABLED` to `true`.

## Licence

MIT
