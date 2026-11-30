package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, path, body string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestDefaultsWithoutFiles(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(EnvConfig, filepath.Join(dir, "config.yaml"))
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Auth.Enabled {
		t.Fatal("auth must default to disabled")
	}
	if cfg.Listen != ":8080" || !cfg.Favicon.Fetch {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}
}

func TestPasswordPrecedence(t *testing.T) {
	dir := t.TempDir()
	cfgPath := filepath.Join(dir, "config.yaml")
	t.Setenv(EnvConfig, cfgPath)
	write(t, cfgPath, "auth:\n  enabled: true\n  username: admin\n  password: from-yaml\n")

	cfg, err := Load()
	if err != nil || cfg.Auth.Password != "from-yaml" {
		t.Fatalf("yaml only: %q %v", cfg.Auth.Password, err)
	}

	write(t, filepath.Join(dir, ".env"), "# comment\nexport ACIDUP_PASSWORD=\"from env file\" \n")
	cfg, err = Load()
	if err != nil || cfg.Auth.Password != "from env file" {
		t.Fatalf(".env beats yaml: %q %v", cfg.Auth.Password, err)
	}

	t.Setenv(EnvPassword, "from-environment")
	cfg, err = Load()
	if err != nil || cfg.Auth.Password != "from-environment" {
		t.Fatalf("environment beats .env: %q %v", cfg.Auth.Password, err)
	}
}

func TestEnabledWithoutPasswordRefusesToStart(t *testing.T) {
	dir := t.TempDir()
	cfgPath := filepath.Join(dir, "config.yaml")
	t.Setenv(EnvConfig, cfgPath)
	write(t, cfgPath, "auth:\n  enabled: true\n  username: admin\n")
	if _, err := Load(); err == nil {
		t.Fatal("expected an error")
	}
}

func TestUnknownModeRejected(t *testing.T) {
	dir := t.TempDir()
	cfgPath := filepath.Join(dir, "config.yaml")
	t.Setenv(EnvConfig, cfgPath)
	write(t, cfgPath, "auth:\n  mode: session\n")
	if _, err := Load(); err == nil {
		t.Fatal("expected an error for an unsupported mode")
	}
}

func TestDotenvSyntax(t *testing.T) {
	path := filepath.Join(t.TempDir(), ".env")
	write(t, path, `
A=plain
B = spaced # trailing comment
C="quoted # not a comment \"x\""
D='single $NOEXPAND'
export E=exported
F=
`)
	got, err := ReadDotenv(path)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"A": "plain", "B": "spaced", "C": `quoted # not a comment "x"`,
		"D": "single $NOEXPAND", "E": "exported", "F": "",
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
}

func TestDirectoryInsteadOfFile(t *testing.T) {
	dir := t.TempDir()
	cfgPath := filepath.Join(dir, "config.yaml")
	if err := os.Mkdir(cfgPath, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(EnvConfig, cfgPath)
	_, err := Load()
	if err == nil || !strings.Contains(err.Error(), "is a directory") {
		t.Fatalf("want a clear directory error, got %v", err)
	}
}

func TestDotenvBadLine(t *testing.T) {
	path := filepath.Join(t.TempDir(), ".env")
	write(t, path, "NOEQUALS\n")
	if _, err := ReadDotenv(path); err == nil {
		t.Fatal("expected an error")
	}
}
