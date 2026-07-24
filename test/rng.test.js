import test from 'node:test';
import assert from 'node:assert/strict';
import { hashSeed, mulberry32, rngFrom, randInt, shuffled, sample } from '../js/rng.js';

test('hashSeed is stable and unsigned', () => {
  assert.equal(hashSeed('oddflag-142-0'), hashSeed('oddflag-142-0'));
  assert.ok(hashSeed('oddflag-142-0') >= 0);
  assert.ok(Number.isInteger(hashSeed('')));
});

test('seeds one character apart diverge', () => {
  const a = hashSeed('oddflag-142-0');
  const b = hashSeed('oddflag-142-1');
  assert.notEqual(a, b);
  // Not merely different — far apart, so slot 0 and slot 1 do not correlate.
  assert.ok(Math.abs(a - b) > 1000);
});

test('same seed produces the same sequence', () => {
  const a = mulberry32(12345);
  const b = mulberry32(12345);
  const seqA = Array.from({ length: 50 }, a);
  const seqB = Array.from({ length: 50 }, b);
  assert.deepEqual(seqA, seqB);
});

test('different seeds produce different sequences', () => {
  const a = Array.from({ length: 20 }, mulberry32(1));
  const b = Array.from({ length: 20 }, mulberry32(2));
  assert.notDeepEqual(a, b);
});

test('output stays in [0, 1)', () => {
  const rng = rngFrom('spread');
  for (let i = 0; i < 5000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
  }
});

test('randInt covers its whole range and never overflows', () => {
  const rng = rngFrom('randint');
  const seen = new Set();
  for (let i = 0; i < 3000; i++) {
    const v = randInt(rng, 6);
    assert.ok(v >= 0 && v < 6);
    seen.add(v);
  }
  assert.equal(seen.size, 6);
});

test('shuffled is a permutation and leaves the input alone', () => {
  const input = ['a', 'b', 'c', 'd', 'e'];
  const out = shuffled(rngFrom('shuffle'), input);
  assert.deepEqual(input, ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(out.slice().sort(), input.slice().sort());
});

test('shuffled is deterministic for a given seed', () => {
  const input = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.deepEqual(shuffled(rngFrom('x'), input), shuffled(rngFrom('x'), input));
  assert.notDeepEqual(shuffled(rngFrom('x'), input), shuffled(rngFrom('y'), input));
});

test('shuffled is not biased towards the identity permutation', () => {
  const input = ['a', 'b', 'c', 'd', 'e'];
  let identical = 0;
  for (let i = 0; i < 200; i++) {
    if (shuffled(rngFrom(`seed-${i}`), input).join('') === 'abcde') identical++;
  }
  assert.ok(identical < 20, `too many identity shuffles: ${identical}`);
});

test('sample returns distinct items and refuses impossible sizes', () => {
  const items = ['a', 'b', 'c', 'd'];
  const picked = sample(rngFrom('s'), items, 3);
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked).size, 3);
  assert.throws(() => sample(rngFrom('s'), items, 5), /need 5, have 4/);
});
