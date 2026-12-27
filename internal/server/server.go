// Package server wires the HTTP routes.
//
//	GET  /                      start page (server-rendered shell)
//	GET  /?preview=<theme id>   the same page in another theme; saves nothing
//	GET  /admin                 editor                         [auth]
//	GET  /api/state             links, copy, theme (+ resolved icon URLs)
//	PUT  /api/state             replace state, If-Match required [auth]
//	GET  /api/themes            available themes
//	GET  /api/cursors           available mouse pointers
//	POST /api/icons             upload an icon (multipart "file") [auth]
//	GET  /healthz
//	GET  /favicon.ico           AcidUp's own icon, the same in every theme
//	GET  /core/…  /vendor/…  /themes/<id>/…  /cursors/<id>/…  /icons/…   static files
package server

import (
	"encoding/json"
	"errors"
	"html/template"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path"
	"strings"

	"github.com/Twinkle661/acidup/internal/auth"
	"github.com/Twinkle661/acidup/internal/cursors"
	"github.com/Twinkle661/acidup/internal/icons"
	"github.com/Twinkle661/acidup/internal/store"
	"github.com/Twinkle661/acidup/internal/themes"
)

type Deps struct {
	Web      fs.FS
	Vendor   fs.FS
	Store    *store.Store
	Themes   *themes.Registry
	Cursors  *cursors.Registry
	Icons    *icons.Dir
	Favicons *icons.Favicons // nil when fetching is disabled
	Auth     auth.Authenticator
}

type server struct {
	Deps
	index *template.Template
	etags etagCache
}

func New(d Deps) (http.Handler, error) {
	idx, err := template.ParseFS(d.Web, "index.html")
	if err != nil {
		return nil, err
	}
	s := &server{Deps: d, index: idx}
	st, etag := d.Store.Get()
	if s.followRenames(&st) {
		if _, err := d.Store.Put(st, etag); err != nil {
			return nil, err
		}
	}
	guard := d.Auth.Middleware

	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", s.page)
	mux.Handle("GET /admin", guard(http.HandlerFunc(s.admin)))
	mux.HandleFunc("GET /api/state", s.getState)
	mux.Handle("PUT /api/state", guard(http.HandlerFunc(s.putState)))
	mux.HandleFunc("GET /api/themes", s.listThemes)
	mux.HandleFunc("GET /api/cursors", s.listCursors)
	mux.Handle("POST /api/icons", guard(http.HandlerFunc(s.uploadIcon)))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok\n")) })

	// The pages link the icon under /core/; this is for whatever asks for the
	// well-known address without reading the page.
	mux.HandleFunc("GET /favicon.ico", func(w http.ResponseWriter, r *http.Request) {
		serveFile(w, r, s.Web, "core/favicon.ico", cacheRevalidate, &s.etags, "web/core/favicon.ico")
	})
	mux.HandleFunc("GET /core/{path...}", func(w http.ResponseWriter, r *http.Request) {
		p := "core/" + r.PathValue("path")
		serveFile(w, r, s.Web, p, cacheRevalidate, &s.etags, "web/"+p)
	})
	mux.HandleFunc("GET /vendor/{path...}", func(w http.ResponseWriter, r *http.Request) {
		p := r.PathValue("path")
		// vendor/<lib>@<version>/… never changes for a given path.
		serveFile(w, r, s.Vendor, p, cacheImmutable, &s.etags, "vendor/"+p)
	})
	mux.HandleFunc("GET /themes/{id}/{path...}", s.themeFile)
	mux.HandleFunc("GET /cursors/{id}/{path...}", s.cursorFile)
	mux.HandleFunc("GET /icons/{path...}", s.iconFile)

	d.Auth.Routes(mux)
	return mux, nil
}

// ---- pages ----------------------------------------------------------------

type pageData struct {
	Content    store.Content
	ThemeID    string
	Styles     []string
	Background string
	Params     string
	Dock       string
	Cursor     string // URL of the pointer's directory; "" for the system pointer
}

