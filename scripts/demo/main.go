// Command demo writes a static copy of AcidUp for GitHub Pages.
//
//	go run ./scripts/demo -out _site -base /AcidUp [-favicons 30s]
//
// It asks the real server for the real pages, so the demo cannot drift from the
// product, then does two things to them:
//
//   - A project page lives under /<repo>/, but the service uses root paths
//     ("/core/…"), so those are given the base prefix.
//   - There is no backend. shim.js answers /api/* in the browser; edits stay in
//     the visitor's tab. It exists only here and is not part of the binary.
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/Twinkle661/acidup"
	"github.com/Twinkle661/acidup/internal/auth"
	"github.com/Twinkle661/acidup/internal/config"
	"github.com/Twinkle661/acidup/internal/cursors"
	"github.com/Twinkle661/acidup/internal/icons"
	"github.com/Twinkle661/acidup/internal/server"
	"github.com/Twinkle661/acidup/internal/store"
	"github.com/Twinkle661/acidup/internal/themes"
)

//go:embed shim.js
var shim string

func main() {
	out := flag.String("out", "_site", "output directory; must not exist yet")
	base := flag.String("base", "", `path the site is served under, e.g. "/AcidUp"; empty for a domain root`)
	wait := flag.Duration("favicons", 0, "how long to spend fetching the seed links' favicons; 0 skips it")
	flag.Parse()
	if err := build(*out, strings.TrimRight(*base, "/"), *wait); err != nil {
		fmt.Fprintln(os.Stderr, "demo:", err)
		os.Exit(1)
	}
}

func build(out, base string, wait time.Duration) error {
	if err := os.Mkdir(out, 0o755); err != nil {
		return err
	}
	tmp, err := os.MkdirTemp("", "acidup-demo")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)

	// The first-run seed, as the service would write it.
	iconRoot := filepath.Join(tmp, "icons")
	dir, err := icons.NewDir(iconRoot)
	if err != nil {
		return err
	}
	seedIcons, err := fs.Sub(acidup.Seed(), "icons")
	if err != nil {
		return err
	}
	if err := copyTree(seedIcons, iconRoot, nil); err != nil {
		return err
	}
	st, err := store.Open(filepath.Join(tmp, "state.json"), func() (store.State, error) {
		var s store.State
		raw, err := fs.ReadFile(acidup.Seed(), "state.json")
		if err != nil {
			return s, err
		}
		return s, json.Unmarshal(raw, &s)
	})
	if err != nil {
		return err
	}

	var fav *icons.Favicons
	if wait > 0 {
		fav = fetchFavicons(dir, st, wait)
	}

	registry := themes.NewRegistry(acidup.Themes(), "")
	pointers := cursors.NewRegistry(acidup.Cursors(), "", registry)
	h, err := server.New(server.Deps{
		Web: acidup.Web(), Vendor: acidup.Vendor(), Store: st,
		Themes: registry, Cursors: pointers,
		Icons: dir, Favicons: fav, Auth: auth.New(config.Auth{}),
	})
	if err != nil {
		return err
	}

	fix := func(name string, data []byte) []byte { return rebase(name, data, base) }
	pages := map[string]string{
		"/":            "index.html",
		"/admin":       "admin/index.html",
		"/api/state":   "api/state.json",
		"/api/themes":  "api/themes.json",
		"/api/cursors": "api/cursors.json",
	}
	// The service renders the page per theme; here each theme gets its own copy,
	// and shim.js goes to the right one.
	ids := []string{}
	// Directory of every pointer by id, and by "theme:<id>" of the one a theme
	// recommends, so that shim.js can set it before the page asks.
	bases := map[string]string{}
	for _, c := range pointers.List() {
		bases[c.ID] = base + c.Base
	}
	for _, t := range registry.List() {
		ids = append(ids, t.ID)
		pages["/?preview="+t.ID] = "t/" + t.ID + "/index.html"
		if c, ok := pointers.Resolve(cursors.FromTheme, t); ok {
			bases["theme:"+t.ID] = base + c.Base
		}
	}
	for url, file := range pages {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, url, nil))
		if rec.Code != http.StatusOK {
			return fmt.Errorf("GET %s: HTTP %d", url, rec.Code)
		}
		page := fix(file, rec.Body.Bytes())
		if strings.HasSuffix(file, ".html") {
			page = []byte(strings.Replace(string(page), "<head>", `<head><script src="`+base+`/demo.js"></script>`, 1))
		}
		if err := write(filepath.Join(out, file), page); err != nil {
			return err
		}
	}
	pointerJSON, err := json.Marshal(bases)
	if err != nil {
		return err
	}
	if err := write(filepath.Join(out, "demo.js"), []byte(strings.NewReplacer("__BASE__", base, "__THEMES__", strings.Join(ids, " "), "__POINTERS__", string(pointerJSON)).Replace(shim))); err != nil {
		return err
	}

	core, err := fs.Sub(acidup.Web(), "core")
	if err != nil {
		return err
	}
	for _, t := range []struct {
		from fs.FS
		to   string
		fix  func(string, []byte) []byte
	}{
		{core, "core", fix},
		{acidup.Themes(), "themes", fix},
		{acidup.Cursors(), "cursors", nil},
		{acidup.Vendor(), "vendor", nil}, // third-party, copied untouched
		{os.DirFS(iconRoot), "icons", nil},
	} {
		if err := copyTree(t.from, filepath.Join(out, t.to), t.fix); err != nil {
			return err
		}
	}
	return nil
}

// fetchFavicons fills dir's cache the way the running service does.
func fetchFavicons(dir *icons.Dir, st *store.Store, wait time.Duration) *icons.Favicons {
	ctx, cancel := context.WithTimeout(context.Background(), wait)
	defer cancel()
	fav := icons.NewFavicons(dir)
	go fav.Run(ctx)
	s, _ := st.Get()
	server.QueueFavicons(fav, s)
	for {
		missing := 0
		for _, g := range s.Groups {
			for _, l := range g.Links {
				if l.Icon == "" && fav.Lookup(l.URL) == "" {
					missing++
				}
			}
		}
		if missing == 0 {
			return fav
		}
		select {
		case <-ctx.Done():
			fmt.Fprintf(os.Stderr, "demo: %d favicons not found; those tiles have no icon\n", missing)
			return fav
		case <-time.After(200 * time.Millisecond):
		}
	}
}

// A root path right after a quote or "(": the only form our own files use.
var (
	rootPath = regexp.MustCompile("([\"'`(])/(core|vendor|themes|cursors|icons|api|admin)\\b")
	homePath = regexp.MustCompile("(href=\"|`)/(\"|\\?preview=)")
)

func rebase(name string, data []byte, base string) []byte {
	switch path.Ext(name) {
	case ".html", ".css", ".js", ".json":
	default:
		return data
	}
	data = rootPath.ReplaceAll(data, []byte("${1}"+base+"/${2}"))
	return homePath.ReplaceAll(data, []byte("${1}"+base+"/${2}"))
}

func copyTree(from fs.FS, to string, fix func(string, []byte) []byte) error {
	return fs.WalkDir(from, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := fs.ReadFile(from, name)
		if err != nil {
			return err
		}
		if fix != nil {
			data = fix(name, data)
		}
		return write(filepath.Join(to, filepath.FromSlash(name)), data)
	})
}

func write(file string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return err
	}
	return os.WriteFile(file, data, 0o644)
}
