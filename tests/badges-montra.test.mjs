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
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
test('badge routes: info, metadata, attest refuses without a verified wallet', async t => {
  const child = spawn(process.execPath, ['server.js'], { cwd: new URL('../', import.meta.url), env: { PORT: '0', DATA_FILE: '/tmp/badge-test-' + process.pid + '.json', BADGE_ATTESTOR_KEY: '11'.repeat(32), BADGES_ADDRESS: '0x' + '22'.repeat(20) }, stdio: ['ignore', 'pipe', 'ignore'] });
  const closed = once(child, 'exit'); t.after(async () => { child.kill(); await closed; });
  let base = ''; for await (const line of createInterface({ input: child.stdout })) { const m = line.match(/on http:\/\/localhost:(\d+) - storage:/); if (m) { base = 'http://127.0.0.1:' + m[1]; break; } }
  const info = await (await fetch(base + '/api/badges/info')).json();
  assert.equal(info.enabled, true); assert.equal(info.badges.length, 5); assert.ok(info.badges.some(b => b.id === 5 && b.name === 'Pilot'));
  const meta = await (await fetch(base + '/api/badge/3.json')).json(); assert.match(meta.name, /Voyager/);
  assert.equal((await fetch(base + '/api/badge/9.json')).status, 404);
  const j = await (await fetch(base + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Badger', adult: true, district: 'none' }) })).json();
  const id = (j.player && j.player.id) || j.playerId, token = j.token || (j.player && j.player.token);
  const r = await fetch(base + '/api/players/' + id + '/badges/attest', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ badgeId: 2 }) });
  assert.ok([400, 401, 403].includes(r.status), 'status ' + r.status);
  const r2 = await fetch(base + '/api/players/' + id + '/badges/attest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ badgeId: 2 }) });
  assert.ok([401, 403].includes(r2.status));
});
