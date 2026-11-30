# syntax=docker/dockerfile:1

FROM golang:1.24-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/acidup ./cmd/acidup \
 && mkdir -p /out/data /out/config

# static: no libc needed (CGO off); includes CA certificates for favicon fetching.
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /
COPY --from=build /out/acidup /acidup
# Pre-create mount points owned by the nonroot user (uid 65532), so a fresh
# named volume is writable. A bind mount keeps the host's ownership instead.
COPY --from=build --chown=65532:65532 /out/data /data
COPY --from=build --chown=65532:65532 /out/config /config

# config.yaml and an optional .env are read from /config. Defaults without a
# config file: listen :8080, data in /data (WORKDIR is /), auth disabled.
ENV ACIDUP_CONFIG=/config/config.yaml
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["/acidup", "healthcheck"]
ENTRYPOINT ["/acidup"]