func (s *server) page(w http.ResponseWriter, r *http.Request) {
	st, _ := s.Store.Get()
	if id := r.URL.Query().Get("preview"); id != "" {
		id = s.Themes.CurrentID(id)
		if !s.Themes.Exists(id) {
			http.NotFound(w, r)
			return
		}
		st.Theme = id
	}
	data := pageData{Content: st.Content, ThemeID: st.Theme, Params: "{}"}
	t, ok := s.Themes.Get(st.Theme)
	if c, ok := s.Cursors.Resolve(st.Cursor, t); ok {
		data.Cursor = c.Base
	}
	if ok {
		base := "/themes/" + t.ID + "/"
		for _, css := range t.Manifest.Styles {
			data.Styles = append(data.Styles, base+path.Clean(css))
		}
		if t.Manifest.Background != "" {
			data.Background = base + path.Clean(t.Manifest.Background)
		}
		if t.Manifest.Dock != "" {
			data.Dock = base + path.Clean(t.Manifest.Dock)
		}
		data.Params = string(t.Manifest.Params)
	} else {
		slog.Warn("active theme not found; rendering without theme", "theme", st.Theme)
	}

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", cacheRevalidate)
	if err := s.index.Execute(w, data); err != nil {
		slog.Error("render index", "err", err)
	}
}

func (s *server) admin(w http.ResponseWriter, r *http.Request) {
	serveFile(w, r, s.Web, "admin.html", cacheRevalidate, &s.etags, "web/admin.html")
}

// ---- api ------------------------------------------------------------------

func (s *server) getState(w http.ResponseWriter, r *http.Request) {
	st, etag := s.Store.Get()
	for gi := range st.Groups {
		for li := range st.Groups[gi].Links {
			l := &st.Groups[gi].Links[li]
			switch {
			case l.Icon != "":
				l.IconURL = l.Icon
			case s.Favicons != nil:
				l.IconURL = s.Favicons.Lookup(l.URL)
			}
		}
	}
	w.Header().Set("ETag", etag)
	writeJSON(w, http.StatusOK, st)
}

func (s *server) putState(w http.ResponseWriter, r *http.Request) {
	// A compressing reverse proxy (nginx gzip, Caddy encode, Cloudflare) rewrites
	// our ETag to W/"…", and the browser echoes that back. The tag is a hash of
	// the stored file, so the weak form names the same version: drop the prefix.
	ifMatch := strings.TrimPrefix(strings.TrimSpace(r.Header.Get("If-Match")), "W/")
	if ifMatch == "" {
		writeErr(w, http.StatusPreconditionRequired, "If-Match header required (send the ETag from GET /api/state)")
		return
	}
	var st store.State
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&st); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	s.followRenames(&st) // e.g. an editor left open during an upgrade
	if err := st.Validate(s.Themes.Exists, cursors.ValidSetting); err != nil {
		writeErr(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	etag, err := s.Store.Put(st, ifMatch)
	if errors.Is(err, store.ErrConflict) {
		writeErr(w, http.StatusPreconditionFailed, err.Error())
		return
	}
	if err != nil {
		slog.Error("save state", "err", err)
		writeErr(w, http.StatusInternalServerError, "could not save state")
		return
	}
	QueueFavicons(s.Favicons, st)
	w.Header().Set("ETag", etag)
	writeJSON(w, http.StatusOK, map[string]string{"etag": etag})
}

// followRenames replaces ids of themes that have since been renamed, in the
// theme and in the pointer that comes with it. It reports whether it changed st.
func (s *server) followRenames(st *store.State) bool {
	theme, cursor := s.Themes.CurrentID(st.Theme), st.Cursor
	if owner, id, nested := strings.Cut(cursor, "/"); nested {
		cursor = s.Themes.CurrentID(owner) + "/" + id
	}
	changed := theme != st.Theme || cursor != st.Cursor
	st.Theme, st.Cursor = theme, cursor
	return changed
}

// QueueFavicons asks for favicons of links that have no manual icon.
// Called after every save and once at startup. f may be nil (fetching off).
func QueueFavicons(f *icons.Favicons, st store.State) {
	if f == nil {
		return
	}
	for _, g := range st.Groups {
		for _, l := range g.Links {
			if l.Icon == "" {
				f.Want(l.URL)
			}
		}
	}
}

type themeInfo struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Builtin bool     `json:"builtin"`
	Colors  []string `json:"colors,omitempty"` // two "#rrggbb" values, or absent
	Cursor  string   `json:"cursor,omitempty"` // id of the recommended pointer
}

