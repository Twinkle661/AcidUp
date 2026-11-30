# syntax=docker/dockerfile:1

FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/acidup ./cmd/acidup \
 && mkdir -p /out/data

# static: no libc needed (CGO off); includes CA certificates for favicon fetching.
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /
COPY --from=build /out/acidup /acidup
# Pre-create the data mount point owned by the nonroot user (uid 65532), so a
# fresh named volume is writable. A bind mount keeps the host's ownership.
COPY --from=build --chown=65532:65532 /out/data /data

# Paths resolve against WORKDIR (/), exactly as they do for `go run` in the
# repo: ./config.yaml, ./.env next to it, ./data. Mount config.yaml and .env
# at /config.yaml and /.env. With no config file: listen :8080, data in /data,
# auth disabled.
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["/acidup", "healthcheck"]
ENTRYPOINT ["/acidup"]
