# syntax=docker/dockerfile:1

# Builds on the host platform and cross-compiles, so multi-arch needs no emulation.
FROM --platform=$BUILDPLATFORM golang:1.24-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/acidup ./cmd/acidup \
 && mkdir -p /out/data

# static: no libc needed (CGO off); includes CA certificates for favicon fetching.
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /
COPY --from=build /out/acidup /acidup
# Runs as 1000:100 (the usual first user / "users" group, as with linuxserver
# PUID/PGID), so a bind-mounted ./data owned by you is writable as is. Override
# with `user:` in compose. The binary is static, so any uid works.
# /data is pre-created with the same owner so a fresh named volume is writable too.
COPY --from=build --chown=1000:100 /out/data /data
USER 1000:100

# Paths resolve against WORKDIR (/), exactly as they do for `go run` in the
# repo: ./config.yaml, ./.env next to it, ./data. Mount config.yaml and .env
# at /config.yaml and /.env. With no config file: listen :8080, data in /data,
# auth disabled.
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["/acidup", "healthcheck"]
ENTRYPOINT ["/acidup"]
