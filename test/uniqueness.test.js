// The most important test file in the project. Over-covered on purpose.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildBattery,
  findConflicts,
  isUnambiguous,
  supportingProperties,
} from '../js/uniqueness.js';

/**
 * Tiny hand-built battery so the tests describe a scenario rather than a
 * dataset. `spec` maps property → { yes: [...], unsure: [...] }.
 */
function battery(spec) {
  const meta = {};
  const countries = {};
  const unsure = {};
  const touch = (id) => (countries[id] ??= { visual: [], factual: [] });

  for (const [prop, def] of Object.entries(spec)) {
    meta[prop] = { kind: 'visual', tier: 'easy' };
    for (const id of def.yes ?? []) touch(id).visual.push(prop);
    for (const id of def.unsure ?? []) {
      touch(id);
      (unsure[id] ??= []).push(prop);
    }
  }
  return buildBattery({ meta, countries, unsure });
}

const BOARD4 = ['A', 'B', 'C', 'D'];
const BOARD6 = ['A', 'B', 'C', 'D', 'E', 'F'];

test('the plain case: 3 sharers, 1 odd, nothing else splits', () => {
  const b = battery({ crescent: { yes: ['A', 'B', 'C'] } });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), []);
  assert.ok(isUnambiguous(b, BOARD4, 'D'));
});

test('a property isolating the ANSWER is allowed', () => {
  // A, B, C share the crescent; D lacks it and is also the only landlocked.
  // Both traits point at D, so the puzzle is merely easier, not ambiguous.
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    landlocked: { yes: ['D'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), []);
});

test('several correlated properties all isolating the answer are allowed', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    landlocked: { yes: ['D'] },
    pan_arab: { yes: ['A', 'B', 'C'] },
    island: { yes: ['A', 'B', 'C'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), []);
});

test('a property isolating a SHARER is rejected', () => {
  // A is the only island of the four, so "A is the odd one" is defensible.
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    island: { yes: ['A'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['island']);
  assert.ok(!isUnambiguous(b, BOARD4, 'D'));
});

test('a sharer isolated by being the only one LACKING a property is rejected', () => {
  // Target contains_animal; A, B, C share it, D is the odd one. But B is the
  // only non-European on the board, so "B" is equally defensible.
  const b = battery({
    contains_animal: { yes: ['A', 'B', 'C'] },
    europe: { yes: ['A', 'C', 'D'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['europe']);
});

test('k = 0, 2 and 4 name no single outlier and are ignored', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    k0: { yes: [] },
    k2: { yes: ['A', 'B'] },
    k4: { yes: ['A', 'B', 'C', 'D'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), []);
});

test('a 2-2 split does not rescue an otherwise conflicting property', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    k2: { yes: ['A', 'D'] },
    island: { yes: ['B'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['island']);
});

test('conflicts are reported for every offending property', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    island: { yes: ['A'] },
    sun: { yes: ['B'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['island', 'sun']);
});

// --- 6-flag boards: the same rule, generalised ------------------------------

test('6 flags: 5 sharers and 1 odd is clean', () => {
  const b = battery({ crescent: { yes: ['A', 'B', 'C', 'D', 'E'] } });
  assert.deepEqual(findConflicts(b, BOARD6, 'F'), []);
});

test('6 flags: k = 1 isolating a sharer is rejected', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C', 'D', 'E'] },
    island: { yes: ['C'] },
  });
  assert.deepEqual(findConflicts(b, BOARD6, 'F'), ['island']);
});

test('6 flags: k = 5 isolating a sharer is rejected', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C', 'D', 'E'] },
    europe: { yes: ['A', 'B', 'D', 'E', 'F'] },
  });
  assert.deepEqual(findConflicts(b, BOARD6, 'F'), ['europe']);
});

