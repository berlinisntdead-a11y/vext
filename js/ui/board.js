// The flag grid. 2×2 in easy mode, 2×3 in hard.
//
// FLAG ALT TEXT IS A CORRECTNESS BUG, NOT A NICETY. During play every tile is
// "Flag option 1"…"option 6" and never the country name — otherwise a screen
// reader hands over the countries and the shared property becomes trivial.
// Names appear only once the puzzle is answered.

const FLAG_DIR = 'flags/';

/**
 * Paint a board into `container`.
 *
 * @param {object} opts
 * @param {HTMLElement} opts.container
 * @param {object} opts.puzzle
 * @param {(id: string, index: number) => void} opts.onPick
 */
export function renderBoard({ container, puzzle, onPick }) {
  container.replaceChildren();
  container.dataset.size = String(puzzle.board.length);

  puzzle.board.forEach((id, index) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile';
    tile.dataset.id = id;
    tile.dataset.index = String(index);
    // The answer must never be in the DOM before the reveal, so nothing here
    // records which tile is correct.
    tile.setAttribute('aria-label', `Flag option ${index + 1}`);

    const img = document.createElement('img');
    img.src = `${FLAG_DIR}${id}.svg`;
    img.alt = `Flag option ${index + 1}`;
    // Explicit dimensions, so the grid does not jump as flags arrive.
    img.width = 300;
    img.height = 200;
    img.loading = 'eager';
    img.decoding = 'async';
    img.addEventListener('error', () => {
      img.replaceWith(placeholder(index));
    });

    tile.append(img);
    tile.addEventListener('click', () => {
      if (tile.disabled || tile.dataset.state === 'eliminated') return;
      onPick(id, index);
    });
    container.append(tile);
  });

  // Once per container, not once per render — renderBoard runs five times a
  // round and duplicate listeners would move focus five tiles per arrow press.
  if (!container.dataset.keyboardWired) {
    wireKeyboard(container);
    container.dataset.keyboardWired = 'true';
  }
}

/** A visible stand-in when a flag file is missing, rather than a broken icon. */
function placeholder(index) {
  const box = document.createElement('span');
  box.className = 'tile-name';
  box.textContent = `Flag ${index + 1} unavailable`;
  return box;
}

/** Arrow keys move between tiles, Enter and Space pick. */
function wireKeyboard(container) {
  container.addEventListener('keydown', (event) => {
    const tiles = [...container.querySelectorAll('.tile')];
    const current = tiles.indexOf(document.activeElement);
    if (current < 0) return;

    const columns = 2;
    const moves = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns,
      ArrowUp: -columns,
    };
    const delta = moves[event.key];
    if (delta === undefined) return;

    const next = current + delta;
    if (next < 0 || next >= tiles.length) return;
    event.preventDefault();
    tiles[next].focus();
  });
}

export function markTile(container, index, state) {
  const tile = container.querySelector(`.tile[data-index="${index}"]`);
  if (tile) tile.dataset.state = state;
}

export function lockBoard(container) {
  for (const tile of container.querySelectorAll('.tile')) tile.disabled = true;
}

/**
 * Warm the browser cache for the next puzzle's flags, so moving on does not
 * flash empty tiles.
 */
export function preloadFlags(ids) {
  for (const id of ids) {
    const img = new Image();
    img.src = `${FLAG_DIR}${id}.svg`;
  }
}
