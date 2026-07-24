// The ambiguity checker. Pure, no DOM, no data loading.
//
// A puzzle is ambiguous when the player can point at a flag other than the
// intended answer and defend the choice. That is the one bug that makes people
// quit: being marked wrong while your reasoning was valid is far worse than
// simply not knowing.
//
// THE RULE. Evaluate every property in the battery against the board:
//   let k = how many of the flags have that property.
//   If the split isolates exactly one flag, that flag MUST be the answer.
//   Otherwise the property names no unique outlier and is ignored.
// For a 4-flag board "isolates exactly one" means k ∈ {1, 3}; for 6 flags,
// k ∈ {1, 5}. Stated as "k === 1 or k === n - 1" it serves both boards, which
// is why the same function runs in easy and hard mode.
//
// The answer may be isolated by several correlated properties at once (crescent
// and pan_arab both fingering the same flag) — that only makes the puzzle
// easier. The failure is any property isolating a DIFFERENT single flag.
//
// UNSURE TAGS. A country marked unsure for a property genuinely might or might
// not have it, so we treat k as a range rather than a number and reject if
// *any* reading isolates a non-answer. Being strict here is the whole point:
// a defensible-but-wrong tap is exactly what we are preventing.

/**
 * Turn parsed properties.json into fast lookups.
 * @returns {{names: string[], has: Map<string, Set<string>>, maybe: Map<string, Set<string>>}}
 */
export function buildBattery(data) {
  const names = Object.keys(data.meta);
  const has = new Map(names.map((n) => [n, new Set()]));
  const maybe = new Map(names.map((n) => [n, new Set()]));

  for (const [id, entry] of Object.entries(data.countries)) {
    for (const p of [...entry.visual, ...entry.factual]) {
      const set = has.get(p);
      if (!set) throw new Error(`buildBattery: unknown property "${p}" on ${id}`);
      set.add(id);
    }
  }
  for (const [id, list] of Object.entries(data.unsure ?? {})) {
    for (const p of list) {
      const set = maybe.get(p);
      if (!set) throw new Error(`buildBattery: unknown unsure property "${p}" on ${id}`);
      set.add(id);
    }
  }
  return { names, has, maybe };
}

/** True when `id` is tagged with `prop`. */
export function hasProperty(battery, prop, id) {
  return battery.has.get(prop)?.has(id) ?? false;
}

/** True when `id` is too borderline to count either way for `prop`. */
export function isUnsure(battery, prop, id) {
  return battery.maybe.get(prop)?.has(id) ?? false;
}

/**
 * Every property that isolates a single flag which is NOT the answer.
 * Empty array means the board is unambiguous.
 *
 * @param {object} battery      from buildBattery
 * @param {string[]} board      country ids on the board (4 or 6)
 * @param {string} answerId     the intended odd one out
 * @returns {string[]} conflicting property names, sorted
 */
export function findConflicts(battery, board, answerId) {
  if (!board.includes(answerId)) {
    throw new Error(`findConflicts: answer "${answerId}" is not on the board`);
  }
  if (new Set(board).size !== board.length) {
    throw new Error('findConflicts: board contains duplicates');
  }

  const conflicts = [];

  for (const prop of battery.names) {
    const havers = [];
    const unsures = [];
    const lackers = [];
    for (const id of board) {
      if (hasProperty(battery, prop, id)) havers.push(id);
      else if (isUnsure(battery, prop, id)) unsures.push(id);
      else lackers.push(id);
    }

    // k can be anything in [havers.length, havers.length + unsures.length].
    // Two readings can isolate a single flag; check each independently.

    // --- k === 1: exactly one flag has the property. ---
    if (havers.length === 1) {
      // Achievable by reading every unsure flag as "lacks".
      if (havers[0] !== answerId) {
        conflicts.push(prop);
        continue;
      }
    } else if (havers.length === 0 && unsures.length > 0) {
      // Any single unsure flag could be the lone haver.
      if (unsures.some((id) => id !== answerId)) {
        conflicts.push(prop);
        continue;
      }
    }

    // --- k === n - 1: exactly one flag lacks the property. ---
    if (lackers.length === 1) {
      if (lackers[0] !== answerId) {
        conflicts.push(prop);
        continue;
      }
    } else if (lackers.length === 0 && unsures.length > 0) {
      if (unsures.some((id) => id !== answerId)) {
        conflicts.push(prop);
      }
    }
  }

  return conflicts.sort();
}

/** Convenience wrapper: is this board safe to serve? */
export function isUnambiguous(battery, board, answerId) {
  return findConflicts(battery, board, answerId).length === 0;
}

/**
 * Properties that point at the answer — used by the reveal screen to mention
 * correlated traits after the intended one.
 */
export function supportingProperties(battery, board, answerId) {
  const out = [];
  for (const prop of battery.names) {
    const havers = board.filter((id) => hasProperty(battery, prop, id));
    const lackers = board.filter(
      (id) => !hasProperty(battery, prop, id) && !isUnsure(battery, prop, id),
    );
    if (havers.length === 1 && havers[0] === answerId) out.push(prop);
    else if (lackers.length === 1 && lackers[0] === answerId) out.push(prop);
  }
  return out.sort();
}
