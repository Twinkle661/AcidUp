/*
  Shared by the dock layouts (dock.js, vending.js)
  ---------------------------------------------------------------------------
  Loads the links, builds a link tile, and builds the category tabs.

  Everything is built with DOM APIs (textContent / setAttribute), never
  innerHTML, because link names and URLs are editable from the browser.
*/

/* Links flattened with their group name, plus group names in state.json order. */
export async function loadLinks() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error(`GET /api/state: HTTP ${res.status}`);
    const state = await res.json();
    return {
      groups: state.groups.map((group) => group.name),
      links: state.groups.flatMap((group) => (group.links || []).map((link) => ({ ...link, group: group.name })))
    };
  } catch (error) {
    console.error('dock: could not load links', error);
    return { groups: [], links: [] };
  }
}

/* Compact hostname for tile metadata; malformed URLs fall back to the raw string. */
export const domainFromUrl = (url) => {
  try { return new URL(url).hostname.replace('www.', ''); }
  catch { return url; }
};

/* Small element factory: el('span', { class: 'x' }, child, 'text'). */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

export const SVG_NS = 'http://www.w3.org/2000/svg';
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
export function makeTile(item) {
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

export const groupLabel = (group) => group.charAt(0).toUpperCase() + group.slice(1);

/*
  "All" first and active, then one tab per group. onPick gets "all" or a group
  name. Active class and aria-selected are set together so they cannot drift.
*/
export function renderFilters(container, groups, onPick) {
  const buttons = [
    makeFilterButton('all', 'All', true),
    ...groups.map((group) => makeFilterButton(group, groupLabel(group), false))
  ];
  buttons.forEach((button) => button.addEventListener('click', () => {
    buttons.forEach((btn) => {
      const active = btn === button;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    onPick(button.dataset.filter);
  }));
  container.replaceChildren(...buttons);
}
