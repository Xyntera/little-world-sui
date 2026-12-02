import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

test('Season 1 ranks persist across cutoff, later awards and restarts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vagro-season-'));
  const data = join(dir, 'world.json'), clock = join(dir, 'clock.cjs');
  const cutoff = Date.parse('2027-01-01T00:00:00Z');
  const base = 'http://127.0.0.1:8964';
  const token = randomBytes(24).toString('hex');
  const joinedAt = '2026-12-01T00:00:00Z';
  const players = {};
  for (let n = 11; n >= 0; n--) {
    const id = 'p_' + String(n).padStart(2, '0');
    players[id] = { id, name: id, token: n === 11 ? token : randomBytes(24).toString('hex'),
      points: n === 11 ? 10 : 100, joinedAt: n === 10 ? '2026-11-30T23:00:00Z' : joinedAt, district: 'none' };
  }
  await writeFile(data, JSON.stringify({ players, districts: {} }));
  let child;
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const closed = once(child, 'exit');
    child.kill();
    await closed;
    child = null;
  }
  t.after(async () => { await stop(); await rm(dir, { recursive: true, force: true }); });
  async function start(now) {
    await writeFile(clock, `const NativeDate = Date;
      global.Date = class extends NativeDate {
        constructor(...args) { super(...(args.length ? args : [${now}])); }
        static now() { return ${now}; }
      };`);
    child = spawn(process.execPath, ['--require', clock, 'server.js'], {
      cwd: new URL('../', import.meta.url), stdio: 'ignore',
      env: { ...process.env, PORT: '8964', DATA_FILE: data, DATABASE_URL: '' }
    });
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error('Season test server exited');
      if (await fetch(base + '/api/health').then(r => r.ok).catch(() => false)) return;
      await delay(50);
    }
    throw new Error('Season test server did not start');
  }
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const me = () => fetch(base + '/api/season/me?id=p_11', { headers }).then(r => r.json());
  const season = () => fetch(base + '/api/season').then(r => r.json());
  async function award() {
    const { slots } = await fetch(base + '/api/players/p_11/pickups?city=kerala', { headers }).then(r => r.json());
    const { id, x, z } = slots[0];
    const res = await fetch(base + '/api/players/p_11/collect', { method: 'POST', headers,
      body: JSON.stringify({ slot: id, x, z, city: 'kerala' }) });
    assert.equal(res.status, 200);
    return (await res.json()).player.points;
  }
  await start(cutoff - 1);
  const board = await season();
  assert.deepEqual([board.endsAt, board.now, board.status], [cutoff, cutoff - 1, 'active']);
  assert.deepEqual(board.top.map(p => p.name), ['p_10', ...Object.keys(players).sort().slice(0, 9)]);
  assert.equal((await fetch(base + '/api/season/me?id=p_11')).status, 401);
  assert.equal((await fetch(base + '/api/season/me?id=p_10', { headers })).status, 401);
  assert.deepEqual((await me()).standing, { rank: 12, points: 10 });
  const points = await award();
  const standing = (await me()).standing;
  assert.equal(standing.points, points);
  const finalTop = (await season()).top;
  await stop();
  await start(cutoff);
  assert.equal((await season()).status, 'ended');
  assert.ok(await award() > points);
  assert.deepEqual((await me()).standing, standing);
  const late = await fetch(base + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Late explorer', adult: true, district: 'none' }) }).then(r => r.json());
  const lateRank = await fetch(base + '/api/season/me?id=' + late.player.id,
    { headers: { authorization: 'Bearer ' + late.token } }).then(r => r.json());
  assert.equal(lateRank.joinedAfterSeason, true);
  assert.equal(lateRank.standing, null);
  await stop();
  await start(cutoff + 86400000);
  assert.deepEqual((await season()).top, finalTop);
  assert.deepEqual((await me()).standing, standing);
});
