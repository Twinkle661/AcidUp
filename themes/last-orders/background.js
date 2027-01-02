/*
  Last Orders — background: David behind a rainy pane, the page printed on it
  ---------------------------------------------------------------------------
  Each frame: the alley and the chrome figure go into a texture; the rain goes
  into two more; the last pass looks through the glass. The interface on the
  glass is the page itself: paint.js draws the live .shell onto a canvas, and
  theme.css hides the original once that works. So the links, focus and screen
  readers use the real elements, and if WebGL fails the page simply shows.

  Plain WebGL2, no three.js. Theme contract: export mount(canvas, { baseUrl }).
*/

import { paintDom } from './paint.js';
import { DRYING, makeRain } from './rain.js';
import * as glsl from './shaders.js';
import { loadStatue } from './statue.js';

/* Camera and pose. x and y place his base on the page, -1 to 1; lengths are the statue's mm, angles radians. */
const WIDE = { distance: 346, x: -0.215, y: -0.1, eye: -26, yaw: 0.62, pitch: -0.05 };
const PHONE = { ...WIDE, distance: 560, x: 0, y: 0.34, eye: 0, pitch: 0 };
const FOCAL = 1 / Math.tan(0.21);
const GLASS_Z = 46;          /* the pane stands this far in front of him */
const BASE = -61;            /* the underside of the base */
const NEAR = 60, FAR = 900;

const MAX_DPR = 2;
const MAX_BLOBS = 6000;
const STILL_AT = 6;          /* the moment shown with reduced motion */
const REPAINT_FOR = 260;     /* ms to keep repainting after a change: longer than any CSS transition here */

const stillQuery = matchMedia('(prefers-reduced-motion: reduce)');
const phoneQuery = matchMedia('(max-width: 640px)');

