/*
  Citrus Press — the soda
  ---------------------------------------------------------------------------
  The whole cabinet is full of soda and the awning is the lid. Lazy strings of
  bubbles at rest, a rush when the machine is hit. One set of bubbles, painted
  twice: on the cabinet, and through the window behind the drinks.
*/

const random = (min, max) => min + Math.random() * (max - min);

const ON_CABINET = ['#fffbf0', '#ff7fae', '#ffe20a', '#8fa2ff'];
const ON_GLASS = ['#ff8a3c', '#ff7fae', '#f2c400', '#8fa2ff'];
const LID = 28;            /* bubbles pop below the awning */

export class Soda {
  constructor(cabinet, glass) {
    this.cabinet = cabinet;  /* the two canvases */
    this.glass = glass;
    this.bubbles = [];
    this.jets = [];
  }

  /* The cabinet's size, and the window's place in it. */
  resize(width, height, window) {
    this.window = window;
    this.top = window.top;
    this.belt = window.top + window.height;
    this.height = height;
    if (this.width === width) return;
    this.width = width;
    /* every other jet starts at the window's top edge, or the strip above it stays empty */
    this.jets = Array.from({ length: Math.round(this.width / 62) }, (_, i) => ({ x: (i + random(0.2, 0.8)) * 62, high: i % 2 === 1, wait: random(0, 1), gap: random(0.28, 0.7) }));
    this.bubbles = [];
    for (let i = 0; i < 600; i++) this.step(1 / 60);
  }

  add(x, y, fast) {
    const toLid = y < this.belt - 40 || Math.random() < 0.45;
    this.bubbles.push({
      x, y, ink: Math.floor(Math.random() * 12), wobble: random(0, 6.3), pop: 0,
      r: 0.9 + Math.random() ** 2 * (fast ? 4.2 : 3.2),
      speed: fast ? random(110, 370) : random(34, 64),
      top: LID + (toLid ? random(0, 18) : random(0, this.height * 0.55))
    });
  }

  rush(force, fromRight) {
    if (!this.width) return;
    const count = Math.round(force * force * 240);
    const starts = [this.top + 22, this.top + 22, this.belt, this.belt, this.height];
    for (let i = 0; i < count && this.bubbles.length < 520; i++) {
      const x = Math.random() ** 1.4 * this.width;
      this.add(fromRight ? this.width - x : x, starts[i % 5] + random(0, 26), true);
    }
  }

  step(dt) {
    for (const jet of this.jets) {
      jet.wait -= dt;
      if (jet.wait > 0) continue;
      jet.wait = jet.gap;
      this.add(jet.x + random(-2, 2), jet.high ? this.top + 8 : this.height + 4, false);
    }
    for (const b of this.bubbles) {
      if (b.pop) { b.pop += dt * 5; continue; }
      b.speed += 14 * dt;
      b.r += 0.12 * dt;
      b.wobble += 5 * dt;
      b.x += Math.sin(b.wobble) * 9 * dt;
      b.y -= b.speed * dt;
      if (b.y - b.r < b.top) b.pop = 0.01;
    }
    this.bubbles = this.bubbles.filter((b) => b.pop < 1);
  }

  paint() {
    this.paintOn(this.cabinet, 0, 0, this.width, this.height, ON_CABINET);
    this.paintOn(this.glass, this.window.left, this.window.top, this.window.width, this.window.height, ON_GLASS);
  }

  paintOn(canvas, left, top, w, h, inks) {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const width = Math.round(w * dpr), height = Math.round(h * dpr);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, -left * dpr, -top * dpr);
    ctx.clearRect(left, top, w, h);
    ctx.lineWidth = 1.4;
    for (const b of this.bubbles) {
      if (b.y < top - 9 || b.y > top + h + 9) continue;
      ctx.strokeStyle = ctx.fillStyle = inks[b.ink % inks.length];
      ctx.beginPath();
      if (b.pop) {
        const near = b.r + b.pop * 4, far = near + (2.5 + b.r) * (1 - b.pop);
        for (let i = 0; i < 6; i++) {
          const a = b.wobble + (i * Math.PI) / 3;
          ctx.moveTo(b.x + Math.cos(a) * near, b.y + Math.sin(a) * near);
          ctx.lineTo(b.x + Math.cos(a) * far, b.y + Math.sin(a) * far);
        }
        ctx.stroke();
      } else {
        ctx.arc(b.x, b.y, b.r, 0, 6.3);
        if (b.r < 1.7) ctx.fill(); else ctx.stroke();
      }
    }
  }
}
