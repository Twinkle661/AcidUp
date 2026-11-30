/*
  Acid slime WebGL background
  ---------------------------------------------------------------------------
  This module creates the full-screen 3D "acid room" behind the homepage UI.
  It is deliberately self-contained: the core page provides canvas#scene and
  calls mount(); this file owns renderer setup, geometry creation, shaders,
  pointer parallax, and resize handling.

  Theme contract: export mount(canvas, { params, baseUrl }).
  baseUrl is this theme's directory, used to find assets/.
*/

/* "three" resolves through the page's import map to the vendored copy. */
import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* Served by the core from vendor/; same three.js version as the import map. */
const DRACO_DECODER_PATH = '/vendor/three@0.166.1/examples/jsm/libs/draco/';

/* ctx.params is unused: theme.json declares no params for this theme yet. */
export function mount(canvas, { baseUrl }) {
  /* Respect OS/browser reduced-motion preference by freezing all animated transforms later. */
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /*
    Cached viewport dimensions used by renderer, camera aspect, and pointer math.
    Start at 1x1 so divisions never produce Infinity before the first measurement.
  */
  const viewport = {
    width: 1,
    height: 1
  };

  /* Read the rendered canvas size; fall back to window size if CSS layout has not resolved yet. */
  function updateViewport() {
    viewport.width = Math.max(1, canvas.clientWidth || window.innerWidth);
    viewport.height = Math.max(1, canvas.clientHeight || window.innerHeight);
  }

  let renderer;
  try {
    /*
      antialias smooths the line-frame room; alpha lets the CSS/body background
      show through if WebGL draws transparent pixels.
    */
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (error) {
    console.warn('Acid slime background: WebGL renderer could not be created.', error);
  }

  if (!renderer) {
    /* Add a class for possible CSS fallback hooks, then fail loudly for debugging. */
    document.documentElement.classList.add('no-webgl');
    throw new Error('Acid slime background: WebGL is unavailable.');
  }

  updateViewport();

  /* Cap pixel ratio at 2 to keep high-DPI screens crisp without excessive GPU cost. */
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(viewport.width, viewport.height, false);

  /* Tell Three.js to output colors in the browser-standard sRGB space. */
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  /* Scene graph root and perspective camera looking down the square tunnel. */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, viewport.width / viewport.height, 0.1, 120);
  camera.position.set(20, 0, 8.5);
  camera.lookAt(0, 0, -24);

  /*
    Lighting setup:
    - Ambient keeps transparent/glass objects from going fully black.
    - Two colored point lights reinforce the lime/cyan palette and move with pointer parallax.
  */
  const ambient = new THREE.AmbientLight(0xdfffee, 0.45);
  scene.add(ambient);
  const pointA = new THREE.PointLight(0xd6ff3e, 16, 90, 2);
  pointA.position.set(2.6, 2.4, 8);
  scene.add(pointA);
  const pointB = new THREE.PointLight(0x6fffe2, 14, 80, 2);
  pointB.position.set(-2.4, -1.6, 5.5);
  scene.add(pointB);

  /* All room elements live under one group so pointer-based rotation can affect the whole tunnel. */
  const roomGroup = new THREE.Group();
  scene.add(roomGroup);

  /* Material for the square cross-section frames receding into depth. */
  const frameMaterial = new THREE.LineBasicMaterial({
    color: 0xcfff52,
    transparent: true,
    opacity: 0.34
  });


  /*
    Data-driven square tunnel, adapted from welcome_tunnel.html.
    Instead of creating one Line object per square frame, all frame edges and depth
    rails are packed into one BufferGeometry and animated in the vertex shader.
  */
  const SIDES = 6;
  const STATIONS = 48;
  const SPACING = 20.0;
  const RINGS = [
    { r: 4.65 * Math.SQRT2, rot: Math.PI / 4, ho: 0.0 }
  ];

  /*
    Tune the tunnel's travel range here.
    - startZ: where a square appears, deep on the negative Z axis.
    - endZ: where a square disappears, in front of the origin on the positive Z axis.
    - fadeInDistance: how much distance it takes to fade in after startZ.
    - fadeOutDistance: how much distance it takes to fade out before endZ.
  */
  function defineTunnelTravel({
    startZ = -108,
    endZ = 6,
    fadeInDistance = 24,
    fadeOutDistance = 5
  } = {}) {
    return {
      startZ,
      endZ,
      fadeInEndZ: startZ + fadeInDistance,
      fadeOutStartZ: endZ - fadeOutDistance
    };
  }

  const tunnelTravel = defineTunnelTravel({
    startZ: -108,
    endZ: 6,
    fadeInDistance: 24,
    fadeOutDistance: 5
  });

  const tunnelPositions = [];
  const tunnelRing = [];
  const tunnelAngle = [];
  const tunnelOffset = [];

  function pushTunnelSegment(x0, y0, ring0, angle0, x1, y1, ring1, angle1, hueOffset) {
    tunnelPositions.push(x0, y0, 0, x1, y1, 0);
    tunnelRing.push(ring0, ring1);
    tunnelAngle.push(angle0, angle1);
    tunnelOffset.push(hueOffset, hueOffset);
  }

  for (let station = 0; station < STATIONS; station += 1) {
    for (let ringIndex = 0; ringIndex < RINGS.length; ringIndex += 1) {
      const { r, rot, ho } = RINGS[ringIndex];

      for (let side = 0; side < SIDES; side += 1) {
        const angle0 = side / SIDES;
        const angle1 = (side + 1) / SIDES;
        const a0 = rot + angle0 * Math.PI * 2;
        const a1 = rot + angle1 * Math.PI * 2;

        pushTunnelSegment(
          Math.cos(a0) * r,
          Math.sin(a0) * r,
          station,
          angle0,
          Math.cos(a1) * r,
          Math.sin(a1) * r,
          station,
          angle1,
          ho
        );

        if (station > 0 && station < STATIONS - 1) {
          pushTunnelSegment(
            Math.cos(a0) * r,
            Math.sin(a0) * r,
            station,
            angle0,
            Math.cos(a0) * r,
            Math.sin(a0) * r,
            station + 1,
            angle0,
            ho
          );
        }
      }
    }
  }

  const tunnelGeo = new THREE.BufferGeometry();
  tunnelGeo.setAttribute('position', new THREE.Float32BufferAttribute(tunnelPositions, 3));
  tunnelGeo.setAttribute('aRing', new THREE.Float32BufferAttribute(tunnelRing, 1));
  tunnelGeo.setAttribute('aAngle', new THREE.Float32BufferAttribute(tunnelAngle, 1));
  tunnelGeo.setAttribute('aHueOffset', new THREE.Float32BufferAttribute(tunnelOffset, 1));

  const tunnelUniforms = {
    uTime: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uCount: { value: STATIONS },
    uSpacing: { value: SPACING },
    uSpeed: { value: 0.45 },
    uTwist: { value: 0.001 },
    uStartZ: { value: tunnelTravel.startZ },
    uEndZ: { value: tunnelTravel.endZ },
    uFadeInEndZ: { value: tunnelTravel.fadeInEndZ },
    uFadeOutStartZ: { value: tunnelTravel.fadeOutStartZ }
  };

  const tunnelMaterial = new THREE.ShaderMaterial({
    uniforms: tunnelUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTime;
      uniform float uCount;
      uniform float uSpacing;
      uniform float uSpeed;
      uniform float uTwist;
      uniform float uStartZ;
      uniform float uEndZ;
      uniform vec2 uPointer;
      attribute float aRing;
      attribute float aAngle;
      attribute float aHueOffset;
      varying float vDepth;
      varying float vAngle;
      varying float vHueOffset;
      varying float vWorldZ;

      void main() {
        float total = uCount * uSpacing;
        float z = aRing * uSpacing - mod(uTime * uSpeed, uSpacing);
        z = mod(z, total);
        float depth01 = z / total;
        float worldZ = mix(uEndZ, uStartZ, depth01);

        float twist = z * uTwist + uTime * 0.018;
        float ca = cos(twist);
        float sa = sin(twist);
        vec2 xy = vec2(
          position.x * ca - position.y * sa,
          position.x * sa + position.y * ca
        );
        xy += uPointer * depth01 * 1.7;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, worldZ, 1.0);
        vDepth = depth01;
        vAngle = aAngle;
        vHueOffset = aHueOffset;
        vWorldZ = worldZ;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uStartZ;
      uniform float uEndZ;
      uniform float uFadeInEndZ;
      uniform float uFadeOutStartZ;
      varying float vDepth;
      varying float vAngle;
      varying float vHueOffset;
      varying float vWorldZ;

      vec3 palette(float t) {
        return 0.5 + 0.5 * cos(6.28318 * (vec3(1.0) * t + vec3(0.0, 0.34, 0.62)));
      }

      void main() {
        float hue = vAngle * 0.65 + vDepth * 1.4 + vHueOffset + uTime * 0.012;
        vec3 color = palette(hue);
        float farFade = smoothstep(uStartZ, uFadeInEndZ, vWorldZ);
        float nearFade = 1.0 - smoothstep(uFadeOutStartZ, uEndZ, vWorldZ);
        float alpha = farFade * nearFade * 0.82;
        gl_FragColor = vec4(color, alpha);
      }
    `
  });

  const tunnel = new THREE.LineSegments(tunnelGeo, tunnelMaterial);
  roomGroup.add(tunnel);

  /*
    Acid model centerpiece.
    The old wall/floor planes are removed because their fixed rectangular space no
    longer lines up with the shader-driven tunnel. The David GLB gets a model-space
    version of the same oil-film shader; the shader derives its pattern from
    position and normal data instead of relying on texture UVs.
  */
  const acidModelUniforms = {
    uTime: { value: 0 },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uIntensity: { value: 1.0 },
    uGlitch: { value: 0 },
    uGlitchSeed: { value: 0 },
    uModelSize: { value: 1 }
  };

  const acidModelMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: acidModelUniforms,
    vertexShader: `
      uniform float uTime;
      uniform float uGlitch;
      uniform float uGlitchSeed;
      uniform float uModelSize;
      varying vec3 vPosition;
      varying vec3 vNormal;

      void main() {
        vPosition = position;
        vNormal = normalize(normalMatrix * normal);

        vec3 displaced = position;
        float modelY = position.y / max(uModelSize, 0.0001);
        float slice = floor((modelY + uGlitchSeed * 0.07) * 5.0);
        float sliceNoise = fract(sin(slice * 91.345 + uGlitchSeed * 37.17) * 43758.5453);
        float sliceMask = step(0.58, sliceNoise) * uGlitch;
        displaced.x += sliceMask * sin(modelY * 13.0 + uTime * 4.0 + uGlitchSeed) * uModelSize * 0.018;
        displaced.z += sliceMask * cos(modelY * 9.0 + uGlitchSeed * 2.0) * uModelSize * 0.006;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec3 vPosition;
      varying vec3 vNormal;
      uniform float uTime;
      uniform vec2 uPointer;
      uniform float uIntensity;
      uniform float uGlitch;
      uniform float uGlitchSeed;
      uniform float uModelSize;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = p * 2.03 + vec2(1.7, 9.2);
          a *= 0.52;
        }
        return v;
      }

      vec3 oilRamp(float t) {
        vec3 c1 = vec3(0.08, 0.98, 0.82);
        vec3 c2 = vec3(0.85, 1.0, 0.24);
        vec3 c3 = vec3(0.32, 0.42, 1.0);
        vec3 c4 = vec3(1.0, 0.28, 0.72);
        vec3 m1 = mix(c1, c2, smoothstep(0.0, 0.45, t));
        vec3 m2 = mix(c3, c4, smoothstep(0.42, 1.0, t));
        return mix(m1, m2, smoothstep(0.3, 0.82, t));
      }

      void main() {
        vec2 p = vPosition.xy * 0.58 + vPosition.zy * 0.18 + uPointer * 0.12;
        float t = uTime * 0.22;
        float modelY = vPosition.y / max(uModelSize, 0.0001);
        float glitchSlice = floor((modelY + uGlitchSeed * 0.05) * 6.0);
        float glitchBand = step(0.62, hash(vec2(glitchSlice, floor(uTime * 4.0) + uGlitchSeed)));
        float glitch = glitchBand * uGlitch;
        p.x += glitch * sin(modelY * 11.0 + uTime * 3.2 + uGlitchSeed) * uModelSize * 0.012;
        p.y += glitch * cos((vPosition.x / max(uModelSize, 0.0001)) * 8.0 + uGlitchSeed) * uModelSize * 0.004;

        float n1 = fbm(p * 2.4 + vec2(t * 0.8, -t));
        float n2 = fbm(p * 4.5 - vec2(t * 1.2, t * 0.7) + n1);
        float n3 = fbm(p * 8.0 + vec2(-t * 1.7, t * 1.3) + n2);
        float film = sin((n2 * 6.2831) + (n3 * 7.0) + length(p) * 4.0 - t * 5.2) * 0.5 + 0.5;
        float stripe = smoothstep(0.2, 0.85, sin((vPosition.y + n1 * 0.25) * 5.0 - t * 4.5) * 0.5 + 0.5);
        float rim = pow(1.0 - abs(vNormal.z), 1.7);
        float alpha = (0.20 + n1 * 0.18 + stripe * 0.14 + rim * 0.18) * (0.7 + film * 0.45) * uIntensity;

        vec3 color = oilRamp(fract(n1 * 0.6 + n2 * 0.35 + film * 0.8));
        color += vec3(0.08, 0.16, 0.08) * stripe + vec3(0.14, 0.38, 0.30) * rim;
        vec3 cyanShift = vec3(color.g * 0.45, color.b + 0.18, color.r + 0.05);
        vec3 magentaShift = vec3(color.b + 0.22, color.r * 0.55, color.g + 0.1);
        color = mix(color, mix(cyanShift, magentaShift, step(0.5, hash(vec2(glitchSlice, uGlitchSeed)))), glitch * 0.28);
        color += glitch * vec3(0.12, 0.03, 0.18);
        color = mix(color, vec3(0.08, 0.96, 1.0), uGlitch * 0.06);
        color = mix(color, vec3(1.0, 0.12, 0.92), glitch * 0.06);
        gl_FragColor = vec4(color, clamp(alpha * (1.25 + glitch * 0.16 + uGlitch * 0.08), 0.35, 0.98));
      }
    `
  });

  function defineAcidModelPlacement({
    path = new URL('assets/model/smk55-kas2232-head-of-david.draco.glb', baseUrl).href,
    height = 5.8,
    position = new THREE.Vector3(-0.20, -0.5, 1),
    rotation = new THREE.Euler(-Math.PI / 2.05, 0, 0.75)
  } = {}) {
    return { path, height, position, rotation };
  }

  const acidModelPlacement = defineAcidModelPlacement();
  const modelGroup = new THREE.Group();
  modelGroup.position.copy(acidModelPlacement.position);
  modelGroup.rotation.copy(acidModelPlacement.rotation);
  roomGroup.add(modelGroup);

  let acidModel = null;
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(DRACO_DECODER_PATH);

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  gltfLoader.load(
    acidModelPlacement.path,
    (gltf) => {
      const sourceMesh = gltf.scene.getObjectByProperty('isMesh', true);
      if (!sourceMesh) {
        console.warn('Acid slime background: David Draco GLB did not contain a mesh.');
        return;
      }

      const geometry = sourceMesh.geometry;
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      geometry.translate(-center.x, -center.y, -center.z);

      const maxDimension = Math.max(size.x, size.y, size.z) || 1;
      const scale = acidModelPlacement.height / maxDimension;
      acidModelUniforms.uModelSize.value = maxDimension;
      acidModel = new THREE.Mesh(geometry, acidModelMaterial);
      acidModel.scale.setScalar(scale);
      modelGroup.add(acidModel);
    },
    undefined,
    (error) => {
      console.warn('Acid slime background: David Draco GLB could not be loaded.', error);
    }
  );

  /*
    Floating translucent bubbles.
    These are separate meshes rather than shader particles so they catch lighting
    and add larger, glassy foreground/midground forms.
  */
  const bubbleGroup = new THREE.Group();
  roomGroup.add(bubbleGroup);

  /*
    Physical material approximates glossy translucent slime:
    transmission/opacity for glassiness, clearcoat for sharp highlights, emissive
    cyan for the acid glow. depthWrite is disabled so translucent sorting is less harsh.
  */
  const bubbleMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xcfff52,
    transmission: 1,
    transparent: true,
    opacity: 0.3,
    thickness: 2.6,
    roughness: 0.09,
    metalness: 0.0,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    ior: 1.18,
    emissive: new THREE.Color(0x92ffe1).multiplyScalar(0.08),
    emissiveIntensity: 0.8,
    depthWrite: false
  });

  const bubbles = [];
  for (let i = 0; i < 12; i += 1) {
    /* Icosahedrons with high detail read like organic bubbles but are cheaper than perfect spheres. */
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16 + Math.random() * 0.3, 3), bubbleMaterial.clone());

    /* Randomly distribute bubbles across the tunnel volume. */
    mesh.position.set((Math.random() - 0.5) * 7.4, (Math.random() - 0.5) * 7.4, -4 - Math.random() * 68);
    mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

    /*
      Store per-bubble drift settings in userData so the animation loop can give
      each mesh a distinct wobble without separate arrays.
    */
    mesh.userData = {
      speed: 0.3 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
      sx: (Math.random() - 0.5) * 0.3,
      sy: (Math.random() - 0.5) * 0.3
    };
    bubbleGroup.add(mesh);
    bubbles.push(mesh);
  }

  /*
    Particle field.
    BufferGeometry is used here because hundreds of tiny points are much cheaper
    as one GPU buffer than as hundreds of Mesh objects.
  */
  const particlesGeo = new THREE.BufferGeometry();
  const particleCount = 680;
  const particlePos = new Float32Array(particleCount * 3);
  const particleSize = new Float32Array(particleCount);
  for (let i = 0; i < particleCount; i += 1) {
    /* x/y stay within the tunnel opening; z is spread through the full depth. */
    particlePos[i * 3] = (Math.random() - 0.5) * 8.6;
    particlePos[i * 3 + 1] = (Math.random() - 0.5) * 8.6;
    particlePos[i * 3 + 2] = -Math.random() * 80;

    /* Per-particle size variation avoids a uniform starfield look. */
    particleSize[i] = 0.5 + Math.random() * 1.4;
  }

  /* Upload particle positions and sizes to the GPU as vertex attributes. */
  particlesGeo.setAttribute('position', new THREE.BufferAttribute(particlePos, 3));
  particlesGeo.setAttribute('size', new THREE.BufferAttribute(particleSize, 1));

  /*
    Particle shader material.
    The vertex shader scrolls particles along Z using modulo arithmetic; the
    fragment shader draws each point as a soft circular glow.
  */
  const particleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      attribute float size;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 pos = position;
        // Wrap particles through an 80-unit tunnel depth, producing endless forward drift.
        pos.z = -mod(-position.z + uTime * 3.1 + abs(position.x) * 0.08 + abs(position.y) * 0.06, 80.0);
        // Gentle alpha pulsing makes points feel suspended in liquid.
        float pulse = 0.65 + 0.35 * sin(uTime * 1.1 + position.x * 1.8 + position.y * 1.3);
        vAlpha = pulse;
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        // Perspective scale: farther points are smaller, closer points bloom larger.
        gl_PointSize = size * (18.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        // gl_PointCoord is 0..1 across the point sprite; center it for radial falloff.
        vec2 uv = gl_PointCoord - 0.5;
        float d = dot(uv, uv);
        float glow = smoothstep(0.28, 0.0, d);
        vec3 color = mix(vec3(0.45, 1.0, 0.9), vec3(0.95, 1.0, 0.42), glow);
        gl_FragColor = vec4(color, glow * vAlpha * 0.7);
      }
    `
  });
  const particles = new THREE.Points(particlesGeo, particleMat);
  roomGroup.add(particles);

  /*
    Pointer/parallax state.
    pointer stores raw normalized coordinates; target stores desired camera/room
    offsets; current eases toward target for smooth delayed motion.
  */
  const pointer = { x: 0, y: 0 };
  const target = { x: 0, y: 0, rx: 0, ry: 0 };
  const current = { x: 0, y: 0, rx: 0, ry: 0 };

  window.addEventListener('pointermove', (event) => {
    /* Normalize pointer into -1..1 space with origin at viewport center. */
    pointer.x = (event.clientX / viewport.width) * 2 - 1;
    pointer.y = (event.clientY / viewport.height) * 2 - 1;

    /* Translate camera slightly and rotate the room group for a subtle 3D parallax response. */
    target.x = pointer.x * 0.36;
    target.y = -pointer.y * 0.24;
    target.ry = pointer.x * 0.16;
    target.rx = pointer.y * 0.1;
  });

  /* Three.Clock provides stable elapsed seconds for shader animation and object wobble. */
  const clock = new THREE.Clock();

  /*
    David glitch scheduler.
    The shader can glitch continuously, but the page feels better when the bust is
    mostly calm and only catches a short random signal tear every few seconds.
  */
  const acidModelGlitch = {
    nextAt: 3 + Math.random() * 5,
    startedAt: -1,
    duration: 0.7,
    seed: Math.random() * 1000
  };

  function triggerAcidModelGlitch(elapsed) {
    acidModelGlitch.startedAt = elapsed;
    acidModelGlitch.duration = 0.55 + Math.random() * 0.55;
    acidModelGlitch.seed = Math.random() * 1000;
    acidModelGlitch.nextAt = elapsed + acidModelGlitch.duration + 6 + Math.random() * 10;
    acidModelUniforms.uGlitchSeed.value = acidModelGlitch.seed;
  }

  function updateAcidModelGlitch(elapsed) {
    if (elapsed >= acidModelGlitch.nextAt) {
      triggerAcidModelGlitch(elapsed);
    }

    const age = elapsed - acidModelGlitch.startedAt;
    if (age < 0 || age > acidModelGlitch.duration) {
      acidModelUniforms.uGlitch.value = 0;
      return;
    }

    const phase = age / acidModelGlitch.duration;
    acidModelUniforms.uGlitch.value = Math.pow(Math.sin(phase * Math.PI), 1.8);
  }

  /*
    Main render loop.
    Even in reduced-motion mode the scene renders once per frame; what changes is
    that animated positions/uniforms stop updating, leaving a stable background.
  */
  function animate() {
    const elapsed = clock.getElapsedTime();

    /* Keep David's material uniforms alive even if broader scene motion is reduced. */
    acidModelUniforms.uTime.value = elapsed;
    acidModelUniforms.uPointer.value.set(pointer.x, pointer.y);
    updateAcidModelGlitch(elapsed);

    if (!reduceMotion) {
      /* Exponential smoothing toward pointer targets. Smaller factors = slower, silkier motion. */
      current.x += (target.x - current.x) * 0.032;
      current.y += (target.y - current.y) * 0.032;
      current.ry += (target.ry - current.ry) * 0.04;
      current.rx += (target.rx - current.rx) * 0.04;

      /* Move camera in x/y, but keep it looking into the room's depth. */
      camera.position.x = current.x;
      camera.position.y = current.y;
      camera.lookAt(0, 0, -24);

      /* Rotate the complete room group opposite/with pointer to sell depth. */
      roomGroup.rotation.y = current.ry;
      roomGroup.rotation.x = current.rx;

      /* Lights follow the pointer just enough to make highlights feel interactive. */
      pointA.position.x = 2.6 + pointer.x * 1.2;
      pointA.position.y = 2.4 + pointer.y * 0.8;
      pointB.position.x = -2.4 - pointer.x * 1.0;
      pointB.position.y = -1.6 - pointer.y * 0.6;

      /* The line tunnel now animates on the GPU, so only its uniforms change here. */
      tunnelUniforms.uTime.value = elapsed;
      tunnelUniforms.uPointer.value.set(pointer.x, pointer.y);

      /* Keep the David model subtly drifting with the same pointer/time language. */
      if (acidModel) {
        acidModel.rotation.z = Math.sin(elapsed * 0.12) * 0.08;
        acidModel.rotation.y = Math.sin(elapsed * 0.08) * 0.05;
      }

      /* Advance particle shader time; all particle wrapping happens on the GPU. */
      particleMat.uniforms.uTime.value = elapsed;

      /* Small CPU-side bubble wobble and spin. Values are tiny to avoid chaotic motion. */
      bubbles.forEach((mesh, idx) => {
        mesh.position.x += Math.sin(elapsed * mesh.userData.speed + mesh.userData.phase + idx) * 0.002 + mesh.userData.sx * 0.001;
        mesh.position.y += Math.cos(elapsed * mesh.userData.speed * 0.8 + mesh.userData.phase) * 0.002 + mesh.userData.sy * 0.001;
        mesh.rotation.x += 0.003 + idx * 0.0001;
        mesh.rotation.y += 0.0024 + idx * 0.00008;
      });
    }

    /* Draw the current scene from the current camera state. */
    renderer.render(scene, camera);

    /* Schedule the next frame; requestAnimationFrame syncs with the browser refresh rate. */
    requestAnimationFrame(animate);
  }

  /* Kick off the render loop after all scene objects have been created. */
  animate();

  /*
    Keep renderer and camera aligned with CSS layout changes.
    setSize(..., false) updates the drawing buffer without overwriting CSS sizing;
    pixel ratio is re-applied because users can move the window between displays.
  */
  window.addEventListener('resize', () => {
    updateViewport();
    camera.aspect = viewport.width / viewport.height;
    camera.updateProjectionMatrix();
    renderer.setSize(viewport.width, viewport.height, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  });
}
