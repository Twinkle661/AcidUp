/*
  Acid Chrome — the contour lines lie in honey
  ---------------------------------------------------------------------------
  A coarse sheet of thick liquid covers the halo. The pointer sets the part it
  passes over flowing; the flow drags its neighbours along and dies within a
  moment, and the lines ooze back over a few seconds. Nothing here is a spring:
  a displaced line only ever moves back towards its place, never past it. The
  halo shader moves its lines by what is stored here.

  Lengths are in the scene's units; two contour lines are about 1.1 apart.
*/

import * as THREE from 'three';

const COLS = 72, ROWS = 46;
const REACH = 5;         /* how wide the pointer's touch is */
const GRIP = 0.13;       /* how much of its movement the honey takes over */
const PART = 0.1;        /* how much of it pushes aside, to both sides of its path */
const FURTHEST = 2.2;    /* approached, never reached */
const THICK = 4.5;       /* per second: how soon a flow dies. Lower lags behind the pointer for longer */
const DRAG = 14;         /* how far a flow takes its neighbours along */
const RETURN = 0.55;     /* per second: how fast the lines ooze back */
const STEP = 1 / 60;
const MARGIN = 8;

export function createHoney() {
  const count = COLS * ROWS;
  const x = new Float32Array(count), y = new Float32Array(count);     /* displacement */
  const vx = new Float32Array(count), vy = new Float32Array(count);   /* flow */
  const nx = new Float32Array(count), ny = new Float32Array(count);
  const data = new Uint16Array(count * 2);
  const texture = new THREE.DataTexture(data, COLS, ROWS, THREE.RGFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const box = new THREE.Vector4(0, 0, 1, 1);   /* where the sheet lies: corner, size */

  let moving = false;
  let last = null, next = null;

  function still() {
    for (const values of [x, y, vx, vy]) values.fill(0);
  }

  /* The border never moves, so the sheet has no visible edge. */
  function each(visit) {
    for (let r = 1; r < ROWS - 1; r++) for (let c = 1; c < COLS - 1; c++) visit(r * COLS + c, c, r);
  }

  function push(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y, length = dx * dx + dy * dy;
    if (length < 1e-6) return;
    moving = true;
    each((i, c, r) => {
      const px = box.x + c / (COLS - 1) * box.z - from.x, py = box.y + r / (ROWS - 1) * box.w - from.y;
      const along = Math.max(0, Math.min(1, (px * dx + py * dy) / length));
      const sx = px - dx * along, sy = py - dy * along;
      const far = (sx * sx + sy * sy) / (2 * REACH * REACH);
      if (far > 6) return;
      /* times THICK: a flow that dies at that rate travels exactly this far */
      const touch = Math.exp(-far) * THICK, aside = PART * touch * Math.sqrt(length) / REACH;
      vx[i] += dx * GRIP * touch + sx * aside;
      vy[i] += dy * GRIP * touch + sy * aside;
    });
  }

  function flow(dt) {
    const dies = Math.exp(-THICK * dt), back = Math.exp(-RETURN * dt), share = DRAG * dt;
    each((i) => {
      nx[i] = (vx[i] + (vx[i - 1] + vx[i + 1] + vx[i - COLS] + vx[i + COLS] - 4 * vx[i]) * share) * dies;
      ny[i] = (vy[i] + (vy[i - 1] + vy[i + 1] + vy[i - COLS] + vy[i + COLS] - 4 * vy[i]) * share) * dies;
    });
    vx.set(nx);
    vy.set(ny);
    let most = 0;
    each((i) => {
      x[i] = (x[i] + vx[i] * dt) * back;
      y[i] = (y[i] + vy[i] * dt) * back;
      const over = Math.hypot(x[i], y[i]) / (2 * FURTHEST);   /* or scrubbing would pile up and take long to clear */
      if (over > 1) { x[i] /= over; y[i] /= over; }
      most = Math.max(most, Math.abs(x[i]) + Math.abs(y[i]) + Math.abs(vx[i]) + Math.abs(vy[i]));
    });
    return most;
  }

  return {
    texture,
    box,
    /* Lay the sheet over what the page shows of the halo. */
    cover(left, bottom, right, top) {
      const laid = box.clone();
      box.set(left - MARGIN, bottom - MARGIN, right - left + 2 * MARGIN, top - bottom + 2 * MARGIN);
      if (box.equals(laid)) return;   /* only the resolution changed */
      still();
      last = next = null;
      moving = true;
    },
    /* The pointer is here now; null when it is away or over something else. */
    touch(point) {
      next = point;
      if (!point) last = null;
    },
    advance(dt) {
      if (next && last) push(last, next);
      last = next;
      if (!moving) return;
      const steps = Math.max(1, Math.ceil(dt / STEP));
      let most = 0;
      for (let n = 0; n < steps; n++) most = flow(dt / steps);
      if (most < 0.004) {
        still();
        moving = false;
      }
      for (let i = 0; i < count; i++) {
        const less = 1 / (1 + Math.hypot(x[i], y[i]) / FURTHEST);
        data[i * 2] = THREE.DataUtils.toHalfFloat(x[i] * less);
        data[i * 2 + 1] = THREE.DataUtils.toHalfFloat(y[i] * less);
      }
      texture.needsUpdate = true;
    }
  };
}
