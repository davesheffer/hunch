package cli

import (
	"bytes"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"example.test/tt/internal/track"
)

type bench struct {
	t    *testing.T
	file track.File
	now  time.Time
}

func newBench(t *testing.T) *bench {
	t.Helper()
	time.Local = time.UTC
	return &bench{t, track.File{Path: filepath.Join(t.TempDir(), "tt.jsonl")}, time.Date(2026, 4, 7, 9, 0, 0, 0, time.UTC)}
}

// run runs a command and gives back its exit code and everything it printed.
func (b *bench) run(args ...string) (int, string) {
	var out bytes.Buffer
	code := Run(args, Env{File: b.file, Now: b.now, Out: &out, ErrOut: &out})
	return code, strings.TrimSpace(out.String())
}

func (b *bench) expect(code int, text string, args ...string) {
	b.t.Helper()
	if gotCode, got := b.run(args...); gotCode != code || got != text {
		b.t.Fatalf("tt %s: exit %d and %q, not %d and %q", strings.Join(args, " "), gotCode, got, code, text)
	}
}

func TestTrackAnEntry(t *testing.T) {
	b := newBench(t)
	b.expect(0, "started 1 acme", "start", "acme", "fix", "the", "login")
	b.now = b.now.Add(75 * time.Minute)
	b.expect(0, "1  2026-04-07  09:00-now  acme  fix the login", "status")
	b.expect(0, "stopped 1 acme", "stop")
	b.expect(0, "1  2026-04-07  09:00-10:15  acme  fix the login", "list")
	b.expect(1, "tt: nothing is running, start something first", "stop")
}

func TestWrongArguments(t *testing.T) {
	b := newBench(t)
	if code, text := b.run("start"); code != 2 || !strings.Contains(text, "name a project") {
		t.Fatalf("exit %d: %s", code, text)
	}
	if code, _ := b.run("dance"); code != 2 {
		t.Fatalf("exit %d", code)
	}
	if code, _ := b.run("start", "--fast", "acme"); code != 2 {
		t.Fatalf("exit %d", code)
	}
}

func TestHelpListsEveryCommand(t *testing.T) {
	b := newBench(t)
	_, text := b.run("help")
	for name := range commands {
		if !strings.Contains(text, "tt "+name) {
			t.Errorf("help does not mention %s", name)
		}
	}
}