export async function mount(canvas, { baseUrl }) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is unavailable');
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('no float render targets');
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  const page = document.querySelector('.shell');
  const statue = await loadStatue(new URL('assets/model/smk17-kas2036-david.bin', baseUrl));

  /* ---- programs, meshes, textures ---- */

  const backdrop = program(gl, glsl.FULLSCREEN, glsl.BACKDROP);
  const figure = program(gl, glsl.STATUE_VERTEX, glsl.STATUE);
  const drop = program(gl, glsl.DROP_VERTEX, glsl.DROP);
  const fade = program(gl, glsl.FULLSCREEN, glsl.FADE);
  const glass = program(gl, glsl.FULLSCREEN, glsl.GLASS);

  const noArrays = gl.createVertexArray();
  const statueArrays = gl.createVertexArray();
  gl.bindVertexArray(statueArrays);
  attribute(gl, 0, statue.position, 3, gl.UNSIGNED_SHORT, 8);
  attribute(gl, 1, statue.normal, 2, gl.SHORT, 4);
  attribute(gl, 2, statue.look, 3, gl.UNSIGNED_BYTE, 4);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, statue.index, gl.STATIC_DRAW);

  const blobData = new Float32Array(MAX_BLOBS * 5), blobBuffer = gl.createBuffer(), blobArrays = gl.createVertexArray();
  gl.bindVertexArray(blobArrays);
  gl.bindBuffer(gl.ARRAY_BUFFER, blobBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, blobData.byteLength, gl.DYNAMIC_DRAW);
  for (const [slot, size, offset] of [[0, 4, 0], [1, 1, 16]]) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, 20, offset);
    gl.vertexAttribDivisor(slot, 1);
  }
  gl.bindVertexArray(null);

  const field = texture(gl, { target: gl.TEXTURE_3D });
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, ...statue.field.size, 0, gl.RED, gl.UNSIGNED_BYTE, statue.distance);
  const light = renderLight(gl, noArrays);
  const interfaceMap = texture(gl, { mips: true }), frostMap = texture(gl);
  const scene = { map: texture(gl, { mips: true }), buffer: gl.createFramebuffer() };
  const drops = { map: texture(gl), buffer: gl.createFramebuffer() };
  const spray = { map: texture(gl), buffer: gl.createFramebuffer() };
  const smooth = { buffer: gl.createFramebuffer(), color: gl.createRenderbuffer(), depth: gl.createRenderbuffer() };
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));

  const drawing = document.createElement('canvas').getContext('2d');
  const frost = document.createElement('canvas').getContext('2d', { willReadFrequently: true });

  const rain = makeRain();
  const pointer = { x: 0.2, y: 0, toX: 0.2, toY: 0 };
  let width = 0, height = 0, scale = 1, quality = 1;   /* CSS px, device px per CSS px, share of full resolution */
  let repaintUntil = 0, painted = false, dryIn = DRYING, kick = 0, settle = 0;

  const fullscreen = () => { gl.bindVertexArray(noArrays); gl.drawArrays(gl.TRIANGLES, 0, 3); };

  /* ---- size ---- */

  function resize() {
    const first = !width;
    width = Math.max(1, canvas.clientWidth); height = Math.max(1, canvas.clientHeight);
    scale = Math.min(devicePixelRatio || 1, MAX_DPR) * quality;
    const w = canvas.width = Math.round(width * scale), h = canvas.height = Math.round(height * scale);

    target(gl, scene, w, h, gl.RGBA16F, gl.HALF_FLOAT);
    target(gl, drops, w, h, gl.RGBA16F, gl.HALF_FLOAT);
    target(gl, spray, w, h, gl.RGBA8, gl.UNSIGNED_BYTE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smooth.buffer);
    for (const [store, format, slot] of [[smooth.color, gl.RGBA16F, gl.COLOR_ATTACHMENT0], [smooth.depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, store);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, store);
    }

    /* The interface keeps full resolution even when the scene does not: it has to be read. */
    const sharp = Math.min(devicePixelRatio || 1, MAX_DPR);
    drawing.canvas.width = Math.round(width * sharp); drawing.canvas.height = Math.round(height * sharp);
    frost.canvas.width = Math.ceil(width / 4); frost.canvas.height = Math.ceil(height / 4);
    rain.resize(width, height, [...page.querySelectorAll('[data-frost]')].map((node) => node.getBoundingClientRect()));
    startRain(first);
    repaint(REPAINT_FOR);
  }

  /* ---- rain ---- */

  function drawBlobs(list, kind) {
    const count = Math.min(list.length / 5, MAX_BLOBS);
    if (!count) return;
    gl.useProgram(drop.id);
    gl.uniform2f(drop.at('uSize'), width, height);
    gl.uniform1i(drop.at('uKind'), kind);
    gl.bindVertexArray(blobArrays);
    gl.bindBuffer(gl.ARRAY_BUFFER, blobBuffer);
    for (let i = 0; i < count * 5; i++) blobData[i] = list[i];
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, blobData, 0, count * 5);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  function startRain(first) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, spray.buffer);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    drawBlobs(rain.begin(), 1);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    if (first) for (let i = 0; i < 160; i++) moveRain(1 / 30);
  }

  function moveRain(dt) {
    const { spray: fresh, wiped } = rain.step(dt);
    gl.bindFramebuffer(gl.FRAMEBUFFER, spray.buffer);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.BLEND);
    for (dryIn -= dt; dryIn < 0; dryIn += DRYING) {
      gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(fade.id);
      fullscreen();
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawBlobs(wiped, 2);
    gl.blendEquation(gl.MAX);
    drawBlobs(fresh, 1);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }

  function drawRain() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, drops.buffer);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    drawBlobs(rain.blobs(), 0);
    gl.disable(gl.BLEND);
  }

  /* ---- the interface ---- */

  function repaint(ms = 60) {
    repaintUntil = Math.max(repaintUntil, performance.now() + ms);
    if (!stillQuery.matches || !painted) return;
    /* Nothing is running with reduced motion, so ask for a frame now and one more when styles have settled. */
    requestAnimationFrame(redrawStill);
    clearTimeout(settle);
    settle = setTimeout(() => requestAnimationFrame(redrawStill), 90);
  }
  function redrawStill() { if (stillQuery.matches) draw(STILL_AT, 0); }

  function paintInterface() {
    const boxes = paintDom(drawing, page, drawing.canvas.width / width);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, interfaceMap);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawing.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);

    /* Dark glass behind the machine, with a wide soft edge (built from steps: Safari has no canvas blur). */
    const STEPS = 14, EDGE = 16;
    frost.globalCompositeOperation = 'source-over';
    frost.fillStyle = '#000';
    frost.fillRect(0, 0, frost.canvas.width, frost.canvas.height);
    frost.globalCompositeOperation = 'lighter';
    frost.fillStyle = `rgb(${Math.ceil(255 / STEPS)} 0 0)`;
    for (const box of boxes) {
      for (let i = 0; i < STEPS; i++) {
        const grow = EDGE * (1 - 2 * i / (STEPS - 1));
        frost.beginPath();
        frost.roundRect(box.left / 4 - grow, box.top / 4 - grow, box.width / 4 + grow * 2, box.height / 4 + grow * 2, EDGE);
        frost.fill();
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, frostMap);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frost.canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /* ---- frame ---- */

  function draw(time, dt) {
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) resize();
    if (!painted || stillQuery.matches || performance.now() < repaintUntil + 40) { paintInterface(); painted = true; }
    pointer.x += (pointer.toX - pointer.x) * Math.min(1, dt * 3.4);
    pointer.y += (pointer.toY - pointer.y) * Math.min(1, dt * 3.4);
    kick = Math.max(0, kick - dt * 3.2);

    drawScene(time);
    moveRain(dt);
    drawRain();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(glass.id);
    glass.maps({ uScene: scene.map, uDrops: drops.map, uSpray: spray.map, uInterface: interfaceMap, uFrost: frostMap });
    gl.uniform2f(glass.at('uSize'), width, height);
    gl.uniform1f(glass.at('uTime'), time);
    gl.uniform1f(glass.at('uKick'), kick);
    gl.uniform1f(glass.at('uStill'), stillQuery.matches ? 1 : 0);
    fullscreen();
  }

  function drawScene(time) {
    const w = canvas.width, h = canvas.height, aspect = w / h;
    const { distance, x, y, eye, yaw, pitch } = phoneQuery.matches ? PHONE : WIDE;
    const half = distance / FOCAL;   /* half the page's height, where he stands */
    const at = [x * half * aspect, y * half, 0], floor = at[1] + BASE * Math.cos(pitch);
    const eyeX = pointer.x * 20, eyeY = eye + pointer.y * 8;
    const turn = rotation(yaw + Math.sin(time * 0.13) * 0.06 + pointer.x * 0.11, pitch);
    const spin = time * 0.0012;      /* the light drifts around him */

    /* An off-axis lens: the pane stays put on screen while he shifts behind it. */
    const toGlass = distance - GLASS_Z, glassHalf = [toGlass / FOCAL * aspect, toGlass / FOCAL];
    const shift = [-eyeX / glassHalf[0], -eyeY / glassHalf[1]];
    const depth = (FAR + NEAR) / (FAR - NEAR);
    const view = [
      FOCAL / aspect, 0, 0, 0,
      0, FOCAL, 0, 0,
      shift[0], shift[1], -depth, -1,
      -eyeX * FOCAL / aspect - distance * shift[0], -eyeY * FOCAL - distance * shift[1], distance * depth - 2 * FAR * NEAR / (FAR - NEAR), distance
    ];

    gl.bindFramebuffer(gl.FRAMEBUFFER, smooth.buffer);
    gl.viewport(0, 0, w, h);
    gl.useProgram(backdrop.id);
    gl.uniform1f(backdrop.at('uTime'), time);
    gl.uniform1f(backdrop.at('uAspect'), aspect);
    gl.uniform1f(backdrop.at('uDistance'), distance);
    gl.uniform1f(backdrop.at('uFocal'), FOCAL);
    gl.uniform1f(backdrop.at('uFloor'), floor);
    gl.uniform2f(backdrop.at('uEye'), eyeX, eyeY);
    gl.uniform2f(backdrop.at('uLensShift'), -shift[0] * aspect, -shift[1]);
    fullscreen();

    gl.useProgram(figure.id);
    figure.maps({ uLight: light, uInterface: interfaceMap, uField: field });
    gl.uniformMatrix4fv(figure.at('uView'), false, view);
    gl.uniformMatrix3fv(figure.at('uTurn'), false, turn);
    gl.uniform3fv(figure.at('uAt'), at);
    gl.uniform3fv(figure.at('uMin'), statue.min);
    gl.uniform3fv(figure.at('uMax'), statue.max);
    gl.uniform3fv(figure.at('uFieldOrigin'), statue.field.origin);
    gl.uniform3fv(figure.at('uFieldSize'), statue.field.size);
    gl.uniform1f(figure.at('uFieldCell'), statue.field.cell);
    gl.uniform2fv(figure.at('uGlassHalf'), glassHalf);
    gl.uniform1f(figure.at('uGlassZ'), GLASS_Z);
    gl.uniform1f(figure.at('uFloor'), floor);
    gl.uniform1f(figure.at('uTime'), time);
    gl.uniform1f(figure.at('uSpin'), spin);
    gl.bindVertexArray(statueArrays);
    gl.enable(gl.DEPTH_TEST);
    /* first his reflection in the wet floor, seen from below it, then him */
    for (const mirror of [1, 0]) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(figure.at('uMirror'), mirror);
      gl.uniform3f(figure.at('uEye'), eyeX, mirror ? 2 * floor - eyeY : eyeY, distance);
      gl.drawElements(gl.TRIANGLES, statue.indices, gl.UNSIGNED_INT, 0);
    }
    gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth.buffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.buffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.map);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /*
    Slow graphics: lower the scene's resolution in steps until frames keep up.
    If a step does not help, the limit is elsewhere (a battery saver's 30 fps,
    say): undo it and stop. Long gaps are the tab waking up and are not counted.
  */
  const pace = { sum: 0, count: 0, before: 0, settled: false };
  function adapt(ms) {
    if (pace.settled || ms > 200) return;
    pace.sum += ms;
    if (++pace.count < 45) return;
    const average = pace.sum / pace.count;
    pace.sum = pace.count = 0;
    if (pace.before && average > pace.before * 0.92) { quality /= 0.8; pace.settled = true; }
    else if (average > 24 && quality > 0.5) { quality *= 0.8; pace.before = average; }
    else { pace.before = 0; return; }
    resize();
  }

  let last = 0, clock = 2;
  function frame(now) {
    if (stillQuery.matches) { draw(STILL_AT, 0); return; }
    requestAnimationFrame(frame);
    const ms = last ? now - last : 16;
    last = now;
    adapt(ms);
    const dt = Math.min(ms / 1000, 0.05);
    clock += dt;
    draw(clock, dt);
  }

  /* ---- when the interface may have changed ---- */

  new MutationObserver(() => repaint(REPAINT_FOR)).observe(page, { subtree: true, childList: true, attributes: true, characterData: true });
  for (const type of ['pointerover', 'pointerout', 'pointerdown', 'pointerup', 'focusin', 'focusout', 'scroll']) {
    page.addEventListener(type, () => repaint(REPAINT_FOR), true);
  }
  /* Only a real press: dock.js also clicks a category when the pointer comes over it. */
  page.addEventListener('click', (event) => { if (event.isTrusted && !stillQuery.matches) kick = 1; });
  document.fonts.addEventListener('loadingdone', () => repaint());
  addEventListener('resize', () => repaint());
  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pointer.toX = event.clientX / width * 2 - 1;
    pointer.toY = 1 - event.clientY / height * 2;
  }, { passive: true });
  stillQuery.addEventListener('change', () => { last = 0; requestAnimationFrame(frame); });

  /* A first frame that throws leaves the plain page visible. */
  draw(clock, 0);
  document.documentElement.classList.add('is-glass');
  requestAnimationFrame(frame);
}

