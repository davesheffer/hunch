package cli

import (
	"fmt"
	"strings"

	"example.test/tt/internal/track"
)

const (
	dayFormat  = "2006-01-02"
	timeFormat = "15:04"
)

// line shows an entry: its number, day, times, project and note.
func line(e track.Entry) string {
	end := "now"
	if !e.Running() {
		end = e.End.Local().Format(timeFormat)
	}
	start := e.Start.Local()
	text := fmt.Sprintf("%d  %s  %s-%s  %s  %s", e.ID, start.Format(dayFormat), start.Format(timeFormat), end, e.Project, e.Note)
	return strings.TrimRight(text, " ")
}
