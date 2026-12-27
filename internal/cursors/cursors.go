// Package cursors finds mouse pointers.
//
// A pointer is a directory holding cursor.json and its images. It comes from
// one of two places, and nothing outside this package needs to know which:
//
//	cursors/<id>/                  on its own                 id "<id>"
//	themes/<theme>/cursors/<id>/   shipped inside a theme     id "<theme>/<id>"
//
// Both exist built in and under <data_dir>. An id of the first kind cannot hold
// a "/", so the two kinds cannot clash. Any pointer works with any theme.
package cursors

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path"
	"sort"
	"strings"

	"github.com/Twinkle661/acidup/internal/themes"
)

// The two settings that are not a pointer's id. "" means System too.
const (
	System    = "system" // the visitor's own pointer
	FromTheme = "theme"  // whatever the active theme recommends
)

const (
	size      = 32 // CSS pixels, both ways; larger pointers are not reliable in browsers
	maxFrames = 60
)

// Manifest is cursor.json.
type Manifest struct {
	Name   string `json:"name"`
	States States `json:"states"`
}

// States are the four pointers a page asks for. Only Default is required; the
// browser shows its own pointer for a missing one.
type States struct {
	Default  *State `json:"default"`
	Link     *State `json:"link,omitempty"`
	Grab     *State `json:"grab,omitempty"`
	Grabbing *State `json:"grabbing,omitempty"`
}

// State is one image: square frames side by side, played in a loop.
type State struct {
	Image   string  `json:"image"`
	Hotspot [2]int  `json:"hotspot"`           // the pixel that clicks, 0..31
	Frames  int     `json:"frames,omitempty"`  // default 1
	Seconds float64 `json:"seconds,omitempty"` // one loop; required with frames
}

type Cursor struct {
	ID       string
	Base     string // URL of the directory, ending in "/"
	Manifest Manifest
	FS       fs.FS // rooted at the pointer's directory
	Builtin  bool
}

type Registry struct {
	builtin fs.FS
	userDir string
	themes  *themes.Registry
}

func NewRegistry(builtin fs.FS, userDir string, t *themes.Registry) *Registry {
	return &Registry{builtin: builtin, userDir: userDir, themes: t}
}

// List re-reads every source on each call, like themes.Registry.List.
func (r *Registry) List() []Cursor {
	byID := map[string]Cursor{}
	scan(r.builtin, ".", "", "/cursors/", true, byID)
	if r.userDir != "" {
		if _, err := os.Stat(r.userDir); err == nil {
			scan(os.DirFS(r.userDir), ".", "", "/cursors/", false, byID)
		}
	}
	for _, t := range r.themes.List() {
		scan(t.FS, "cursors", t.ID+"/", "/themes/"+t.ID+"/cursors/", t.Builtin, byID)
	}
	out := make([]Cursor, 0, len(byID))
	for _, c := range byID {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

func (r *Registry) Get(id string) (Cursor, bool) {
	for _, c := range r.List() {
		if c.ID == id {
			return c, true
		}
	}
	return Cursor{}, false
}

// Resolve turns the saved setting into a pointer. ok is false when the system
// pointer should show: by choice, because the theme recommends none, or because
// the pointer is gone.
func (r *Registry) Resolve(setting string, t themes.Theme) (c Cursor, ok bool) {
	if setting == FromTheme {
		setting = t.Manifest.Cursor
	}
	if setting == "" || setting == System {
		return Cursor{}, false
	}
	if c, ok = r.Get(setting); !ok {
		slog.Warn("pointer not found; showing the system one", "cursor", setting)
	}
	return c, ok
}

// ValidSetting checks only the form. A pointer that is gone must not stop the
// rest of the state from being saved.
func ValidSetting(s string) bool {
	if s == "" {
		return true
	}
	theme, id, nested := strings.Cut(s, "/")
	return themes.ValidID(theme) && (!nested || themes.ValidID(id))
}

func scan(root fs.FS, dir, prefix, base string, builtin bool, into map[string]Cursor) {
	entries, err := fs.ReadDir(root, dir)
	if err != nil {
		return // most themes have no cursors directory
	}
	for _, e := range entries {
		id := prefix + e.Name()
		if !e.IsDir() || !themes.ValidID(e.Name()) {
			continue
		}
		if id == System || id == FromTheme {
			slog.Warn("skipping pointer: the name is reserved", "id", id)
			continue
		}
		sub, err := fs.Sub(root, path.Join(dir, e.Name()))
		if err != nil {
			continue
		}
		m, err := readManifest(sub)
		if err != nil {
			slog.Warn("skipping pointer", "id", id, "builtin", builtin, "err", err)
			continue
		}
		into[id] = Cursor{ID: id, Base: base + e.Name() + "/", Manifest: m, FS: sub, Builtin: builtin}
	}
}

func readManifest(dir fs.FS) (Manifest, error) {
	var m Manifest
	raw, err := fs.ReadFile(dir, "cursor.json")
	if err != nil {
		return m, err
	}
	if err := json.Unmarshal(raw, &m); err != nil {
		return m, fmt.Errorf("cursor.json: %w", err)
	}
	if m.States.Default == nil {
		return m, errors.New("cursor.json: states.default is required")
	}
	for name, s := range m.States.Each() {
		if err := s.check(); err != nil {
			return m, fmt.Errorf("cursor.json: states.%s: %w", name, err)
		}
	}
	if m.Name == "" {
		m.Name = "(unnamed)"
	}
	return m, nil
}

// Each returns the states that are set, by name.
func (s States) Each() map[string]*State {
	out := map[string]*State{}
	for name, st := range map[string]*State{"default": s.Default, "link": s.Link, "grab": s.Grab, "grabbing": s.Grabbing} {
		if st != nil {
			out[name] = st
		}
	}
	return out
}

func (s *State) check() error {
	if s.Image == "" || !fs.ValidPath(s.Image) {
		return fmt.Errorf("bad image %q", s.Image)
	}
	for _, v := range s.Hotspot {
		if v < 0 || v >= size {
			return fmt.Errorf("hotspot %v is outside the %d×%d pointer", s.Hotspot, size, size)
		}
	}
	if s.Frames < 0 || s.Frames > maxFrames {
		return fmt.Errorf("frames must be 1 to %d", maxFrames)
	}
	if s.Frames > 1 && s.Seconds <= 0 {
		return errors.New("an animated state needs seconds, the length of one loop")
	}
	return nil
}
