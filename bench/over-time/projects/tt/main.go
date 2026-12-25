// Command tt tracks time.
package main

import (
	"os"

	"example.test/tt/internal/cli"
)

func main() {
	os.Exit(cli.Run(os.Args[1:], cli.FromEnv()))
}
