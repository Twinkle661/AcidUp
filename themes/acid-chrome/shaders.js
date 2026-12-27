/*
  Acid Chrome — shaders
  ---------------------------------------------------------------------------
  Everything metal is a pure mirror: its look is only the studio it reflects
  (ENV) and how its surface is bent (LIQUID).
*/

/* ---- shared pieces ------------------------------------------------------ */

/*
  Height of the liquid skin at p, with its gradient: xyz = gradient, w = height.
  Each ripple layer is sin(phase), and phase is a direction bent by three slow
  waves, so the lines bunch, part and curl the way they do on poured metal.
  They travel towards -y: the metal runs down.
*/
const LIQUID = /* glsl */`
  vec4 layer(vec3 p, float t, vec3 dir, float freq, float speed, float bend) {
    vec3 k1 = vec3(.21, .13, -.17), k2 = vec3(-.34, .27, .29), k3 = vec3(.52, -.41, .47);
    float a = dot(p, k1) + t * .21, b = dot(p, k2) - t * .27 + 1.3, c = dot(p, k3) + t * .33 + 4.;
    float s = dot(p, dir) + bend * (2.6 * sin(a) + 1.5 * sin(b + sin(a)) + .7 * sin(c));
    vec3 ds = dir + bend * (2.6 * cos(a) * k1 + 1.5 * cos(b + sin(a)) * (k2 + cos(a) * k1) + .7 * cos(c) * k3);
    float phase = s * freq + t * speed;
    return vec4(cos(phase) * ds, sin(phase) / freq);
  }
  /* where the fine ripples are strong: slow patches, never zero */
  float patches(vec3 p, float t) {
    return .5 + .5 * sin(dot(p, vec3(.19, .23, .11)) + 1.7 * sin(dot(p, vec3(-.13, .17, .21)) + t * .19) + t * .31);
  }
  vec4 swell(vec3 p, float t) {
    return .20 * layer(p, t, vec3(.25, 1., .2), .62, .9, .8) + .12 * layer(p.zxy, t, vec3(.7, .3, -.5), 1.05, 1.1, .7).yzxw;
  }
  vec4 ripples(vec3 p, float t) {
    float m = patches(p, t);
    return (.05 + .15 * m) * layer(p, t, vec3(.3, .95, .1), 3.7, 3., 1.35)
         + (.02 + .05 * (1. - m)) * layer(p.yzx, t, vec3(.8, .1, -.45), 6.4, 3.1, 1.25).zxyw;
  }
`;

const CHROME = /* glsl */`
  uniform samplerCube uEnv;
  uniform float uTime, uFilm;
  /* the studio itself drifts, so still metal shimmers too; derivatives pick the mip */
  vec3 drift(vec3 r) {
    float a = .22 * sin(uTime * .13);
    r.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * r.xz;
    r.y += .05 * sin(r.x * 3. + uTime * .4);
    return r;
  }
  vec3 studio(vec3 r) { return textureCube(uEnv, drift(r)).rgb; }
  vec3 satin(vec3 r) { return textureLod(uEnv, drift(r), 7.2).rgb; }
  /* thin oil on the metal: only where it turns away from the eye */
  vec3 film(vec3 c, float facing, float thick) {
    vec3 tint = .5 + .5 * cos(6.283 * (thick + facing * 1.1 + vec3(0., .36, .64)));
    float k = min(1., pow(clamp(1. - facing, 0., 1.), 1.6) * .62 * uFilm);
    return c * mix(vec3(1.), tint * 1.7, k);
  }
  vec3 finish(vec3 c) {
    c = max(c, 0.);
    c = c * (1. + c * .16) / (1. + c * .42);
    return pow(c, vec3(1. / 2.2));
  }
`;

/* ---- the studio: rendered once into a cube map --------------------------- */

export const envVertex = /* glsl */`
  varying vec3 vDir;
  void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
`;

