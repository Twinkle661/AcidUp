/*
  Piano Woman — the holograms
  ---------------------------------------------------------------------------
  One rule: real things are real, and only holograms glitch. The sign outside,
  the drink on the counter, David, and a few objects in the car that pass for
  real until the signal goes.

  Their film is noise far finer than the pixel grid. The beat between the two
  draws the dense upright lines, so its scale follows the size on screen.
*/

import { CAMERA_GLSL } from './camera.js';
import { NEAR_UNIT } from './car.js';
import { drawMesh, makeProgram } from './gl.js';

const COUNTER = { top: 1.06, front: 0.4, side: 0.46 };      /* the counter mirrors what stands on it */
const SIGN = { at: [-4.70, 10.0, 1.50], size: [5.65, 2.8, 2.9], yaw: Math.PI / 2, wash: [0.34, 1.18, 0.98, 0.92], body: [0.10, 0, 0.24, 0.80] };
const DAVID = { at: [0.78, 2.45, 1.105], tall: 0.66, yaw: 0.62, foot: [20, 3] };   /* he touches down off his own centre */
const IMPOSTORS_AT = 1.7;
const BODY = [0.03, 0, 0.09, 0.88];
const BODY_THIN = [0.05, 0, 0.13, 0.50];
const FINE = 4.7;
const ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const NO_WASH = [0, 0, 0, 0];

/* How a glitch tears: slices at some heights slide along a wave. The windows follow it: tear.js. */
export const SLICES = 5;
export const WAVE = { reach: 0.05, turns: 13, speed: 4, drift: 0.07 };

const KIND = { glass: 0, drink: 1, film: 2, body: 3 };

const VERTEX = `
in vec3 aPosition, aNormal;
uniform vec3 uLo, uSpan, uAt;
uniform mat3 uRot;
uniform float uMirror, uTime, uGlitch, uSeed, uTorn[${SLICES + 1}];
out vec3 vLocal, vNormal, vWorld, vFacing;
out float vFar, vHeight;
${CAMERA_GLSL}
void main() {
  vLocal = uLo + aPosition * uSpan;
  vHeight = aPosition.z;
  /* a glitch pushes some slices sideways */
  float m = clamp((vLocal.z - uLo.z) / uSpan.z, 0., .9999), drift = uSeed * ${WAVE.drift};
  float torn = uTorn[int(floor((m + drift) * ${SLICES}.) - floor(drift * ${SLICES}.))] * uGlitch;
  vec3 world = uRot * vLocal + uAt;
  world.x += torn * sin(m * ${WAVE.turns}. + uTime * ${WAVE.speed}. + uSeed) * uSpan.z * length(uRot[2]) * ${WAVE.reach};
  if (uMirror > 0.) world.z = 2. * uMirror - world.z;
  vNormal = normalize(uRot * aNormal);
  vFacing = aNormal;
  vWorld = world;
  vFar = distanceTo(world);
  gl_Position = toPage(world);
}`;

/* Needs uTime and uSeed. Also what the windows turn into: tear.js. */
export const FILM_GLSL = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= .52; }
  return v;
}
vec3 oil(float t) {
  vec3 a = mix(vec3(.08, .98, .82), vec3(.85, 1., .24), smoothstep(0., .45, t));
  vec3 b = mix(vec3(.32, .42, 1.), vec3(1., .28, .72), smoothstep(.42, 1., t));
  return mix(a, b, smoothstep(.3, .82, t));
}

/* an oily film: the noise bends itself three times over; m is the height the tears run along */
vec4 film(vec3 q, float rim, float glitch, float m) {
  vec2 p = q.xy * .58 + q.zy * .18;
  float t = uTime * .22, slice = floor((m + uSeed * .05) * 6.);
  float torn = step(.62, hash(vec2(slice, floor(uTime * 4.) + uSeed))) * glitch;
  p.x += torn * sin(m * 11. + uTime * 3.2 + uSeed) * 2.4;
  float a = fbm(p * 2.4 + vec2(t * .8, -t));
  float b = fbm(p * 4.5 - vec2(t * 1.2, t * .7) + a);
  float c = fbm(p * 8. + vec2(-t * 1.7, t * 1.3) + b);
  float fringe = sin(b * 6.2831 + c * 7. + length(p) * 4. - t * 5.2) * .5 + .5;
  float sheen = smoothstep(.2, .85, sin((q.y + a * .25) * 5. - t * 4.5) * .5 + .5);
  float alpha = (.20 + a * .18 + sheen * .14 + rim * .18) * (.7 + fringe * .45);
  vec3 col = oil(fract(a * .6 + b * .35 + fringe * .8)) + vec3(.08, .16, .08) * sheen + vec3(.14, .38, .30) * rim;
  vec3 cyan = vec3(col.g * .45, col.b + .18, col.r + .05), pink = vec3(col.b + .22, col.r * .55, col.g + .1);
  col = mix(col, mix(cyan, pink, step(.5, hash(vec2(slice, uSeed)))), torn * .28) + torn * vec3(.12, .03, .18);
  return vec4(col, clamp(alpha * (1.25 + torn * .16 + glitch * .08), .35, .98));
}`;

const FRAGMENT = `
in vec3 vLocal, vNormal, vWorld, vFacing;
in float vFar, vHeight;
out vec4 outColor;
uniform vec3 uEye, uHue;
uniform vec4 uBody, uWash;
uniform float uTime, uGlitch, uSeed, uFine, uGain, uGhost, uMirror, uPixel;
uniform bool uSolid;
uniform int uKind;
uniform sampler2D uNear;
const vec3 RIM = vec3(.80, 1., 1.);

