// Daily seeding and deck-of-5 assembly. Pure — every function takes the date
// it should use rather than reading the clock, so tests can inject one.

import { generatePuzzle } from './generate.js';

/** Day zero. Puzzle #0 is 1 January 2026, local time. */
export const EPOCH = Object.freeze({ year: 2026, month: 0, day: 1 });

export const ROUND_SIZE = 5;

/**
 * The difficulty curve: one gentle opener, three in the middle, one spike.
 * A puzzle's tier is its target property's tier.
 */
export const SLOT_TIERS = Object.freeze(['easy', 'medium', 'medium', 'medium', 'hard']);

export const MODES = Object.freeze({
  easy: Object.freeze({
    boardSize: 4,
    tries: 2,
    // Easy mode never draws a hard-tier property, so its final slot resolves
    // to medium. The spike in easy mode comes from the board, not the tier.
    allowedTiers: Object.freeze(['easy', 'medium']),
  }),
  hard: Object.freeze({
    boardSize: 6,
    tries: 1,
    allowedTiers: Object.freeze(['easy', 'medium', 'hard']),
  }),
});

const DAY_MS = 86400000;

/**
 * Days since the epoch, from LOCAL date parts. Never UTC: she gets a new round
 * at her midnight, not at London's.
 *
 * @param {Date} localDate
 * @returns {number}
 */
export function puzzleNumber(localDate) {
  const today = Date.UTC(localDate.getFullYear(), localDate.getMonth(), localDate.getDate());
  const epoch = Date.UTC(EPOCH.year, EPOCH.month, EPOCH.day);
  return Math.round((today - epoch) / DAY_MS);
}

/** Local midnight after `localDate` — what the end-of-round countdown targets. */
export function nextRoundAt(localDate) {
  const d = new Date(localDate.getFullYear(), localDate.getMonth(), localDate.getDate());
  d.setDate(d.getDate() + 1);
  return d;
}

/**
 * The name, in one place. It appears in the share string she texts you, so it
 * is worth only ever changing here.
 */
export const APP_NAME = 'Vext';

/** Slot seed. Documented shape: "vext-<puzzleNo>-<slot>". */
export function slotSeed(puzzleNo, slot) {
  return `vext-${puzzleNo}-${slot}`;
}

/**
 * The tier each slot actually asks for, once the mode's ceiling is applied.
 * Easy mode never draws a hard-tier property, so its spike slot asks for
 * medium instead.
 */
export function resolvedTiers(mode) {
  const { allowedTiers } = MODES[mode];
  return SLOT_TIERS.map((tier) =>
    allowedTiers.includes(tier) ? tier : allowedTiers[allowedTiers.length - 1],
  );
}

/**
 * How many slots of this tier have been served before this one, counting from
 * day 0. This is the number the puzzle pool is indexed by, so it must advance
 * by exactly one per use — hence counting per tier rather than per slot.
 */
function tierOrdinal(mode, puzzleNo, slot) {
  const tiers = resolvedTiers(mode);
  const tier = tiers[slot];
  const perDay = tiers.filter((t) => t === tier).length;
  const rank = tiers.slice(0, slot).filter((t) => t === tier).length;
  return puzzleNo * perDay + rank;
}

/**
 * The five puzzles for a given day and mode.
 *
 * @param {object} world  from buildWorld
 * @param {number} puzzleNo
 * @param {"easy"|"hard"} mode
 */
export function buildRound(world, puzzleNo, mode) {
  const cfg = MODES[mode];
  if (!cfg) throw new Error(`buildRound: unknown mode "${mode}"`);

  const tiers = resolvedTiers(mode);
  const avoid = new Set(); // no flag set twice in one round
  return tiers.map((tier, slot) => {
    const puzzle = generatePuzzle(world, {
      seed: slotSeed(puzzleNo, slot),
      ordinal: tierOrdinal(mode, puzzleNo, slot),
      tier,
      boardSize: cfg.boardSize,
      allowedTiers: [...cfg.allowedTiers],
      avoid,
    });
    avoid.add(puzzle.key);
    return puzzle;
  });
}
