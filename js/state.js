// Persistence and streak logic.
//
// The streak core is pure: it takes a streak object and a puzzle number and
// returns a new one. Nothing in here reads the clock or localStorage except the
// thin IO shell at the bottom, which is wrapped so that a corrupt blob resets
// the save rather than white-screening the game.

export const STORAGE_KEY = 'vext.v1.state';
export const VERSION = 1;

/** Puzzles between streak-freeze grants. At most one is ever held. */
export const FREEZE_INTERVAL = 7;

/** Per-puzzle results. */
export const RESULT = Object.freeze({
  FIRST_TRY: 1,
  SECOND_TRY: 2,
  HINTED: 0,
  FAILED: -1,
});

export function defaultState() {
  return {
    version: VERSION,
    settings: { mode: 'easy', colourblind: false, reducedMotion: false },
    streak: {
      current: 0,
      max: 0,
      lastCompletedPuzzleNo: null,
      freezesAvailable: 1,
      freezeLastGrantedPuzzleNo: 0,
    },
    history: [],
    missLog: {},
    inProgress: null,
  };
}

// --- streak -----------------------------------------------------------------

/**
 * Advance the streak for a completed round. Pure.
 *
 * | condition                          | action                              |
 * |------------------------------------|-------------------------------------|
 * | last === null                      | first ever play, streak = 1         |
 * | today === last                      | already played, nothing changes     |
 * | today < last                        | clock went backwards, do nothing    |
 * | today === last + 1                  | increment                           |
 * | today === last + 2, freeze held     | consume freeze, increment           |
 * | otherwise                           | reset to 1                          |
 *
 * The freeze covers exactly one missed day. The spec's summary table says
 * "today > last + 1" but its note says "covers exactly one missed day, not a
 * multi-day gap" — the note is the specific claim, so a two-day absence resets
 * even with a freeze in hand.
 *
 * @returns {{streak: object, alreadyPlayed: boolean, freezeUsed: boolean,
 *            reset: boolean, freezeGranted: boolean, wentBackwards: boolean}}
 */
export function updateStreak(streak, puzzleNo) {
  const next = { ...streak };
  const last = next.lastCompletedPuzzleNo;
  const out = {
    alreadyPlayed: false,
    freezeUsed: false,
    reset: false,
    freezeGranted: false,
    wentBackwards: false,
  };

  if (last !== null && puzzleNo === last) return { streak: next, ...out, alreadyPlayed: true };
  if (last !== null && puzzleNo < last) return { streak: next, ...out, wentBackwards: true };

  if (last === null) {
    next.current = 1;
  } else if (puzzleNo === last + 1) {
    next.current += 1;
  } else if (puzzleNo === last + 2 && next.freezesAvailable > 0) {
    next.freezesAvailable -= 1;
    next.current += 1;
    out.freezeUsed = true;
  } else {
    next.current = 1;
    out.reset = true;
  }

  next.lastCompletedPuzzleNo = puzzleNo;
  next.max = Math.max(next.max ?? 0, next.current);

  // Grant after the update, so the freeze earned today cannot also rescue today.
  if (next.freezesAvailable < 1 && puzzleNo - next.freezeLastGrantedPuzzleNo >= FREEZE_INTERVAL) {
    next.freezesAvailable = 1;
    next.freezeLastGrantedPuzzleNo = puzzleNo;
    out.freezeGranted = true;
  }

  return { streak: next, ...out };
}

// --- rounds -----------------------------------------------------------------

/**
 * Fold a finished round into the state. Pure — returns a new object.
 *
 * `misses` is the list of country ids she tapped wrongly, collected from day
 * one even though spaced repetition is phase 2. Data you did not collect is
 * data you cannot use later.
 */
