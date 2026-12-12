# Changelog

## [0.1.0](https://github.com/ReachTechnologies-inside/reatch-tools/releases/tag/mcp-v0.1.0) (2026-12-12)

First public release of `@reatch/mcp`, the local MCP server for the re@ch email API, built on `@reatch/sdk` 0.1.0.

### Features

* The API's operations as MCP tools (`send_email`, `list_emails`, `get_domain`, `list_webhook_deliveries` and more), running on your machine with your API key, over standard input and output or HTTP on `127.0.0.1`.
* Safe by default: destructive tools are offered only with `--allow-destructive`, and message content is left out of results unless `--include-content` is set.
* An optional idempotency key on every tool that creates something.
