package main

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"net"
	"os"
	"path/filepath"

	"github.com/Twinkle661/acidup"
	"github.com/Twinkle661/acidup/internal/icons"
	"github.com/Twinkle661/acidup/internal/store"
)

// loadSeed reads the embedded first-run state and copies the icons it uses.
func loadSeed(dir *icons.Dir) (store.State, error) {
	seed := acidup.Seed()
	raw, err := fs.ReadFile(seed, "state.json")
	if err != nil {
		return store.State{}, err
	}
	var st store.State
	if err := json.Unmarshal(raw, &st); err != nil {
		return store.State{}, err
	}
	entries, _ := fs.ReadDir(seed, "icons")
	for _, e := range entries {
		data, err := fs.ReadFile(seed, "icons/"+e.Name())
		if err != nil {
			return store.State{}, err
		}
		if err := os.WriteFile(filepath.Join(dir.Root(), e.Name()), data, 0o644); err != nil {
			return store.State{}, err
		}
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