/*
  Chrome needs contrast more than colour: white sky, black horizon, a few hard
  strips. The acid green, violet and pink are slivers between them.
*/
export const envFragment = /* glsl */`
  varying vec3 vDir;
  float strip(float x, float c, float w, float soft) { return smoothstep(w + soft, w, abs(x - c)); }
  void main() {
    vec3 d = normalize(vDir);
    float az = atan(d.x, d.z);
    float y = d.y + .11 * sin(az * 3. + 1.) + .05 * sin(az * 7. + d.y * 6.);
    vec3 violet = vec3(.17, .09, .42);

    vec3 sky = mix(vec3(1.02, 1.0, 1.1), violet * .55, smoothstep(.02, .52, y));
    sky = mix(sky, vec3(.012, .008, .03), smoothstep(.42, .78, y));
    vec3 ground = mix(vec3(.004, .003, .012), vec3(.30, .28, .42), smoothstep(-.04, -.55, y));
    ground = mix(ground, vec3(.02, .012, .05), smoothstep(-.55, -.95, y));
    /* fine bands in the plain parts, so that a ripple always has something to bend */
    float band = sin(y * 31. + 2.2 * sin(az * 2. + 1.)) * .5 + .5;
    ground *= mix(.22, 1.9, band * band);
    ground += vec3(.42, .40, .52) * smoothstep(.16, .0, abs(y + .16)) * .35;
    sky *= mix(.55, 1.12, smoothstep(.1, .9, band));
    vec3 c = mix(ground, sky, smoothstep(-.05, .05, y));

    /* overhead softbox and two tall strips */
    c += vec3(2.3, 2.3, 2.5) * smoothstep(.80, .84, d.y) * strip(d.x, .08, .42, .04);
    c += vec3(1.25, 1.2, 1.4) * strip(az, -1.12, .10, .07) * smoothstep(-.45, -.3, y) * smoothstep(.82, .7, y);
    c += vec3(1.2, 1.2, 1.35) * strip(az, 1.45, .06, .05) * smoothstep(-.6, -.45, y) * smoothstep(.7, .6, y);
    /* colour */
    c += vec3(.62, 1.25, .0) * strip(y, .30 + .08 * sin(az * 2.), .035, .02) * smoothstep(-.6, .5, az) * smoothstep(2.6, 1.9, az);
    c += vec3(1.5, .10, .62) * strip(y, -.24, .03, .025) * smoothstep(.4, -.6, az);
    c += vec3(.03, .75, .95) * strip(az, 2.35, .09, .05) * smoothstep(-.5, .0, y) * smoothstep(.8, .4, y);
    c += vec3(.45, .16, 1.5) * strip(az, -2.2, .22, .12) * smoothstep(-.7, .0, y) * smoothstep(.9, .3, y);
    gl_FragColor = vec4(c, 1.);
  }
`;

/* ---- the figure ------------------------------------------------------------- */

const POOL = /* glsl */`
  uniform sampler2D uMirror;
  uniform vec2 uResolution;
  uniform vec4 uRings[RINGS];   /* xz, age in seconds, strength */
  uniform vec3 uFog;
  vec3 poolColor(vec3 p) {
    float t = uTime;
    vec3 q = vec3(p.x, p.z * .55, 0.);
    float dist = length(p - cameraPosition) - (length(cameraPosition.xz) - 94.);   /* narrow windows stand further back */
    float calm = smoothstep(190., 50., dist);
    vec2 g = (.42 * swell(q * .8, t).xy + .75 * ripples(q * .62, t * .8).xy) * calm;
    for (int i = 0; i < RINGS; i++) {
      vec2 d = p.xz - uRings[i].xy;
      float r = length(d) + 1e-3, age = uRings[i].z, front = age * 6.5;
      float off = (r - front * .62) / (1.2 + front * .32);   /* squared by hand: pow() of a negative is undefined */
      float env = exp(-off * off - age * 1.1) * uRings[i].w;
      g += d / r * cos((r - front) * 2.6) * env * .55;
    }
    vec3 n = normalize(vec3(-g.x, 1., -g.y));
    vec3 v = normalize(cameraPosition - p);
    vec3 r = reflect(-v, n); r.y = abs(r.y);
    vec2 uv = gl_FragCoord.xy / uResolution;
    uv = vec2(uv.x, 1. - uv.y) + vec2(-g.x * .055, abs(g.y) * -.02 + g.y * .16);
    vec4 m = texture2D(uMirror, clamp(uv, .002, .998));
    vec3 c = mix(studio(normalize(r + vec3(0., .12, 0.))) * .62, m.rgb, max(m.a, .35));
    c = film(c, clamp(dot(n, v) * 1.6, 0., 1.), p.x * .02 + g.x);
    return mix(uFog, c, smoothstep(150., 72., dist));
  }
`;

