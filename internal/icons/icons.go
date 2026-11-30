// Package icons stores uploaded icons and fetched favicons under <data_dir>/icons.
//
//	icons/<sha256>.<ext>        uploaded by hand (content-addressed, never changes)
//	icons/auto/<origin-hash>.<ext>  fetched favicon for one origin (may be refreshed)
package icons

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// MaxBytes bounds both uploads and fetched favicons.
const MaxBytes = 512 << 10

var ErrUnsupported = errors.New("unsupported image type (png, jpeg, gif, webp, ico, svg)")

type Dir struct {
	root string
}

func NewDir(root string) (*Dir, error) {
	if err := os.MkdirAll(filepath.Join(root, "auto"), 0o755); err != nil {
		return nil, err
	}
	return &Dir{root: root}, nil
}

func (d *Dir) Root() string { return d.root }

// SaveUpload stores data under its content hash and returns the public path.
func (d *Dir) SaveUpload(data []byte) (string, error) {
	ext, err := Sniff(data)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	name := hex.EncodeToString(sum[:16]) + ext
	if err := writeFile(filepath.Join(d.root, name), data); err != nil {
		return "", err
	}
	return "/icons/" + name, nil
}

// Sniff returns the file extension for a supported image, judged by content.
func Sniff(data []byte) (string, error) {
	ct := http.DetectContentType(data)
	switch {
	case ct == "image/png":
		return ".png", nil
	case ct == "image/jpeg":
		return ".jpg", nil
	case ct == "image/gif":
		return ".gif", nil
	case ct == "image/webp":
		return ".webp", nil
	case ct == "image/x-icon" || ct == "image/vnd.microsoft.icon":
		return ".ico", nil
	case strings.HasPrefix(ct, "text/xml") || strings.HasPrefix(ct, "text/plain"):
		head := data
		if len(head) > 1024 {
			head = head[:1024]
		}
		if bytes.Contains(bytes.ToLower(head), []byte("<svg")) {
			return ".svg", nil
		}
	}
	return "", ErrUnsupported
}

// ReadLimited reads at most MaxBytes and fails if there is more.
func ReadLimited(r io.Reader) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, MaxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MaxBytes {
		return nil, fmt.Errorf("icon larger than %d KiB", MaxBytes>>10)
	}
	return data, nil
}

func writeFile(path string, data []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// SecureHeaders is applied to every /icons/ response. SVG may contain script;
// inside <img> it never runs, and with this CSP it does not run when the file
// is opened directly either.
func SecureHeaders(h http.Header) {
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
}
