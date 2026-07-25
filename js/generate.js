// Puzzle generation. Pure and deterministic: same day in, same board out, on
// any device, forever. No DOM, no Date.now(), no Math.random().
//
// WHY THERE IS A PRECOMPUTED POOL
//
// A blind draw of sharers plus an odd flag clears the uniqueness check about
// 0.1–0.5% of the time: 26 properties all get a vote and most of them isolate
// somebody. Worse, the valid boards are not spread evenly — for several
// properties the whole solution space is a few dozen boards. Searching at
// runtime found valid boards fine, but served the same four flags roughly
// every fourth day, because every search converges on the same handful.
//
// So the search runs once, offline (scripts/build-puzzles.mjs), and commits its
// results to data/puzzles.json. At runtime a puzzle is chosen by walking that
// pool with a prime stride, which makes "no repeat within a 60-day window" a
// property of arithmetic rather than of luck: the stride is a bijection, so two
// puzzles whose indices differ by less than the pool size cannot collide, and
// verify-data enforces pool size > 60 days × 5 slots.
//
// The search itself lives here rather than in the script so that the thing
// which built the pool and the thing which checks it at runtime are the same
// code. Only searchValidBoards is unused in the browser.

import { rngFrom, randInt, shuffled } from './rng.js';
import {
  buildBattery,
  hasProperty,
  isUnsure,
  findConflicts,
  supportingProperties,
} from './uniqueness.js';

/** The no-repeat window, in days, that pool sizes must cover. */
export const REPEAT_WINDOW_DAYS = 60;

/**
 * Smallest pool a property may have and still be served. A property is used at
 * most (slots of its tier in the window) ÷ (usable properties in that tier)
 * times per window — about 20 — so 60 leaves a threefold margin.
 */
export const MIN_POOL = 60;

// 2^31 - 1, prime — and larger than any pool, so `index · P mod poolSize` is a
// bijection for every pool we ship.
const STRIDE_PRIME = 2147483647;

/**
 * Bundle the data files into the lookups everything else needs.
 * `puzzles` is optional: the build script constructs a world without one.
 */
export function buildWorld(countries, properties, puzzles = null) {
  const battery = buildBattery(properties);
  const ids = countries.map((c) => c.id);
  const byId = new Map(countries.map((c) => [c.id, c]));

  // Sharer pool and odd-one pool per property. Unsure countries appear in
  // neither: too borderline to share the trait, too borderline to be served as
  // the flag that lacks it.
  const members = new Map();
  const lackers = new Map();
  for (const prop of battery.names) {
    members.set(prop, ids.filter((id) => hasProperty(battery, prop, id)));
    lackers.set(
      prop,
      ids.filter((id) => !hasProperty(battery, prop, id) && !isUnsure(battery, prop, id)),
    );
  }

  const byTier = { easy: [], medium: [], hard: [] };
  for (const [prop, m] of Object.entries(properties.meta)) byTier[m.tier].push(prop);
  for (const tier of Object.keys(byTier)) byTier[tier].sort();

  // Which properties actually have a pool at each board size, in a fixed
  // non-alphabetical order. The rotation walks these lists.
  const usable = {};
  for (const size of Object.keys(puzzles ?? {})) {
    usable[size] = { easy: [], medium: [], hard: [] };
    const available = Object.keys(puzzles[size]).filter((p) => puzzles[size][p].length > 0);
    for (const prop of shuffled(rngFrom(`oddflag|rotation|${size}`), available.sort())) {
      usable[size][properties.meta[prop].tier].push(prop);
    }
  }

  return {
    ids,
    byId,
    battery,
    meta: properties.meta,
    byTier,
    members,
    lackers,
    nearIdentical: (properties.similar?.nearIdentical ?? []).map((g) => new Set(g)),
    families: properties.similar?.families ?? {},
    familyProperty: properties.similar?.familyProperty ?? {},
    puzzles,
    usable,
  };
}

// --- fairness ---------------------------------------------------------------

/**
 * The flag that makes a board unfair to read, or null if it reads fine: one of
 * two flags that look the same at tile size, or one of three sharing a layout,
 * which turns deduction into spot-the-colour-order.
 *
 * `targetProperty` stands the layout rule down for the family that restates it
 * — a `triband_vertical` puzzle must be allowed to show vertical tribands.
 */
export function unfairFlag(world, board, targetProperty = null) {
  for (const group of world.nearIdentical) {
    const hits = board.filter((id) => group.has(id));
    if (hits.length >= 2) return hits[hits.length - 1];
  }
  const counts = new Map();
  for (const id of board) {
    const family = world.families[id];
    if (!family || world.familyProperty[family] === targetProperty) continue;
    const n = (counts.get(family) ?? 0) + 1;
    if (n >= 3) return id;
    counts.set(family, n);
  }
  return null;
}

