package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"strings"

	"github.com/Twinkle661/acidup"
	"github.com/Twinkle661/acidup/internal/config"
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

// runImport converts the old static-site layout:
//
//	acid-links/_index.json       ["AI.json", ...]   (group order)
//	acid-links/<Group>.json      [{name, url, icon?}, ...]
//	icon paths relative to the old site root (default: parent of acid-links)
func runImport(args []string) error {
	fl := flag.NewFlagSet("import", flag.ContinueOnError)
	linksDir := fl.String("links", "acid-links", "old acid-links directory")
	root := fl.String("root", "", "old site root for resolving icon paths (default: parent of -links)")
	force := fl.Bool("force", false, "overwrite an existing state.json")
	if err := fl.Parse(args); err != nil {
		return err
	}
	if *root == "" {
		*root = filepath.Dir(filepath.Clean(*linksDir))
	}

	cfg, err := config.Load()
	if err != nil {
		return err
	}
	statePath := filepath.Join(cfg.DataDir, "state.json")
	if _, err := os.Stat(statePath); err == nil && !*force {
		return fmt.Errorf("%s exists; pass -force to overwrite", statePath)
	}
	dir, err := icons.NewDir(filepath.Join(cfg.DataDir, "icons"))
	if err != nil {
		return err
	}

	order, err := groupOrder(*linksDir)
	if err != nil {
		return err
	}

	st := store.State{Version: store.SchemaVersion, Theme: "acid-slime", Content: store.DefaultContent(), Groups: []store.Group{}}
	for _, file := range order {
		raw, err := os.ReadFile(filepath.Join(*linksDir, file))
		if errors.Is(err, fs.ErrNotExist) {
			fmt.Fprintf(os.Stderr, "warning: %s is listed in _index.json but missing; skipped\n", file)
			continue
		}
		if err != nil {
			return err
		}
		var items []struct{ Name, URL, Icon string }
		if err := json.Unmarshal(raw, &items); err != nil {
			return fmt.Errorf("%s: %w", file, err)
		}
		g := store.Group{Name: strings.TrimSuffix(file, ".json"), Links: []store.Link{}}
		for _, it := range items {
			l := store.Link{Name: it.Name, URL: it.URL}
			if it.Icon != "" {
				l.Icon, err = importIcon(dir, *root, it.Icon)
				if err != nil {
					fmt.Fprintf(os.Stderr, "warning: %s / %s: icon %s: %v; dropped\n", g.Name, it.Name, it.Icon, err)
				}
			}
			g.Links = append(g.Links, l)
		}
		st.Groups = append(st.Groups, g)
	}

	s, err := store.Open(statePath, func() (store.State, error) { return st, nil })
	if err != nil {
		return err
	}
	if _, err := s.Put(st, ""); err != nil { // -force over an existing file
		return err
	}
	fmt.Printf("imported %d groups into %s\n", len(st.Groups), statePath)
	return nil
}

// groupOrder is _index.json's order, followed by any *.json it forgot.
func groupOrder(dir string) ([]string, error) {
	var listed []string
	if raw, err := os.ReadFile(filepath.Join(dir, "_index.json")); err == nil {
		if err := json.Unmarshal(raw, &listed); err != nil {
			return nil, fmt.Errorf("_index.json: %w", err)
		}
	}
	seen := map[string]bool{}
	for _, f := range listed {
		seen[f] = true
	}
	all, err := filepath.Glob(filepath.Join(dir, "*.json"))
	if err != nil {
		return nil, err
	}
	for _, p := range all {
		f := filepath.Base(p)
		if f != "_index.json" && !seen[f] {
			fmt.Fprintf(os.Stderr, "note: %s is not in _index.json; appended at the end\n", f)
			listed = append(listed, f)
		}
	}
	return listed, nil
}

func importIcon(dir *icons.Dir, root, icon string) (string, error) {
	if strings.HasPrefix(icon, "http://") || strings.HasPrefix(icon, "https://") {
		return icon, nil
	}
	f, err := os.Open(filepath.Join(root, filepath.FromSlash(icon)))
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := icons.ReadLimited(f)
	if err != nil {
		return "", err
	}
	return dir.SaveUpload(data)
}

func splitPort(listen string) (string, string, error) {
	host, port, err := net.SplitHostPort(listen)
	if err != nil {
		return "", "", fmt.Errorf("listen %q: %w", listen, err)
	}
	return host, port, nil
}
