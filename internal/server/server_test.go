package server

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/Twinkle661/acidup/internal/auth"
	"github.com/Twinkle661/acidup/internal/config"
	"github.com/Twinkle661/acidup/internal/cursors"
	"github.com/Twinkle661/acidup/internal/icons"
	"github.com/Twinkle661/acidup/internal/store"
	"github.com/Twinkle661/acidup/internal/themes"
)

var pngHeader = []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00")

func newTestServer(t *testing.T, authCfg config.Auth) (http.Handler, *store.Store) {
	t.Helper()
	dir := t.TempDir()
	web := fstest.MapFS{
		"index.html":       {Data: []byte(`<title>{{.Content.PageTitle}}</title>{{range .Styles}}<link href="{{.}}">{{end}}<canvas data-module="{{.Background}}" data-params="{{.Params}}" data-dock="{{.Dock}}" data-cursor="{{.Cursor}}">`)},
		"admin.html":       {Data: []byte("admin")},
		"core/core.css":    {Data: []byte("body{}")},
		"core/favicon.ico": {Data: []byte("ico")},
	}
	builtin := fstest.MapFS{
		"demo/theme.json":                  {Data: []byte(`{"name":"Demo","background":"bg.js","dock":"dock.js","styles":["a.css"],"params":{"k":1}}`)},
		"demo/a.css":                       {Data: []byte("a{}")},
		"tinted/theme.json":                {Data: []byte(`{"name":"Tinted","styles":["t.css"],"colors":["#05d9e8","#FF2D95"],"cursor":"tinted/wedge"}`)},
		"badhue/theme.json":                {Data: []byte(`{"name":"Bad hue","colors":["red"]}`)},
		"tinted/cursors/wedge/cursor.json": {Data: []byte(`{"name":"Wedge","states":{"default":{"image":"d.png"}}}`)},
		"broken/theme.json":                {Data: []byte(`{"dock":"../dock.js"}`)},
	}
	pointers := fstest.MapFS{
		"arrow/cursor.json": {Data: []byte(`{"name":"Arrow","states":{"default":{"image":"d.png","frames":2,"seconds":1}}}`)},
		"arrow/d.png":       {Data: pngHeader},
	}
	vendor := fstest.MapFS{"three@1/three.js": {Data: []byte("export{}")}}

	st, err := store.Open(filepath.Join(dir, "state.json"), func() (store.State, error) {
		return store.State{Version: 1, Theme: "demo", Content: store.Content{PageTitle: "<Acyd>"},
			Groups: []store.Group{{Name: "AI", Links: []store.Link{{Name: "Claude", URL: "https://claude.ai/"}}}}}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	iconDir, _ := icons.NewDir(filepath.Join(dir, "icons"))
	themeReg := themes.NewRegistry(builtin, filepath.Join(dir, "themes"))
	h, err := New(Deps{
		Web: web, Vendor: vendor, Store: st,
		Themes: themeReg, Cursors: cursors.NewRegistry(pointers, filepath.Join(dir, "cursors"), themeReg),
		Icons: iconDir, Auth: auth.New(authCfg),
	})
	if err != nil {
		t.Fatal(err)
	}
	return h, st
}

func do(h http.Handler, method, path string, body []byte, hdr map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestIndexRendersEscapedContentAndTheme(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	rec := do(h, "GET", "/", nil, nil)
	body := rec.Body.String()
	if rec.Code != 200 || rec.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("code %d cache %q", rec.Code, rec.Header().Get("Cache-Control"))
	}
	for _, want := range []string{"&lt;Acyd&gt;", `href="/themes/demo/a.css"`, `data-module="/themes/demo/bg.js"`, `data-params="{&#34;k&#34;:1}"`} {
		if !strings.Contains(body, want) {
			t.Errorf("index missing %s\n%s", want, body)
		}
	}
}

func TestPreviewRendersOtherThemeWithoutSaving(t *testing.T) {
	h, st := newTestServer(t, config.Auth{})
	rec := do(h, "GET", "/?preview=tinted", nil, nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `href="/themes/tinted/t.css"`) {
		t.Fatalf("preview: %d %s", rec.Code, rec.Body)
	}
	if cur, _ := st.Get(); cur.Theme != "demo" {
		t.Fatalf("preview changed the saved theme to %q", cur.Theme)
	}
	if rec := do(h, "GET", "/", nil, nil); !strings.Contains(rec.Body.String(), "/themes/demo/a.css") {
		t.Fatal("start page no longer uses the saved theme")
	}
	for _, id := range []string{"nope", "broken", "../demo"} {
		if rec := do(h, "GET", "/?preview="+id, nil, nil); rec.Code != http.StatusNotFound {
			t.Errorf("preview=%s: %d, want 404", id, rec.Code)
		}
	}
}

func TestDockBelongsToTheme(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	for path, want := range map[string]string{
		"/":                `data-dock="/themes/demo/dock.js"`,
		"/?preview=tinted": `data-dock=""`, // none: core shows its plain one
	} {
		if body := do(h, "GET", path, nil, nil).Body.String(); !strings.Contains(body, want) {
			t.Errorf("GET %s: missing %s\n%s", path, want, body)
		}
	}
}

func TestThemeColors(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	var list []themeInfo
	json.Unmarshal(do(h, "GET", "/api/themes", nil, nil).Body.Bytes(), &list)
	got := map[string][]string{}
	for _, th := range list {
		got[th.ID] = th.Colors
	}
	if len(got) != 3 {
		t.Fatalf("themes: %v (bad colours must not hide a theme, a bad path must)", got)
	}
	if c := got["tinted"]; len(c) != 2 || c[0] != "#05d9e8" || c[1] != "#FF2D95" {
		t.Errorf("tinted: %v", c)
	}
	if got["demo"] != nil || got["badhue"] != nil {
		t.Errorf("missing or malformed colours should be absent: %v", got)
	}
}

func TestPutStateFlow(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	get := do(h, "GET", "/api/state", nil, nil)
	etag := get.Header().Get("ETag")
	if etag == "" || get.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("GET /api/state needs ETag and no-store")
	}
	var st store.State
	json.Unmarshal(get.Body.Bytes(), &st)
	st.Groups[0].Name = "Robots"
	body, _ := json.Marshal(st)

	if rec := do(h, "PUT", "/api/state", body, nil); rec.Code != http.StatusPreconditionRequired {
		t.Fatalf("missing If-Match: %d", rec.Code)
	}
	if rec := do(h, "PUT", "/api/state", body, map[string]string{"If-Match": etag}); rec.Code != 200 {
		t.Fatalf("put: %d %s", rec.Code, rec.Body)
	}
	if rec := do(h, "PUT", "/api/state", body, map[string]string{"If-Match": etag}); rec.Code != http.StatusPreconditionFailed {
		t.Fatalf("stale etag: %d", rec.Code)
	}

	bad := strings.Replace(string(body), "https://claude.ai/", "javascript:alert(1)", 1)
	cur := do(h, "GET", "/api/state", nil, nil).Header().Get("ETag")
	if rec := do(h, "PUT", "/api/state", []byte(bad), map[string]string{"If-Match": cur}); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid state: %d", rec.Code)
	}
}

