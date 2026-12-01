// Regression: direct-message id high-water must not crash on a large inbox,
// X-Forwarded-For must not mint new join budgets, voice reports are capped,
// the RPC proxy rejects oversized bodies, a forfeit pays the winner immediately,
// points cannot overflow the integer column, and district stages are hostable.
import { spawn } from 'child_process';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8944;
const DATA = '/tmp/lk-abuse-' + process.pid + '.json';
const N = 160000;
const at = '2020-01-01T00:00:00.000Z';
{
  const out = fs.createWriteStream(DATA);
  out.write('{"players":{"p_cap":{"id":"p_cap","token":"cap-token-fixed-value-0123456789abcdef","name":"Cap","district":"none","points":1999999950,"look":{},"auth":"guest","joinedAt":"2020-01-01T00:00:00.000Z","lastSeen":0,"city":"kerala"}},"districts":{},"dms":[');
  for (let i = 1; i <= N; i++) out.write((i > 1 ? ',' : '') + '{"id":' + i + ',"sender":"x","recipient":"y","body":"m","at":"' + at + '","readAt":null}');
  out.write(']}');
  await new Promise((resolve, reject) => { out.end(); out.on('finish', resolve); out.on('error', reject); });
}
const env = Object.assign({}, process.env, { PORT: String(PORT), DATA_FILE: DATA, SOCIAL: '1', VOICE_ENABLED: '1', SOCIAL_PAIR_VOICE: '1', PGSSL: 'false' });
delete env.DATABASE_URL; delete env.TRUST_PROXY;
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
const cleanup = () => { try { srv.kill(); } catch {} try { fs.rmSync(DATA, { force: true }); } catch {} };
process.on('exit', cleanup);
const B = 'http://127.0.0.1:' + PORT;
let up = false;
for (let i = 0; i < 200 && !up; i++) { await new Promise(r => setTimeout(r, 100)); up = await fetch(B + '/api/health').then(r => r.ok).catch(() => false); }
if (!up) { console.log('FAIL server did not start (large inbox or boot error)'); cleanup(); process.exit(1); }
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const H = { 'content-type': 'application/json' };
const j = async (p, o) => { const r = await fetch(B + p, o); return { s: r.status, b: await r.json().catch(() => ({})) }; };
const join = async (name) => { const r = await j('/api/join', { method: 'POST', headers: H, body: JSON.stringify({ name, district: 'none', adult: true }) }); return r.b.player ? { id: r.b.player.id, token: r.b.token, points: r.b.player.points, h: Object.assign({ authorization: 'Bearer ' + r.b.token }, H) } : null; };

const a = await join('Aa'), b = await join('Bb');
ok(!!a && !!b, 'two players joined on a 160k-message store');
let r = await j('/api/players/' + a.id + '/dm', { method: 'POST', headers: a.h, body: JSON.stringify({ to: b.id, body: 'hi' }) });
ok(r.s === 201 && r.b.message && r.b.message.id === N + 1, 'next dm id continues above the purged high-water: ' + (r.b.message && r.b.message.id));

const before = (await j('/api/players/' + a.id, { headers: a.h })).b.player.points;
await j('/api/players/' + a.id + '/ludo/new', { method: 'POST', headers: a.h, body: '{}' });
await j('/api/players/' + b.id + '/ludo/new', { method: 'POST', headers: b.h, body: '{}' });
r = await j('/api/players/' + b.id + '/ludo/leave', { method: 'POST', headers: b.h, body: '{}' });
const after = (await j('/api/players/' + a.id, { headers: a.h })).b.player.points;
ok(r.s === 200 && after === before + 25, 'forfeit pays the winner without another ludo poll: ' + before + ' -> ' + after);

await j('/api/players/' + a.id + '/voice/join', { method: 'POST', headers: a.h, body: JSON.stringify({ tab: 'abcd1234' }) });
await j('/api/players/' + b.id + '/voice/join', { method: 'POST', headers: b.h, body: JSON.stringify({ tab: 'efgh5678' }) });
let reports = [];
for (let i = 0; i < 12; i++) reports.push((await j('/api/players/' + a.id + '/voice/report', { method: 'POST', headers: a.h, body: JSON.stringify({ target: b.id, reason: 'n' + i }) })).s);
ok(reports.filter(s => s === 200).length === 10 && reports.filter(s => s === 429).length === 2, 'voice reports capped at 10/min: ' + reports.join(','));

r = await j('/api/players/' + a.id + '/events', { method: 'POST', headers: a.h, body: JSON.stringify({ kind: 'open-stage', city: 'bogotadowntown', startsAt: 'now' }) });
ok(r.s === 200 && r.b.event && r.b.event.city === 'bogotadowntown', 'La Candelaria stage can host a show: ' + r.s + ' ' + (r.b.error || ''));
r = await j('/api/players/' + a.id + '/events', { method: 'POST', headers: a.h, body: JSON.stringify({ kind: 'dance-night', city: 'lagosisland', startsAt: 'now' }) });
ok(r.s === 200 && r.b.event && r.b.event.city === 'lagosisland', 'Lagos Island stage can host a show: ' + r.s + ' ' + (r.b.error || ''));

const capH = Object.assign({ authorization: 'Bearer cap-token-fixed-value-0123456789abcdef' }, H);
r = await j('/api/players/p_cap/collect', { method: 'POST', headers: capH, body: JSON.stringify({ item: 'banana' }) });
const capped = (await j('/api/players/p_cap', { headers: capH })).b.player.points;
ok(r.s === 200 && capped === 2000000000, 'points stop at the integer cap: ' + capped);
r = await j('/api/players/p_cap/collect', { method: 'POST', headers: capH, body: JSON.stringify({ item: 'banana' }) });
const still = (await j('/api/players/p_cap', { headers: capH })).b.player.points;
ok(still === 2000000000, 'a further collect does not pass the cap: ' + still);

const big = await new Promise(resolve => {
  const body = Buffer.alloc(1_200_000, 0x61);
  const req = http.request({ hostname: '127.0.0.1', port: PORT, path: '/ely-rpc', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': body.length } }, res => {
    res.resume(); resolve(res.statusCode);
  });
  req.on('error', () => resolve(0));
  req.end(body);
});
ok(big === 413, 'oversized ely-rpc body is rejected: ' + big);

let created = 0, limited = 0;
for (let i = 0; i < 70; i++) {
  const resp = await j('/api/join', { method: 'POST', headers: Object.assign({ 'x-forwarded-for': '198.51.100.' + (i % 50) }, H), body: JSON.stringify({ name: 'Z' + i, district: 'none', adult: true }) });
  if (resp.s === 201) created++; else if (resp.s === 429) limited++;
}
ok(limited > 0 && created < 70, 'rotated X-Forwarded-For does not reset the join budget: 201=' + created + ' 429=' + limited);

console.log('abuse-guards: ' + pass + ' passed, ' + fail + ' failed');
cleanup();
process.exit(fail ? 1 : 0);
