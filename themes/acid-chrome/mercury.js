/*
  Acid Chrome — what the dock tells the background
  ---------------------------------------------------------------------------
  The eclipse is one picture made by two files: dock.js lays out the words and
  decides where everything is, background.js draws the metal, in the same scene
  and light as the figure. Both import this object. dock.js writes it.

  Lengths are in the stage's own units (see STAGE); `stage` places it on screen.
*/

export const STAGE = {
  width: 560, height: 900,
  disc: { x: 150, y: 432, r: 338 },     /* outside of the ring */
  hole: { x: 140, y: 424, r: 316 },     /* inside of it: off centre, so the ring swells to one side */
  chain: 221                            /* x of the hook and the chain */
};

export const mercury = {
  stage: null,          /* { x, y, scale } in CSS px, or null where there is no eclipse (phones) */
  hook: 0,              /* y of the hook */
  chain: [0, 0],        /* y of the chain's two ends */
  beads: [],            /* y, radius, y, radius … */
  words: [],            /* the names cast in metal: { text, size, y, alpha }, at most two */
  tick: null,           /* dock.js: advance by dt seconds. The background calls it just before drawing */
  driven: -1e9,         /* when it last did; without a background dock.js moves itself */
  redraw: null          /* background.js, reduced motion only: draw one picture */
};
