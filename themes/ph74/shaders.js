/*
  pH 7.4 — shaders
  ---------------------------------------------------------------------------
  SCENE draws the room in linear light. DOWN and UP make the bloom from it,
  FINAL grades the two together. Lengths are metres. x runs across the hall,
  y up from the water, and -z down the hall. What the textures hold is in
  assets/plates.txt.
*/

const HEADER = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 o;
`;

export const FULLSCREEN = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`;

export const SCENE = HEADER + `
uniform vec2 uRes;
uniform float uTime;
/* a tall screen shows a strip: put his eye beside the copy and the water under it */
const vec2 PHONE = vec2(.504, -.746);
uniform sampler2D uMain, uMirror, uWater, uRingLight, uRingEnv, uHead, uDepth;
uniform vec2 uTurn;
uniform vec3 uRingPos;
uniform mat3 uRingRot;
const float W = 3.4, H = 11., FAR = 43.2, DEPTH = 1.55, F = 1.375;
const vec3 EYE = vec3(-.5, .30, 2.4);
/* optical axis on screen: straight down the hall */
const vec2 AXIS = vec2(-.24, -.09);

/* equisolid fisheye, both ways. Screen unit = half the height. */
vec3 dirOf(vec2 p) {
  p -= AXIS;
  float r = length(p) + 1e-6, h = 2. * asin(min(r / (2. * F), .999));
  vec3 d = vec3(p / r * sin(h), -cos(h));
  if (abs(d.y) < 1e-4) d.y = 1e-4;
  return normalize(d);
}

vec2 screenOf(vec3 q) {
  vec3 v = normalize(q - EYE);
  float l = length(v.xy) + 1e-6;
  return AXIS + v.xy / l * 2. * F * sin(.5 * acos(clamp(-v.z, -1., 1.)));
}

vec2 plate(vec3 q) {
  vec2 p = screenOf(q);
  return clamp(vec2((p.x + 2.05) / 4.1, (1.20 - p.y) / 2.15), vec2(.001), vec2(.999));
}

vec4 lin(vec4 c) { return vec4(pow(c.rgb, vec3(2.2)) * 4., c.a); }

vec3 wallHit(vec3 ro, vec3 rd, out float t) {
  vec3 k = vec3(rd.x > 0. ? W : -W, rd.y > 0. ? H : -DEPTH, rd.z < 0. ? -FAR : 6.);
  vec3 q = (k - ro) / rd;
  t = min(q.x, min(q.y, q.z));
  return ro + rd * t;
}

vec3 water(vec2 p) {
  vec3 a = texture(uWater, p / 3.2 + uTime * vec2(.030, .019)).rgb,
       b = texture(uWater, p.yx / 4.7 + uTime * vec2(-.022, .027) + .37).rgb;
  return vec3(min(a.r, b.r) * 5., (a.gb - .5) * 4.6 + (b.bg - .5) * 4.6);
}

/* long swell: height, then slope. Amplitudes add up to about 5 cm. ring.js has the same numbers as K. */
vec3 swell(vec2 p) {
  vec3 s = vec3(0.);
  float t = uTime;
  const vec4 K[5] =
      vec4[5](vec4(.9, 1.9, .95, .0140), vec4(-1.7, 1.5, 1.20, .0110), vec4(3.1, .7, 1.75, .0075),
              vec4(-2.6, 3.9, 2.30, .0055), vec4(5.2, 4.1, 3.00, .0036));
  for (int i = 0; i < 5; i++) {
    float a = dot(K[i].xy, p) - K[i].z * t + float(i) * 1.7;
    s.x += K[i].w * sin(a);
    s.yz += K[i].w * cos(a) * K[i].xy;
  }
  return s;
}

const vec3 SUN = vec3(.957, .272, -.101);
/* towards the light, seen square to the hall */
const vec2 SLOPE = vec2(.743, .669);
/* z, density. None in the nearest bays: his face is pressed against those */
const vec2 BAY[4] = vec2[4](vec2(-9.45, .74), vec2(-14.85, .60), vec2(-22.95, .36), vec2(-33.75, .2));

float n1(float x, float k) {
  float i = floor(x), u = x - i;
  u = u * u * (3. - 2. * u);
  return mix(fract(sin(i * 127.1 + k * 311.7) * 43758.5), fract(sin((i + 1.) * 127.1 + k * 311.7) * 43758.5),
             u);
}

float curtain(vec2 q, float k) {
  /* across the shafts; metres travelled since the window */
  float v = dot(q, vec2(-SLOPE.y, SLOPE.x)), d = (W - q.x) / SLOPE.x;
  /* height at which this light came through the wall */
  float top = q.y + d * SLOPE.y;
  float band = smoothstep(.47, .72, n1(v * 1.35 + .40 * sin(uTime * .19 + k * 1.7) + k * 7.3, k)) *
               (.72 + .28 * n1(v * 3.6 - uTime * .02, k + 9.));
  /* damp air drifting down the shafts */
  float dust = .72 + .56 * n1(d * .55 + v * .5 + uTime * .30, k + 21.);
  return band * dust * (1. + .34 * sin(uTime * .80 - k * .9)) * smoothstep(9.4, 7.4, top) *
         smoothstep(-.5, 1.5, top) * exp(-d * .055);
}

/* outside: plain white, nothing else */
const vec3 SKY = vec3(9.);
/* Whoever is outside is so far off that what a window shows depends only on the direction you look in. He is
   one plate plus his depth: to turn his head, undo the lens, turn the point about a spot just behind the eye
   (so the eye stays in its window), redo the lens. outside() needs the inverse (which point of the plate
   lands here?), found by a few fixed-point steps. */
const vec2 PIVOT = vec2(.8621, .0953);
const mat2 LENS = mat2(1.8750, .0594, -.1574, 2.2637);

vec2 headUv(vec2 p) {
  return clamp(vec2((p.x + .246) / 2.296, (1.20 - p.y) / 1.548), vec2(.001), vec2(.999));
}

vec2 turned(vec2 p) {
  float z = (texture(uDepth, headUv(p)).r * .54 + .34) * 4. - 2.;
  vec3 x = vec3(inverse(LENS) * (p - PIVOT) * (1. + z * .25), z - .28);
  vec2 c = cos(uTurn), s = sin(uTurn);
  x.xz = vec2(x.x * c.x + x.z * s.x, x.z * c.x - x.x * s.x);
  x.yz = vec2(x.y * c.y + x.z * s.y, x.z * c.y - x.y * s.y);
  return PIVOT + LENS * x.xy / (1. + (x.z + .28) * .25);
}

vec3 outside(vec3 rd) {
  vec2 p = screenOf(EYE + rd), q = p;
  for (int i = 0; i < 5; i++) q += p - turned(q);
  vec4 c = lin(textureLod(uHead, headUv(q), 0.));
  return c.rgb + (1. - c.a) * SKY;
}

vec3 hall(vec3 ro, vec3 rd, bool mir, out float t) {
  vec3 q = wallHit(ro, rd, t);
  vec2 uv = plate(mir ? vec3(q.x, -max(q.y, 0.), q.z) : q);
  vec4 c = lin(mir ? texture(uMirror, uv) : texture(uMain, uv));
  /* light thrown up by the water, only on the walls' lower part */
  float ca = water(vec2(q.z, q.y * 1.5 + q.x) * .8).x;
  c.rgb *= 1. + (ca - .75) * .22 * exp(-max(q.y, 0.) * .9) * step(0., q.y) * step(t, 1e4) *
                    smoothstep(.9, 1., c.a);
  return c.a > .996 ? c.rgb : c.rgb + (1. - smoothstep(.04, .97, c.a)) * outside(rd);
}

/* The swim ring is a real solid: found by marching, free to heave, pitch, roll and turn. Only its light is
   baked: how much reaches each side of it (uRingLight, by direction in the room, so it stays put while the
   ring turns) and what it mirrors. */
const float R1 = .46, R2 = .172;

float torus(vec3 l) { return length(vec2(length(l.xz) - R1, l.y)) - R2; }

/* the same, with seams, welds and the puckers of the inner wall */
float vinyl(vec3 l) {
  float a = atan(-l.z, l.x) - .698, e = (length(l.xz) - R1) / R2, inner = max(-e, 0.), s = sin(a * 5.),
        h = l.y / R2 * 16.;
  return torus(l) + .011 * exp(-49. * s * s) + .0030 * sin(a * 41. + 3. * sin(a * 7.)) * inner * inner +
         .0012 * sin(a * 97.) * inner + .0030 * exp(-h * h);
}

vec3 vinylN(vec3 l) {
  const vec2 e = vec2(.0025, -.0025);
  return normalize(e.xyy * vinyl(l + e.xyy) + e.yyx * vinyl(l + e.yyx) + e.yxy * vinyl(l + e.yxy) +
                   e.xxx * vinyl(l + e.xxx));
}

/* nearest approach of a ray to the vinyl: distance along it, and how far off it passes */
vec2 meet(vec3 ro, vec3 rd) {
  vec3 m = ro - uRingPos;
  float b = dot(m, rd), h = b * b - dot(m, m) + .42;
  if (h < 0. || -b + sqrt(h) < 0.) return vec2(-1., 9.);
  m = m * uRingRot;
  vec3 d = rd * uRingRot;
  float t = max(-b - sqrt(h), 0.), end = -b + sqrt(h), best = 9., at = t;
  for (int i = 0; i < 64; i++) {
    vec3 x = m + d * t;
    float s = torus(x);
    if (s < .02) s = vinyl(x) * .85;
    if (s < best) {
      best = s;
      at = t;
    }
    if (s < .0006 || t > end) break;
    t += max(s, .0018);
  }
  return vec2(at, best);
}

vec3 stripe(vec3 l) {
  float a = atan(-l.z, l.x);
  return mix(vec3(.86, .85, .80), vec3(.74, .045, .030), smoothstep(-.04, .04, sin(5. * a - 3.4907)));
}

vec3 ringLight(vec3 q) {
  vec3 w = q - uRingPos;
  return lin(textureLod(uRingLight,
                        vec2(atan(-w.z, w.x) / 6.28319, .5 + atan(w.y, length(w.xz) - R1) / 6.28319), 0.))
             .rgb *
         vec3(1.95, 1.75, 1.7);
}

vec3 ringEnv(vec3 d, float blur) {
  vec4 c = lin(textureLod(
      uRingEnv, vec2(.5 + atan(d.x, -d.z) / 6.28319, .5 - asin(clamp(d.y, -1., 1.)) / 3.14159), blur));
  vec3 e = c.rgb + (1. - c.a) * vec3(6.);
  /* two panes of daylight behind the lens */
  vec2 a = vec2(atan(d.x, -d.z) - 2.15, asin(clamp(d.y, -1., 1.)) - .95);
  a.x += a.y * .35;
  float w = .02 + .02 * blur;
  return e + 6. * smoothstep(.27 + w, .27 - w, abs(a.y)) *
                 (smoothstep(.13 + w, .13 - w, abs(a.x + .2)) + smoothstep(.13 + w, .13 - w, abs(a.x - .2)));
}

/* water beaded on the vinyl. xy: which way a bead bends the surface; z: inside one or not; w: its lit spot */
vec4 beads(vec2 u, float k, float some) {
  vec2 c = floor(u), f = u - c;
  float a = fract(sin(dot(c, vec2(127.1, 311.7)) + k) * 43758.5), b = fract(a * 57.31), e = fract(b * 91.17);
  if (e > some) return vec4(0.);
  float rad = mix(.13, .36, b * b);
  vec2 v = (f - vec2(mix(rad, 1. - rad, a), mix(rad, 1. - rad, fract(e * 37.7)))) / rad;
  v.y *= v.y > 0. ? 1.15 : .85;
  float d = length(v);
  return vec4(v, smoothstep(1., .8, d),
              smoothstep(.42, .1, length(v - vec2(.36, .40))) +
                  .35 * smoothstep(.5, .95, d) * smoothstep(.1, -.8, v.y + v.x * .5));
}

void main() {
  float asp = uRes.x / uRes.y;
  vec2 p = (gl_FragCoord.xy * 2. - uRes) / uRes.y;
  if (asp > 1.86) p *= 1.86 / asp;
  if (asp < .9) p = p * 1.12 + PHONE;
  vec3 ro = EYE, rd = dirOf(p);
  float t = uTime;
  float th;
  vec3 wall = wallHit(ro, rd, th), col;
  float tw = 1e5;
  /* march down to the moving surface */
  if (rd.y < 0.) {
    tw = ro.y / -rd.y;
    for (int i = 0; i < 4; i++) tw = (ro.y - swell((ro + rd * min(tw, 60.)).xz).x) / -rd.y;
  }
  /* the water line rides up and down the tiles */
  if (tw > th && wall.y < swell(wall.xz).x) tw = th - .001;
  if (tw < th) {
    vec3 w = ro + rd * tw;
    vec3 sw = swell(w.xz), wa = water(w.xz * .8);
    float fade = 1. / (1. + tw * .13);
    vec2 d = w.xz - uRingPos.xz;
    float rr = length(d);
    vec2 g = sw.yz * 1.25 + wa.yz * .046 * fade;
    g += d / rr * sin((rr - .6) * 22. - t * 3.) * exp(-max(rr - .6, 0.) * 1.8) * .055 *
         smoothstep(.55, .64, rr);
    vec3 N = normalize(vec3(-g.x, 1., -g.y));
    float co = max(dot(-rd, N), .02), fr = .02 + .98 * pow(1. - co, 5.);
    vec3 rl = reflect(rd, N);
    rl.y = max(rl.y, .003);
    w.y = 0.;
    float t2;
    vec3 cr = min(hall(w, rl, true, t2), vec3(5.));
    if (rr < 2.2) {
      vec2 on = meet(w, rl);
      vec3 q = w + rl * on.x, l = (q - uRingPos) * uRingRot, n = uRingRot * vinylN(l), up = reflect(rl, n);
      cr = mix(cr,
               stripe(l) * ringLight(q) + ringEnv(up, 2.) * (.04 + .6 * pow(1. - max(dot(-rl, n), 0.), 5.)),
               smoothstep(.006, .001, on.y));
    }
    vec3 rf = refract(rd, N, 1. / 1.333), b = wallHit(w, rf, t2);
    vec3 cf = lin(texture(uMain, plate(b))).rgb;
    float lit = smoothstep(.2, 1.4, dot(cf, vec3(.33))), cau = water(b.xz + b.y).x;
    cf *= 1. + (cau - .8) * mix(.30, 1.1, lit);
    cf *= 1. - .45 * smoothstep(.34, .06, abs(length(b.xz - uRingPos.xz + vec2(-.2, .1)) - .46));
    /* the half you see through the water */
    vec2 un = rr < 1.5 ? meet(w, rf) : vec2(-1., 9.);
    if (un.y < .004) {
      vec3 u = w + rf * un.x, l = (u - uRingPos) * uRingRot, n = uRingRot * vinylN(l);
      float web = water(u.xz * 1.3 + u.y).x;
      vec3 body = stripe(l) * (.34 + .30 * max(n.y + .55, 0.) + .75 * web * max(n.y * .6 + .45, 0.)) *
                  vec3(.78, 1., .98);
      float skin = smoothstep(.004, .0, un.y);
      cf = mix(cf, body, skin);
      t2 = mix(t2, un.x * 1.6 - .45, skin);
    }
    vec3 ab = exp(-(t2 + .7) * vec3(.34, .050, .040));
    cf = cf * ab + vec3(.022, .150, .165) * (1. - ab.r);
    col = mix(cf, cr, fr);
    col *= 1. - .55 * smoothstep(.09, .0, abs(rr - .60));
  } else
    col = hall(ro, rd, false, th);
  vec4 r = vec4(0.);
  vec2 on = meet(ro, rd);
  float px = max(on.x, .1) * 1.5 / uRes.y;
  r.a = smoothstep(px * 1.3, px * .2, on.y - .0006);
  if (r.a > .002 && on.x < th) {
    vec3 q = ro + rd * on.x, l = (q - uRingPos) * uRingRot, n = uRingRot * vinylN(l);
    float ang = atan(-l.z, l.x), side = length(l.xz) > R1 ? 1. : -1.;
    r.rgb = stripe(l) * ringLight(q) * r.a;
    /* height above the water right here, right now */
    float up = q.y - swell(q.xz).x - .004 * (water(q.xz * 1.4).x - .8);
    /* how far the last waves climbed */
    float edge = .036 + .030 * n1(ang * 2.6 + side * 3., 3.) + .012 * n1(ang * 9., 5.) +
                 .010 * sin(t * .95 + ang * 2.);
    float wet = smoothstep(edge + .022, edge - .012, up), film = mix(.35, 1., wet),
          pol = atan(l.y, (length(l.xz) - R1) * side);
    vec2 skin = vec2(ang * R1, pol * R2 * side);
    vec4 bd = beads(skin / .021, 1., .55 - .4 * wet), bs = beads(skin / .0125 + 7.3, 5., .5 - .3 * wet);
    if (bd.z < .01) bd = bs;
    vec3 nb = normalize(
        n + (vec3(n1(ang * 60., 11.), n1(up * 130. + ang * 9., 12.), n1(ang * 47. + up * 60., 13.)) - .5) *
                mix(.03, .10, wet));
    vec3 rl = reflect(rd, nb);
    float below = smoothstep(.04, -.10, rl.y);
    vec3 env = mix(ringEnv(rl, mix(2., .5, wet)), vec3(.05, .17, .18), below);
    /* the ring hides part of the room from itself */
    vec3 ol = rl * uRingRot;
    env *= clamp(torus(l + ol * .10) / .085, .06, 1.) * clamp(torus(l + ol * .32) / .12, .10, 1.);
    float fr = mix(.035, .065, wet) + .55 * pow(1. - max(dot(-rd, nb), 0.), 5.);
    r.rgb = mix(r.rgb, r.rgb * (.70 + .10 * r.rgb), wet) + env * fr * film * r.a;
    r.rgb = mix(r.rgb, r.rgb * (.86 - .22 * bd.y), bd.z) +
            vec3(1., .99, .95) * bd.w * bd.z * (.18 + .5 * dot(r.rgb, vec3(.33))) * r.a;
    /* the water clinging to the vinyl catches the light */
    r.rgb += (env * .16 + .05) * smoothstep(.0075, .003, abs(up - .005)) * r.a;
    /* and shades the strip just above it */
    r.rgb *= 1. - .20 * smoothstep(.030, .006, up);
    r *= smoothstep(-.0015, .0025, up);
  } else
    r = vec4(0.);
  col = col * (1. - r.a) + r.rgb;
  /* light standing in the damp air, only where the sun gets in: from his profile to the far third */
  float L = min(min(tw, th), 30.), beam = 0.;
  for (int i = 0; i < 14; i++) {
    vec3 x = ro + rd * L * (float(i) + .5) / 14.;
    vec3 y = x + SUN * ((W - x.x) / SUN.x);
    float a = mod(-y.z, 2.7) - 1.35, d = y.y > 7.4 ? length(vec2(a, (y.y - 7.4) * .8)) - .8 : abs(a) - .8;
    beam += smoothstep(.22, -.22, d) * smoothstep(8.1, 10.5, -y.z) * smoothstep(33., 24., -y.z);
  }
  col += vec3(1., .985, .95) * beam * L / 14. * .0020 * (1. - r.a);
  /* Tyndall light: one far-off sun, so every shaft is parallel. A curtain of light stands in each lit bay,
     cut into broad soft bands by whatever is outside. Curtains are flat and square to the hall, so each is a
     single lookup, no marching */
  float rays = 0., cut = min(tw, th);
  for (int i = 0; i < 4; i++) {
    float z = BAY[i].x, s = (z - ro.z) / min(rd.z, -.02);
    if (s < 0. || s > cut) continue;
    vec3 x = ro + rd * s;
    rays += curtain(x.xy, float(i)) * BAY[i].y * smoothstep(0., 2.2, cut - s) * smoothstep(W, W - .9, x.x);
  }
  /* where they land */
  if (tw > th && wall.x < -W + .02)
    col *= 1. + .9 * curtain(wall.xy, floor(-wall.z / 5.4)) * smoothstep(-8.1, -10., wall.z);
  col = col * mix(1., .66, smoothstep(2., 14., cut)) + vec3(1., .985, .94) * rays * (1. - r.a * .8);
  col = max(col, 0.) * .5;
  float lum = dot(col, vec3(.3, .59, .11)) + 1e-4;
  /* deepen the shadows, lift the lit middle */
  o = vec4(col * pow(lum / .34, .36), 1.);
}
`;

