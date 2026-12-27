/*
  Acid Vending — shaders
  ---------------------------------------------------------------------------
  ROOM_LIGHT   what the chrome reflects, drawn once into a panorama
  BACKDROP     the alley behind him: light tubes, a wall, a wet floor
  STATUE_*     the figure
  DROP_*       rain, as soft blobs that add up to a height
  GLASS        the pane in front: rain lens, picture tube, tone

  World units are the scan's millimetres; y is up and +z is towards the viewer.
*/

const HEADER = /* glsl */`#version 300 es
precision highp float; precision highp sampler2D; precision highp sampler3D;
`;

const NOISE = /* glsl */`
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;

export const FULLSCREEN = /* glsl */`#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  vUv = p * .5 + .5;
  gl_Position = vec4(p, 0., 1.);
}`;

/* ---- the light he stands in ------------------------------------------------ */

export const ROOM_LIGHT = HEADER + NOISE + /* glsl */`
in vec2 vUv; out vec4 color;

/* A rectangular lamp. Longitude, latitude, width, height and softness in degrees. */
float card(vec3 d, float lon, float lat, float w, float h, float soft) {
  float a = radians(lon), b = radians(lat);
  vec3 f = vec3(sin(a) * cos(b), sin(b), cos(a) * cos(b)), r = vec3(cos(a), 0., -sin(a)), u = cross(f, r);
  float z = dot(d, f);
  if (z < .05) return 0.;
  vec2 q = degrees(atan(vec2(dot(d, r), dot(d, u)) / z));
  vec2 e = 1. - smoothstep(vec2(w, h) * .5 - soft, vec2(w, h) * .5 + soft, abs(q));
  return e.x * e.y;
}

void main() {
  float lon = (vUv.x - .5) * 6.2831853, lat = (vUv.y - .5) * 3.1415927;
  vec3 d = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat));

  vec3 c = mix(vec3(.004, .001, .001), vec3(.018, .005, .005), smoothstep(-.4, .7, d.y));
  /* faint bands, so that a ripple always has something to bend */
  float band = sin(d.y * 27. + 2.2 * sin(lon * 2. + 1.)) * .5 + .5;
  c += vec3(.050, .014, .013) * band * band * smoothstep(-.8, .3, d.z) + vec3(.012, .008, .010) * smoothstep(-.2, .8, d.z);

  /* red tubes */
  c += vec3(3.8, .19, .11) * (card(d, -66., 4., 7., 130., 1.5) + card(d, -82., 4., 2.5, 130., 1.) * .8
     + card(d, 112., 0., 8., 120., 3.) + card(d, 152., 0., 4., 120., 2.));
  /* white: a box overhead and two strips */
  c += vec3(5.4, 4.8, 4.1) * card(d, -30., 50., 30., 22., 3.);
  c += vec3(3.4, 3.0, 2.6) * card(d, -14., 8., 5., 96., 1.5);
  c += vec3(2.3, 1.7, 1.1) * card(d, 68., 22., 9., 80., 2.);
  /* amber and a sour green, behind him */
  c += vec3(.75, .50, .12) * card(d, 176., 8., 30., 20., 6.) + vec3(.22, .27, .07) * card(d, -140., -8., 50., 26., 10.);
  /* the floor */
  c += vec3(.22, .014, .010) * (1. - smoothstep(-.95, -.30, d.y)) + vec3(1.3, .055, .035) * card(d, 10., -40., 100., 4., 2.);
  color = vec4(c, 1.);
}`;

/* ---- the alley ------------------------------------------------------------- */

export const BACKDROP = HEADER + NOISE + /* glsl */`
in vec2 vUv; out vec4 color;
uniform float uTime, uAspect, uDistance, uFocal, uFloor;
uniform vec2 uEye, uLensShift;

const float WALL = -260., ENDLESS = 1e6;

/* Brightness of a light tube: x and depth z of its foot, height of its top, half width. */
float tube(vec3 ro, vec3 rd, vec3 at, float top, float width, float reach) {
  float t = (at.z - ro.z) / rd.z;
  if (t < 0. || t > reach) return 0.;
  vec2 q = ro.xy + rd.xy * t - at.xy;
  width *= uDistance / 346.;
  float d = length(vec2(q.x, max(q.y - top, 0.)));
  return (1. - smoothstep(width * .5, width, d)) * 5. + exp(-d / (width * 7.)) * .42 + exp(-d / (width * 34.)) * .16;
}
/* where across the page (-1 to 1) a tube stands, whatever the page's shape */
vec3 at(float across, float z) { return vec3(across * uAspect * (uDistance - z) / uFocal, 0., z); }

