/*
  Piano Woman — the greeting, on the car's own LED display
  ---------------------------------------------------------------------------
  The hero copy stays DOM, laid by a perspective transform onto four points of
  the scene, so it hangs in the car and moves with it.
*/

const SIZE = [760, 160];      /* .hero-copy in dock.css */
const CORNERS = [[-0.83, 2.03129, 2.41236], [0.63, 2.03129, 2.41236], [0.63, 2.06871, 2.10764], [-0.83, 2.06871, 2.10764]];

/* The matrix3d that takes a width×height box to four points, clockwise from the top left. */
function onto([width, height], [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const ax = x1 - x2, bx = x3 - x2, ay = y1 - y2, by = y3 - y2;
  const det = ax * by - bx * ay;
  const g = (sx * by - bx * sy) / det, h = (ax * sy - sx * ay) / det;
  const columns = [
    [(x1 - x0 + g * x1) / width, (y1 - y0 + g * y1) / width, 0, g / width],
    [(x3 - x0 + h * x3) / height, (y3 - y0 + h * y3) / height, 0, h / height],
    [0, 0, 1, 0],
    [x0, y0, 0, 1]
  ];
  return `matrix3d(${columns.flat().map((n) => n.toPrecision(7)).join()})`;
}

/* Your own words may be longer than the display: a line that does not fit gets smaller. */
function fit(copy) {
  for (const line of copy.querySelectorAll('.eyebrow, h1')) {
    line.style.fontSize = '';
    if (line.scrollWidth <= line.clientWidth) continue;
    line.style.fontSize = `${parseFloat(getComputedStyle(line).fontSize) * line.clientWidth / line.scrollWidth * 0.98}px`;
  }
}

export function makeDisplay(copy) {
  copy.after(copy.querySelector('.top-meta'));   /* it stays on the page, in the corner */
  let shown = '';
  const refit = () => fit(copy);
  refit();
  document.fonts?.ready.then(refit);

  return (camera, dpr) => {
    const transform = onto(SIZE, CORNERS.map((point) => camera.project(point).map((v) => v / dpr)));
    if (transform !== shown) copy.style.transform = shown = transform;
    copy.style.opacity = 1;   /* hidden until it hangs in its place */
  };
}