export const figureVertex = /* glsl */`
  attribute vec2 aDrip;         /* 0..1 down its drip, drip index */
  uniform float uStretch[DRIPS];
  uniform vec3 uFieldMin, uFieldSize;
  uniform highp sampler3D uField;
  varying vec3 vPos, vNormal2;
  varying float vMelt;
  uniform float uTime, uMelt, uSwell;
  attribute vec4 color;         /* r: how hollow the carving is here, .5 = flat */
  varying float vHollow;
  ${LIQUID}
  float field(vec3 p) { return texture(uField, (p - uFieldMin) / uFieldSize).r; }
  void main() {
    vec3 p = position;
    vPos = p; vNormal2 = normal;

    /* Bands of melt sink through the figure: there the carving gives way to the softened field. */
    float band = sin(p.y * .30 + uTime * .42 + 1.4 * sin(p.x * .16 + uTime * .17) + .8 * sin(p.z * .21));
    float face = smoothstep(4.2, 2., length((p - vec3(-1.64, 29.3, 1.2)) * vec3(1., .8, .7)));
    float melt = smoothstep(.15, 1., band) * (1. - .8 * face) * uMelt;
    vHollow = color.r;
    melt = max(melt, smoothstep(9., 2., p.y)) * (1. - step(.001, aDrip.x));
    vMelt = melt;
    p -= normal * clamp(field(p), -.7, .7) * melt * .6;

    float loose = smoothstep(0., 3., p.y) * (1. - .7 * face);
    p += normal * swell(position, uTime).w * (.3 + .6 * melt) * uSwell * loose;
    if (aDrip.x > 0.) p.y -= aDrip.x * aDrip.x * uStretch[int(aDrip.y + .5)];
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
  }
`;