func TestAuthGuardsWritesOnly(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{Enabled: true, Mode: "basic", Username: "admin", Password: "pw"})

	if rec := do(h, "GET", "/", nil, nil); rec.Code != 200 {
		t.Fatalf("page must stay public: %d", rec.Code)
	}
	if rec := do(h, "GET", "/api/state", nil, nil); rec.Code != 200 {
		t.Fatalf("reads must stay public: %d", rec.Code)
	}
	rec := do(h, "GET", "/admin", nil, nil)
	if rec.Code != 401 || !strings.HasPrefix(rec.Header().Get("WWW-Authenticate"), "Basic") {
		t.Fatalf("admin without creds: %d %q", rec.Code, rec.Header().Get("WWW-Authenticate"))
	}
	if rec := do(h, "PUT", "/api/state", []byte("{}"), map[string]string{"If-Match": "x"}); rec.Code != 401 {
		t.Fatalf("put without creds: %d", rec.Code)
	}

	req := httptest.NewRequest("GET", "/admin", nil)
	req.SetBasicAuth("admin", "wrong")
	r1 := httptest.NewRecorder()
	h.ServeHTTP(r1, req)
	req.SetBasicAuth("admin", "pw")
	r2 := httptest.NewRecorder()
	h.ServeHTTP(r2, req)
	if r1.Code != 401 || r2.Code != 200 {
		t.Fatalf("wrong=%d right=%d", r1.Code, r2.Code)
	}
}

