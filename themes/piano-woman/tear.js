/*
  Piano Woman — the windows in a glitch
  ---------------------------------------------------------------------------
  The windows are holograms too, and tear as the ones in the car do: slices of
  the car's height slide sideways along a wave, rows drop out, and the face gives
  way to the same film. The numbers follow holograms.js. Each window keeps its
  own time, counted from when it popped up.

  A window tears as strips: copies of it, each showing one piece, sheared so that
  neighbours meet. The window itself stays where it is, unseen, and takes clicks.
  All of it must stay cheap, or the scene stutters along: the film is drawn once,
  when the page opens, and after that only slid about.
*/

import { el } from '/core/dock-kit.js';
import { makeProgram } from './gl.js';
import { makeGlitch } from './glitch.js';
import { FILM_GLSL, SLICES, WAVE } from './holograms.js';

const FIRST = [3, 12];    /* seconds from popping up to the first glitch, from and to */
const REST = [10, 24];
const SPREAD = 1.8;       /* after a click, all of them follow within so many seconds */
const DEPTH = 1;          /* the windows hang about as far down the car as the nearest stool */
const PIECE = 32;         /* px; short enough for straight pieces to pass for a wave */
const ROWS = 40;          /* then the pattern of missing rows repeats */
const ROW = 7;            /* px */
const BEAT = 13;          /* times a second that the rows and the film change */
const FILM = [512, 384];  /* px; also in theme.css */
const FINE = 4.7;

const VERTEX = 'in vec3 aPosition; void main() { gl_Position = vec4(aPosition, 1.); }';
const FRAGMENT = `
uniform float uTime, uSeed, uPixel;
out vec4 outColor;
${FILM_GLSL}
void main() {
  vec2 p = gl_FragCoord.xy / uPixel;
  vec4 c = film(vec3(p.x, 0., p.y * .10) / ${FINE}, .55, 0., 0.);
  outColor = vec4(mix(vec3(.05, 0., .13), c.rgb, min(1., c.a * 1.3)), 1.);
}`;

const chance = (v) => { const s = Math.sin(v) * 43758.5453; return s - Math.floor(s); };

