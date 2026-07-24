// Sanity-checks both datasets and fails loudly.
//   node scripts/verify-data.mjs
//
// Everything the generator assumes is asserted here, because a bad assumption
// in the data shows up as an unsolvable puzzle rather than a stack trace.

import { readFile, stat } from 'node:fs/promises';

const here = (p) => new URL(p, import.meta.url);

const countries = JSON.parse(await readFile(here('../data/countries.json'), 'utf8'));
const props = JSON.parse(await readFile(here('../data/properties.json'), 'utf8'));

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

if (errors.length) {
  console.error(`\n${errors.length} PROBLEM(S):`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log('\n✓ data verified');
