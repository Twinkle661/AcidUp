/*
  Citrus Press — dock: a vending machine
  ---------------------------------------------------------------------------
  Every link is a drink on a conveyor belt behind glass.

  The belt is an endless strip of equal places. `belt.p` is its position in
  places, so place k stands at p + k. Only `size` places exist in the page: one
  that leaves on one side comes back on the other with the next link, so a place
  never gets narrower, however many links there are.

  A tab writes its links onto a hidden end of the strip, then the belt runs until
  they are in view. A tab further right arrives from the right, one further left
  from the left. More links than fit go round slowly; fewer stand at the left.

  Phones get core's launcher instead.
*/

import { addLauncher, domainFromUrl, el, groupLabel, phoneQuery, renderFilters } from '/core/dock-kit.js';
import { breakable, dots, makeDrink, shuffleLooks } from './drinks.js';
import { Soda } from './soda.js';

const rimEl = el('div', { class: 'vend-rim', 'aria-hidden': 'true' });
const badgeEl = el('div', { class: 'vend-badge', 'aria-hidden': 'true' });
const displayEl = el('div', { class: 'vend-display', 'aria-hidden': 'true' });
const fizzEl = el('canvas', { class: 'vend-fizz', 'aria-hidden': 'true' });
const glassEl = el('canvas', { class: 'vend-glass', 'aria-hidden': 'true' });
const beltEl = el('span', { class: 'vend-belt', 'aria-hidden': 'true' });
const trainEl = el('div', { class: 'vend-train' }, beltEl);
const caseEl = el('nav', { class: 'vend-case', 'aria-label': 'Pinned websites' }, glassEl, trainEl);
const soda = new Soda(fizzEl, glassEl);

const GREETING = 'いらっしゃいませ';   /* on the display while "All" is open */

const stillQuery = matchMedia('(prefers-reduced-motion: reduce)');

const PLACE = 98;          /* least width of a place, px */
const GLASS = 172;         /* height of the drinks' part of the window, as in dock.css */
const INSET = 0.3;         /* gap before the first drink, in places */
const IDLE = 0.16;         /* places per second when the links go round */
const ACCEL = 100;         /* the motor, in places per second squared … */
const TOP_SPEED = 40;      /* … and places per second */
const FLICK = 16;          /* top speed by hand or wheel */

const random = (min, max) => min + Math.random() * (max - min);
const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

let dock;
let showLauncher;
let links = [];
let tabs = ['all'];
let active = 'all';
let dirty = true;          /* with reduced motion, draw only after a change */

/* ---- places --------------------------------------------------------------- */

/* One place in the page. a, av, y, vy: how its drink leans (degrees) and hops (px). */
function makeSlot(index) {
  const node = el('a', { class: 'vend-slot', target: '_self', rel: 'noopener noreferrer', draggable: 'false' });
  node.style.setProperty('--late', `${(index * 0.4) % 6.4}s`);
  const slot = { node, link: undefined, seen: undefined, k: 0, drink: null, a: 0, av: 0, y: 0, vy: 0, jolted: 0, stiff: random(620, 1040) };
  node.addEventListener('pointerenter', () => { if (slot.link && belt.goal === null) say(domainFromUrl(slot.link.url)); });
  node.addEventListener('pointerleave', () => say());
  node.addEventListener('focus', () => { if (slot.link) say(domainFromUrl(slot.link.url)); });
  node.addEventListener('blur', () => say());
  return slot;
}

function fillSlot(slot, link, seen) {
  if (slot.link !== link) {
    slot.link = link;
    slot.drink = null;
    if (link) {
      slot.drink = makeDrink(link);
      slot.node.href = link.url;
      slot.node.setAttribute('aria-label', `Open ${link.name}`);
      slot.node.replaceChildren(slot.drink, el('span', { class: 'vend-tag', 'aria-hidden': 'true' },
        el('span', { class: 'vend-name' }, breakable(link.name)), el('span', { class: 'vend-lamp' })));
    } else {
      slot.node.removeAttribute('href');
      slot.node.removeAttribute('aria-label');
      slot.node.replaceChildren();
    }
  }
  const reachable = Boolean(link) && seen;
  if (slot.seen !== reachable) {
    slot.seen = reachable;
    slot.node.tabIndex = reachable ? 0 : -1;
    slot.node.setAttribute('aria-hidden', String(!reachable));
  }
}

function say(text) {
  const count = links.filter((link) => link.group === active).length;
  displayEl.textContent = text ? `▸ ${text}` : active === 'all' ? GREETING : `▸ ${groupLabel(active)} × ${count}`;
}

