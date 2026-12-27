/*
  Citrus Press: citrus slices as a three-plate risograph.
  ---------------------------------------------------------------------------
  Each fruit is drawn as three ink coverages (yellow, pink, blue), each screened
  at its own angle, then multiplied like real ink. The pointer pushes the plates
  out of register. Plain WebGL2, no three.js.
*/

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime, uPx; uniform vec2 uPointer;
out vec4 outColor;
const float TAU = 6.2831853;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float edge(float d){ return smoothstep(.0015, -.0015, d); }

/* x = inside fruit, y = pith (bare paper), z = juice tone 0..1, w = pip */
vec4 slice(vec2 p, vec2 c, float r, float rot, float n){
  p = (p - c) / r; float s = sin(rot), k = cos(rot); p = mat2(k,-s,s,k) * p;
  float d = length(p), a = atan(p.y, p.x);
  float id = floor(a / TAU * n), la = (fract(a / TAU * n) - .5) * TAU / n;
  vec2 q = d * vec2(cos(la), sin(la));
  float h = TAU / n * .5;
  /* one wedge: two radial sides and an outer arc, with rounded corners */
  float side = abs(q.y) * cos(h) - q.x * sin(h);
  vec2 w = vec2(side + .072, d - .80);
  float wedge = (min(max(w.x, w.y), 0.) + length(max(w, 0.)) - .05);
  wedge += (noise(vec2(a * 9., d * 6.)) - .5) * .012;
  float inside = edge((d - 1.) * r);
  float seg = edge(wedge * r);
  float pith = inside * (1. - seg) * edge((d - .925) * r);
  float fib = noise(vec2((a + id) * 34., d * 5.5 + id * 7.)) * .6 + noise(vec2((a + id) * 70., d * 11.)) * .4;
  float tone = seg * clamp(.32 + .55 * smoothstep(.1, .85, d) + (fib - .5) * 1.05, 0., 1.);
  vec2 pp = q - vec2(.30, .0); pp.y += (hash(vec2(id, n)) - .5) * .03;
  float pip = step(.45, hash(vec2(id * 3.1, n + 2.))) * edge((length(pp * vec2(1., 2.1 + pp.x * 3.)) - .075) * r);
  return vec4(inside, pith, tone, pip);
}
float screen_(vec2 px, float ang, float cell, float v){
  float s = sin(ang), c = cos(ang); vec2 q = mat2(c,-s,s,c) * px / cell;
  vec2 f = fract(q) - .5;
  float dotR = sqrt(clamp(v, 0., 1.) / 3.14159) * 1.12;
  return smoothstep(.09, -.09, length(f) - dotR) * step(.015, v);
}
struct Ink { float y, p, b; };
Ink plates(vec2 p, float t){
  Ink k = Ink(1., 0., 0.);
  float asp = uRes.x / uRes.y;
  bool tall = asp < .9;                               /* phone: one fruit peeks in from the right */
  if (tall) { p = (p - vec2(asp - .06, .70)) / .42 + vec2(.64, .13); asp = 1.6; }
  for (int i = 0; i < 6; i++) {
    if (tall && i != 4 && i != 2) continue;
    vec2 c; float r, n, sp; vec3 m; /* m: pink juice, blue juice, rind pink */
    if (i==0){ c=vec2(asp*-.355,1.02); r=.36; n=9.;  sp=-.05; m=vec3(.0,.62,.0); }
    else if (i==1){ c=vec2(asp*.09,1.0); r=.21; n=9.; sp=.07; m=vec3(.05,.0,.0); }
    else if (i==2){ c=vec2(asp*.93,.70); r=.46; n=10.; sp=-.04; m=vec3(.5,.0,.45); }
    else if (i==3){ c=vec2(asp*-.24,.27); r=.25; n=8.; sp=.09; m=vec3(.10,.0,.0); }
    else if (i==4){ c=vec2(asp*.40,.13); r=.80; n=11.; sp=.028; m=vec3(1.,.0,.55); }
    else { c=vec2(asp*.93,-.50); r=.36; n=9.; sp=-.06; m=vec3(.0,.62,.0); }
    c += .018 * vec2(sin(t*.31 + float(i)*2.), cos(t*.27 + float(i)*1.7));
    if (length(p - c) > r + .09) continue;              /* outside this fruit and its shadow: nothing to add */
    /* flat drop shadow, blue plate only */
    float sh = edge(length(p - c - vec2(.045,-.06)) - r);
    float keep = 1. - sh * .0;
    k.b = max(k.b * keep, sh * .34);
    vec4 s = slice(p, c, r, t * sp + float(i), n);
    float rind = s.x * (1. - s.y) * step(s.z, .001) * step(.9, length(p - c) / r);
    k.y = mix(k.y, 1. - s.y - (i == 4 ? .72 * step(.001, s.z) * (1. - .5 * s.z) : 0.), s.x);
    k.p = mix(k.p, s.z * m.x + rind * m.z, s.x);
    k.b = mix(k.b, s.z * m.y + s.w * .96 + (m.y > 0. ? rind * .85 : 0.), s.x);
    if (m.y == 0.) k.b = mix(k.b, max(k.b, .0), s.x);
  }
  return k;
}
void main(){
  vec2 px = gl_FragCoord.xy / uPx;
  vec2 p = (gl_FragCoord.xy * 2. - uRes) / uRes.y;
  float t = floor(uTime * 12.) / 12.;               /* 12 fps: a printed loop, not a render */
  vec2 mis = uPointer * .016 + vec2(.004, -.003);
  Ink a = plates(p, t), b = plates(p - mis, t), c = plates(p + mis * vec2(.8, -.7), t);
  float grit = noise(px * .9) * .5 + noise(px * .31) * .5;
  float Y = (a.y > .98 ? 1. : screen_(px, 0., 6.2, a.y)) * (.94 + .06 * grit);
  float P = screen_(px, 1.309, 6.2, b.p);
  float B = c.b > .9 ? 1. : screen_(px, .262, 6.2, c.b);
  P *= smoothstep(.10, .24, grit); B *= smoothstep(.08, .2, grit);
  vec3 col = vec3(1., .985, .95);
  col *= mix(vec3(1), vec3(1., .885, .04), Y);
  col *= mix(vec3(1), vec3(1., .30, .56), P);
  col *= mix(vec3(1), vec3(.12, .25, .78), B);
  outColor = vec4(col, 1.);
}`;

/* One triangle that covers the screen. */
const VERTEX = `#version 300 es
void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(p, 0., 1.); }`;

const FPS = 12;            /* a printed loop, not a render */
const MAX_DPR = 1.5;
/*
  A whole picture in one go holds up the GPU long enough to drop a frame, and
  the dock then stutters 12 times a second. So each picture is painted off
  screen in strips, one per display frame, and shown when it is complete.
*/
const STRIPS = 5;

function buildProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return program;
}

export function mount(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) throw new Error('WebGL2 is unavailable');
  const program = buildProgram(gl);
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  const [uRes, uTime, uPx, uPointer] = ['uRes', 'uTime', 'uPx', 'uPointer'].map((name) => gl.getUniformLocation(program, name));

  const sheet = gl.createTexture(), press = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, sheet);
  gl.bindFramebuffer(gl.FRAMEBUFFER, press);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  addEventListener('pointermove', (event) => {
    pointer.tx = (event.clientX / innerWidth) * 2 - 1;
    pointer.ty = 1 - (event.clientY / innerHeight) * 2;
  });

  const start = performance.now();
  const ease = 1 - 0.94 ** (60 / FPS);
  let width = 0, height = 0, strip = 0, due = 0, frame = 0;

  /* Everything that changes is fixed here, so the strips of one picture match. */
  function beginPicture(now) {
    const dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    const resized = w !== width || h !== height;
    if (resized) {
      canvas.width = width = w;
      canvas.height = height = h;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet, 0);
      gl.viewport(0, 0, w, h);
    }
    pointer.x += (pointer.tx - pointer.x) * ease;
    pointer.y += (pointer.ty - pointer.y) * ease;
    gl.uniform2f(uRes, w, h);
    gl.uniform1f(uPx, dpr);
    gl.uniform1f(uTime, still.matches ? 0 : (now - start) / 1000);
    gl.uniform2f(uPointer, still.matches ? 0 : pointer.x, still.matches ? 0 : pointer.y);
    return resized;
  }

  function paintStrips(from, to) {
    const y0 = Math.floor(height * from / STRIPS), y1 = Math.floor(height * to / STRIPS);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y0, width, y1 - y0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }

  function showPicture() {
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, press);
  }

  function tick(now) {
    if (!still.matches) frame = requestAnimationFrame(tick);
    if (strip === 0) {
      if (now < due) return;
      due = Math.max(due + 1000 / FPS, now);
      /* First picture, new size or no motion: all of it at once. */
      if (beginPicture(now) || still.matches) { paintStrips(0, STRIPS); showPicture(); return; }
    }
    paintStrips(strip, strip + 1);
    strip = (strip + 1) % STRIPS;
    if (strip === 0) showPicture();
  }

  function restart() {
    cancelAnimationFrame(frame);
    strip = 0; due = 0;
    tick(performance.now());
  }
  restart();
  addEventListener('resize', restart);
  still.addEventListener('change', restart);
}
