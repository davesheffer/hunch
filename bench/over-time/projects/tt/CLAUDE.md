# tt

A small time tracker in Go, standard library only.

- `make test` runs vet and the tests. Run it after a change.
- `internal/track` knows the file and the entries, `internal/cli` the commands and what they print.
- Every command gets a test in `internal/cli/cli_test.go` and a line in the README table.
- Errors start with a small letter and say what to do.
- Don't commit, I do that myself.