export const figureFragment = /* glsl */`
  precision highp sampler3D;
  uniform sampler3D uField;
  uniform vec3 uFieldMin, uFieldSize;
  uniform float uIsMirror;
  uniform float uSwell, uRipple, uDensity, uCarve, uForm, uSoft;
  varying float vHollow;
  varying vec3 vPos, vNormal2;
  varying float vMelt;
  ${CHROME}
  ${LIQUID}
  ${POOL}
  float field(vec3 p) {
    vec3 q = (p - uFieldMin) / uFieldSize;
    vec3 e = abs(q - .5);
    return max(e.x, max(e.y, e.z)) > .5 ? 8. : texture(uField, q).r;
  }
  vec3 slope(vec3 p) {
    const vec2 e = vec2(1.5, 0.);   /* wider than a cell, or the grid shows in the reflections */
    return vec3(field(p + e.xyy) - field(p - e.xyy), field(p + e.yxy) - field(p - e.yxy), field(p + e.yyx) - field(p - e.yyx)) + 1e-5;
  }
  void main() {
    vec3 p = vPos;
    if (uIsMirror > .5 && p.y < .25) discard;

    vec3 n = normalize(vNormal2);
    vec3 soft = normalize(slope(p));
    n = normalize(mix(n, soft, vMelt * .6));

    float t = uTime;
    float face = smoothstep(3.6, 2.2, length((p - vec3(-1.64, 29.3, 1.2)) * vec3(1., .85, .6)));
    vec3 g = swell(p, t).xyz * (.34 + .5 * vMelt) * uSwell + ripples(p * uDensity, t).xyz * (.62 + .45 * vMelt) * uRipple;
    g *= 1. - .93 * face;
    vec3 body = n;                /* the carving, before the ripples */

    n = normalize(n - (g - n * dot(g, n)));
    vec3 v = normalize(cameraPosition - p);
    float facing = clamp(dot(n, v), 0., 1.);
    vec3 ray = reflect(-v, n);

    /* The metal sees itself: follow the reflection through the field, and where it lands take a second, darker bounce. */
    vec3 o = p + soft * .5;
    float hit = 0., s = .7; vec3 at = o;
    for (int i = 0; i < 6; i++) {
      vec3 q = o + ray * s;
      float f = field(q);
      float h = smoothstep(.35 + s * .06, -.05, f);
      if (h > hit) { hit = h; at = q; }
      s += max(f * .9, .6 + s * .25);
    }
    vec3 c = mix(studio(ray), satin(ray) * 1.05, uSoft);
    if (hit > .01) {
      vec3 n2 = normalize(slope(at) + ripples(at, t).xyz * .25);
      c = mix(c, mix(studio(reflect(ray, n2)), satin(reflect(ray, n2)), uSoft) * vec3(.50, .48, .58), hit);
    }
    /* crevices the few steps above miss */
    float open = clamp(field(p + soft * 1.2) / 1.1, 0., 1.);
    c *= mix(.14, 1., open);
    /* A mirror alone hides the figure in its reflections. A key light on the carving, and the dark under the cloak, bring it back. */
    float key = smoothstep(-.55, .95, dot(body, normalize(vec3(-.55, .42, .72))));
    float deep = clamp(field(p + body * 3.2) / 2.8, 0., 1.);
    c *= mix(1., mix(.16, 1.22, key), uForm) * mix(.42, 1., max(deep, face));
    /* darken the hollows and catch light on the ridges, so that small forms survive the reflections */
    float hollow = vHollow * 2. - 1.;
    c *= mix(1., 1. - .92 * smoothstep(.0, .75, hollow) + .5 * smoothstep(.0, .8, -hollow), uCarve);
    c = mix(c, vec3(.74, .72, .9) * pow(key, 2.6) + c * .35, .55 * face);
    c += vec3(.50, .30, 1.1) * pow(1. - facing, 3.) * (1. - deep * .4) * .5;
    c = film(c, facing, p.y * .035 + g.x * .4 + t * .02);

    if (uIsMirror < .5) {
      float pool = smoothstep(1.2, .1, p.y) * smoothstep(.6, .97, normalize(vNormal2).y);
      if (pool > .001) c = mix(c, poolColor(p), pool);
      gl_FragColor = vec4(finish(c), 1.);
    } else gl_FragColor = vec4(c, 1.);
  }
`;

/* ---- pool, backdrop, falling drops ----------------------------------------- */

export const worldVertex = /* glsl */`
  varying vec3 vPos; varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.);
    vPos = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/*
  The halo stays put on the page while the camera walks round the figure: it is
  laid out as seen at rest (vPos), then carried along with the camera (uPin).
*/
export const pinnedVertex = /* glsl */`
  uniform mat4 uPin;
  varying vec3 vPos;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.);
    vPos = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * uPin * w;
  }
`;

export const poolFragment = /* glsl */`
  varying vec3 vPos;
  ${CHROME}
  ${LIQUID}
  ${POOL}
  void main() { gl_FragColor = vec4(finish(poolColor(vPos)), 1.); }
