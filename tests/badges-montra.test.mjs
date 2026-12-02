import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { makeAttestor } = require('../badge-attest.js');
test('attestor signs a 65 byte claim for a fixed contract', () => {
  const a = makeAttestor('11'.repeat(32), '0x' + '22'.repeat(20));
  assert.match(a.address, /^0x[0-9a-fA-F]{40}$/);
  const sig = a.signClaim('0x' + '33'.repeat(20), 2, 1900000000);
  assert.match(sig, /^0x[0-9a-f]{130}$/);
  assert.equal(sig, a.signClaim('0x' + '33'.repeat(20), 2, 1900000000));
});
