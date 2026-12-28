<div align="center">

<img src="web/core/icon-192.png" width="112" height="112" alt="">

# AcidUp

**A browser welcome page that exists to look good.**

[**Open it**](https://twinkle661.github.io/AcidUp/) · [Host your own](#host-your-own) · [Make a theme](THEMING.md)

</div>

[![The themes in turn: a liquid chrome figure turning, bottles arriving on a conveyor belt, a chrome statue in the rain, a flooded pool hall, a neon bar car at sunset](docs/reel.webp)](https://twinkle661.github.io/AcidUp/)

You open a new window many times a day. AcidUp makes that a place worth arriving
at: a full-screen WebGL scene, with your links built into the scenery.

There are no widgets, feeds or status checks. Plenty of start pages do those
well; this one spends everything on the view.

## Themes

They all run live in the browser. Click any picture to step inside.

### Vitriol

What the alchemists called sulphuric acid. A cloaked figure melts into a pool of
liquid metal and turns to follow your pointer, slowly, as if through honey. Your
links hang like an earring inside an eclipse.

[![Vitriol: a cloaked figure in liquid chrome, melting into a pool, beside a chrome eclipse with the links hanging inside it](docs/vitriol.webp)](https://twinkle661.github.io/AcidUp/?preview=vitriol)

### Last Orders

Late, wet and red. David stands in chrome among light tubes, behind a pane of
glass in light rain. The links are the lit shelves of a vending machine's screen.

[![Last Orders: a chrome statue among red light tubes, seen through a rainy pane with a vending machine's screen on it](docs/last-orders.webp)](https://twinkle661.github.io/AcidUp/?preview=last-orders)

### Piano Woman

The bar car of a train that never arrives. Some of what you see is only a
hologram, and now and then the signal slips. Your links open in old desktop
windows that you can drag about; at the end of the line, a balloon is waiting.

[![Piano Woman: a neon bar car at sunset, a holographic sign outside the windows, the links in small PC-98 style windows](docs/piano-woman.webp)](https://twinkle661.github.io/AcidUp/?preview=piano-woman)

### pH 7.4

An empty swimming pool, with the links adrift on the water. Someone very large is
looking in through the windows.

[![pH 7.4: a swim ring in an empty pool hall, a giant stone face at the windows, links floating on the water](docs/ph74.webp)](https://twinkle661.github.io/AcidUp/?preview=ph74)

### Citrus Press

Printed fruit, slightly out of register, above a soda machine. Every link is a
drink on the conveyor belt.

[![Citrus Press: printed citrus slices on yellow, above a vending machine with a bottle for each link](docs/citrus-press.webp)](https://twinkle661.github.io/AcidUp/?preview=citrus-press)

Every theme brings an animated mouse pointer of its own: a slice of citrus, a
desktop arrow whose hourglass is a cocktail, a marble arrow that sinks into the pool
on links, a coin that spins until you catch it, a ring in eclipse. **Liquid Chrome**
goes with any of them. Your own pointer stays until you pick one.

> Vitriol, Last Orders, Piano Woman and pH 7.4 ask the most of a graphics card.

## Make it yours

**In the browser, with nothing to install.** Set the [live page](https://twinkle661.github.io/AcidUp/) as your
start page and change the links, words and theme in its [editor](https://twinkle661.github.io/AcidUp/admin/).
Everything is saved in that browser only: no account, no sync, and clearing the
site's data deletes it. To keep a backup, copy everything in the editor's *Text*
view.

### Host your own

One small container with everything inside, so it also works offline:

```sh
docker run -d --name acidup -p 127.0.0.1:8080:8080 \
  -v acidup:/data ghcr.io/twinkle661/acidup
```

The page is at <http://localhost:8080> and the editor at
<http://localhost:8080/admin>. There is no password by default, so read
[Auth](docs/self-hosting.md#auth) before letting anyone else reach it.
Compose, configuration, backups and development are in
[Running AcidUp](docs/self-hosting.md).

### Make a theme

A theme owns the whole view: the scene, the type, and how the links behave. It
is a folder of plain CSS and JavaScript with no build step.
[THEMING.md](THEMING.md) has everything it needs.

## Credits and licences

AcidUp is [MIT](LICENSE). It includes third-party work under its own terms, and
each licence is next to the files:

| what | licence |
|------|---------|
| [three.js](https://threejs.org) | MIT |
| [Draco](https://github.com/google/draco) decoder | Apache 2.0 |
| Fonts: Familjen Grotesk, Sora, Zen Dots, [DSEG](https://github.com/keshikan/DSEG), Dela Gothic One, Zen Kaku Gothic New, Zen Maru Gothic, DM Mono, Tektur, DotGothic16, Grenze Gotisch, Chakra Petch, Reggae One | SIL OFL 1.1 |
| [Head of Michelangelo's David](https://www.myminifactory.com/object/3d-print-head-of-michelangelo-s-david-52645), scanned from the cast at SMK, the National Gallery of Denmark (simplified; in Piano Woman, and pH 7.4 uses pictures rendered from it) | [CC0](https://artsandculture.google.com/story/statens-museum-for-kunst-scan-the-world/rwUhtTot74dGvg) |
| David with the Head of Goliath, after Donatello, scanned from the cast at SMK, the National Gallery of Denmark (simplified and adapted) | [Public Domain Mark](https://creativecommons.org/publicdomain/mark/1.0/) |
| [The Night](https://www.myminifactory.com/object/3d-print-the-night-101773) by Harald Sörensen-Ringi, scanned at the Nationalmuseum, Stockholm (cropped, reshaped and compressed) | Creative Commons, public domain |

The logos in the sample links belong to their owners and only identify those
services.
