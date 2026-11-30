package icons

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Favicons fetches and caches one favicon per origin, in the background.
//
// Note: it requests whatever URLs are in the state. With auth disabled and the
// service exposed publicly, anyone could make the server fetch arbitrary URLs.
type Favicons struct {
	dir    string
	client *http.Client
	queue  chan string

	mu      sync.Mutex
	known   map[string]string    // origin -> file name in dir
	failed  map[string]time.Time // origin -> when it last failed
	pending map[string]bool
}

const retryAfter = 6 * time.Hour

func NewFavicons(d *Dir) *Favicons {
	f := &Favicons{
		dir:     filepath.Join(d.root, "auto"),
		client:  &http.Client{Timeout: 8 * time.Second},
		queue:   make(chan string, 256),
		known:   map[string]string{},
		failed:  map[string]time.Time{},
		pending: map[string]bool{},
	}
	if entries, err := os.ReadDir(f.dir); err == nil {
		for _, e := range entries {
			if base, _, ok := strings.Cut(e.Name(), "."); ok && !strings.HasSuffix(e.Name(), ".tmp") {
				f.known[base] = e.Name()
			}
		}
	}
	return f
}

// Run processes the queue until ctx is cancelled.
func (f *Favicons) Run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case origin := <-f.queue:
			err := f.fetch(ctx, origin)
			f.mu.Lock()
			delete(f.pending, origin)
			if err != nil {
				f.failed[origin] = time.Now()
				slog.Info("favicon not found", "origin", origin, "err", err)
			}
			f.mu.Unlock()
		}
	}
}

// Lookup returns the public path of the cached favicon for a link URL, or "".
func (f *Favicons) Lookup(linkURL string) string {
	origin, ok := originOf(linkURL)
	if !ok {
		return ""
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if name, ok := f.known[key(origin)]; ok {
		return "/icons/auto/" + name
	}
	return ""
}

// Want queues a fetch unless the origin is cached, queued, or recently failed.
func (f *Favicons) Want(linkURL string) {
	origin, ok := originOf(linkURL)
	if !ok {
		return
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, ok := f.known[key(origin)]; ok || f.pending[origin] {
		return
	}
	if t, ok := f.failed[origin]; ok && time.Since(t) < retryAfter {
		return
	}
	select {
	case f.queue <- origin:
		f.pending[origin] = true
	default: // queue full; the next save will ask again
	}
}

func (f *Favicons) fetch(ctx context.Context, origin string) error {
	var candidates []string
	if page, err := f.get(ctx, origin+"/"); err == nil {
		candidates = iconLinks(page, origin)
	}
	candidates = append(candidates, origin+"/favicon.ico")

	var lastErr error
	for _, c := range candidates {
		data, err := f.get(ctx, c)
		if err != nil {
			lastErr = err
			continue
		}
		ext, err := Sniff(data)
		if err != nil {
			lastErr = err
			continue
		}
		name := key(origin) + ext
		if err := writeFile(filepath.Join(f.dir, name), data); err != nil {
			return err
		}
		f.mu.Lock()
		f.known[key(origin)] = name
		f.mu.Unlock()
		return nil
	}
	if lastErr == nil {
		lastErr = errors.New("no candidates")
	}
	return lastErr
}

func (f *Favicons) get(ctx context.Context, u string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "AcidUp favicon fetcher")
	resp, err := f.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: HTTP %d", u, resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MaxBytes {
		return nil, fmt.Errorf("%s: too large", u)
	}
	return data, nil
}

var (
	linkTag = regexp.MustCompile(`(?is)<link\b[^>]*>`)
	attr    = regexp.MustCompile(`(?is)\b(rel|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))`)
)

// iconLinks extracts <link rel="...icon..." href="..."> targets, resolved
// against origin, best guesses first. A regexp is enough for this; pulling in
// an HTML parser for it is not worth the dependency.
func iconLinks(page []byte, origin string) []string {
	base, _ := url.Parse(origin + "/")
	var apple, other []string
	for _, tag := range linkTag.FindAll(page, -1) {
		var rel, href string
		for _, m := range attr.FindAllSubmatch(tag, -1) {
			v := string(m[2]) + string(m[3]) + string(m[4])
			switch strings.ToLower(string(m[1])) {
			case "rel":
				rel = strings.ToLower(v)
			case "href":
				href = v
			}
		}
		if href == "" || !strings.Contains(rel, "icon") || strings.Contains(rel, "mask-icon") {
			continue
		}
		ref, err := url.Parse(strings.TrimSpace(href))
		if err != nil {
			continue
		}
		abs := base.ResolveReference(ref)
		if abs.Scheme != "http" && abs.Scheme != "https" {
			continue
		}
		if strings.Contains(rel, "apple-touch-icon") {
			apple = append(apple, abs.String())
		} else {
			other = append(other, abs.String())
		}
	}
	// apple-touch-icon is usually a larger, opaque PNG: better for a 24px tile than a 16px ico.
	return append(apple, other...)
}

func originOf(raw string) (string, bool) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", false
	}
	return u.Scheme + "://" + u.Host, true
}

func key(origin string) string {
	sum := sha256.Sum256([]byte(origin))
	return hex.EncodeToString(sum[:12])
}
