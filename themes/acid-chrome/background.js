/*
  Acid Chrome — background: The Night, melting into a pool of chrome, and an eclipse
  ---------------------------------------------------------------------------
  One studio cube map lights everything. The figure, its drips and the start of
  the pool are a single mesh; the pool beyond is a disc that reflects a half
  size mirror render. The eclipse that holds the links is drawn last, at full
  resolution, from what dock.js puts in mercury.js.

  Theme contract: export mount(canvas, { params, baseUrl }).
*/

import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mercury, STAGE } from './mercury.js';
import * as glsl from './shaders.js';
import { castWord, PLATE } from './word.js';
import { createHoney } from './honey.js';

const DRACO_DECODER_PATH = '/vendor/three@0.166.1/examples/jsm/libs/draco/';

/* assets/model/night-molten.txt describes both files. */
const FIELD = { size: [80, 84, 76], min: [-22, -4, -20], max: [22, 41, 22], range: 8 };

/* The drips baked into the mesh: x, y of the root, z, length. */
const DRIPS = [
  [-8.34, 37.38, 8.01, 6.50], [-5.77, 36.63, 7.37, 2.20], [-6.22, 34.39, 3.77, 4.20], [-5.97, 31.44, 1.60, 1.50],
  [-6.66, 36.88, 9.44, 3.20], [2.70, 26.99, 3.32, 2.25], [1.63, 29.27, 1.51, 1.80]
];
/* The long ones let go of a drop now and then: drip index, seconds between drops, offset. */
const DROPPERS = [[0, 9.1, 4.2], [2, 13.7, 1.0], [4, 17.3, 9.9]];
const RINGS = DROPPERS.length;
const BEADS = 24;
const RELEASE = 0.8;     /* share of the cycle spent stretching */
const GRAVITY = 62;

const FOG = new THREE.Color(0.0042, 0.0022, 0.0115);   /* linear; the void behind everything */
const EYE = new THREE.Vector3(1, 11, 94);
const TARGET = new THREE.Vector3(-1.5, 19.6, 0);
const PIVOT = new THREE.Vector3(0.1, 16.3, 2.8);   /* on the skin, just above the navel: looking up and down leaves it in place */
const FOV = 27;

/* The look, in numbers. "params" in theme.json overrides any of them. */
const LOOK = {
  melt: 0,        /* how far the carving dissolves as a band of melt passes */
  ripple: 0.37,   /* depth of the fine ripples */
  density: 0.4,   /* how many of them */
  swell: 0.1,     /* the broad, slow undulation */
  carve: 1,       /* shade in the hollows: navel, eyes, folds */
  form: 1,        /* light and shadow on the body; 0 is a pure mirror */
  soft: 0,        /* 0 is a hard mirror, 1 is satin */
  film: 2,        /* oil colours at the edges */
  halo: 1.5,      /* the lines behind */
  speed: 0.39,    /* of the flowing metal; drops fall in real time */
  heading: 17,    /* degrees the figure is turned towards the right of the page */
  height: 7,      /* units the camera is raised */
  turn: 30,       /* degrees it turns after the pointer, from edge to edge of the page */
  rise: 5         /* degrees it tilts after the pointer, from top to bottom */
};

