/*
  pH 7.4 — dock: links floating on the pool
  ---------------------------------------------------------------------------
  Two lanes drift past each other; the wheel pushes them. Phones, and anyone who
  prefers reduced motion, get core's launcher, where every link can be reached
  without waiting for it to float by.
*/

import { addLauncher, el, makeTile, phoneQuery, renderFilters } from '/core/dock-kit.js';

const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');

const SPEEDS = [21, -16];   /* px per second */
const START = [0, -72];     /* so the two rows do not line up */
const HOVER_SCALE = 0.3;
const MAX_PUSH = 1700;      /* px per second */
const FRICTION = 5;         /* share of the push lost per second, as a rate */

const lanes = SPEEDS.map((speed, i) => ({
  el: el('nav', { class: 'lane', 'aria-label': `Pinned websites row ${i ? 'two' : 'one'}` }),
  speed, x: START[i], count: 0, loop: 0
}));
const wrap = el('div', { class: 'lanes' }, ...lanes.map((lane) => lane.el));

let push = 0;       /* extra speed from the wheel */
let slow = false;   /* the pointer or the keyboard is in the rows */

/* The list repeats until it covers the row twice. Only the first copy is real to the keyboard and screen readers. */
function fill(lane, links) {
  lane.count = links.length;
  const tiles = [];
  while (links.length && (tiles.length < 10 || tiles.length < links.length * 2)) {
    const copy = tiles.length > 0;
    for (const link of links) {
      const tile = makeTile(link);
      if (copy) { tile.tabIndex = -1; tile.setAttribute('aria-hidden', 'true'); }
      tiles.push(tile);
    }
  }
  lane.el.replaceChildren(...tiles);
}

/* One copy of the list, gap included: the distance after which a row looks the same again. */
function measure() {
  for (const lane of lanes) {
    const { children } = lane.el;
    lane.loop = children.length > lane.count ? children[lane.count].offsetLeft - children[0].offsetLeft : 0;
  }
}

function place(lane) {
  if (lane.loop) lane.x = -(((-lane.x % lane.loop) + lane.loop) % lane.loop);
  lane.el.style.transform = `translate3d(${lane.x}px, 0, 0)`;
}

let last = 0;
function drift(now) {
  requestAnimationFrame(drift);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (wrap.hidden) return;
  lanes.forEach((lane, i) => {
    lane.x -= (lane.speed * (slow ? HOVER_SCALE : 1) + push * (i ? 0.72 : 1)) * dt;
    place(lane);
  });
  push *= Math.exp(-FRICTION * dt);
}

/* The larger axis wins, so wheels and trackpads both work. */
function onWheel(event) {
  event.preventDefault();
  const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  push = Math.max(-MAX_PUSH, Math.min(MAX_PUSH, push + delta * 1.1));
}

/* Tabbing to a link that has floated out of view brings it back. */
function onFocus(event) {
  const lane = lanes.find((l) => l.el.contains(event.target));
  if (!lane || !event.target.matches(':focus-visible')) return;
  slow = true;
  push = 0;
  wrap.scrollLeft = 0;
  lane.x = Math.min(0, wrap.clientWidth * 0.12 - event.target.offsetLeft);   /* above 0 it would wrap to the copy */
  place(lane);
}

export function mount(dock, { groups, links }) {
  let tab = 'all';
  dock.append(wrap);
  const showLauncher = addLauncher(dock);

  const render = () => {
    const shown = tab === 'all' ? links : links.filter((link) => link.group === tab);
    const plain = phoneQuery.matches || calmQuery.matches;
    wrap.hidden = plain;
    showLauncher(plain ? shown : null);
    if (plain) return;
    const rows = [0, 1].map((n) => shown.filter((_, i) => i % 2 === n));
    if (!rows[1].length) rows[1] = rows[0];
    push = 0;
    lanes.forEach((lane, i) => { fill(lane, rows[i]); lane.x = START[i]; });
    measure();
  };

  renderFilters(dock.querySelector('.filters'), groups, (picked) => { tab = picked; render(); });
  render();
  phoneQuery.addEventListener('change', render);
  calmQuery.addEventListener('change', render);

  /* Tile widths change with the window and once fonts have loaded. */
  addEventListener('resize', measure);
  document.fonts?.ready.then(measure);

  wrap.addEventListener('pointerenter', () => { slow = true; });
  wrap.addEventListener('pointerleave', () => { slow = false; });
  wrap.addEventListener('focusin', onFocus);
  wrap.addEventListener('focusout', () => { slow = false; });
  wrap.addEventListener('wheel', onWheel, { passive: false });
  requestAnimationFrame(drift);
}