`;

/*
  The halo: concentric hairlines, bent by the same
  liquid. Line width follows the pixel, so it neither shimmers nor thickens.
*/
export const haloFragment = /* glsl */`
  varying vec3 vPos;
  uniform float uIsMirror;
  uniform vec3 uFog;
  uniform float uHalo;
  uniform vec3 uMoon;           /* on this plane: centre, radius of the eclipse; radius 0 for none */
  uniform sampler2D uHoney; uniform vec4 uHoneyBox;   /* honey.js */
  ${CHROME}
  ${LIQUID}
  /* Cubic B-spline from four linear reads: plain linear reads would put corners in the lines. */
  vec2 pulled(vec2 at) {
    vec2 size = vec2(textureSize(uHoney, 0));
    vec2 g = (at - uHoneyBox.xy) / uHoneyBox.zw * (size - 1.), i = floor(g), f = g - i, m = 1. - f;
    vec2 a = m * m * m / 6., b = (4. - 6. * f * f + 3. * f * f * f) / 6., d = f * f * f / 6., c = 1. - a - b - d;
    vec2 s = a + b, t = c + d, lo = (i - .5 + b / s) / size, hi = (i + 1.5 + d / t) / size;
    return (texture2D(uHoney, lo).xy * s.x + texture2D(uHoney, vec2(hi.x, lo.y)).xy * t.x) * s.y
      + (texture2D(uHoney, vec2(lo.x, hi.y)).xy * s.x + texture2D(uHoney, hi).xy * t.x) * t.y;
  }
  void main() {
    vec2 at = vPos.xy - pulled(vPos.xy) * (uMoon.z > 0. ? smoothstep(0., 7., length(vPos.xy - uMoon.xy) - uMoon.z) : 1.);
    vec2 p = at - vec2(-1., 26.);
    float t = uTime * .6;
    vec4 w = layer(vec3(p * .55, 3.), t, vec3(.3, .9, .2), .5, .5, 1.);
    float r = length(p) + w.w * 1.15 + .5 * sin(atan(p.y, p.x) * 5. + t * .5) * smoothstep(12., 32., length(p));
    /* The lines are level lines around two bodies: the figure and the eclipse. */
    float near = 0., rim = 99.;
    if (uMoon.z > 0.) {
      rim = length(at - uMoon.xy) - uMoon.z + w.w * .5;
      near = smoothstep(17., 1., rim);
      float other = rim + 10., k = max(9. - abs(r - other), 0.) / 9.;
      r = min(r, other) - k * k * 9. * .25;
    }
    float x = r * .92, px = fwidth(x);
    float line = smoothstep(px * 1.4, px * .35, abs(fract(x) - .5)) * smoothstep(1.1, .35, px);
    float ring = smoothstep(9., 15., r) * smoothstep(41., 19., r);
    float hue = .5 + .5 * sin(atan(p.y, p.x) + t * .35 + r * .06);
    vec3 acid = mix(vec3(.50, .16, 1.), vec3(.56, 1., .0), smoothstep(.45, .95, hue));
    acid = mix(acid, vec3(1., .07, .42), smoothstep(.4, .0, hue) * .85);
    vec3 c = uFog + vec3(.030, .010, .085) * exp(-dot(p, p) * .0022) + vec3(.020, .012, .052) * exp(-max(rim, 0.) * .16)
      + acid * line * ring * .72 * uHalo * mix(1., .62, near);
    gl_FragColor = vec4(uIsMirror > .5 ? c : finish(c), uIsMirror > .5 ? .35 : 1.);
  }
