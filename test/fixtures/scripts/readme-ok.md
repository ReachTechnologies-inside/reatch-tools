# Fixture

Inline `reatch nope` in prose is not a command line.

```sh
reatch login
export REATCH_API_KEY=rch_test_123
reatch emails send --from you@example.org --to them@example.org \
  --subject 'Hello there' --text "It works" # a comment
REATCH_API_KEY=rch_test_456 reatch whoami --json
reatch emails get em_123 --json | jq .status
reatch completion zsh > ~/.zfunc/_reatch
printf %s "$BODY" | reatch webhooks verify --header "webhook-id: $ID" 2>/dev/null && echo ok
reatch help emails
```

```console
$ reatch --version
0.1.0
$ reatch emails list --all --json
reatch is printed here as output, not a command
```

```json
{ "command": "reatch nope" }
```

```sh
npx @reatch/cli emails list
reatch emails send --data "$(cat email.json)"
```
