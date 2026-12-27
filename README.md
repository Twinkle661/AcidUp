# AcidUp

A self-hosted start page: your links in a dock, on top of a WebGL background.

[![Acid Vending: a chrome statue among red light tubes, seen through a rainy pane with a vending machine's screen on it](docs/acid-vending.webp)](https://twinkle661.github.io/AcidUp/?preview=acid-vending)

| [![Acid Citrus: printed citrus slices on yellow, above a vending machine with a bottle for each link](docs/acid-citrus.webp)](https://twinkle661.github.io/AcidUp/?preview=acid-citrus) | [![pH 7.4: a swim ring in an empty pool hall, a giant stone face at the windows, links floating on the water](docs/ph74.webp)](https://twinkle661.github.io/AcidUp/?preview=ph74) |
|:--:|:--:|
| Acid Citrus | pH 7.4 |

[![Acid Chrome: a cloaked figure in liquid chrome, melting into a pool, beside a chrome eclipse with the links hanging inside it](docs/acid-chrome.webp)](https://twinkle661.github.io/AcidUp/?preview=acid-chrome)

**[Live demo](https://twinkle661.github.io/AcidUp/)** · [editor](https://twinkle661.github.io/AcidUp/admin/)

It ships as one Go binary with everything embedded (page, three.js, fonts,
the built-in themes), so it works fully offline. Links, page copy and the
active theme and pointer are edited in the browser at `/admin`.

Five themes are built in; click a picture to try one:

- **Acid Citrus**, the default: printed fruit above a soda machine.
- **[Acid Slime](https://twinkle661.github.io/AcidUp/?preview=acid-slime)**: a
  neon tunnel above scrolling rows of links.
- **pH 7.4**: an empty swimming pool with the links floating on it.
- **Acid Vending**: a chrome David behind a pane of glass in light rain, with a
  vending machine's screen on it.
- **Acid Chrome**: a cloaked figure melting into liquid chrome, beside an eclipse
  with the links hanging inside it like an earring.

Acid Chrome, Acid Vending and pH 7.4 are the heaviest to draw.

The mouse pointer is a separate choice, and starts as your own. Two animated
ones are built in: **Liquid Chrome**, for any theme, and **Citrus Slice**, which
comes with Acid Citrus.

To make your own theme or pointer, see [THEMING.md](THEMING.md).

## Use it without hosting

The [live demo](https://twinkle661.github.io/AcidUp/) is the real page and
editor without the service behind them, and you can keep it as your start page.
Your edits are saved in your browser: there is no account and no sync, and
clearing the site's data deletes them. For a backup, copy everything under
*Text* in the [editor](https://twinkle661.github.io/AcidUp/admin/). The same
text can be pasted into a self-hosted copy later, once you remove any `icon=…`
that does not start with `http`; upload those icons again there.

To try the real thing with throwaway data, which is gone when you stop it:

```sh
docker run --rm -p 127.0.0.1:8080:8080 ghcr.io/twinkle661/acidup
# → http://localhost:8080   editor: http://localhost:8080/admin
```

## Install

Copy [`compose.example.yaml`](compose.example.yaml) to `compose.yaml`, then:

```sh
docker compose up -d
```

That is all it needs. The defaults have auth off, so read [Auth](#auth) before
making it reachable by anyone else.

To upgrade: `docker compose pull && docker compose up -d`.

### Image

`ghcr.io/twinkle661/acidup`, for `linux/amd64` and `linux/arm64`.

| tag | what it is |
|-----|------------|
| `latest` | the current `main` |
| `sha-<commit>` | one exact commit, to pin or roll back to |

Every push to `main` publishes both. There are no version numbers.

### From source

```sh
go run ./cmd/acidup              # writes data to ./data
docker build -t acidup .         # or `build: .` in compose.yaml
```

### First start

On first start, with no `state.json` yet, the service writes the built-in
seed (`seed/`).

## Configuration

`config.yaml` is the deploy config, written by hand and only read by the
service. See [`config.example.yaml`](config.example.yaml). Each value can also
be set from the environment:

| yaml | env | default |
|------|-----|---------|
| `listen` | `ACIDUP_LISTEN` | `:8080` |
| `data_dir` | `ACIDUP_DATA_DIR` | `./data` (`/data` in the image) |
| `auth.enabled` | `ACIDUP_AUTH_ENABLED` | `false` |
| `auth.username` | `ACIDUP_USERNAME` | |
| `auth.password` | `ACIDUP_PASSWORD` | |
| `favicon.fetch` | | `true` |

Priority: **environment > `.env` > `config.yaml` > defaults.** The `.env`
file is read from next to `config.yaml`, or from `$ACIDUP_ENV_FILE`. It
supports `KEY=value`, `export`, quotes and comments, but not `${VAR}`
expansion. `$ACIDUP_CONFIG` sets the config path (default `./config.yaml`; in
the image the working directory is `/`, so mount it at `/config.yaml`).

### Auth

HTTP Basic, off by default. When on, it protects `/admin` and every write
(`PUT`/`POST`). The page and `GET /api/*` stay public. Use it behind HTTPS
(Cloudflare Tunnel, a reverse proxy). Basic credentials are sent with every
request. The service refuses to start if auth is enabled without a username
and password.

Login methods plug in through `internal/auth.Authenticator`. `auth.mode` is
reserved for a future cookie/session method.

> ⚠️ With `favicon.fetch` on, the server requests the URLs in your links. If
> auth is off **and** the service is reachable from the internet, anyone can
> make it fetch arbitrary URLs. Keep auth on in that case, or turn fetching off.

## Editing

`/admin` has two modes over the same data:

- **Groups** (default): pick a group, paste an address to add a link to it,
  select a link to edit it, drag to reorder or move between groups.
- **Text**: everything as plain text, for bulk edits. Mistakes are listed by
  line and block saving. This format exists only in the browser; the service
  still stores `state.json`. Not offered on phone-width screens.

The theme page previews a theme by loading `/?preview=<theme id>`, which renders
the start page in that theme without saving anything. The editor tints itself
with the active theme's two `colors` (see [THEMING.md](THEMING.md)).

## Data directory

```
data/
├── state.json      links, page copy, active theme and pointer (written atomically by the service)
├── icons/          uploaded icons (content-addressed) + auto/ fetched favicons
├── themes/         optional: your own themes (see THEMING.md)
└── cursors/        optional: your own mouse pointers (see THEMING.md)
```

It is all plain files, so back it up with restic or similar. The image runs as
`1000:100` by default, so a bind-mounted `./data` owned by that user just works;
for another owner set `user: "<uid>:<gid>"` in compose.

## Icons

Each link's icon is chosen in this order:

1. The icon set in `/admin`: an uploaded file or an image URL.
2. A favicon the server fetched and cached (`apple-touch-icon`, then `<link rel=icon>`, then `/favicon.ico`).
3. Nothing.

Because the server does the fetching, favicons work for hosts on your LAN that
public favicon services cannot reach.

## Caching

The page, `/core/` and themes are served with `Cache-Control: no-cache` plus
an ETag. The browser revalidates on every load (a cheap 304), so edits and
upgrades show up on the next refresh. Paths that never change, `/vendor/<lib>@<version>/`
and uploaded icons, are cached as immutable. API responses use `no-store`.

## Development

```sh
go test ./...
go run ./cmd/acidup            # http://localhost:8080
scripts/vendor-three.sh        # re-vendor three.js (needs npm)
go run ./scripts/demo -out _site   # the static demo, for a web server's root
```

Layout: `cmd/acidup` (entry point), `internal/{config,store,auth,icons,themes,cursors,server}`,
`web/` (core page and admin), `themes/` (built-in themes), `cursors/` (pointers for any theme), `third_party/`
(browser libraries, served at `/vendor/`), `seed/`.

## Licences

AcidUp is [MIT](LICENSE). It includes third-party work under its own terms, and
each licence is next to the files:

| what | licence |
|------|---------|
| [three.js](https://threejs.org) | MIT |
| [Draco](https://github.com/google/draco) decoder | Apache 2.0 |
| Fonts: Familjen Grotesk, Sora, Zen Dots, [DSEG](https://github.com/keshikan/DSEG), Dela Gothic One, Zen Kaku Gothic New, Zen Maru Gothic, DM Mono, Tektur, DotGothic16, Grenze Gotisch, Chakra Petch, Reggae One | SIL OFL 1.1 |
| [Head of Michelangelo's David](https://www.myminifactory.com/object/3d-print-head-of-michelangelo-s-david-52645), scanned from the cast at SMK, the National Gallery of Denmark (simplified and compressed; pH 7.4 uses pictures rendered from it) | [CC0](https://artsandculture.google.com/story/statens-museum-for-kunst-scan-the-world/rwUhtTot74dGvg) |
| David with the Head of Goliath, after Donatello, scanned from the cast at SMK, the National Gallery of Denmark (simplified and adapted) | [Public Domain Mark](https://creativecommons.org/publicdomain/mark/1.0/) |
| [The Night](https://www.myminifactory.com/object/3d-print-the-night-101773) by Harald Sörensen-Ringi, scanned at the Nationalmuseum, Stockholm (cropped, reshaped and compressed) | Creative Commons, public domain |

The logos in the sample links belong to their owners and only identify those
services.
