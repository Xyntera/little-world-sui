import test from 'node:test';
import assert from 'node:assert/strict';
import { localServer } from './support/local-server.mjs';

test('airborne and repeated pings leave the daily drop available exactly once', async t => {
  const base = await localServer(t);
  const json = { 'content-type': 'application/json' };
  const { player, token } = await fetch(base + '/api/join', { method: 'POST', headers: json,
    body: JSON.stringify({ name: 'Explorer', adult: true, district: 'none' }) }).then(r => r.json());
  const readDrop = () => fetch(base + '/api/drop').then(r => r.json());
  const { drop } = await readDrop();
  const ping = y => fetch(base + '/api/players/' + player.id + '/ping', {
    method: 'POST', headers: { ...json, authorization: 'Bearer ' + token },
    body: JSON.stringify({ city: drop.city, x: drop.x, z: drop.z, moving: true, y })
  }).then(r => r.json());
  assert.equal((await ping(10)).dropClaimed, undefined);
  assert.equal((await readDrop()).claimed, 0);
  const replies = await Promise.all([ping(0), ping(0)]);
  assert.deepEqual(replies.map(r => r.dropClaimed).filter(Boolean), [drop.reward]);
  const totals = await fetch(base + '/api/players/' + player.id).then(r => r.json());
  assert.equal(totals.player.points, player.points + drop.reward);
  assert.equal((await readDrop()).claimed, 1);
});
