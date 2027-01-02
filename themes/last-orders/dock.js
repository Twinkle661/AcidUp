/*
  Last Orders — dock: a vending machine's screen
  ---------------------------------------------------------------------------
  Lit shelves of links, the categories beside them, and the picked link large at
  the bottom. Pointing at a category opens it, except on the way to the links
  (see pickOnHover). Everything is ordinary DOM; background.js paints it onto the glass
  (paint.js lists the CSS it understands and what the data attributes mean).

  Icons are printed in dark ink on the lamps, whatever their own colours. That
  needs their pixels, so an icon from another site that does not allow it (CORS)
  is replaced by the link's first letter.
*/

import { domainFromUrl, el, phoneQuery, renderFilters } from '/core/dock-kit.js';

const ICON = 128;            /* px, icons are redrawn at this size */
const REST = 500;            /* ms of stillness that turn passing over a category into choosing it */
const TREMOR = 6;            /* px to the right that do not count as turning back */
const STEEPEST = 1.75;       /* about 60 degrees: a pointer climbing or falling faster is going through the list */
const INK = [28, 5, 3], LINE = [255, 67, 56];

export function mount(dock, { groups, links }) {
  dock.setAttribute('data-frost', '');

  const stock = el('span', { class: 'stock' });
  dock.querySelector('.dock-heading').append(stock);

  const shelves = el('nav', { class: 'shelves', 'aria-label': 'Pinned websites' });
  const drawing = el('canvas', { class: 'pick-icon', 'aria-hidden': 'true', width: ICON, height: ICON });
  const name = el('p', { class: 'pick-name' }), host = el('p', { class: 'pick-host' });
  /* Repeats the lit cell for the pointer; the keyboard and screen readers have that cell already. */
  const open = el('a', { class: 'pick-open', rel: 'noopener noreferrer', tabindex: '-1', 'aria-hidden': 'true' }, 'Open');
  const pick = el('div', { class: 'pick' }, drawing, el('div', { class: 'pick-copy' }, name, host), open);
  dock.append(shelves, pick);

  const cells = new Map(links.map((link) => [link, makeCell(link)]));
  let picked = null;

  function choose(link) {
    if (link === picked) return;
    cells.get(picked)?.node.classList.remove('is-picked');
    picked = link;
    pick.hidden = !link;
    if (!link) return;
    const cell = cells.get(link);
    cell.node.classList.add('is-picked');
    name.textContent = link.name;
    host.textContent = domainFromUrl(link.url);
    open.href = link.url;
    cell.pixels.then((pixels) => { if (picked === link) show(drawing, outline(pixels)); });
  }

  for (const [link, { node }] of cells) {
    node.addEventListener('pointerenter', () => choose(link));
    node.addEventListener('focus', () => choose(link));
  }

  function fill(tab) {
    const shown = tab === 'all' ? links : links.filter((link) => link.group === tab);
    stock.textContent = `${shown.length} in stock`;
    shelves.classList.toggle('is-group', tab !== 'all');
    shelves.replaceChildren(...shown.map((link) => cells.get(link).node));
    shelves.scrollTop = 0;
    choose(shown[0] ?? null);
  }
  const filters = dock.querySelector('.filters');
  renderFilters(filters, groups, fill);
  pickOnHover(filters, shelves);
  fill('all');
}

/*
  Pointing at a category picks it. The links are to the left of the list, so the
  way to them often crosses other categories. The safe triangle covers that way:
  from where the pointer last was on the open category to the top and bottom of
  the links. Inside it, and not turning back, a category opens only once the
  pointer rests on it. Clicks, touch and the keyboard work as before.
*/
function pickOnHover(filters, shelves) {
  let apex = null, furthest = 0, timer = 0;   /* furthest: the leftmost x since the apex */

  const start = (p) => { apex = p; furthest = p.x; };

  function inside(p) {
    if (!apex || !shelves.lastElementChild) return false;
    const along = apex.x - p.x;
    furthest = Math.min(furthest, p.x);
    if (along <= 0 || p.x > furthest + TREMOR) return false;
    const view = shelves.getBoundingClientRect();
    const reach = Math.max(1, apex.x - view.right);
    const bottom = Math.min(view.bottom, shelves.lastElementChild.getBoundingClientRect().bottom);
    const up = Math.min(STEEPEST, Math.max(0, apex.y - view.top) / reach);
    const down = Math.min(STEEPEST, Math.max(0, bottom - apex.y) / reach);
    return p.y >= apex.y - 4 - up * along && p.y <= apex.y + 4 + down * along;
  }

  filters.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || phoneQuery.matches) return;
    clearTimeout(timer);
    const p = { x: event.clientX, y: event.clientY };
    const button = event.target.closest('.filter-btn');
    const pick = () => { start(p); button.click(); };
    if (button?.classList.contains('is-active')) start(p);
    else if (button && inside(p)) timer = setTimeout(pick, REST);
    else if (button) pick();
  });
  filters.addEventListener('pointerleave', () => { clearTimeout(timer); apex = null; });
  filters.addEventListener('click', () => clearTimeout(timer));
}

