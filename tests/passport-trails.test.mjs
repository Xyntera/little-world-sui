import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Browser ES module in an otherwise CommonJS Node 18 project.
const source = await readFile(new URL('../public/passport-trails.js', import.meta.url), 'utf8');
const { recordVisit, savedVisit, trails, trailProgress } = await import('data:text/javascript,' + encodeURIComponent(source));

test('trail badges combine distinct local and wallet stops and stay scoped to the explorer', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  const [capital] = trails;
  recordVisit(storage, 'a', 'london');
  recordVisit(storage, 'a', 'london');
  recordVisit(storage, 'a', 'unknown');
  recordVisit(storage, null, 'paris');
  assert.equal(values.size, 1);
  const progress = (id, chain) => trailProgress(capital, { paris: true }, chain, city => savedVisit(storage, id, city));
  assert.equal(progress('a', ['paris']).count, 2);
  assert.equal(progress('a', []).next, 'berlin');
  assert.equal(progress('a', ['berlin']).next, undefined);
  assert.equal(progress('b', []).count, 1);
  assert.equal(progress('a', []).count, 2);
});
