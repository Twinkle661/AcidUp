// Command acidup serves the Acyd start page.
//
//	acidup [serve]                         run the server (default)
//	acidup healthcheck                     exit 0 if the local server answers /healthz
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/Twinkle661/acidup"
	"github.com/Twinkle661/acidup/internal/auth"
	"github.com/Twinkle661/acidup/internal/config"
	"github.com/Twinkle661/acidup/internal/cursors"
	"github.com/Twinkle661/acidup/internal/icons"
	"github.com/Twinkle661/acidup/internal/server"
	"github.com/Twinkle661/acidup/internal/store"
	"github.com/Twinkle661/acidup/internal/themes"
)

func main() {
	cmd, args := "serve", os.Args[1:]
	if len(args) > 0 && args[0][0] != '-' {
		cmd, args = args[0], args[1:]
	}

	var err error
	switch cmd {
	case "serve":
		err = serve()
	case "healthcheck":
		err = healthcheck()
	default:
		err = fmt.Errorf("unknown command %q (serve, healthcheck)", cmd)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "acidup:", err)
		os.Exit(1)
	}
}

func serve() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	iconDir, err := icons.NewDir(filepath.Join(cfg.DataDir, "icons"))
	if err != nil {
		return err
	}
	st, err := store.Open(filepath.Join(cfg.DataDir, "state.json"), func() (store.State, error) {
		slog.Info("no state.json yet; writing the built-in seed", "data_dir", cfg.DataDir)
		return loadSeed(iconDir)
	})
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var fav *icons.Favicons
	if cfg.Favicon.Fetch {
		fav = icons.NewFavicons(iconDir)
		go fav.Run(ctx)
		current, _ := st.Get()
		server.QueueFavicons(fav, current)
	}

	themeReg := themes.NewRegistry(acidup.Themes(), filepath.Join(cfg.DataDir, "themes"))
	h, err := server.New(server.Deps{
		Web:      acidup.Web(),
		Vendor:   acidup.Vendor(),
		Store:    st,
		Themes:   themeReg,
		Cursors:  cursors.NewRegistry(acidup.Cursors(), filepath.Join(cfg.DataDir, "cursors"), themeReg),
		Icons:    iconDir,
		Favicons: fav,
		Auth:     auth.New(cfg.Auth),
	})
	if err != nil {
		return err
	}

	srv := &http.Server{Addr: cfg.Listen, Handler: h, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		srv.Shutdown(shutdown)
	}()

	slog.Info("listening", "addr", cfg.Listen, "auth", cfg.Auth.Enabled, "favicon_fetch", cfg.Favicon.Fetch)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func healthcheck() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	_, port, err := splitPort(cfg.Listen)
	if err != nil {
		return err
	}
	client := http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		return err
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("healthz: HTTP %d", resp.StatusCode)
	}
	return nil
}
