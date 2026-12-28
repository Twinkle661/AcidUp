/*
  Piano Woman — background: the bar car of a train that never arrives
  ---------------------------------------------------------------------------
  car.js is what is real, scenery.js what is outside, holograms.js what only
  looks real, and glitch.js decides when it stops looking real. The camera is a
  head that turns toward the pointer. A click on the scene calls a big glitch.
*/

import { makeCamera } from './camera.js';
import { loadLight, makeCar } from './car.js';
import { makeDisplay } from './display.js';
import { makeMesh } from './gl.js';
import { makeGlitch } from './glitch.js';
import { makeHolograms } from './holograms.js';
import { makeScenery } from './scenery.js';

const MAX_FPS = 40;        /* the windows of the dock share the page */
const MAX_DPR = 1.5;
const OPENING = 3.2;       /* seconds for the lights to come on */
const FIRST_GLITCH = 6;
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

export async function mount(canvas, { baseUrl }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is unavailable');

  const [light, index, bin] = await Promise.all([loadLight(baseUrl), load(baseUrl, 'meshes.json', 'json'), load(baseUrl, 'meshes.bin', 'arrayBuffer')]);
  const meshes = Object.fromEntries(Object.entries(index).map(([name, mesh]) => [name, makeMesh(gl, bin, mesh)]));
  const drawCar = makeCar(gl, light, meshes);
  const drawScenery = makeScenery(gl);
  const drawHolograms = makeHolograms(gl, meshes);

  const camera = makeCamera();
  const glitch = makeGlitch(FIRST_GLITCH);
  const placeDisplay = makeDisplay(document.querySelector('.hero-copy'));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let time = 0;
  let isDavid = false;
  let changedAt = -Infinity;
  glitch.onSwap = () => { isDavid = !isDavid; changedAt = time; };
  addEventListener('click', (event) => {
    if (!calm.matches && !event.target.closest('a, button, .window')) glitch.kick(time);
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
    if (!calm.matches) glitch.tick(time);
    tint.forEach((v, i) => { tint[i] = v + (wanted[i] - v) * 0.12; });

    const lights = calm.matches ? 1 : Math.min(1, Math.max(0, (time - 0.15) / OPENING));
    const change = Math.min(1, (time - changedAt) / CHANGE);
    const bare = !calm.matches && glitch.level > 0.1;
    drawCar(camera, { load: lights, bare });
    drawScenery(camera, { time, load: lights });
    drawHolograms(camera, { time, load: lights, pixel: dpr, glitch, bare, david: isDavid ? change : 1 - change, tint });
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
