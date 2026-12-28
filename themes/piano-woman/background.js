/*
  Piano Woman — background: the bar car of a train that never arrives
  ---------------------------------------------------------------------------
  car.js is what is real, scenery.js what is outside, holograms.js what only
  looks real, and glitch.js decides when it stops looking real; tear.js does the
  same to the dock's windows. The camera is a head that turns toward the pointer.
  A click on the scene calls a big glitch, of everything in turn.
*/

import { makeCamera } from './camera.js';
import { loadLight, makeCar } from './car.js';
import { makeDisplay } from './display.js';
import { makeMesh } from './gl.js';
import { makeGlitch } from './glitch.js';
import { makeHolograms } from './holograms.js';
import { makeScenery } from './scenery.js';
import { makeTear } from './tear.js';

const MAX_FPS = 40;        /* the windows of the dock share the page */
const MAX_DPR = 1.5;
const OPENING = 3.2;       /* seconds for the lights to come on */
/* Seconds until the first glitch, and of calm between two; from and to. */
const SIGN_GLITCH = { first: [9, 13], rest: [9, 18] };
const COUNTER_GLITCH = { first: [5, 7], rest: [7, 13] };       /* David, or the drink he takes turns with */
const GROUP_GLITCH = { first: [6, 13], rest: [8, 16] };
const LONER_GLITCH = { first: [10, 20], rest: [12, 24] };
const SPREAD = 1.8;        /* after a click, all of them follow within so many seconds */
const STILL_AT = 3;        /* the moment shown with reduced motion */
const CHANGE = 0.55;       /* seconds for the glass to become David */
const DRINK = [1, 0.72, 0.06];
/* The drink takes the colour of the window whose link you point at: --hue in theme.css, as light. */
const DRINKS = [[1, 0.72, 0.04], [1, 0.13, 0.42], [0.56, 1, 0.04], [1, 0.30, 0.06], [0.02, 0.90, 0.72], [0.42, 0.30, 1]];

async function load(baseUrl, file, as) {
  const url = new URL(`assets/${file}`, baseUrl);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  return res[as]();
}

/* Drawn anew on every visit: one or two of the impostors keep to themselves, the rest fall into two groups. */
function dealGlitches(count) {
  const groups = [makeGlitch(GROUP_GLITCH), makeGlitch(GROUP_GLITCH)];
  const loners = Array.from({ length: Math.random() < 0.5 ? 1 : 2 }, () => makeGlitch(LONER_GLITCH));
  const hands = Array.from({ length: count }, (_, n) => loners[n] ?? groups[n % 2]);
  for (let i = count - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1));
    [hands[i], hands[other]] = [hands[other], hands[i]];
  }
  return hands;
}

export async function mount(canvas, { baseUrl }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is unavailable');

  const [light, index, bin] = await Promise.all([loadLight(baseUrl), load(baseUrl, 'meshes.json', 'json'), load(baseUrl, 'meshes.bin', 'arrayBuffer')]);
  const meshes = Object.fromEntries(Object.entries(index).map(([name, mesh]) => [name, makeMesh(gl, bin, mesh)]));
  const drawCar = makeCar(gl, light, meshes);
  const drawScenery = makeScenery(gl);
  const drawHolograms = makeHolograms(gl, meshes);
  const tearWindows = makeTear(gl, Math.min(devicePixelRatio || 1, MAX_DPR));

  const camera = makeCamera();
  const sign = makeGlitch(SIGN_GLITCH);
  const counter = makeGlitch(COUNTER_GLITCH);
  const parts = dealGlitches(meshes.impostors.parts.length - 1);
  const glitches = [...new Set([sign, counter, ...parts])];
  const placeDisplay = makeDisplay(document.querySelector('.hero-copy'));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let time = 0;
  let isDavid = false;
  let changedAt = -Infinity;
  counter.onHard = () => { isDavid = !isDavid; changedAt = time; };
  addEventListener('click', (event) => {
    if (calm.matches || event.target.closest('a, button, .window')) return;
    for (const glitch of glitches) glitch.strike(time + (glitch === counter ? 0 : Math.random() * SPREAD));
    tearWindows.strike(time);
  });

  let wanted = DRINK;
  const tint = [...DRINK];
  const pour = (event) => {
    const hue = event.target.closest?.('.window-list a')?.closest('.window').dataset.hue;
    wanted = DRINKS[hue] ?? DRINK;
  };
  addEventListener('pointerover', pour);
  addEventListener('focusin', pour);

  function render() {
    const dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    const width = Math.max(16, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(16, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    camera.resize(width, height);
    camera.follow(calm.matches);
    for (const glitch of glitches) {
      if (calm.matches) glitch.stop();
      else glitch.tick(time);
    }
    tint.forEach((v, i) => { tint[i] = v + (wanted[i] - v) * 0.12; });

    const lights = calm.matches ? 1 : Math.min(1, Math.max(0, (time - 0.15) / OPENING));
    const change = Math.min(1, (time - changedAt) / CHANGE);
    tearWindows(camera, { time, pixel: dpr, tall: meshes.impostorFilm.span[2], still: calm.matches });
    drawCar(camera, { load: lights, bare: parts.map((glitch) => glitch.bare) });
    drawScenery(camera, { time, load: lights });
    drawHolograms(camera, { time, load: lights, pixel: dpr, sign, parts, counter, david: isDavid ? change : 1 - change, tint });
    placeDisplay(camera, lights, dpr);
  }

  let frame = 0;
  let last = -Infinity;
  const start = performance.now();
  function draw(now) {
    if (!calm.matches) frame = requestAnimationFrame(draw);
    if (now - last < 1000 / MAX_FPS - 2) return;
    last = now;
    time = calm.matches ? STILL_AT : (now - start) / 1000;
    render();
  }

  function redraw() {
    cancelAnimationFrame(frame);
    last = -Infinity;
    draw(performance.now());
  }
  redraw();
  addEventListener('resize', redraw);
  calm.addEventListener('change', redraw);
}
