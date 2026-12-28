// Package themes discovers themes and serves their files.
//
// A theme is a directory holding theme.json. Built-in themes are embedded in
// the binary; themes in <data_dir>/themes override built-ins with the same id.
package themes

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path"
	"regexp"
	"sort"
	"strings"
)

// Manifest is theme.json.
type Manifest struct {
	Name string `json:"name"`
	// Background is a JS module, relative to the theme directory, exporting
	// mount(canvas, ctx). Optional: no background means a plain page.
	Background string `json:"background,omitempty"`
	// Styles are stylesheets, relative to the theme directory, loaded in order.
	Styles []string `json:"styles"`
	// Dock is a JS module, relative to the theme directory, exporting
	// mount(dock, ctx). Optional: without it, core shows a plain grid of links.
	Dock string `json:"dock,omitempty"`
	// Cursor is the id of the mouse pointer the theme recommends, its own
	// ("<theme id>/<pointer id>") or any other. Optional. It shows only when the
	// pointer setting is "theme".
	Cursor string `json:"cursor,omitempty"`
	// Params is passed to both mount() functions as ctx.params. Not shared with CSS.
	Params json.RawMessage `json:"params,omitempty"`
	// Colors are the theme's two main colours, "#rrggbb": first and second.
	// Optional. Only /admin reads them, to tint itself; the theme's own CSS and
	// background keep their colours to themselves.
	Colors []string `json:"colors,omitempty"`
}

type Theme struct {
	ID       string
	Manifest Manifest
	FS       fs.FS // rooted at the theme directory
	Builtin  bool
}

type Registry struct {
	builtin fs.FS
	userDir string
}

func NewRegistry(builtin fs.FS, userDir string) *Registry {
	return &Registry{builtin: builtin, userDir: userDir}
}

// List re-reads both sources every call, so dropping a theme into the data
// directory needs no restart. There are only a handful of small files.
func (r *Registry) List() []Theme {
	byID := map[string]Theme{}
	r.scan(r.builtin, true, byID)
	if r.userDir != "" {
		if _, err := os.Stat(r.userDir); err == nil {
			r.scan(os.DirFS(r.userDir), false, byID)
		}
	}
	out := make([]Theme, 0, len(byID))
	for _, t := range byID {
		out = append(out, t)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}

func (r *Registry) Get(id string) (Theme, bool) {
	for _, t := range r.List() {
		if t.ID == id {
			return t, true
		}
	}
	return Theme{}, false
}

func (r *Registry) Exists(id string) bool {
	_, ok := r.Get(id)
	return ok
}

// Renamed maps the old id of a built-in theme to its present one, or a removed
// theme to its successor, so that saved settings and links from before the change
// keep working.
var Renamed = map[string]string{
	"acid-citrus":  "citrus-press",
	"acid-vending": "last-orders",
	"last-call":    "last-orders",
	"acid-chrome":  "vitriol",
	"acid-slime":   "piano-woman",
}

// CurrentID follows Renamed. A theme that really has the old id, such as the
// user's own copy in the data directory, keeps it.
func (r *Registry) CurrentID(id string) string {
	if now, ok := Renamed[id]; ok && !r.Exists(id) {
		return now
	}
	return id
}

func (r *Registry) scan(root fs.FS, builtin bool, into map[string]Theme) {
	entries, err := fs.ReadDir(root, ".")
	if err != nil {
		return
	}
	for _, e := range entries {
		if !e.IsDir() || !ValidID(e.Name()) {
			continue
		}
		tfs, err := fs.Sub(root, e.Name())
		if err != nil {
			continue
		}
		m, err := readManifest(tfs)
		if err != nil {
			slog.Warn("skipping theme", "id", e.Name(), "builtin", builtin, "err", err)
			continue
		}
		if !validColors(m.Colors) {
			// Cosmetic, so the theme stays usable: /admin falls back to grey.
			slog.Warn("ignoring theme colors: want two \"#rrggbb\" values", "id", e.Name(), "colors", m.Colors)
			m.Colors = nil
		}
		into[e.Name()] = Theme{ID: e.Name(), Manifest: m, FS: tfs, Builtin: builtin}
	}
}

func readManifest(tfs fs.FS) (Manifest, error) {
	raw, err := fs.ReadFile(tfs, "theme.json")
	if err != nil {
		return Manifest{}, err
	}
	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return Manifest{}, fmt.Errorf("theme.json: %w", err)
	}
	if len(m.Params) == 0 {
		m.Params = json.RawMessage("{}")
	}
	for _, p := range append([]string{m.Background, m.Dock}, m.Styles...) {
		if p != "" && !fs.ValidPath(path.Clean(p)) {
			return Manifest{}, fmt.Errorf("bad path %q", p)
		}
	}
	if m.Name == "" {
		m.Name = "(unnamed)"
	}
	return m, nil
}

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// validColors accepts no colours at all, or exactly two.
func validColors(c []string) bool {
	return len(c) == 0 || len(c) == 2 && hexColor.MatchString(c[0]) && hexColor.MatchString(c[1])
}

// ValidID keeps theme ids URL- and filesystem-safe.
func ValidID(id string) bool {
	if id == "" || strings.HasPrefix(id, ".") {
		return false
	}
	for _, c := range id {
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return true
}