vec3 room(vec3 ro, vec3 rd, float blur, float reach) {
  const vec3 RED = vec3(1., .050, .030), AMBER = vec3(1., .42, .10);
  bool toWall = reach >= ENDLESS;
  vec3 c = toWall ? vec3(.007, .002, .002) : vec3(0);
  c += RED * tube(ro, rd, at(-.966, -70.), 400., 1.1 + blur, reach) * .50;
  c += RED * tube(ro, rd, at(-.46, -205.), 58., .7 + blur, reach) * .20;
  c += RED * tube(ro, rd, at(-.055, -150.), 400., .9 + blur, reach) * .34;
  c += AMBER * tube(ro, rd, at(.125, -225.), 40., .7 + blur, reach) * .16;
  c += RED * tube(ro, rd, at(.255, -240.), 78., .6 + blur, reach) * .13;
  float t = (WALL - ro.z) / rd.z;
  if (toWall && t > 0.) {
    vec2 q = ro.xy + rd.xy * t;
    c *= 1. - .35 * (1. - smoothstep(0., .9, abs(mod(q.x + 20., 58.) - 29.)));   /* panel seams */
    c += vec3(.012, .004, .003) * (1. - smoothstep(-60., 150., q.y)) * noise(q * .05);
  }
  return c;
}

void main() {
  vec2 p = (vUv * 2. - 1.) * vec2(uAspect, 1.);
  vec3 ro = vec3(uEye, uDistance), rd = normalize(vec3((p - uLensShift) / uFocal, -1.));
  float t = (uFloor - ro.y) / rd.y;
  if (rd.y >= 0. || ro.z + rd.z * t <= WALL) { color = vec4(room(ro, rd, 0., ENDLESS), 1.); return; }

  /* wet floor: what stands in front of this spot, plus what the puddles mirror */
  vec3 h = ro + rd * t;
  float wet = smoothstep(.30, .62, noise(h.xz * .022 + 3.) * .7 + noise(h.xz * .07) * .3);
  vec2 g = vec2(noise(h.xz * .55 + uTime * .3), noise(h.xz * .55 + 40. - uTime * .24)) - .5;
  g *= mix(.10, .022, wet);
  vec3 r = normalize(vec3(rd.x + g.x, -rd.y + abs(g.y) * .4, rd.z));
  float fresnel = .30 + .70 * pow(1. - max(-rd.y, 0.), 6.);
  vec3 c = room(ro, rd, 0., t) + room(h, r, mix(5., .4, wet), ENDLESS) * mix(.35, .85, wet) * fresnel;
  color = vec4(c + vec3(.010, .002, .002), 1.);
}`;

/* ---- the statue ------------------------------------------------------------ */

/* Only the pool at his feet moves. Gradient in xyz, height in w. */
const POOL = /* glsl */`
uniform float uTime;
vec4 pool(vec3 p) {
  float amount = 1. - smoothstep(-60., -52., p.y);
  if (amount <= 0.) return vec4(0);
  vec3 k[5] = vec3[5](vec3(.21, .33, .12), vec3(-.17, .41, .26), vec3(.36, .24, -.31), vec3(-.42, .58, .13), vec3(.12, .76, -.44));
  vec4 sum = vec4(0);
  for (int i = 0; i < 5; i++) {
    float f = float(i), size = .42 / (1. + f * .62);
    float phase = dot(k[i], p) + uTime * (.55 + .21 * f) + f * 1.7 + .8 * sin(dot(k[(i + 2) % 5].zxy, p) * .6 + uTime * .3);
    sum += vec4(k[i] * cos(phase), sin(phase)) * size;
  }
  return sum * amount;
}
`;

export const STATUE_VERTEX = HEADER + POOL + /* glsl */`
layout(location = 0) in vec3 aPosition;    /* 0..1 inside the bounding box */
layout(location = 1) in vec2 aNormal;      /* octahedral */
layout(location = 2) in vec3 aLook;        /* finish (0 skin, 1 ornament), shade, hollow (.5 is flat) */
uniform vec3 uMin, uMax, uAt;
uniform mat4 uView;
uniform mat3 uTurn;
uniform float uMirror, uFloor;
out vec3 vPlace, vWorld, vNormal, vLook;
void main() {
  vec3 p = mix(uMin, uMax, aPosition);
  vec3 n = vec3(aNormal, 1. - abs(aNormal.x) - abs(aNormal.y));
  if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x >= 0. ? 1. : -1., n.y >= 0. ? 1. : -1.);
  n = normalize(n);
  p += n * pool(p).w * .9;
  vPlace = p; vNormal = n; vLook = aLook;
  vWorld = uTurn * p + uAt;
  vec3 shown = vWorld;
  if (uMirror > .5) shown.y = 2. * uFloor - shown.y;
  gl_Position = uView * vec4(shown, 1.);
}`;

export const STATUE = HEADER + POOL + /* glsl */`
in vec3 vPlace, vWorld, vNormal, vLook; out vec4 color;
uniform sampler2D uLight, uInterface;
uniform sampler3D uField;
uniform vec3 uFieldOrigin, uFieldSize, uEye;
uniform float uFieldCell, uGlassZ, uMirror, uFloor, uSpin;
uniform vec2 uGlassHalf;
uniform mat3 uTurn;

