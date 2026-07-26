// The share string. Pure builder plus a thin copy/share shell.
//
// NEVER use flag emoji here. On Chrome for Windows 🇭🇺 renders as the letters
// "HU", which hands the answer to whoever has not played yet.

import { APP_NAME } from './round.js';
import { RESULT, roundScore } from './state.js';

/** Where the game lives. Change this and the deploy target together. */
export const GAME_URL = 'https://berlinisntdead-a11y.github.io/vext/';

/**
 * Squares per result. Two per row, so the grid stays narrow in a chat bubble.
 * The rows say how each puzzle was solved, never which flag was the answer.
 */
const SQUARES = {
  default: { win: '🟩', second: '🟨', hint: '🟦', fail: '🟥', blank: '⬜', blankDark: '⬛' },
  colourblind: { win: '🟦', second: '🟧', hint: '🟪', fail: '🟥', blank: '⬜', blankDark: '⬛' },
};

/**
 * One row of two squares for a single puzzle.
 *
 * first try  🟩⬜ · second try 🟨🟩 · hint or reveal 🟦⬜ · failed 🟥🟥
 */
function row(result, s, blank) {
  switch (result) {
    case RESULT.FIRST_TRY:
      return `${s.win}${blank}`;
    case RESULT.SECOND_TRY:
      return `${s.second}${s.win}`;
    case RESULT.HINTED:
      return `${s.hint}${blank}`;
    default:
      return `${s.fail}${s.fail}`;
  }
}

/**
 * Build the share text.
 *
 * @param {object} opts
 * @param {number} opts.puzzleNo
 * @param {"easy"|"hard"} opts.mode   recorded so a 5/5 easy is not compared to a 5/5 hard
 * @param {number[]} opts.results
 * @param {number} [opts.streak]
 * @param {boolean} [opts.colourblind]
 * @param {boolean} [opts.dark]       ⬛ instead of ⬜ in dark mode
 * @param {string|null} [opts.url]    pass null to leave the link off
 */
export function shareText({
  puzzleNo,
  mode,
  results,
  streak = 0,
  colourblind = false,
  dark = false,
  url = GAME_URL,
}) {
  const s = colourblind ? SQUARES.colourblind : SQUARES.default;
  const blank = dark ? s.blankDark : s.blank;

  const header = [
    `${APP_NAME} #${puzzleNo}`,
    mode,
    `${roundScore(results)}/${results.length}`,
    streak > 0 ? `🔥${streak}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const lines = [header, ...results.map((r) => row(r, s, blank))];

  // The link goes last, after a blank line: chat apps build their preview card
  // from the final URL, and keeping it off the grid means the squares still
  // read as a block if the preview does not render.
  if (url) lines.push('', `Try your luck: ${url}`);

  return lines.join('\n');
}

/**
 * Put the text on the clipboard, or hand it to the OS share sheet on mobile.
 * Returns how it went so the UI can say "copied" rather than guessing.
 *
 * @returns {Promise<"shared"|"copied"|"failed">}
 */
export async function shareResult(text, { nav = globalThis.navigator, doc = globalThis.document } = {}) {
  if (nav?.share && nav.canShare?.({ text })) {
    try {
      await nav.share({ text });
      return 'shared';
    } catch (err) {
      // A cancelled share sheet is not a failure — fall through to copying.
      if (err?.name === 'AbortError') return 'failed';
    }
  }

  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      return 'copied';
    }
  } catch {
    // Permission denied or an insecure context; try the old way.
  }

  return legacyCopy(text, doc) ? 'copied' : 'failed';
}

/** document.execCommand fallback for browsers without the clipboard API. */
function legacyCopy(text, doc) {
  if (!doc?.body) return false;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  // Off-screen rather than hidden: a display:none field cannot be selected.
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  doc.body.appendChild(area);
  try {
    area.select();
    return doc.execCommand?.('copy') ?? false;
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
