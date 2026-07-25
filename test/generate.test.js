import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildWorld, looksUnfair, searchValidBoards, MIN_POOL } from '../js/generate.js';
import {
  buildRound,
  puzzleNumber,
  nextRoundAt,
  slotSeed,
  resolvedTiers,
  SLOT_TIERS,
  MODES,
} from '../js/round.js';
import { findConflicts, buildBattery } from '../js/uniqueness.js';

const here = (p) => new URL(p, import.meta.url);
const countries = JSON.parse(await readFile(here('../data/countries.json'), 'utf8'));
const properties = JSON.parse(await readFile(here('../data/properties.json'), 'utf8'));
const puzzles = JSON.parse(await readFile(here('../data/puzzles.json'), 'utf8'));
const world = buildWorld(countries, properties, puzzles);

const DAYS = 500;
const MODE_LIST = ['easy', 'hard'];

// --- puzzleNumber -----------------------------------------------------------

test('puzzle 0 is 1 January 2026 in local time', () => {
  assert.equal(puzzleNumber(new Date(2026, 0, 1)), 0);
  assert.equal(puzzleNumber(new Date(2026, 0, 2)), 1);
  assert.equal(puzzleNumber(new Date(2026, 1, 1)), 31);
  assert.equal(puzzleNumber(new Date(2027, 0, 1)), 365);
});

test('puzzleNumber ignores the time of day', () => {
  assert.equal(
    puzzleNumber(new Date(2026, 5, 10, 0, 0, 0)),
    puzzleNumber(new Date(2026, 5, 10, 23, 59, 59)),
  );
});

test('puzzleNumber uses local parts, not UTC', () => {
  // 23:30 local on the 9th is already the 10th in UTC east of Greenwich. Her
  // day is what counts, so this must still be the 9th's puzzle.
  assert.equal(puzzleNumber(new Date(2026, 5, 9, 23, 30)), puzzleNumber(new Date(2026, 5, 9, 8, 0)));
});

test('puzzleNumber survives DST boundaries', () => {
  // Consecutive local dates must stay consecutive even across a 23- or 25-hour
  // day, which is what a UTC-millisecond subtraction would get wrong.
  for (const [y, m, d] of [
    [2026, 2, 28],
    [2026, 2, 29],
    [2026, 9, 24],
    [2026, 9, 25],
  ]) {
    assert.equal(puzzleNumber(new Date(y, m, d + 1)) - puzzleNumber(new Date(y, m, d)), 1);
  }
});

test('puzzleNumber runs backwards before the epoch without breaking', () => {
  assert.equal(puzzleNumber(new Date(2025, 11, 31)), -1);
});

test('nextRoundAt is the following local midnight', () => {
  const next = nextRoundAt(new Date(2026, 5, 9, 21, 15));
  assert.equal(next.getFullYear(), 2026);
  assert.equal(next.getMonth(), 5);
  assert.equal(next.getDate(), 10);
  assert.equal(next.getHours(), 0);
  assert.equal(next.getMinutes(), 0);
});

test('slot seeds have the documented shape', () => {
  assert.equal(slotSeed(142, 3), 'oddflag-142-3');
});

// --- the guarantees ---------------------------------------------------------

