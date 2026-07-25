import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultState,
  updateStreak,
  recordRound,
  migrate,
  loadState,
  saveState,
  resumable,
  completedToday,
  roundScore,
  masteredFlags,
  STORAGE_KEY,
  VERSION,
  FREEZE_INTERVAL,
  RESULT,
} from '../js/state.js';

const streakOf = (over) => ({ ...defaultState().streak, ...over });

/** A localStorage stand-in, optionally rigged to fail. */
function fakeStorage(initial = {}, { throwOnGet = false, throwOnSet = false } = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) {
      if (throwOnGet) throw new Error('blocked');
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      if (throwOnSet) throw new Error('quota');
      map.set(k, v);
    },
    dump: () => Object.fromEntries(map),
  };
}

// --- every streak branch ----------------------------------------------------

test('first ever play sets the streak to 1', () => {
  const { streak, reset } = updateStreak(streakOf({ lastCompletedPuzzleNo: null }), 42);
  assert.equal(streak.current, 1);
  assert.equal(streak.max, 1);
  assert.equal(streak.lastCompletedPuzzleNo, 42);
  assert.equal(reset, false);
});

test('playing the next day increments', () => {
  const { streak, freezeUsed, reset } = updateStreak(
    streakOf({ current: 4, max: 9, lastCompletedPuzzleNo: 10 }),
    11,
  );
  assert.equal(streak.current, 5);
  assert.equal(streak.max, 9);
  assert.equal(freezeUsed, false);
  assert.equal(reset, false);
});

test('a new best raises max', () => {
  const { streak } = updateStreak(streakOf({ current: 9, max: 9, lastCompletedPuzzleNo: 10 }), 11);
  assert.equal(streak.max, 10);
});

test('replaying the same day changes nothing', () => {
  const before = streakOf({ current: 4, max: 9, lastCompletedPuzzleNo: 10 });
  const { streak, alreadyPlayed } = updateStreak(before, 10);
  assert.equal(alreadyPlayed, true);
  assert.deepEqual(streak, before);
});

test('a backwards clock does nothing and does not crash', () => {
  const before = streakOf({ current: 4, max: 9, lastCompletedPuzzleNo: 10 });
  const { streak, wentBackwards, reset } = updateStreak(before, 3);
  assert.equal(wentBackwards, true);
  assert.equal(reset, false);
  assert.deepEqual(streak, before);
});

test('one missed day with a freeze in hand consumes it and increments', () => {
  const { streak, freezeUsed, reset } = updateStreak(
    streakOf({ current: 18, max: 18, lastCompletedPuzzleNo: 10, freezesAvailable: 1, freezeLastGrantedPuzzleNo: 10 }),
    12,
  );
  assert.equal(freezeUsed, true);
  assert.equal(reset, false);
  assert.equal(streak.current, 19);
  assert.equal(streak.freezesAvailable, 0);
});

test('one missed day with no freeze resets to 1', () => {
  const { streak, freezeUsed, reset } = updateStreak(
    streakOf({ current: 18, lastCompletedPuzzleNo: 10, freezesAvailable: 0, freezeLastGrantedPuzzleNo: 10 }),
    12,
  );
  assert.equal(freezeUsed, false);
  assert.equal(reset, true);
  assert.equal(streak.current, 1);
});

test('a freeze covers one missed day, not a multi-day gap', () => {
  const { streak, freezeUsed, reset } = updateStreak(
    streakOf({ current: 18, lastCompletedPuzzleNo: 10, freezesAvailable: 1, freezeLastGrantedPuzzleNo: 10 }),
    13,
  );
  assert.equal(freezeUsed, false, 'a two-day absence must not be rescued');
  assert.equal(reset, true);
  assert.equal(streak.current, 1);
  assert.equal(streak.freezesAvailable, 1, 'and the freeze is still in hand');
});

// --- freeze grants ----------------------------------------------------------

test('a freeze is granted every 7 puzzles', () => {
  const { streak, freezeGranted } = updateStreak(
    streakOf({ current: 6, lastCompletedPuzzleNo: 6, freezesAvailable: 0, freezeLastGrantedPuzzleNo: 0 }),
    7,
  );
  assert.equal(freezeGranted, true);
  assert.equal(streak.freezesAvailable, 1);
  assert.equal(streak.freezeLastGrantedPuzzleNo, 7);
});