/* ---- belt ----------------------------------------------------------------- */

/*
  runs: what is written on the strip, newest first; each covers min <= k < max.
  Once the newest is in place it is the only one.
*/
const belt = {
  p: 0, v: 0, goal: null, home: 0, runs: [], slots: [],
  width: 0, pitch: 0, span: 0, fits: 0,
  base: 0,               /* keeps pixel offsets small after many turns */
  held: false, watched: false
};

const inTab = (tab) => (tab === 'all' ? links : links.filter((link) => link.group === tab));

function measure() {
  belt.width = caseEl.clientWidth;
  belt.fits = Math.max(3, Math.floor(belt.width / PLACE - 0.6));
  belt.span = belt.fits + 0.6;
  belt.pitch = belt.width / belt.span;
  belt.slots = Array.from({ length: belt.fits + 5 }, (_, i) => belt.slots[i] ?? makeSlot(i));
  trainEl.replaceChildren(beltEl, ...belt.slots.map((slot) => slot.node));
  for (const { node } of belt.slots) node.style.width = `${belt.pitch}px`;
  beltEl.style.width = `${belt.width + 3 * belt.pitch}px`;
  /* a third of a place, measured across stripes that lean 25 degrees */
  beltEl.style.setProperty('--stripe', `${(belt.pitch / 6) * Math.cos((25 * Math.PI) / 180)}px`);
}

/* from: -1 or 1 to arrive from that side, 0 to be there already. */
function load(tab, from) {
  const items = inTab(tab);
  const edge = from > 0 ? Math.ceil(belt.span - belt.p) : Math.floor(-belt.p);
  const first = from > 0 ? edge + 2 : edge - 1 - Math.ceil(belt.span);
  const run = { items, first, loops: items.length > belt.fits, min: from > 0 ? edge : -Infinity, max: from < 0 ? edge : Infinity };
  belt.home = INSET - first;
  if (from) {
    belt.runs.unshift(run);
    belt.goal = belt.home;
  } else {
    belt.runs = [run];
    belt.p = belt.home;
    belt.v = 0;
    belt.goal = null;
  }
}

function linkAt(k) {
  const run = belt.runs.find(({ min, max }) => k >= min && k < max);
  const i = k - run.first;
  return (run.loops ? run.items[((i % run.items.length) + run.items.length) % run.items.length] : run.items[i]) ?? null;
}

function moveBelt(dt, still) {
  const run = belt.runs[0];
  if (belt.held) return;
  if (belt.goal === null && belt.runs.length > 1) belt.goal = belt.home; /* let go halfway through a change */
  if (belt.goal !== null) {
    const gap = belt.goal - belt.p;
    const wanted = Math.sign(gap) * Math.min(TOP_SPEED, Math.sqrt(2 * ACCEL * 0.85 * Math.abs(gap)));
    belt.v += clamp(wanted - belt.v, ACCEL * dt);
    belt.p += belt.v * dt;
    const left = belt.goal - belt.p;
    if (still || left * gap <= 0 || Math.abs(left) < 0.015) {
      belt.p = belt.goal;
      belt.v = 0;
      belt.goal = null;
      belt.runs = [{ ...run, min: -Infinity, max: Infinity }];
    }
  } else if (!run.loops) {
    if (still) belt.p = belt.home;
    else { belt.v += ((belt.home - belt.p) * 60 - belt.v * 11) * dt; belt.p += belt.v * dt; }
  } else if (!still) {
    belt.v += ((belt.watched ? 0 : IDLE) - belt.v) * Math.min(1, dt * 1.8);
    belt.p += belt.v * dt;
  }
}

function push(places) {
  if (belt.goal !== null) return;
  if (stillQuery.matches) belt.p += places * 0.3;
  else belt.v = clamp(belt.v + places, FLICK);
  dirty = true;
}

/* ---- tremors --------------------------------------------------------------- */

/*
  Now and then somebody kicks the machine. The belt jolts, the jolt travels, and
  each drink rocks on its own base; names and lamps are bolted to the belt.

  The rhythm is Quake's first flicker light style, ten letters a second. There m
  is normal light and later letters are brighter. Here m is stillness, n a tick,
  o a knock and q the kick.
*/
const FLICKER = 'mmnmmommommnonmmonqnmmo';
const FORCE = { n: 0.2, o: 0.48, q: 1.3 };

let score = null;          /* the rhythm being played */
let rest = 5;              /* seconds until the next */
let jolts = [];
let joltCount = 0;

function tremble(x, letters) {
  score = { letters, x, t: 0, at: -1 };
  rest = random(10, 22);
}