func (s *server) listThemes(w http.ResponseWriter, r *http.Request) {
	out := []themeInfo{}
	for _, t := range s.Themes.List() {
		out = append(out, themeInfo{ID: t.ID, Name: t.Manifest.Name, Builtin: t.Builtin, Colors: t.Manifest.Colors, Cursor: t.Manifest.Cursor})
	}
	writeJSON(w, http.StatusOK, out)
}

type cursorInfo struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Builtin bool   `json:"builtin"`
	Base    string `json:"base"`  // directory URL, for core/cursor.js
	Image   string `json:"image"` // URL of the default state's strip
}

func (s *server) listCursors(w http.ResponseWriter, r *http.Request) {
	out := []cursorInfo{}
	for _, c := range s.Cursors.List() {
		out = append(out, cursorInfo{ID: c.ID, Name: c.Manifest.Name, Builtin: c.Builtin, Base: c.Base, Image: c.Base + c.Manifest.States.Default.Image})
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) uploadIcon(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, icons.MaxBytes+64<<10)
	file, _, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "expected multipart field \"file\": "+err.Error())
		return
	}
	defer file.Close()
	data, err := icons.ReadLimited(file)
	if err != nil {
		writeErr(w, http.StatusRequestEntityTooLarge, err.Error())
		return
	}
	p, err := s.Icons.SaveUpload(data)
	if errors.Is(err, icons.ErrUnsupported) {
		writeErr(w, http.StatusUnsupportedMediaType, err.Error())
		return
	}
	if err != nil {
		slog.Error("save icon", "err", err)
		writeErr(w, http.StatusInternalServerError, "could not save icon")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"path": p})
}

// ---- static from the data dir ----------------------------------------------

func (s *server) themeFile(w http.ResponseWriter, r *http.Request) {
	t, ok := s.Themes.Get(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	p := r.PathValue("path")
	if t.Builtin {
		serveFile(w, r, t.FS, p, cacheRevalidate, &s.etags, "themes/"+t.ID+"/"+p)
		return
	}
	serveFile(w, r, t.FS, p, cacheRevalidate, nil, "")
}

// cursorFile serves pointers that stand on their own. One inside a theme is
// part of the theme's files.
func (s *server) cursorFile(w http.ResponseWriter, r *http.Request) {
	c, ok := s.Cursors.Get(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	p := r.PathValue("path")
	if c.Builtin {
		serveFile(w, r, c.FS, p, cacheRevalidate, &s.etags, "cursors/"+c.ID+"/"+p)
		return
	}
	serveFile(w, r, c.FS, p, cacheRevalidate, nil, "")
}

func (s *server) iconFile(w http.ResponseWriter, r *http.Request) {
	p := r.PathValue("path")
	icons.SecureHeaders(w.Header())
	cache := cacheImmutable // uploads are content-addressed
	if strings.HasPrefix(p, "auto/") {
		cache = cacheRevalidate // fetched favicons may be refreshed in place
	}
	serveFile(w, r, os.DirFS(s.Icons.Root()), p, cache, nil, "")
}

// ---- helpers ----------------------------------------------------------------

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", cacheNone)
	w.WriteHeader(code)
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	_ = enc.Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}
