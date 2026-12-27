package main

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"net"

	"github.com/Twinkle661/acidup"
	"github.com/Twinkle661/acidup/internal/store"
)

// loadSeed reads the embedded first-run state.
func loadSeed() (store.State, error) {
	seed := acidup.Seed()
	raw, err := fs.ReadFile(seed, "state.json")
	if err != nil {
		return store.State{}, err
	}
	var st store.State
	if err := json.Unmarshal(raw, &st); err != nil {
		return store.State{}, err
	}
	return st, nil
}

func splitPort(listen string) (string, string, error) {
	host, port, err := net.SplitHostPort(listen)
	if err != nil {
		return "", "", fmt.Errorf("listen %q: %w", listen, err)
	}
	return host, port, nil
}
