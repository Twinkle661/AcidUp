/*
  Piano Woman — the glitch
  ---------------------------------------------------------------------------
  Mostly calm. Every so often it plays one line of flicker, ten letters a second:
  m is steady, and the further a letter is from m, the harder the tear. Small and
  big ones take turns, and at the end of a big one the glass and David change
  places. The windows' lettering tears along, through the CSS property --jolt.
*/

const LINE = 'mmnmmommommnonmmonqnmmo';
const RATE = 10;          /* letters per second */
const SWAP = 18;          /* the letter, the hardest one, on which a big glitch swaps them */
const SMALL = 0.42;
const REST = [5, 11];     /* seconds of calm between two */

export function makeGlitch(firstAt) {
  const glitch = { level: 0, seed: 3.7, onSwap() {} };
  let startsAt = firstAt;
  let letter = -1;
  let small = false;
  let swapped = false;

  glitch.tick = (now) => {
    const next = Math.floor((now - startsAt) * RATE);
    if (next < 0 || next === letter) return;
    letter = next;
    if (letter < SWAP) swapped = false;
    if (letter >= LINE.length) {
      glitch.level = 0;
      startsAt = now + REST[0] + Math.random() * (REST[1] - REST[0]);
      letter = -1;
      small = !small;
    } else {
      glitch.level = (LINE.charCodeAt(letter) - 109) / 4 * (small ? SMALL : 1);
      if (glitch.level) glitch.seed = Math.random() * 90;
      if (letter >= SWAP && !swapped) {
        swapped = true;
        if (!small) glitch.onSwap();
      }
    }
    document.documentElement.style.setProperty('--jolt', (glitch.level * (letter % 2 ? 1 : -1)).toFixed(2));
  };

  /* Skip to the hard part of a big one. */
  glitch.kick = (now) => {
    small = false;
    swapped = false;
    startsAt = now - (SWAP - 1) / RATE;
    letter = -1;
  };

  return glitch;
}
