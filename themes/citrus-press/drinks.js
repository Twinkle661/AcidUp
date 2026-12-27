/*
  Citrus Press — the drinks: five bottles and cans in four inks, one per link.
*/

import { SVG_NS, el } from '/core/dock-kit.js';

const SHAPES = [
  { cap: 'M18 16 L22 8 H52 L56 16 Z', body: 'M12 24 Q12 16 20 16 H54 Q62 16 62 24 V146 Q62 154 54 154 H20 Q12 154 12 146 Z', shade: 'M48 18 H54 Q60 18 60 24 V146 Q60 152 54 152 H48 Z' },
  { cap: 'M27 2 H47 V14 H27 Z', body: 'M29 14 H45 V32 Q45 44 56 52 Q62 57 62 66 V146 Q62 154 54 154 H20 Q12 154 12 146 V66 Q12 57 18 52 Q29 44 29 32 Z', shade: 'M48 48 L55 54 Q60 58 60 66 V146 Q60 152 54 152 H48 Z' },
  { cap: 'M20 6 H54 V18 H20 Z', body: 'M20 18 H54 L64 50 V154 H10 V50 Z', shade: 'M46 50 H62 V152 H46 Z' },
  { cap: 'M25 30 L28 23 H46 L49 30 Z', body: 'M19 38 Q19 30 27 30 H47 Q55 30 55 38 V146 Q55 154 47 154 H27 Q19 154 19 146 Z', shade: 'M44 32 H47 Q53 32 53 38 V146 Q53 152 47 152 H44 Z' },
  { cap: 'M22 34 H52 V46 H22 Z', body: 'M24 46 H50 Q66 52 66 68 V142 Q66 154 54 154 H20 Q8 154 8 142 V68 Q8 52 24 46 Z', shade: 'M50 48 Q64 54 64 68 V142 Q64 152 54 152 H50 Z' }
];
const INKS = 4;

/* Shuffled on every visit and not stored. Neighbours never share a shape or an ink. */
const looks = new Map();
export function shuffleLooks(links) {
  const pick = (count, not) => { let value; do value = Math.floor(Math.random() * count); while (value === not); return value; };
  let shape = -1, ink = -1;
  for (const link of links) {
    shape = pick(SHAPES.length, shape);
    ink = pick(INKS, ink);
    looks.set(link, { shape, ink });
  }
}

function svgEl(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

/* The dotted shade on every drink refers to this one pattern; it must be in the page. */
export const dots = svgEl('svg', { width: 0, height: 0, style: 'position: absolute', 'aria-hidden': 'true' },
  svgEl('pattern', { id: 'vend-dots', width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(20)' },
    svgEl('circle', { class: 'vend-dot', cx: 2.5, cy: 2.5, r: 1.45 })));

export function makeDrink(link) {
  const { shape, ink } = looks.get(link);
  const drink = el('span', { class: 'vend-drink', 'data-ink': ink + 1, 'aria-hidden': 'true' },
    svgEl('svg', { viewBox: '0 0 74 158' },
      svgEl('path', { class: 'vend-cap', d: SHAPES[shape].cap }),
      svgEl('path', { class: 'vend-body', d: SHAPES[shape].body }),
      svgEl('path', { d: SHAPES[shape].shade, fill: 'url(#vend-dots)' }),
      svgEl('circle', { class: 'vend-disc', cx: 37, cy: 96, r: 23 })));
  if (link.iconUrl) {
    const img = el('img', { class: 'vend-icon', src: link.iconUrl, alt: '', decoding: 'async', draggable: 'false' });
    img.addEventListener('error', () => { img.hidden = true; });
    drink.append(img);
  }
  return drink;
}

/* Lets "LinuxServer" break at the capital instead of anywhere. */
export const breakable = (name) => name.replace(/(\p{Ll})(\p{Lu})/gu, '$1\u200b$2');