test('6 flags: k = 3 splits down the middle and is ignored', () => {
  // On a 4-flag board k = 3 isolates one flag; on a 6-flag board it does not.
  const b = battery({
    crescent: { yes: ['A', 'B', 'C', 'D', 'E'] },
    half: { yes: ['A', 'B', 'C'] },
  });
  assert.deepEqual(findConflicts(b, BOARD6, 'F'), []);
});

test('6 flags: k = 2 and k = 4 are ignored', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C', 'D', 'E'] },
    k2: { yes: ['A', 'B'] },
    k4: { yes: ['A', 'B', 'C', 'D'] },
  });
  assert.deepEqual(findConflicts(b, BOARD6, 'F'), []);
});

// --- unsure tags ------------------------------------------------------------

test('an unsure flag that could be the lone haver is rejected', () => {
  // Nobody on the board is tagged `sun`, but B might have one. If it does, B
  // is isolated — so the board is not safe.
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    sun: { yes: [], unsure: ['B'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['sun']);
});

test('an unsure flag that could only isolate the answer is allowed', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    sun: { yes: [], unsure: ['D'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), []);
});

test('two unsure flags and no tagged haver is rejected', () => {
  // Either could be the lone haver, and they cannot both be the answer.
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    sun: { yes: [], unsure: ['B', 'D'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['sun']);
});

test('an unsure flag that could be the lone LACKER is rejected', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    europe: { yes: ['A', 'C', 'D'], unsure: ['B'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['europe']);
});

test('one tagged haver plus unsures still trips the k = 1 reading', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    sun: { yes: ['A'], unsure: ['B', 'C'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['sun']);
});

test('both readings of an unsure flag are checked independently', () => {
  // `other`: yes = {A}, unsure = {B, C}, lacks = {D}.
  //   read B and C as "lacks" → A is the lone haver, isolating A.
  //   read B and C as "has"   → D is the lone lacker, isolating D.
  // Only one of A and D can be the answer, so this property is unusable on
  // this board whichever flag we intended — both directions must be caught.
  const b = battery({
    crescent: { yes: ['B', 'C', 'D'] },
    other: { yes: ['A'], unsure: ['B', 'C'] },
  });
  assert.deepEqual(findConflicts(b, BOARD4, 'A'), ['other']); // caught via D
  assert.deepEqual(findConflicts(b, BOARD4, 'D'), ['crescent', 'other']); // via A
});

// --- guards -----------------------------------------------------------------

test('throws when the answer is not on the board', () => {
  const b = battery({ crescent: { yes: ['A', 'B', 'C'] } });
  assert.throws(() => findConflicts(b, BOARD4, 'Z'), /not on the board/);
});

test('throws on a duplicated flag', () => {
  const b = battery({ crescent: { yes: ['A', 'B', 'C'] } });
  assert.throws(() => findConflicts(b, ['A', 'A', 'B', 'C'], 'A'), /duplicates/);
});

test('buildBattery rejects unknown property names', () => {
  assert.throws(
    () =>
      buildBattery({
        meta: { crescent: { kind: 'visual', tier: 'easy' } },
        countries: { xx: { visual: ['nope'], factual: [] } },
        unsure: {},
      }),
    /unknown property/,
  );
});

test('supportingProperties lists the traits pointing at the answer', () => {
  const b = battery({
    crescent: { yes: ['A', 'B', 'C'] },
    landlocked: { yes: ['D'] },
    noise: { yes: ['A', 'B'] },
  });
  assert.deepEqual(supportingProperties(b, BOARD4, 'D'), ['crescent', 'landlocked']);
});

// --- against the real battery ----------------------------------------------

test('the shipped properties.json loads into a battery', async () => {
  const data = JSON.parse(
    await readFile(new URL('../data/properties.json', import.meta.url), 'utf8'),
  );
  const b = buildBattery(data);
  assert.equal(b.names.length, Object.keys(data.meta).length);

  // A known-good board: three crescents plus a flag with none of their traits.
  assert.ok(b.has.get('crescent').has('tr'));
  assert.ok(!b.has.get('crescent').has('jp'));
});