export function recordRound(state, { puzzleNo, mode, results, misses = [], completedAt = null }) {
  const played = state.history.some((h) => h.puzzleNo === puzzleNo && h.mode === mode);
  const { streak, ...events } = updateStreak(state.streak, puzzleNo);

  const missLog = { ...state.missLog };
  if (!played) {
    for (const id of misses) {
      const seen = missLog[id] ? [...missLog[id]] : [];
      if (!seen.includes(puzzleNo)) seen.push(puzzleNo);
      missLog[id] = seen;
    }
  }

  return {
    state: {
      ...state,
      streak,
      history: played ? state.history : [...state.history, { puzzleNo, mode, results, completedAt }],
      missLog,
      inProgress: null,
    },
    events,
  };
}

/** The round in progress, if it is today's and matches the current mode. */
export function resumable(state, puzzleNo) {
  const p = state.inProgress;
  if (!p || p.puzzleNo !== puzzleNo) return null;
  if (p.mode && p.mode !== state.settings.mode) return null;
  return p;
}

/** Has today's round already been finished in the current mode? */
export function completedToday(state, puzzleNo) {
  return state.history.some(
    (h) => h.puzzleNo === puzzleNo && h.mode === state.settings.mode,
  );
}

/**
 * Puzzles solved. A hinted puzzle (0) still counts as solved — only FAILED
 * does not. The share grid is what distinguishes how it was solved.
 */
export function roundScore(results) {
  return results.filter((r) => r !== RESULT.FAILED).length;
}

/**
 * Flags she has learnt: seen at least once, and not missed on the most recent
 * appearance. Takes the appearance list rather than recomputing rounds, so it
 * stays pure and cheap to test.
 *
 * @param {Array<{puzzleNo: number, flags: string[]}>} appearances
 */
export function masteredFlags(missLog, appearances) {
  const lastSeen = new Map();
  for (const { puzzleNo, flags } of appearances) {
    for (const id of flags) lastSeen.set(id, Math.max(lastSeen.get(id) ?? -Infinity, puzzleNo));
  }
  const mastered = [];
  for (const [id, seenOn] of lastSeen) {
    const missedOn = missLog[id] ?? [];
    if (!missedOn.some((n) => n >= seenOn)) mastered.push(id);
  }
  return mastered.sort();
}

// --- migration and IO -------------------------------------------------------

/**
 * Bring a loaded blob up to the current shape. Anything unrecognised resets
 * cleanly rather than throwing — losing a streak is bad, a white screen is
 * worse.
 */
export function migrate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaultState();
  if (raw.version !== VERSION) return defaultState();

  const base = defaultState();
  const streak = raw.streak && typeof raw.streak === 'object' ? raw.streak : base.streak;
  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : base.settings;

  return {
    version: VERSION,
    settings: {
      mode: settings.mode === 'hard' ? 'hard' : 'easy',
      colourblind: settings.colourblind === true,
      reducedMotion: settings.reducedMotion === true,
    },
    streak: {
      current: Number.isFinite(streak.current) ? streak.current : 0,
      max: Number.isFinite(streak.max) ? streak.max : 0,
      lastCompletedPuzzleNo: Number.isFinite(streak.lastCompletedPuzzleNo)
        ? streak.lastCompletedPuzzleNo
        : null,
      freezesAvailable: Number.isFinite(streak.freezesAvailable)
        ? Math.min(1, Math.max(0, streak.freezesAvailable))
        : 1,
      freezeLastGrantedPuzzleNo: Number.isFinite(streak.freezeLastGrantedPuzzleNo)
        ? streak.freezeLastGrantedPuzzleNo
        : 0,
    },
    history: Array.isArray(raw.history)
      ? raw.history.filter((h) => h && Number.isFinite(h.puzzleNo) && Array.isArray(h.results))
      : [],
    missLog: raw.missLog && typeof raw.missLog === 'object' && !Array.isArray(raw.missLog)
      ? raw.missLog
      : {},
    inProgress:
      raw.inProgress && Number.isFinite(raw.inProgress.puzzleNo) ? raw.inProgress : null,
  };
}

/** Read the save. Never throws; a corrupt blob yields a fresh state. */
export function loadState(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return migrate(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

/** Write the save. Never throws; a full or blocked store is not fatal. */
export function saveState(state, storage = globalThis.localStorage) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
