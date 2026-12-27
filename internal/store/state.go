// Package store owns state.json: everything the admin page can change.
package store

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

const SchemaVersion = 1

type State struct {
	Version int    `json:"version"`
	Theme   string `json:"theme"`
	// Cursor is "system", "theme" (the one the theme recommends) or a pointer's
	// id. Files from before it existed have none, which means "system".
	Cursor  string  `json:"cursor,omitempty"`
	Content Content `json:"content"`
	Groups  []Group `json:"groups"`
}

// Content is the page copy that used to be hard-coded in the HTML.
type Content struct {
	PageTitle string `json:"pageTitle"`
	BrandJP   string `json:"brandJp"`
	BrandEN   string `json:"brandEn"`
	Eyebrow   string `json:"eyebrow"`
	Title     string `json:"title"`
	Meta      string `json:"meta"`
	DockTitle string `json:"dockTitle"`
}

type Group struct {
	Name  string `json:"name"`
	Links []Link `json:"links"`
}

type Link struct {
	Name string `json:"name"`
	URL  string `json:"url"`
	// Icon is the manual icon: "" (none), "/icons/<file>" (uploaded) or an http(s) URL.
	Icon string `json:"icon,omitempty"`
	// IconURL is computed on read (manual icon, else fetched favicon). Never stored.
	IconURL string `json:"iconUrl,omitempty"`
}

// Validate checks a state submitted by a client. It also strips computed fields.
// validCursor must only judge the form of the setting: a pointer whose files are
// gone must not block saving links.
func (s *State) Validate(themeExists, validCursor func(string) bool) error {
	if s.Version == 0 {
		s.Version = SchemaVersion
	}
	if s.Version != SchemaVersion {
		return fmt.Errorf("unsupported state version %d", s.Version)
	}
	if !themeExists(s.Theme) {
		return fmt.Errorf("unknown theme %q", s.Theme)
	}
	if !validCursor(s.Cursor) {
		return fmt.Errorf("bad pointer id %q", s.Cursor)
	}
	seen := map[string]bool{}
	for gi := range s.Groups {
		g := &s.Groups[gi]
		g.Name = strings.TrimSpace(g.Name)
		if g.Name == "" {
			return fmt.Errorf("group %d: name is empty", gi+1)
		}
		if seen[g.Name] {
			return fmt.Errorf("group %q appears twice", g.Name)
		}
		seen[g.Name] = true
		for li := range g.Links {
			l := &g.Links[li]
			l.IconURL = ""
			l.Name = strings.TrimSpace(l.Name)
			l.URL = strings.TrimSpace(l.URL)
			l.Icon = strings.TrimSpace(l.Icon)
			if l.Name == "" {
				return fmt.Errorf("%s / link %d: name is empty", g.Name, li+1)
			}
			if err := checkHTTPURL(l.URL); err != nil {
				return fmt.Errorf("%s / %s: url: %w", g.Name, l.Name, err)
			}
			if err := checkIcon(l.Icon); err != nil {
				return fmt.Errorf("%s / %s: icon: %w", g.Name, l.Name, err)
			}
		}
	}
	return nil
}

// Links must be http(s). This also keeps javascript: URLs out of the page.
func checkHTTPURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return err
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return errors.New("must start with http:// or https://")
	}
	if u.Host == "" {
		return errors.New("missing host")
	}
	return nil
}

func checkIcon(icon string) error {
	switch {
	case icon == "":
		return nil
	case strings.HasPrefix(icon, "/icons/"):
		name := strings.TrimPrefix(icon, "/icons/")
		if name == "" || strings.Contains(name, "/") || strings.Contains(name, "..") {
			return errors.New("bad uploaded icon path")
		}
		return nil
	default:
		return checkHTTPURL(icon)
	}
}
