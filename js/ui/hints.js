// Hints nudge toward the KIND of thing to look at. They never name the
// property — discovering the shared trait is the whole game.

import { rngFrom, randInt } from '../rng.js';

const VISUAL = [
  'Look at what is on the flags, not where the countries are.',
  'This one is about the design. Ignore the geography.',
  'Cover the map in your head — it is what you can see that matters.',
];

const FACTUAL = [
  'Think geography, not design.',
  'This one is about the countries themselves, not how the flags look.',
  'The pattern is not on the flags. It is about the places.',
];

/**
 * A nudge for this puzzle. Seeded so the same puzzle always gives the same
 * wording — a hint that reshuffles on reload reads like a bug.
 */
export function hintFor(puzzle) {
  const lines = puzzle.kind === 'factual' ? FACTUAL : VISUAL;
  return lines[randInt(rngFrom(`hint|${puzzle.property}|${puzzle.answer}`), lines.length)];
}

/**
 * Write into the aria-live region. Clearing first makes screen readers announce
 * a repeat of the same text.
 *
 * setTimeout rather than requestAnimationFrame: rAF does not fire in a
 * backgrounded or non-compositing tab, which would leave the hint permanently
 * blank for anyone who switched away and came back.
 */
export function showHint(el, text) {
  el.textContent = '';
  if (text) setTimeout(() => { el.textContent = text; }, 0);
}
