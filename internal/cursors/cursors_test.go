package cursors

import (
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"

	"github.com/Twinkle661/acidup/internal/themes"
)

const good = `{"name":"%s","states":{"default":{"image":"d.png"}}}`

func file(s string) *fstest.MapFile { return &fstest.MapFile{Data: []byte(s)} }

func TestBothSourcesAndOverride(t *testing.T) {
	dir := t.TempDir()
	mine := filepath.Join(dir, "cursors", "arrow")
	if err := os.MkdirAll(mine, 0o755); err != nil {
		t.Fatal(err)
	}
	os.WriteFile(filepath.Join(mine, "cursor.json"), []byte(`{"name":"Mine","states":{"default":{"image":"d.png"}}}`), 0o644)

	reg := NewRegistry(
		fstest.MapFS{"arrow/cursor.json": file(good), "system/cursor.json": file(good)},
		filepath.Join(dir, "cursors"),
		themes.NewRegistry(fstest.MapFS{"t/theme.json": file(`{}`), "t/cursors/arrow/cursor.json": file(good)}, ""),
	)
	list := reg.List()
	if len(list) != 2 || list[0].ID != "arrow" || list[1].ID != "t/arrow" {
		t.Fatalf("want arrow and t/arrow, without the reserved name: %+v", list)
	}
	if list[0].Manifest.Name != "Mine" || list[0].Builtin {
		t.Errorf("data_dir should replace the built-in one: %+v", list[0])
	}
}

func TestBrokenManifestsAreSkipped(t *testing.T) {
	for name, manifest := range map[string]string{
		"no default":     `{"states":{"link":{"image":"d.png"}}}`,
		"path escape":    `{"states":{"default":{"image":"../d.png"}}}`,
		"hotspot":        `{"states":{"default":{"image":"d.png","hotspot":[32,0]}}}`,
		"no loop length": `{"states":{"default":{"image":"d.png","frames":4}}}`,
		"bad link state": `{"states":{"default":{"image":"d.png"},"link":{}}}`,
	} {
		reg := NewRegistry(fstest.MapFS{"x/cursor.json": file(manifest)}, "", themes.NewRegistry(fstest.MapFS{}, ""))
		if got := reg.List(); len(got) != 0 {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestValidSetting(t *testing.T) {
	for s, want := range map[string]bool{
		"": true, "system": true, "theme": true, "liquid-chrome": true, "citrus-press/citrus-slice": true,
		"../x": false, "a/b/c": false, "a/": false, "/a": false, "A": false,
	} {
		if ValidSetting(s) != want {
			t.Errorf("%q: want %v", s, want)
		}
	}
}