for (const mode of MODE_LIST) {
  const { boardSize, allowedTiers } = MODES[mode];

  test(`${mode}: every round from day 0 to ${DAYS} generates and is unambiguous`, () => {
    for (let day = 0; day <= DAYS; day++) {
      const round = buildRound(world, day, mode);
      assert.equal(round.length, SLOT_TIERS.length, `day ${day}: wrong round size`);
      for (const [i, p] of round.entries()) {
        assert.equal(p.board.length, boardSize, `day ${day} slot ${i}: board size`);
        assert.equal(new Set(p.board).size, boardSize, `day ${day} slot ${i}: duplicate flag`);
        assert.ok(p.board.includes(p.answer), `day ${day} slot ${i}: answer off board`);
        assert.equal(p.sharers.length, boardSize - 1, `day ${day} slot ${i}: sharer count`);
        assert.ok(!p.sharers.includes(p.answer), `day ${day} slot ${i}: answer is a sharer`);
        assert.equal(p.board[p.answerIndex], p.answer, `day ${day} slot ${i}: bad answerIndex`);

        // The hard failure: an ambiguous puzzle anywhere in the range.
        const conflicts = findConflicts(world.battery, p.board, p.answer);
        assert.deepEqual(
          conflicts,
          [],
          `day ${day} slot ${i} (${p.property}): ambiguous — ${conflicts.join(', ')}`,
        );
      }
    }
  });

  test(`${mode}: sharers really have the property and the answer really lacks it`, () => {
    for (let day = 0; day <= DAYS; day++) {
      for (const p of buildRound(world, day, mode)) {
        const members = world.members.get(p.property);
        const lacks = world.lackers.get(p.property);
        for (const id of p.sharers) assert.ok(members.includes(id), `${id} lacks ${p.property}`);
        assert.ok(lacks.includes(p.answer), `${p.answer} is not a clean non-member of ${p.property}`);
      }
    }
  });

  test(`${mode}: the same day generates an identical round twice`, () => {
    for (const day of [0, 1, 42, 142, 365, DAYS]) {
      assert.deepEqual(buildRound(world, day, mode), buildRound(world, day, mode));
    }
  });

  test(`${mode}: no board is unfair to read`, () => {
    for (let day = 0; day <= DAYS; day++) {
      for (const p of buildRound(world, day, mode)) {
        assert.ok(
          !looksUnfair(world, p.board, p.property),
          `day ${day}: unfair board ${p.board.join(',')} for ${p.property}`,
        );
      }
    }
  });

  test(`${mode}: no board repeats within any 60-day window`, () => {
    const seen = new Map(); // board key → day it last appeared
    for (let day = 0; day <= DAYS; day++) {
      for (const p of buildRound(world, day, mode)) {
        const key = [...p.board].sort().join(',');
        const last = seen.get(key);
        assert.ok(
          last === undefined || day - last > 60,
          `board ${key} repeated on days ${last} and ${day}`,
        );
        seen.set(key, day);
      }
    }
  });

  test(`${mode}: a round never shows the same board twice`, () => {
    for (let day = 0; day <= DAYS; day++) {
      const keys = buildRound(world, day, mode).map((p) => [...p.board].sort().join(','));
      assert.equal(new Set(keys).size, keys.length, `day ${day} repeats a board within the round`);
    }
  });

  test(`${mode}: the answer position is roughly uniform`, () => {
    const counts = new Array(boardSize).fill(0);
    for (let day = 0; day <= DAYS; day++) {
      for (const p of buildRound(world, day, mode)) counts[p.answerIndex]++;
    }
    const total = counts.reduce((a, b) => a + b, 0);
    const expected = total / boardSize;
    for (const [i, n] of counts.entries()) {
      assert.ok(
        Math.abs(n - expected) < expected * 0.25,
        `position ${i}: ${n} of ${total}, expected about ${Math.round(expected)}`,
      );
    }
  });

  test(`${mode}: the answer is not stuck in one slot on consecutive days`, () => {
    let sameAsYesterday = 0;
    let previous = buildRound(world, 0, mode).map((p) => p.answerIndex);
    for (let day = 1; day <= 200; day++) {
      const current = buildRound(world, day, mode).map((p) => p.answerIndex);
      for (const [i, v] of current.entries()) if (v === previous[i]) sameAsYesterday++;
      previous = current;
    }
    // Chance alone gives 1000/boardSize; near 1000 would mean it is stuck.
    assert.ok(sameAsYesterday < 1000 / boardSize + 120, `too sticky: ${sameAsYesterday}`);
  });

  test(`${mode}: every slot honours the tier curve`, () => {
    const wanted = resolvedTiers(mode);
    for (let day = 0; day <= DAYS; day++) {
      const round = buildRound(world, day, mode);
      for (const [i, p] of round.entries()) {
        assert.ok(allowedTiers.includes(p.tier), `day ${day} slot ${i}: ${p.tier} not allowed`);
        assert.equal(p.tier, wanted[i], `day ${day} slot ${i}: wanted ${wanted[i]}, got ${p.tier}`);
      }
    }
  });

  test(`${mode}: rotation spreads the target properties evenly`, () => {
    const used = new Map();
    for (let day = 0; day <= DAYS; day++) {
      for (const p of buildRound(world, day, mode)) used.set(p.property, (used.get(p.property) ?? 0) + 1);
    }
    assert.ok(used.size >= 12, `only ${used.size} distinct target properties`);
    // Rotation, not random choice: the rarest property must not be starved.
    const counts = [...used.values()];
    assert.ok(
      Math.min(...counts) * 6 >= Math.max(...counts),
      `uneven property use: ${[...used.entries()].map(([p, n]) => `${p}=${n}`).join(' ')}`,
    );
  });
}

