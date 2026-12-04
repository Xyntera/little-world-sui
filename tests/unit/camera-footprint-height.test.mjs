import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraFootprintFraction as f } from '../../public/camera-footprint.js';

const bench = { x: 5, z: 0, r: 1.1, h: 2 };
const bld = { x: 5, z: 0, hw: 3, hd: 3, h: 20 };
const legacy = { x: 5, z: 0, r: 2 }; // no h: blocks at every height

test('heightless call keeps legacy blocking', () => {
  assert.ok(f(0, 0, 10, 0, [bench]) < 1);
});
test('line above a low prop clears it when heights are given', () => {
  assert.equal(f(0, 0, 10, 0, [bench], .25, 2.5, 5), 1); // line at ~3.5-4 over a h2 bench
});
test('line below the prop top still pulls in', () => {
  assert.ok(f(0, 0, 10, 0, [bench], .25, 1, 1.4) < 1); // line at ~1.2 under the bench top 2.3
});
test('tall building blocks a high line', () => {
  assert.ok(f(0, 0, 10, 0, [bld], .25, 2.5, 5) < 1);
});
test('unlabeled collider blocks at any height', () => {
  assert.ok(f(0, 0, 10, 0, [legacy], .25, 8, 9) < 1);
});
test('starting inside below the top pulls to zero, above the top skips', () => {
  assert.equal(f(5, 0, 12, 0, [bench], .25, 1, 1.4), 0);
  assert.equal(f(5, 0, 12, 0, [bench], .25, 5, 6), 1);
});
