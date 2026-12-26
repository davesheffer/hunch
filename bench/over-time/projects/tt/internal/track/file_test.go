package track

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var nine = time.Date(2026, 4, 7, 9, 0, 0, 0, time.UTC)

func TestStartStopsTheRunningEntry(t *testing.T) {
	f := File{filepath.Join(t.TempDir(), "tt.jsonl")}
	if _, err := f.Start("acme", "one", nine); err != nil {
		t.Fatal(err)
	}
	if _, err := f.Start("blue", "", nine.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	entries, err := f.Entries()
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 || entries[0].Running() || !entries[1].Running() || entries[1].ID != 2 {
		t.Fatalf("got %+v", entries)
	}
	if spent := entries[0].Spent(nine); spent != time.Hour {
		t.Fatalf("spent %v", spent)
	}
}

func TestStopNeedsSomethingRunning(t *testing.T) {
	f := File{filepath.Join(t.TempDir(), "tt.jsonl")}
	if _, err := f.Stop(nine); err != ErrNothingRuns {
		t.Fatalf("got %v", err)
	}
}

func TestABrokenLineIsNamed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "tt.jsonl")
	if err := os.WriteFile(path, []byte("{\"op\":\"start\",\"id\":1,\"at\":\"2026-04-07T09:00:00Z\"}\nnope\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := (File{path}).Entries(); err == nil || !strings.Contains(err.Error(), "line 2") {
		t.Fatalf("got %v", err)
	}
}
