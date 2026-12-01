// world voice + travel: changing city does not leave the global voice room (Dec 2025),
// listenOnly preserved; a full world room rejects new joiners with a precise message.
// Self-contained: spawns its own server on :8956 with VOICE_MAX=3 and a throwaway data file.
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path'; import fs from 'fs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8956, B = 'http://localhost:' + PORT;
const DATA = '/tmp/lk-vt-test-' + process.pid + '.json';
const srv = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: Object.assign({}, process.env, { PORT: String(PORT), VOICE_ENABLED: '1', VOICE_MAX: '3', DATA_FILE: DATA, PGSSL: 'false' }),
  stdio: 'ignore',
});
const cleanup = () => { try { srv.kill(); } catch {} try { fs.rmSync(DATA, { force: true }); } catch {} };
process.on('exit', cleanup);
let up = false;
for (let i = 0; i < 100 && !up; i++) { await new Promise(r => setTimeout(r, 100)); up = await fetch(B + '/api/health').then(r => r.ok).catch(() => false); }
if (!up) { console.log('FAIL server did not start'); cleanup(); process.exit(1); }
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const H = { 'content-type': 'application/json' };
const j = async (p, o) => { const r = await fetch(B + p, o); return { s: r.status, b: await r.json().catch(() => ({})) }; };
const join = n => j('/api/join', { method: 'POST', headers: H, body: JSON.stringify({ name: n, district: 'none', adult: true }) });
const A = (t, b) => ({ method: 'POST', headers: Object.assign({ authorization: 'Bearer ' + t }, H), body: JSON.stringify(b || {}) });
const G = t => ({ headers: { authorization: 'Bearer ' + t } });
const ping = (p, city, x, z) => j('/api/players/' + p.player.id + '/ping', A(p.token, { city, x: x || 0, z: z || 0 }));
const vjoin = (p, lo) => j('/api/players/' + p.player.id + '/voice/join', A(p.token, lo ? { listenOnly: true } : {}));
const vget = p => j('/api/players/' + p.player.id + '/voice', G(p.token));

const tra = (await join('TrvA')).b, trb = (await join('TrvB')).b, lis = (await join('TrvL')).b;
await ping(tra, 'kerala'); await ping(trb, 'kerala'); await ping(lis, 'kerala');
let r = await vjoin(tra); ok(r.s === 200 && r.b.room === 'world', 'A joins world room: ' + r.s + ' ' + r.b.room);
r = await vjoin(trb); ok(r.b.hear.includes(tra.player.id), 'B hears A in world');
// travel: A pings from london — still in the same voice room
await ping(tra, 'london', 10, 10);
r = await vget(tra);
ok(r.b.room === 'world', 'A still in world after travel: ' + r.b.room);
r = await vget(trb);
ok(r.b.hear.includes(tra.player.id) && (r.b.members || []).some(m => m.id === tra.player.id), 'B still hears/sees A after A travelled');
// listenOnly preserved across travel (membership unchanged)
r = await vjoin(lis, true); ok(r.s === 200 && r.b.room === 'world', 'L joins listen-only in world');
await ping(lis, 'dubai', 5, 5);
r = await vget(lis);
ok(r.b.room === 'world' && (r.b.members || []).find(m => m.id === lis.player.id).listenOnly === true, 'L still in world with listenOnly=true after travel');
// full world room (VOICE_MAX=3): fourth joiner refused; travel does not eject existing members
const f1 = (await join('TrvF1')).b, f2 = (await join('TrvF2')).b, f3 = (await join('TrvF3')).b, f4 = (await join('TrvF4')).b;
await ping(f1, 'london'); await ping(f2, 'london'); await ping(f3, 'london'); await ping(f4, 'london');
await vjoin(f1); await vjoin(f2); await vjoin(f3);
r = await vjoin(f4);
ok(r.s === 409 && /voice room is full/.test(String(r.b.error)), 'fourth joiner: precise full-room 409: ' + JSON.stringify(r.b));
await ping(tra, 'london', 20, 20);
r = await vget(tra);
ok(r.s === 200 && r.b.room === 'world' && r.b.hear.includes(trb.player.id), 'travel while in voice does not drop membership: ' + JSON.stringify(r.b));
// voluntary leave keeps the generic message
await j('/api/players/' + lis.player.id + '/voice/leave', A(lis.token, {}));
r = await vget(lis);
ok(r.s === 409 && r.b.error === 'not in a voice room', 'after voluntary leave: generic 409: ' + JSON.stringify(r.b));
// A can rejoin after a slot frees (F1 leaves)
await j('/api/players/' + f1.player.id + '/voice/leave', A(f1.token, {}));
r = await vjoin(f4);
ok(r.s === 200 && r.b.room === 'world', 'slot freed: F4 joins world: ' + r.s + ' ' + r.b.room);
console.log('pass', pass, 'fail', fail);
cleanup();
process.exit(fail ? 1 : 0);