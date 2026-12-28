/*
  Piano Woman — the glitch
  ---------------------------------------------------------------------------
  Mostly calm. Every so often it plays one line of flicker, ten letters a second:
  m is steady, and the further a letter is from m, the harder the tear. Small and
  big ones take turns. Everything that can glitch has a clock of its own, so that
  no two go at once by more than chance.
*/

import { SLICES } from './holograms.js';

const LINE = 'mmnmmommommnonmmonqnmmo';
const RATE = 10;          /* letters per second */
const HARD = 18;          /* the hardest letter */
const SMALL = 0.42;
const TORN = 0.42;        /* of the slices, the share that slides */

const between = ([from, to]) => from + Math.random() * (to - from);

/* Which slices slide, from the floor up. One of the two where the windows hang always does. */
const tearSome = () => {
  const torn = Array.from({ length: SLICES + 1 }, () => Number(Math.random() < TORN));
  if (!torn[1] && !torn[2]) torn[Math.random() < 0.5 ? 1 : 2] = 1;
  return torn;
};

/*
  first, rest: seconds until the first one, and of calm between two, from and to.
  level: how hard it tears now. bare: whatever it passes for is gone. ghost: the
  share of its rows still there.
*/
export function makeGlitch({ first, rest, small = false }) {
  const glitch = { level: 0, bare: false, ghost: 1, seed: 3.7, torn: tearSome(), onStart() {}, onHard() {} };
  let startsAt = between(first);
  let letter = -1;
  let struck = false;

  glitch.tick = (now) => {
    const next = Math.floor((now - startsAt) * RATE);
    if (next >= 0 && next !== letter) {
      if (letter < 0) glitch.onStart();
      letter = next;
      if (letter < LINE.length) {
        glitch.level = (LINE.charCodeAt(letter) - 109) / 4 * (small ? SMALL : 1);
        if (glitch.level) {
          glitch.seed = Math.random() * 90;
          glitch.torn = tearSome();
        }
        if (letter >= HARD && !struck) {
          struck = true;
          if (!small) glitch.onHard();
        }
      } else {
        glitch.level = 0;
        glitch.play(now + between(rest), !small);
      }
    }
    glitch.bare = glitch.level > 0.1;
    glitch.ghost = glitch.bare ? 0.55 + 0.45 * Math.sin(now * 47) ** 2 : 1;
  };

  glitch.play = (at, isSmall) => {
    startsAt = at;
    small = isSmall;
    letter = -1;
    struck = false;
  };

  /* The hard part of a big one, then. */
  glitch.strike = (at) => glitch.play(at - (HARD - 1) / RATE, false);

  glitch.stop = () => {
    Object.assign(glitch, { level: 0, bare: false, ghost: 1 });
  };

  return glitch;
}
