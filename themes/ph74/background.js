/*
  pH 7.4 — background: an empty bath hall, and someone outside
  ---------------------------------------------------------------------------
  A fisheye floats at the water line. The hall and the head outside were
  path-traced once, offline, in one scene, so the light and the shadows are
  real; the shader finds where a ray lands and looks the answer up.

  Live on top of that: the water, the shafts of light, the swim ring, which is a
  solid that rides the waves (ring.js), and the head, which turns a little
  towards the pointer.
*/

import { DOWN, FINAL, FULLSCREEN, SCENE, UP } from './shaders.js';
import { makeRing } from './ring.js';

const MAX_FPS = 40;       /* slow water does not need more, and the dock shares the page */
const MAX_DPR = 1.5;
const BLOOM_LEVELS = 6;
const OPENS_AT = 40;      /* seconds: a moment when the light and the ring look good; also the still for reduced motion */
const TURN = [-0.085, 0.05]; /* how far the head turns, radians: sideways, up and down */
const TURN_EASE = 0.06;   /* share of the way per frame: late, like something very heavy */

/* Texture unit = position. The uniform, its file, and whether it wraps. */
const TEXTURES = [
  ['uMain', 'main.webp', false],
  ['uMirror', 'mirror.webp', false],
  ['uWater', 'water.webp', true],
  ['uRingLight', 'ring-light.webp', true],
  ['uRingEnv', 'ring-env.webp', true],
  ['uHead', 'head.webp', false],
  ['uDepth', 'depth.webp', false]
];

/* The pictures are data (encoded light, alpha as a mask), so no colour management and no premultiplying. */
async function loadImage(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  return createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

function makeProgram(gl, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, FULLSCREEN], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
    throw new Error([gl.getProgramInfoLog(program), ...logs].join('\n'));
  }
  const cache = {};
  return { program, at: (name) => (cache[name] ??= gl.getUniformLocation(program, name)) };
}

function makeTexture(gl, image, wraps) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wraps ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wraps ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameteri(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  image.close();
  return texture;
}

/* Half floats hold the light above white that the bloom needs. Without them it only blooms less. */
function makeTarget(gl, width, height, hdr) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, hdr ? gl.RGBA16F : gl.RGBA8, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  return { texture, framebuffer, width, height };
}

/* Where the pointer is, -1..1 from the middle of the page; back to 0 when it leaves. Touch does not count. */
function trackPointer() {
  const aim = [0, 0];
  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    aim[0] = event.clientX / innerWidth * 2 - 1;
    aim[1] = event.clientY / innerHeight * 2 - 1;
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { aim.fill(0); });
  return aim;
}

export async function mount(canvas, { baseUrl }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is unavailable');
  const hdr = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

  const images = await Promise.all(TEXTURES.map(([, file]) => loadImage(new URL(`assets/${file}`, baseUrl))));
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const textures = images.map((image, i) => makeTexture(gl, image, TEXTURES[i][2]));

  const [scene, down, up, final] = [SCENE, DOWN, UP, FINAL].map((source) => makeProgram(gl, source));
  gl.bindVertexArray(gl.createVertexArray());

  /* targets[0] is the scene; each one after it is half the size of the last. */
  let targets = [];
  let dpr = 1;
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    const width = Math.max(16, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(16, Math.round(canvas.clientHeight * dpr));
    if (targets.length && canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    for (const target of targets) {
      gl.deleteTexture(target.texture);
      gl.deleteFramebuffer(target.framebuffer);
    }
    targets = Array.from({ length: BLOOM_LEVELS + 1 }, (_, i) => makeTarget(gl, Math.max(2, width >> i), Math.max(2, height >> i), hdr));
  }

  function bind(unit, texture, { at }, name) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(at(name), unit);
  }

  /* Draws over the whole of target; null is the canvas. The program and its uniforms must be set. */
  function paint(target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, target?.width ?? canvas.width, target?.height ?? canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const aim = trackPointer();
  const turn = [0, 0];
  const moveRing = makeRing(OPENS_AT);

  function drawScene(time) {
    const ring = moveRing(time);
    gl.useProgram(scene.program);
    TEXTURES.forEach(([name], i) => bind(i, textures[i], scene, name));
    gl.uniform2f(scene.at('uRes'), canvas.width, canvas.height);
    gl.uniform1f(scene.at('uTime'), time);
    gl.uniform3fv(scene.at('uRingPos'), ring.position);
    gl.uniformMatrix3fv(scene.at('uRingRot'), false, ring.rotation);
    gl.uniform2f(scene.at('uTurn'), TURN[0] * turn[0], TURN[1] * turn[1]);
    paint(targets[0]);
  }

  /* Shrink the bright parts step by step, then add each size back into the next larger one. */
  function drawBloom() {
    gl.useProgram(down.program);
    for (let i = 1; i <= BLOOM_LEVELS; i++) {
      bind(0, targets[i - 1].texture, down, 'uSrc');
      gl.uniform2f(down.at('uStep'), 1 / targets[i].width, 1 / targets[i].height);
      gl.uniform1f(down.at('uFirst'), i === 1 ? 1 : 0);
      paint(targets[i]);
    }
    gl.useProgram(up.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      bind(0, targets[i + 1].texture, up, 'uSrc');
      gl.uniform2f(up.at('uStep'), 1 / targets[i].width, 1 / targets[i].height);
      paint(targets[i]);
    }
    gl.disable(gl.BLEND);
  }

  function drawFinal(time) {
    gl.useProgram(final.program);
    bind(0, targets[0].texture, final, 'uSrc');
    bind(1, targets[1].texture, final, 'uBloom');
    gl.uniform2f(final.at('uRes'), canvas.width, canvas.height);
    gl.uniform1f(final.at('uTime'), time);
    gl.uniform1f(final.at('uPx'), dpr);
    paint(null);
  }

  let frame = 0;
  let last = -Infinity;
  const start = performance.now();
  function draw(now) {
    if (!still.matches) frame = requestAnimationFrame(draw);
    if (now - last < 1000 / MAX_FPS - 2) return;
    last = now;
    const time = OPENS_AT + (still.matches ? 0 : (now - start) / 1000);
    aim.forEach((to, i) => { turn[i] = still.matches ? 0 : turn[i] + (to - turn[i]) * TURN_EASE; });
    resize();
    drawScene(time);
    drawBloom();
    drawFinal(time);
  }

  function redraw() {
    cancelAnimationFrame(frame);
    last = -Infinity;
    draw(performance.now());
  }
  redraw();
  addEventListener('resize', redraw);
  still.addEventListener('change', redraw);
}
