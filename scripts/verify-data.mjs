// Sanity-checks both datasets and fails loudly.
//   node scripts/verify-data.mjs
//
// Everything the generator assumes is asserted here, because a bad assumption
// in the data shows up as an unsolvable puzzle rather than a stack trace.

import { readFile, stat } from 'node:fs/promises';
import { buildWorld, looksUnfair, MIN_POOL } from '../js/generate.js';
import { findConflicts } from '../js/uniqueness.js';

const here = (p) => new URL(p, import.meta.url);

const countries = JSON.parse(await readFile(here('../data/countries.json'), 'utf8'));
const props = JSON.parse(await readFile(here('../data/properties.json'), 'utf8'));
let puzzles = null;
try {
  puzzles = JSON.parse(await readFile(here('../data/puzzles.json'), 'utf8'));
} catch {
  console.warn('! data/puzzles.json missing — run scripts/build-puzzles.mjs');
}

const MIN_MEMBERS = 6;
const TIERS = new Set(['easy', 'medium', 'hard']);
const errors = [];
const fail = (msg) => errors.push(msg);

const ids = new Set(countries.map((c) => c.id));
if (ids.size !== countries.length) fail('countries.json has duplicate ids');

for (const c of countries) {
  if (!/^[a-z]{2}$/.test(c.id)) fail(`bad id: ${JSON.stringify(c.id)}`);
  if (!c.name) fail(`${c.id}: missing name`);
  if (!c.region) fail(`${c.id}: missing region`);
  if (c.flagFile !== `${c.id}.svg`) fail(`${c.id}: flagFile mismatch (${c.flagFile})`);
  try {
    const s = await stat(here(`../flags/${c.flagFile}`));
    if (s.size === 0) fail(`${c.id}: flag file is empty`);
  } catch {
    fail(`${c.id}: flag file missing (flags/${c.flagFile})`);
  }
}

const known = new Set(Object.keys(props.meta));
for (const [prop, m] of Object.entries(props.meta)) {
  if (!TIERS.has(m.tier)) fail(`${prop}: bad tier ${m.tier}`);
  if (m.kind !== 'visual' && m.kind !== 'factual') fail(`${prop}: bad kind ${m.kind}`);
}

for (const c of countries) {
  const entry = props.countries[c.id];
  if (!entry) {
    fail(`${c.id}: no properties.json entry`);
    continue;
  }
  for (const kind of ['visual', 'factual']) {
    if (!Array.isArray(entry[kind])) {
      fail(`${c.id}: ${kind} is not an array`);
      continue;
    }
    for (const p of entry[kind]) {
      if (!known.has(p)) fail(`${c.id}: unknown property "${p}"`);
      else if (props.meta[p].kind !== kind) fail(`${c.id}: "${p}" filed under ${kind}`);
    }
  }
  const continents = entry.factual.filter((p) =>
    ['africa', 'asia', 'europe', 'north_america', 'south_america', 'oceania'].includes(p),
  );
  if (continents.length !== 1) fail(`${c.id}: expected exactly 1 continent tag, got ${continents.length}`);
}

for (const id of Object.keys(props.countries)) {
  if (!ids.has(id)) fail(`properties.json has entry for unknown country "${id}"`);
}
for (const [id, list] of Object.entries(props.unsure)) {
  if (!ids.has(id)) fail(`unsure has unknown country "${id}"`);
  for (const p of list) {
    if (!known.has(p)) fail(`unsure[${id}]: unknown property "${p}"`);
    const entry = props.countries[id];
    if (entry && [...entry.visual, ...entry.factual].includes(p)) {
      fail(`${id}: "${p}" is both tagged and unsure`);
    }
  }
}

for (const group of props.similar.nearIdentical) {
  for (const id of group) if (!ids.has(id)) fail(`nearIdentical: unknown country "${id}"`);
}
for (const id of Object.keys(props.similar.families)) {
  if (!ids.has(id)) fail(`families: unknown country "${id}"`);
}

