// Package acidup holds the files that are compiled into the binary.
//
// go:embed cannot reach parent directories, so the embed lives at the module
// root and the rest of the program receives these filesystems as plain fs.FS.
package acidup

import (
	"embed"
	"io/fs"
)

//go:embed web third_party themes cursors seed
var files embed.FS

func sub(dir string) fs.FS {
	f, err := fs.Sub(files, dir)
	if err != nil {
		panic(err) // the directory names above are fixed at compile time
	}
	return f
}

// Web is the core front-end: page templates, core CSS/JS, admin page.
func Web() fs.FS { return sub("web") }

// Vendor holds third-party browser libraries (three.js and friends), served at /vendor/.
//
// The directory is not called vendor/: at a module root that name switches
// `go build` into Go-module vendoring mode.
func Vendor() fs.FS { return sub("third_party") }

// Themes holds the built-in themes, one directory per theme.
func Themes() fs.FS { return sub("themes") }

// Cursors holds the built-in pointers that belong to no theme, one directory each.
func Cursors() fs.FS { return sub("cursors") }

// Seed holds the first-run state and the icons it references.
func Seed() fs.FS { return sub("seed") }
