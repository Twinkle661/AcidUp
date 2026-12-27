# Writing a theme

A theme decides how the start page **looks and how its dock works**: the
background, the skin and the dock. Core owns the page around them: the hero, the
dock's title and tabs row, and loading the links. The **content** (links, page
copy) lives in `state.json` and is edited at `/admin`.

```
themes/<id>/
├── theme.json      manifest
├── background.js   optional: WebGL / canvas background
├── dock.js         optional: the dock
├── theme.css       skin
├── cursors/        optional: mouse pointers that come with the theme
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
  "dock": "dock.js",
  "styles": ["dock.css", "theme.css", "glitch.css"],
  "colors": ["#05d9e8", "#ff2d95"],
  "params": {}
}
```

| field        | meaning |
|--------------|---------|
| `name`       | Shown in the admin theme menu. |
| `background` | Optional. A JS module, relative to the theme directory. |
| `styles`     | Stylesheets, relative to the theme directory, loaded after `core.css` in this order. |
| `dock`       | Optional. A JS module, relative to the theme directory. Without it the page shows a plain grid of links. |
| `colors`     | Optional. The theme's two main colours as `"#rrggbb"`. `/admin` tints itself with them; see below. |
| `cursor`     | Optional. The id of the mouse pointer the theme recommends; see [Pointers](#pointers). |
| `params`     | Any JSON. Passed to both `mount()` functions only. It is not exposed to CSS. |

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
- Keep each frame short. The dock is animated on the same page, so a shader that
  holds the GPU for long makes it stutter, even at a low frame rate. A slow one
  can be painted off screen in strips over several frames, as
  `themes/citrus-press/background.js` does.

The import map resolves `three` and `three/addons/…` to the vendored
three.js 0.166.1. Only the addons listed in `scripts/vendor-three.sh` are
vendored. For anything else, add it there, or import a full URL (CDN) from
your theme. That works, but the page then needs the network.

## Dock: `mount(dock, ctx)`

```js
import { addLauncher, phoneQuery, renderFilters } from '/core/dock-kit.js';

export function mount(dock, { groups, links, params, baseUrl }) {
  // fill dock (section.dock); it already holds .dock-head with the title and .filters
}
```

- `groups` is the group names in order. `links` is every link in order:
  `{ name, url, group, iconUrl }`. `iconUrl` is missing when there is no icon.
- `params` and `baseUrl` are as for the background.
- `mount` may be `async`. If it throws, the page adds the `no-dock` class to
  `<html>`, puts the dock back as it was and shows core's plain grid, so the
  links stay reachable. The theme's CSS still applies to it.
- Link names and URLs are user input: use `textContent` and `setAttribute`,
  never `innerHTML`.
- What the dock does on phones, with the keyboard and with
  `prefers-reduced-motion` is up to the theme.

`/core/dock-kit.js` has parts you may use, or not:

| export | what it does |
|--------|--------------|
| `renderFilters(container, groups, onPick)` | Fills `.filters` with the tabs. `onPick` gets `"all"` or a group name. |
| `addLauncher(dock)` | Adds the plain grid and returns `show(links)`; `show(null)` hides it. Handy on phones. |
| `makeTile(link)` | One `.link-tile`. |
| `phoneQuery` | The `MediaQueryList` for the phone page (`max-width: 640px`). |
| `el` `SVG_NS` `domainFromUrl` `groupLabel` | Small helpers. |

`themes/acid-slime/dock.js` (scrolling rows) is the short example,
`themes/citrus-press/dock.js` (a vending machine) the long one.

## Pointers

A mouse pointer is a directory with a `cursor.json` and its images. It does not
belong to the theme's looks: people choose a pointer and a theme separately in
`/admin`, and any pointer works with any theme. It can live in two places:

| directory | id | for |
|-----------|----|-----|
| `cursors/<id>/` | `<id>` | one that suits every theme |
| `themes/<theme>/cursors/<id>/` | `<theme>/<id>` | one drawn for a theme, so they can be shared together |

Your own go under `<data_dir>` in the same two places.

To recommend one, put its id in `theme.json`, for example
`"cursor": "citrus-press/citrus-slice"`. It shows when the pointer setting is
*From the theme*; the default setting is the system pointer.

```json
{
  "name": "Liquid Chrome",
  "states": {
    "default":  { "image": "default.png", "hotspot": [3, 3], "frames": 24, "seconds": 2.4 },
    "link":     { "image": "link.png",    "hotspot": [3, 3], "frames": 24, "seconds": 1.5 },
    "grab":     { "image": "grab.png",    "hotspot": [15, 15] },
    "grabbing": { "image": "grabbing.png", "hotspot": [15, 15] }
  }
}
```

- Only `default` is required. The browser's own pointer stands in for the rest.
- A pointer always shows at 32×32. Draw each frame at 64×64 to be sharp on
  high-density screens.
- An animated `image` is one strip, its square frames side by side from left to
  right. `frames` counts them (at most 60) and `seconds` is the length of one
  loop. With `prefers-reduced-motion` only the first frame shows.
- `hotspot` is the pixel that clicks, from 0 to 31 each way.
- Use only files from the pointer's own directory, or it breaks under other
  themes. An effect that changes the scene, like ripples under the mouse, is
  part of the theme's background instead.

In your CSS, name the state and keep the keyword as fallback. Links and buttons
already do this:

```css
.my-belt { cursor: var(--cursor-grab, grab); }
.my-belt:active { cursor: var(--cursor-grabbing, grabbing); }
```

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

These class names come from core and are stable. Restyle them freely, but leave
layout properties (display, grid, position, sizes) to `core.css` unless you mean
to change the layout. Whatever your `dock.js` adds is yours to name.

| selector | element |
|----------|---------|
| `#scene` | background canvas |
| `.grain` `.vignette` `.scan` | three full-screen decorative overlays (empty in core) |
| `.shell` | foreground grid |
| `.top-info` `.top-row` `.brand` `.brand-jp` `.brand-en` | header / brand. `.brand` is an `<a>` to `/admin` |
| `.hero-copy` `.eyebrow` `h1` `.top-meta` | hero copy |
| `.dock` `.dock-head` `.dock-heading` `.dock-title` | link dock |
| `.filters` `.filter-btn` `.filter-btn.is-active` | category tabs |
| `.launcher` | core's plain grid of links |
| `.link-tile` `.tile-icon-frame` `.tile-icon` `.tile-copy` `.tile-name` `.tile-domain` `.tile-arrow` | one link |
| `html.no-background` `html.no-dock` | set when the background or the dock failed |
| `html[data-theme="<id>"]` | the active theme id |

`.brand`, `.filter-btn` and `.link-tile` shrink slightly while pressed. Core
does this with the `scale` property, so your own `transform` still applies.
Style `:active` to add to it, after your `:hover` rules, or set `scale: none`
to turn it off. If you set `transition` on these, include `scale`, or it snaps.
While pressed, core uses `.brand::after`, `.filter-btn::before` and
`.link-tile::after` to keep the hit area full size, so decorate the other
pseudo-element.

Phone layout switches at `max-width: 640px`.
