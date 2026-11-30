// Package config loads the deploy-time configuration.
//
// Sources, from lowest to highest priority:
//
//  1. built-in defaults
//  2. config.yaml (path from $ACIDUP_CONFIG, default ./config.yaml; optional)
//  3. a .env file (path from $ACIDUP_ENV_FILE, default: .env next to config.yaml; optional)
//  4. the process environment
//
// A variable set in the real environment beats the same variable in .env, so
// compose `environment:` entries can override a checked-in .env.
//
// This file is written by humans and only read by the service. State edited
// from the admin page lives elsewhere (see internal/store).
package config

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"

	"gopkg.in/yaml.v3"
)

type Config struct {
	Listen  string  `yaml:"listen"`
	DataDir string  `yaml:"data_dir"`
	Auth    Auth    `yaml:"auth"`
	Favicon Favicon `yaml:"favicon"`
}

type Auth struct {
	Enabled bool `yaml:"enabled"`
	// Mode is reserved for future login methods. Only "basic" exists today.
	Mode     string `yaml:"mode"`
	Username string `yaml:"username"`
	Password string `yaml:"password"`
}

type Favicon struct {
	// Fetch lets the server download favicons for links that have no manual icon.
	Fetch bool `yaml:"fetch"`
}

// Environment variable names. Kept in one place so README and code agree.
const (
	EnvConfig   = "ACIDUP_CONFIG"
	EnvEnvFile  = "ACIDUP_ENV_FILE"
	EnvListen   = "ACIDUP_LISTEN"
	EnvDataDir  = "ACIDUP_DATA_DIR"
	EnvAuth     = "ACIDUP_AUTH_ENABLED"
	EnvUsername = "ACIDUP_USERNAME"
	EnvPassword = "ACIDUP_PASSWORD"
)

func Default() Config {
	return Config{
		Listen:  ":8080",
		DataDir: "./data",
		Auth:    Auth{Enabled: false, Mode: "basic"},
		Favicon: Favicon{Fetch: true},
	}
}

// Load resolves every source and validates the result.
func Load() (Config, error) {
	cfg := Default()

	path := envOr(EnvConfig, "config.yaml")
	if err := readYAML(path, &cfg); err != nil {
		return cfg, err
	}

	envFile := envOr(EnvEnvFile, filepath.Join(filepath.Dir(path), ".env"))
	dotenv, err := ReadDotenv(envFile)
	if err != nil {
		return cfg, err
	}
	lookup := func(key string) (string, bool) {
		if v, ok := os.LookupEnv(key); ok {
			return v, true
		}
		v, ok := dotenv[key]
		return v, ok
	}

	if v, ok := lookup(EnvListen); ok {
		cfg.Listen = v
	}
	if v, ok := lookup(EnvDataDir); ok {
		cfg.DataDir = v
	}
	if v, ok := lookup(EnvAuth); ok {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return cfg, fmt.Errorf("%s: %w", EnvAuth, err)
		}
		cfg.Auth.Enabled = b
	}
	if v, ok := lookup(EnvUsername); ok {
		cfg.Auth.Username = v
	}
	if v, ok := lookup(EnvPassword); ok {
		cfg.Auth.Password = v
	}

	return cfg, cfg.validate()
}

func (c Config) validate() error {
	if c.Auth.Mode == "" {
		c.Auth.Mode = "basic"
	}
	if c.Auth.Mode != "basic" {
		return fmt.Errorf("auth.mode %q is not supported (only \"basic\")", c.Auth.Mode)
	}
	if c.Auth.Enabled && (c.Auth.Username == "" || c.Auth.Password == "") {
		return errors.New("auth.enabled is true but username or password is empty; refusing to start")
	}
	return nil
}

func readYAML(path string, cfg *Config) error {
	if err := notADir(path); err != nil {
		return err
	}
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil // no config file: defaults + environment only
	}
	if err != nil {
		return err
	}
	if err := yaml.Unmarshal(raw, cfg); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return nil
}

// notADir catches the classic single-file bind mount mistake: when the host
// file does not exist, Docker creates an empty directory in its place.
func notADir(path string) error {
	if st, err := os.Stat(path); err == nil && st.IsDir() {
		return fmt.Errorf("%s is a directory, not a file. If it is a bind mount, the host file "+
			"probably did not exist, so Docker created a directory: create the file on the host, "+
			"remove that directory, then recreate the container", path)
	}
	return nil
}

func envOr(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}
