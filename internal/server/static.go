package server

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"
)

// Cache policies. The page itself and anything that can change between
// releases is revalidated on every load (cheap: a 304 when unchanged), which
// is what makes edits show up immediately without fighting a proxy cache.
const (
	cacheRevalidate = "no-cache"
	cacheImmutable  = "public, max-age=31536000, immutable" // versioned or content-addressed paths only
	cacheNone       = "no-store"
)

func init() {
	// Not every base image ships a full mime.types; pin the ones the page needs.
	for ext, typ := range map[string]string{
		".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
		".css": "text/css; charset=utf-8", ".json": "application/json",
		".wasm": "application/wasm", ".glb": "model/gltf-binary",
		".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon",
		".ttf": "font/ttf", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
	} {
		_ = mime.AddExtensionType(ext, typ)
	}
}

// etagCache remembers content hashes of files that cannot change while the
// process runs (embedded files), so each is hashed once.
type etagCache struct{ m sync.Map }

// serveFile writes name from fsys with an ETag and the given Cache-Control.
// http.ServeContent answers If-None-Match / Range for us.
func serveFile(w http.ResponseWriter, r *http.Request, fsys fs.FS, name, cacheControl string, cache *etagCache, cacheKey string) {
	name = path.Clean(strings.TrimPrefix(name, "/"))
	if !fs.ValidPath(name) || name == "." {
		http.NotFound(w, r)
		return
	}
	f, err := fsys.Open(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || st.IsDir() {
		http.NotFound(w, r)
		return
	}
	data, err := io.ReadAll(f)
	if err != nil {
		http.Error(w, "read error", http.StatusInternalServerError)
		return
	}

	var etag string
	if cache != nil {
		if v, ok := cache.m.Load(cacheKey); ok {
			etag = v.(string)
		} else {
			sum := sha256.Sum256(data)
			etag = `"` + hex.EncodeToString(sum[:8]) + `"`
			cache.m.Store(cacheKey, etag)
		}
	} else {
		// Files on disk can change: derive the tag from size + mtime instead.
		etag = fmt.Sprintf(`"%x-%x"`, st.Size(), st.ModTime().UnixNano())
	}

	h := w.Header()
	h.Set("ETag", etag)
	h.Set("Cache-Control", cacheControl)
	if ct := mime.TypeByExtension(path.Ext(name)); ct != "" {
		h.Set("Content-Type", ct)
	}
	http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
}