test('easy mode resolves its spike slot to medium; hard mode keeps it hard', () => {
  assert.deepEqual(resolvedTiers('easy'), ['easy', 'medium', 'medium', 'medium', 'medium']);
  assert.deepEqual(resolvedTiers('hard'), ['easy', 'medium', 'medium', 'medium', 'hard']);
});

test('easy and hard modes give different boards for the same day', () => {
  const easy = buildRound(world, 142, 'easy');
  const hard = buildRound(world, 142, 'hard');
  assert.notDeepEqual(
    easy.map((p) => p.board),
    hard.map((p) => p.board),
  );
});

test('buildRound rejects an unknown mode', () => {
  assert.throws(() => buildRound(world, 1, 'nightmare'), /unknown mode/);
});

// --- the shipped pools ------------------------------------------------------

test('every pooled board is unambiguous and fair', () => {
  for (const [size, byProp] of Object.entries(puzzles)) {
    for (const [prop, pool] of Object.entries(byProp)) {
      assert.ok(pool.length >= MIN_POOL, `${size}/${prop}: pool of ${pool.length}`);
      for (const board of pool) {
        assert.equal(board.length, Number(size), `${size}/${prop}: wrong board size`);
        const answer = board[board.length - 1];
        assert.deepEqual(
          findConflicts(world.battery, board, answer),
          [],
          `${size}/${prop}: ambiguous ${board.join(',')}`,
        );
        assert.ok(!looksUnfair(world, board, prop), `${size}/${prop}: unfair ${board.join(',')}`);
      }
    }
  }
});

test('pools contain no duplicate boards', () => {
  for (const [size, byProp] of Object.entries(puzzles)) {
    for (const [prop, pool] of Object.entries(byProp)) {
      const keys = pool.map((b) => [...b].sort().join(','));
      assert.equal(new Set(keys).size, keys.length, `${size}/${prop} has duplicates`);
    }
  }
});

test('every tier has a usable property at both board sizes', () => {
  for (const size of ['4', '6']) {
    const byTier = {};
    for (const p of Object.keys(puzzles[size])) (byTier[properties.meta[p].tier] ??= []).push(p);
    for (const tier of ['easy', 'medium', 'hard']) {
      assert.ok(byTier[tier]?.length > 0, `board ${size}: no usable ${tier} property`);
    }
  }
});

// --- the fast rule path -----------------------------------------------------

test('the fast rule path agrees with findConflicts', () => {
  // searchValidBoards uses a derived shortcut instead of running the full
  // checker per candidate. If the two ever disagree the pool silently fills
  // with ambiguous boards, so this is the test that keeps them in step.
  for (const boardSize of [4, 6]) {
    for (const prop of world.battery.names) {
      const boards = searchValidBoards(world, prop, boardSize, { budget: 400, target: 40 });
      for (const board of boards) {
        const answer = board[board.length - 1];
        assert.deepEqual(
          findConflicts(world.battery, board, answer),
          [],
          `${prop}/${boardSize}: fast path accepted an ambiguous board ${board.join(',')}`,
        );
      }
    }
  }
});

