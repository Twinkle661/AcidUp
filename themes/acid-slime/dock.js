/*
  Acid Slime — dock: two rows of link tiles, scrolling in opposite directions
  ---------------------------------------------------------------------------
  Auto-scroll plus wheel-driven inertia. Each row holds its list more than once
  so that it can wrap unnoticed. Phones get core's launcher instead.
*/

import { addLauncher, el, makeTile, phoneQuery, renderFilters } from '/core/dock-kit.js';

const tickerRows = [
  { el: el('nav', { class: 'ticker ticker-a', 'aria-label': 'Pinned websites row one' }), links: [], loopWidth: 0, x: 0, baseSpeed: 0.36 },
  { el: el('nav', { class: 'ticker ticker-b', 'aria-label': 'Pinned websites row two' }), links: [], loopWidth: 0, x: 0, baseSpeed: -0.27 }
];
const tickerWrap = el('div', { class: 'ticker-wrap' }, ...tickerRows.map((row) => row.el));

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let wheelVelocity = 0;   /* temporary extra speed from the wheel or trackpad */
let hoverSlow = false;   /* the pointer is over the rows: slow down */

/* Render enough repeated tiles for short categories to fill the visible ticker. */
function repeatForTicker(items, minLength = 10) {
  if (!items.length) return [];
  const repeated = [];
  while (repeated.length < minLength || repeated.length < items.length * 2) repeated.push(...items);
  return repeated;
}

/* Alternate the links over the two rows and start from a readable position. */
function renderTicker(links) {
  const rows = [
    links.filter((_, index) => index % 2 === 0),
    links.filter((_, index) => index % 2 === 1)
  ];
  if (!rows[1].length) rows[1] = [...rows[0]];

  wheelVelocity = 0;
  tickerRows.forEach((row, index) => {
    row.links = rows[index];
    row.el.replaceChildren(...repeatForTicker(row.links).map(makeTile));
    row.x = index === 0 ? 0 : -72;
    row.el.style.transform = `translate3d(${row.x}px, 0, 0)`;
  });

  /* Wait one frame so newly inserted tiles have real widths before measuring. */
  requestAnimationFrame(measureLoops);
}

/* Measure exactly one copy of the list: the wrap point for seamless looping. */
function measureRow(row) {
  const tiles = [...row.el.children].slice(0, row.links.length);
  const styles = getComputedStyle(row.el);
  const gap = parseFloat(styles.columnGap || styles.gap || 0);
  row.loopWidth = tiles.reduce((sum, tile) => sum + tile.getBoundingClientRect().width, 0) + Math.max(0, tiles.length - 1) * gap;
}

function measureLoops() {
  tickerRows.forEach(measureRow);
}

/* Transform-only motion; each row keeps its own position and loop width. */
function animateTicker() {
  if (!reduceMotion && !phoneQuery.matches) {
    const hoverScale = hoverSlow ? 0.3 : 1;
    tickerRows.forEach((row, index) => {
      if (!row.loopWidth) return;
      const wheelPush = index === 0 ? wheelVelocity : wheelVelocity * 0.72;
      row.x -= row.baseSpeed * hoverScale + wheelPush;
      if (row.x <= -row.loopWidth) row.x += row.loopWidth;
      if (row.x > 0) row.x -= row.loopWidth;
      row.el.style.transform = `translate3d(${row.x}px, 0, 0)`;
    });
    /* Friction: each frame keeps 92% of the wheel impulse, for an inertial glide. */
    wheelVelocity *= 0.92;
  }
  requestAnimationFrame(animateTicker);
}

/*
  Wheel: preventDefault keeps vertical wheel motion from fighting the
  single-screen page; the larger of deltaX/deltaY lets trackpads and wheels
  both work; velocity is clamped so one violent scroll cannot launch the ticker.
*/
function onWheel(event) {
  event.preventDefault();
  const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  wheelVelocity += delta * 0.018;
  wheelVelocity = Math.max(Math.min(wheelVelocity, 28), -28);
}

export function mount(dock, { groups, links }) {
  let tab = 'all';
  dock.append(tickerWrap);
  const showLauncher = addLauncher(dock);

  const render = () => {
    const shown = tab === 'all' ? links : links.filter((link) => link.group === tab);
    tickerWrap.hidden = phoneQuery.matches;
    showLauncher(phoneQuery.matches ? shown : null);
    if (!phoneQuery.matches) renderTicker(shown);
  };

  renderFilters(dock.querySelector('.filters'), groups, (picked) => { tab = picked; render(); });
  render();
  phoneQuery.addEventListener('change', render);

  /* Tile widths change with the window and once fonts have loaded. */
  addEventListener('resize', measureLoops);
  document.fonts?.ready.then(measureLoops);

  tickerWrap.addEventListener('pointerenter', () => { hoverSlow = true; });
  tickerWrap.addEventListener('pointerleave', () => { hoverSlow = false; });
  tickerWrap.addEventListener('wheel', onWheel, { passive: false });
  animateTicker();
}