${FILM_GLSL}

void main() {
  float dim = 1.;
  if (uMirror > 0.) {   /* a reflection shows only where the counter is */
    vec2 hit = mix(uEye.xy, vWorld.xy, (uEye.z - uMirror) / (uEye.z - vWorld.z));
    if (hit.y < ${COUNTER.front} || hit.x < ${COUNTER.side} || vWorld.z > uMirror) discard;
    dim = .30 * exp(-(uMirror - vWorld.z) * 4.5);
  } else if (.3 / max(1e-5, 1. - texelFetch(uNear, ivec2(gl_FragCoord.xy), 0).r) < vFar * .985 - .02) discard;   /* a real thing stands in front */

  /* half-there, it is missing some of its rows */
  float row = hash(vec2(floor(gl_FragCoord.y / uPixel / 7.), floor(uTime * 13.)));
  if (row > uGhost * 1.02) discard;

  if (uKind == ${KIND.body}) { outColor = vec4(uBody.rgb, uBody.a * uGain); return; }

  float edge = 1. - abs(vNormal.y), rim = pow(edge, 1.7);
  if (uKind == ${KIND.glass}) {
    vec4 c = film(vLocal * uFine / vFar, rim, 0., 0.);
    float e = pow(edge, 2.2);
    outColor = vec4(mix(c.rgb, RIM, .10 + .75 * e), (c.a * .42 + e * .55) * dim * uGain);
    return;
  }
  if (uKind == ${KIND.drink}) {
    vec4 c = film(vLocal * uFine / vFar, rim, 0., 0.);
    vec3 h = mix(uHue, c.rgb * uHue + uHue * .5, .55) * (.75 + .5 * vHeight) + edge * edge * .12;
    outColor = vec4(h, .74 * dim * uGain);
    return;
  }

  vec4 c = film(vLocal * uFine, rim, uGlitch, vLocal.z / 200.);
  if (uSolid) {
    c.rgb *= .40 + .42 * abs(vNormal.z) + .22 * abs(vNormal.y);
    c.a = min(.96, c.a * 1.2);
  }
  if (uWash.a > 0.) {   /* the sign: its faces are lit, its thickness is not */
    float l = smoothstep(.30, .80, dot(c.rgb, vec3(.34)));
    c.rgb = mix(c.rgb, uWash.rgb * (.44 + .82 * l) + vec3(.10, 0., .22) * (1. - l) + rim * vec3(.18, .26, .26), uWash.a);
    float side = 1. - smoothstep(.5, .8, abs(normalize(vFacing).y));
    c.rgb = mix(c.rgb, vec3(.20, .06, .52) * (.7 + .8 * l), side * .88);
    c.a = min(.98, c.a * 1.35);
  }
  outColor = vec4(c.rgb, c.a * dim * uGain);
}`;

/* Scaled, then turned about the vertical. Column by column. */
const turned = (yaw, [x, y, z]) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [c * x, s * x, 0, -s * y, c * y, 0, 0, 0, z];
};
/* Where to put a mesh so that its point p lands on `to`. */
const landing = (rot, p, to) => to.map((v, i) => v - (rot[i] * p[0] + rot[i + 3] * p[1] + rot[i + 6] * p[2]));

export function makeHolograms(gl, meshes) {
  const { program, at } = makeProgram(gl, VERTEX, FRAGMENT);
  gl.useProgram(program);
  gl.uniform1i(at('uNear'), NEAR_UNIT);

  const signRot = turned(SIGN.yaw, SIGN.size);
  const signAt = landing(signRot, meshes.sign.lo.map((v, i) => v + meshes.sign.span[i] / 2), SIGN.at);
  const davidScale = DAVID.tall / 200;
  const davidRot = turned(DAVID.yaw, [davidScale, davidScale, davidScale]);
  const davidAt = landing(davidRot, [...DAVID.foot, 0], DAVID.at);
  davidAt[2] = DAVID.at[2] + DAVID.tall * 0.497;

  function put(mesh, kind, { rot = ONE, move = [0, 0, 0], mirror = 0, fine, gain = 1, ghost = 1, solid = false, glitch, still = false, part, body = BODY, wash = NO_WASH }) {
    gl.uniform1i(at('uKind'), kind);
    gl.uniformMatrix3fv(at('uRot'), false, rot);
    gl.uniform3fv(at('uAt'), move);
    gl.uniform1f(at('uMirror'), mirror);
    gl.uniform1f(at('uFine'), fine);
    gl.uniform1f(at('uGain'), gain);
    gl.uniform1f(at('uGhost'), ghost);
    gl.uniform1i(at('uSolid'), solid ? 1 : 0);
    gl.uniform1f(at('uGlitch'), still ? 0 : glitch.level);
    gl.uniform1f(at('uSeed'), glitch.seed * 5.3);
    gl.uniform1fv(at('uTorn'), glitch.torn);
    gl.uniform4fv(at('uBody'), body);
    gl.uniform4fv(at('uWash'), wash);
    drawMesh(gl, at, mesh, part);
  }

  /* A dark body first, so the lines read against the sun. Then the film: the front of it, or every layer, back included. */
  function solidify(mesh, look, frontOnly) {
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.colorMask(false, false, false, false);
    put(mesh, KIND.body, look);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    put(mesh, KIND.body, look);
    if (!frontOnly) gl.disable(gl.DEPTH_TEST);
    put(mesh, KIND.film, look);
    gl.disable(gl.DEPTH_TEST);
  }

  /* david: 0 the drink, 1 David, between while they change. sign, parts, counter: the glitches of the sign, of each part of the impostors, and of what stands on the counter. */
  return (camera, { time, load, pixel, sign, parts, counter, david, tint }) => {
    const gain = Math.max(0, Math.min(1, (load - 0.55) * 4));
    if (!gain) return;
    const perMetre = camera.pixelsPerMetre();
    const fineAt = (y) => perMetre / (y - camera.eye[1]) / FINE;

    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    camera.send(gl, at);
    gl.uniform1f(at('uTime'), time);
    gl.uniform1f(at('uPixel'), pixel);
    gl.uniform3fv(at('uHue'), tint);

    const buzz = 0.95 + 0.05 * Math.sin(time * 31) * Math.sin(time * 7.3);
    solidify(meshes.sign, { rot: signRot, move: signAt, fine: fineAt(SIGN.at[1]) * SIGN.size[2], gain: gain * buzz, glitch: sign, body: SIGN.body, wash: SIGN.wash }, true);

    parts.forEach((glitch, part) => {
      const impostor = { part, glitch, fine: fineAt(IMPOSTORS_AT), body: BODY_THIN };
      if (glitch.bare) solidify(meshes.impostorFilm, { ...impostor, gain, ghost: glitch.ghost });
      else put(meshes.impostorFilm, KIND.film, { ...impostor, gain: gain * 0.07, still: true });
    });

    if (david > 0.01) {
      const look = { gain, ghost: david * counter.ghost, glitch: counter, solid: true, body: counter.bare ? BODY_THIN : BODY };
      const foot = { ...look, fine: fineAt(DAVID.at[1]) };
      const bust = { ...look, rot: davidRot, move: davidAt, fine: Math.max(0.16, perMetre / (DAVID.at[1] - camera.eye[1]) * DAVID.tall / 943) };
      put(meshes.david, KIND.film, { ...bust, mirror: COUNTER.top });
      put(meshes.plinth, KIND.film, { ...foot, mirror: COUNTER.top });
      solidify(meshes.plinth, foot, true);
      solidify(meshes.david, bust);
    }
    if (david < 0.99) {
      const look = { gain, ghost: (1 - david) * counter.ghost, glitch: counter, fine: perMetre / FINE };
      for (const mirror of [COUNTER.top, 0]) {
        put(meshes.drink, KIND.drink, { ...look, mirror });
        put(meshes.glass, KIND.glass, { ...look, mirror });
      }
    }
    gl.disable(gl.BLEND);
  };
}
