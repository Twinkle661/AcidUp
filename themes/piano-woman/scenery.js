/*
  Piano Woman — outside
  ---------------------------------------------------------------------------
  An evening city, solved per pixel wherever the car leaves an opening. All the
  windows look at one world: the round one at the far end sees the same sky,
  ground and haze, with the rails running out to a balloon.
*/

import { CAMERA_GLSL } from './camera.js';
import { makeProgram, makeTexture } from './gl.js';

const PALM_UNIT = 0;
const SPEED = 11;      /* metres per second */
const LOOP = 9600;     /* metres before the numbers start again, so they stay precise */

const VERTEX = `
void main() {
  /* one triangle over the page, as far away as depth goes */
  gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 1., 1.);
}`;

const FRAGMENT = `
out vec4 outColor;
uniform float uTime, uRun, uLoad;
uniform sampler2D uPalm;
${CAMERA_GLSL}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float palm(vec2 q) {
  if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) return 0.;
  return textureLod(uPalm, q, clamp(log2(max(fwidth(q.x), fwidth(q.y)) * 1024.), 0., 4.)).r;
}

/* thin lines at every whole number; they fade before they get too fine */
float rule(float x, float width) {
  float f = fwidth(x);
  x = abs(fract(x - .5) - .5);
  return smoothstep(width + f * 1.3, width, x) * clamp(1.4 - f * 2.4, 0., 1.);
}

/* the sky, and the sun of every sunset mix ever made: bars cut out of it, wider toward the bottom */
vec3 dusk(vec3 d) {
  const vec3 SUN = vec3(-.40, .165, .215);   /* bearing, height, size */
  float up = atan(d.z, length(d.xy));
  vec2 q = vec2(atan(d.x, d.y) - SUN.x, up - SUN.y) / SUN.z;
  float r = length(q), edge = fwidth(r) + .002;
  vec3 c = mix(vec3(1., .24, .20), vec3(.48, .03, .36), smoothstep(-.02, .20, up));
  c = mix(c, vec3(.05, .006, .22), smoothstep(.12, .62, up));
  c += vec3(1., .07, .36) * exp(-r * r * .55) * .40;
  float v = q.y * .5 + .5, k = v * 9. + uTime * .10, gap = clamp(.62 - v * .95, 0., .62), soft = fwidth(v) * 9. + .01;
  float cut = smoothstep(gap + soft, gap - soft, abs(fract(k) - .5) * 2.) * step(.02, gap);
  vec3 sun = mix(vec3(1., .07, .36), vec3(1., .78, .12), smoothstep(.05, .85, v));
  return mix(c, sun, smoothstep(edge, -edge, r - 1.) * (1. - cut));
}

/* a row of towers along the line: away metres out, each wide, up to high */
vec4 towers(vec3 o, vec3 d, float away, float wide, float high, float seed) {
  float t = (sign(d.x) * away - o.x) / d.x, y = o.y + t + uRun, z = o.z + t * d.z;
  float i = floor(y / wide), u = fract(y / wide), h = hash(vec2(i, seed + sign(d.x)));
  float top = -9. + high * (.25 + .75 * h * h), blur = t * .0022 + .01;
  float inside = smoothstep(0., blur * 2., top - z) * step(.08, u) * step(u, .92);
  if (inside <= 0.) return vec4(0);
  vec2 g = vec2(u * wide / 1.6, z / 1.7), cell = floor(g), q = fract(g);
  float lit = step(.62, hash(cell + i * 3.1 + seed)) * step(.26, q.x) * step(q.x, .78) * step(.30, q.y) * step(q.y, .72) * exp(-t * .012);
  vec3 neon = mix(vec3(1., .22, .62), vec3(.10, .85, 1.), step(.5, hash(vec2(i, 8.))));
  float edge = exp(-(top - z) / (blur * 3. + .06));
  vec3 wall = mix(vec3(.10, .008, .20), vec3(.55, .05, .36), 1. - exp(-t * .010));
  return vec4(wall + lit * mix(vec3(1., .70, .30), neon, .4) * .8 + neon * edge * .8, inside);
}

/*
  Through the round window. The line leaves the car a hair off its axis, so that
  it ends in the middle. c is the sky and the ground there.
*/
vec3 ahead(vec3 o, vec3 d, vec3 c) {
  const vec3 HAZE = vec3(.98, .20, .34), DARK = vec3(.10, .010, .17);
  vec2 s = d.xz / d.y - vec2(.0233, 0.);
  float px = fwidth(s.x) * .75;

  /* the far end of the town, sunk in haze, open in the middle */
  float r = hash(vec2(floor(s.x / .0036), 5.)), top = smoothstep(.013, .046, abs(s.x)) * (.004 + .017 * r);
  c = mix(c, mix(vec3(.46, .04, .40), HAZE, .42 + .25 * r), smoothstep(px, -px, s.y - top) * smoothstep(-.0012, 0., s.y) * step(.004, top));

  /* the balloon, six hundred metres off, lit by the low sun on the left; b is 1 at the edge of the silk */
  const float SIZE = .0100;
  vec2 b = (s - vec2(0., .0176 + .0004 * sin(uTime * .6))) / SIZE;
  float e = px / SIZE;
  float wide = b.y > -.35 ? sqrt(max(0., 1. - b.y * b.y)) : mix(.937, .16, smoothstep(-.30, -1.22, b.y));
  float silk = smoothstep(e, -e, abs(b.x) - wide) * smoothstep(-1.22 - e, -1.22 + e, b.y) * smoothstep(1. + e, 1. - e, b.y);
  float gore = floor((asin(clamp(b.x / max(wide, .05), -1., 1.)) / 3.14159 + .5) * 7.);
  vec3 dye = mix(vec3(.86, .03, .13), vec3(1., .60, .10), mod(gore, 2.));
  dye *= mix(vec3(1.12, 1., .92), vec3(.46, .22, .62), smoothstep(-.35, 1., b.x * .8 - b.y * .45));
  c = mix(c, mix(dye, HAZE, .16), silk);
  float basket = smoothstep(e, -e, abs(b.x) - .17) * smoothstep(e, -e, abs(b.y + 1.62) - .15);
  float ropes = smoothstep(e, -e, abs(abs(b.x) - .13) - .03) * step(b.y, -1.2) * step(-1.5, b.y);
  c = mix(c, mix(DARK, HAZE, .22), max(basket, ropes * .6));

  /* the rails on their bank; x and w in metres */
  float t = (o.z + 1.7) / max(-s.y, .0004), x = s.x * t + (o.x - .03) * (1. - min(t / 14.15, 1.));
  float w = px * t, fog = exp(-t * .0045), below = smoothstep(0., -.0008, s.y);
  vec3 bank = mix(HAZE * vec3(.80, .6, .85), DARK, fog);
  float tie = smoothstep(.30, .20, abs(fract((t + uRun) / 5.) - .5)) * smoothstep(.6, .15, fwidth(t) / 5.);
  bank += vec3(.34, .07, .26) * tie * fog * smoothstep(w, -w, abs(x) - 1.45);
  c = mix(c, bank, smoothstep(w, -w, abs(x) - 2.1) * below);
  c = mix(c, mix(HAZE, vec3(1., .66, .42), .35 + .65 * fog), smoothstep(w, -w, abs(abs(x) - .78) - .10) * min(1., .55 + .2 / w) * below);

  /* palms on both sides, the farthest first */
  for (int i = 6; i >= 0; i--) {
    float far = 150. + 62. * (float(i) + 1.) - mod(uRun, 62.), n = floor(uRun / 62.) + float(i);
    for (float side = -1.; side < 2.; side += 2.) {
      float tall = 10.5 + 2.5 * hash(vec2(n, side));
      vec2 at = vec2(s.x * far - side * (9.5 + 3. * hash(vec2(n, side + 4.))), s.y * far + o.z + 6.5);
      float leaf = palm(vec2(at.x / (tall * .72) + .5, 1. - at.y / tall));
      c = mix(c, mix(HAZE * .8, vec3(.05, 0., .09), exp(-far * .0032)), leaf * smoothstep(540., 440., far));
    }
  }
  return c;
}

vec3 outside(vec3 o, vec3 d) {
  vec3 c = dusk(d);

  /* the ground: nine metres down, a grid, pink with distance */
  float t = (-9. - o.z) / min(d.z, -.0005), fog = exp(-t * .008);
  vec2 p = o.xy + d.xy * t + vec2(0., uRun);
  float grid = max(rule(p.x / 4., .03), rule(p.y / 4., .03));
  vec3 ground = mix(vec3(.95, .16, .40), vec3(.07, .005, .16), fog) + vec3(.10, .80, 1.) * grid * (.20 + .6 * fog);
  c = mix(c, ground, smoothstep(0., -.003, d.z));

  if (d.y > 0. && length(d.xz / d.y - vec2(.03 - o.x, 1.52 - o.z) / 14.15) < .052) return ahead(o, d, c);
  if (abs(d.x) < .11) return c;   /* so nearly along the line that the towers would only shimmer */

  vec4 row = towers(o, d, 120., 19., 34., 3.);
  c = mix(c, row.rgb, row.a);
  row = towers(o, d, 52., 13., 22., 2.);
  c = mix(c, row.rgb, row.a);

  /* palms right beside the train */
  const float GAP = 22.;
  t = (sign(d.x) * 7.5 - o.x) / d.x;
  float y = o.y + t + uRun, i = floor(y / GAP), tall = 9. + 3. * hash(vec2(i, 3. + sign(d.x)));
  float leaf = palm(vec2((y - (i + .5) * GAP) / (tall * .72) + .5, 1. - (o.z + t * d.z + 6.5) / tall));
  return mix(c, vec3(.05, 0., .09), leaf);
}

void main() {
  vec3 c = outside(uEye, lookThrough(gl_FragCoord.xy)) * smoothstep(0., .25, uLoad) * 1.10;
  c = mix(c, .72 + .28 * (1. - exp(-(c - .72) * 3.)), step(.72, c));
  outColor = vec4(sqrt(c) + (hash(gl_FragCoord.xy + fract(uTime)) - .5) * .014, 1.);
}`;

