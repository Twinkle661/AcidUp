/*
  Link dock controller (core layout: "ticker")
  ---------------------------------------------------------------------------
  1. Fetch /api/state once (groups in display order, links with resolved icons).
  2. Build category filter buttons and the duplicated ticker list.
  3. Animate the ticker with auto-scroll plus wheel-driven inertia.

  Tiles are built with DOM APIs (textContent / setAttribute), never innerHTML,
  because link names and URLs are now editable from the browser.
*/

/* Links are flattened with their group name; GROUPS keeps state.json order. */
let LINKS = [];
let GROUPS = [];

async function loadLinks() {
  const res = await fetch('/api/state', { cache: 'no-store' });
  if (!res.ok) throw new Error(`GET /api/state: HTTP ${res.status}`);
  const state = await res.json();
  GROUPS = state.groups.map((group) => group.name);
  return state.groups.flatMap((group) => (group.links || []).map((link) => ({ ...link, group: group.name })));
}

/* Main DOM anchors. Ticker rows are intentionally empty in HTML and filled here. */
const tickerWrap = document.querySelector('.ticker-wrap');
const filtersEl = document.querySelector('.filters');
const tickerRows = [
  { el: document.querySelector('.ticker-a'), links: [], loopWidth: 0, x: 0, baseSpeed: 0.36 },
  { el: document.querySelector('.ticker-b'), links: [], loopWidth: 0, x: 0, baseSpeed: -0.27 }
];

/* Compact hostname for tile metadata; malformed URLs fall back to the raw string. */
const domainFromUrl = (url) => {
  try { return new URL(url).hostname.replace('www.', ''); }
  catch { return url; }
};

/* Small element factory: el('span', { class: 'x' }, child, 'text'). */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function arrowIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tile-arrow');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M7 17L17 7', 'M9 7H17V15']) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'square');
    svg.append(path);
  }
  return svg;
}

/*
  One link tile. The whole tile is the link; contents stay compact so the dock
  behaves like a slim two-row launcher. iconUrl is resolved server-side
  (manual icon, else fetched favicon); without one the frame stays empty.
*/
function makeTile(item) {
  const frame = el('span', { class: 'tile-icon-frame', 'aria-hidden': 'true' });
  if (item.iconUrl) {
    const img = el('img', { class: 'tile-icon', src: item.iconUrl, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => { img.hidden = true; });
    frame.append(img);
  }
  return el('a', { class: 'link-tile', href: item.url, target: '_self', rel: 'noopener noreferrer', 'aria-label': `Open ${item.name}` },
    frame,
    el('div', { class: 'tile-copy' },
      el('span', { class: 'tile-name' }, item.name),
      el('span', { class: 'tile-domain' }, domainFromUrl(item.url))),
    arrowIcon());
}

/* One category tab. data-filter stores the group key; the label is display text. */
function makeFilterButton(filter, label, active) {
  return el('button', {
    class: `filter-btn${active ? ' is-active' : ''}`,
    type: 'button',
    'data-filter': filter,
    role: 'tab',
    'aria-selected': String(active)
  }, label);
}

/* "All" first and active, then one tab per group. */
function renderFilters() {
  filtersEl.replaceChildren(
    makeFilterButton('all', 'All', true),
    ...GROUPS.map((group) => makeFilterButton(group, group.charAt(0).toUpperCase() + group.slice(1), false))
  );
  filterButtons = [...filtersEl.querySelectorAll('.filter-btn')];
  bindFilterButtons();
}

let filterButtons = [];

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

/* Visual active class and aria-selected are updated together so they cannot drift. */
function bindFilterButtons() {
  filterButtons.forEach((button) => {
    button.addEventListener('click', () => {
      activeFilter = button.dataset.filter;
      filterButtons.forEach((btn) => {
        const active = btn === button;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderTicker();
    });
  });
}

async function bootLinks() {
  try {
    LINKS = await loadLinks();
  } catch (error) {
    console.error('dock: could not load links', error);
    LINKS = [];
  }
  renderFilters();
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
