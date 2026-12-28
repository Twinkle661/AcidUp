/*
  Piano Woman — dock: pop-up windows
  ---------------------------------------------------------------------------
  One window per group, open at once, in the lower part of the page and in the
  perspective of the car. Half of them are there when the page opens, the rest
  pop up right after. Each opens on a random spot and may cover part of another.
  Pointing at one lifts it; its title bar drags it anywhere; closed, it comes
  back somewhere else. Long lists scroll inside.

  Phones and upright screens get the same windows side by side, standing still.
*/

import { el, groupLabel, SVG_NS } from '/core/dock-kit.js';

/* The sheet the windows live on is 900 tall and as wide as the page; everything here is in its units. */
const TALL = 900;
const NARROWEST = 1240;
const TOP = 545;            /* new windows open below this */
const MARGIN = { left: 50, right: 70, bottom: 18 };
const SIGNATURE = [330, 44]; /* the line in the corner to stay clear of: width, height */
const TRIES = 60;
const GOOD_ENOUGH = 0.24;
const TOO_COVERED = 0.55;
const AWAY = 5200;          /* ms a closed window stays away */
const HUES = 6;
const OPENS = 0.4;          /* seconds until the first of the other half pops up */
const APART = 0.32;         /* and from one to the next, */
const LATEST = 1.5;         /* or less, so that the last one starts by then */

/* Room for windows that float. Also in dock.css. */
const floating = matchMedia('(min-width: 641px) and (min-height: 561px) and (orientation: landscape)');

const overlap = (a, b) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

function glyph(path) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(SVG_NS, 'path');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}

function makeLink(link) {
  const icon = el('span', { class: 'window-icon', 'aria-hidden': 'true' });
  const letter = [...link.name.trim()][0] ?? '';
  if (link.iconUrl) {
    const image = el('img', { src: link.iconUrl, alt: '', decoding: 'async' });
    image.addEventListener('error', () => { icon.replaceChildren(letter); });
    icon.append(image);
  } else icon.append(letter);
  return el('a', { href: link.url, rel: 'noopener noreferrer', title: link.name }, icon, el('span', { class: 'window-link' }, link.name));
}

function makeWindow(group, links, n) {
  const name = groupLabel(group);
  const roll = el('button', { class: 'window-roll', type: 'button', 'aria-expanded': 'true', 'aria-label': `Show ${name}` }, glyph('M2 9.5h6'));
  const close = el('button', { class: 'window-close', type: 'button', 'aria-label': `Move ${name} elsewhere` }, glyph('M2 2 10 10M10 2 2 10'));
  const bar = el('div', { class: 'window-bar' }, el('h3', { class: 'window-title', title: name }, name), roll, close);
  const list = el('div', { class: 'window-list' }, ...links.map(makeLink));
  const node = el('section', { class: 'window', 'aria-label': name, 'data-hue': n % HUES },
    el('div', { class: 'window-frame' }, el('div', { class: 'window-box' }, bar, list)));
  return { node, bar, roll, close, box: null };
}

