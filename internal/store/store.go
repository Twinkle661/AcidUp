package store

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
)

// ErrConflict means the client edited an older version of the state.
var ErrConflict = errors.New("state was changed by someone else")

// Store keeps the current state in memory and persists it to one JSON file.
type Store struct {
	path string

	mu    sync.RWMutex
	state State
	etag  string
}

// Open loads path, or creates it from seed when it does not exist yet.
func Open(path string, seed func() (State, error)) (*Store, error) {
	s := &Store{path: path}

	raw, err := os.ReadFile(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		st, err := seed()
		if err != nil {
			return nil, fmt.Errorf("seed state: %w", err)
		}
		if err := s.write(st); err != nil {
			return nil, err
		}
		return s, nil
	case err != nil:
		return nil, err
	}

	var st State
	if err := json.Unmarshal(raw, &st); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if st.Version != SchemaVersion {
		return nil, fmt.Errorf("%s: unsupported version %d", path, st.Version)
	}
	s.state, s.etag = st, etagOf(raw)
	return s, nil
}

// Get returns a deep copy of the state and its ETag.
func (s *Store) Get() (State, string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return clone(s.state), s.etag
}

// Put replaces the state. ifMatch must equal the current ETag ("" skips the check).
func (s *Store) Put(st State, ifMatch string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if ifMatch != "" && ifMatch != s.etag {
		return "", ErrConflict
	}
	if err := s.writeLocked(st); err != nil {
		return "", err
	}
	return s.etag, nil
}

func (s *Store) write(st State) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.writeLocked(st)
}

// writeLocked persists atomically: temp file in the same directory, fsync, rename.
// A crash leaves either the old file or the new one, never half of each.
func (s *Store) writeLocked(st State) error {
	raw, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	raw = append(raw, '\n')

	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".state-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) // no-op after a successful rename

	if _, err := tmp.Write(raw); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmp.Name(), s.path); err != nil {
		return err
	}
	if d, err := os.Open(dir); err == nil { // make the rename itself durable
		d.Sync()
		d.Close()
	}

	s.state, s.etag = clone(st), etagOf(raw)
	return nil
}

func etagOf(raw []byte) string {
	sum := sha256.Sum256(raw)
	return `"` + hex.EncodeToString(sum[:8]) + `"`
}

func clone(st State) State {
	out := st
	out.Groups = make([]Group, len(st.Groups))
	for i, g := range st.Groups {
		links := make([]Link, len(g.Links)) // never nil, so JSON says [] not null
		copy(links, g.Links)
		out.Groups[i] = Group{Name: g.Name, Links: links}
	}
	return out
}
