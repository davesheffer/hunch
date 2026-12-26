// Package cli holds the commands.
package cli

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"example.test/tt/internal/track"
)

// Env is what a command gets from outside, so tests can replace it.
type Env struct {
	File   track.File
	Now    time.Time
	Out    io.Writer
	ErrOut io.Writer
}

// FromEnv reads TT_FILE and TT_NOW.
func FromEnv() Env {
	path := os.Getenv("TT_FILE")
	if path == "" {
		home, _ := os.UserHomeDir()
		path = filepath.Join(home, ".tt.jsonl")
	}
	now := time.Now()
	if t, err := time.Parse(time.RFC3339, os.Getenv("TT_NOW")); err == nil {
		now = t
	}
	return Env{File: track.File{Path: path}, Now: now.Truncate(time.Second), Out: os.Stdout, ErrOut: os.Stderr}
}

// usageError means that the arguments are wrong.
type usageError struct{ text string }

func (e usageError) Error() string { return e.text }

type command struct {
	usage string
	run   func(env Env, args []string) error
}

var commands = map[string]command{
	"start":  {"start PROJECT [NOTE]", start},
	"stop":   {"stop", stop},
	"status": {"status", status},
	"list":   {"list", list},
}

var order = []string{"start", "stop", "status", "list"}

// Run runs one command and returns the exit code.
func Run(args []string, env Env) int {
	if len(args) == 0 || args[0] == "help" || args[0] == "--help" {
		fmt.Fprintln(env.Out, "Usage:")
		for _, name := range order {
			fmt.Fprintln(env.Out, "  tt "+commands[name].usage)
		}
		return 0
	}
	c, ok := commands[args[0]]
	if !ok {
		fmt.Fprintf(env.ErrOut, "tt: unknown command %q, see tt help\n", args[0])
		return 2
	}
	err := c.run(env, args[1:])
	var wrong usageError
	switch {
	case err == nil:
		return 0
	case errors.As(err, &wrong):
		fmt.Fprintf(env.ErrOut, "tt: %v\nUsage: tt %s\n", wrong, c.usage)
		return 2
	default:
		fmt.Fprintf(env.ErrOut, "tt: %v\n", err)
		return 1
	}
}

// parse reads the options of a command, before or after its other arguments, and returns those others.
func parse(flags *flag.FlagSet, args []string) ([]string, error) {
	flags.SetOutput(io.Discard)
	var rest []string
	for {
		if err := flags.Parse(args); err != nil {
			return nil, usageError{err.Error()}
		}
		if flags.NArg() == 0 {
			return rest, nil
		}
		rest = append(rest, flags.Arg(0))
		args = flags.Args()[1:]
	}
}

func start(env Env, args []string) error {
	rest, err := parse(flag.NewFlagSet("start", flag.ContinueOnError), args)
	if err != nil {
		return err
	}
	if len(rest) == 0 {
		return usageError{"name a project"}
	}
	entry, err := env.File.Start(rest[0], strings.Join(rest[1:], " "), env.Now)
	if err != nil {
		return err
	}
	fmt.Fprintf(env.Out, "started %d %s\n", entry.ID, entry.Project)
	return nil
}

func stop(env Env, args []string) error {
	entry, err := env.File.Stop(env.Now)
	if err != nil {
		return err
	}
	fmt.Fprintf(env.Out, "stopped %d %s\n", entry.ID, entry.Project)
	return nil
}

func status(env Env, args []string) error {
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	running, ok := track.Running(entries)
	if !ok {
		return track.ErrNothingRuns
	}
	fmt.Fprintln(env.Out, line(running))
	return nil
}

func list(env Env, args []string) error {
	entries, err := env.File.Entries()
	if err != nil {
		return err
	}
	if len(entries) == 0 {
		fmt.Fprintln(env.Out, "nothing tracked yet")
	}
	for _, e := range entries {
		fmt.Fprintln(env.Out, line(e))
	}
	return nil
}
