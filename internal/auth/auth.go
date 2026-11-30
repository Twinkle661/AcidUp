// Package auth guards the write side of the service.
//
// Reading the start page and GET /api/* is always public. Everything that
// changes state (/admin, PUT/POST/DELETE) goes through an Authenticator.
package auth

import (
	"crypto/sha256"
	"crypto/subtle"
	"net/http"

	"github.com/Twinkle661/acidup/internal/config"
)

// Authenticator is the hook for login methods.
//
// Middleware wraps protected handlers. Routes lets a method mount its own
// endpoints; Basic needs none, a future cookie/session method would add
// /login and /logout here without touching the rest of the server.
type Authenticator interface {
	Middleware(next http.Handler) http.Handler
	Routes(mux *http.ServeMux)
}

func New(cfg config.Auth) Authenticator {
	if !cfg.Enabled {
		return noop{}
	}
	return &basic{user: digest(cfg.Username), pass: digest(cfg.Password)}
}

type noop struct{}

func (noop) Middleware(next http.Handler) http.Handler { return next }
func (noop) Routes(*http.ServeMux)                     {}

type basic struct {
	user, pass [32]byte
}

const realm = `Basic realm="AcidUp admin", charset="UTF-8"`

func (b *basic) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, p, ok := r.BasicAuth()
		if !ok || !b.match(u, p) {
			w.Header().Set("WWW-Authenticate", realm)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (b *basic) Routes(*http.ServeMux) {}

// match compares fixed-length digests in constant time, so neither the content
// nor the length of the credentials leaks through response timing.
func (b *basic) match(user, pass string) bool {
	uh, ph := digest(user), digest(pass)
	okU := subtle.ConstantTimeCompare(uh[:], b.user[:])
	okP := subtle.ConstantTimeCompare(ph[:], b.pass[:])
	return okU&okP == 1
}

func digest(s string) [32]byte { return sha256.Sum256([]byte(s)) }
