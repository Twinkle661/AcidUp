/*
  Acid Vending — drizzle on the near side of the glass
  ---------------------------------------------------------------------------
  Where the drops are; background.js draws them. Lengths are CSS pixels, times
  are seconds. Large drops are objects that merge, stick, run and dry. The fine
  spray is only painted into a texture, which dries by fading (see DRYING).
*/

const AREA = 1.3e6;          /* the amounts below are for a 1440 x 900 page */
const MAX_DROPS = 80;
const START_DROPS = 44;
const START_SPRAY = 250;
const DROPS_PER_SECOND = 1.5;
const SPRAY_PER_SECOND = 4.6;
const RUNS_FROM = 7.5;       /* a drop this wide starts to run */
const DRIES = 0.045;         /* radius lost per second */

/* Seconds between fades of the spray by 1/255. With the rates above, wetting and drying balance out. */
export const DRYING = 0.24;

const { random, sin, cos, min, max } = Math;

export function makeRain() {
  const drops = [];
  let width = 1, height = 1, due = 0, clock = 0, keepClear = [];

  const share = () => width * height / AREA;
  /* Large drops mostly stay off the links, so that they can be read. */
  const blocked = (x, y, r) => r > 5.5 && random() < 0.85
    && keepClear.some((box) => x > box.left - 6 && x < box.right + 6 && y > box.top - 6 && y < box.bottom + 6);

  function add(x, y, r) {
    if (drops.length >= MAX_DROPS || blocked(x, y, r)) return;
    drops.push({
      x, y, r, speed: 0,
      wait: random() * 4,            /* until it lets go of the glass */
      sway: random() * 9, angle: random() * 6.28, shape: 0.25 + random() * 0.4,
      trailAt: y
    });
  }

  function resize(w, h, boxes) {
    width = w; height = h; keepClear = boxes;
  }

  /* It has been raining for a while already. Returns the spray. */
  function begin() {
    drops.length = 0;
    for (let i = 0; i < START_DROPS * share(); i++) add(random() * width, random() * height, 2.4 + 9 * random() ** 3.2);
    const spray = [];
    for (let i = 0; i < START_SPRAY * share(); i++) {
      spray.push(random() * width, random() * height, 1.4 + 3 * random() ** 3, 1, 0.8 + 0.4 * random());
    }
    return spray;
  }

  /* Moves everything on by dt. Returns new spray and the streaks wiped clear, as blobs (x, y, radius, stretch, strength). */
  function step(dt) {
    const spray = [], wiped = [];
    clock += dt;
    const gust = 0.55 + 0.45 * sin(clock * 0.11) + 0.5 * max(0, sin(clock * 0.037 + 2)) ** 3;

    for (due += DROPS_PER_SECOND * gust * dt * share(); due > 1; due--) {
      add(random() * width, random() * height * 0.96, 2.6 + 6.5 * random() ** 2.4);
    }
    const fresh = SPRAY_PER_SECOND * gust * dt * share();
    const count = Math.floor(fresh) + (random() < fresh % 1 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      spray.push(random() * width, random() * height, 1.5 + 2.6 * random() ** 3, 0.85 + random() * 0.3, 0.75 + 0.5 * random());
    }

    for (const drop of drops) run(drop, dt, spray, wiped);
    merge();
    for (let i = drops.length - 1; i >= 0; i--) if (drops[i].r < 2) drops.splice(i, 1);
    return { spray, wiped };
  }

  function run(drop, dt, spray, wiped) {
    const heavy = drop.r > RUNS_FROM;
    drop.wait -= dt;
    const target = heavy && drop.wait <= 0 ? (drop.r - RUNS_FROM * 0.7) * 13 : 0;
    drop.speed += (target - drop.speed) * min(1, dt * (target > drop.speed ? 2.2 : 7));
    if (heavy && drop.wait < -1.2 - drop.shape * 4) drop.wait = 0.3 + random() * 2.2;

    if (drop.speed <= 1) {
      drop.trailAt = drop.y;
      drop.r -= dt * DRIES;
      return;
    }
    drop.y += drop.speed * dt;
    drop.x += sin(drop.y * 0.035 + drop.sway) * drop.speed * dt * 0.1;
    wiped.push(drop.x, drop.y - drop.r * 0.3, drop.r * 0.95, 1.25, 1);

    /* what a running drop leaves behind */
    if (drop.y - drop.trailAt > drop.r * (0.8 + drop.shape)) {
      drop.trailAt = drop.y;
      const r = drop.r * (0.16 + random() * 0.2);
      if (r > 2.6 && random() < 0.55) add(drop.x + (random() - 0.5) * drop.r * 0.7, drop.y - drop.r * 1.7, r);
      else spray.push(drop.x + (random() - 0.5) * drop.r * 0.9, drop.y - drop.r * 1.6, 1.4 + r * 0.5, 1.1, 1);
      drop.r -= 0.055 + drop.r * 0.0045;
    }
    if (drop.y > height + 60) drop.r = 0;
  }

  /* Drops that touch become one of the same volume. Sorted by height, so each only looks a little way down. */
  function merge() {
    drops.sort((a, b) => a.y - b.y);
    for (let i = 0; i < drops.length; i++) {
      const a = drops[i];
      for (let j = i + 1; a.r && j < drops.length && drops[j].y - a.y <= 44; j++) {
        const b = drops[j];
        if (!b.r || Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.62) continue;
        const [big, small] = a.r > b.r ? [a, b] : [b, a];
        const volume = big.r ** 3 + small.r ** 3, part = small.r ** 3 / volume;
        big.x += (small.x - big.x) * part;
        big.y += (small.y - big.y) * part * 0.6;
        big.r = min(Math.cbrt(volume), 30);
        big.wait = min(big.wait, 0.15);
        big.speed = max(big.speed, small.speed);
        small.r = 0;
      }
    }
  }

  /* Each drop as a few overlapping blobs: never a perfect circle, and longer when it runs. */
  function blobs() {
    const out = [];
    for (const { x, y, r, speed, sway, angle, shape } of drops) {
      const run = min(speed / 240, 0.6), size = r * 1.5, large = min(r / 14, 1);
      out.push(x, y, size * (1 - run * 0.18), 1.08 + run * 0.55, 1.1);
      out.push(x + cos(angle) * r * (0.35 + shape * 0.5) * large, y + sin(angle) * r * 0.7 * large, size * (0.55 + shape * 0.5), 1.1, 0.6);
      if (r > 8) out.push(x - cos(angle * 1.7) * r * 0.75, y - Math.abs(sin(angle)) * r * 0.7, size * (0.42 + shape * 0.4), 1, 0.5);
      if (speed > 6) {
        const tail = min(speed * 0.12, r * 1.6);
        out.push(x - sin(y * 0.035 + sway) * 1.5, y - r * 0.6 - tail * 0.5, size * 0.84, 1.1 + run, 0.55);
      }
    }
    return out;
  }

  return { resize, begin, step, blobs };
}
