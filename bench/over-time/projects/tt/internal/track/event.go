// Package track keeps the entries.
package track

import "time"

// Event is one line of the file.
type Event struct {
	Op      string    `json:"op"`
	ID      int       `json:"id"`
	Project string    `json:"project,omitempty"`
	Note    string    `json:"note,omitempty"`
	At      time.Time `json:"at"`
}

// Entry is what the events add up to: time spent on a project.
type Entry struct {
	ID      int
	Project string
	Note    string
	Start   time.Time
	// End is zero while the entry runs.
	End time.Time
}

// Running tells whether the entry has not been stopped yet.
func (e Entry) Running() bool { return e.End.IsZero() }

// Spent is how long the entry took, up to now when it still runs.
func (e Entry) Spent(now time.Time) time.Duration {
	if e.Running() {
		return now.Sub(e.Start)
	}
	return e.End.Sub(e.Start)
}