/*
  The look, in the same terms as the sliders it was tuned with.
  Ripples bend only the reflections; the carving itself never moves.
*/
const float RIPPLE = .37;    /* depth of the fine ripples */
const float DENSITY = .4;    /* how many of them */
const float SWELL = .1;      /* the broad, slow undulation */
const float SPEED = .39;
const float FILM = 2.;       /* oil colours at the edges */
const vec3 SKIN = vec3(.98, .96, .96), ORNAMENT = vec3(1.05, .66, .27);

/* Slope of one wave whose phase is bent by three slow ones, so the lines bunch and curl. Runs downwards. */
vec3 wave(vec3 p, float t, vec3 dir, float freq, float speed, float bend) {
  const vec3 k1 = vec3(.21, .13, -.17), k2 = vec3(-.34, .27, .29), k3 = vec3(.52, -.41, .47);
  float a = dot(p, k1) + t * .21, b = dot(p, k2) - t * .27 + 1.3, c = dot(p, k3) + t * .33 + 4.;
  float s = dot(p, dir) + bend * (2.6 * sin(a) + 1.5 * sin(b + sin(a)) + .7 * sin(c));
  vec3 ds = dir + bend * (2.6 * cos(a) * k1 + 1.5 * cos(b + sin(a)) * (k2 + cos(a) * k1) + .7 * cos(c) * k3);
  return cos(s * freq + t * speed) * ds;
}
vec3 ripple(vec3 place) {
  float t = uTime * SPEED;
  vec3 p = place * .47, q = p * DENSITY;
  vec3 swell = .20 * wave(p, t, vec3(.25, 1., .2), .62, .9, .8) + .12 * wave(p.zxy, t, vec3(.7, .3, -.5), 1.05, 1.1, .7).yzx;
  float patches = .5 + .5 * sin(dot(q, vec3(.19, .23, .11)) + 1.7 * sin(dot(q, vec3(-.13, .17, .21)) + t * .19) + t * .31);
  vec3 fine = (.05 + .15 * patches) * wave(q, t, vec3(.3, .95, .1), 3.7, 3., 1.35)
            + (.02 + .05 * (1. - patches)) * wave(q.yzx, t, vec3(.8, .1, -.45), 6.4, 3.1, 1.25).zxy;
  return swell * .34 * SWELL + fine * .62 * RIPPLE;
}

/* distance to his own surface, in mm */
float field(vec3 p) {
  vec3 g = (vec3(p.x, -p.z, p.y) - uFieldOrigin) / uFieldCell + .5;
  return (texture(uField, g / uFieldSize).r * 255. - 128.) / 127. * 12.;
}
vec3 light(vec3 d, float lod) {
  vec2 uv = vec2(atan(d.x, d.z) / 6.2831853 + .5 + uSpin, asin(clamp(d.y, -1., 1.)) / 3.1415927 + .5);
  return textureLod(uLight, uv, lod).rgb;
}
vec3 tilt(vec3 d, float a) { float c = cos(a), s = sin(a); return vec3(d.x, c * d.y - s * d.z, s * d.y + c * d.z); }
vec3 bend(vec3 n, vec3 slope) { return normalize(n - (slope - n * dot(slope, n))); }

