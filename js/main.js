// Bootstrap and round orchestration. The only module that touches the clock,
// the network, or localStorage.

import { buildWorld } from './generate.js';
import { buildRound, puzzleNumber, nextRoundAt, MODES, APP_NAME } from './round.js';
import {
  loadState,
  saveState,
  recordRound,
  resumable,
  completedToday,
  roundScore,
  masteredFlags,
  RESULT,
} from './state.js';
import { shareText, shareResult } from './share.js';
import { renderBoard, markTile, lockBoard, preloadFlags } from './ui/board.js';
import { hintFor, showHint } from './ui/hints.js';
import { renderReview } from './ui/results.js';

const el = (id) => document.getElementById(id);
const ui = {
  loading: el('loading'),
  play: el('play'),
  review: el('review'),
  board: el('board'),
  hint: el('hint'),
  progress: el('progress'),
  puzzleNo: el('puzzle-no'),
  streak: el('streak'),
  revealCategory: el('reveal-category'),
  reviewHeading: el('review-heading'),
  reviewScore: el('review-score'),
  reviewList: el('review-list'),
  streakNote: el('streak-note'),
  share: el('share'),
  shareStatus: el('share-status'),
  countdown: el('countdown'),
  settings: el('settings'),
  settingsToggle: el('settings-toggle'),
  colourblind: el('opt-colourblind'),
  reducedMotion: el('opt-reduced-motion'),
  mastery: el('mastery'),
};

let world;
let state;
let today;
let round;
/** Per-puzzle: index, results so far, wrong picks, and whether a hint was used. */
let progress;
let countdownTimer;

// --- boot -------------------------------------------------------------------

async function boot() {
  try {
    const [countries, properties, puzzles] = await Promise.all(
      ['data/countries.json', 'data/properties.json', 'data/puzzles.json'].map(loadJson),
    );
    world = buildWorld(countries, properties, puzzles);
  } catch (err) {
    fail(`Could not load the puzzle data. ${err.message}`);
    return;
  }

  state = loadState();
  today = puzzleNumber(new Date());
  applySettings();
  wireControls();
  ui.loading.hidden = true;
  start();
}

async function loadJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

function fail(message) {
  ui.loading.hidden = true;
  const box = document.createElement('p');
  box.className = 'error';
  box.textContent = message;
  el('main').append(box);
}

// --- settings ---------------------------------------------------------------

function applySettings() {
  const { mode, colourblind, reducedMotion } = state.settings;
  document.documentElement.classList.toggle('colourblind', colourblind);
  document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  ui.colourblind.checked = colourblind;
  ui.reducedMotion.checked = reducedMotion;
  for (const radio of document.querySelectorAll('input[name="mode"]')) {
    radio.checked = radio.value === mode;
  }
}

function wireControls() {
  ui.settingsToggle.addEventListener('click', () => {
    const open = ui.settings.hidden;
    ui.settings.hidden = !open;
    ui.settingsToggle.setAttribute('aria-expanded', String(open));
    if (open) showMastery();
  });

  for (const radio of document.querySelectorAll('input[name="mode"]')) {
    radio.addEventListener('change', () => {
      if (!radio.checked || radio.value === state.settings.mode) return;
      state = { ...state, settings: { ...state.settings, mode: radio.value }, inProgress: null };
      saveState(state);
      applySettings();
      start(); // Switching mid-round restarts the puzzle she is on.
    });
  }

  ui.colourblind.addEventListener('change', () => setDisplayOption('colourblind', ui.colourblind.checked));
  ui.reducedMotion.addEventListener('change', () =>
    setDisplayOption('reducedMotion', ui.reducedMotion.checked),
  );

  ui.revealCategory.addEventListener('click', useReveal);
  ui.share.addEventListener('click', doShare);
}

function setDisplayOption(key, value) {
  state = { ...state, settings: { ...state.settings, [key]: value } };
  saveState(state);
  applySettings();
}

// --- round flow -------------------------------------------------------------

function start() {
  const mode = state.settings.mode;
  ui.puzzleNo.textContent = `#${today}`;
  showStreak();

  try {
    round = buildRound(world, today, mode);
  } catch (err) {
    fail(`Could not build today's round. ${err.message}`);
    return;
  }

  // Already finished today: show the results straight away, never a blank board.
  if (completedToday(state, today)) {
    const entry = [...state.history].reverse().find((h) => h.puzzleNo === today && h.mode === mode);
    finish(entry.results, { replay: true });
    return;
  }

  const saved = resumable(state, today);
  progress = saved?.progress ?? { index: 0, results: [], misses: [], wrongThisPuzzle: 0, hinted: false };
  ui.review.hidden = true;
  ui.play.hidden = false;
  showPuzzle();
}

function showPuzzle() {
  const puzzle = round[progress.index];
  const { tries } = MODES[state.settings.mode];

  renderProgress();
  renderBoard({ container: ui.board, puzzle, onPick: pick });
  showHint(ui.hint, '');
  progress.wrongThisPuzzle = 0;
  progress.hinted = false;

  // Hard mode has no second guess, so it offers a category reveal instead.
  ui.revealCategory.hidden = tries !== 1;

  const next = round[progress.index + 1];
  if (next) preloadFlags(next.board);
  persist();
}