/** True when the board cannot be read fairly. */
export function looksUnfair(world, board, targetProperty = null) {
  return unfairFlag(world, board, targetProperty) !== null;
}

// --- the offline search -----------------------------------------------------

/**
 * Reduce a set of sharers to one rule per property, so that testing ~170
 * candidate odd flags costs a few set lookups each instead of a full conflict
 * scan. Everything here is derived from findConflicts, and the test
 * `the fast rule path agrees with findConflicts` is what keeps them honest.
 *
 * With `hs` sharers having the property, `us` unsure and `ls` lacking it, and
 * the candidate's own category written as A:
 *
 *   k === 1 isolates a sharer   ⟺  hs === 1 and A ≠ has
 *                               or  hs === 0, A ≠ has, some sharer unsure
 *   k === n-1 isolates a sharer ⟺  ls === 1 and A ≠ lacks
 *                               or  ls === 0, A ≠ lacks, some sharer unsure
 *
 * Collecting terms leaves two booleans. An unsure candidate is blocked by
 * either, since it sits in neither the haver nor the lacker column.
 */
function sharerRules(world, sharers) {
  const rules = [];
  let deadEnd = false;

  for (const p of world.battery.names) {
    let hs = 0;
    let us = 0;
    let ls = 0;
    let singleHaver = null;
    let singleLacker = null;
    let anUnsure = null;

    for (const id of sharers) {
      if (hasProperty(world.battery, p, id)) {
        hs++;
        singleHaver = id;
      } else if (isUnsure(world.battery, p, id)) {
        us++;
        anUnsure = id;
      } else {
        ls++;
        singleLacker = id;
      }
    }

    const blocksHas = ls === 1 || (ls === 0 && us > 0);
    const blocksLacks = hs === 1 || (hs === 0 && us > 0);
    if (!blocksHas && !blocksLacks) continue; // this property allows anything

    if (blocksHas && blocksLacks) deadEnd = true; // nowhere left for unsure either
    rules.push({ prop: p, blocksHas, blocksLacks });
  }
  return { rules, deadEnd };
}

/** A predicate for "adding this flag makes the board unfair to read". */
function answerGuard(world, sharers, targetProperty) {
  const banned = new Set();
  for (const group of world.nearIdentical) {
    if (sharers.some((id) => group.has(id))) for (const id of group) banned.add(id);
  }
  const counts = new Map();
  for (const id of sharers) {
    const family = world.families[id];
    if (!family || world.familyProperty[family] === targetProperty) continue;
    counts.set(family, (counts.get(family) ?? 0) + 1);
  }
  return (answer) => {
    if (banned.has(answer)) return true;
    const family = world.families[answer];
    if (!family || world.familyProperty[family] === targetProperty) return false;
    return (counts.get(family) ?? 0) >= 2;
  };
}

/** Every odd flag that yields a valid board for this set of sharers. */
function validAnswersFor(world, sharers, prop, odds) {
  const { rules, deadEnd } = sharerRules(world, sharers);
  if (deadEnd) return [];

  const onBoard = new Set(sharers);
  const guard = answerGuard(world, sharers, prop);
  const out = [];

  for (const answer of odds) {
    if (onBoard.has(answer) || guard(answer)) continue;
    let blocked = false;
    for (const r of rules) {
      const has = hasProperty(world.battery, r.prop, answer);
      const unsure = !has && isUnsure(world.battery, r.prop, answer);
      if (has ? r.blocksHas : unsure ? r.blocksHas || r.blocksLacks : r.blocksLacks) {
        blocked = true;
        break;
      }
    }
    if (!blocked) out.push(answer);
  }
  return out;
}

function binomial(n, k) {
  if (k < 0 || k > n) return 0;
  let out = 1;
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i;
  return Math.round(out);
}

/** The `index`-th k-subset of [0, n) in lexicographic order. */
function unrankCombination(n, k, index) {
  const out = [];
  let rest = index;
  let start = 0;
  for (let chosen = k; chosen > 0; chosen--) {
    for (let v = start; v <= n - chosen; v++) {
      const block = binomial(n - v - 1, chosen - 1);
      if (rest < block) {
        out.push(v);
        start = v + 1;
        break;
      }
      rest -= block;
    }
  }
  return out;
}

/** Walk a modulus with a prime stride. Bijective for any modulus we use. */
function stride(index, modulus) {
  if (modulus <= 0) return 0;
  return Number((BigInt(Math.abs(index)) * BigInt(STRIDE_PRIME)) % BigInt(modulus));
}

