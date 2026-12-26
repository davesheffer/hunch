package track

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"sort"
	"time"
)

// File is the file with the events.
type File struct {
	Path string
}

// Entries reads the file. A file that does not exist yet has no entries.
func (f File) Entries() ([]Entry, error) {
	file, err := os.Open(f.Path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer file.Close()

	byID := map[int]*Entry{}
	lines := bufio.NewScanner(file)
	for n := 1; lines.Scan(); n++ {
		if len(lines.Bytes()) == 0 {
			continue
		}
		var e Event
		if err := json.Unmarshal(lines.Bytes(), &e); err != nil {
			return nil, fmt.Errorf("line %d of %s is not an event: %w", n, f.Path, err)
		}
		if err := apply(byID, e); err != nil {
			return nil, fmt.Errorf("line %d of %s: %w", n, f.Path, err)
		}
	}
	if err := lines.Err(); err != nil {
		return nil, err
	}
	entries := make([]Entry, 0, len(byID))
	for _, e := range byID {
		entries = append(entries, *e)
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Start.Equal(entries[j].Start) {
			return entries[i].ID < entries[j].ID
		}
		return entries[i].Start.Before(entries[j].Start)
	})
	return entries, nil
}

func apply(byID map[int]*Entry, e Event) error {
	switch e.Op {
	case "start":
		byID[e.ID] = &Entry{ID: e.ID, Project: e.Project, Note: e.Note, Start: e.At}
	case "stop":
		entry, ok := byID[e.ID]
		if !ok {
			return fmt.Errorf("stops entry %d, which was never started", e.ID)
		}
		entry.End = e.At
	default:
		return fmt.Errorf("unknown op %q, a newer tt wrote this", e.Op)
	}
	return nil
}

// Append adds events to the end of the file.
func (f File) Append(events ...Event) error {
	file, err := os.OpenFile(f.Path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	out := json.NewEncoder(file)
	for _, e := range events {
		if err := out.Encode(e); err != nil {
			file.Close()
			return err
		}
	}
	return file.Close()
}

// Running is the entry that runs now, if there is one.
func Running(entries []Entry) (Entry, bool) {
	for i := len(entries) - 1; i >= 0; i-- {
		if entries[i].Running() {
			return entries[i], true
		}
	}
	return Entry{}, false
}

// Start starts an entry and stops the one that runs.
func (f File) Start(project, note string, now time.Time) (Entry, error) {
	entries, err := f.Entries()
	if err != nil {
		return Entry{}, err
	}
	var events []Event
	if running, ok := Running(entries); ok {
		events = append(events, Event{Op: "stop", ID: running.ID, At: now})
	}
	id := 1
	for _, e := range entries {
		id = max(id, e.ID+1)
	}
	events = append(events, Event{Op: "start", ID: id, Project: project, Note: note, At: now})
	return Entry{ID: id, Project: project, Note: note, Start: now}, f.Append(events...)
}

// ErrNothingRuns is returned when there is nothing to stop.
var ErrNothingRuns = errors.New("nothing is running, start something first")

// Stop stops the running entry.
func (f File) Stop(now time.Time) (Entry, error) {
	entries, err := f.Entries()
	if err != nil {
		return Entry{}, err
	}
	running, ok := Running(entries)
	if !ok {
		return Entry{}, ErrNothingRuns
	}
	running.End = now
	return running, f.Append(Event{Op: "stop", ID: running.ID, At: now})
}