/* The film, as a picture for CSS. */
function developFilm(gl, pixel) {
  const { canvas } = gl;
  const [width, height] = FILM.map((v) => Math.round(v * pixel));
  Object.assign(canvas, { width, height });
  const { program, at } = makeProgram(gl, VERTEX, FRAGMENT, ['aPosition']);
  const quad = gl.createVertexArray();
  const corners = gl.createBuffer();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  gl.uniform1f(at('uTime'), 7);
  gl.uniform1f(at('uSeed'), 0);
  gl.uniform1f(at('uPixel'), pixel);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.viewport(0, 0, width, height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  const copy = el('canvas', { width, height });
  copy.getContext('2d').drawImage(canvas, 0, 0);
  gl.deleteProgram(program);
  gl.deleteVertexArray(quad);
  gl.deleteBuffer(corners);
  copy.toBlob(async (blob) => {
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    await image.decode();
    document.documentElement.style.setProperty('--film', `url("${image.src}")`);
  });
}

/* Where to cut a window: at the edges of the car's slices, and often enough between them. */
function cut(height, edges) {
  const stops = [0, ...edges.filter((y) => y > 1 && y < height - 1).sort((a, b) => a - b), height];
  return stops.slice(1).flatMap((to, i) => {
    const from = stops[i], pieces = Math.ceil((to - from) / PIECE);
    return Array.from({ length: pieces }, (_, n) => [from + (to - from) * n / pieces, from + (to - from) * (n + 1) / pieces]);
  });
}

function missingRows(beat, ghost) {
  const stops = Array.from({ length: ROWS }, (_, i) =>
    `${chance(i * 127.1 + beat * 311.7) > ghost * 1.02 ? 'transparent' : '#000'} ${i * ROW}px ${(i + 1) * ROW}px`);
  return `linear-gradient(${stops.join()})`;
}

function makeWindow(node) {
  const frame = node.querySelector('.window-frame');
  const box = node.querySelector('.window-box');
  const strips = [];
  let holder = null;
  let shown = false;
  let lastBeat = -1;
  const win = { node, frame, opened: '', glitch: null };

  /* Copied afresh for every glitch: lists get scrolled, windows rolled up. */
  win.begin = () => {
    win.clear();
    holder = el('div', { class: 'window-strips', 'aria-hidden': 'true', inert: '' });
    frame.append(holder);
  };

  win.clear = () => {
    win.show(false);
    holder?.remove();
    holder = null;
    strips.length = 0;
  };

  win.show = (on) => {
    if (on !== shown) frame.classList.toggle('is-torn', shown = on);
  };

  function addStrip() {
    const copy = box.cloneNode(true);
    const strip = el('div', { class: 'window-strip' }, el('div', { class: 'window-film' }), copy);
    holder.append(strip);
    copy.querySelector('.window-list').scrollTop = box.querySelector('.window-list').scrollTop;
    strips.push({ strip, clip: '' });
  }

  win.tear = ({ rect, height, foot, head, time }) => {
    if (!holder) win.begin();
    const { level, seed: base, torn, ghost } = win.glitch;
    const zoom = rect.height / height;
    const tall = foot - head;
    const seed = base * 5.3;
    const first = Math.floor(seed * WAVE.drift * SLICES);
    const heightAt = (y) => (foot - rect.top - y * zoom) / tall;
    const slide = (y, slice) => torn[slice - first]
      ? tall * WAVE.reach * level / zoom * Math.sin(heightAt(y) * WAVE.turns + time * WAVE.speed + seed) : 0;
    const edges = Array.from({ length: SLICES + 1 }, (_, i) => (foot - ((first + i) / SLICES - seed * WAVE.drift) * tall - rect.top) / zoom);
    const pieces = cut(height, edges);
    while (strips.length < pieces.length) addStrip();

    strips.forEach((own, i) => {
      const { strip } = own;
      strip.hidden = i >= pieces.length;
      if (strip.hidden) return;
      const [from, to] = pieces[i];
      const slice = Math.floor((heightAt((from + to) / 2) + seed * WAVE.drift) * SLICES);
      const lean = (slide(to, slice) - slide(from, slice)) / (to - from);
      /* the outer two also show what sticks out: the shadow */
      const clip = `inset(${i ? Math.round(from) : -20}px -20px ${i < pieces.length - 1 ? height - Math.round(to) : -20}px)`;
      if (clip !== own.clip) strip.style.clipPath = own.clip = clip;
      strip.style.transform = `matrix(1, 0, ${lean.toFixed(4)}, 1, ${(slide(from, slice) - lean * from).toFixed(2)}, 0)`;
    });

    const beat = Math.floor(time * BEAT);
    if (beat !== lastBeat) {
      lastBeat = beat;
      frame.style.setProperty('--rows', missingRows(beat, ghost));
      holder.style.setProperty('--film-at', FILM.map((v) => `${-Math.floor(Math.random() * v)}px`).join(' '));
    }
    win.show(true);
  };

  return win;
}

export function makeTear(gl, pixel) {
  developFilm(gl, pixel);
  const windows = new Map();

  /* dock.js notes when a window has popped up; every time, its clock starts anew. */
  function look(time) {
    for (const node of document.querySelectorAll('.window')) {
      if (!windows.has(node)) windows.set(node, makeWindow(node));
      const win = windows.get(node);
      const opened = node.dataset.opened ?? '';
      if (opened === win.opened) continue;
      win.opened = opened;
      win.clear();
      win.glitch = opened && makeGlitch({ first: FIRST.map((s) => s + time - (performance.now() - opened) / 1000), rest: REST, small: Math.random() < 0.5 });
      if (opened) win.glitch.onStart = win.begin;
    }
  }

  const tear = (camera, { time, pixel: dpr, tall, still }) => {
    look(time);
    const torn = [];
    for (const win of windows.values()) {
      if (!win.glitch) continue;
      if (still) win.glitch.stop();
      else win.glitch.tick(time);
      if (win.glitch.bare) torn.push(win);
      else win.show(false);
    }
    if (!torn.length) return;
    /* The page's height as height in the car, from the floor to where the tallest hologram ends. */
    const foot = camera.project([0, DEPTH, 0])[1] / dpr;
    const head = camera.project([0, DEPTH, tall])[1] / dpr;
    const places = torn.map(({ node, frame }) => ({ rect: node.getBoundingClientRect(), height: frame.offsetHeight }));
    torn.forEach((win, n) => { if (places[n].height) win.tear({ ...places[n], foot, head, time }); });
  };

  /* All of them, one after another. */
  tear.strike = (time) => {
    for (const { glitch } of windows.values()) glitch?.strike(time + Math.random() * SPREAD);
  };

  return tear;
}
