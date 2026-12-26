# tt

Tracks time from the command line. One entry runs at a time; starting another stops it.

```bash
make test
make build
./tt start acme "fix the login"
./tt stop
./tt list
```

| Command | What it does |
| --- | --- |
| `tt start PROJECT [NOTE]` | Starts an entry, and stops the running one |
| `tt stop` | Stops the running entry |
| `tt status` | Shows what is running; exits with 1 when nothing is |
| `tt list` | All entries, oldest first |

## The file

Entries are in `~/.tt.jsonl`, or the file that `TT_FILE` names. Each line is an event:

```
{"op":"start","id":1,"project":"acme","note":"fix the login","at":"2026-04-07T09:00:00Z"}
{"op":"stop","id":1,"at":"2026-04-07T10:15:00Z"}
```

`TT_NOW` sets the current time, for tests. Times are read and shown in the zone of `TZ`.

## Exit codes

0 when it worked, 1 when the command could not do what you asked, 2 when the arguments are wrong.
