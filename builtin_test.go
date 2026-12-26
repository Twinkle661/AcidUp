package acidup

import (
	"io/fs"
	"testing"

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
