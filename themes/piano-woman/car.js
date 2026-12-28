/*
  Piano Woman — the car
  ---------------------------------------------------------------------------
  The car is real geometry, some sixty thousand triangles. What would be slow is
  its light: reflections, glass, neon on lacquer. So the light was path-traced
  once and is thrown back onto the geometry from the spot it was taken. Two more
  renders, an ear's width to either side, hold what the first could not see
  behind the taps and the stools; `bare` is the first one without the impostors.
*/

import { CAMERA_GLSL, EYE } from './camera.js';
import { drawMesh, makeDepth, makeProgram, makeTexture } from './gl.js';

const SHOT = [0.539706, 0.370118, 0.563742];   /* as LENS; the renders are wider than the page, for when the head turns */
const EAR = 0.11;
const FROM = [[0, 0, 0], [-EAR, 0, 0], [EAR, 0, 0], [0, 0, 0]].map((d) => d.map((v, i) => v + EYE[i]));
const SEEN = [2176, 1360];
const LIGHT = ['light', 'light-left', 'light-right', 'light-bare'];

/* Texture units */
const LIGHT_UNIT = 1;
const SEEN_UNIT = 5;
export const NEAR_UNIT = 9;

export const loadLight = (baseUrl) => Promise.all(LIGHT.map(async (name) => {
  const image = new Image();
  image.src = new URL(`assets/${name}.webp`, baseUrl);
  await image.decode();
  return image;
}));

const VERTEX = `
in vec3 aPosition;
uniform vec3 uLo, uSpan;
out vec3 vWorld;
out float vFar;
${CAMERA_GLSL}
void main() {
  vWorld = uLo + aPosition * uSpan;
  vFar = distanceTo(vWorld);
  gl_Position = toPage(vWorld);
}`;

/* What one of the renders saw */
const SHOT_VERTEX = `
in vec3 aPosition;
uniform vec3 uLo, uSpan, uFrom;
const vec3 SHOT = vec3(${SHOT.join()});
void main() {
  vec3 q = uLo + aPosition * uSpan - uFrom;
  vec2 uv = vec2(SHOT.x + SHOT.z * q.x / q.y, SHOT.y - 1.6 * SHOT.z * q.z / q.y);
  gl_Position = vec4(vec2(uv.x * 2. - 1., 1. - 2. * uv.y) * q.y, q.y - .6, q.y);
}`;

const NOTHING = 'void main() {}';

const FRAGMENT = `
in vec3 vWorld;
in float vFar;
out vec4 outColor;
uniform sampler2D uLight0, uLight1, uLight2, uLight3, uSeen0, uSeen1, uSeen2, uSeen3;
uniform vec3 uFrom[3];
uniform bool uBare[7];
uniform float uLoad, uSlack;
const vec3 SHOT = vec3(${SHOT.join()});

float metres(float depth) { return .3 / max(1e-5, 1. - depth); }

/* where this point is on a render, and how far from its camera */
vec3 on(int i) {
  vec3 p = vWorld - uFrom[i];
  return vec3(SHOT.x + SHOT.z * p.x / p.y, 1. - (SHOT.y - 1.6 * SHOT.z * p.z / p.y), p.y);
}

/* 1 if that render could see the point; at an edge, all of the neighbourhood must agree */
float seen(sampler2D depths, vec3 at, float lean) {
  if (at.x < 0. || at.x > 1.) return 0.;
  vec2 e = uSlack / vec2(textureSize(depths, 0));
  float d = textureLod(depths, at.xy, 0.).r;
  d = min(d, min(textureLod(depths, at.xy + e, 0.).r, textureLod(depths, at.xy - e, 0.).r));
  d = min(d, min(textureLod(depths, at.xy + vec2(e.x, -e.y), 0.).r, textureLod(depths, at.xy - vec2(e.x, -e.y), 0.).r));
  return step(at.z, metres(d) * (1.004 + .0016 * at.z) + .012 + lean);
}

void main() {
  vec3 mid = on(0), left = on(1), right = on(2);
  vec2 dx = dFdx(mid.xy), dy = dFdy(mid.xy);
  /* a surface seen edge-on changes depth fast without hiding itself */
  float lean = fwidth(vFar) * (1.5 + uSlack * 1.5);
  /* the impostors stand apart on the picture, reflections and all, so a column of it belongs to each part */
  bool bare = mid.x < .40 ? uBare[1] : mid.x < .53 ? uBare[0] : mid.x < .815 ? uBare[5]
    : mid.x < .8625 ? uBare[4] : mid.x < .9035 ? uBare[6] : mid.x < .97 ? uBare[3] : uBare[2];
  float ok = bare ? seen(uSeen3, mid, lean) : seen(uSeen0, mid, lean);
  float okLeft = seen(uSeen1, left, lean), okRight = seen(uSeen2, right, lean);
  if (uSlack < .25) ok = 1.;   /* from where it was taken, the picture is simply right */
  vec3 c = bare ? textureGrad(uLight3, mid.xy, dx, dy).rgb : textureGrad(uLight0, mid.xy, dx, dy).rgb;
  if (ok < .5) {
    vec3 cl = textureLod(uLight1, left.xy, 0.).rgb, cr = textureLod(uLight2, right.xy, 0.).rgb;
    c = okLeft + okRight > 0. ? (cl * okLeft + cr * okRight) / (okLeft + okRight) : mix(min(cl, cr), c, .5);
  }
  /* when the page opens, the lights come on down the car */
  c = c * c * smoothstep(0., .22, uLoad * 1.5 - log(max(vFar, .7) / .7) / 3.535) * 1.10;
  c = mix(c, .72 + .28 * (1. - exp(-(c - .72) * 3.)), step(.72, c));
  outColor = vec4(sqrt(c), 1.);
}`;