function playScore(dt) {
  if (!score) {
    if (belt.goal === null && !belt.held && !belt.watched && (rest -= dt) < 0) tremble(Math.random() < 0.5 ? 0 : belt.width, FLICKER);
    return;
  }
  score.t += dt;
  const at = Math.floor(score.t * 10);
  while (score.at < at) {
    const force = FORCE[score.letters[++score.at]];
    if (!force) continue;
    jolts.push({ id: ++joltCount, t: 0, x: score.x, force, side: Math.random() < 0.5 ? -1 : 1 });
    soda.rush(force, score.x > belt.width / 2);
  }
  if (at >= score.letters.length) score = null;
}

/* A drink on a spring. lean: where the belt's own speeding up or braking tips it. */
function rock(slot, lean, dt) {
  const x = (belt.p + slot.k + 0.5) * belt.pitch;
  for (const jolt of jolts) {
    const far = Math.min(1, Math.abs(x - jolt.x) / belt.width);
    if (jolt.id <= slot.jolted || jolt.t < far * 0.09) continue;
    slot.jolted = jolt.id;
    const force = jolt.force * (1 - 0.45 * far);
    slot.av += (Math.random() < 0.5 ? -1 : 1) * random(62, 106) * force;
    slot.vy = Math.min(slot.vy, -random(46, 82) * force);
  }
  for (let half = 0; half < 2; half++) {
    const h = dt / 2;
    slot.av += ((lean - slot.a) * slot.stiff - slot.av * 13) * h;
    slot.a += slot.av * h;
    if (slot.y < 0 || slot.vy < 0) {
      slot.vy += 900 * h;
      slot.y += slot.vy * h;
      if (slot.y >= 0) { slot.y = 0; slot.vy = slot.vy > 24 ? -slot.vy * 0.3 : 0; }
    }
  }
}

function poseDrink({ drink, a, av, y }) {
  if (!drink) return;
  const quiet = Math.abs(a) < 0.03 && Math.abs(av) < 0.4 && !y;
  drink.style.rotate = quiet ? '' : `${a.toFixed(2)}deg`;
  drink.style.translate = y ? `0 ${y.toFixed(2)}px` : '';
  drink.style.transformOrigin = quiet ? '' : a < 0 ? '28% 100%' : '72% 100%'; /* on whichever foot is down */
}

/* ---- frame ----------------------------------------------------------------- */

function draw(dt, still) {
  if (caseEl.clientWidth !== belt.width) {
    measure();
    load(active, 0);
  }
  soda.resize(dock.clientWidth, dock.clientHeight, { left: caseEl.offsetLeft, top: caseEl.offsetTop, width: belt.width, height: GLASS });

  const before = belt.v;
  moveBelt(dt, still);
  if (still) { score = null; jolts = []; } else playScore(dt);

  let up = 0, turn = 0;
  jolts = jolts.filter((jolt) => (jolt.t += dt) < 0.6);
  for (const { t, force, side } of jolts) {
    const fade = Math.exp(-t * 9) * force;
    up += Math.sin(t * 78) * 1.9 * fade;
    turn += Math.sin(t * 61 + 0.6) * 0.06 * fade * side;
  }

  /*
    Only the train moves, so nothing on it can slip against the belt. The hair of
    rotation stops browsers from rounding a slow slide to whole pixels.
  */
  if (Math.abs(belt.p + belt.base) > 60) belt.base = -Math.round(belt.p);
  const offset = belt.p + belt.base;
  trainEl.style.transform = `translate3d(${(offset * belt.pitch).toFixed(3)}px, ${up.toFixed(2)}px, 0) rotate(${(turn + 0.004).toFixed(4)}deg)`;
  setLeft(beltEl, Math.floor(-offset) - 1);
  badgeEl.style.rotate = jolts.length ? `${(turn * 45).toFixed(2)}deg` : '';

  const braking = still || belt.held || !dt ? 0 : (belt.v - before) / dt;
  const lean = clamp(-braking * 0.045, 3.5);
  const size = belt.slots.length;
  belt.slots.forEach((slot, i) => {
    slot.k = i + size * Math.ceil((-2.5 - belt.p - i) / size);
    const at = belt.p + slot.k;
    fillSlot(slot, linkAt(slot.k), at > -0.2 && at < belt.span - 0.8);
    setLeft(slot.node, slot.k + belt.base);
    if (still) slot.a = slot.av = slot.y = slot.vy = 0;
    else rock(slot, lean, dt);
    poseDrink(slot);
  });

  /* The arrow keys can carry the focused drink out of view: hand focus to its nearest neighbour in view. */
  const focused = belt.slots.find((slot) => slot.node === document.activeElement);
  if (focused && !focused.seen && belt.goal === null) {
    const near = belt.slots.filter((slot) => slot.seen).sort((a, b) => Math.abs(a.k - focused.k) - Math.abs(b.k - focused.k))[0];
    near?.node.focus({ preventScroll: true });
  }

  if (!still) soda.step(dt);
  soda.paint();
}