function renderProgress() {
  ui.progress.replaceChildren();
  round.forEach((_, i) => {
    const li = document.createElement('li');
    if (i < progress.results.length) li.dataset.result = String(progress.results[i]);
    if (i === progress.index) li.dataset.current = 'true';
    ui.progress.append(li);
  });
}

function pick(id, index) {
  const puzzle = round[progress.index];
  const { tries } = MODES[state.settings.mode];
  const correct = id === puzzle.answer;

  if (correct) {
    markTile(ui.board, index, 'correct');
    const result = progress.hinted
      ? RESULT.HINTED
      : progress.wrongThisPuzzle === 0
        ? RESULT.FIRST_TRY
        : RESULT.SECOND_TRY;
    settle(result);
    return;
  }

  progress.misses.push(id);
  progress.wrongThisPuzzle += 1;

  if (progress.wrongThisPuzzle < tries) {
    // Grey it out but leave it visible — seeing the eliminated option is part
    // of the reasoning.
    markTile(ui.board, index, 'eliminated');
    // Easy mode's hint comes free with the wrong tap, so it does NOT count as
    // a hint used — otherwise a second-try win would score 0 and the result
    // "2" could never happen. Only the hard-mode reveal is a deliberate spend.
    showHint(ui.hint, hintFor(puzzle));
    persist();
    return;
  }

  markTile(ui.board, index, 'wrong');
  markTile(ui.board, puzzle.board.indexOf(puzzle.answer), 'correct');
  settle(RESULT.FAILED);
}

function useReveal() {
  const puzzle = round[progress.index];
  progress.hinted = true;
  ui.revealCategory.hidden = true;
  showHint(ui.hint, hintFor(puzzle));
  persist();
}

function settle(result) {
  lockBoard(ui.board);
  ui.revealCategory.hidden = true;
  progress.results.push(result);
  renderProgress();

  const done = progress.results.length >= round.length;
  const delay = state.settings.reducedMotion ? 0 : 650;
  setTimeout(() => {
    if (done) {
      finish(progress.results);
    } else {
      progress.index += 1;
      showPuzzle();
    }
  }, delay);
}

function persist() {
  state = {
    ...state,
    inProgress: { puzzleNo: today, mode: state.settings.mode, index: progress.index, progress },
  };
  saveState(state);
}

// --- finish -----------------------------------------------------------------

function finish(results, { replay = false } = {}) {
  ui.play.hidden = true;
  ui.review.hidden = false;

  let events = {};
  if (!replay) {
    const recorded = recordRound(state, {
      puzzleNo: today,
      mode: state.settings.mode,
      results,
      misses: progress.misses,
      completedAt: new Date().toISOString(),
    });
    state = recorded.state;
    events = recorded.events;
    saveState(state);
  }

  ui.reviewHeading.textContent = replay ? "Today's round" : 'Round complete';
  ui.reviewScore.textContent = `${roundScore(results)} of ${results.length}`;
  ui.streakNote.textContent = streakNote(events);
  showStreak();
  renderReview(ui.reviewList, round, results, world);
  ui.shareStatus.textContent = '';
  ui.share.dataset.text = shareText({
    puzzleNo: today,
    mode: state.settings.mode,
    results,
    streak: state.streak.current,
    colourblind: state.settings.colourblind,
    dark: prefersDark(),
  });
  startCountdown();
}

function streakNote(events) {
  if (events.freezeUsed) return `Streak freeze used — you kept your ${state.streak.current}-day run.`;
  if (events.reset) return 'Streak restarted.';
  if (events.freezeGranted) return `Streak ${state.streak.current}. You have a streak freeze in hand.`;
  if (state.streak.current > 0) return `Streak ${state.streak.current}. Best ${state.streak.max}.`;
  return '';
}

function showStreak() {
  const { current } = state.streak;
  ui.streak.hidden = current <= 0;
  ui.streak.textContent = `🔥${current}`;
}

function showMastery() {
  const appearances = state.history.map((h) => ({
    puzzleNo: h.puzzleNo,
    flags: safeRound(h.puzzleNo, h.mode).flatMap((p) => p.board),
  }));
  const count = masteredFlags(state.missLog, appearances).length;
  ui.mastery.textContent = count
    ? `Flags mastered: ${count} of ${world.ids.length}`
    : 'Flags mastered: none yet.';
}

/** Rounds are a pure function of the day, so history can be replayed exactly. */
function safeRound(puzzleNo, mode) {
  try {
    return buildRound(world, puzzleNo, mode ?? 'easy');
  } catch {
    return [];
  }
}

async function doShare() {
  const outcome = await shareResult(ui.share.dataset.text);
  ui.shareStatus.textContent =
    outcome === 'copied' ? 'Copied.' : outcome === 'shared' ? 'Shared.' : 'Could not copy.';
}

function prefersDark() {
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

function startCountdown() {
  clearInterval(countdownTimer);
  const tick = () => {
    const now = new Date();
    const ms = nextRoundAt(now) - now;
    if (ms <= 0) {
      clearInterval(countdownTimer);
      ui.countdown.textContent = `A new ${APP_NAME} is ready. Reload to play it.`;
      return;
    }
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    ui.countdown.textContent = `Next round in ${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

boot();