export async function mount(canvas, { params, baseUrl }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const asset = (name) => new URL(`assets/model/${name}`, baseUrl).href;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.autoClear = false;

  const draco = new DRACOLoader().setDecoderPath(DRACO_DECODER_PATH);
  const [gltf, fieldData] = await Promise.all([
    new GLTFLoader().setDRACOLoader(draco).loadAsync(asset('night-molten.draco.glb')),
    fetch(asset('night-molten.field.bin')).then((res) => {
      if (!res.ok) throw new Error(`distance field: HTTP ${res.status}`);
      return res.arrayBuffer();
    })
  ]);
  draco.dispose();

  const field = decodeField(fieldData);
  const figureGeometry = findMesh(gltf.scene).geometry;
  figureGeometry.setAttribute('aDrip', dripAttribute(figureGeometry));

  /* ---- shared uniforms, scene ---- */

  const honey = createHoney();
  const mirrorTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
  const shared = {
    uTime: { value: 0 },
    uEnv: { value: renderStudio(renderer) },
    uFog: { value: FOG },
    uMoon: { value: new THREE.Vector3() },
    uPin: { value: new THREE.Matrix4() },
    uHoney: { value: honey.texture },
    uHoneyBox: { value: honey.box },
    uIsMirror: { value: 0 },
    uMirror: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uRings: { value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uField: { value: field.texture },
    uFieldMin: { value: new THREE.Vector3(...FIELD.min) },
    uFieldSize: { value: new THREE.Vector3(...FIELD.max.map((v, i) => v - FIELD.min[i])) },
    uStretch: { value: new Array(DRIPS.length).fill(0) },
    uMelt: { value: 0 }, uRipple: { value: 0 }, uDensity: { value: 0 }, uSwell: { value: 0 },
    uCarve: { value: 0 }, uForm: { value: 0 }, uSoft: { value: 0 }, uFilm: { value: 0 }, uHalo: { value: 0 }
  };
  const look = { ...LOOK, ...params };
  function applyLook() {
    for (const name of Object.keys(LOOK)) {
      const uniform = shared[`u${name[0].toUpperCase()}${name.slice(1)}`];
      if (uniform) uniform.value = look[name];
    }
  }
  applyLook();
  const material = (vertexShader, fragmentShader, extra = {}) => new THREE.ShaderMaterial({
    uniforms: { ...shared, ...extra.uniforms },
    defines: { DRIPS: DRIPS.length, RINGS, BEADS },
    vertexShader, fragmentShader,
    transparent: false, ...extra.options
  });

  const scene = new THREE.Scene();
  const figure = new THREE.Mesh(figureGeometry, material(glsl.figureVertex, glsl.figureFragment));
  figure.frustumCulled = false;

  const halo = new THREE.Mesh(new THREE.PlaneGeometry(900, 500), material(glsl.pinnedVertex, glsl.haloFragment, { options: { depthWrite: false } }));
  halo.position.set(0, 0, -34);
  halo.renderOrder = -1;
  halo.frustumCulled = false;

  /* A hair below the mesh, whose own skirt covers the middle. It stops short of the halo. */
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(420, 224), material(glsl.worldVertex, glsl.poolFragment));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(-TARGET.x, -0.06, 78);
  const floor = new THREE.Group().add(pool);   /* turns with the camera, to keep its far edge along the halo */
  floor.position.x = TARGET.x;

  const drops = new THREE.InstancedMesh(teardrop(), material(glsl.dropVertex, glsl.dropFragment), DROPPERS.length);
  drops.frustumCulled = false;
  scene.add(halo, floor, figure, drops);

  /* Seen only by the pool. */
  const ghost = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(glsl.pinnedVertex, glsl.moonGhostFragment));
  ghost.frustumCulled = false;
  ghost.position.z = -33;
  scene.add(ghost);

  const screen = { uCanvas: { value: new THREE.Vector2() }, uPixel: { value: 1 } };
  const night = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(glsl.quadVertex, glsl.nightFragment, {
    uniforms: { ...screen, uDisc: { value: new THREE.Vector4(0, 0, 1, 1) }, uHorizon: { value: 1 } },
    options: { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, depthTest: false, depthWrite: false }
  }));
  const eclipse = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(glsl.quadVertex, glsl.eclipseFragment, {
    uniforms: {
      ...screen,
      uStage: { value: new THREE.Vector3() },
      uHook: { value: 0 },
      uChain: { value: new THREE.Vector2() },
      uBeads: { value: Array.from({ length: BEADS }, () => new THREE.Vector2()) },
      uCount: { value: 0 },
      uWordA: { value: null }, uWordB: { value: null },
      uPlateA: { value: new THREE.Vector2() }, uPlateB: { value: new THREE.Vector2() },
      uPlateSize: { value: new THREE.Vector4(42 - PLATE.left, -PLATE.baseline + 16, PLATE.width, PLATE.height) }
    },
    options: { transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false }
  }));
  night.frustumCulled = eclipse.frustumCulled = false;
  const nightScene = new THREE.Scene().add(night);
  const eclipseScene = new THREE.Scene().add(eclipse);

  /* When the scene is drawn smaller to keep up, the eclipse still is not. */
  const smaller = new THREE.WebGLRenderTarget(4, 4, { samples: 4 });
  const copy = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material(glsl.quadVertex, glsl.copyFragment, {
    uniforms: { uScene: { value: smaller.texture }, uScreen: { value: new THREE.Vector2() } },
    options: { depthTest: false, depthWrite: false }
  }));
  copy.frustumCulled = false;
  const enlarge = new THREE.Scene().add(copy);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 10, 400);
  const rest = new THREE.PerspectiveCamera();   /* the camera with the pointer in the middle */
  const mirrorCamera = new THREE.PerspectiveCamera(FOV, 1, 10, 400);
  const flat = new THREE.Camera();

  /* ---- size and framing ---- */

  const size = { width: 1, height: 1, zoom: 1, centreX: 0.5, centreY: 0.5 };
  let quality = 1;

  /* The dock takes the left side on a wide page and the bottom on a phone; the figure stands near the middle of what is left. */
  function layout() {
    size.width = Math.max(1, canvas.clientWidth || innerWidth);
    size.height = Math.max(1, canvas.clientHeight || innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(size.width, size.height, false);
    renderer.getDrawingBufferSize(copy.material.uniforms.uScreen.value);
    shared.uResolution.value.copy(copy.material.uniforms.uScreen.value).multiplyScalar(quality).round();
    const { x: across, y: down } = shared.uResolution.value;
    mirrorTarget.setSize(Math.ceil(across / 2), Math.ceil(down / 2));
    if (quality < 1) smaller.setSize(across, down);

    const tall = size.width <= 640;
    const left = tall ? 0 : size.width / 3;
    const free = (size.width - left) / size.height;
    size.centreX = tall ? 0.5 : (left + (size.width - left) * 0.46) / size.width;
    size.centreY = tall ? 0.32 : 0.5;
    size.zoom = Math.max(1, 1.06 / free) * (tall ? 0.8 : 1);

    camera.aspect = size.width / size.height;
    camera.setViewOffset(size.width, size.height, (0.5 - size.centreX) * size.width, (0.5 - size.centreY) * size.height, size.width, size.height);
    rest.copy(camera);
    rest.position.copy(EYE).sub(TARGET).multiplyScalar(size.zoom).add(TARGET);
    rest.position.y = EYE.y;
    rest.lookAt(TARGET);
    rest.updateMatrixWorld();

    const shown = new THREE.Box3();
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) shown.expandByPoint(onHalo(x * size.width, y * size.height));
    honey.cover(shown.min.x, shown.min.y, shown.max.x, shown.max.y);
  }

  const sway = { x: 0, y: 0, toX: 0, toY: 0 };
  const tilt = new THREE.Quaternion(), across = new THREE.Vector3();

  function aim() {
    /* The figure stands still in its light. Walking the camera to the left turns it to the right. */
    const turn = -THREE.MathUtils.degToRad(look.heading + sway.x * look.turn);
    camera.position.copy(EYE).sub(TARGET).multiplyScalar(size.zoom).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn).add(TARGET);
    camera.position.y = EYE.y + look.height;
    camera.lookAt(TARGET);
    tilt.setFromAxisAngle(across.set(1, 0, 0).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn), THREE.MathUtils.degToRad(sway.y * look.rise));
    camera.position.sub(PIVOT).applyQuaternion(tilt).add(PIVOT);
    camera.position.y = Math.max(2, camera.position.y);   /* above the pool */
    camera.quaternion.premultiply(tilt);
    camera.updateMatrixWorld();
    shared.uPin.value.multiplyMatrices(camera.matrixWorld, rest.matrixWorldInverse);
    floor.rotation.y = turn;
    floor.updateMatrixWorld();

    mirrorCamera.aspect = camera.aspect;
    mirrorCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);
    mirrorCamera.quaternion.set(-camera.quaternion.x, camera.quaternion.y, -camera.quaternion.z, camera.quaternion.w);   /* the same view, below the surface */
    mirrorCamera.setViewOffset(size.width, size.height, (0.5 - size.centreX) * size.width, -(0.5 - size.centreY) * size.height, size.width, size.height);
  }

  /* ---- drips and drops ---- */

  const landings = DROPPERS.map(([i]) => field.landing(DRIPS[i][0], DRIPS[i][1] - DRIPS[i][3] - 1.2, DRIPS[i][2]));
  const pose = new THREE.Object3D();

  function drip(time) {
    const { value: stretch } = shared.uStretch;
    DRIPS.forEach((d, i) => { stretch[i] = 0.05 * d[3] * (1 + Math.sin(time * 0.8 + i * 2.1)); });
    DROPPERS.forEach(([i, period, offset], n) => {
      const [x, top, z, length] = DRIPS[i];
      const at = ((time + offset) / period) % 1;
      const since = (at - RELEASE) * period;
      const full = 1.1 + length * 0.16;
      stretch[i] = since < 0
        ? full * Math.pow(at / RELEASE, 2.5)
        : full * Math.exp(-since * 3.2) * Math.cos(since * 9) * 0.8;

      const start = top - length - full;
      const y = start - 0.5 * GRAVITY * since * since;
      const floor = landings[n];
      const falling = since > 0 && y > floor;
      const radius = falling ? 0.24 + length * 0.018 : 0;
      pose.position.set(x, y, z);
      /* leaves as a tail of the strand, gathers into a bead on the way */
      const tail = falling ? 1 + 1.5 * Math.exp(-since * 4) : 1;
      pose.scale.set(radius / Math.sqrt(tail), radius * tail, radius / Math.sqrt(tail));
      pose.updateMatrix();
      drops.setMatrixAt(n, pose.matrix);

      const age = since - Math.sqrt((2 * Math.max(0, start - floor)) / GRAVITY);
      shared.uRings.value[n].set(x, z, Math.max(0, age), age > 0 && floor <= 0 ? 1 : 0);
    });
    drops.instanceMatrix.needsUpdate = true;
  }

  /* ---- the eclipse ---- */

  const casts = new Map();   /* text and size -> texture, made when a name is first chosen */
  function cast({ text, size }) {
    const key = `${size} ${text}`;
    if (!casts.has(key)) {
      const family = getComputedStyle(document.documentElement).getPropertyValue('--font-display');
      const { data, width, height } = castWord(text, size, family);
      const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
      texture.minFilter = texture.magFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
      casts.set(key, texture);
    }
    return casts.get(key);
  }
  /* A name cast before its font arrived would keep the wrong letters. */
  document.fonts?.addEventListener('loadingdone', () => { casts.forEach((texture) => texture.dispose()); casts.clear(); });

  const corner = new THREE.Vector3();
  /* Where a point of the page falls on the halo, which does not move on the page. */
  function onHalo(x, y) {
    corner.set(x / size.width * 2 - 1, 1 - y / size.height * 2, 0.5).unproject(rest).sub(rest.position);
    return corner.multiplyScalar((halo.position.z - rest.position.z) / corner.z).add(rest.position);
  }

  function overEclipse(x, y) {
    const { stage } = mercury, { disc } = STAGE;
    return Boolean(stage) && Math.hypot(x - stage.x - disc.x * stage.scale, y - stage.y - disc.y * stage.scale) < disc.r * stage.scale;
  }

  function eclipseFrame(dt) {
    const { stage } = mercury;
    eclipse.visible = Boolean(stage);
    screen.uCanvas.value.set(size.width, size.height);
    screen.uPixel.value = renderer.getPixelRatio();
    night.visible = Boolean(stage);
    if (!stage) { shared.uMoon.value.set(0, 0, 0); return; }

    if (dt) mercury.tick?.(dt);
    mercury.driven = performance.now();

    const { disc } = STAGE;
    const x = stage.x + disc.x * stage.scale, y = stage.y + disc.y * stage.scale, r = disc.r * stage.scale;
    const middle = onHalo(x, y).clone(), side = onHalo(x + r, y);
    shared.uMoon.value.set(middle.x, middle.y, middle.distanceTo(side));
    ghost.position.set(middle.x, middle.y, -33);
    ghost.scale.setScalar(shared.uMoon.value.z * 1.02);

    night.material.uniforms.uDisc.value.set(x, y, r, stage.scale);
    floor.localToWorld(corner.set(0, 0, halo.position.z)).project(camera);
    night.material.uniforms.uHorizon.value = (1 - corner.y) / 2;

    const u = eclipse.material.uniforms;
    u.uStage.value.set(stage.x, stage.y, stage.scale);
    u.uHook.value = mercury.hook;
    u.uChain.value.set(...mercury.chain);
    u.uCount.value = Math.min(BEADS, mercury.beads.length / 2);
    for (let i = 0; i < u.uCount.value; i++) u.uBeads.value[i].set(mercury.beads[i * 2], mercury.beads[i * 2 + 1]);
    ['A', 'B'].forEach((slot, i) => {
      const word = mercury.words[i];
      u[`uWord${slot}`].value = word ? cast(word) : null;
      u[`uPlate${slot}`].value.set(word?.y ?? 0, word?.alpha ?? 0);
    });
  }

  /* ---- frame ---- */

  function draw(time, dt, seconds) {
    shared.uTime.value = time;
    sway.x += (sway.toX - sway.x) * Math.min(1, dt * 2.5);
    sway.y += (sway.toY - sway.y) * Math.min(1, dt * 2.5);
    aim();
    honey.advance(dt);
    drip(seconds);
    eclipseFrame(dt);

    shared.uMirror.value = null;   /* never read and written at once */
    shared.uIsMirror.value = 1;
    pool.visible = false;
    ghost.visible = Boolean(mercury.stage);
    renderer.setRenderTarget(mirrorTarget);
    renderer.clear();
    renderer.render(scene, mirrorCamera);

    shared.uMirror.value = mirrorTarget.texture;
    shared.uIsMirror.value = 0;
    pool.visible = true;
    ghost.visible = false;
    renderer.setRenderTarget(quality < 1 ? smaller : null);
    renderer.clear();
    renderer.render(scene, camera);
    if (quality < 1) {
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(enlarge, flat);
    }
    if (night.visible) renderer.render(nightScene, flat);
    if (eclipse.visible) {
      /* Only the corner it fills; CSS px from the bottom left. */
      const { stage } = mercury;
      renderer.setScissor(stage.x, size.height - (stage.y + STAGE.height * stage.scale), STAGE.width * stage.scale, STAGE.height * stage.scale);
      renderer.setScissorTest(true);
      renderer.render(eclipseScene, flat);
      renderer.setScissorTest(false);
    }
  }

  /*
    Slow graphics: lower the resolution in steps until frames keep up. If a step
    does not help, the limit is elsewhere (a battery saver's 30 fps, say): undo
    it and stop. Frames over 200 ms are the tab waking up and are not counted.
    Runs before the frame is drawn, because resizing the canvas clears it.
  */
  const pace = { sum: 0, count: 0, before: 0, settled: false };
  function adapt(ms) {
    if (pace.settled || ms > 200) return;
    pace.sum += ms;
    if (++pace.count < 45) return;
    const average = pace.sum / pace.count;
    pace.sum = pace.count = 0;
    if (pace.before && average > pace.before * 0.92) {
      quality /= 0.8;
      pace.settled = true;
    } else if (average > 24 && quality > 0.5) {
      quality *= 0.8;
      pace.before = average;
    } else {
      pace.before = 0;
      return;
    }
    layout();
  }

  let last = 0;
  let clock = 11;     /* the metal's time, slowed or hurried by look.speed */
  let seconds = 11;   /* real time, for what gravity moves */
  function frame(now) {
    const ms = last ? now - last : 16;
    last = now;
    const dt = Math.min(ms / 1000, 0.1);
    clock += dt * look.speed;
    seconds += dt;
    adapt(ms);
    draw(clock, dt, seconds);
    requestAnimationFrame(frame);
  }

  layout();
  if (still) {
    /* One picture, drawn again only when the page or the dock changes. */
    const redraw = () => { layout(); draw(clock, 0, seconds); };
    redraw();
    mercury.redraw = redraw;
    addEventListener('resize', redraw);
    return;
  }

  addEventListener('resize', layout);
  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    sway.toX = event.clientX / size.width - 0.5;
    sway.toY = 0.5 - event.clientY / size.height;
    honey.touch(overEclipse(event.clientX, event.clientY) ? null : onHalo(event.clientX, event.clientY).clone());
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => honey.touch(null));
  requestAnimationFrame(frame);
}

