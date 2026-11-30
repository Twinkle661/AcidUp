package icons

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestIconLinks(t *testing.T) {
	page := []byte(`<head>
<link rel="stylesheet" href="/x.css">
<link rel="icon" href="/static/fav.svg" type="image/svg+xml">
<link href='//cdn.example.com/apple.png' rel='apple-touch-icon'>
<link rel="mask-icon" href="/mask.svg">
<LINK REL=icon HREF=javascript:alert(1)>
</head>`)
	got := iconLinks(page, "https://example.com")
	want := []string{"https://cdn.example.com/apple.png", "https://example.com/static/fav.svg"}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v, want %v", got, want)
		}
	}
}

func TestFetchAndLookup(t *testing.T) {
	png := []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Write([]byte(`<link rel="icon" href="/i.png">`))
		case "/i.png":
			w.Write(png)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	d, _ := NewDir(t.TempDir())
	f := NewFavicons(d)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go f.Run(ctx)

	f.Want(srv.URL + "/some/page")
	deadline := time.Now().Add(3 * time.Second)
	for f.Lookup(srv.URL+"/other") == "" {
		if time.Now().After(deadline) {
			t.Fatal("favicon was not fetched")
		}
		time.Sleep(20 * time.Millisecond)
	}

	// A fresh instance finds the cached file on disk.
	if NewFavicons(d).Lookup(srv.URL) == "" {
		t.Fatal("cache not reloaded from disk")
	}
}

func TestSniff(t *testing.T) {
	if ext, err := Sniff([]byte(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>`)); err != nil || ext != ".svg" {
		t.Fatalf("svg: %q %v", ext, err)
	}
	if _, err := Sniff([]byte("<html>")); err == nil {
		t.Fatal("html must be rejected")
	}
}