export function mount(dock, { groups, links }) {
  const windows = groups
    .map((group) => [group, links.filter((link) => link.group === group)])
    .filter(([, own]) => own.length)
    .map(([group, own], n) => makeWindow(group, own, n));
  const sheet = el('nav', { class: 'windows', 'aria-label': 'Pinned websites' }, ...windows.map((win) => win.node));
  dock.querySelector('.filters').remove();   /* every group has its own window */
  dock.append(sheet);

  let scale = 1;
  let wide = NARROWEST;
  let front = windows.length;

  function fit() {
    scale = Math.min(innerWidth / NARROWEST, innerHeight / TALL);
    wide = innerWidth / scale;
    sheet.style.setProperty('--scale', scale);
    sheet.style.setProperty('--wide', `${wide}px`);
  }

  /* Windows left of the aisle face right, and the other way round. */
  function put(win, x, y) {
    x = Math.max(-60, Math.min(wide - 160, x));
    y = Math.max(8, Math.min(TALL - 40, y));
    const { node } = win;
    win.box = [x, y, x + node.offsetWidth, y + node.offsetHeight];
    node.style.setProperty('--x', `${x}px`);
    node.style.setProperty('--y', `${y}px`);
    node.style.setProperty('--turn', `${(36 - 70 * (x + node.offsetWidth / 2) / wide).toFixed(1)}deg`);
  }

  function lift(win) {
    if (Number(win.node.style.zIndex) !== front) win.node.style.zIndex = ++front;
    for (const other of windows) other.node.classList.toggle('is-front', other === win);
  }

  /* Random spots; the first that leaves the others readable, or the least bad one. */
  function place(win) {
    const width = win.node.offsetWidth, height = win.node.offsetHeight, area = width * height;
    const corner = [wide - SIGNATURE[0], TALL - SIGNATURE[1], wide, TALL];
    win.box = null;
    let best = [MARGIN.left, TOP], least = Infinity;
    for (let n = 0; n < TRIES && least > GOOD_ENOUGH; n++) {
      const x = MARGIN.left + Math.random() * Math.max(0, wide - width - MARGIN.left - MARGIN.right);
      const y = TOP + Math.random() * Math.max(0, TALL - height - TOP - MARGIN.bottom);
      const spot = [x, y, x + width, y + height];
      let cost = 3 * overlap(spot, corner) / area + (x + width > wide * 0.84 ? 0.05 : 0);
      for (const { box } of windows) {
        if (!box) continue;
        const share = overlap(spot, box) / area;
        cost += share + (share > TOO_COVERED ? 1 : 0);
      }
      if (cost < least) { least = cost; best = [x, y]; }
    }
    put(win, ...best);
    lift(win);
  }

  function drag(win, down) {
    if (!floating.matches || down.button || down.target.closest('button')) return;
    down.preventDefault();
    const [x, y] = win.box;
    const { bar } = win;
    const stop = new AbortController();
    const until = { signal: stop.signal };
    bar.setPointerCapture(down.pointerId);   /* the windows it passes over do not notice */
    bar.addEventListener('pointermove', (event) => put(win, x + (event.clientX - down.clientX) / scale, y + (event.clientY - down.clientY) / scale), until);
    bar.addEventListener('lostpointercapture', () => stop.abort(), until);
  }

  fit();
  /* In no particular order, but each later one lands on top. */
  const ready = Math.ceil(windows.length / 2);
  const apart = Math.min(APART, (LATEST - OPENS) / Math.max(1, windows.length - ready - 1));
  const order = windows.map((win) => [Math.random(), win]).sort(([a], [b]) => a - b).map(([, win]) => win);
  order.forEach((win, n) => {
    const { node, bar, roll, close } = win;
    node.style.setProperty('--opens', n < ready ? '-1s' : `${OPENS + (n - ready) * apart}s`);
    node.style.setProperty('--phase', `${-Math.random() * 9}s`);
    place(win);
    /* tear.js counts from here */
    node.addEventListener('animationstart', (event) => {
      if (event.animationName === 'window-open') node.dataset.opened = performance.now();
    });
    if (!floating.matches) node.dataset.opened = performance.now();   /* side by side, they are just there */
    node.addEventListener('pointerenter', () => lift(win));
    node.addEventListener('focusin', () => lift(win));
    bar.addEventListener('pointerdown', (event) => drag(win, event));
    roll.addEventListener('click', () => {
      roll.setAttribute('aria-expanded', String(!node.classList.toggle('is-rolled')));
      put(win, win.box[0], win.box[1]);
    });
    close.addEventListener('click', () => {
      node.classList.add('is-shut');
      node.style.setProperty('--opens', '0s');
      setTimeout(() => { place(win); node.classList.remove('is-shut'); }, AWAY);
    });
  });

  floating.addEventListener('change', () => {
    fit();
    for (const win of windows) {
      win.node.style.setProperty('--opens', '0s');
      place(win);
    }
  });
  addEventListener('resize', () => {
    const before = wide;
    fit();
    for (const win of windows) put(win, win.box[0] * wide / before, win.box[1]);
  });
}