/* A sphere drawn out to a point at the top. */
function teardrop() {
  const drop = new THREE.SphereGeometry(1, 32, 32);
  const { position } = drop.attributes;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y <= 0) continue;
    const thin = (1 - y * y) ** 0.55;
    position.setXYZ(i, position.getX(i) * thin, y * 1.75, position.getZ(i) * thin);
  }
  drop.computeVertexNormals();
  return drop;
}

/* ---- helpers --------------------------------------------------------------- */

function findMesh(root) {
  let mesh = null;
  root.traverse((node) => { mesh ??= node.isMesh ? node : null; });
  if (!mesh) throw new Error('the model holds no mesh');
  return mesh;
}

/* The distance field as a texture, and on the CPU to find where a drop lands. */
function decodeField(buffer) {
  const raw = new Uint16Array(buffer);
  const [nx, ny, nz] = FIELD.size;
  if (raw.length !== nx * ny * nz) throw new Error('distance field: unexpected size');
  const half = new Uint16Array(raw.length);
  const distance = (value) => (value / 65535 * 2 - 1) * FIELD.range;
  for (let i = 0; i < raw.length; i++) half[i] = THREE.DataUtils.toHalfFloat(distance(raw[i]));

  const texture = new THREE.Data3DTexture(half, nx, ny, nz);
  texture.format = THREE.RedFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;

  const cell = (value, axis) => Math.round((value - FIELD.min[axis]) / (FIELD.max[axis] - FIELD.min[axis]) * (FIELD.size[axis] - 1));
  const landing = (x, from, z) => {
    for (let y = from; y > 0.6; y -= 0.3) {
      if (distance(raw[cell(x, 0) + nx * (cell(y, 1) + ny * cell(z, 2))]) < 0.1) return y;
    }
    return 0;
  };
  return { texture, landing };
}

