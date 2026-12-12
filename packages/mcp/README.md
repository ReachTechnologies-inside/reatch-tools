# @reatch/mcp

The local MCP server for the re@ch email API. It gives an AI agent the API's operations as MCP tools (`send_email`, `list_emails`, `get_domain`, `list_webhook_deliveries` and more), running on your machine with your API key. It speaks MCP over standard input and output, or over HTTP on `127.0.0.1` with `--http`.

Documentation: [Quickstart for the MCP server](https://docs.reatch.eu/quickstart/mcp).

## Configure your MCP client

Most MCP clients start local servers from a JSON configuration like this one (Node.js 22.4 or later):

```json
{
  "mcpServers": {
    "reatch": {
      "command": "npx",
      "args": ["-y", "@reatch/mcp"],
      "env": {
        "REATCH_API_KEY": "rch_test_…"
      }
    }
  }
}
```

The key comes only from `REATCH_API_KEY`: there is no flag for it, so it never shows in a process list. The server writes nothing but the MCP protocol on standard output; its messages go to standard error.

### Over HTTP

For a client that connects to a URL rather than starting a process, run the server with `--http`. It listens on `http://127.0.0.1:3100/mcp` only (`--port <port>` changes the port), and every request needs `Authorization: Bearer <token>`:

```sh
export REATCH_API_KEY=rch_test_…
export REATCH_MCP_TOKEN="$(openssl rand -base64 32)"
npx -y @reatch/mcp --http
```

```json
{
  "mcpServers": {
    "reatch": {
      "type": "http",
      "url": "http://127.0.0.1:3100/mcp",
      "headers": {
        "Authorization": "Bearer <the value of REATCH_MCP_TOKEN>"
      }
    }
  }
}
```

Without `REATCH_MCP_TOKEN`, the server makes a random token and prints it on standard error once, at start; `REATCH_MCP_TOKEN` itself is never printed. The server answers only requests addressed to `127.0.0.1:<port>` or `localhost:<port>`, and refuses (403) a request from a web page of any other origin, so a site open in your browser cannot reach it.

## Safety flags

By default the server offers the tools that read, send and make changes that can be undone, and leaves message content out of its results. Two flags change that:

| Flag | What it changes |
|---|---|
| `--allow-destructive` | Also offers the 12 tools the server treats as destructive, whose effect cannot be taken back: deleting a domain, a webhook, a suppression or a privacy restriction, removing suppressions in bulk, cancelling a scheduled email, rotating a webhook signing secret, creating, updating or revoking API keys, erasing a person's data, and `update_retention_policy`: shortening retention makes the next hourly purge delete stored emails and their content. Without the flag these tools are not listed, and a call to one is refused. |
| `--include-content` | Keeps message bodies and attachment links in results. Without it, every email object loses its `html` and `text`, and every attachment object its `download_url`, at any depth of a result; nothing else is removed. Message bodies are personal data, and text written by others that an agent should not read as instructions. |

```json
"args": ["-y", "@reatch/mcp", "--allow-destructive", "--include-content"]
```

## Advice for agents

- **Give the agent a test key or a restricted key.** An `rch_test_` key works in test mode: the API accepts every request and simulates delivery without sending anything. For live sending, create a sending key restricted to one domain (`reatch api-keys create --name agent --permission sending_access --domain-ids <domain id>`): it can send from that domain and do nothing else.
- **Pass an idempotency key when sending.** `send_email` and `send_batch` (and every tool that creates something) take an optional `idempotency_key`. Tell the agent to set one on each send and to reuse the same key when it retries a call that timed out: the API then answers with the first result instead of sending the email again, so a retry never sends twice.

## Options

| Option | Default |
|---|---|
| `--http` | MCP over standard input and output. |
| `--port <port>` | `3100` (with `--http`). |
| `--allow-destructive` | Off: see [Safety flags](#safety-flags). |
| `--include-content` | Off: see [Safety flags](#safety-flags). |
| `--base-url <url>` | `REATCH_BASE_URL`, else `https://api.reatch.eu`. |
| `--max-retries <n>` | The SDK's retries of transient failures. |
| `--timeout <seconds>` | The SDK's timeout per attempt (decimals allowed). |

Each tool result carries the API's JSON, and its `_meta.reatch` the request's metadata (HTTP status, request id, whether an idempotent request was replayed). An API error comes back as a tool error with the error JSON: class, status, type, code, message and request id.

No telemetry and no update check: the server talks to the configured API and nothing else.

## Licence

MIT
