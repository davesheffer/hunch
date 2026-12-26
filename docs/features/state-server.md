# State server

Lets several agents share records when they don't work in one repository. For example: a support agent notes a promise to a customer, and another agent can see that it is still open.

If you only want memory for a code project, you don't need this. See [Team](team.md).

## Start one

```console
$ hunch serve init --partition organization:acme --root ./acme --principal support-agent
token for support-agent (shown once — only its sha256 is stored): …
$ hunch serve
hunch 2.2.0 serving nuryel.state/1 on http://127.0.0.1:7474 — organization/acme (1 principal(s))
Shared state view: http://127.0.0.1:7474/operator
```

`--partition` says whose records these are: `organization`, `team`, `user` or `repository`, and a name. `--principal` is the agent that gets the token.

Open `/operator` in a browser to look at the records. It is read-only.

## Write and read

```bash
export HUNCH_STATE_TOKEN=<the token>
```

`promise.json`:

```json
{
  "scope": { "kind": "organization", "id": "acme" },
  "facet": "commitments",
  "idempotency_key": "northwind-export-1",
  "record": {
    "schema": "nuryel.commitment/1",
    "scope": { "kind": "organization", "id": "acme" },
    "subject": "customer:northwind",
    "title": "Send Northwind the export",
    "owner": "support-agent",
    "due": "2027-01-15",
    "status": "open",
    "valid_from": "2026-12-25T10:00:00Z",
    "valid_to": null,
    "provenance": { "source": "agent_recorded", "confidence": 0.8, "evidence": [] }
  }
}
```

```console
$ hunch state write --input promise.json
{"schema":"nuryel.state.write/1","record_id":"ncm_f0dd16313e5e3ae15986d615", … "outcome":"created", …}

$ hunch state --pretty read --scope organization:acme --subject customer:northwind
  "in_force": [ { "facet": "commitments", "id": "ncm_f0dd16313e5e3ae15986d615", … } ]
```

`idempotency_key` is a name you choose for this write. If the same write is sent twice, it is stored once.

| Command | What it does |
| --- | --- |
| `hunch state subscribe --scope organization:acme --after 0` | What changed since a point |
| `hunch state records --scope organization:acme --ids <id>` | Fetch records by id |
| `hunch serve revoke --principal support-agent` | Take away an agent's access |

Agents reach the same records through MCP, at `/nuryel/v1/mcp`, and programs through the TypeScript client `@davesheffer/hunch/state`.

## Kinds of records

`decisions`, `constraints`, `bugs`, `findings`, `receipts` (work that was done), `commitments` (promises), `derived` (summaries), `entities`, `relationships` and `conventions`.

## Limits

- The server listens only on its own machine. To reach it from elsewhere, you put a secure connection in front of it.
- You run it and make backups yourself. There is no hosted version.
- It stores what agents write. It doesn't check whether it is true.