/* ---- helpers --------------------------------------------------------------- */

function program(gl, vertex, fragment) {
  const id = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader failed');
    gl.attachShader(id, shader);
  }
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id) ?? 'program failed');
  const known = new Map();
  const at = (name) => {
    if (!known.has(name)) known.set(name, gl.getUniformLocation(id, name));
    return known.get(name);
  };
  /* maps({ uName: texture }) binds each to a unit of its own; uField is the only 3D one */
  const maps = (named) => Object.entries(named).forEach(([name, map], unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(name === 'uField' ? gl.TEXTURE_3D : gl.TEXTURE_2D, map);
    gl.uniform1i(at(name), unit);
  });
  return { id, at, maps };
}

/* A normalised vertex attribute with its own buffer, for the bound vertex array. */
function attribute(gl, slot, data, size, type, stride) {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(slot);
  gl.vertexAttribPointer(slot, size, type, true, stride, 0);
}

function texture(gl, { target: kind = gl.TEXTURE_2D, mips = false, repeat = false } = {}) {
  const map = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(kind, map);
  gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (kind === gl.TEXTURE_3D) gl.texParameteri(kind, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  return map;
}

/* (Re)allocate a texture and make it a render target. */
function target(gl, { map, buffer }, width, height, format, type) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, gl.RGBA, type, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
}

/* The panorama he reflects, drawn once; its mips are the blurred versions. */
function renderLight(gl, noArrays) {
  const map = texture(gl, { mips: true, repeat: true }), buffer = gl.createFramebuffer();
  target(gl, { map, buffer }, 1024, 512, gl.RGBA16F, gl.HALF_FLOAT);
  const { id } = program(gl, glsl.FULLSCREEN, glsl.ROOM_LIGHT);
  gl.viewport(0, 0, 1024, 512);
  gl.useProgram(id);
  gl.bindVertexArray(noArrays);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.deleteFramebuffer(buffer);
  gl.deleteProgram(id);
  return map;
}

/* Turn about y, then lean about x. Column major. */
function rotation(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy];
}
