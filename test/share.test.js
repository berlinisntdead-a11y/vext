import test from 'node:test';
import assert from 'node:assert/strict';
import { shareText, shareResult } from '../js/share.js';

const base = { puzzleNo: 142, mode: 'hard', results: [1, 2, 1, 0, -1], streak: 18 };

test('the documented example renders exactly', () => {
  assert.equal(
    shareText(base),
    ['Vext #142 · hard · 4/5 · 🔥18', '🟩⬜', '🟨🟩', '🟩⬜', '🟦⬜', '🟥🟥'].join('\n'),
  );
});

test('the mode is always in the header', () => {
  // A 5/5 easy must not read as comparable to a 5/5 hard.
  assert.match(shareText({ ...base, mode: 'easy' }), /^Vext #142 · easy · /);
});

test('a zero streak drops the flame rather than showing 🔥0', () => {
  const text = shareText({ ...base, streak: 0 });
  assert.equal(text.split('\n')[0], 'Vext #142 · hard · 4/5');
});

test('dark mode swaps the blank square', () => {
  const text = shareText({ ...base, dark: true });
  assert.ok(text.includes('🟩⬛'));
  assert.ok(!text.includes('⬜'));
});

test('colourblind mode uses blue and orange, never green or yellow', () => {
  const text = shareText({ ...base, colourblind: true });
  assert.ok(text.includes('🟦⬜'), 'first-try is blue');
  assert.ok(text.includes('🟧🟦'), 'second-try is orange then blue');
  assert.ok(!text.includes('🟩'));
  assert.ok(!text.includes('🟨'));
});

test('every row is two squares', () => {
  for (const results of [[1, 2, 0, -1, 1], [-1, -1, -1, -1, -1], [1, 1, 1, 1, 1]]) {
    for (const line of shareText({ ...base, results }).split('\n').slice(1)) {
      assert.equal([...line].length, 2, `bad row: ${line}`);
    }
  }
});

test('the score counts every puzzle solved, hinted ones included', () => {
  assert.match(shareText({ ...base, results: [1, 1, 0, -1, 2] }), / 4\/5 /);
  assert.match(shareText({ ...base, results: [-1, -1, -1, -1, -1] }), / 0\/5 /);
});

test('never uses flag emoji', () => {
  // 🇭🇺 renders as "HU" on Chrome for Windows, which spoils the answer.
  const text = shareText(base);
  assert.ok(!/[\u{1F1E6}-\u{1F1FF}]/u.test(text), 'regional indicator found in share text');
});

test('carries no URL', () => {
  assert.ok(!/https?:|\.com|\.app/.test(shareText(base)));
});

test('a six-puzzle round would still render one row each', () => {
  assert.equal(shareText({ ...base, results: [1, 1, 1, 1, 1, 1] }).split('\n').length, 7);
});

// --- the copy shell ---------------------------------------------------------

test('prefers the share sheet when the platform offers one', async () => {
  const calls = [];
  const nav = {
    share: async (d) => calls.push(d),
    canShare: () => true,
    clipboard: { writeText: async () => calls.push('clipboard') },
  };
  assert.equal(await shareResult('hello', { nav, doc: null }), 'shared');
  assert.deepEqual(calls, [{ text: 'hello' }]);
});

test('falls back to the clipboard when there is no share sheet', async () => {
  let written = null;
  const nav = { clipboard: { writeText: async (t) => { written = t; } } };
  assert.equal(await shareResult('hello', { nav, doc: null }), 'copied');
  assert.equal(written, 'hello');
});

test('falls back to execCommand when the clipboard is blocked', async () => {
  const appended = [];
  const doc = {
    body: { appendChild: (el) => appended.push(el) },
    createElement: () => ({
      style: {},
      setAttribute() {},
      select() {},
      remove() {},
    }),
    execCommand: () => true,
  };
  const nav = { clipboard: { writeText: async () => { throw new Error('denied'); } } };
  assert.equal(await shareResult('hello', { nav, doc }), 'copied');
  assert.equal(appended.length, 1);
});

test('reports failure rather than throwing when nothing works', async () => {
  assert.equal(await shareResult('hello', { nav: {}, doc: null }), 'failed');
});

test('a cancelled share sheet does not silently claim success', async () => {
  const nav = {
    share: async () => {
      const err = new Error('cancelled');
      err.name = 'AbortError';
      throw err;
    },
    canShare: () => true,
  };
  assert.equal(await shareResult('hello', { nav, doc: null }), 'failed');
});