/* For each vertex on a drip: how far down it (0..1), and which one. */
function dripAttribute(geometry) {
  const { array, count } = plainPositions(geometry);
  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = array[i * 3], y = array[i * 3 + 1], z = array[i * 3 + 2];
    for (let d = 0; d < DRIPS.length; d++) {
      const [dx, dy, dz, length] = DRIPS[d];
      if (y > dy || y < dy - length - 1 || Math.hypot(x - dx, z - dz) > 0.95) continue;
      out[i * 2] = Math.min(1, (dy - y) / length);
      out[i * 2 + 1] = d;
      break;
    }
  }
  return new THREE.BufferAttribute(out, 2);
}

function plainPositions(geometry) {
  const { position } = geometry.attributes;
  const array = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) array.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
  return { array, count: position.count };
}

/* Render the studio into a mipmapped cube map, once. */
function renderStudio(renderer) {
  const target = new THREE.WebGLCubeRenderTarget(512, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter
  });
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(10, 10, 10),
    new THREE.ShaderMaterial({ vertexShader: glsl.envVertex, fragmentShader: glsl.envFragment, side: THREE.BackSide, depthWrite: false })
  );
  const room = new THREE.Scene().add(box);
  renderer.clear();
  new THREE.CubeCamera(0.1, 20, target).update(renderer, room);
  box.geometry.dispose();
  box.material.dispose();
  return target.texture;
}