/* One palm, drawn once: a trunk and eleven feathered leaves, in the red channel. */
function drawPalm() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext('2d');
  g.fillRect(0, 0, 1024, 1024);
  g.setTransform(2, 0, 0, 1.4545, 0, -465.5);
  g.strokeStyle = g.fillStyle = '#f00';
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(236, 1024);
  g.quadraticCurveTo(214, 760, 262, 560);
  g.lineTo(276, 560);
  g.quadraticCurveTo(240, 760, 268, 1024);
  g.fill();

  const root = [268, 552];
  for (let leaf = 0; leaf < 11; leaf++) {
    const angle = 0.38 - Math.PI * 1.24 * leaf / 10;
    const length = 188 + 24 * Math.sin(leaf * 5.1);
    const cos = Math.cos(angle), sin = Math.sin(angle), out = Math.abs(cos);
    const tip = [268 + cos * length * (1 + 0.12 * out), 584 + sin * length * 0.95 + 92 * out];
    const mid = [268 + cos * length * 0.62, 548 + sin * length * 0.80 - 44 * out];
    const along = (u) => root.map((v, i) => (1 - u) ** 2 * v + 2 * u * (1 - u) * mid[i] + u * u * tip[i]);
    g.lineWidth = 5;
    for (let j = 1; j < 26; j++) {
      const u = j / 26, p = along(u), next = along(u + 0.02);
      const dx = next[0] - p[0], dy = next[1] - p[1];
      const hang = 44 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.12));
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(...p);
        g.lineTo(p[0] + dx * 4.2 + dy * side * 2.6, p[1] + dy * 2.4 + hang * (side > 0 ? 0.80 : 0.50));
        g.stroke();
      }
    }
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(...root);
    g.quadraticCurveTo(...mid, ...tip);
    g.stroke();
  }
  return canvas;
}

/* Draw it after the car: only the pixels the car left open are worked out. */
export function makeScenery(gl) {
  const { program, at } = makeProgram(gl, VERTEX, FRAGMENT, []);
  const empty = gl.createVertexArray();
  makeTexture(gl, PALM_UNIT, drawPalm());
  gl.useProgram(program);
  gl.uniform1i(at('uPalm'), PALM_UNIT);

  return (camera, { time, load }) => {
    gl.useProgram(program);
    gl.bindVertexArray(empty);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    camera.send(gl, at);
    gl.uniform1f(at('uTime'), time);
    gl.uniform1f(at('uRun'), time * SPEED % LOOP);
    gl.uniform1f(at('uLoad'), load);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
