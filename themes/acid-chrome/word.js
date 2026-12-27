/*
  Acid Chrome — a word as a metal casting
  ---------------------------------------------------------------------------
  Draws text to a canvas, takes the distance from every pixel to the letter's
  edge, rounds that into a height and stores its normals. The shader lights them
  like the rest of the metal, so any name in any script can be cast.
*/

export const PLATE = { width: 250, height: 96, left: 14, baseline: 63, density: 3 };
const BEVEL = 4.6;   /* for a word at full size, 49 */

/* Squared distance along one line (Felzenszwalb and Huttenlocher). */
function sweep(f, n, stride, start, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  const at = (i) => f[start + i * stride];
  for (let q = 1; q < n; q++) {
    let s;
    do {
      const p = v[k];
      s = (at(q) + q * q - at(p) - p * p) / (2 * q - 2 * p);
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) ** 2 + at(v[k]);
  }
  for (let q = 0; q < n; q++) f[start + q * stride] = d[q];
}

function blur(src, w, h, r) {
  const out = new Float32Array(src.length);
  for (const [n, m, step, line] of [[w, h, 1, w], [h, w, w, 1]]) {
    for (let j = 0; j < m; j++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[j * line + Math.max(0, i) * step];
      for (let i = 0; i < n; i++) {
        out[j * line + i * step] = sum / (2 * r + 1);
        sum += src[j * line + Math.min(n - 1, i + r + 1) * step] - src[j * line + Math.max(0, i - r) * step];
      }
    }
    src.set(out);
  }
  return src;
}

/* RGBA bytes: normal in rgb, coverage in a. */
export function castWord(text, size, family) {
  const { density } = PLATE, w = PLATE.width * density, h = PLATE.height * density;
  const bevel = BEVEL * size / 49;
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(density, density);
  ctx.font = `800 ${size}px ${family}`;
  ctx.fillText(text, PLATE.left, PLATE.baseline - (49 - size) * 0.33);
  const ink = ctx.getImageData(0, 0, w, h).data;

  const height = new Float32Array(w * h);
  for (let i = 0; i < height.length; i++) height[i] = ink[i * 4 + 3] > 127 ? 1e12 : 0;
  const n = Math.max(w, h), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) sweep(height, h, w, x, d, v, z);
  for (let y = 0; y < h; y++) sweep(height, w, 1, y * w, d, v, z);
  for (let i = 0; i < height.length; i++) {
    const t = Math.min(1, Math.sqrt(height[i]) / density / bevel);
    height[i] = bevel * Math.sqrt(1 - (1 - t) ** 2) * density;
  }
  blur(blur(height, w, h, 2), w, h, 2);

  const data = new Uint8Array(w * h * 4);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = (height[i - 1] - height[i + 1]) / 2, gy = (height[i + w] - height[i - w]) / 2;
    const s = 127.5 / Math.hypot(gx, gy, 1);   /* packed from -1..1 to a byte */
    data[i * 4] = 127.5 + gx * s; data[i * 4 + 1] = 127.5 + gy * s; data[i * 4 + 2] = 127.5 + s;
    data[i * 4 + 3] = ink[i * 4 + 3];
  }
  return { data, width: w, height: h };
}