const rows = [];
for (const prop of known) {
  const members = countries.filter((c) => {
    const e = props.countries[c.id];
    return e.visual.includes(prop) || e.factual.includes(prop);
  }).length;
  const uncertain = countries.filter((c) => (props.unsure[c.id] ?? []).includes(prop)).length;
  const oddPool = countries.length - members - uncertain;
  if (members < MIN_MEMBERS) fail(`${prop}: only ${members} members (min ${MIN_MEMBERS})`);
  if (oddPool < MIN_MEMBERS) fail(`${prop}: only ${oddPool} candidates lack it (min ${MIN_MEMBERS})`);
  rows.push({ property: prop, kind: props.meta[prop].kind, tier: props.meta[prop].tier, members, uncertain, oddPool });
}
rows.sort((a, b) => a.members - b.members || a.property.localeCompare(b.property));
console.table(rows);
console.log(`${countries.length} countries · ${rows.length} properties`);

// --- the precomputed puzzle pools ------------------------------------------

if (puzzles) {
  const world = buildWorld(countries, props, puzzles);
  const poolRows = [];

  for (const [size, byProp] of Object.entries(puzzles)) {
    const boardSize = Number(size);
    for (const [prop, pool] of Object.entries(byProp)) {
      if (!known.has(prop)) fail(`puzzles[${size}]: unknown property "${prop}"`);
      if (pool.length < MIN_POOL) fail(`puzzles[${size}]/${prop}: pool of ${pool.length}, min ${MIN_POOL}`);

      const seen = new Set();
      for (const board of pool) {
        if (board.length !== boardSize) {
          fail(`puzzles[${size}]/${prop}: board of ${board.length} flags`);
          continue;
        }
        if (new Set(board).size !== boardSize) fail(`puzzles[${size}]/${prop}: duplicate flag`);
        for (const id of board) if (!ids.has(id)) fail(`puzzles[${size}]/${prop}: unknown country "${id}"`);

        const key = [...board].sort().join(',');
        if (seen.has(key)) fail(`puzzles[${size}]/${prop}: duplicate board ${key}`);
        seen.add(key);

        const answer = board[board.length - 1];
        const sharers = board.slice(0, -1);
        for (const id of sharers) {
          if (!membersOfProp(prop).includes(id)) fail(`puzzles[${size}]/${prop}: sharer ${id} lacks it`);
        }
        if (membersOfProp(prop).includes(answer)) fail(`puzzles[${size}]/${prop}: answer ${answer} has it`);
        if (looksUnfair(world, board, prop)) fail(`puzzles[${size}]/${prop}: unfair board ${key}`);
        const conflicts = findConflicts(world.battery, board, answer);
        if (conflicts.length) fail(`puzzles[${size}]/${prop}: ambiguous ${key} — ${conflicts.join(', ')}`);
      }
      poolRows.push({ boardSize, property: prop, tier: props.meta[prop].tier, boards: pool.length });
    }
  }

  for (const size of Object.keys(puzzles)) {
    const byTier = {};
    for (const p of Object.keys(puzzles[size])) (byTier[props.meta[p].tier] ??= []).push(p);
    for (const tier of ['easy', 'medium', 'hard']) {
      if (!byTier[tier]?.length) fail(`puzzles[${size}]: no usable ${tier}-tier property`);
    }
    console.log(
      `board ${size}: ${Object.keys(puzzles[size]).length} usable target properties — ` +
        ['easy', 'medium', 'hard'].map((t) => `${t} ${byTier[t]?.length ?? 0}`).join(', '),
    );
  }
  console.log(`${poolRows.reduce((n, r) => n + r.boards, 0)} verified boards in the pools`);

  const unusedTargets = [...known].filter(
    (p) => !Object.values(puzzles).some((byProp) => byProp[p]),
  );
  if (unusedTargets.length) {
    console.log(
      `checked but never a target (pool below ${MIN_POOL}): ${unusedTargets.sort().join(', ')}`,
    );
  }
}

function membersOfProp(prop) {
  return countries
    .filter((c) => {
      const e = props.countries[c.id];
      return e.visual.includes(prop) || e.factual.includes(prop);
    })
    .map((c) => c.id);
}

if (errors.length) {
  console.error(`\n${errors.length} PROBLEM(S):`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log('\n✓ data verified');
