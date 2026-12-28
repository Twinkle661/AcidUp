/*
  Vitriol — dock: an eclipse
  ---------------------------------------------------------------------------
  The groups are listed on the dark disc. The ring reaches in to hold the chosen
  one, and its links hang from that point as beads on a chain. Pointing at a
  group chooses it, except on the way to the links (see `inside`).

  Words are DOM; the metal is drawn by background.js from mercury.js. Without a
  background theme.css draws a plain ring. Phones get core's launcher and tabs.
*/

import { addLauncher, el, groupLabel, phoneQuery, renderFilters, SVG_NS } from '/core/dock-kit.js';
import { mercury, STAGE } from './mercury.js';

const { hole: HOLE, chain: CHAIN } = STAGE;
const LINK_X = 240;
const LINK_STEP = 38;
const FIELD = { x: 164, y: 424, r: 268 };   /* names are cut short at its rim, well into the fade in dock.css */
const SLACK = 18;             /* a name this little too long just fades: "…" would cost more letters than it saves */
const LEGIBLE = 50;           /* room a name needs to be worth pointing at */
const FIRST = 41;             /* from the hook to the nearest link */
const ROW = 56;               /* between groups; less when there are many */
const NAME = { rest: 42, metal: 49, widest: 172, smallest: 0.62 };
const REST = 0.34;            /* seconds of stillness that turn passing over a group into choosing it */
const REMEMBER = 'vitriol-group';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* x of the disc's right edge at height y */
const edge = (y) => { const q = HOLE.r ** 2 - (y - HOLE.y) ** 2; return q > 0 ? HOLE.x + Math.sqrt(q) : -999; };

/* Offset from the hook of the link at place t: under it from 0 up, over it from -1 down. */
const drop = (t) => (t >= 0 ? FIRST + LINK_STEP * t : t <= -1 ? -FIRST + LINK_STEP * (t + 1) : -FIRST + 2 * FIRST * (t + 1));

function recall(names) {
  try { return Math.max(0, names.indexOf(localStorage.getItem(REMEMBER))); } catch { return 0; }
}

/* The dock's title, set along the inside of the ring like the legend on a coin. */
function legend(text) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'legend');
  svg.setAttribute('viewBox', `0 0 ${STAGE.width} ${STAGE.height}`);
  svg.setAttribute('aria-hidden', 'true');
  const r = HOLE.r - 40;
  const path = document.createElementNS(SVG_NS, 'path');
  path.id = 'legend-path';
  path.setAttribute('d', `M${HOLE.x - r} ${HOLE.y}A${r} ${r} 0 0 1 ${HOLE.x + r} ${HOLE.y}`);
  path.setAttribute('fill', 'none');
  const line = document.createElementNS(SVG_NS, 'text');
  const run = document.createElementNS(SVG_NS, 'textPath');
  run.setAttribute('href', '#legend-path');
  run.setAttribute('startOffset', '55%');
  run.setAttribute('text-anchor', 'middle');
  run.textContent = text;
  line.append(run);
  svg.append(path, line);
  return svg;
}