func TestThemesListSkipsBroken(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	var list []themeInfo
	json.Unmarshal(do(h, "GET", "/api/themes", nil, nil).Body.Bytes(), &list)
	for _, th := range list {
		if th.ID == "broken" {
			t.Fatalf("got %+v", list)
		}
	}
	if len(list) == 0 {
		t.Fatal("no themes listed")
	}
}

func TestStaticCaching(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	v := do(h, "GET", "/vendor/three@1/three.js", nil, nil)
	if !strings.Contains(v.Header().Get("Cache-Control"), "immutable") || !strings.HasPrefix(v.Header().Get("Content-Type"), "text/javascript") {
		t.Fatalf("vendor headers: %v", v.Header())
	}
	c := do(h, "GET", "/core/core.css", nil, nil)
	tag := c.Header().Get("ETag")
	if c.Header().Get("Cache-Control") != "no-cache" || tag == "" {
		t.Fatalf("core headers: %v", c.Header())
	}
	if rec := do(h, "GET", "/core/core.css", nil, map[string]string{"If-None-Match": tag}); rec.Code != http.StatusNotModified {
		t.Fatalf("revalidation should 304, got %d", rec.Code)
	}
	if rec := do(h, "GET", "/core/../admin.html", nil, nil); rec.Code == 200 && rec.Body.String() == "admin" {
		t.Fatal("path traversal reached admin.html")
	}
}

func TestRenamedThemes(t *testing.T) {
	themes.Renamed["old"] = "tinted"
	themes.Renamed["demo"] = "tinted" // exists under its own id, so it stays
	t.Cleanup(func() { delete(themes.Renamed, "old"); delete(themes.Renamed, "demo") })

	h, st := newTestServer(t, config.Auth{})
	if got, _ := st.Get(); got.Theme != "demo" {
		t.Errorf("an existing theme was renamed to %q", got.Theme)
	}
	if rec := do(h, "GET", "/?preview=old", nil, nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), "/themes/tinted/") {
		t.Errorf("old preview link: %d %s", rec.Code, rec.Body)
	}

	state, etag := st.Get()
	state.Theme, state.Cursor = "old", "old/wedge"
	body, _ := json.Marshal(state)
	if rec := do(h, "PUT", "/api/state", body, map[string]string{"If-Match": etag}); rec.Code != 200 {
		t.Fatalf("PUT with an old id: %d %s", rec.Code, rec.Body)
	}
	if got, _ := st.Get(); got.Theme != "tinted" || got.Cursor != "tinted/wedge" {
		t.Errorf("saved as %q, %q", got.Theme, got.Cursor)
	}
}

func TestOwnFavicon(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{Enabled: true, Username: "u", Password: "p"})
	rec := do(h, "GET", "/favicon.ico", nil, nil)
	if rec.Code != 200 || rec.Body.String() != "ico" || rec.Header().Get("Content-Type") != "image/x-icon" {
		t.Fatalf("GET /favicon.ico: %d %q %q", rec.Code, rec.Header().Get("Content-Type"), rec.Body)
	}
}

