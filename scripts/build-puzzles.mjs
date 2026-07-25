// One-time: searches the whole valid-board space and writes data/puzzles.json.
//   node scripts/build-puzzles.mjs
//
// Runtime generation used to search for a valid board on the spot. It worked,
// but the valid space is small and every search converges on the same corner of
// it, so the same four flags came round roughly every fourth day. Searching
// once and committing a large spread pool turns "no repeat within 60 days" into
// arithmetic: the runtime walks the pool with a prime stride, so two puzzles
// whose indices differ by less than the pool size cannot collide.
//
// A property whose pool comes out below MIN_POOL is dropped for that board
// size, and reported. That is deliberate: a property that only admits 40 valid
// six-flag boards cannot carry a daily game without repeating.

import { readFile, writeFile } from 'node:fs/promises';
import { buildWorld, searchValidBoards, looksUnfair, MIN_POOL } from '../js/generate.js';
import { findConflicts } from '../js/uniqueness.js';

const here = (p) => new URL(p, import.meta.url);

const countries = JSON.parse(await readFile(here('../data/countries.json'), 'utf8'));
const properties = JSON.parse(await readFile(here('../data/properties.json'), 'utf8'));
const world = buildWorld(countries, properties);

const BOARD_SIZES = [4, 6];
const TARGET = 600;
const BUDGET = 400000;

const out = {};
const report = [];

for (const boardSize of BOARD_SIZES) {
  out[String(boardSize)] = {};

  const found = new Map();
  for (const prop of world.battery.names) {
    const boards = searchValidBoards(world, prop, boardSize, { budget: BUDGET, target: TARGET });

    // Re-verify with the authoritative checker, not the fast rule path.
    for (const board of boards) {
      const answer = board[board.length - 1];
      if (looksUnfair(world, board, prop)) throw new Error(`${prop}/${boardSize}: unfair board slipped through`);
      const conflicts = findConflicts(world.battery, board, answer);
      if (conflicts.length > 0) {
        throw new Error(`${prop}/${boardSize}: ambiguous board ${board.join(',')} — ${conflicts.join(', ')}`);
      }
    }
    found.set(prop, boards);
  }

  // One set of flags can be a valid board for more than one target property —
  // {Antigua, Barbados, Bahamas, Argentina} works as both `island` and
  // `north_america`. Serving it twice is a repeat whatever it was about, so a
  // board belongs to exactly one property. Scarce properties claim first, so
  // the plentiful ones absorb the loss.
  const claimed = new Set();
  const order = [...found.keys()].sort((a, b) => found.get(a).length - found.get(b).length);

  for (const prop of order) {
    const boards = found.get(prop).filter((board) => {
      const key = [...board].sort().join(',');
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    });

    const kept = boards.length >= MIN_POOL;
    if (kept) out[String(boardSize)][prop] = boards;
    report.push({
      boardSize,
      property: prop,
      tier: world.meta[prop].tier,
      found: found.get(prop).length,
      afterDedupe: boards.length,
      kept: kept ? 'yes' : 'DROPPED',
    });
    process.stdout.write(
      `  ${boardSize}/${prop}: ${found.get(prop).length} → ${boards.length}${kept ? '' : ' (dropped)'}\n`,
    );
  }
}

console.table(report);
for (const boardSize of BOARD_SIZES) {
  const props = Object.keys(out[String(boardSize)]);
  const byTier = {};
  for (const p of props) (byTier[world.meta[p].tier] ??= []).push(p);
  console.log(
    `board ${boardSize}: ${props.length} usable properties — ` +
      ['easy', 'medium', 'hard'].map((t) => `${t} ${byTier[t]?.length ?? 0}`).join(', '),
  );
}

await writeFile(here('../data/puzzles.json'), `${JSON.stringify(out)}\n`, 'utf8');
const bytes = JSON.stringify(out).length;
console.log(`puzzles.json: ${(bytes / 1024).toFixed(0)} KB (minimum pool ${MIN_POOL})`);
