# Changelog

## [0.1.0](https://github.com/ReachTechnologies-inside/reatch-tools/releases/tag/cli-v0.1.0) (2026-12-12)

First public release of `@reatch/cli`, the `reatch` command line for the re@ch email API, built on `@reatch/sdk` 0.1.0.

### Features

* Every API operation as a command (`reatch emails send`, `reatch domains list`, `reatch webhooks deliveries replay`, …), printing a readable table on a terminal or the API's JSON with `--json`.
* `reatch login` keeps the API key in the OS keychain.
* `reatch webhooks verify` checks a webhook signature locally.
* Shell completion for bash, zsh and fish.
* Standalone binaries for macOS (Apple silicon and Intel), Linux (x64 and arm64) and Windows (x64), attached to this release, with no Node.js needed.
