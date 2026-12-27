package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func sample() State {
	return State{
		Version: SchemaVersion, Theme: "t", Content: Content{PageTitle: "Start"},
		Groups: []Group{{Name: "AI", Links: []Link{{Name: "Claude", URL: "https://claude.ai/"}}}},
	}
}

func TestSeedThenReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "state.json")
	s, err := Open(path, func() (State, error) { return sample(), nil })
	if err != nil {
		t.Fatal(err)
	}
	_, etag1 := s.Get()

	s2, err := Open(path, func() (State, error) { t.Fatal("seed must not run twice"); return State{}, nil })
	if err != nil {
		t.Fatal(err)
	}
	got, etag2 := s2.Get()
	if etag1 != etag2 || got.Groups[0].Links[0].Name != "Claude" {
		t.Fatalf("reopen mismatch: %s vs %s, %+v", etag1, etag2, got)
	}
}

func TestPutConflict(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	s, _ := Open(path, func() (State, error) { return sample(), nil })
	_, etag := s.Get()

	next := sample()
	next.Groups[0].Name = "Changed"
	newTag, err := s.Put(next, etag)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Put(next, etag); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale If-Match should conflict, got %v", err)
	}
	if _, err := s.Put(next, newTag); err != nil {
		t.Fatal(err)
	}
}

func TestWriteLeavesNoTempFiles(t *testing.T) {
	dir := t.TempDir()
	s, _ := Open(filepath.Join(dir, "state.json"), func() (State, error) { return sample(), nil })
	for i := 0; i < 3; i++ {
		_, tag := s.Get()
		if _, err := s.Put(sample(), tag); err != nil {
			t.Fatal(err)
		}
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Fatalf("expected only state.json, got %d entries", len(entries))
	}
}

func TestGetIsACopy(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "state.json"), func() (State, error) { return sample(), nil })
	got, _ := s.Get()
	got.Groups[0].Links[0].Name = "mutated"
	again, _ := s.Get()
	if again.Groups[0].Links[0].Name != "Claude" {
		t.Fatal("Get must not expose internal slices")
	}
}

func TestEmptyLinksSerialiseAsArray(t *testing.T) {
	st := sample()
	st.Groups[0].Links = nil
	s, _ := Open(filepath.Join(t.TempDir(), "state.json"), func() (State, error) { return st, nil })
	got, _ := s.Get()
	raw, _ := json.Marshal(got)
	if string(raw) == "" || !json.Valid(raw) {
		t.Fatal("bad json")
	}
	var back map[string]any
	json.Unmarshal(raw, &back)
	links := back["groups"].([]any)[0].(map[string]any)["links"]
	if _, ok := links.([]any); !ok {
		t.Fatalf("links should be [], got %#v", links)
	}
}

func TestValidate(t *testing.T) {
	wellFormed := func(id string) bool { return id != "../x" }
	exists := func(id string) bool { return id == "t" }
	cases := map[string]func(*State){
		"unknown theme":   func(s *State) { s.Theme = "nope" },
		"javascript url":  func(s *State) { s.Groups[0].Links[0].URL = "javascript:alert(1)" },
		"empty link name": func(s *State) { s.Groups[0].Links[0].Name = "  " },
		"duplicate group": func(s *State) { s.Groups = append(s.Groups, Group{Name: "AI"}) },
		"icon traversal":  func(s *State) { s.Groups[0].Links[0].Icon = "/icons/../state.json" },
		"icon bad scheme": func(s *State) { s.Groups[0].Links[0].Icon = "data:image/png;base64,AAAA" },
		"bad pointer id":  func(s *State) { s.Cursor = "../x" },
		"future version":  func(s *State) { s.Version = 99 },
	}
	for name, mutate := range cases {
		st := sample()
		mutate(&st)
		if err := st.Validate(exists, wellFormed); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}

	st := sample()
	st.Groups[0].Links[0].IconURL = "/icons/auto/x.png"
	st.Groups[0].Links[0].Icon = "/icons/abc.png"
	if err := st.Validate(exists, wellFormed); err != nil {
		t.Fatal(err)
	}
	if st.Groups[0].Links[0].IconURL != "" {
		t.Fatal("Validate must strip the computed iconUrl")
	}
}