test('searchValidBoards finds nothing when the battery forbids everything', () => {
  // Every country carries `always`, so no board can isolate anyone by it, but
  // `solo` is held by exactly one flag which can never be the sharer set's odd
  // one out — the search must come back empty rather than loop.
  const meta = {
    target: { kind: 'visual', tier: 'easy' },
    solo: { kind: 'visual', tier: 'easy' },
  };
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const countriesIn = Object.fromEntries(
    ids.map((id) => [id, { visual: id === 'a' ? ['target', 'solo'] : ['target'], factual: [] }]),
  );
  countriesIn.g = { visual: [], factual: [] };
  countriesIn.h = { visual: [], factual: [] };
  const tiny = buildWorld(
    ids.map((id) => ({ id, name: id, region: 'Europe', flagFile: `${id}.svg` })),
    { meta, countries: countriesIn, unsure: {}, similar: { nearIdentical: [], families: {} } },
  );
  const found = searchValidBoards(tiny, 'solo', 4, { budget: 50, target: 5 });
  assert.deepEqual(found, []);
});

// --- the look-alike guard ---------------------------------------------------

test('looksUnfair catches near-identical pairs', () => {
  assert.ok(looksUnfair(world, ['mc', 'id', 'jp', 'br']));
  assert.ok(looksUnfair(world, ['ro', 'td', 'jp', 'br']));
  assert.ok(looksUnfair(world, ['au', 'nz', 'jp', 'br']));
  assert.ok(looksUnfair(world, ['ps', 'jo', 'jp', 'br']));
  assert.ok(!looksUnfair(world, ['mc', 'jp', 'br', 'ke']));
});

test('looksUnfair catches three flags from one layout family', () => {
  assert.ok(looksUnfair(world, ['de', 'bg', 'ee', 'jp']));
  assert.ok(!looksUnfair(world, ['de', 'bg', 'jp', 'ke']));
});

test('the layout guard stands down for the property that restates it', () => {
  // A triband_horizontal puzzle must be allowed to show horizontal tribands;
  // refusing them made the property ungeneratable.
  assert.ok(looksUnfair(world, ['de', 'bg', 'ee', 'jp'], 'crescent'));
  assert.ok(!looksUnfair(world, ['de', 'bg', 'ee', 'jp'], 'triband_horizontal'));
});

test('the guard never stands down for the Arab-band family', () => {
  // No property restates it, so three of them are always unreadable.
  assert.ok(looksUnfair(world, ['jo', 'kw', 'sd', 'jp'], 'contains_animal'));
});

// --- reveal data ------------------------------------------------------------

test('supporting properties exclude the target and each isolate the answer', () => {
  for (let day = 0; day <= 120; day++) {
    for (const p of buildRound(world, day, 'easy')) {
      assert.ok(!p.supporting.includes(p.property));
      for (const prop of p.supporting) {
        const havers = p.board.filter((id) => world.battery.has.get(prop).has(id));
        const lackers = p.board.filter(
          (id) => !world.battery.has.get(prop).has(id) && !world.battery.maybe.get(prop).has(id),
        );
        const isolatesAnswer =
          (havers.length === 1 && havers[0] === p.answer) ||
          (lackers.length === 1 && lackers[0] === p.answer);
        assert.ok(isolatesAnswer, `${prop} does not isolate the answer on day ${day}`);
      }
    }
  }
});

test('buildWorld without a pool refuses to generate', () => {
  const bare = buildWorld(countries, properties);
  assert.throws(
    () => buildRound(bare, 1, 'easy'),
    /without a puzzle pool/,
  );
  assert.ok(bare.battery instanceof Object);
  assert.equal(buildBattery(properties).names.length, world.battery.names.length);
});
