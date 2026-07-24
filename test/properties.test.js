import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const here = (p) => new URL(p, import.meta.url);
const countries = JSON.parse(await readFile(here('../data/countries.json'), 'utf8'));
const props = JSON.parse(await readFile(here('../data/properties.json'), 'utf8'));

const MIN_MEMBERS = 6;
const CONTINENTS = ['africa', 'asia', 'europe', 'north_america', 'south_america', 'oceania'];
const ids = new Set(countries.map((c) => c.id));
const known = new Set(Object.keys(props.meta));

const membersOf = (prop) =>
  countries.filter((c) => {
    const e = props.countries[c.id];
    return e.visual.includes(prop) || e.factual.includes(prop);
  });
const unsureOf = (prop) => countries.filter((c) => (props.unsure[c.id] ?? []).includes(prop));

test('roster matches the sibling flagle project', () => {
  assert.equal(countries.length, 194);
  assert.ok(ids.has('va'));
  assert.ok(ids.has('ps'));
  for (const excluded of ['tw', 'xk', 'eh', 'il']) {
    assert.ok(!ids.has(excluded), `${excluded} should be excluded`);
  }
});

test('every country has a properties entry', () => {
  for (const c of countries) {
    const e = props.countries[c.id];
    assert.ok(e, `${c.id} has no entry`);
    assert.ok(Array.isArray(e.visual) && Array.isArray(e.factual), `${c.id} malformed`);
  }
});

test('properties.json has no entries for unknown countries', () => {
  for (const id of Object.keys(props.countries)) assert.ok(ids.has(id), `stray entry ${id}`);
  for (const id of Object.keys(props.unsure)) assert.ok(ids.has(id), `stray unsure ${id}`);
});

test('no unknown property tags anywhere', () => {
  for (const [id, e] of Object.entries(props.countries)) {
    for (const p of [...e.visual, ...e.factual]) {
      assert.ok(known.has(p), `${id}: unknown tag "${p}"`);
    }
  }
  for (const [id, list] of Object.entries(props.unsure)) {
    for (const p of list) assert.ok(known.has(p), `${id}: unknown unsure tag "${p}"`);
  }
});

test('visual and factual tags are filed under the right kind', () => {
  for (const [id, e] of Object.entries(props.countries)) {
    for (const p of e.visual) assert.equal(props.meta[p].kind, 'visual', `${id}/${p}`);
    for (const p of e.factual) assert.equal(props.meta[p].kind, 'factual', `${id}/${p}`);
  }
});

test('no country is both tagged and unsure for the same property', () => {
  for (const [id, list] of Object.entries(props.unsure)) {
    const e = props.countries[id];
    for (const p of list) {
      assert.ok(![...e.visual, ...e.factual].includes(p), `${id}: "${p}" is tagged and unsure`);
    }
  }
});

test('every property has at least 6 members', () => {
  for (const p of known) {
    assert.ok(membersOf(p).length >= MIN_MEMBERS, `${p}: only ${membersOf(p).length} members`);
  }
});

test('every property has at least 6 definite non-members to draw an odd one from', () => {
  for (const p of known) {
    const pool = countries.length - membersOf(p).length - unsureOf(p).length;
    assert.ok(pool >= MIN_MEMBERS, `${p}: only ${pool} candidates lack it`);
  }
});

test('every property has a valid tier and kind', () => {
  for (const [p, m] of Object.entries(props.meta)) {
    assert.ok(['easy', 'medium', 'hard'].includes(m.tier), `${p}: tier ${m.tier}`);
    assert.ok(['visual', 'factual'].includes(m.kind), `${p}: kind ${m.kind}`);
  }
});

test('every tier has enough properties to build a round', () => {
  const byTier = {};
  for (const [p, m] of Object.entries(props.meta)) (byTier[m.tier] ??= []).push(p);
  for (const tier of ['easy', 'medium', 'hard']) {
    assert.ok(byTier[tier]?.length >= 3, `tier ${tier} has ${byTier[tier]?.length ?? 0} properties`);
  }
});

test('every country belongs to exactly one continent', () => {
  for (const c of countries) {
    const found = props.countries[c.id].factual.filter((p) => CONTINENTS.includes(p));
    assert.equal(found.length, 1, `${c.id}: ${found.length} continent tags`);
  }
});

test('star_single and stars_multiple are mutually exclusive', () => {
  for (const c of countries) {
    const v = props.countries[c.id].visual;
    assert.ok(
      !(v.includes('star_single') && v.includes('stars_multiple')),
      `${c.id} is tagged with both star counts`,
    );
  }
});

test('triband_horizontal and triband_vertical are mutually exclusive', () => {
  for (const c of countries) {
    const v = props.countries[c.id].visual;
    assert.ok(
      !(v.includes('triband_horizontal') && v.includes('triband_vertical')),
      `${c.id} is tagged with both triband orientations`,
    );
  }
});

test('landlocked and island are mutually exclusive', () => {
  for (const c of countries) {
    const f = props.countries[c.id].factual;
    assert.ok(!(f.includes('landlocked') && f.includes('island')), `${c.id} is both`);
  }
});

test('spot checks against the real world', () => {
  const has = (id, p) => {
    const e = props.countries[id];
    return e.visual.includes(p) || e.factual.includes(p);
  };
  assert.ok(has('tr', 'crescent'));
  assert.ok(has('pk', 'crescent'));
  assert.ok(!has('jp', 'crescent'));
  assert.ok(has('ch', 'landlocked'));
  assert.ok(has('bo', 'landlocked'));
  assert.ok(!has('pt', 'landlocked'));
  assert.ok(has('jp', 'island'));
  assert.ok(!has('gb', 'island')); // shares a land border with Ireland
  assert.ok(has('me', 'contains_animal'));
  assert.ok(has('sa', 'contains_text'));
  assert.ok(has('dk', 'cross'));
  assert.ok(has('br', 'south_america'));
  assert.ok(has('mx', 'north_america'));
});

test('look-alike groups reference real countries', () => {
  for (const group of props.similar.nearIdentical) {
    assert.ok(group.length >= 2);
    for (const id of group) assert.ok(ids.has(id), `nearIdentical: unknown ${id}`);
  }
  for (const id of Object.keys(props.similar.families)) {
    assert.ok(ids.has(id), `families: unknown ${id}`);
  }
});

test('every flag file exists and is non-empty', async () => {
  for (const c of countries) {
    assert.equal(c.flagFile, `${c.id}.svg`);
    const s = await stat(here(`../flags/${c.flagFile}`));
    assert.ok(s.size > 0, `${c.id}: empty flag file`);
  }
});