func TestIconUploadAndServe(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", "x.png")
	fw.Write(pngHeader)
	mw.Close()

	rec := do(h, "POST", "/api/icons", buf.Bytes(), map[string]string{"Content-Type": mw.FormDataContentType()})
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body)
	}
	var out map[string]string
	json.Unmarshal(rec.Body.Bytes(), &out)
	got := do(h, "GET", out["path"], nil, nil)
	if got.Code != 200 || got.Header().Get("Content-Type") != "image/png" || !strings.Contains(got.Header().Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("serve icon: %d %v", got.Code, got.Header())
	}

	buf.Reset()
	mw = multipart.NewWriter(&buf)
	fw, _ = mw.CreateFormFile("file", "x.html")
	fw.Write([]byte("<html><script>alert(1)</script>"))
	mw.Close()
	if rec := do(h, "POST", "/api/icons", buf.Bytes(), map[string]string{"Content-Type": mw.FormDataContentType()}); rec.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("html upload should be rejected: %d", rec.Code)
	}
}

// A compressing reverse proxy (nginx gzip, Cloudflare, Caddy encode) turns the
// strong ETag into W/"…" on the way out. The browser then sends that back.
func TestPutStateAcceptsWeakenedETag(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	get := do(h, "GET", "/api/state", nil, nil)
	etag := get.Header().Get("ETag")
	var st store.State
	json.Unmarshal(get.Body.Bytes(), &st)
	body, _ := json.Marshal(st)

	if rec := do(h, "PUT", "/api/state", body, map[string]string{"If-Match": "W/" + etag}); rec.Code != 200 {
		t.Fatalf("weak etag: %d %s", rec.Code, rec.Body)
	}
}

func TestPointerSetting(t *testing.T) {
	h, st := newTestServer(t, config.Auth{})
	set := func(theme, cursor string) {
		t.Helper()
		s, tag := st.Get()
		s.Theme, s.Cursor = theme, cursor
		body, _ := json.Marshal(s)
		if rec := do(h, "PUT", "/api/state", body, map[string]string{"If-Match": tag}); rec.Code != 200 {
			t.Fatalf("save %q: %d %s", cursor, rec.Code, rec.Body)
		}
	}
	for _, c := range []struct{ theme, cursor, want string }{
		{"demo", "", ""},
		{"demo", "system", ""},
		{"demo", "theme", ""}, // demo recommends none
		{"tinted", "theme", "/themes/tinted/cursors/wedge/"},
		{"demo", "tinted/wedge", "/themes/tinted/cursors/wedge/"}, // any pointer, any theme
		{"demo", "arrow", "/cursors/arrow/"},
		{"demo", "gone", ""}, // saved all the same; the page falls back
		{"demo", "gone/too", ""},
	} {
		set(c.theme, c.cursor)
		if body := do(h, "GET", "/", nil, nil).Body.String(); !strings.Contains(body, `data-cursor="`+c.want+`"`) {
			t.Errorf("theme %q, pointer %q: want %q in %s", c.theme, c.cursor, c.want, body)
		}
	}

	s, tag := st.Get()
	s.Cursor = "../x"
	body, _ := json.Marshal(s)
	if rec := do(h, "PUT", "/api/state", body, map[string]string{"If-Match": tag}); rec.Code != 422 {
		t.Errorf("malformed pointer id: %d", rec.Code)
	}
}

func TestPointerListAndFiles(t *testing.T) {
	h, _ := newTestServer(t, config.Auth{})
	var list []cursorInfo
	json.Unmarshal(do(h, "GET", "/api/cursors", nil, nil).Body.Bytes(), &list)
	if len(list) != 2 || list[0].ID != "arrow" || list[1].Image != "/themes/tinted/cursors/wedge/d.png" {
		t.Fatalf("%+v", list)
	}
	for path, want := range map[string]int{
		"/cursors/arrow/cursor.json":               200,
		"/cursors/arrow/d.png":                     200,
		"/cursors/nope/cursor.json":                404,
		"/themes/tinted/cursors/wedge/cursor.json": 200,
	} {
		if rec := do(h, "GET", path, nil, nil); rec.Code != want {
			t.Errorf("%s: %d", path, rec.Code)
		}
	}
}