void main() {
  float ornament = vLook.x, shade = vLook.y, hollow = vLook.z * 2. - 1.;

  vec3 slope = ripple(vPlace) * (1. - .72 * ornament);
  vec3 n = bend(bend(normalize(vNormal), pool(vPlace).xyz * .85), slope);
  vec3 N = normalize(uTurn * n), I = normalize(vWorld - uEye);
  if (dot(N, I) > 0.) N = normalize(N - I * dot(N, I) * 1.02);
  vec3 R = reflect(I, N);
  float spread = max(length(dFdx(R)), length(dFdy(R)));
  float sharp = clamp(log2(max(spread * 163., 1.)), 0., 7.), lod = sharp;

  /* What he sees of himself: walk the reflection through the distance field. */
  vec3 ray = R * uTurn, start = vPlace + n * (2.3 + .6 * ornament);
  float t = 0., closest = 9.;
  bool hit = false;
  for (int i = 0; i < 22 && t < 60.; i++) {
    float d = field(start + ray * t);
    closest = min(closest, d / (t + 1.5));
    if (d < .25) { hit = true; break; }
    t += max(d * .92, .3);
  }
  vec3 seen = R;
  float dim = 1.;
  if (hit) {
    vec3 h = start + ray * t;
    const vec2 e = vec2(.9, 0.);
    vec3 g = normalize(vec3(field(h + e.xyy) - field(h - e.xyy), field(h + e.yxy) - field(h - e.yxy), field(h + e.yyx) - field(h - e.yyx)) + 1e-5);
    vec3 second = reflect(ray, g);
    if (dot(second, g) < 0.) second = -second;
    seen = uTurn * second;
    dim = .66 * smoothstep(-1., 5., field(h + second * 5.)) + .06;
    lod = max(lod, 1.) + 2.4;
  }
  lod += ornament * 1.1;

  float facing = clamp(dot(-I, N), 0., 1.), fresnel = pow(1. - facing, 5.);
  float split = .008 * (1. + 3. * fresnel);
  vec3 c = vec3(light(tilt(seen, split), lod).r, light(seen, lod).g, light(tilt(seen, -split), lod).b) * dim;
  if (hit) {
    /* The field is coarse. Close by, on skin and on fine ornament, only hint at what it found. */
    c = mix(light(N, 5.) * .16, c, smoothstep(1.5, 8., t));
    c = mix(light(N, 4.5) * .25, c, mix(.42, 1., ornament));
    c = mix(c, light(R, sharp + 1.) * .5, ornament * .75);
  } else c *= mix(.55, 1., smoothstep(0., .22, closest));

  /* Hair, wreath, boots and Goliath are satin, so that small shapes show; skin is a mirror. */
  vec3 satin = (light(N, 5.2) * 1.25 + light(R, 3.6) * .55) * mix(1., 1. - smoothstep(.25, 1., shade), .9);
  c = mix(c, satin + c * .30, .80 * ornament);

  /* A mirror alone hides the carving: a key light on it, dark hollows, bright ridges. */
  vec3 body = normalize(uTurn * normalize(vNormal));
  float key = smoothstep(-.55, .95, dot(body, normalize(vec3(-.55, .42, .72))));
  c += vec3(.034, .026, .031) * pow(key, 1.6) * (1. - ornament);
  c *= mix(1., mix(.20, 1.22, key), 1. - .5 * ornament);
  c *= 1. - .92 * smoothstep(0., .62, hollow) + .5 * smoothstep(0., .8, -hollow);

  vec3 oil = .5 + .5 * cos(6.283 * (vPlace.y * .016 + slope.x * .4 + uTime * SPEED * .02 + facing * 1.1 + vec3(0., .36, .64)));
  c *= mix(vec3(1.), oil * 1.7, min(1., pow(1. - facing, 1.6) * .62 * FILM) * (1. - ornament));
  c *= mix(mix(SKIN, ORNAMENT, ornament), vec3(1.), fresnel * (1. - .6 * ornament));
  c *= mix(1., 1. - smoothstep(.30, 1.02, shade), .35 + .60 * ornament);

  /* The lit machine is in front of him, so he reflects it, from behind. */
  if (!hit && R.z > .02) {
    vec2 g = (vWorld.xy + R.xy * (uGlassZ - vWorld.z) / R.z) / uGlassHalf * .5 + .5;
    if (all(greaterThan(g, vec2(0))) && all(lessThan(g, vec2(1)))) {
      vec3 menu = textureLod(uInterface, vec2(g.x, 1. - g.y), clamp(lod + 1.4, 0., 6.)).rgb;
      c += menu * menu * 2.2;
    }
  }
  if (uMirror > .5) {
    if (vWorld.y < uFloor) discard;
    c *= .42 * exp(-(vWorld.y - uFloor) * .030);
  }
  color = vec4(c, 1.);
}`;

/* ---- rain ------------------------------------------------------------------ */

export const DROP_VERTEX = /* glsl */`#version 300 es
layout(location = 0) in vec4 aDrop;        /* x, y, radius, stretch */
layout(location = 1) in float aStrength;
uniform vec2 uSize;
out vec2 vAt; out float vRadius, vStrength;
void main() {
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vRadius = aDrop.z; vStrength = aStrength;
  vec2 p = (aDrop.xy + vAt * vec2(aDrop.z, aDrop.z * aDrop.w)) / uSize * 2. - 1.;
  gl_Position = vec4(p.x, -p.y, 0., 1.);
}`;

/* KIND: 0 large drops (height, and height * radius), 1 spray (height), 2 a wiped streak (alpha removes spray) */
export const DROP = HEADER + /* glsl */`
in vec2 vAt; in float vRadius, vStrength; out vec4 color;
uniform int uKind;
void main() {
  float d = dot(vAt, vAt);
  if (d > 1.) discard;
  float height = (1. - d) * (1. - d) * vStrength;
  if (uKind == 0) color = vec4(height, height * vRadius / 64., 0., height);
  else if (uKind == 1) color = vec4(height, 0., 0., 0.);
  else color = vec4(0., 0., 0., smoothstep(0., .5, 1. - d));
}`;

export const FADE = HEADER + /* glsl */`out vec4 color; void main() { color = vec4(1. / 255., 0., 0., 0.); }`;

/* ---- the pane -------------------------------------------------------------- */

export const GLASS = HEADER + NOISE + /* glsl */`
in vec2 vUv; out vec4 color;
uniform sampler2D uScene, uDrops, uSpray, uInterface, uFrost;
uniform vec2 uSize;                        /* CSS px */
uniform float uTime, uKick, uStill;

