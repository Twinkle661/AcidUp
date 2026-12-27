/*
  Acid Vending — the page's own DOM, painted onto a canvas
  ---------------------------------------------------------------------------
  The interface has to be a texture, so that raindrops can bend it and the
  picture tube can distort it. This reads the live layout and draws it, which
  keeps the real elements in charge of links, focus and screen readers.

  It knows only the CSS this theme uses: background-color, border, corner
  radius, opacity, clipping, one-colour text, <canvas>, and the attributes
    data-lamp    a glow filling the box, from the --lamp custom property
    data-frost   the box is dark glass; returned, not drawn
  Anything else (shadows, gradients, transforms, pseudo-elements, <img>) is
  ignored: add it here before using it in the theme's CSS.
*/

const CLEAR = 'rgba(0, 0, 0, 0)';
const range = document.createRange();

export function paintDom(x, root, scale) {
  const { canvas } = x, frost = [];
  const width = canvas.width / scale, height = canvas.height / scale;
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, canvas.width, canvas.height);
  x.setTransform(scale, 0, 0, scale, 0, 0);

  function visit(node, alpha) {
    const css = getComputedStyle(node);
    if (css.display === 'none' || css.visibility === 'hidden') return;
    if (node !== root) alpha *= Number(css.opacity);   /* the root is hidden on purpose, see theme.css */
    if (alpha < 0.01) return;
    const box = node.getBoundingClientRect();
    if (box.width && (box.right < 0 || box.bottom < 0 || box.left > width || box.top > height)) return;

    x.globalAlpha = alpha;
    if (node.hasAttribute('data-frost')) frost.push(box);
    fill(x, node, box, css);
    borders(x, box, css);
    if (node.matches(':focus-visible')) {
      x.strokeStyle = css.color; x.lineWidth = 2;
      x.strokeRect(box.left - 4, box.top - 4, box.width + 8, box.height + 8);
    }
    if (node instanceof HTMLCanvasElement) {
      if (node.width) x.drawImage(node, box.left, box.top, box.width, box.height);
      return;
    }

    const clip = node !== root && css.overflowY !== 'visible';
    if (clip) { x.save(); x.beginPath(); x.rect(box.left - 1, box.top - 1, box.width + 2, box.height + 2); x.clip(); }
    for (const child of node.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) visit(child, alpha);
      else if (child.nodeType === Node.TEXT_NODE && child.data.trim()) { x.globalAlpha = alpha; text(x, child, box, css); }
    }
    if (clip) x.restore();
  }

  visit(root, 1);
  x.globalAlpha = 1;
  return frost;
}

function fill(x, node, box, css) {
  const paints = [];
  if (css.backgroundColor !== CLEAR) paints.push(css.backgroundColor);
  if (node.hasAttribute('data-lamp')) {
    const [core, body, edge] = css.getPropertyValue('--lamp').split(',');
    const cx = box.left + box.width / 2;
    const glow = x.createRadialGradient(cx, box.top + box.height * 0.42, 0, cx, box.top + box.height * 0.5, Math.hypot(box.width, box.height) * 0.6);
    glow.addColorStop(0, core.trim()); glow.addColorStop(0.45, body.trim()); glow.addColorStop(1, edge.trim());
    paints.push(glow);
  }
  for (const paint of paints) {
    x.fillStyle = paint;
    x.beginPath();
    x.roundRect(box.left, box.top, box.width, box.height, parseFloat(css.borderTopLeftRadius) || 0);
    x.fill();
  }
}

function borders(x, box, css) {
  const side = (name) => (css[`border${name}Style`] === 'none' ? 0 : parseFloat(css[`border${name}Width`]));
  const strip = (name, left, top, width, height) => {
    if (!width || !height || css[`border${name}Color`] === CLEAR) return;
    x.fillStyle = css[`border${name}Color`];
    x.fillRect(left, top, width, height);
  };
  const [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map(side);
  strip('Top', box.left, box.top, box.width, top);
  strip('Bottom', box.left, box.bottom - bottom, box.width, bottom);
  strip('Left', box.left, box.top, left, box.height);
  strip('Right', box.right - right, box.top, right, box.height);
}

function text(x, node, box, css) {
  x.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  x.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing;
  x.fillStyle = css.color;
  x.textBaseline = 'alphabetic';
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = x.measureText('x');

  /* The browser has already broken the lines: words at the same height belong together. */
  const lines = [];
  for (const word of node.data.matchAll(/\S+/g)) {
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    const at = range.getBoundingClientRect(), last = lines.at(-1);
    if (last && Math.abs(last.top - at.top) < 3) last.text += ` ${word[0]}`;
    else lines.push({ text: word[0], left: at.left, top: at.top, height: at.height });
  }
  for (const line of lines) {
    if (css.textOverflow === 'ellipsis' && line.left + x.measureText(line.text).width > box.right + 1) {
      while (line.text && line.left + x.measureText(`${line.text}…`).width > box.right) line.text = line.text.slice(0, -1);
      line.text += '…';
    }
    x.fillText(line.text, line.left, line.top + (line.height - ascent - descent) / 2 + ascent);
  }
}