/**
 * Search the whole solution space for one property at one board size. Used by
 * scripts/build-puzzles.mjs; never called in the browser.
 *
 * Sharer sets are visited by combination index with a prime stride rather than
 * in order, so a budget that runs out still leaves boards spread across the
 * space instead of clustered at the alphabetical start.
 *
 * Returns boards as [...sharers, answer] — the answer last. Placement on the
 * actual board is shuffled per day at generation time.
 */
export function searchValidBoards(world, prop, boardSize, { budget = 120000, target = 600, perSet = 4 } = {}) {
  const pool = world.members.get(prop) ?? [];
  const odds = world.lackers.get(prop) ?? [];
  const sharerCount = boardSize - 1;
  if (pool.length < sharerCount || odds.length === 0) return [];

  const total = binomial(pool.length, sharerCount);
  const seen = new Set();
  const boards = [];
  const steps = Math.min(budget, total);

  for (let i = 0; i < steps && boards.length < target; i++) {
    const sharers = unrankCombination(pool.length, sharerCount, stride(i, total)).map((j) => pool[j]);
    if (unfairFlag(world, sharers, prop)) continue;

    const valid = validAnswersFor(world, sharers, prop, odds);
    if (valid.length === 0) continue;

    // Cap per sharer set so one prolific set cannot dominate the pool.
    const takeFrom = stride(i, valid.length);
    for (let t = 0; t < Math.min(perSet, valid.length) && boards.length < target; t++) {
      const answer = valid[(takeFrom + t) % valid.length];
      const board = [...sharers, answer];
      const key = [...board].sort().join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      boards.push(board);
    }
  }
  return boards;
}

// --- runtime generation -----------------------------------------------------

/**
 * Which tiers to try, best first: the requested one, then the rest the mode
 * allows, so generation always has somewhere to go.
 */
function tierOrder(tier, allowedTiers) {
  const preferred = allowedTiers.includes(tier) ? tier : allowedTiers[allowedTiers.length - 1];
  return [preferred, ...allowedTiers.filter((t) => t !== preferred)];
}

/**
 * One puzzle.
 *
 * Properties are chosen by ROTATION, not at random. Random choice left
 * `contains_animal` used twice in 500 days while `island` came up 246 times,
 * and — more importantly — it made "which use of this property is this?"
 * unknowable, so the pool could only be indexed by the global slot number.
 * Rotating means the ordinal divides cleanly: `ordinal % n` picks the property
 * and `ordinal / n` counts that property's own uses. Striding the pool by the
 * use count is what makes no-repeat provable, because consecutive uses land on
 * consecutive stride steps and the stride is a bijection.
 *
 * @param {object} world
 * @param {object} opts
 * @param {string} opts.seed         e.g. "oddflag-142-3"; only positions flags
 * @param {number} opts.ordinal      how many slots of this tier came before
 * @param {string} opts.tier         preferred target-property tier
 * @param {number} opts.boardSize    4 (easy) or 6 (hard)
 * @param {string[]} opts.allowedTiers
 * @param {Set<string>} [opts.avoid] board keys already used today
 */
export function generatePuzzle(world, { seed, ordinal = 0, tier, boardSize, allowedTiers, avoid }) {
  if (!world.puzzles) throw new Error('generatePuzzle: world was built without a puzzle pool');
  const size = String(boardSize);
  const pools = world.puzzles[size] ?? {};
  const usable = world.usable[size] ?? {};

  for (const t of tierOrder(tier, allowedTiers)) {
    const props = usable[t] ?? [];
    if (props.length === 0) continue;

    const prop = props[ordinal % props.length];
    const uses = Math.floor(ordinal / props.length);
    const pool = pools[prop];
    if (!pool || pool.length === 0) continue;

    const start = stride(uses, pool.length);
    for (let step = 0; step < pool.length; step++) {
      const entry = pool[(start + step) % pool.length];
      const sharers = entry.slice(0, -1);
      const answer = entry[entry.length - 1];
      const key = [...entry].sort().join(',');
      if (avoid?.has(key)) continue;

      // Belt and braces. The pool was verified offline; if anything ever slips
      // through, skip it rather than serve something unsolvable.
      if (unfairFlag(world, entry, prop)) continue;
      if (findConflicts(world.battery, entry, answer).length > 0) continue;

      const placed = shuffled(rngFrom(`${seed}|place|${prop}`), entry);
      return {
        property: prop,
        tier: world.meta[prop].tier,
        kind: world.meta[prop].kind,
        board: placed,
        sharers,
        answer,
        answerIndex: placed.indexOf(answer),
        key,
        supporting: supportingProperties(world.battery, placed, answer).filter((p) => p !== prop),
      };
    }
  }

  throw new Error(`generatePuzzle: no puzzle available for seed "${seed}" (${boardSize} flags)`);
}