function setLeft(node, places) {
  const left = `${places * belt.pitch}px`;
  if (node.style.left !== left) node.style.left = left;
}

let last = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const still = stillQuery.matches;
  if (!phoneQuery.matches && (!still || dirty)) {
    dirty = false;
    draw(dt, still);
  }
  requestAnimationFrame(tick);
}

/* ---- input ----------------------------------------------------------------- */

const updateLauncher = () => showLauncher(phoneQuery.matches ? inTab(active) : null);

function pickTab(tab) {
  if (tab === active) return;
  const from = tabs.indexOf(tab) > tabs.indexOf(active) ? 1 : -1;
  active = tab;
  say();
  updateLauncher();
  if (belt.width && !phoneQuery.matches) load(tab, from);
  score = null;
  rest = Math.max(rest, 6); /* no kick on top of the belt's own braking */
  dirty = true;
}

/* Drag the belt, with a flick. A drag that ends on a drink must not open it. */
let dragged = 0;
caseEl.addEventListener('pointerdown', (event) => {
  if (event.button) return;
  let x = event.clientX, when = event.timeStamp;
  dragged = 0;
  belt.held = true;
  belt.goal = null;
  belt.v = 0;
  const move = (e) => {
    const places = (e.clientX - x) / belt.pitch, seconds = Math.max(0.008, (e.timeStamp - when) / 1000);
    x = e.clientX;
    when = e.timeStamp;
    dragged += Math.abs(places);
    caseEl.classList.toggle('is-dragging', dragged > 0.06);
    belt.p += places;
    belt.v = belt.v * 0.6 + (places / seconds) * 0.4;
    dirty = true;
  };
  const drop = () => {
    belt.held = false;
    caseEl.classList.remove('is-dragging');
    belt.v = dragged < 0.04 ? 0 : clamp(belt.v, FLICK);
    dirty = true;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', drop);
    removeEventListener('pointercancel', drop);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', drop);
  addEventListener('pointercancel', drop);
});
caseEl.addEventListener('click', (event) => {
  if (dragged > 0.06) event.preventDefault();
  dragged = 0;
}, true);
caseEl.addEventListener('dragstart', (event) => event.preventDefault());

/* The belt waits while someone looks at it. */
caseEl.addEventListener('pointerenter', () => { belt.watched = true; });
caseEl.addEventListener('pointerleave', () => { belt.watched = false; });
caseEl.addEventListener('focusin', () => { belt.watched = true; });
caseEl.addEventListener('focusout', () => { belt.watched = false; });

caseEl.addEventListener('wheel', (event) => {
  event.preventDefault();
  push((Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * -0.012);
}, { passive: false });

/* Tab reaches the drinks in view; the arrow keys bring up the rest. */
caseEl.addEventListener('keydown', (event) => {
  const places = { ArrowLeft: 1.8, ArrowRight: -1.8 }[event.key];
  if (!places) return;
  event.preventDefault();
  push(places);
});

/* Kick the machine yourself, on any bare part of the cabinet. */
function onCabinetPress(event) {
  if (event.button || stillQuery.matches || phoneQuery.matches || event.target.closest('a, button, .vend-case')) return;
  tremble(event.clientX - caseEl.getBoundingClientRect().left, FLICKER.slice(FLICKER.indexOf('q')));
}

/* ---- start ----------------------------------------------------------------- */

export function mount(element, state) {
  dock = element;
  links = state.links;
  tabs = ['all', ...state.groups];
  shuffleLooks(links);

  dock.querySelector('.dock-head').append(rimEl, badgeEl, displayEl);
  dock.append(dots, fizzEl, caseEl);
  showLauncher = addLauncher(dock);
  renderFilters(dock.querySelector('.filters'), state.groups, pickTab);
  updateLauncher();
  say();

  dock.addEventListener('pointerdown', onCabinetPress);
  phoneQuery.addEventListener('change', () => { updateLauncher(); dirty = true; });
  stillQuery.addEventListener('change', () => { dirty = true; });
  addEventListener('resize', () => { dirty = true; });
  requestAnimationFrame(tick);
}
