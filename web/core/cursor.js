/*
  Mouse pointer
  ---------------------------------------------------------------------------
  Shows a pointer made of four images (cursor.json: default, link, grab,
  grabbing). The browser still draws it as a real CSS cursor, so it never lags
  behind the mouse, whatever the background does.

  Each state becomes a custom property on <html>: --cursor-default,
  --cursor-link, --cursor-grab, --cursor-grabbing. Stylesheets say where each
  one shows, with the plain keyword as fallback:

    cursor: var(--cursor-grab, grab);

  Browsers play no animation inside a cursor image, so the frames are cut from
  a strip once, and the property is moved from one to the next. Only the state
  under the mouse moves, and nothing runs while the mouse is off the page.

  The start page names its pointer in <html data-cursor>, the URL of the
  pointer's directory. /admin calls useCursor() itself.
*/

const SIZE = 32; /* CSS px */
const KEYWORD = { default: 'auto', link: 'pointer', grab: 'grab', grabbing: 'grabbing' };
const root = document.documentElement;
const stillQuery = matchMedia('(prefers-reduced-motion: reduce)');

let shown = null;    /* URL of the pointer in use, or being loaded */
let states = {};     /* name → { frames: [css value], seconds, at } */
let target = null;   /* element under the mouse */
let timer = 0;

/* One strip → one CSS cursor per frame, sharp on any screen. */
async function cut(url, name, { hotspot = [0, 0], frames = 1, seconds = 0 }) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const strip = await createImageBitmap(await res.blob());
  const side = strip.height;
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  const pen = canvas.getContext('2d');
  const out = Array.from({ length: frames }, (_, i) => {
    pen.clearRect(0, 0, side, side);
    pen.drawImage(strip, i * side, 0, side, side, 0, 0, side, side);
    return `image-set(url("${canvas.toDataURL()}") ${side / SIZE}x) ${hotspot.join(' ')}, ${KEYWORD[name]}`;
  });
  strip.close();
  return { frames: out, seconds, at: -1 };
}

function show(name) {
  const state = states[name];
  const count = state.frames.length;
  const at = stillQuery.matches ? 0 : Math.floor(performance.now() / 1000 / state.seconds * count) % count || 0;
  if (at === state.at) return;
  state.at = at;
  root.style.setProperty(`--cursor-${name}`, state.frames[at]);
}

/* Every value ends in its keyword, which tells the state in use from the
   computed style: hover, :active and theme CSS are all accounted for. */
function stateUnderMouse() {
  const keyword = getComputedStyle(target).cursor.split(/[\s,]+/).at(-1);
  return Object.keys(states).find((name) => KEYWORD[name] === keyword);
}

function tick() {
  clearTimeout(timer);
  if (!target || stillQuery.matches) return;
  const name = target.isConnected ? stateUnderMouse() : null;
  if (name) show(name);
  const { frames, seconds } = states[name] ?? { frames: [0], seconds: 0.1 };
  timer = setTimeout(tick, frames.length > 1 ? Math.max(16, seconds / frames.length * 1000) : 100);
}

function clear() {
  clearTimeout(timer);
  for (const name of Object.keys(KEYWORD)) root.style.removeProperty(`--cursor-${name}`);
  states = {};
}

/* base: URL of the pointer's directory, ending in "/"; null for the system's. */
export async function useCursor(base) {
  if (base === shown) return;
  shown = base;
  if (!base) { clear(); return; }
  try {
    const dir = new URL(base, location.href);
    const res = await fetch(new URL('cursor.json', dir));
    if (!res.ok) throw new Error(`cursor.json: HTTP ${res.status}`);
    const manifest = await res.json();
    const loaded = await Promise.all(Object.keys(KEYWORD)
      .filter((name) => manifest.states[name])
      .map(async (name) => [name, await cut(new URL(manifest.states[name].image, dir), name, manifest.states[name])]));
    if (shown !== base) return; /* another one was picked meanwhile */
    clear();
    states = Object.fromEntries(loaded);
    Object.keys(states).forEach(show);
    tick();
  } catch (error) {
    if (shown === base) clear();
    console.warn('cursor: could not load the pointer; showing the system one.', error);
  }
}

addEventListener('pointerover', (event) => {
  if (event.pointerType === 'touch') return;
  const idle = !target;
  target = event.target;
  if (idle) tick();
}, { passive: true });
root.addEventListener('pointerleave', () => { target = null; });
stillQuery.addEventListener('change', () => { Object.keys(states).forEach(show); tick(); });

if (root.dataset.cursor) useCursor(root.dataset.cursor);