function buildEclipse(dock, { groups, links }) {
  const names = groups.filter((group) => links.some((link) => link.group === group));
  const row = Math.min(ROW, 440 / Math.max(1, names.length - 1));
  const home = (i) => HOLE.y + (i - (names.length - 1) / 2) * row;

  const buttons = names.map((name, i) => el('button', { class: 'group', type: 'button', role: 'tab', id: `group-${i}`, 'aria-controls': `links-${i}`, 'aria-label': groupLabel(name), title: groupLabel(name) }, groupLabel(name)));
  const anchors = names.map((name) => links.filter((link) => link.group === name).map((link) =>
    el('a', { class: 'bead-link', href: link.url, rel: 'noopener noreferrer', title: link.name }, link.name)));
  /* Each panel follows its tab, so the keyboard goes from a group to its links. */
  const stage = el('div', { class: 'eclipse' }, legend(dock.querySelector('.dock-title').textContent),
    el('div', { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Link categories' },
      ...names.flatMap((_, i) => [buttons[i], el('div', { class: 'links', role: 'tabpanel', id: `links-${i}`, 'aria-labelledby': `group-${i}` }, ...anchors[i])])));
  dock.append(stage);

  let widths = [], sizes = [];
  const state = { chosen: recall(names), shown: -1, out: 0, hook: 0, vHook: 0, place: 0, placeTo: 0, full: false, hot: -1 };
  let plan = { place: 0, full: false };
  let clock = 0, apex = null, waiting = null, pointer = null, pulledAt = -9;
  const swell = anchors.map((list) => list.map(() => 0));

  /* From where links start to the rim of their field, at height y. */
  const room = (y) => { const q = FIELD.r ** 2 - (y - FIELD.y) ** 2; return q > 0 ? FIELD.x + Math.sqrt(q) - LINK_X : -999; };

  /* How many links must go above the hook to lose the least of their names. */
  function arrange(i) {
    let best = { lost: Infinity };
    for (let place = 0; place <= anchors[i].length; place++) {
      let lost = 0, full = false;
      widths[i].forEach((width, k) => {
        const space = room(home(i) + drop(k - place));
        const gone = space < Math.min(width, LEGIBLE);
        full ||= gone;
        lost += gone ? 10 : Math.max(0, 1 - space / width);
      });
      if (lost < best.lost - 1e-6) best = { lost, place, full };
    }
    return best;
  }

  function measure() {
    widths = anchors.map((list) => list.map((a) => { a.style.maxWidth = ''; return a.offsetWidth; }));
    const widest = NAME.widest * NAME.rest / NAME.metal;
    sizes = buttons.map((button, i) => {
      let text = button.textContent = groupLabel(names[i]);
      button.style.fontSize = `${NAME.rest}px`;
      const fit = Math.min(1, (row / ROW) * 1.12, Math.max(NAME.smallest, widest / Math.max(1, button.offsetWidth)));
      button.style.fontSize = `${NAME.rest * fit}px`;
      while (button.offsetWidth > widest + 1 && text.length > 1) {   /* offsetWidth is 0 on phones */
        text = [...text].slice(0, -1).join('');
        button.textContent = `${text.trimEnd()}…`;
      }
      return NAME.metal * fit;
    });
    const line = stage.querySelector('.legend text');
    line.style.fontSize = '';
    const length = phoneQuery.matches ? 0 : line.getComputedTextLength();
    if (length > 330) line.style.fontSize = `${21 * 330 / length}px`;
    plan = arrange(state.chosen);
    if (state.shown === state.chosen) Object.assign(state, { place: plan.place, placeTo: plan.place, full: plan.full });
  }

  function choose(i, from = null) {
    waiting = null;
    if (i === state.chosen) return;
    state.chosen = i;
    state.hot = -1;
    plan = arrange(i);
    apex = from;
    mark();
    try { localStorage.setItem(REMEMBER, names[i]); } catch { /* not remembered, still works */ }
  }

  function mark() {
    buttons.forEach((button, i) => {
      button.classList.toggle('is-chosen', i === state.chosen);
      button.setAttribute('aria-selected', String(i === state.chosen));
    });
    anchors.forEach((list, i) => list.forEach((a) => { a.tabIndex = i === state.chosen ? 0 : -1; }));
  }

  /* ---- pointer ---- */

  const locate = (event) => {
    const { x, y, scale } = mercury.stage;
    return { x: (event.clientX - x) / scale, y: (event.clientY - y) / scale };
  };
  const rowAt = (p) => (p.x < 0 || p.x > CHAIN - 6 ? -1 : names.findIndex((_, i) => Math.abs(p.y - home(i)) < row / 2));

  /*
    The safe triangle: from where the pointer left the chosen group to the two
    ends of its chain. Inside it the pointer is taken to be heading for a link,
    so the groups it crosses do not take over.
  */
  function inside(p) {
    if (!apex) return false;
    const y = home(state.chosen);
    const ys = anchors[state.chosen].map((_, k) => y + drop(k - state.placeTo)).filter((v) => edge(v) > LINK_X);
    const top = Math.min(y, ...ys) - 24, bottom = Math.max(y, ...ys) + 24;
    const x0 = apex.x - 10, along = (p.x - x0) / (CHAIN + 8 - x0);
    return along >= 0 && along <= 1
      && p.y >= apex.y - 5 + (top - apex.y) * along
      && p.y <= apex.y + 5 + (bottom - apex.y) * along;
  }

  function onMove(event) {
    if (event.pointerType === 'touch') return;
    const p = pointer = locate(event);
    waiting = null;
    if (p.x > CHAIN - 6) {
      state.hot = state.shown !== state.chosen ? -1 : anchors[state.chosen].findIndex((a, k) =>
        a.classList.contains('is-out') && Math.abs(p.y - a.y) < LINK_STEP / 2 && p.x < LINK_X + widths[state.chosen][k] + 24);
      return settle();
    }
    state.hot = -1;
    const over = rowAt(p);
    if (over === state.chosen) apex = p;
    else if (over >= 0) {
      if (inside(p)) waiting = { over, p, since: clock };
      else choose(over, p);
    }
    settle();
  }

  function onWheel(event) {
    const p = locate(event);
    if (!state.full || Math.hypot(p.x - HOLE.x, p.y - HOLE.y) > HOLE.r) return;
    event.preventDefault();
    state.placeTo = Math.max(plan.place, Math.min(anchors[state.chosen].length, state.placeTo + event.deltaY * 0.012));
    pulledAt = clock;
    settle();
  }

  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerleave', () => { waiting = pointer = null; state.hot = -1; settle(); });
  stage.addEventListener('wheel', onWheel, { passive: false });
  buttons.forEach((button, i) => {
    button.addEventListener('focus', () => { if (button.matches(':focus-visible')) { choose(i); settle(); } });
    button.addEventListener('click', () => { choose(i, pointer); settle(); });
  });
  anchors.forEach((list) => list.forEach((a, k) => {
    a.addEventListener('focus', () => { if (a.matches(':focus-visible')) { state.hot = k; settle(); } });
    a.addEventListener('blur', () => { if (!pointer) { state.hot = -1; settle(); } });
  }));

  /* ---- motion ---- */

  /* Damped spring in small fixed steps, so a slow frame cannot make it blow up. */
  function spring(key, speed, to, stiffness, damping, dt) {
    for (let left = dt; left > 0; left -= 0.008) {
      const step = Math.min(left, 0.008);
      state[speed] += ((to - state[key]) * stiffness - state[speed] * damping) * step;
      state[key] += state[speed] * step;
    }
  }

  /* The old chain is drawn up into the hook, the hook slides along the ring, the new chain drips out. */
  function tick(dt) {
    clock += dt;
    if (waiting && clock - waiting.since > REST) choose(waiting.over, waiting.p);

    if (state.shown !== state.chosen) {
      state.out = state.shown < 0 || calm.matches ? 0 : Math.max(0, state.out - dt * (9 + anchors[state.shown].length * 6));
      if (state.out <= 0) {
        if (state.shown < 0) state.hook = home(state.chosen);
        state.shown = state.chosen;
        Object.assign(state, { place: plan.place, placeTo: plan.place, full: plan.full });
      }
    }
    if (state.shown === state.chosen) state.out = calm.matches ? 99 : Math.min(anchors[state.shown].length + 2, state.out + dt * 8.5);

    if (clock - pulledAt > 0.18) state.placeTo = Math.round(state.placeTo);   /* let go: a bead settles on its place */
    state.place = calm.matches ? state.placeTo : state.place + (state.placeTo - state.place) * Math.min(1, dt * 14);
    if (calm.matches) state.hook = home(state.chosen);
    else spring('hook', 'vHook', home(state.chosen), 230, 23, dt);

    let up = 0, down = 0;
    const beads = [];
    anchors.forEach((list, i) => list.forEach((a, k) => {
      if (i !== state.shown) { a.classList.remove('is-out', 'is-hot'); a.style.opacity = 0; swell[i][k] = 0; return; }
      const place = k - state.place;
      const order = place >= 0 ? place : -place - 1;
      const q = Math.max(0, Math.min(1, (state.out - order) / 1.5));
      const fall = q <= 0 ? 0 : 1 + 2.1 * (q - 1) ** 3 + 1.1 * (q - 1) ** 2;   /* a little past its place, and back */
      const offset = drop(place) * fall;
      const y = a.y = state.hook + offset;
      const alpha = smooth(0.35, 0.95, q) * smooth(18, 40, Math.abs(offset)) * smooth(10, LEGIBLE, room(y));
      const hot = k === state.hot && state.shown === state.chosen;
      a.style.transform = `translate(${LINK_X}px, ${y - 20}px)`;
      a.style.opacity = alpha;
      const space = Math.max(LEGIBLE, room(state.hook + drop(place)));
      a.style.maxWidth = space + SLACK < widths[i][k] ? `${Math.floor(space)}px` : '';
      a.classList.toggle('is-out', alpha > 0.5 && room(y) >= Math.min(widths[i][k], LEGIBLE));
      a.classList.toggle('is-hot', hot);
      swell[i][k] += ((hot ? 1 : 0) - swell[i][k]) * (calm.matches ? 1 : Math.min(1, dt * 12));
      const radius = (3.2 + 3.4 * alpha + 4.4 * swell[i][k]) * Math.min(1, q * 2) * smooth(168, 206, y) * smooth(680, 642, y);
      if (q > 0.02) { down = Math.max(down, offset); up = Math.min(up, offset); }
      if (radius > 0.4) beads.push(y, radius);
    }));

    /* The cast name cools as the ring lets go of it, and the next one melts in. */
    const words = mercury.words.filter((word) => word.alpha > 0.01 || word.i === state.chosen);
    if (!words.some((word) => word.i === state.chosen)) words.push({ i: state.chosen, alpha: 0 });
    for (const word of words) {
      const to = word.i === state.chosen ? 1 : 0;
      word.alpha = calm.matches ? to : word.alpha + Math.sign(to - word.alpha) * Math.min(Math.abs(to - word.alpha), dt * 6);
      Object.assign(word, { text: buttons[word.i].textContent, size: sizes[word.i], y: home(word.i) });
    }
    buttons.forEach((button, i) => {
      button.style.transform = `translate(42px, ${home(i) - 24}px)`;
      button.style.setProperty('--cast', words.find((word) => word.i === i)?.alpha ?? 0);
    });

    mercury.words = words.sort((a, b) => a.alpha - b.alpha).slice(-2);
    mercury.hook = state.hook;
    /* A chain longer than the disc runs on into the ring: there is more to pull. */
    mercury.chain = [Math.max(100, state.hook + up - (up ? 28 : 0)), Math.min(746, state.hook + down + (down ? 32 : 0))];
    mercury.beads = beads;
  }

  /* Reduced motion has no frames: every change is one step to where things end up. */
  let settling = 0;
  function settle() {
    if (!calm.matches || settling) return;
    settling = requestAnimationFrame(() => { settling = 0; tick(1); mercury.redraw?.(); });
  }

  function place() {
    const wide = !phoneQuery.matches;
    const scale = Math.max(0.6, Math.min(2, innerWidth / 1440, innerHeight / STAGE.height));
    mercury.stage = wide ? { x: 0, y: (innerHeight - STAGE.height * scale) / 2, scale } : null;
    stage.style.transform = wide ? `translateY(${mercury.stage.y}px) scale(${scale})` : '';
  }

  mark();
  place();
  measure();
  tick(0);
  settle();
  mercury.tick = tick;
  addEventListener('resize', () => { place(); settle(); });
  phoneQuery.addEventListener('change', () => { place(); measure(); settle(); });
  document.fonts?.ready.then(() => { measure(); settle(); });

  let last = 0;
  (function run(now) {
    requestAnimationFrame(run);
    const dt = Math.min((now - last) / 1000 || 0, 0.05);
    last = now;
    if (!calm.matches && !phoneQuery.matches && now - mercury.driven > 200) tick(dt);
  })(0);
}

/* Phones: core's tabs and grid. */
function buildPhone(dock, { groups, links }) {
  let tab = 'all';
  const show = addLauncher(dock);
  const render = () => show(phoneQuery.matches ? links.filter((link) => tab === 'all' || link.group === tab) : null);
  renderFilters(dock.querySelector('.filters'), groups, (picked) => { tab = picked; render(); });
  phoneQuery.addEventListener('change', render);
  render();
}

export function mount(dock, content) {
  if (content.links.length) buildEclipse(dock, content);
  buildPhone(dock, content);
  dispatchEvent(new Event('resize'));   /* the background may have measured before the dock was here */
}
