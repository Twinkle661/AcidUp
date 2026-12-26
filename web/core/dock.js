/*
  Link dock controller (core layout: "ticker")
  ---------------------------------------------------------------------------
  1. Fetch /api/state once (groups in display order, links with resolved icons).
  2. Build category filter buttons and the duplicated ticker list.
  3. Animate the ticker with auto-scroll plus wheel-driven inertia.
*/

import { loadLinks, makeTile, renderFilters } from './links.js';

let LINKS = [];

/* Main DOM anchors. Ticker rows are intentionally empty in HTML and filled here. */
const tickerWrap = document.querySelector('.ticker-wrap');
const filtersEl = document.querySelector('.filters');
const tickerRows = [
  { el: document.querySelector('.ticker-a'), links: [], loopWidth: 0, x: 0, baseSpeed: 0.36 },
  { el: document.querySelector('.ticker-b'), links: [], loopWidth: 0, x: 0, baseSpeed: -0.27 }
];

/*
  Ticker state.
  activeFilter: current category key, or "all".
  wheelVelocity: temporary extra speed injected by mouse/trackpad wheel.
  hoverSlow: true while pointer is over the ticker rows, slowing auto motion.
*/
let activeFilter = 'all';
let filteredLinks = [];
let wheelVelocity = 0;
let hoverSlow = false;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Phones get a static, vertically scrollable launcher instead of the moving ticker. */
const mobileQuery = window.matchMedia('(max-width: 640px)');
let isMobileLauncher = mobileQuery.matches;

function getFilteredLinks() {
  return activeFilter === 'all' ? LINKS : LINKS.filter((item) => item.group === activeFilter);
}

/* Render enough repeated tiles for short categories to fill the visible ticker. */
function repeatForTicker(items, minLength = 10) {
  if (!items.length) return [];
  const repeated = [];
  while (repeated.length < minLength || repeated.length < items.length * 2) repeated.push(...items);
  return repeated;
}

/*
  Rebuild ticker contents after initial load or filter changes.
  Desktop repeats alternating rows for seamless motion; mobile keeps the same
  alternating split but renders one copy per column as a static launcher grid.
*/
function renderTicker() {
  filteredLinks = getFilteredLinks();
  const rows = [
    filteredLinks.filter((_, index) => index % 2 === 0),
    filteredLinks.filter((_, index) => index % 2 === 1)
  ];

  if (isMobileLauncher) {
    tickerRows.forEach((row, index) => {
      row.links = rows[index];
      row.loopWidth = 0;
      row.x = 0;
      row.el.replaceChildren(...row.links.map(makeTile));
      row.el.style.transform = 'none';
    });
    wheelVelocity = 0;
    return;
  }

  if (!rows[1].length) rows[1] = [...rows[0]];

  tickerRows.forEach((row, index) => {
    row.links = rows[index];
    row.el.replaceChildren(...repeatForTicker(row.links).map(makeTile));
  });

  /* Wait one frame so newly inserted tiles have real widths before measuring. */
  requestAnimationFrame(measureLoops);

  /* Reset motion when the category changes so users start from a readable position. */
  wheelVelocity = 0;
  tickerRows.forEach((row, index) => {
    row.x = index === 0 ? 0 : -72;
    row.el.style.transform = `translate3d(${row.x}px, 0, 0)`;
  });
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

async function bootLinks() {
  const { links, groups } = await loadLinks();
  LINKS = links;
  renderFilters(filtersEl, groups, (filter) => {
    activeFilter = filter;
    renderTicker();
  });
  renderTicker();
}

bootLinks();

/* Re-measure on resize (and once fonts settle) because tile widths can change. */
window.addEventListener('resize', measureLoops);
document.fonts?.ready.then(measureLoops);

mobileQuery.addEventListener('change', (event) => {
  isMobileLauncher = event.matches;
  renderTicker();
});

/* iOS Safari only applies :active on touch when a touch listener exists. */
document.addEventListener('touchstart', () => {}, { passive: true });

tickerWrap.addEventListener('pointerenter', () => { hoverSlow = true; });
tickerWrap.addEventListener('pointerleave', () => { hoverSlow = false; });

/*
  Wheel: preventDefault keeps vertical wheel motion from fighting the
  single-screen page; the larger of deltaX/deltaY lets trackpads and wheels
  both work; velocity is clamped so one violent scroll cannot launch the ticker.
*/
tickerWrap.addEventListener('wheel', (event) => {
  if (isMobileLauncher) return;
  event.preventDefault();
  const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  wheelVelocity += delta * 0.018;
  wheelVelocity = Math.max(Math.min(wheelVelocity, 28), -28);
}, { passive: false });

/* Transform-only motion; each row keeps its own position and loop width. */
function animateTicker() {
  if (!reduceMotion && !isMobileLauncher) {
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

animateTicker();