function makeCell(link) {
  const icon = el('canvas', { class: 'cell-icon', 'aria-hidden': 'true', width: ICON, height: ICON });
  const node = el('a', { class: 'cell', href: link.url, rel: 'noopener noreferrer' },
    el('span', { class: 'lamp', 'data-lamp': '' }, icon),
    el('span', { class: 'cell-name' }, link.name));
  const pixels = readIcon(link);
  pixels.then((data) => show(icon, tint(data, INK)));
  return { node, pixels };
}

/* ---- icons ----------------------------------------------------------------- */

function sheet() {
  const canvas = el('canvas', { width: ICON, height: ICON });
  return canvas.getContext('2d', { willReadFrequently: true });
}

function show(canvas, image) {
  canvas.getContext('2d').putImageData(image, 0, 0);
  /* Drawing changes no attribute, so say so: the background repaints when the DOM changes. */
  canvas.dataset.drawn = String(Number(canvas.dataset.drawn ?? 0) + 1);
}

/* How much ink each pixel takes, in the alpha channel. */
async function readIcon(link) {
  const x = sheet();
  try {
    if (!link.iconUrl) throw new Error('no icon');
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = link.iconUrl;
    await image.decode();
    const fit = ICON / Math.max(image.naturalWidth || 1, image.naturalHeight || 1);
    const w = (image.naturalWidth || 1) * fit, h = (image.naturalHeight || 1) * fit;
    x.imageSmoothingQuality = 'high';
    x.drawImage(image, (ICON - w) / 2, (ICON - h) / 2, w, h);
    return ink(x.getImageData(0, 0, ICON, ICON));
  } catch {
    await document.fonts.load(`900 ${ICON}px Tektur`).catch(() => {});
    x.font = `900 ${ICON * 0.9}px Tektur, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(([...link.name.trim()][0] ?? '?').toUpperCase(), ICON / 2, ICON * 0.54);
    return x.getImageData(0, 0, ICON, ICON);
  }
}

/* Dark parts of the icon become ink and light parts stay bare. An icon that is nearly all light is printed as a negative. */
function ink(image) {
  const { data } = image, light = new Float32Array(data.length / 4);
  let cover = 0, printed = 0;
  for (let i = 0; i < light.length; i++) {
    const at = i * 4, alpha = data[at + 3] / 255;
    light[i] = (data[at] * 0.3 + data[at + 1] * 0.59 + data[at + 2] * 0.11) / 255;
    cover += alpha;
    printed += alpha * (1 - light[i]);
  }
  const negative = printed < cover * 0.12;
  const amounts = light.map((value) => (negative ? value : 1 - value));
  /* A pastel logo should print as dark as a black one: scale so that its darkest tenth is solid. */
  const solid = amounts.filter((_, i) => data[i * 4 + 3] > 127).sort();
  const full = Math.max(0.3, solid[Math.floor(solid.length * 0.9)] ?? 1);
  for (let i = 0; i < light.length; i++) data[i * 4 + 3] *= Math.min(1, amounts[i] / full);
  return image;
}

function tint(image, [r, g, b]) {
  const out = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
  for (let i = 0; i < out.data.length; i += 4) { out.data[i] = r; out.data[i + 1] = g; out.data[i + 2] = b; }
  return out;
}

/* Only the edges of the ink, as a glowing line drawing. */
function outline(image) {
  const { width, height, data } = image, out = new ImageData(width, height);
  const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * 4 + 3]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.hypot(at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1));
      out.data.set([...LINE, Math.min(255, edge * 1.1)], (y * width + x) * 4);
    }
  }
  return out;
}