export const DOWN = HEADER + `
uniform sampler2D uSrc;
uniform vec2 uStep;
uniform float uFirst;

void main() {
  vec2 u = gl_FragCoord.xy * uStep;
  vec2 d = uStep * .5;
  vec3 c = vec3(0);
  for (int i = 0; i < 4; i++) {
    vec2 e = vec2(i & 1, i >> 1) * 2. - 1.;
    vec3 s = texture(uSrc, u + e * d).rgb;
    if (uFirst > .5) s = min(max(s - .62, 0.) * 1.1, 2.2);
    c += s;
  }
  o = vec4(c * .25, 1.);
}
`;

export const UP = HEADER + `
uniform sampler2D uSrc;
uniform vec2 uStep;

void main() {
  vec2 u = gl_FragCoord.xy * uStep, d = uStep * 1.0;
  vec3 c = texture(uSrc, u).rgb * 4.;
  for (int i = 0; i < 4; i++) {
    vec2 e = vec2(i & 1, i >> 1) * 2. - 1.;
    c += texture(uSrc, u + e * d).rgb +
         texture(uSrc, u + vec2(e.x * (e.x == e.y ? 1. : 0.), e.y * (e.x == e.y ? 0. : 1.)) * d * 1.4).rgb *
             2.;
  }
  o = vec4(c / 16., 1.);
}
`;

export const FINAL = HEADER + `
uniform sampler2D uSrc, uBloom;
uniform vec2 uRes;
uniform float uTime, uPx;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 u = gl_FragCoord.xy / uRes;
  vec2 k = u - .5;
  vec3 c = vec3(texture(uSrc, u + k * (.0006 + dot(k, k) * .0022)).r, texture(uSrc, u).g,
                texture(uSrc, u - k * (.0006 + dot(k, k) * .0022)).b);
  c = c * .93 + texture(uBloom, u).rgb * .165;
  c *= 1. - dot(k, k) * .42;
  /* filmic shoulder */
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  /* a little faded, like an old digital photo */
  c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, .94);
  c = mix(c, c * c * (3. - 2. * c), .28);
  c = c * .982 + vec3(.012, .015, .018);
  float g = hash(floor(gl_FragCoord.xy / uPx) + fract(uTime) * 91.) - .5;
  c += g * .030 * (1.1 - c.g);
  o = vec4(c, 1.);
}
`;