test('no second freeze before the interval is up', () => {
  const { streak, freezeGranted } = updateStreak(
    streakOf({ current: 3, lastCompletedPuzzleNo: 9, freezesAvailable: 0, freezeLastGrantedPuzzleNo: 7 }),
    10,
  );
  assert.equal(freezeGranted, false);
  assert.equal(streak.freezesAvailable, 0);
});

test('holdings are capped at one', () => {
  const { streak, freezeGranted } = updateStreak(
    streakOf({ current: 30, lastCompletedPuzzleNo: 40, freezesAvailable: 1, freezeLastGrantedPuzzleNo: 0 }),
    41,
  );
  assert.equal(freezeGranted, false);
  assert.equal(streak.freezesAvailable, 1);
});

test('a freeze spent today cannot also be earned back to rescue today', () => {
  // Gap of one day, freeze in hand, and 7+ puzzles since the last grant.
  const { streak, freezeUsed, freezeGranted } = updateStreak(
    streakOf({ current: 20, lastCompletedPuzzleNo: 10, freezesAvailable: 1, freezeLastGrantedPuzzleNo: 0 }),
    12,
  );
  assert.equal(freezeUsed, true);
  assert.equal(freezeGranted, true);
  assert.equal(streak.freezesAvailable, 1, 'spent, then re-granted — never two at once');
});

test('a long unbroken run keeps exactly one freeze in hand', () => {
  let streak = streakOf({});
  for (let day = 0; day < 40; day++) streak = updateStreak(streak, day).streak;
  assert.equal(streak.current, 40);
  assert.equal(streak.max, 40);
  assert.ok(streak.freezesAvailable <= 1);
});

// --- recordRound ------------------------------------------------------------

test('recordRound appends history, advances the streak and clears inProgress', () => {
  const start = { ...defaultState(), inProgress: { puzzleNo: 5, index: 2, picks: [] } };
  const { state, events } = recordRound(start, {
    puzzleNo: 5,
    mode: 'easy',
    results: [1, 2, 1, 0, -1],
    misses: ['jp', 'ke'],
    completedAt: '2026-01-06T20:00:00.000Z',
  });

  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].puzzleNo, 5);
  assert.equal(state.inProgress, null);
  assert.equal(state.streak.current, 1);
  assert.deepEqual(state.missLog, { jp: [5], ke: [5] });
  assert.equal(events.alreadyPlayed, false);
});

test('recordRound does not double-count a replayed day', () => {
  let state = defaultState();
  ({ state } = recordRound(state, { puzzleNo: 5, mode: 'easy', results: [1, 1, 1, 1, 1], misses: ['jp'] }));
  const { state: again, events } = recordRound(state, {
    puzzleNo: 5,
    mode: 'easy',
    results: [1, 1, 1, 1, 1],
    misses: ['ke'],
  });
  assert.equal(again.history.length, 1);
  assert.equal(events.alreadyPlayed, true);
  assert.deepEqual(again.missLog, { jp: [5] }, 'no misses logged twice');
});

test('recordRound never leaves the same miss twice in the log', () => {
  let state = defaultState();
  ({ state } = recordRound(state, { puzzleNo: 1, mode: 'easy', results: [1], misses: ['jp'] }));
  ({ state } = recordRound(state, { puzzleNo: 2, mode: 'easy', results: [1], misses: ['jp'] }));
  assert.deepEqual(state.missLog.jp, [1, 2]);
});

test('recordRound leaves the original state untouched', () => {
  const start = defaultState();
  recordRound(start, { puzzleNo: 5, mode: 'easy', results: [1], misses: ['jp'] });
  assert.equal(start.history.length, 0);
  assert.deepEqual(start.missLog, {});
});

test('the two modes are recorded separately', () => {
  let state = defaultState();
  ({ state } = recordRound(state, { puzzleNo: 5, mode: 'easy', results: [1] }));
  ({ state } = recordRound(state, { puzzleNo: 5, mode: 'hard', results: [1] }));
  assert.equal(state.history.length, 2);
});

// --- helpers ----------------------------------------------------------------

test('roundScore counts every puzzle solved, hinted ones included', () => {
  assert.equal(roundScore([1, 2, 1, 0, -1]), 4, 'a hinted solve still counts');
  assert.equal(roundScore([-1, -1, -1, -1, -1]), 0);
  assert.equal(roundScore([1, 1, 1, 1, 1]), 5);
  assert.equal(roundScore([0, 0, 0, 0, 0]), 5);
});