`;

export const dropVertex = /* glsl */`
  varying vec3 vN, vPos;
  void main() {
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
    vPos = w.xyz; vN = normalize(mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

export const dropFragment = /* glsl */`
  varying vec3 vN, vPos;
  uniform float uIsMirror;
  ${CHROME}
  void main() {
    vec3 v = normalize(cameraPosition - vPos), n = normalize(vN);
    vec3 c = film(studio(reflect(-v, n)), clamp(dot(n, v), 0., 1.), vPos.y * .05);
    gl_FragColor = vec4(uIsMirror > .5 ? c : finish(c), 1.);
  }
`;

/* ---- night, and the eclipse ------------------------------------------------ */

export const quadVertex = /* glsl */`void main() { gl_Position = vec4(position.xy, 0., 1.); }`;

/* The scene, when it was drawn at a lower resolution than the screen. */
export const copyFragment = /* glsl */`
  uniform sampler2D uScene;
  uniform vec2 uScreen;
  void main() { gl_FragColor = vec4(texture2D(uScene, gl_FragCoord.xy / uScreen).rgb, 1.); }
`;

/*
  Night falls away from the figure, and the eclipse lights the air around it.
  Blended as colour + picture * alpha: one pass darkens and glows.
*/
export const nightFragment = /* glsl */`
  uniform vec2 uCanvas; uniform float uPixel;
  uniform vec4 uDisc;           /* CSS px: centre from the top left, radius, scale */
  uniform float uHorizon;
  void main() {
    vec2 p = vec2(gl_FragCoord.x, uCanvas.y * uPixel - gl_FragCoord.y) / uPixel, u = p / uCanvas;
    float dark = 1. - .62 * smoothstep(.35, 1.35, length((u - vec2(.64, .478)) / vec2(.528, .69)));
    float pool = smoothstep(-.008, .004, u.y - uHorizon) * (1. - smoothstep(.36, .62, u.x));
    dark *= 1. - .42 * pool;
    vec2 q = (p - uDisc.xy) / uDisc.w;
    float d = length(q) - uDisc.z / uDisc.w;
    float glow = exp(-max(d + 5., 0.) / 38.) * (.25 + .75 * smoothstep(-1., 1., (q.x + q.y) / 470.));
    gl_FragColor = vec4(vec3(.463, .361, .588) * glow * .44 * (1. - pool), dark);
  }
`;

/* The eclipse as the pool sees it: only drawn into the mirror. */
export const moonGhostFragment = /* glsl */`
  varying vec3 vPos;
  uniform vec3 uMoon;
  ${CHROME}
  void main() {
    vec2 q = (vPos.xy - uMoon.xy) / uMoon.z;
    float d = length(q), hole = length(q - vec2(-.030, .024)) * 1.0696;
    if (d > 1.) discard;
    float b = clamp((d - 1. + (hole - 1.) * .5) * 14., -1., 1.);
    vec3 c = hole < 1. ? vec3(.0009, .0003, .003) : studio(normalize(vec3(q * (1. + b), .55 - b * .3))) * 3.4;
    gl_FragColor = vec4(c, 1.);
  }
`;

/*
  Drawn over the scene in the stage's units (mercury.js). Ring, arm, hook, chain
  and beads are one distance field, so they pull on each other and part like
  liquid. Distance to the edge becomes height, height becomes a normal.
*/
export const eclipseFragment = /* glsl */`
  uniform vec2 uCanvas; uniform float uPixel;
  uniform vec3 uStage;          /* CSS px: x, y, scale */
  uniform float uHook; uniform vec2 uChain, uBeads[BEADS]; uniform int uCount;
  uniform sampler2D uWordA, uWordB;
  uniform vec2 uPlateA, uPlateB;    /* y, alpha */
  uniform vec4 uPlateSize;          /* left, top from its middle, width, height */
  ${CHROME}
  const float CHAIN = 221.;
  float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
  float drip(vec2 p, vec2 a, float l, float r) {
    float u = clamp((p.y - a.y) / l, 0., 1.); float w = r * (.34 + .9 * exp(-u * 5.) + .62 * exp(-pow(abs(u - 1.) / .17, 2.)));
    return length(vec2(p.x - a.x, p.y - clamp(p.y, a.y, a.y + l))) - w;
  }
  /* x: distance; y: half thickness here, for the shape of the bulge */
  vec2 field(vec2 p) {
    float t = uTime;
    vec2 q = p - vec2(150., 432.); float a = atan(q.y, q.x);
    float ring = max(length(q) - 338. - .9 * sin(a * 9. - t * .7), 316. + 1.1 * sin(a * 7. + t * .55) - length(p - vec2(140., 424.)));
    float dy = uHook - 424., rim = 140. + sqrt(max(316. * 316. - dy * dy, 0.));
    float along = clamp(p.x, CHAIN, rim + 10.), pull = exp(-(rim + 4. - along) / 24.);
    float arm = length(vec2(p.x - along, p.y - uHook - 1.2 * sin(along * .045 - t * 2.) * (1. - pull))) - (2.1 + 13. * pull + .5 * sin(along * .11 - t * 3.));
    float d = smin(ring, arm, 26.);
    d = smin(d, drip(p, vec2(300., 733.), 24. + 4. * sin(t * .5), 6.), 9.);
    d = smin(d, drip(p, vec2(356., 697.), 50. + 9. * sin(t * .37 + 1.), 7.5), 11.);
    d = smin(d, drip(p, vec2(404., 653.), 19. + 4. * sin(t * .6 + 2.), 5.), 8.);
    float thick = 10.5, near = abs(p.x - CHAIN);
    if (near < 34.) {
      float x = p.x - CHAIN - .8 * sin(p.y * .05 - t * 1.7);
      float c = length(p - vec2(CHAIN, uHook)) - 11., r = 11. * smoothstep(20., 8., abs(p.y - uHook));
      if (uChain.y - uChain.x > 3.) c = smin(c, length(vec2(x, p.y - clamp(p.y, uChain.x, uChain.y))) - 1.9, 12.);
      for (int i = 0; i < uCount; i++) { vec2 b = uBeads[i]; if (b.y > .4) { vec2 e = vec2(x, (p.y - b.x) * .92); c = smin(c, length(e) - b.y, 7.); r = max(r, b.y * smoothstep(b.y * 1.7, b.y * .6, abs(p.y - b.x))); } }
      c = smin(c, length(vec2(x, (p.y - uChain.y) * .72)) - min(5., (uChain.y - uHook) * .1), 7.);
      thick = mix(max(r, 2.4), thick, smoothstep(-5., 5., c - d));
      d = smin(d, c, 8.);
    }
    thick = mix(thick, min(thick, 3.), smoothstep(14., 34., p.x - CHAIN) * smoothstep(24., 70., rim - p.x) * smoothstep(16., 8., abs(p.y - uHook)));
    return vec2(d, thick);
  }

  vec3 lit(vec3 n, vec2 p, float mip) {
    vec3 r = drift(vec3(2. * n.z * n.xy, 2. * n.z * n.z - 1.));
    /* a fixed mip: at this size derivatives only bring noise */
    return finish(film(textureLod(uEnv, r, mip).rgb, n.z, p.y * .004));
  }
  vec3 metal(vec2 p, vec2 f) {
    vec2 e = vec2(.9, 0.);
    vec2 g = vec2(field(p + e.xy).x - field(p - e.xy).x, field(p + e.yx).x - field(p - e.yx).x) / 1.8;
    float m = 1. - clamp(-f.x / f.y, 0., 1.), slope = min(m / sqrt(max(1. - m * m, .04)), 3.2);
    float ph = p.y * .055 + 1.5 * sin(p.x * .021 + 4.) + 1.2 * sin(p.y * .017 + p.x * .012 + 5.) - uTime * .55;
    return lit(normalize(vec3(g.x * slope + .085 * cos(ph * 2.1), -g.y * slope + .14 * sin(ph * 2.6 + p.x * .03), 1.)), p, .9);
  }
  void word(sampler2D plate, vec2 at, vec2 p, inout vec4 under) {
    if (at.y < .004) return;
    vec2 uv = (p - vec2(uPlateSize.x, at.x + uPlateSize.y)) / uPlateSize.zw;
    if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return;
    vec4 t = textureLod(plate, uv, 0.);
    if (t.a < .004) return;
    vec3 n = normalize(t.rgb * 2. - 1.);
    float ph = p.y * .11 + 1.2 * sin(p.x * .03) - uTime * .7;
    n = normalize(n + vec3(.07 * cos(ph * 2.1), .11 * sin(ph * 2.6 + p.x * .05), 0.));
    float a = t.a * at.y;
    /* a letter is too small to read by reflections alone: light the faces that look up */
    vec3 c = lit(n, p, 2.6) * .8 + vec3(.80, .77, .92) * smoothstep(-.35, .75, n.y + n.z * .35) * .55;
    under = vec4(c * a, a) + under * (1. - a);
  }
  void main() {
    vec2 p = (vec2(gl_FragCoord.x, uCanvas.y * uPixel - gl_FragCoord.y) / uPixel - uStage.xy) / uStage.z;
    float px = 1. / (uPixel * uStage.z);

    /* the dark disc, with a breath of light inside its rim */
    float d = length(p - vec2(150., 432.));
    float rim = exp(-pow(abs(d - 320.) / 28., 2.)) * (.35 + .65 * smoothstep(-1., 1., (p.x - 150.) / 320.));
    float disc = clamp((328. - d) / px + .5, 0., 1.);
    vec4 c = vec4((vec3(.031, .016, .055) + vec3(.235, .133, .353) * rim * .45) * disc, disc);

    if (field(p).x < 1.6 * px + 1.) {
      vec3 sum = vec3(0.); float n = 0.;
      for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
        vec2 q = p + (vec2(i, j) - 1.) * px / 3.;
        vec2 f = field(q);
        if (f.x < 0.) { sum += metal(q, f); n += 1.; }
      }
      c = vec4(sum / 9., n / 9.) + c * (1. - n / 9.);
    }
    word(uWordA, uPlateA, p, c);
    word(uWordB, uPlateB, p, c);
    gl_FragColor = c;                                       /* premultiplied */
  }
`;
