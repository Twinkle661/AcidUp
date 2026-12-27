package acidup

import (
	"image/png"
	"io/fs"
	"testing"

	"github.com/Twinkle661/acidup/internal/cursors"
	"github.com/Twinkle661/acidup/internal/themes"
)

// A broken built-in theme is only skipped with a warning, so catch it here:
// the manifest must load and every file it names must exist.
func TestBuiltinThemesAreComplete(t *testing.T) {
	dirs, err := fs.ReadDir(Themes(), ".")
	if err != nil {
		t.Fatal(err)
	}
	reg := themes.NewRegistry(Themes(), "")
	for _, d := range dirs {
		theme, ok := reg.Get(d.Name())
		if !ok {
			t.Errorf("%s: theme.json does not load", d.Name())
			continue
		}
		for _, name := range append([]string{theme.Manifest.Background, theme.Manifest.Dock}, theme.Manifest.Styles...) {
			if name == "" {
				continue
			}
			if _, err := fs.Stat(theme.FS, name); err != nil {
				t.Errorf("%s: %v", d.Name(), err)
			}
		}
	}
}

// Same for pointers, wherever they live. Each image must be a strip of square
// frames, and a theme must recommend a pointer that exists.
func TestBuiltinPointersAreComplete(t *testing.T) {
	themeReg := themes.NewRegistry(Themes(), "")
	reg := cursors.NewRegistry(Cursors(), "", themeReg)

	want := 0
	for _, pattern := range []string{"cursors/*/cursor.json", "themes/*/cursors/*/cursor.json"} {
		found, err := fs.Glob(files, pattern)
		if err != nil {
			t.Fatal(err)
		}
		want += len(found)
	}
	list := reg.List()
	if len(list) != want || want == 0 {
		t.Errorf("%d of %d pointers load", len(list), want)
	}

	for _, c := range list {
		for name, state := range c.Manifest.States.Each() {
			f, err := c.FS.Open(state.Image)
			if err != nil {
				t.Errorf("%s %s: %v", c.ID, name, err)
				continue
			}
			img, err := png.DecodeConfig(f)
			f.Close()
			if err != nil {
				t.Errorf("%s %s: %v", c.ID, name, err)
			} else if img.Width != img.Height*max(state.Frames, 1) {
				t.Errorf("%s %s: %d×%d is not %d square frames", c.ID, name, img.Width, img.Height, state.Frames)
			}
		}
	}
	for _, theme := range themeReg.List() {
		if id := theme.Manifest.Cursor; id != "" {
			if _, ok := reg.Get(id); !ok {
				t.Errorf("%s recommends a pointer that does not exist: %s", theme.ID, id)
			}
		}
	}
}

// An old id must lead to a theme that exists.
func TestRenamedThemesExist(t *testing.T) {
	reg := themes.NewRegistry(Themes(), "")
	for old, now := range themes.Renamed {
		if !reg.Exists(now) {
			t.Errorf("%s was renamed to %s, which does not exist", old, now)
		}
	}
}