test('completedToday is mode-aware', () => {
  const state = { ...defaultState(), history: [{ puzzleNo: 5, mode: 'easy', results: [1] }] };
  assert.ok(completedToday(state, 5));
  assert.ok(!completedToday(state, 6));
  assert.ok(!completedToday({ ...state, settings: { ...state.settings, mode: 'hard' } }, 5));
});

test('resumable only returns a matching day and mode', () => {
  const state = { ...defaultState(), inProgress: { puzzleNo: 5, mode: 'easy', index: 2, picks: [] } };
  assert.ok(resumable(state, 5));
  assert.equal(resumable(state, 6), null);
  assert.equal(resumable({ ...state, settings: { ...state.settings, mode: 'hard' } }, 5), null);
});

test('masteredFlags excludes anything missed on its latest appearance', () => {
  const appearances = [
    { puzzleNo: 1, flags: ['jp', 'ke', 'br'] },
    { puzzleNo: 9, flags: ['jp'] },
  ];
  // jp missed on day 1 but seen again on day 9 without a miss → mastered.
  // ke missed on its only appearance → not mastered.
  assert.deepEqual(masteredFlags({ jp: [1], ke: [1] }, appearances), ['br', 'jp']);
});

test('masteredFlags counts a flag never missed at all', () => {
  assert.deepEqual(masteredFlags({}, [{ puzzleNo: 3, flags: ['jp'] }]), ['jp']);
});

// --- migration and corruption ----------------------------------------------

test('an unknown version resets cleanly instead of throwing', () => {
  assert.deepEqual(migrate({ version: 99, streak: { current: 40 } }), defaultState());
  assert.deepEqual(migrate({ streak: { current: 40 } }), defaultState());
});

test('migrate survives junk of every shape', () => {
  for (const junk of [null, undefined, 42, 'nope', [], [1, 2, 3], {}, { version: null }]) {
    const out = migrate(junk);
    assert.equal(out.version, VERSION);
    assert.ok(Array.isArray(out.history));
  }
});

test('migrate repairs a partly-broken save without losing the streak', () => {
  const out = migrate({
    version: VERSION,
    settings: { mode: 'hard', colourblind: 'yes' },
    streak: { current: 12, max: 'lots', lastCompletedPuzzleNo: 40, freezesAvailable: 7 },
    history: [{ puzzleNo: 1, results: [1] }, null, { nonsense: true }],
    missLog: null,
    inProgress: { nothing: true },
  });

  assert.equal(out.settings.mode, 'hard');
  assert.equal(out.settings.colourblind, false, 'a non-boolean is not truthy-coerced');
  assert.equal(out.streak.current, 12, 'the streak she earned survives');
  assert.equal(out.streak.max, 0, 'but a nonsense max is reset');
  assert.equal(out.streak.freezesAvailable, 1, 'and holdings are clamped to the cap');
  assert.equal(out.history.length, 1, 'malformed history entries are dropped');
  assert.deepEqual(out.missLog, {});
  assert.equal(out.inProgress, null);
});

test('loadState recovers from a corrupt blob', () => {
  assert.deepEqual(loadState(fakeStorage({ [STORAGE_KEY]: '{not json' })), defaultState());
  assert.deepEqual(loadState(fakeStorage({ [STORAGE_KEY]: 'null' })), defaultState());
});

test('loadState survives storage being blocked entirely', () => {
  assert.deepEqual(loadState(fakeStorage({}, { throwOnGet: true })), defaultState());
  assert.deepEqual(loadState(undefined), defaultState());
});

test('a full or blocked store is reported, not thrown', () => {
  assert.equal(saveState(defaultState(), fakeStorage({}, { throwOnSet: true })), false);
  assert.equal(saveState(defaultState(), undefined), false);
});

test('a save round-trips', () => {
  const storage = fakeStorage();
  let state = defaultState();
  ({ state } = recordRound(state, { puzzleNo: 5, mode: 'easy', results: [1, 2, 0, 1, -1], misses: ['jp'] }));
  assert.equal(saveState(state, storage), true);
  assert.deepEqual(loadState(storage), state);
});

test('the storage key is versioned', () => {
  assert.match(STORAGE_KEY, /\.v\d+\./);
  assert.equal(FREEZE_INTERVAL, 7);
  assert.equal(RESULT.FIRST_TRY, 1);
});
