import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pluralPhrase, singularPhrase } from '../js/ui/results.js';

const here = (p) => new URL(p, import.meta.url);
const properties = JSON.parse(await readFile(here('../data/properties.json'), 'utf8'));
const puzzles = JSON.parse(await readFile(here('../data/puzzles.json'), 'utf8'));

test('every property in the battery has a written phrase', () => {
  // A missing entry falls back to "share triband horizontal", which reads like
  // a bug on the one screen that is supposed to teach.
  for (const property of Object.keys(properties.meta)) {
    assert.ok(
      !pluralPhrase(property).startsWith('share '),
      `${property} has no phrase in results.js`,
    );
  }
});

test('every property that can be a target has a phrase', () => {
  for (const byProp of Object.values(puzzles)) {
    for (const property of Object.keys(byProp)) {
      assert.ok(!pluralPhrase(property).startsWith('share '), `${property} has no phrase`);
    }
  }
});

test('the plural form completes "All three of these ..."', () => {
  assert.equal(pluralPhrase('crescent'), 'have a crescent');
  assert.equal(pluralPhrase('africa'), 'are in Africa');
  assert.equal(pluralPhrase('landlocked'), 'are landlocked');
  assert.equal(pluralPhrase('two_colours'), 'use only two colours');
  assert.equal(pluralPhrase('contains_animal'), 'show an animal');
});

test('the singular form completes "Japan ..."', () => {
  assert.equal(singularPhrase('crescent'), 'has a crescent');
  assert.equal(singularPhrase('africa'), 'is in Africa');
  assert.equal(singularPhrase('landlocked'), 'is landlocked');
  assert.equal(singularPhrase('two_colours'), 'uses only two colours');
  assert.equal(singularPhrase('coat_of_arms'), 'carries a coat of arms');
});

test('the negative singular reads correctly for both verb kinds', () => {
  assert.equal(singularPhrase('crescent', true), 'does not have a crescent');
  assert.equal(singularPhrase('africa', true), 'is not in Africa');
  assert.equal(singularPhrase('two_colours', true), 'does not use only two colours');
});

test('phrases about several flags become singular for one', () => {
  // "a circle on them" would be wrong when talking about a single country.
  assert.equal(pluralPhrase('contains_circle'), 'have a circle on them');
  assert.equal(singularPhrase('contains_circle'), 'has a circle on it');
  assert.equal(pluralPhrase('island'), 'are islands with no land border');
  assert.equal(singularPhrase('island'), 'is an island with no land border');
  assert.equal(pluralPhrase('triband_vertical'), 'are plain vertical tribands');
  assert.equal(singularPhrase('triband_vertical'), 'is a plain vertical triband');
});

test('no phrase reads as a sentence fragment or leaves a double space', () => {
  for (const property of Object.keys(properties.meta)) {
    for (const text of [
      pluralPhrase(property),
      singularPhrase(property),
      singularPhrase(property, true),
    ]) {
      assert.ok(!/\s\s/.test(text), `${property}: double space in "${text}"`);
      assert.ok(!/^\s|\s$/.test(text), `${property}: stray whitespace in "${text}"`);
      assert.ok(!/_/.test(text), `${property}: raw property name leaked into "${text}"`);
    }
  }
});