export function makeCar(gl, images, meshes) {
  const shell = meshes.car;
  const impostors = meshes.impostors;
  images.forEach((image, i) => makeTexture(gl, LIGHT_UNIT + i, image, { flip: true }));

  /* Once: what each render could see, worked out from the geometry itself. */
  const shot = makeProgram(gl, SHOT_VERTEX, NOTHING);
  gl.useProgram(shot.program);
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.depthMask(true);
  gl.viewport(0, 0, ...SEEN);
  FROM.forEach((from, i) => {
    gl.activeTexture(gl.TEXTURE0 + SEEN_UNIT + i);
    makeDepth(gl, ...SEEN);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(shot.at('uFrom'), from);
    drawMesh(gl, shot.at, shell);
    if (i < 3) drawMesh(gl, shot.at, impostors);
  });

  const depth = makeProgram(gl, VERTEX, NOTHING);
  const lit = makeProgram(gl, VERTEX, FRAGMENT);
  gl.useProgram(lit.program);
  LIGHT.forEach((_, i) => {
    gl.uniform1i(lit.at(`uLight${i}`), LIGHT_UNIT + i);
    gl.uniform1i(lit.at(`uSeen${i}`), SEEN_UNIT + i);
  });
  gl.uniform3fv(lit.at('uFrom'), FROM.slice(0, 3).flat());

  let near = null;

  /* The depth of the real things alone, for the holograms to hide behind. */
  function drawNear(camera) {
    gl.activeTexture(gl.TEXTURE0 + NEAR_UNIT);
    if (near?.width !== camera.width || near?.height !== camera.height) {
      if (near) {
        gl.deleteTexture(near.texture);
        gl.deleteFramebuffer(near.framebuffer);
      }
      near = makeDepth(gl, camera.width, camera.height);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, near.framebuffer);
    gl.viewport(0, 0, near.width, near.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depth.program);
    camera.send(gl, depth.at);
    drawMesh(gl, depth.at, shell);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, near.texture);
  }

  /* bare: for each part of the impostors, whether it is gone, and the light it casts with it */
  return (camera, { load, bare }) => {
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    drawNear(camera);
    gl.viewport(0, 0, camera.width, camera.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(lit.program);
    camera.send(gl, lit.at);
    gl.uniform1iv(lit.at('uBare'), bare.map(Number));
    gl.uniform1f(lit.at('uLoad'), load);
    gl.uniform1f(lit.at('uSlack'), Math.min(1.6, camera.strayed() * 160));
    drawMesh(gl, lit.at, shell);
    bare.forEach((gone, part) => { if (!gone) drawMesh(gl, lit.at, impostors, part); });
  };
}