/* height of the water as a dome, and the radius of the drop it belongs to */
vec2 water(vec2 uv) {
  const float EDGE = .26;
  vec2 drops = texture(uDrops, uv).rg;
  float spray = texture(uSpray, uv).r, h = drops.r + spray;
  return vec2(sqrt(clamp((h - EDGE) / (1. - EDGE), 0., 1.)), (drops.g * 64. + spray * 5.) / max(h, .001));
}
vec3 scene(vec2 uv, float lod) { return textureLod(uScene, clamp(uv, .001, .999), lod).rgb; }
/* four samples, so that the blocks of a small mip do not show */
vec3 softScene(vec2 uv, float lod) {
  vec2 e = exp2(lod) * .55 / uSize;
  return (scene(uv + e, lod) + scene(uv - e, lod) + scene(uv + vec2(e.x, -e.y), lod) + scene(uv + vec2(-e.x, e.y), lod)) * .25;
}
vec4 screen(vec2 uv, float lod) { return textureLod(uInterface, vec2(uv.x, 1. - uv.y), lod); }
vec3 glow(vec2 uv, float lod) { vec3 c = screen(uv, lod).rgb; return c * c; }

/*
  The picture tube. Only the interface goes through it: line jitter, colours
  that miss each other, scanlines, a phosphor grille, a slow rolling bar. uKick
  is 1 just after a click and tears the picture.
*/
vec3 tube(vec2 uv, float zone, out float alpha) {
  vec2 px = vec2(uv.x, 1. - uv.y) * uSize, k = 1. / uSize;
  float t = uTime * (1. - uStill), row = floor(px.y / 3.), tick = floor(t * 24.), jump = floor(t * 30.);

  float away = (px.y - fract(t * .085) * 1.25 * uSize.y) / 34., bar = exp(-away * away) * (1. - uStill);
  float shift = (hash(vec2(row, tick)) - .5) * .34 + bar * .7 * sin(px.y * .5 + t * 30.);
  float block = floor(px.y / 26.);
  shift += (hash(vec2(block, 7. + jump)) - .5) * 46. * step(.62, hash(vec2(block, jump))) * uKick * uKick;

  float miss = .75 + bar * .8 + uKick * 4.;
  vec4 r = screen(uv + vec2(shift - miss, 0.) * k, 0.), g = screen(uv + vec2(shift, 0.) * k, 0.), b = screen(uv + vec2(shift + miss, 0.) * k, 0.);
  alpha = max(g.a, max(r.a, b.a) * .6);
  vec3 c = vec3(r.r, g.g, b.b);
  c = c * c * .92 + (glow(uv + vec2(shift - 2.4, 0.) * k, 1.) + glow(uv + vec2(shift + 2.4, 0.) * k, 1.)) * .07;

  float line = mix(.50, 1.24, .5 + .5 * cos(px.y * 2.0943951));
  line = mix(line, 1.02, clamp(dot(c, vec3(.4)) * .42, 0., .55));          /* bright lines swell */
  float stripe = mod(floor(px.x), 3.);
  vec3 grille = stripe < .5 ? vec3(1.20, .86, .86) : stripe < 1.5 ? vec3(.88, 1.16, .88) : vec3(.88, .88, 1.20);
  c *= line * grille * (1. + bar * .22) * (1. + .025 * sin(t * 47.));
  /* a tube is never quite black */
  c += vec3(.030, .0034, .0026) * zone * line * (1. + bar * 1.6) * (.85 + .3 * hash(vec2(floor(px.x / 2.), row) + tick));
  return c;
}

