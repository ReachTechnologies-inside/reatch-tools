# reatch

The command line for the re@ch email API. Every API operation is a command (`reatch emails send`, `reatch domains list`, `reatch webhooks deliveries replay`), and every command prints a readable table on a terminal or the API's JSON with `--json`, for scripts.

```sh
npm install --global @reatch/cli
reatch login
reatch emails send --from 'Acme <hello@acme.example>' --to you@example.org --subject 'Hello' --text 'Sent from the command line.'
```

Documentation: [Quickstart for the CLI](https://docs.reatch.eu/quickstart/cli).

## Install

**npm** (Node.js 22.4 or later):

```sh
npm install --global @reatch/cli
reatch --version
```

Or run it without installing: `npx @reatch/cli emails list`.

**Standalone binaries.** Each release has a single executable per platform, with no Node.js needed: `reatch-darwin-arm64` (Apple silicon), `reatch-darwin-x64` (Intel Mac), `reatch-linux-x64`, `reatch-linux-arm64` and `reatch-windows-x64.exe`. Download yours from the [CLI release](https://github.com/ReachTechnologies-inside/reatch-tools/releases) (tags `cli-v<version>`), make it executable and put it on your `PATH`:

```sh
v=0.1.0 # x-release-please-version
curl -fsSLo reatch "https://github.com/ReachTechnologies-inside/reatch-tools/releases/download/cli-v$v/reatch-darwin-arm64"
chmod +x reatch
sudo mv reatch /usr/local/bin/reatch
reatch --version
```

The macOS binaries are not notarised yet: download them with `curl` as above (a browser download is quarantined by macOS) or install with npm. The Linux binaries need glibc; on musl distributions such as Alpine, install with npm. Every binary includes the OS keychain support that `reatch login` uses.

## Log in

```sh
reatch login
```

`reatch login` asks for your API key without echoing it (or reads it from standard input: `reatch login < keyfile`), checks it against the API and stores it in the OS keychain: the macOS Keychain, the Windows Credential Manager, or the Secret Service on Linux (GNOME Keyring, KWallet). The key is never written to a file in clear and never printed: `reatch whoami` shows only `rch_live_…` or `rch_test_…` and its last four characters.

```sh
reatch whoami
reatch logout
```

On a machine without a keychain (a CI runner, a container, a server without a desktop session), `reatch login` refuses with exit code 2: set `REATCH_API_KEY` instead.

### Which key is used

The first of:

1. `--api-key <key>` on the command line (it stays in your shell history; prefer the next two);
2. the `REATCH_API_KEY` environment variable;
3. the key stored by `reatch login`.

The API base URL is `--base-url`, then `REATCH_BASE_URL`, then `https://api.reatch.eu`. `--max-retries <n>` sets the retries of transient failures and `--timeout <seconds>` the timeout of each attempt (decimals allowed).

## Sending

```sh
reatch emails send --from 'Acme <hello@acme.example>' --to you@example.org \
  --subject 'Your receipt' --html-file receipt.html --text-file receipt.txt \
  --attach receipt.pdf --tag order=1042 --idempotency-key order-1042-receipt
```

- `--to`, `--cc`, `--bcc`, `--reply-to`, `--attach`, `--tag name=value` and `--header 'Name: value'` repeat.
- `--html-file` and `--text-file` read a body from a UTF-8 file; `--attach` reads a file and sends it as an attachment.
- `--data` takes the whole request object as JSON, from an argument, a file (`--data @email.json`) or standard input (`--data -`); flags override its keys.
- `--idempotency-key` makes the request safe to retry: sent again with the same key, the API answers with the first result instead of sending twice.
- `--scheduled-at 2026-12-24T09:00:00+01:00` schedules the email; `reatch emails cancel <id>` cancels it.

Many recipients with different content go in one request with `reatch batch send --data @batch.json`.

## Reading and listing

```sh
reatch emails get em_123
reatch emails list --status sent --limit 20
reatch emails list --all --max-items 500 --json
```

List commands print one page and the cursor of the next (`--cursor`); `--all` follows every page, and `--max-items <n>` stops after `n` items. `reatch help` lists the commands, and `reatch <command> --help` the flags of each.

```sh
reatch help
reatch help webhooks
reatch domains create --help
```

## Output for scripts

With `--json`, standard output holds only the API's JSON, and an error is a JSON object on standard error:

```json
{ "error": { "class": "NotFoundError", "status": 404, "type": "not_found_error", "code": "resource_not_found", "message": "No email with this id.", "param": null, "details": null, "request_id": "req_…", "retry_after": null, "tier": null, "window": null, "limit": null, "period": null } }
```

`--meta` adds the request's metadata (HTTP status, request id, whether an idempotent request was replayed): with `--json`, the output becomes `{ "data": …, "meta": { "status", "request_id", "idempotent_replayed" } }`; without it, the request id is printed on standard error.

```sh
reatch emails get em_123 --json | jq -r .status
reatch emails send --data @email.json --json --meta
```

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Success. |
| `1` | The API answered with an error (validation, not found, rate limit, permission, server error). |
| `2` | Usage or configuration error: unknown command or flag, invalid JSON, no API key, an invalid webhook signing secret. |
| `3` | No answer: the connection failed or the request timed out. Retry with the same `--idempotency-key`. |
| `4` | `reatch webhooks verify`: the signature does not match. |

## Verifying a webhook

`reatch webhooks verify` checks a webhook request's signature on your machine, with no API call: it prints the payload and exits `0` when the signature is valid, and exits `4` when it is not.

```sh
reatch webhooks verify --payload-file body.json \
  --header "webhook-id: $WEBHOOK_ID" \
  --header "webhook-timestamp: $WEBHOOK_TIMESTAMP" \
  --header "webhook-signature: $WEBHOOK_SIGNATURE"
```

The payload must be the raw request body, byte for byte: pass it with `--payload-file`, or pipe it with `printf %s`. `echo` adds a trailing newline, and that newline alone makes the signature fail.

```sh
printf %s "$BODY" | reatch webhooks verify --header "webhook-id: $WEBHOOK_ID" \
  --header "webhook-timestamp: $WEBHOOK_TIMESTAMP" --header "webhook-signature: $WEBHOOK_SIGNATURE"
```

The secret is `--secret` or `REATCH_WEBHOOK_SECRET`.

## Shell completion

```sh
reatch completion bash > ~/.local/share/bash-completion/completions/reatch
reatch completion zsh > "${fpath[1]}/_reatch"
reatch completion fish > ~/.config/fish/completions/reatch.fish
```

## Also

- `reatch openapi` prints the OpenAPI document this version of the CLI was built from.
- `--no-color` (or `NO_COLOR=1`) turns colour off.
- No telemetry and no update check: the CLI talks to the configured API and nothing else.

## Licence

MIT
