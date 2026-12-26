# Writing a theme

A theme changes how the start page **looks**: the background and the skin.
The **layout** (the markup and the ticker dock) belongs to the core and is the
same for every theme. The **content** (links, page copy) lives in `state.json`
and is edited at `/admin`.

```
themes/<id>/
├── theme.json      manifest
├── background.js   optional: WebGL / canvas background
├── theme.css       skin
└── assets/         anything the theme loads (fonts, models, textures)
```

`<id>` is the directory name: lowercase letters, digits, `-`, `_`.
Built-in themes live in `themes/` in this repo. Your own go in
`<data_dir>/themes/<id>/`. A theme there with the same id as a built-in one
replaces it. New theme directories show up in `/admin` without a restart.

## theme.json

```json
{
  "name": "Acid Slime",
  "background": "background.js",
  "styles": ["theme.css", "glitch.css"],
  "layout": "ticker",
  "colors": ["#05d9e8", "#ff2d95"],
  "params": {}
}
```

| field        | meaning |
|--------------|---------|
| `name`       | Shown in the admin theme menu. |
| `background` | Optional. A JS module, relative to the theme directory. |
| `styles`     | Stylesheets, relative to the theme directory, loaded after `core.css` in this order. |
| `layout`     | Reserved. Only `"ticker"` exists; any other value makes the theme invalid. |
| `colors`     | Optional. The theme's two main colours as `"#rrggbb"`. `/admin` tints itself with them; see below. |
| `params`     | Any JSON. Passed to `mount()` only. It is not exposed to CSS. |

### `colors`

`/admin` never loads theme CSS, so it keeps working whatever a theme does. It
only borrows these two colours: the first for surfaces, selection and buttons,
the second for headings. It takes the hue and a capped amount of saturation,
and sets lightness itself, so any pair stays readable in light and dark mode.
Without `colors` (or with a malformed value) the editor is grey.

They are not passed to your CSS or to `mount()`. If you change the theme's
palette, change them here too.

To check a theme without switching to it, open `/?preview=<id>`. The theme
page in `/admin` shows the same thing.

## Background: `mount(canvas, ctx)`

```js
export function mount(canvas, { params, baseUrl }) {
  // draw into canvas (#scene, full-screen, behind everything)
}
```

- `params` is `theme.json`'s `params`.
- `baseUrl` is the theme directory URL, ending in `/`. Load assets with
  `new URL('assets/model.glb', baseUrl)`.
- `mount` may be `async`. If it throws, the page adds the `no-background`
  class to `<html>` and carries on without a background.
- There is no `unmount`. Switching theme reloads the page.

The import map resolves `three` and `three/addons/…` to the vendored
three.js 0.166.1. Only the addons listed in `scripts/vendor-three.sh` are
vendored. For anything else, add it there, or import a full URL (CDN) from
your theme. That works, but the page then needs the network.

## Skin

### Level 1: custom properties

Set these in `:root` to restyle without touching any selector. Defaults and
the full list are at the top of `web/core/core.css`.

| group     | properties |
|-----------|------------|
| type      | `--font-display` `--font-body` `--font-digits` `--text-2xs` … `--text-2xl` |
| spacing   | `--space-1` … `--space-16` `--transition-interactive` |
| colour    | `--color-bg` `--color-text` `--color-text-muted` `--color-text-faint` `--color-primary` `--color-primary-hover` `--color-secondary` `--color-purple` |
| surfaces  | `--glass-fill` `--glass-fill-strong` `--glass-shadow` `--dock-bg` `--radius-tile` `--radius-icon` |
| geometry  | `--tile-width` `--tile-height` `--dock-height` |

### Level 2: class names (the contract)

These class names are stable. Restyle them freely, but leave layout
properties (display, grid, position, sizes) to `core.css` unless you mean to
change the layout.

| selector | element |
|----------|---------|
| `#scene` | background canvas |
| `.grain` `.vignette` `.scan` | three full-screen decorative overlays (empty in core) |
| `.shell` | foreground grid |
| `.top-info` `.top-row` `.brand` `.brand-jp` `.brand-en` | header / brand. `.brand` is an `<a>` to `/admin` |
| `.hero-copy` `.eyebrow` `h1` `.top-meta` | hero copy |
| `.dock` `.dock-head` `.dock-heading` `.dock-title` | link dock |
| `.filters` `.filter-btn` `.filter-btn.is-active` | category tabs |
| `.ticker-wrap` `.ticker` `.ticker-a` `.ticker-b` | ticker rows |
| `.link-tile` `.tile-icon-frame` `.tile-icon` `.tile-copy` `.tile-name` `.tile-domain` `.tile-arrow` | one link |
| `html.no-background` | set when the background failed |
| `html[data-theme="<id>"]` | the active theme id |

`.brand`, `.filter-btn` and `.link-tile` shrink slightly while pressed. Core
does this with the `scale` property, so your own `transform` still applies.
Style `:active` to add to it, after your `:hover` rules, or set `scale: none`
to turn it off. If you set `transition` on these, include `scale`, or it snaps.
While pressed, core uses `.brand::after`, `.filter-btn::before` and
`.link-tile::after` to keep the hit area full size, so decorate the other
pseudo-element.

Phone layout switches at `max-width: 640px`. Tile widths are measured by the
dock script at runtime, so changing `--tile-width` or padding is safe.
