/*
  pH 7.4 — how the swim ring moves
  ---------------------------------------------------------------------------
  It rides the swell that the shader draws. Eight points around the tube feel
  the height of the water and springs do the rest, so the ring leans with a
  wave, overshoots a little and settles. The steps are fixed: it moves the same
  at any frame rate.
*/

/* x, z, speed, amplitude. The same numbers as K in swell() in shaders.js. */
const WAVES = [
  [0.9, 1.9, 0.95, 0.0140],
  [-1.7, 1.5, 1.20, 0.0110],
  [3.1, 0.7, 1.75, 0.0075],
  [-2.6, 3.9, 2.30, 0.0055],
  [5.2, 4.1, 3.00, 0.0036]
];

const STEP = 1 / 60;
const WARM_UP = 12;     /* seconds simulated before the first frame, so it is already moving */
const LEAN = 1.9;       /* the real slope is too small to notice */
const TOWARDS_US = 0.05; /* radians it always tips forward, or the hole closes up at this eye level */

const waterHeight = (x, z, t) => WAVES.reduce(
  (sum, [kx, kz, speed, amp], i) => sum + amp * Math.sin(kx * x + kz * z - speed * t + i * 1.7), 0);

const driftAt = (t) => [
  -1.31 + 0.045 * Math.sin(t * 0.23) + 0.02 * Math.sin(t * 0.61),
  0.74 + 0.04 * Math.sin(t * 0.17 + 1)
];

/* Starts at time t (seconds). moveTo(t) returns { position, rotation }, the rotation as a column-major mat3. */
export function makeRing(start) {
  let t = start - WARM_UP;
  let y = 0, vy = 0, roll = 0, vRoll = 0, pitch = 0, vPitch = 0, yaw = 0;

  function step() {
    const [x, z] = driftAt(t);
    let height = 0, slopeX = 0, slopeZ = 0;
    for (let i = 0; i < 8; i++) {
      const c = Math.cos(i * Math.PI / 4), s = Math.sin(i * Math.PI / 4);
      const h = waterHeight(x + c * 0.5, z + s * 0.5, t);
      height += h / 8;
      slopeX += h * c / 2;
      slopeZ += h * s / 2;
    }
    vy += ((height - y) * 30 - vy * 5) * STEP;
    y += vy * STEP;
    vRoll += ((slopeX * LEAN - roll) * 7 - vRoll * 1.3) * STEP;
    roll += vRoll * STEP;
    vPitch += ((TOWARDS_US - slopeZ * LEAN * 0.8 - pitch) * 7 - vPitch * 1.3) * STEP;
    pitch += vPitch * STEP;
    yaw += (0.035 + 0.055 * Math.sin(t * 0.11) + vRoll * 0.12) * STEP;
    t += STEP;
  }

  return function moveTo(time) {
    if (time - t > WARM_UP) t = time - WARM_UP;   /* back from a hidden tab: do not simulate all of it */
    while (t < time) step();
    const [x, z] = driftAt(t);
    const [cr, sr, cp, sp, cy, sy] = [roll, pitch, yaw].flatMap((a) => [Math.cos(a), Math.sin(a)]);
    return {
      position: [x, 0.028 + y, z],
      rotation: [   /* pitch * roll * yaw */
        cr * cy, cp * sr * cy + sp * sy, sp * sr * cy - cp * sy,
        -sr, cp * cr, sp * cr,
        cr * sy, cp * sr * sy - sp * cy, sp * sr * sy + cp * cy
      ]
    };
  };
}