/* A drop's dark rim, bright lower side and the lamp caught in it. n points outwards. */
vec3 drop(vec3 c, vec2 n, float on, float radius, vec3 lamp) {
  const vec2 LAMP = vec2(-.53, .85);
  float l = length(n);
  c *= 1. - .62 * smoothstep(.62, .98, l) * on;
  c *= 1. + .5 * smoothstep(-.1, .75, dot(n, -LAMP)) * on * (1. - smoothstep(.7, .95, l));
  return c + lamp * mix(.30, 1., smoothstep(3., 9., radius)) * smoothstep(.50, .86, dot(n, LAMP)) * (1. - smoothstep(.80, .98, l)) * on * on;
}
vec3 filmic(vec3 c) {
  c = max(c, 0.);
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  return pow(clamp(c, 0., 1.), vec3(1. / 2.2));
}

void main() {
  vec2 e = 1. / uSize, w = water(vUv);
  float on = smoothstep(0., .35, w.x);
  vec2 n = -.5 * w.y * vec2(water(vUv + vec2(e.x, 0.)).x - water(vUv - vec2(e.x, 0.)).x, water(vUv + vec2(0., e.y)).x - water(vUv - vec2(0., e.y)).x);
  n *= on / sqrt(1. + dot(n, n));

  /* A drop shows the far scene upside down, but only magnifies what is printed on the glass. */
  float frost = texture(uFrost, vec2(vUv.x, 1. - vUv.y)).r;
  vec2 far = vUv - n * vec2(uSize.y / uSize.x, 1.) * .20, near = vUv - n * 8. / uSize;
  vec3 c = mix(softScene(far, 3. * frost), scene(far, 0.), max(on, 1. - frost));
  c = c * (1. - .80 * frost * (1. - .45 * on)) + scene(vUv, 4.5) * .05;

  float alpha;
  vec3 picture = tube(near, frost, alpha), halo = glow(near, 5.);
  c = c * (1. - alpha * .97) + picture * 1.75;
  c += (glow(near, 3.) * .30 + halo * .22 + glow(near, 6.5) * .14) * (1. - .8 * alpha);

  c = drop(c, n, on, w.y, vec3(1.1, .62, .42) + screen(near, 5.).rgb * .5);
  color = vec4(filmic(c * 1.08) + (hash(gl_FragCoord.xy + fract(uTime) * 71.) - .5) * .016, 1.);
}`;
