/**
 * Little Kerala - independent full-stack recreation (UI + API in one app).
 * Serves the game from ./public and the JSON API under /api.
 * Storage: Heroku Postgres when DATABASE_URL is set (durable), otherwise a
 * local JSON file (development only - Heroku dyno disks are ephemeral).
 * No code or data from the original site. Storage starts empty.
 */
'use strict';

// Strong-engine pass 2 (Dec 4): a game server must not die on a stray async fault.
// Routes and intervals are individually wrapped; these are the last-resort net so one
// bad rejection can never drop every connected player with a dyno restart.
process.on('unhandledRejection', (err) => { console.error('unhandledRejection:', err && err.stack || err); });
process.on('uncaughtException', (err) => { console.error('uncaughtException:', err && err.stack || err); });

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Ludo = require('./ludo');
const Echo = require('./echo');
const Freeze = require('./freeze');
const Events = require('./events');

const SOCIAL = process.env.SOCIAL === '1';
const PAIR_VOICE = SOCIAL && process.env.SOCIAL_PAIR_VOICE === '1'; // 1:1 voice rooms are a separate switch: text DMs/blocks/reports (SOCIAL=1) never open them // blocks/reports/DMs: default OFF, endpoints 404 and no DDL when off
const PORT = process.env.PORT || 8787;
let rpcInflight = 0;
const RPC_MAX_BODY = 1048576, RPC_MAX_INFLIGHT = 8;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

/* Dec 1 user request: the join pick is a home COUNTRY, not a Kerala district. players.district now
   stores a country id; legacy Kerala-district rows in the districts table no longer match any id
   here and simply stop being listed. Same [id, name, local] triple shape as before. */
const DISTRICTS = ['Argentina', 'Australia', 'Brazil', 'Canada', 'China', 'Colombia', 'Egypt', 'France', 'Germany', 'Greece', 'Hong Kong', 'India', 'Indonesia', 'Italy', 'Japan', 'Kenya', 'Malaysia', 'Mexico', 'Morocco', 'Netherlands', 'New Zealand', 'Nigeria', 'Peru', 'Portugal', 'Russia', 'Singapore', 'South Africa', 'South Korea', 'Spain', 'Sweden', 'Thailand', 'Turkey', 'UAE', 'UK', 'USA']
  .map(n => [n.toLowerCase().replace(/[^a-z0-9]+/g, ''), n, '']);
const CITIES = [
  ['kerala', 'Little Kerala', 'Little Kerala', 'India'], ['mumbai', 'Mumbai', 'मुंबई', 'India'], ['delhi', 'Delhi', 'दिल्ली', 'India'],
  ['dubai', 'Dubai', 'دبي', 'UAE'], ['london', 'London', 'London', 'UK'], ['paris', 'Paris', 'Paris', 'France'],
  ['newyork', 'New York', 'New York', 'USA'], ['tokyo', 'Tokyo', '東京', 'Japan'], ['sydney', 'Sydney', 'Sydney', 'Australia'],
  ['rio', 'Rio de Janeiro', 'Rio', 'Brazil'], ['cairo', 'Cairo', 'القاهرة', 'Egypt'], ['capetown', 'Cape Town', 'Kaapstad', 'South Africa'],
  ['singapore', 'Singapore', 'Singapore', 'Singapore'], ['istanbul', 'Istanbul', 'İstanbul', 'Turkey'],
  ['rome', 'Rome', 'Roma', 'Italy'], ['berlin', 'Berlin', 'Berlin', 'Germany'], ['moscow', 'Moscow', 'Москва', 'Russia'], ['beijing', 'Beijing', '北京', 'China'],
  ['seoul', 'Seoul', '서울', 'South Korea'], ['bangkok', 'Bangkok', 'กรุงเทพฯ', 'Thailand'], ['hongkong', 'Hong Kong', '香港', 'Hong Kong'], ['losangeles', 'Los Angeles', 'Los Angeles', 'USA'],
  ['mexicocity', 'Mexico City', 'Ciudad de México', 'Mexico'], ['buenosaires', 'Buenos Aires', 'Buenos Aires', 'Argentina'], ['toronto', 'Toronto', 'Toronto', 'Canada'], ['athens', 'Athens', 'Αθήνα', 'Greece'],
  ['nairobi', 'Nairobi', 'Nairobi', 'Kenya'], ['jakarta', 'Jakarta', 'Jakarta', 'Indonesia'],
  ['lisbon', 'Lisbon', 'Lisboa', 'Portugal'], ['amsterdam', 'Amsterdam', 'Amsterdam', 'Netherlands'],
  ['madrid', 'Madrid', 'Madrid', 'Spain'], ['marrakesh', 'Marrakesh', 'Marrakech', 'Morocco'], ['lima', 'Lima', 'Lima', 'Peru'],
  ['bogota', 'Bogotá', 'Bogotá', 'Colombia'], ['bogotadowntown', 'Bogotá - La Candelaria', 'La Candelaria', 'Colombia', 'bogota', '2.3km SW of Monserrate'], /* Update 123: anchored district; parent + note make the relationship explicit in the travel UI */
  ['auckland', 'Auckland', 'Tāmaki Makaurau', 'New Zealand'],
  ['lagos', 'Lagos', 'Èkó', 'Nigeria'], ['lagosisland', 'Lagos - Lagos Island', 'Lagos Island', 'Nigeria', 'lagos', '5.3km N of the lighthouse'], /* Update 124: anchored district of lagos (123 mechanism); note = real offset Beecroft Point lighthouse (6.403278,3.383833) -> Cathedral Church of Christ (6.4508,3.3902): 5.25km N + 0.70km E */
  ['stockholm', 'Stockholm', 'Stockholm', 'Sweden'],
  ['kualalumpur', 'Kuala Lumpur', 'Kuala Lumpur', 'Malaysia'],
  ['elysiumhub', 'Elysium Hub', 'Elysium Hub', 'Elysium'],
];
if (process.env.DEV_PRAGUE) CITIES.push(['prague', 'Prague', 'Praha', 'Czechia']); /* Update 167: LOCAL-DEV opt-in registration only - production never sets DEV_PRAGUE (Main 6:13: env-gated, never default) */
const CITY_GOAL = 500; // shared goal: points collected together in a city
const EMOTES = ['wave', 'laugh', 'dance', 'party', 'heart', 'clap', 'bow', 'bhangra', 'disco', 'robot', 'spin', 'moonwalk', 'garba', 'kathak', 'salsa', 'breakdance', 'ballet', 'hula', 'jump', 'sit'];
const EMOTE_MS = { dance: 8000, party: 8000, bhangra: 8000, disco: 8000, robot: 8000, spin: 8000, moonwalk: 8000, garba: 8000, kathak: 8000, salsa: 8000, breakdance: 8000, ballet: 8000, hula: 8000, jump: 3500, sit: 600000 }; // how long others see a move; short gestures stay 4 s
const eventsDb = new Map(); // stage shows, in memory + write-through to the existing DB (see events.js)
// durability truth: eventsDirty is set by ANY failed event write and cleared ONLY by a full
// reconcile that re-syncs every show, signup and queued deletion from memory - one show left
// unsaved keeps durable:false no matter how many unrelated writes later succeed.
let eventsDirty = false;
const pendingEventDeletes = []; // id batches whose delete write failed; retried by reconcile, capped
let reconcileTimer = null, reconcileStep = 0;
const eventWrite = Events.serialWriter(err => {
  eventsDirty = true; console.error('event persist failed:', err.message); scheduleEventReconcile();
});
async function reconcileEvents() {
  await Events.reconcileShows(eventsDb, store, pendingEventDeletes);
  eventsDirty = false; reconcileStep = 0;
}
function scheduleEventReconcile() {
  if (reconcileTimer) return;
  const delay = [5000, 30000, 120000][Math.min(reconcileStep++, 2)]; // prompt bounded retries; the 60s sweep below is the standing net
  reconcileTimer = setTimeout(() => {
    reconcileTimer = null;
    eventWrite(reconcileEvents).catch(() => { if (eventsDirty && reconcileStep < 3) scheduleEventReconcile(); });
  }, delay);
  reconcileTimer.unref();
}
const emotes = new Map(); // playerId -> { e, t }
const ITEMS = { flower: 5, mango: 10, jackfruit: 15, umbrella: 25, banana: 100 };
const POINT_CAP = 2000000000; // players.points and districts.points are Postgres integers
const SEASON_END_ISO = '2027-01-01T00:00:00Z';
const SEASON_END = Date.parse(SEASON_END_ISO);
const SEASON_ORDER = 'season_one_points DESC, joined_at, id COLLATE "C"';
function seasonTime() {
  const now = Date.now();
  return { now, endsAt: SEASON_END, status: now < SEASON_END ? 'active' : 'ended' };
}
const JOIN_BONUS = 15;
const PRESENCE_TTL_MS = 60 * 1000;
const PV_CLAIM_TTL_MS = 14 * 1000;
const pvClaims = new Map();
const worldChat = new Map(); /* room -> { msgs: [{id,at,sender,name,body}], t } - world text chat: in-memory, last 100 per room, resets on restart */
let chatSeq = 0;
const CHAT_KEEP = 100, CHAT_MAX_ROOMS = 250, CHAT_MAX_LEN = 240, CHAT_RATE = 20; /* CHAT_RATE: messages per player per minute */
const chatHits = new Map();
const CHAT_ROOM_RE = /^(global|city:[a-z0-9][a-z0-9-]{0,23})$/;
function chatRoom(key) {
  let r = worldChat.get(key);
  if (!r) {
    if (worldChat.size >= CHAT_MAX_ROOMS) { let oldK = null, oldT = Infinity; for (const [k, v] of worldChat) if (v.t < oldT) { oldT = v.t; oldK = k; } if (oldK) worldChat.delete(oldK); }
    r = { msgs: [], t: 0 }; worldChat.set(key, r);
  }
  r.t = Date.now(); return r;
}
const cityBalls = new Map(); // 118v/w beach-ball relay: city -> Map(ballId -> {x,z,vx,vz,pid,tab,t}); in-memory only, same durability class as pvClaims
const voiceDrops = new Map(); // pid -> time: dropped from voice because the destination city room was full

/* ---------------- storage: postgres or json file ---------------- */

let store = null; // { async getPlayer(id), putPlayer(p), bumpDistrict(id, playersDelta, pointsDelta), allPlayers(), districtRows(), ping(id) }

async function initPostgres(databaseUrl) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: false },
    max: 5,
  });
  // an error on an idle pool client (dropped connection, database restart) must not crash the server
  pool.on('error', err => console.error('postgres idle client error:', err.message));
  await pool.query(`CREATE TABLE IF NOT EXISTS players (
      id text primary key, token text not null, name text not null,
      district text not null, points integer not null default 0,
      look jsonb not null default '{}', auth text not null default 'guest',
      joined_at timestamptz not null default now(), last_seen bigint not null default 0, pos jsonb not null default '{}')`)
  await pool.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS pos jsonb not null default '{}'`);;
  await pool.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS city text not null default 'kerala'`);
  await pool.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS facts jsonb not null default '{}'`); // server-verified facts for badge rules (Pilot badge, Dec 4)
  await pool.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS wallet text`); // Dec 4 chain pass: wallet link + verification must survive reloads; putPlayer never wrote them before
  await pool.query(`ALTER TABLE players ADD COLUMN IF NOT EXISTS wallet_verified boolean not null default false`);
  // One transaction installs the score mirror and seeds it before any concurrent writer resumes.
  await pool.query(`
    ALTER TABLE players ADD COLUMN IF NOT EXISTS season_one_points integer;
    CREATE OR REPLACE FUNCTION vagro_season_one_score() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF clock_timestamp() < TIMESTAMPTZ '${SEASON_END_ISO}' AND NEW.joined_at < TIMESTAMPTZ '${SEASON_END_ISO}' THEN
        NEW.season_one_points := NEW.points;
      END IF;
      RETURN NEW;
    END $$;
    DROP TRIGGER IF EXISTS season_one_score ON players;
    CREATE TRIGGER season_one_score BEFORE INSERT OR UPDATE OF points ON players
      FOR EACH ROW EXECUTE FUNCTION vagro_season_one_score();
    UPDATE players SET season_one_points = points WHERE season_one_points IS NULL
      AND joined_at < TIMESTAMPTZ '${SEASON_END_ISO}' AND clock_timestamp() < TIMESTAMPTZ '${SEASON_END_ISO}';
    CREATE INDEX IF NOT EXISTS players_season_one_rank ON players (${SEASON_ORDER}) WHERE season_one_points IS NOT NULL;
  `);
  await pool.query(`CREATE TABLE IF NOT EXISTS privy_links (privy_id text primary key, player_id text not null, email text not null default '', at timestamptz not null default now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS drop_claims (day text not null, player_id text not null, at timestamptz not null default now(), primary key (day, player_id))`);
  await pool.query(`CREATE TABLE IF NOT EXISTS city_stats (id text primary key, points bigint not null default 0)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ludo_games (id text primary key, data jsonb not null, updated_at bigint not null)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS voice_reports (id serial primary key, reporter text not null, target text not null, room text not null, reason text not null, at bigint not null)`);
  if (SOCIAL) { // default OFF: no social DDL on boot unless SOCIAL=1 (schema change is an unapproved user choice)
    await pool.query(`CREATE TABLE IF NOT EXISTS blocks (blocker text not null, blocked text not null, at timestamptz not null default now(), primary key (blocker, blocked))`);
    await pool.query(`CREATE TABLE IF NOT EXISTS dm_messages (id bigserial primary key, sender text not null, recipient text not null, body text not null, at timestamptz not null default now(), read_at timestamptz)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS reports (id bigserial primary key, reporter text not null, target text not null, category text not null, reason text not null, at timestamptz not null default now())`);
    await pool.query(`CREATE INDEX IF NOT EXISTS dm_messages_pair_idx ON dm_messages (sender, recipient, id)`);
  }
  await pool.query(`CREATE TABLE IF NOT EXISTS districts (
      id text primary key, points integer not null default 0, players integer not null default 0)`);
  // stage shows + signups: approved durable scope - existing DB only, rows deleted 10 minutes after
  // a show ends or is cancelled (same keepEndedMs the in-memory sweep uses), host has 3 minutes to
  // reconnect after a restart (enforced by the sweep's bootAt grace, not by these tables).
  await pool.query(`CREATE TABLE IF NOT EXISTS event_shows (
      id text primary key, city text not null, kind text not null, title text not null,
      starts_at bigint not null, ends_at bigint not null,
      host_id text not null, host_name text not null,
      cancelled boolean not null default false, cancelled_at bigint, cancel_reason text,
      created_at bigint not null)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS event_signups (
      show_id text not null, player_id text not null, role text not null, name text not null,
      primary key (show_id, player_id))`);
  return {
    kind: 'postgres',
    showStore: true,
    async saveShow(e) {
      const r = Events.showRow(e);
      await pool.query(`INSERT INTO event_shows (id, city, kind, title, starts_at, ends_at, host_id, host_name, cancelled, cancelled_at, cancel_reason, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (id) DO UPDATE SET cancelled=$9, cancelled_at=$10, cancel_reason=$11`,
        [r.id, r.city, r.kind, r.title, r.starts_at, r.ends_at, r.host_id, r.host_name, r.cancelled, r.cancelled_at, r.cancel_reason, r.created_at]);
    },
    async saveSignup(showId, playerId, role, name) {
      await pool.query(`INSERT INTO event_signups (show_id, player_id, role, name) VALUES ($1,$2,$3,$4)
        ON CONFLICT (show_id, player_id) DO UPDATE SET role=$3, name=$4`, [showId, playerId, role, name]);
    },
    async removeSignup(showId, playerId) { await pool.query('DELETE FROM event_signups WHERE show_id=$1 AND player_id=$2', [showId, playerId]); },
    async syncSignups(showId, memberIds) { await pool.query('DELETE FROM event_signups WHERE show_id=$1 AND NOT (player_id = ANY($2::text[]))', [showId, memberIds]); },
    async deleteShows(ids) {
      if (!ids.length) return;
      await pool.query('DELETE FROM event_signups WHERE show_id = ANY($1::text[])', [ids]);
      await pool.query('DELETE FROM event_shows WHERE id = ANY($1::text[])', [ids]);
    },
    async purgeShows(cutoff) {
      await pool.query('DELETE FROM event_signups WHERE show_id IN (SELECT id FROM event_shows WHERE LEAST(ends_at, COALESCE(cancelled_at, ends_at)) < $1)', [cutoff]);
      const r = await pool.query('DELETE FROM event_shows WHERE LEAST(ends_at, COALESCE(cancelled_at, ends_at)) < $1', [cutoff]);
      return r.rowCount;
    },
    async loadShows() {
      const shows = (await pool.query('SELECT * FROM event_shows')).rows;
      const signups = (await pool.query('SELECT * FROM event_signups')).rows;
      const byShow = {}; for (const s of signups) (byShow[s.show_id] = byShow[s.show_id] || []).push(s);
      return shows.map(row => ({ show: row, signups: byShow[row.id] || [] }));
    },
    async getPlayer(id) {
      const r = await pool.query('SELECT id, token, name, district, city, points, look, auth, pos, facts, wallet, wallet_verified AS "walletVerified", joined_at AS "joinedAt", last_seen AS "lastSeen" FROM players WHERE id=$1', [id]);
      return r.rows[0] || null;
    },
    async putPlayer(p) {
      await pool.query(`INSERT INTO players (id, token, name, district, points, look, auth, joined_at, last_seen, pos, city)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO UPDATE SET name=$3, district=$4, look=$6, last_seen=$9, pos=$10, city=$11`, /* points deliberately NOT overwritten: only addPoints/payLudo change them, atomically */
        [p.id, p.token, p.name, p.district, p.points, p.look, p.auth, p.joinedAt, p.lastSeen, p.pos || {}, p.city || 'kerala']);
    },
    async setToken(id, hashed, expectedOld) { await pool.query('UPDATE players SET token=$2 WHERE id=$1 AND token=$3', [id, hashed, expectedOld]); },
    async setPlayerFact(id, key, val) { await pool.query('UPDATE players SET facts = facts || jsonb_build_object($2::text, $3::jsonb) WHERE id=$1', [id, key, JSON.stringify(val)]); },
    async setWallet(id, address, verified) { await pool.query('UPDATE players SET wallet=$2, wallet_verified=$3 WHERE id=$1', [id, address, !!verified]); },
    async founderOrder() { const r = await pool.query('SELECT id FROM players ORDER BY joined_at, id LIMIT 1000'); return r.rows.map(x => x.id); },
    async playerCount() { const r = await pool.query('SELECT count(*)::int AS n FROM players'); return r.rows[0].n; },
    async awardDrop(day, pid, reward) {
      const result = await pool.query(`WITH claim AS (
        INSERT INTO drop_claims (day, player_id) SELECT $1, id FROM players WHERE id=$2
        ON CONFLICT DO NOTHING RETURNING player_id
      ) UPDATE players SET points = LEAST($4, points::bigint + $3)::int
        FROM claim WHERE players.id = claim.player_id`, [day, pid, reward, POINT_CAP]);
      return result.rowCount === 1;
    },
    async dropClaimCount(day) { const r = await pool.query('SELECT count(*)::int AS n FROM drop_claims WHERE day=$1', [day]); return r.rows[0].n; },
    async seasonTop(limit) {
      return (await pool.query(`SELECT id, name, season_one_points AS points FROM players
        WHERE season_one_points IS NOT NULL ORDER BY ${SEASON_ORDER} LIMIT $1`, [limit])).rows;
    },
    async seasonRank(id) {
      const result = await pool.query(`SELECT rank, points FROM (
        SELECT id, season_one_points AS points, (row_number() OVER (ORDER BY ${SEASON_ORDER}))::int AS rank
        FROM players WHERE season_one_points IS NOT NULL
      ) standings WHERE id = $1`, [id]);
      return result.rows[0] || null;
    },
    async getPrivyLink(privyId) { const r = await pool.query('SELECT privy_id, player_id, email FROM privy_links WHERE privy_id=$1', [privyId]); return r.rows[0] || null; },
    async putPrivyLink(privyId, playerId, email) { await pool.query('INSERT INTO privy_links (privy_id, player_id, email) VALUES ($1,$2,$3) ON CONFLICT (privy_id) DO UPDATE SET player_id=$2, email=$3', [privyId, playerId, email]); },
    async privyLinkOfPlayer(playerId) { const r = await pool.query('SELECT privy_id, email FROM privy_links WHERE player_id=$1 LIMIT 1', [playerId]); return r.rows[0] || null; },
    async addPoints(id, delta) {
      const r = await pool.query('UPDATE players SET points = LEAST($3, points::bigint + $2)::int WHERE id=$1 RETURNING points', [id, delta, POINT_CAP]);
      return r.rows[0] ? Number(r.rows[0].points) : null;
    },
    async bumpDistrict(id, playersDelta, pointsDelta) {
      await pool.query(`INSERT INTO districts (id, points, players) VALUES ($1, LEAST($4::int, $3), $2)
        ON CONFLICT (id) DO UPDATE SET points = LEAST($4, districts.points::bigint + $3)::int, players = districts.players + $2`,
        [id, playersDelta, pointsDelta, POINT_CAP]);
    },
    async allPlayers() {
      const r = await pool.query('SELECT id,name,district,city,points,look,auth,pos,joined_at AS "joinedAt",last_seen AS "lastSeen" FROM players ORDER BY points DESC LIMIT 50');
      return r.rows;
    },
    async districtRows() {
      const r = await pool.query('SELECT * FROM districts');
      return r.rows;
    },
    async activeCityCounts(since) {
      const r = await pool.query(`SELECT COALESCE(city, 'kerala') AS city, COUNT(*)::int AS n FROM players WHERE last_seen > $1 GROUP BY 1`, [since]);
      const out = {}; for (const row of r.rows) out[row.city] = row.n; return out;
    },
    async activePlayersInCity(since, city, limit, origin) {
      if (origin) {
        const r = await pool.query(`SELECT id,name,district,city,points,look,pos,last_seen AS "lastSeen" FROM players
          WHERE last_seen > $1 AND COALESCE(city, 'kerala') = $2
          AND jsonb_typeof(pos->'x') = 'number' AND jsonb_typeof(pos->'z') = 'number'
          ORDER BY power((pos->>'x')::double precision - $4, 2) + power((pos->>'z')::double precision - $5, 2), id
          LIMIT $3`, [since, city, limit || 60, origin.x, origin.z]);
        return r.rows;
      }
      const r = await pool.query('SELECT id,name,district,city,points,look,pos,last_seen AS "lastSeen" FROM players WHERE last_seen > $1 AND COALESCE(city, \'kerala\') = $2 ORDER BY last_seen DESC LIMIT $3', [since, city, limit || 60]);
      return r.rows;
    },
    async activePlayersByIds(ids) {
      if (!ids.length) return [];
      const r = await pool.query('SELECT id, city, pos, last_seen AS "lastSeen" FROM players WHERE id = ANY($1::text[])', [ids]);
      return r.rows;
    },
    async bumpCity(id, delta) {
      await pool.query(`INSERT INTO city_stats (id, points) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET points = city_stats.points + $2`, [id, delta]);
    },
    async payLudo(g, playerId, value, district, city) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await c.query('INSERT INTO ludo_games (id, data, updated_at) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING', [g.id, JSON.stringify(Object.assign({}, g, { rewarded: false })), Date.now()]);
        const r = await c.query('SELECT data FROM ludo_games WHERE id=$1 FOR UPDATE', [g.id]);
        if (r.rows[0] && r.rows[0].data.rewarded) { await c.query('ROLLBACK'); return false; }
        await c.query('UPDATE players SET points = LEAST($3, points::bigint + $2)::int WHERE id=$1', [playerId, value, POINT_CAP]);
        if (district !== 'none') await c.query(`INSERT INTO districts (id, points, players) VALUES ($1, LEAST($3::int, $2), 0) ON CONFLICT (id) DO UPDATE SET points = LEAST($3, districts.points::bigint + $2)::int`, [district, value, POINT_CAP]);
        await c.query(`INSERT INTO city_stats (id, points) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET points = city_stats.points + $2`, [city, value]);
        await c.query('UPDATE ludo_games SET data=$2, updated_at=$3 WHERE id=$1', [g.id, JSON.stringify(g), Date.now()]);
        await c.query('COMMIT');
        return true;
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    },
    async addBlock(a, b) { await pool.query('INSERT INTO blocks (blocker, blocked) VALUES ($1,$2) ON CONFLICT DO NOTHING', [a, b]); },
    async removeBlock(a, b) { await pool.query('DELETE FROM blocks WHERE blocker=$1 AND blocked=$2', [a, b]); },
    async blocksOf(a) { const r = await pool.query('SELECT blocked FROM blocks WHERE blocker=$1', [a]); return r.rows.map(x => x.blocked); },
    async blockPairs() { const r = await pool.query('SELECT blocker, blocked FROM blocks'); return r.rows; },
    async isBlockedEither(a, b) { const r = await pool.query('SELECT 1 FROM blocks WHERE (blocker=$1 AND blocked=$2) OR (blocker=$2 AND blocked=$1) LIMIT 1', [a, b]); return r.rowCount > 0; },
    async addDm(sender, recipient, body) { const r = await pool.query('INSERT INTO dm_messages (sender, recipient, body) VALUES ($1,$2,$3) RETURNING id, at', [sender, recipient, body]); return { id: Number(r.rows[0].id), at: new Date(r.rows[0].at).toISOString() }; },
    async dmsBetween(a, b, limit, before) { const r = await pool.query('SELECT id, sender, recipient, body, at, read_at AS "readAt" FROM dm_messages WHERE ((sender=$1 AND recipient=$2) OR (sender=$2 AND recipient=$1)) AND ($4::bigint IS NULL OR id < $4) AND at >= $5 ORDER BY id DESC LIMIT $3', [a, b, limit, before == null ? null : before, new Date(dmCutoff()).toISOString()]); return r.rows.reverse().map(x => ({ id: Number(x.id), sender: x.sender, recipient: x.recipient, body: x.body, at: new Date(x.at).toISOString(), readAt: x.readAt ? new Date(x.readAt).toISOString() : null })); },
    async dmInbox(a,before){
      const r=await pool.query(`WITH visible AS (
        SELECT m.*, CASE WHEN sender=$1 THEN recipient ELSE sender END AS peer
        FROM dm_messages m WHERE (sender=$1 OR recipient=$1) AND at >= $2
      ), latest AS (SELECT DISTINCT ON (peer) * FROM visible ORDER BY peer,id DESC)
      SELECT l.peer AS id,p.name,l.id AS latest_id,l.body,l.at,
        (SELECT count(*)::int FROM visible v WHERE v.peer=l.peer AND v.recipient=$1 AND v.read_at IS NULL) AS unread
      FROM latest l JOIN players p ON p.id=l.peer
      WHERE ($3::bigint IS NULL OR l.id<$3) AND NOT EXISTS
        (SELECT 1 FROM blocks b WHERE (b.blocker=$1 AND b.blocked=l.peer) OR (b.blocker=l.peer AND b.blocked=$1))
      ORDER BY l.id DESC LIMIT 51`,[a,new Date(dmCutoff()).toISOString(),before]);
      return r.rows.map(x=>({id:x.id,name:x.name,latestId:Number(x.latest_id),body:x.body,at:new Date(x.at).toISOString(),unread:x.unread}));
    },
    async hasDmTable() { const r = await pool.query("SELECT to_regclass('public.dm_messages') IS NOT NULL AS ok"); return !!r.rows[0].ok; }, // read-only existence check: OFF never creates the table
    async purgeDms(cutoffMs) { const r = await pool.query('DELETE FROM dm_messages WHERE at < $1', [new Date(cutoffMs).toISOString()]); return r.rowCount || 0; },
    async deleteDm(id, sender) { const r = await pool.query('DELETE FROM dm_messages WHERE id=$1 AND sender=$2', [id, sender]); return (r.rowCount || 0) > 0; },
    async markDmRead(recipient, sender, ids) { if (!ids || !ids.length) return; await pool.query('UPDATE dm_messages SET read_at=now() WHERE recipient=$1 AND sender=$2 AND read_at IS NULL AND id = ANY($3::bigint[])', [recipient, sender, ids]); },
    async unreadDmCounts(a) { const r = await pool.query('SELECT sender, count(*)::int AS n FROM dm_messages WHERE recipient=$1 AND read_at IS NULL AND at >= $2 GROUP BY sender', [a, new Date(dmCutoff()).toISOString()]); return r.rows; },
    async addSocialReport(r) { await pool.query('INSERT INTO reports (reporter, target, category, reason) VALUES ($1,$2,$3,$4)', [r.reporter, r.target, r.category, r.reason]); },
    async addReport(r) { await pool.query('INSERT INTO voice_reports (reporter, target, room, reason, at) VALUES ($1,$2,$3,$4,$5)', [r.reporter, r.target, r.room, r.reason, r.at]); },
    async saveGame(g) { await pool.query('INSERT INTO ludo_games (id, data, updated_at) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET data=$2, updated_at=$3', [g.id, JSON.stringify(g), Date.now()]); },
    async deleteGame(id) { await pool.query('DELETE FROM ludo_games WHERE id=$1', [id]); },
    async loadGames() { const r = await pool.query('SELECT data FROM ludo_games WHERE updated_at > $1', [Date.now() - 60 * 60000]); return r.rows.map(x => x.data); },
    async cityRows() {
      const r = await pool.query('SELECT id, points FROM city_stats');
      return r.rows.map(x => ({ id: x.id, points: Number(x.points) }));
    },
  };
}

function highestDmId(list) {
  let m = 0;
  if (!list) return m;
  for (let i = 0; i < list.length; i++) {
    const id = list[i] && list[i].id;
    if (typeof id === 'number' && id > m) m = id;
  }
  return m;
}
function initJson(file) {
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = null; }
  if (!data || !data.players || !data.districts) data = { players: {}, districts: {} };
  if (Array.isArray(data.dms) && data.dms.length) data.dmSeq = Math.max(data.dmSeq || 0, highestDmId(data.dms)); // id high-water is seeded at load, before any retention purge can remove the highest ids (legacy files have no dmSeq)
  const save = () => {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  };
  function recordSeasonScore(p) {
    if (Date.now() < SEASON_END && Date.parse(p.joinedAt) < SEASON_END) p.seasonOnePoints = p.points;
  }
  if (Date.now() < SEASON_END) {
    const missing = Object.values(data.players).filter(p => p.seasonOnePoints == null && Date.parse(p.joinedAt) < SEASON_END);
    for (const p of missing) recordSeasonScore(p);
    if (missing.length) save();
  }
  function seasonRows() {
    return Object.values(data.players).filter(p => p.seasonOnePoints != null).sort((a, b) =>
      b.seasonOnePoints - a.seasonOnePoints || Date.parse(a.joinedAt) - Date.parse(b.joinedAt) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return {
    kind: 'json-file (development only - not durable on Heroku)',
    async getPlayer(id) { return data.players[id] || null; },
    async putPlayer(p) {
      const old = data.players[p.id];
      if (!old) recordSeasonScore(p);
      data.players[p.id] = old ? { ...p, points: old.points, seasonOnePoints: old.seasonOnePoints } : p;
      save();
    },
    async setToken(id, hashed, expectedOld) { const p = data.players[id]; if (p && p.token === expectedOld) { p.token = hashed; save(); } },
    async setPlayerFact(id, key, val) { const p = data.players[id]; if (p) { p.facts = Object.assign({}, p.facts || {}, { [key]: val }); save(); } },
    async setWallet(id, address, verified) { const p = data.players[id]; if (p) { p.wallet = address; p.walletVerified = !!verified; save(); } },
    async founderOrder() { return Object.values(data.players).sort((x, y) => String(x.joinedAt).localeCompare(String(y.joinedAt)) || String(x.id).localeCompare(String(y.id))).slice(0, 1000).map(p => p.id); },
    async playerCount() { return Object.keys(data.players).length; },
    async awardDrop(day, pid, reward) {
      const player = data.players[pid];
      const claims = data.drops?.[day] || {};
      if (!player || claims[pid]) return false;
      const updated = { ...player, points: Math.min(POINT_CAP, Number(player.points) + reward) };
      recordSeasonScore(updated);
      data.drops ??= {};
      data.drops[day] = claims;
      claims[pid] = 1;
      data.players[pid] = updated;
      try { save(); }
      catch (error) {
        delete claims[pid];
        data.players[pid] = player;
        throw error;
      }
      return true;
    },
    async dropClaimCount(day) { return Object.keys(((data.drops || {})[day]) || {}).length; },
    async seasonTop(limit) {
      return seasonRows().slice(0, limit).map(p => ({ id: p.id, name: p.name, points: p.seasonOnePoints }));
    },
    async seasonRank(id) {
      const rows = seasonRows(), index = rows.findIndex(p => p.id === id);
      return index < 0 ? null : { rank: index + 1, points: rows[index].seasonOnePoints };
    },
    async getPrivyLink(privyId) { const l = (data.privy || {})[privyId]; return l ? { privy_id: privyId, player_id: l.player_id, email: l.email } : null; },
    async putPrivyLink(privyId, playerId, email) { data.privy = data.privy || {}; data.privy[privyId] = { player_id: playerId, email }; save(); },
    async privyLinkOfPlayer(playerId) { for (const [k, l] of Object.entries(data.privy || {})) if (l.player_id === playerId) return { privy_id: k, email: l.email }; return null; },
    async addPoints(id, delta) { const p = data.players[id]; if (!p) return null; p.points = Math.min(POINT_CAP, Number(p.points) + delta); recordSeasonScore(p); save(); return p.points; },
    async bumpDistrict(id, playersDelta, pointsDelta) {
      if (!data.districts[id]) data.districts[id] = { id, points: 0, players: 0 };
      data.districts[id].players += playersDelta;
      data.districts[id].points = Math.min(POINT_CAP, data.districts[id].points + pointsDelta);
      save();
    },
    async allPlayers() {
      return Object.values(data.players).sort((a, b) => b.points - a.points).slice(0, 50);
    },
    async districtRows() { return Object.values(data.districts); },
    async activeCityCounts(since) { const out = {}; for (const p of Object.values(data.players)) if (Number(p.lastSeen) > since) { const c = p.city || 'kerala'; out[c] = (out[c] || 0) + 1; } return out; },
    async activePlayersInCity(since, city, limit, origin) {
      let rows = Object.values(data.players).filter(p => Number(p.lastSeen) > since && (p.city || 'kerala') === city);
      if (origin) rows = rows.filter(p => p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z)).sort((a,b) => ((a.pos.x-origin.x)**2+(a.pos.z-origin.z)**2)-((b.pos.x-origin.x)**2+(b.pos.z-origin.z)**2) || a.id.localeCompare(b.id));
      return rows.slice(0, limit || 60);
    },
    async activePlayersByIds(ids) { const set = new Set(ids); return Object.values(data.players).filter(p => set.has(p.id)); },
    async bumpCity(id, delta) { data.cities = data.cities || {}; data.cities[id] = (data.cities[id] || 0) + delta; save(); },
    async payLudo(g, playerId, value, district, city) {
      const p = data.players[playerId]; if (!p) return false;
      p.points = Math.min(POINT_CAP, Number(p.points) + value);
      recordSeasonScore(p);
      if (district !== 'none') { if (!data.districts[district]) data.districts[district] = { id: district, points: 0, players: 0 }; data.districts[district].points = Math.min(POINT_CAP, data.districts[district].points + value); }
      data.cities = data.cities || {}; data.cities[city] = (data.cities[city] || 0) + value;
      save(); return true;
    },
    async addBlock(a, b) { data.blocks = data.blocks || {}; data.blocks[a] = data.blocks[a] || {}; data.blocks[a][b] = 1; save(); },
    async removeBlock(a, b) { if (data.blocks && data.blocks[a]) delete data.blocks[a][b]; save(); },
    async blocksOf(a) { return Object.keys((data.blocks || {})[a] || {}); },
    async blockPairs() { const out = []; for (const [a, m] of Object.entries(data.blocks || {})) for (const b of Object.keys(m)) out.push({ blocker: a, blocked: b }); return out; },
    async isBlockedEither(a, b) { const m = data.blocks || {}; return !!((m[a] && m[a][b]) || (m[b] && m[b][a])); },
    async addDm(sender, recipient, body) { data.dms = data.dms || []; if (data.dmSeq == null) data.dmSeq = highestDmId(data.dms); const id = ++data.dmSeq; const at = new Date().toISOString(); data.dms.push({ id, sender, recipient, body, at, readAt: null }); save(); return { id, at }; },
    async dmsBetween(a, b, limit, before) { return (data.dms || []).filter(m => ((m.sender === a && m.recipient === b) || (m.sender === b && m.recipient === a)) && (before == null || m.id < before) && new Date(m.at).getTime() >= dmCutoff()).slice(-limit); }, // expired messages are never returned, even before the sweep physically deletes them
    async dmInbox(a,before){
      const peers=new Map();
      for(const m of data.dms||[]){if((m.sender!==a&&m.recipient!==a)||new Date(m.at).getTime()<dmCutoff())continue;
        const id=m.sender===a?m.recipient:m.sender;if(!data.players[id]||(data.blocks?.[a]?.[id]||data.blocks?.[id]?.[a]))continue;
        let row=peers.get(id);if(!row){row={id,name:data.players[id].name,latestId:0,body:'',at:null,unread:0};peers.set(id,row);}
        if(m.recipient===a&&!m.readAt)row.unread++;
        if(m.id>row.latestId)Object.assign(row,{latestId:m.id,body:m.body,at:m.at});
      }
      return [...peers.values()].filter(r=>before==null||r.latestId<before).sort((a,b)=>b.latestId-a.latestId).slice(0,51);
    },
    async hasDmTable() { return Array.isArray(data.dms) && data.dms.length > 0; },
    async purgeDms(cutoffMs) { const n0 = (data.dms || []).length; data.dms = (data.dms || []).filter(m => new Date(m.at).getTime() >= cutoffMs); if (data.dms.length !== n0) save(); return n0 - data.dms.length; },
    async deleteDm(id, sender) { const n0 = (data.dms || []).length; data.dms = (data.dms || []).filter(m => !(m.id === id && m.sender === sender)); if (data.dms.length !== n0) { save(); return true; } return false; },
    async markDmRead(recipient, sender, ids) { if (!ids || !ids.length) return; const set = new Set(ids); for (const m of data.dms || []) if (set.has(m.id) && m.recipient === recipient && m.sender === sender && !m.readAt) m.readAt = new Date().toISOString(); save(); },
    async unreadDmCounts(a) { const n = {}; for (const m of data.dms || []) if (m.recipient === a && !m.readAt && new Date(m.at).getTime() >= dmCutoff()) n[m.sender] = (n[m.sender] || 0) + 1; return Object.entries(n).map(([sender, n2]) => ({ sender, n: n2 })); },
    async addSocialReport(r) { data.socialReports = data.socialReports || []; data.socialReports.push({ ...r, at: new Date().toISOString() }); save(); },
    async addReport(r) { data.reports = data.reports || []; data.reports.push(r); save(); },
    async saveGame() {}, async deleteGame() {}, async loadGames() { return []; },
    // stage shows stay in-memory on the dev store: no showStore flag, so the API reports durable: false
    async saveShow() {}, async saveSignup() {}, async removeSignup() {}, async syncSignups() {}, async deleteShows() {}, async purgeShows() { return 0; }, async loadShows() { return []; },
    async cityRows() { return Object.entries(data.cities || {}).map(([id, points]) => ({ id, points })); },
  };
}


/* ---- Ludo (in-memory, resets when the server restarts) ---- */
const ludoGames = new Map(), playerGame = new Map();
const echoGames = new Map(), playerEcho = new Map(); // Echo Dance: in-memory only (games last minutes; nothing saved)
const freezeGames = new Map(), playerFreeze = new Map(); // Freeze Beat: same in-memory lifetime rules
const LUDO_WIN_HUMAN = 25, LUDO_WIN_COMPUTER = 10;
const gameKey = g => [g.rev, g.status, g.turn, g.phase, g.turnAt, g.botAt, g.rewarded, g.players[1] && g.players[1].pid].join('|');
async function persistGame(g) {
  const k = gameKey(g);
  if (g._k === k) return;
  g._k = k;
  try { await store.saveGame(g); } catch (e) { console.error('ludo save failed', e.message); }
}
async function loadLudo() {
  try {
    for (const g of await store.loadGames()) {
      ludoGames.set(g.id, g);
      for (const p of g.players) if (p && !p.bot && g.status !== 'finished') playerGame.set(p.pid, g.id);
      if (g.status === 'finished') for (const p of g.players) if (p && !p.bot && !playerGame.has(p.pid)) playerGame.set(p.pid, g.id);
    }
    console.log('ludo games restored:', ludoGames.size);
  } catch (e) { console.error('ludo load failed', e.message); }
}

async function loadEvents() {
  try {
    const now = Date.now(), cut = now - Events.LIMITS.keepEndedMs, rows = await store.loadShows();
    let restored = 0;
    for (const { show, signups } of rows) {
      if (Math.min(+show.ends_at, show.cancelled_at != null ? +show.cancelled_at : +show.ends_at) <= cut) continue; // past the 10-minute keep window; purged below
      const e = Events.fromRow(show, signups);
      eventsDb.set(e.id, e); restored++;
    }
    await store.purgeShows(cut); // retention: delete rows 10 minutes after end/cancel
    if (restored) console.log('events: restored', restored, 'show(s) from', store.kind);
  } catch (err) { console.error('events restore failed (shows run in-memory only):', err.message); }
}
function sweepGames(now) {
  for (const [id, g] of ludoGames) {
    const old = g.status === 'finished' ? now - g.turnAt > 10 * 60000 : g.status === 'waiting' ? now - g.created > Ludo.WAIT_MS : now - g.turnAt > 30 * 60000;
    if (old) { ludoGames.delete(id); store.deleteGame(id).catch(() => {}); for (const p of g.players) if (p && playerGame.get(p.pid) === id) playerGame.delete(p.pid); }
  }
}
const paying = new Set();
async function ludoReward(g, player) {
  if (!g || g.status !== 'finished' || g.rewarded || paying.has(g.id)) return;
  paying.add(g.id);
  try {
    const w = g.players[g.winner];
    if (!w || w.bot) { g.rewarded = true; await persistGame(g); return; }
    const winner = w.pid === player.id ? player : await store.getPlayer(w.pid);
    if (!winner) { g.rewarded = true; await persistGame(g); return; }
    const value = g.players.some(p => p && p.bot) ? LUDO_WIN_COMPUTER : LUDO_WIN_HUMAN;
    // paid marker and points credit commit together (one DB transaction on Postgres)
    const done = Object.assign({}, g, { rewarded: true, reward: { pid: w.pid, points: value } });
    delete done._k;
    const paid = await store.payLudo(done, winner.id, value, winner.district, winner.city || 'kerala');
    g.rewarded = true; g.reward = done.reward; g._k = null;
  } finally { paying.delete(g.id); }
}


/* ---- Voice rooms (signalling only; audio is peer-to-peer WebRTC, nothing recorded) ---- */
const VOICE_ENABLED = process.env.VOICE_ENABLED === '1';
const TURN_STATIC_SECRET = process.env.TURN_STATIC_SECRET || 'openrelayprojectsecret'; // Open Relay public static-auth secret (published at metered.ca/tools/openrelay); override when a dedicated TURN exists
// Mesh cost grows per member: every client connects to every other client, so each extra member
// is one more audio upload and one more decoder on every device, and every join bursts SDP+ICE
// signals against the 40 signals/s rate limit. 8 doubles the room while staying phone-friendly.
// A bigger city crowd needs a proximity subset or a media server, not a bigger mesh.
const VOICE_MAX = Math.max(2, Math.min(50, Number(process.env.VOICE_MAX) || 50)), VOICE_TTL = 15000; // room size cap; each member still hears only their VOICE_HEAR nearest
const VOICE_HEAR = Math.max(1, Math.min(24, Number(process.env.VOICE_HEAR) || 12)); // global voice room (Dec 1): a member hears everyone in the room up to this cap; beyond it a deterministic tie-break picks
const VOICE_INBOUND = Math.max(VOICE_HEAR, Math.min(24, Number(process.env.VOICE_INBOUND) || 12)); // cap on total connections per member so a dense pile can't force unbounded uploads
const LIVEKIT_URL = process.env.LIVEKIT_URL || '', LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || '', LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || '';
const VOICE_TRANSPORT = process.env.VOICE_TRANSPORT || ((LIVEKIT_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET) ? 'livekit' : 'p2p'); /* livekit = media through LiveKit Cloud SFU; p2p = the original WebRTC mesh (one-flag fallback) */
function livekitAccessToken(identity, name, room, canPublish) { /* LiveKit access token: HS256 JWT, grants under the video claim (livekit-server-sdk format), 1h TTL */
  const now = Math.floor(Date.now() / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ iss: LIVEKIT_API_KEY, sub: String(identity), name: String(name || ''), iat: now, nbf: now - 10, exp: now + 3600, video: { roomJoin: true, room, canPublish: !!canPublish, canSubscribe: true, canPublishData: false } });
  return head + '.' + crypto.createHmac('sha256', LIVEKIT_API_SECRET).update(head).digest('base64url');
}

// ---- abuse limits (in-memory, per dyno; generous for real play) ----
const collectRate = new Map(), joinRate = new Map();
// ping write-amplification protection: every allowed ping is a store read + write, so bound them.
// Two layers: pre-auth per-IP (bounds total ping traffic incl. invalid tokens, no ID lookup so no
// auth oracle), post-auth per-player (a caller must hold the player's token to touch that bucket,
// so an unauthenticated caller cannot exhaust a KNOWN player's quota). Residual risks, accepted:
// - one hostile user on a shared NAT can exhaust the whole network's IP bucket with tokenless
//   invalid requests (no tokens needed) and 429 everyone behind it until the window slides;
// - below the IP ceiling, invalid-token pings still cost one getPlayer SELECT each;
// - a >MAX_KEYS fresh-key flood (distinct router-set IPs) evicts legit IP buckets fail-open.
// hit() lives in ratelimit.js with a hard memory bound; each protection has its OWN map, so a
// flood on one bucket family cannot evict another family's entries.
const pingIpRate = new Map(), pingPlayerRate = new Map();
const PING_RL_WIN = Number(process.env.PING_RL_WIN) || 10000, PING_RL_PLAYER = Math.max(5, Number(process.env.PING_RL_PLAYER) || 45), PING_RL_IP = Math.max(20, Number(process.env.PING_RL_IP) || 1000);
const { hit, clientIpFrom } = require('./ratelimit');
const clientIp = req => clientIpFrom(req.socket.remoteAddress, req.headers['x-forwarded-for'], process.env.TRUST_PROXY);

// ---- server-owned pickup supply: the server decides what each slot is worth ----
const ITEM_WEIGHTS = [['flower', .42], ['mango', .3], ['jackfruit', .16], ['umbrella', .09], ['banana', .03]];
const pickupSlots = new Map(); // playerId -> { city, slots: [{ id, item, spot, jx, jz, ready }] }
const legacyPlayers = new Map();
const SLOT_COUNT = 40, LEGACY_MODE = process.env.LEGACY_COLLECT || 'full'; // full = existing behaviour (default until a communicated transition). flat: old clients still score but only LEGACY_FLAT points, whatever item they claim; off: 410; full: old behaviour (never default)
const LEGACY_FLAT = 5
function rollItem() { let r = Math.random(), t = ITEM_WEIGHTS.reduce((a, b) => a + b[1], 0); r *= t; for (const [n, w] of ITEM_WEIGHTS) { r -= w; if (r <= 0) return n; } return 'flower'; }
// Tokens at rest: "h:<sha256>" (hashed) or the legacy plaintext. Verification accepts both; HASH_TOKENS=1 makes new joins
// hashed and upgrades legacy rows one by one when their owner next authenticates (no bulk migration, nothing becomes unrecoverable for the user).
const HASH_TOKENS = process.env.HASH_TOKENS === '1';
const hashToken = t => 'h:' + crypto.createHash('sha256').update(String(t)).digest('hex');
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function checkToken(stored, header) {
  const h = String(header || ''); if (!h.startsWith('Bearer ')) return null;
  const given = h.slice(7);
  if (String(stored).startsWith('h:')) return safeEq(hashToken(given), stored) ? 'hashed' : null;
  return safeEq(given, stored) ? 'legacy' : null;
}
const SPOTS = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'spots.json'), 'utf8')); } catch { return {}; } })();
const PICK_RADIUS = 4.5, MAX_SPEED = 24, SPEED_SLACK = 12; // world units, units/second (car = 15)
const tracks = new Map(); // playerId -> { x, z, t, city } last accepted position
// Pickup spots never land on a stage platform or its ramp: collecting there collides with shows
// (vehicles already refuse the stage). Audience court and open ground stay collectible. Slots are
// in-memory and reference spots by index, so filter once at boot (indices stay stable per process).
const spotsFiltered = new Map();
function spotsOf(city) {
  let f = spotsFiltered.get(city); if (f) return f;
  const all = SPOTS[city] || [], st = (Events.STAGES || {})[city];
  f = !st ? all : all.filter(p => {
    const onPlat = Math.abs(p[0] - st.x) < st.w / 2 + .5 && Math.abs(p[1] - st.z) < st.d / 2 + .5;
    const rz = p[1] - (st.z + st.d / 2), onRamp = Math.abs(p[0] - st.x) < 3 && rz >= 0 && rz <= (st.ramp || 3) + .5;
    return !onPlat && !onRamp;
  });
  spotsFiltered.set(city, f); return f;
}
function newSlot(id, now, delayMs, city, taken) {
  const n = spotsOf(city).length; let spot = Math.floor(Math.random() * n);
  if (taken && taken.has(spot)) { // never assign a taken spot: pick uniformly among the free ones
    const free = [];
    for (let i = 0; i < n; i++) if (!taken.has(i)) free.push(i);
    if (free.length) spot = free[Math.floor(Math.random() * free.length)];
  }
  return { id, item: rollItem(), spot, ready: now + delayMs };
}
function slotView(sl, city) { const p = spotsOf(city)[sl.spot] || [0, 0]; return { id: sl.id, item: sl.item, points: ITEMS[sl.item], spot: sl.spot, x: p[0], z: p[1] }; }
function slotsFor(pid, city, now) {
  let e = pickupSlots.get(pid);
  if (!e) { e = { byCity: {}, touched: now }; pickupSlots.set(pid, e); }
  e.touched = now;
  if (!e.byCity[city]) {
    const taken = new Set(), count = Math.min(SLOT_COUNT, spotsOf(city).length), arr = [];
    for (let i = 0; i < count; i++) { const sl = newSlot(i, now, 0, city, taken); taken.add(sl.spot); arr.push(sl); }
    e.byCity[city] = arr; // kept per city, so switching city cannot refresh cooldowns
  }
  if (pickupSlots.size > 5000) for (const [k, v] of pickupSlots) if (v.touched < now - 3600000) { pickupSlots.delete(k); tracks.delete(k); }
  return e.byCity[city];
}
// position claims come from the client. Reject jumps faster than anyone can move; keep the last accepted point.
function trackPos(pid, city, x, z, now) {
  const t = tracks.get(pid);
  if (!t || t.city !== city) { tracks.set(pid, { x, z, t: now, city }); return t ? 'moved-city' : 'first'; }
  const dt = Math.min(60, Math.max(0, (now - t.t) / 1000));
  if (Math.hypot(x - t.x, z - t.z) > MAX_SPEED * dt + SPEED_SLACK) return 'too-fast';
  t.x = x; t.z = z; t.t = now; return 'ok';
}
let legacyCollects = 0; const rejects = { near: 0, fast: 0, ping: 0 };
let voiceDiagN = 0;
const dmHits = new Map(), reportHits = new Map(), blockHits = new Map();
const dmCutoff = () => Date.now() - DM_RETENTION_DAYS * 86400000; // reads, unread counts and the sweep all use this one cutoff
const REPORT_CATEGORIES = ['harassment', 'spam', 'hate', 'sexual', 'cheating', 'other'], DM_MAX = 500, DM_RETENTION_DAYS = Number.isFinite(Number(process.env.DM_RETENTION_DAYS)) && Number(process.env.DM_RETENTION_DAYS) > 0 && Number(process.env.DM_RETENTION_DAYS) <= 3650 ? Number(process.env.DM_RETENTION_DAYS) : 14, dmPurgeState = { lastOkAt: null, lastError: null, failures: 0, deleted: 0 }, // BUILDER'S PROPOSED DEFAULT, NOT AN APPROVED POLICY (the user's Oct 28 12:17 reply gave no number; main read it as delegating the pick and must confirm): DMs are deleted this many days after they were sent
   DM_RATE = Math.max(1, Number(process.env.DM_RATE_MAX) || 20); // proposal values, not policy (DM_RATE_MAX lets tests send 51+)
const privateCalls=require('./private-calls').createCalls();
const voiceRooms = new Map(), voiceOf = new Map(), voiceRate = new Map();
function voiceSweep(now) {
  privateCalls.sweep(now);
  //290 expired transient diagnostics/rate windows must not grow across departed players.
  for (const [pid, rate] of voiceRate) if (now - rate.t > 1000) voiceRate.delete(pid);
  for (const [pid, at] of voiceDrops) if (now - at >= 60000) voiceDrops.delete(pid);
  for (const [room, m] of voiceRooms) {
    for (const [pid, v] of m) if (now - v.last > VOICE_TTL) {const call=privateCalls.endPlayer(pid,now);if(call){voiceLeave(call.from);voiceLeave(call.to);} m.delete(pid); voiceOf.delete(pid); }
    if (!m.size) voiceRooms.delete(room);
  }
}
function voiceLeave(pid) {
  const room = voiceOf.get(pid); voiceOf.delete(pid);
  const m = room && voiceRooms.get(room); if (m) { m.delete(pid); if (!m.size) voiceRooms.delete(room); }
}
// one symmetric connect graph per room per view: an edge exists when either member hears the other.
// Degree is capped (VOICE_INBOUND) so a dense pile can't force unbounded uploads: a member's own hear edges are always
// kept; excess inbound edges drop the best-connected (then farthest) hearer first, so sparse neighbours keep theirs.
// A trimmed edge disappears from BOTH views within a poll, so no required hear edge silently dies one-sided.
function voiceGraph(m, cityId) {
  const ids = [...m.keys()];
  const posOf = id => { const t = tracks.get(id); return t && t.city === cityId && isFinite(t.x) && isFinite(t.z) ? { x: t.x, z: t.z } : null; };
  const dist = (a, b) => { const pa = posOf(a), pb = posOf(b); return pa && pb ? Math.hypot(pa.x - pb.x, pa.z - pb.z) : 1e9; };
  // distance ties (dense piles) break on a per-hearer pair hash, not insertion order: spreads wanted-hear across the
  // pile so the degree cap is shared instead of stranding late joiners; deterministic per poll (no flapping).
  const tie = (a, b) => { const s = a + ':' + b; let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b); h ^= h >>> 16; return h; }; // avalanche mix so numeric id suffixes don't correlate rankings
  const hear = new Map();
  for (const id of ids) hear.set(id, ids.filter(o => o !== id).sort((a, b) => dist(id, a) - dist(id, b) || tie(id, a) - tie(id, b)).slice(0, VOICE_HEAR));
  const deg = new Map(ids.map(id => [id, new Set(hear.get(id))]));
  for (const a of ids) for (const b of hear.get(a)) deg.get(b).add(a);
  for (const id of ids) {
    const s = deg.get(id);
    if (s.size <= VOICE_INBOUND) continue;
    const inb = [...s].filter(d => hear.get(id).indexOf(d) < 0).sort((x, y) => deg.get(y).size - deg.get(x).size || dist(id, y) - dist(id, x));
    for (const d of inb) { if (s.size <= VOICE_INBOUND) break; s.delete(d); deg.get(d).delete(id); }
  }
  return { hear, deg, posOf };
}
let blockCache = { t: 0, pairs: new Set() };
async function blockedSet(pid, ids) { // ids in `ids` that are blocked either way with pid (5 s cache; SOCIAL only)
  if (!SOCIAL) return new Set();
  const now = Date.now();
  if (now - blockCache.t > 5000) { const rows = await store.blockPairs(); blockCache = { t: now, pairs: new Set(rows.map(r => r.blocker + '|' + r.blocked)) }; }
  return new Set(ids.filter(o => blockCache.pairs.has(pid + '|' + o) || blockCache.pairs.has(o + '|' + pid)));
}
function voiceView(room, pid, hide) {
  hide = hide || new Set();
  const m = voiceRooms.get(room) || new Map();
  const members = [...m].filter(([id]) => !hide.has(id)).map(([id, v]) => ({ id, name: v.name, listenOnly: v.listenOnly }));
  // global voice room (Dec 1 user request): a member hears everyone in the room up to VOICE_HEAR; no proximity gating
  // or spatial mixing. Positions only serve as a deterministic overflow tie-break when the room exceeds the cap.
  const g = voiceGraph(m, room === 'world' ? null : room.slice(5));
  const conn = g.deg.get(pid) || new Set();
  const hear = (g.hear.get(pid) || []).filter(id => conn.has(id) && !hide.has(id)); // audible = wanted AND connected
  const inbound = [...conn].filter(id => hear.indexOf(id) < 0 && !hide.has(id));
  const pos = {}; for (const id of hear) { const p = g.posOf(id); if (p) pos[id] = [+p.x.toFixed(1), +p.z.toFixed(1)]; }
  return { room, max: room.startsWith('dm:') ? 2 : VOICE_MAX, hearMax: VOICE_HEAR, members, hear, inbound, pos, me: pid };
}

/* ---------------- helpers ---------------- */

const districtKey = id => (DISTRICTS.find(d => d[0] === id) || [null])[0];

/* look: allowlist of small integers (live data holds exactly preset/skin/hair/hairColor). A field is only changed by a valid in-range
   integer (number or digit string); anything else (negative, NaN, float, object, out of range) is ignored and the current choice is kept, never clamped to a different style. */
const LOOK_MAX = { preset: 7, skin: 7, hair: 7, hairColor: 3, outfit: 14, outfitVar: 2 };
const LOOK_DEFAULT = { preset: 0, skin: 3, hair: 0, hairColor: 0 };
function cleanLook(raw, base) {
  const out = {};
  const keep = base && typeof base === 'object' ? base : {};
  for (const k of Object.keys(LOOK_MAX)) {
    const v = keep[k];
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= LOOK_MAX[k]) out[k] = v; else if (k in LOOK_DEFAULT) out[k] = LOOK_DEFAULT[k];
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const k of Object.keys(LOOK_MAX)) {
    const v = raw[k];
    const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d{1,2}$/.test(v) ? Number(v) : NaN);
    if (Number.isInteger(n) && n >= 0 && n <= LOOK_MAX[k]) out[k] = n;
  }
  return out;
}
function publicPlayer(p) {
  return { id: p.id, name: p.name, district: p.district, city: p.city || 'kerala', points: Number(p.points), look: p.look, auth: p.auth, wallet: p.wallet || null, walletVerified: Boolean(p.walletVerified), joinedAt: p.joinedAt, founder: (typeof founderCache !== 'undefined' && founderCache.map.get(p.id)) || null, pilot: Boolean(p.facts && p.facts.flew) };
}

/* ---- Season 1: founder numbers, daily drop, public season board (Dec 2). Points only: no payouts, no on-chain spend. ---- */
const state_transit_guard = b => Boolean(b && b.y > 3); // airborne/flight pings never claim
const { makeAttestor } = require('./badge-attest.js');
const BADGES_ADDRESS = /^0x[0-9a-fA-F]{40}$/.test(process.env.BADGES_ADDRESS || '') ? process.env.BADGES_ADDRESS : '';
const TOKEN_FACTORY_ADDRESS = /^0x[0-9a-fA-F]{40}$/.test(process.env.TOKEN_FACTORY_ADDRESS || '') ? process.env.TOKEN_FACTORY_ADDRESS : '';
const SEASON_ADDRESS = /^0x[0-9a-fA-F]{40}$/.test(process.env.SEASON_ADDRESS || '') ? process.env.SEASON_ADDRESS : '';
let seasonSigner = null; try { seasonSigner = makeAttestor(process.env.BADGE_ATTESTOR_KEY, SEASON_ADDRESS, 'Vagro Season'); } catch { seasonSigner = null; }
let badgeAttestor = null; try { badgeAttestor = makeAttestor(process.env.BADGE_ATTESTOR_KEY, BADGES_ADDRESS); } catch { badgeAttestor = null; }
const BADGE_DEFS = [
  { id: 1, name: 'Season 1 Founder', rule: 'Awarded to the first 1000 explorers of Season 1.', ok: (p, f) => Boolean(f) },
  { id: 2, name: 'Wayfarer', rule: 'Earn 100 points in Season 1.', ok: p => Number(p.points) >= 100 },
  { id: 3, name: 'Voyager', rule: 'Earn 500 points in Season 1.', ok: p => Number(p.points) >= 500 },
  { id: 4, name: 'Legend', rule: 'Earn 1000 points in Season 1.', ok: p => Number(p.points) >= 1000 },
  { id: 5, name: 'Pilot', rule: 'Fly a plane or helicopter above 10 m.', ok: p => Boolean(p.facts && p.facts.flew) }
];
const attestHits = new Map();
const hubPriceCache = { at: 0, body: null };
const montraCache = { at: 0, body: null, cfg: null };
const FOUNDER_CAP = 1000, DROP_REWARD = 100, DROP_RADIUS = 7;
let founderCache = { at: 0, map: new Map() };
async function founderMap() {
  if (Date.now() - founderCache.at < 60e3 && founderCache.map.size) return founderCache.map;
  try { const ids = await store.founderOrder(); const m = new Map(); ids.forEach((id, i) => m.set(id, i + 1)); founderCache = { at: Date.now(), map: m }; } catch { founderCache.at = Date.now(); }
  return founderCache.map;
}
const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
function dropOfDay(day = utcDay()) { // deterministic from the date: same drop for everyone, no storage needed
  const keys = CITIES.map(c => c[0]).filter(id => Array.isArray(SPOTS[id]) && SPOTS[id].length);
  const h = crypto.createHash('sha256').update('vagro-drop:' + day).digest();
  const city = keys[h.readUInt32BE(0) % keys.length], list = SPOTS[city], spot = list[h.readUInt32BE(4) % list.length];
  const c = CITIES.find(x => x[0] === city);
  const endsAt = Date.parse(day + 'T00:00:00Z') + 86400e3;
  return { day, city, cityName: c ? c[1] : city, x: spot[0], z: spot[1], reward: DROP_REWARD, radius: DROP_RADIUS, endsAt };
}
const PRIVY_TICKET_KEY = crypto.createHash('sha256').update('vagro-ticket|' + (process.env.PRIVY_APP_SECRET || crypto.randomBytes(16).toString('hex'))).digest('hex'); // derived from the secret: survives restarts
/* ---- Privy email sign-in (Dec 2): link a verified email to an explorer, or recover it on another device.
   The App Secret (PRIVY_APP_SECRET) is only ever read here on the server, never sent to the browser. ---- */
const PRIVY_APP_ID = process.env.PRIVY_APP_ID || 'cmx54i6kt01je0gjh5s3vz9zy';
const PRIVY_APP_SECRET = process.env.PRIVY_APP_SECRET || '';
const PRIVY_ON = Boolean(PRIVY_APP_SECRET);
const PRIVY_HEADERS = { 'content-type': 'application/json', 'privy-app-id': PRIVY_APP_ID, 'privy-client': 'vagro-server:1.0', origin: 'https://www.vagro.xyz' };
let privyJwks = { at: 0, keys: [] };
async function privyKeys() {
  if (Date.now() - privyJwks.at < 3600e3 && privyJwks.keys.length) return privyJwks.keys;
  const r = await fetch('https://auth.privy.io/api/v1/apps/' + PRIVY_APP_ID + '/jwks.json');
  const j = await r.json();
  privyJwks = { at: Date.now(), keys: Array.isArray(j.keys) ? j.keys : [] };
  return privyJwks.keys;
}
const b64u = x => Buffer.from(String(x).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
async function privyVerifyJwt(token) { // ES256 signature + iss/aud/exp checks; returns the Privy user id (did:privy:...) or null
  try {
    const [h, p, sig] = String(token).split('.');
    if (!h || !p || !sig) return null;
    const head = JSON.parse(b64u(h).toString()); const claims = JSON.parse(b64u(p).toString());
    if (head.alg !== 'ES256') return null;
    const key = (await privyKeys()).find(k => k.kid === head.kid);
    if (!key) return null;
    const ok = crypto.verify('sha256', Buffer.from(h + '.' + p), { key: crypto.createPublicKey({ key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, b64u(sig));
    if (!ok) return null;
    if (claims.iss !== 'privy.io' || claims.aud !== PRIVY_APP_ID || !(claims.exp * 1000 > Date.now())) return null;
    return /^did:privy:/.test(claims.sub || '') ? claims.sub : null;
  } catch { return null; }
}
async function privyUser(did) { // server-side lookup with the App Secret: confirms the account and its verified email
  const r = await fetch('https://auth.privy.io/api/v1/users/' + encodeURIComponent(did), { headers: Object.assign({}, PRIVY_HEADERS, { authorization: 'Basic ' + Buffer.from(PRIVY_APP_ID + ':' + PRIVY_APP_SECRET).toString('base64') }) });
  if (!r.ok) return null;
  return r.json();
}
const privyHits = new Map();
function privyLimited(ip, kind, max) {
  const k = kind + ':' + ip, now = Date.now(); const a = (privyHits.get(k) || []).filter(t => now - t < 10 * 60e3);
  a.push(now); privyHits.set(k, a); if (privyHits.size > 5000) privyHits.clear();
  return a.length > max;
}
function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  }, headers || {}));
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

const { readBody } = require('./read-body');

const MIME = { '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.webp': 'image/webp', '.woff2': 'font/woff2' };

/* ---- secp256k1 recovery + keccak-256 (vendored js-sha3, MIT) for verified wallet sign-in on Elysium (Dec 1) ---- */
const { keccak_256 } = require('./vendor/sha3.js');
function keccak256(buf) { return Buffer.from(keccak_256(new Uint8Array(buf)), 'hex'); }
const SEC_P = 2n**256n - 2n**32n - 977n;
const SEC_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const SEC_G = [0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n, 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n];
const modP = (a, m) => { const r = a % m; return r < 0n ? r + m : r; };
const powMod = (a, e, m) => { let r = 1n, b = modP(a, m); while (e > 0n) { if (e & 1n) r = modP(r * b, m); b = modP(b * b, m); e >>= 1n; } return r; };
const invMod = (a, m) => powMod(a, m - 2n, m);
function ecAdd(p, q) {
  if (!p) return q; if (!q) return p;
  const [x1, y1] = p, [x2, y2] = q;
  if (x1 === x2) {
    if (modP(y1 + y2, SEC_P) === 0n) return null;
    const m = modP(3n * x1 * x1 * invMod(2n * y1, SEC_P), SEC_P);
    const x3 = modP(m * m - 2n * x1, SEC_P);
    return [x3, modP(m * (x1 - x3) - y1, SEC_P)];
  }
  const m = modP((y2 - y1) * invMod(x2 - x1, SEC_P), SEC_P);
  const x3 = modP(m * m - x1 - x2, SEC_P);
  return [x3, modP(m * (x1 - x3) - y1, SEC_P)];
}
function ecMul(k, p) { let r = null, b = p; while (k > 0n) { if (k & 1n) r = ecAdd(r, b); b = ecAdd(b, b); k >>= 1n; } return r; }
function ecrecoverAddress(hashBuf, r, sv, recId) {
  const x = r + BigInt(recId >> 1) * SEC_N;
  if (x >= SEC_P) return null;
  const alpha = modP(x * x * x + 7n, SEC_P);
  const beta = powMod(alpha, (SEC_P + 1n) / 4n, SEC_P);
  const y = (beta % 2n === BigInt(recId & 1)) ? beta : SEC_P - beta;
  const e = BigInt('0x' + hashBuf.toString('hex'));
  const sR = ecMul(sv, [x, y]);
  const eG = ecMul(modP(e, SEC_N), SEC_G);
  if (!sR || !eG) return null;
  const Q = ecMul(invMod(r, SEC_N), ecAdd(sR, [eG[0], modP(-eG[1], SEC_P)]));
  if (!Q) return null;
  const buf = Buffer.alloc(64);
  let qx = Q[0], qy = Q[1];
  for (let i = 0; i < 32; i++) { buf[31 - i] = Number(qx & 0xffn); qx >>= 8n; buf[63 - i] = Number(qy & 0xffn); qy >>= 8n; }
  return '0x' + keccak256(buf).subarray(12).toString('hex');
}
function verifyPersonalSign(message, signature, address) { /* EIP-191 personal_sign */
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature) || !/^0x[0-9a-fA-F]{40}$/.test(address)) return false;
  const prefix = Buffer.from('\x19Ethereum Signed Message:\n' + Buffer.byteLength(message));
  const hash = keccak256(Buffer.concat([prefix, Buffer.from(message)]));
  const sig = Buffer.from(signature.slice(2), 'hex');
  const r = BigInt('0x' + sig.subarray(0, 32).toString('hex'));
  const sv = BigInt('0x' + sig.subarray(32, 64).toString('hex'));
  let v = sig[64]; if (v >= 27) v -= 27;
  if (v > 1) return false;
  const recovered = ecrecoverAddress(hash, r, sv, v);
  return Boolean(recovered) && recovered.toLowerCase() === address.toLowerCase();
}

/* ---- static file cache + gzip (perf pass, Dec 1) ---- */
const zlib = require('zlib');
const STATIC_CACHE = new Map(); /* file -> { mtimeMs, buf, gz, etag } */
const GZIP_EXTS = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.xml', '.map', '.webmanifest']);
function serveStatic(req, res, pathname) {
  const host = String((req.headers && req.headers.host) || '').toLowerCase();
  const docsHost = host.startsWith('docs.'); /* docs.vagro.xyz serves the docs site */
  let rel = decodeURIComponent(
    pathname === '/' ? (docsHost ? '/docs-site/index.html' : '/landing.html')
    : (pathname === '/play' || pathname === '/play/') ? '/index.html'
    : pathname === '/index.html' ? '/index.html' /* direct game link keeps working */
    : docsHost ? '/docs-site/index.html' /* single-page docs: every path on the docs host lands here */
    : (pathname === '/docs' || pathname === '/docs/') ? '/docs-site/index.html'
    : pathname);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  const relative = path.relative(PUBLIC_DIR, file); //298 a sibling named public-* is outside too, despite sharing the string prefix
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) { send(res, 403, { error: 'forbidden' }); return; }
  fs.stat(file, (statErr, st) => {
    if (statErr || !st.isFile()) { send(res, 404, { error: 'not found' }); return; }
    const ext = path.extname(file);
    let entry = STATIC_CACHE.get(file);
    if (!entry || entry.mtimeMs !== st.mtimeMs) {
      try {
        const buf = fs.readFileSync(file);
        entry = { mtimeMs: st.mtimeMs, buf, gz: GZIP_EXTS.has(ext) && buf.length > 1024 ? zlib.gzipSync(buf, { level: 6 }) : null, etag: '"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"' };
        STATIC_CACHE.set(file, entry);
      } catch { send(res, 404, { error: 'not found' }); return; }
    }
    const cacheControl = ext === '.html' ? 'no-cache' : GZIP_EXTS.has(ext) ? 'public, max-age=300' : 'public, max-age=3600';
    if (req.headers['if-none-match'] === entry.etag) { res.writeHead(304, { 'ETag': entry.etag, 'Cache-Control': cacheControl }); res.end(); return; }
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cacheControl, 'ETag': entry.etag, 'Vary': 'Accept-Encoding' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (range && (ext === '.mp4' || ext === '.webm')) { /* video needs byte ranges (iOS Safari) */
      const total = entry.buf.length; let a = range[1] === '' ? Math.max(0, total - Number(range[2])) : Number(range[1]); let z = range[1] === '' || range[2] === '' ? total - 1 : Math.min(Number(range[2]), total - 1);
      if (!(a <= z) || a >= total) { res.writeHead(416, { 'Content-Range': 'bytes */' + total }); res.end(); return; }
      res.writeHead(206, Object.assign({}, headers, { 'Content-Range': 'bytes ' + a + '-' + z + '/' + total, 'Content-Length': z - a + 1, 'Accept-Ranges': 'bytes' })); res.end(entry.buf.subarray(a, z + 1)); return;
    }
    if (ext === '.mp4' || ext === '.webm') headers['Accept-Ranges'] = 'bytes';
    if (entry.gz && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) { headers['Content-Encoding'] = 'gzip'; headers['Content-Length'] = entry.gz.length; res.writeHead(200, headers); res.end(entry.gz); return; }
    headers['Content-Length'] = entry.buf.length;
    res.writeHead(200, headers); res.end(entry.buf);
  });
}

/* ---------------- routes ---------------- */

async function handleApi(req, res, url, parts) {
  if (req.method === 'OPTIONS') return send(res, 204, {});

  if (req.method === 'POST' && url.pathname === '/api/join') {
    if (!hit(joinRate, clientIp(req), Date.now(), 3600000, 60)) return send(res, 429, { error: 'too many new players from this network, try again later' });
    const body = await readBody(req);
    const name = String(body.name || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 24);
    const district = body.district === 'none' ? 'none' : districtKey(String(body.district || ''));
    if (!name) return send(res, 400, { error: 'name is required' });
    if (!district) return send(res, 400, { error: 'unknown district' });
    if (body.adult !== true) return send(res, 400, { error: 'adult confirmation required' });
    const rawToken = crypto.randomBytes(24).toString('hex');
    const player = {
      id: 'p_' + crypto.randomBytes(9).toString('hex'),
      token: HASH_TOKENS ? hashToken(rawToken) : rawToken,
      name, district, points: JOIN_BONUS,
      look: cleanLook(body.look),
      auth: 'guest', joinedAt: new Date().toISOString(), lastSeen: Date.now(),
    };
    await store.putPlayer(player);
    if (founderCache.map.size < FOUNDER_CAP) founderCache.at = 0;
    if (district !== 'none') await store.bumpDistrict(district, 1, JOIN_BONUS);
    return send(res, 201, { player: publicPlayer(player), token: rawToken, joinBonus: JOIN_BONUS });
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/passport-nft/')) { // ERC-721 metadata for the soulbound passport NFT
    const m = url.pathname.match(/^\/api\/passport-nft\/(\d+)\.json$/);
    if (!m) return send(res, 404, { error: 'not found' });
    const id = m[1];
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' });
    return res.end(JSON.stringify({
      name: 'Vagro Explorer Passport #' + id,
      description: 'A unique explorer passport for the Vagro world game on Elysium (Hyperliquid L2). Soulbound: it belongs to the wallet that earned it and cannot be transferred. In-game collectible only - no sale, no value promise.',
      image: 'https://www.vagro.xyz/passport-nft.svg',
      external_url: 'https://www.vagro.xyz/',
      attributes: [{ trait_type: 'Type', value: 'Explorer Passport' }, { trait_type: 'Chain', value: 'Elysium' }, { trait_type: 'Soulbound', value: 'Yes' }],
    }));
  }
  /* ---- Montra Markets (Elysium launchpad) read-only feed, cached so the game never hammers their API ---- */
  if (req.method === 'GET' && url.pathname === '/api/montra/tokens') {
    const now = Date.now();
    if (!montraCache.body || now - montraCache.at > 30000) {
      try {
        const [t, c] = await Promise.all([fetch('https://api.montramarkets.xyz/api/tokens?sort=new&limit=12', { signal: AbortSignal.timeout(6000) }).then(r => r.json()), montraCache.cfg ? Promise.resolve(montraCache.cfg) : fetch('https://api.montramarkets.xyz/api/config', { signal: AbortSignal.timeout(6000) }).then(r => r.json())]);
        const clean = v => String(v == null ? '' : v).slice(0, 66);
        montraCache.cfg = c;
        montraCache.body = { source: 'montramarkets.xyz', factory: /^0x[0-9a-f]{40}$/i.test(c.contracts && c.contracts.factory) ? c.contracts.factory : null, launchFee: clean(c.launchFee), tokens: (t.tokens || []).slice(0, 12).map(k => ({ address: clean(k.address), name: clean(k.name), symbol: clean(k.symbol), creator: clean(k.creator), quote: clean(k.quote && k.quote.symbol), marketCapUsd: Number(k.marketCapUsd) || 0, holders: Number(k.holders) || 0, launchedAt: Number(k.launchedAt) || 0 })) };
        montraCache.at = now;
      } catch { if (!montraCache.body) return send(res, 502, { error: 'Montra is not reachable right now' }); }
    }
    return send(res, 200, montraCache.body);
  }
  /* ---- Elysium Hub price boards. Prices come only from Montra's own API (hypercore quotes for HYPE and KNTQ, launch price for MONTRA). Nothing is hard-coded; an unverifiable token returns null and the board says "price unavailable". ---- */
  if (req.method === 'GET' && url.pathname === '/api/hub/prices') {
    const now = Date.now();
    if (!hubPriceCache.body || now - hubPriceCache.at > 30000) {
      try {
        const J = u => fetch(u, { signal: AbortSignal.timeout(6000) }).then(r => { if (!r.ok) throw new Error('bad status'); return r.json(); });
        const dex = addr => J('https://api.dexscreener.com/latest/dex/tokens/' + addr).then(d => { const ps = (d.pairs || []).filter(p => p.chainId === 'elysium' && p.baseToken && String(p.baseToken.address).toLowerCase() === addr.toLowerCase() && Number(p.priceUsd) > 0 && p.liquidity && p.liquidity.usd >= 5000).sort((x, y) => y.liquidity.usd - x.liquidity.usd); const p = ps[0]; return p ? { usd: Number(p.priceUsd), mc: p.marketCap > 0 ? p.marketCap : null, change: p.priceChange && typeof p.priceChange.h24 === 'number' ? p.priceChange.h24 : null } : null; }).catch(() => null);
        const [iceD, kntqD] = await Promise.all([dex('0x49c08C6Bb912f512A467a2973FB93Cb2c91436dE'), dex('0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0')]);
        const [cfg, montra] = await Promise.all([J('https://api.montramarkets.xyz/api/config'), J('https://api.montramarkets.xyz/api/tokens/0x063f7cc5339f92a5fd7baf3d22233044fda1f327').catch(() => null)]);
        const q = sym => (cfg.quotes || []).find(x => x.symbol === sym);
        const num = v => (typeof v === 'number' && isFinite(v) && v > 0) ? v : null;
        const row = (sym, name, usd, source, change, at, mc) => ({ sym, name, usd: num(usd), mcUsd: num(mc), source: num(usd) ? source : null, change24hPct: typeof change === 'number' && isFinite(change) ? Math.round(change * 10) / 10 : null, at: at || null });
        hubPriceCache.body = { fetchedAt: now, tokens: [
          row('MONTRA', 'Montra', (montra && montra.priceUsd) || (q('MONTRA') && q('MONTRA').usd), 'montramarkets.xyz', montra && montra.change24hPct, null, montra && montra.marketCapUsd),
          row('HYPE', 'Hyperliquid HYPE', q('HYPE') && q('HYPE').usd, 'Hyperliquid spot via montramarkets.xyz', null, q('HYPE') && q('HYPE').usdAt),
          row('KNTQ', 'Kinetiq', q('KNTQ') && q('KNTQ').usd, 'Hyperliquid spot via montramarkets.xyz', null, q('KNTQ') && q('KNTQ').usdAt, kntqD && kntqD.mc),
                    row('ICE', 'Iceberg', iceD && iceD.usd, 'DexScreener, deepest Elysium pool for contract 0x49c0...36dE', iceD && iceD.change, null, iceD && iceD.mc) ] };
        hubPriceCache.at = now;
      } catch { if (!hubPriceCache.body) return send(res, 502, { error: 'prices unavailable' }); }
    }
    // never serve an old price as live: past 5 minutes without a successful refresh, every row reads unavailable
    if (Date.now() - hubPriceCache.body.fetchedAt > 300000) return send(res, 200, { fetchedAt: hubPriceCache.body.fetchedAt, stale: true, tokens: hubPriceCache.body.tokens.map(t => ({ sym: t.sym, name: t.name, usd: null, mcUsd: null, source: null, change24hPct: null, at: null })) });
    return send(res, 200, hubPriceCache.body);
  }
  /* ---- Season badges on Elysium (VagroBadges, soulbound). The server only signs for facts it can verify. ---- */
  if (req.method === 'GET' && url.pathname === '/api/badges/info') {
    return send(res, 200, { chainId: 99901, contract: BADGES_ADDRESS || null, factory: TOKEN_FACTORY_ADDRESS || null, enabled: Boolean(badgeAttestor), season: SEASON_ADDRESS || null, badges: BADGE_DEFS.map(b => ({ id: b.id, name: b.name, rule: b.rule })) });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/badge/')) {
    const m = url.pathname.match(/^\/api\/badge\/(\d+)\.json$/); const def = m && BADGE_DEFS.find(b => b.id === Number(m[1]));
    if (!def) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' });
    return res.end(JSON.stringify({ name: 'Vagro ' + def.name, description: def.rule + ' Soulbound in-game badge on Elysium. Not for sale, no value promise.', image: 'https://www.vagro.xyz/art/badge-' + def.id + '.png', external_url: 'https://www.vagro.xyz/', attributes: [{ trait_type: 'Season', value: '1' }, { trait_type: 'Soulbound', value: 'Yes' }] }));
  }
  if (req.method === 'GET' && url.pathname === '/api/districts') {
    return send(res, 200, { districts: DISTRICTS.map(([id, en]) => ({ id, name: en })) });
  }
  if (req.method === 'GET' && url.pathname === '/api/items') {
    return send(res, 200, { items: Object.entries(ITEMS).map(([name, points]) => ({ name, points })) });
  }

  if (parts[1] === 'players' && parts[2]) {
    if (req.method === 'POST' && parts[3] === 'ping' && !hit(pingIpRate, clientIp(req), Date.now(), PING_RL_WIN, PING_RL_IP)) return send(res, 429, { error: 'too many requests from this network' });
    const player = await store.getPlayer(parts[2]);
    if (!player) return send(res, 404, { error: 'player not found' });
    const action = parts[3] || '';
    if (req.method === 'GET' && !action) return send(res, 200, { player: publicPlayer(player) });
    const authRes = checkToken(player.token, req.headers.authorization);
    if (!authRes) return send(res, 401, { error: 'missing or invalid bearer token' });
    if (HASH_TOKENS && authRes === 'legacy') { const h = hashToken(String(req.headers.authorization).slice(7)); await store.setToken(player.id, h, player.token); player.token = h; }

    if (['block', 'unblock', 'blocks', 'report', 'dm'].includes(action)) {
      if (!SOCIAL) return send(res, 404, { error: 'not found' });
      const now = Date.now();
      const rl = (map, n) => hit(map, player.id, now, 60000, n);
      const other = async (id) => { id = String(id || ''); if (!id || id === player.id) return null; return await store.getPlayer(id); };
      if (action === 'blocks' && req.method === 'GET') { // ids plus display names so the owner of a block can find and undo it
        const ids = await store.blocksOf(player.id); const people = [];
        for (const id of ids.slice(0, 200)) { const p = await store.getPlayer(id); people.push({ id, name: p ? p.name : 'Unknown player' }); }
        return send(res, 200, { blocked: ids, people });
      }
      if (action === 'block' || action === 'unblock') {
        if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
        if (!rl(blockHits, 30)) return send(res, 429, { error: 'too many requests' });
        const body = await readBody(req); const t = await other(body.target);
        if (!t) return send(res, 404, { error: 'person not found' });
        if (action === 'block') {await store.addBlock(player.id,t.id);const call=privateCalls.get(player.id,now);if(call&&(call.from===t.id||call.to===t.id)){privateCalls.endPlayer(player.id,now);voiceLeave(call.from);voiceLeave(call.to);}} else await store.removeBlock(player.id, t.id); blockCache.t = 0;
        return send(res, 200, { ok: true });
      }
      if (action === 'report') {
        if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
        if (!rl(reportHits, 10)) return send(res, 429, { error: 'too many reports' });
        const body = await readBody(req); const t = await other(body.target);
        if (!t) return send(res, 404, { error: 'person not found' });
        const category = REPORT_CATEGORIES.includes(body.category) ? body.category : 'other';
        await store.addSocialReport({ reporter: player.id, target: t.id, category, reason: String(body.reason || '').slice(0, 200) });
        return send(res, 200, { ok: true });
      }
      // dm: POST {to, body} | GET ?with=id | GET /dm/unread
      if(parts[4]==='inbox'&&req.method==='GET'){
        const raw=url.searchParams.get('before'),before=raw&&/^\d+$/.test(raw)?Number(raw):null;
        const rows=await store.dmInbox(player.id,before);return send(res,200,{conversations:rows.slice(0,50),hasMore:rows.length>50});
      }
      if (parts[4] === 'unread' && req.method === 'GET') { // blocked pairs (either direction) are suppressed from counts, messages are kept (no deletion); counts return after unblock
        const rows = await store.unreadDmCounts(player.id); const hide = await blockedSet(player.id, rows.map(r => r.sender));
        return send(res, 200, { unread: rows.filter(r => !hide.has(r.sender)) });
      }
      if (req.method === 'DELETE' && /^\d+$/.test(parts[4] || '')) { // sender deletes their own message: removed for both people; someone else's message is never found
        if (!rl(dmHits, DM_RATE)) return send(res, 429, { error: 'too many requests' });
        const ok = await store.deleteDm(Number(parts[4]), player.id);
        return ok ? send(res, 200, { ok: true }) : send(res, 404, { error: 'message not found' });
      }
      if (req.method === 'POST') {
        if (!rl(dmHits, DM_RATE)) return send(res, 429, { error: 'too many messages' });
        const body = await readBody(req); const t = await other(body.to);
        if (!t) return send(res, 404, { error: 'person not found' });
        const text = String(body.body || '').trim().slice(0, DM_MAX);
        if (!text) return send(res, 400, { error: 'message is empty' });
        if (await store.isBlockedEither(player.id, t.id)) return send(res, 403, { error: 'you cannot message this person' });
        const m = await store.addDm(player.id, t.id, text);
        return send(res, 201, { message: { id: m.id, at: m.at, sender: player.id, recipient: t.id, body: text } });
      }
      if (req.method === 'GET') {
        const t = await other(url.searchParams.get('with'));
        if (!t) return send(res, 404, { error: 'person not found' });
        if (await store.isBlockedEither(player.id, t.id)) return send(res, 403, { error: 'you cannot message this person' });
        const bq = url.searchParams.get('before'); const before = bq && /^\d+$/.test(bq) ? Number(bq) : null; // pagination: older page = ids below `before`
        const msgs = await store.dmsBetween(player.id, t.id, 50, before);
        await store.markDmRead(player.id, t.id, msgs.filter(m => m.recipient === player.id && !m.readAt).map(m => m.id)); // only what was delivered in this response
        return send(res, 200, { messages: msgs, hasMore: msgs.length === 50, retentionDays: DM_RETENTION_DAYS });
      }
      return send(res, 405, { error: 'method not allowed' });
    }

    if (action === 'chat') { /* world text chat: global room + one room per city; in-memory, last 100 per room */
      const now = Date.now();
      if (req.method === 'POST') {
        if (!hit(chatHits, player.id, now, 60000, CHAT_RATE)) return send(res, 429, { error: 'too many messages' });
        const body = await readBody(req);
        const room = String(body.room || '');
        if (!CHAT_ROOM_RE.test(room)) return send(res, 400, { error: 'unknown chat room' });
        const text = String(body.body || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, CHAT_MAX_LEN);
        if (!text) return send(res, 400, { error: 'message is empty' });
        const m = { id: ++chatSeq, at: new Date(now).toISOString(), sender: player.id, name: player.name, body: text };
        const r = chatRoom(room); r.msgs.push(m); if (r.msgs.length > CHAT_KEEP) r.msgs.splice(0, r.msgs.length - CHAT_KEEP);
        return send(res, 201, { message: m });
      }
      if (req.method === 'GET') {
        const room = String(url.searchParams.get('room') || '');
        if (!CHAT_ROOM_RE.test(room)) return send(res, 400, { error: 'unknown chat room' });
        const aq = url.searchParams.get('after'); const after = aq && /^\d+$/.test(aq) ? Number(aq) : 0;
        const msgs = chatRoom(room).msgs.filter(m => m.id > after);
        const hide = SOCIAL ? await blockedSet(player.id, msgs.map(m => m.sender)) : new Set(); /* blocked people stay hidden, same rule as DMs */
        return send(res, 200, { messages: msgs.filter(m => !hide.has(m.sender)) });
      }
      return send(res, 405, { error: 'method not allowed' });
    }

    if(action==='private-call'){
      if(!PAIR_VOICE||!VOICE_ENABLED)return send(res,404,{error:'not found'});
      const now=Date.now(),sub=parts[4]||'';
      const c=privateCalls.get(player.id,now);
      if(c&&await store.isBlockedEither(c.from,c.to)){privateCalls.endPlayer(player.id,now);voiceLeave(c.from);voiceLeave(c.to);}
      if(req.method==='GET'&&!sub){const current=privateCalls.get(player.id,now),view=privateCalls.view(current,player.id);if(view){const peer=await store.getPlayer(view.peer);view.peerName=peer?peer.name:'Unknown player';}return send(res,200,{call:view});}
      if(req.method!=='POST')return send(res,405,{error:'use POST'});
      if(!hit(blockHits,'call:'+player.id,now,60000,30))return send(res,429,{error:'too many call actions'});
      const body=await readBody(req);
      if(sub==='invite'){
        const target=String(body.to||''),peer=await store.getPlayer(target);
        if(!peer||target===player.id)return send(res,404,{error:'person not found'});
        if(await store.isBlockedEither(player.id,target))return send(res,403,{error:'you cannot call this person'});
        // Calls never switch either participant out of an existing room or pending join.
        if(voiceOf.has(player.id)||voiceOf.has(target))return send(res,409,{error:'Leave your current voice room before starting a private call'});
        const r=privateCalls.invite(player.id,target,now);return send(res,r.status||201,r.error?{error:r.error}:{call:privateCalls.view(r.call,player.id)});
      }
      if(sub==='accept'){
        const current=privateCalls.get(player.id,now);
        if(!current||voiceOf.has(current.from)||voiceOf.has(current.to))return send(res,409,{error:'Leave the current voice room before accepting'});
        const r=privateCalls.accept(player.id,String(body.id||''),now);return send(res,r.status||200,r.error?{error:r.error}:{call:privateCalls.view(r.call,player.id)});
      }
      if(sub==='end'){
        const current=privateCalls.get(player.id,now);if(!current||!privateCalls.end(player.id,String(body.id||''),now))return send(res,404,{error:'call not found'});
        voiceLeave(current.from);voiceLeave(current.to);return send(res,200,{ok:true});
      }
      return send(res,404,{error:'not found'});
    }

    if (action === 'voice') {
      if (!VOICE_ENABLED) return send(res, 404, { error: 'voice is not enabled' });
      const sub = parts[4] || '', now = Date.now();
      voiceSweep(now);
      let room = 'world'; // one global voice room (Dec 1 user request): city/proximity gating removed
      if (sub === 'join' && req.method === 'POST') {
        const body = await readBody(req);
        if (String(body.scope || 'global') === 'area' && /^[a-z0-9-]{2,40}$/.test(String(body.city || ''))) room = 'area:' + String(body.city); /* area voice rooms (Dec 1): same-city players hear each other; 'world' stays the global room */
        if (!body.dm) {
          const tab = typeof body.tab === 'string' && /^[a-z0-9]{4,16}$/.test(body.tab) ? body.tab : 'x';
          if ([...pvClaims.values()].some(c => c.pid === player.id && c.tab !== tab && now - c.t <= PV_CLAIM_TTL_MS))
            return send(res,409,{error:'Another tab is driving this account. Park there before joining voice here.'});
        }
        if (body.dm) { // 1:1 voice room, SOCIAL only; key is built from the caller's own id so a third party cannot join it
          if (!PAIR_VOICE) return send(res, 404, { error: 'not found' });
          const peer = body.dm === player.id ? null : await store.getPlayer(String(body.dm));
          if (!peer) return send(res, 404, { error: 'person not found' });
          if ((await blockedSet(player.id, [peer.id])).size) return send(res, 403, { error: 'you cannot call this person' });
          if(!body.callId||privateCalls.get(player.id,now)?.id!==String(body.callId))return send(res,409,{error:'Private invitation changed'});
          if(!privateCalls.allowed(player.id,peer.id,now))return send(res,403,{error:'The invitation must be accepted before joining private voice'});
          room = 'dm:' + [player.id, peer.id].sort().join(':');
        }
        if(!body.dm&&privateCalls.get(player.id,now))return send(res,409,{error:'End the private invitation or call before joining world voice'});
        if (voiceOf.get(player.id) && voiceOf.get(player.id) !== room) voiceLeave(player.id);
        let m = voiceRooms.get(room); if (!m) { m = new Map(); voiceRooms.set(room, m); }
        if (!m.has(player.id) && m.size >= VOICE_MAX) return send(res, 409, { error: 'voice room is full (max ' + VOICE_MAX + ')' });
        m.set(player.id, { name: player.name, last: now, queue: [], listenOnly: !!body.listenOnly });
        voiceOf.set(player.id, room); voiceDrops.delete(player.id);
        return send(res, 200, voiceView(room, player.id, await blockedSet(player.id, [...m.keys()])));
      }
      if (sub === 'livekit-token' && req.method === 'POST') { // LiveKit transport: join token for the global room; our voice rooms stay the membership/report layer
        if (VOICE_TRANSPORT !== 'livekit') return send(res, 404, { error: 'not found' });
        const body = await readBody(req);
        const mroom = voiceOf.get(player.id);
        if (!mroom || mroom.startsWith('dm:')) return send(res, 409, { error: 'not in a voice room' });
        const lkroom = mroom === 'world' ? 'vagro-world' : 'vagro-' + mroom.replace(/[^a-z0-9]+/g, '-'); /* area rooms get their own LiveKit room, name derived from membership so client and server can never disagree */
        return send(res, 200, { url: LIVEKIT_URL, room: lkroom, token: livekitAccessToken(player.id, player.name, lkroom, !body.listenOnly) });
      }
      const mine = voiceOf.get(player.id), mm = mine && voiceRooms.get(mine), me = mm && mm.get(player.id);
      // A non-owning tab must not drain signals or end the active driver's world voice.
      if (mine && !mine.startsWith('dm:')) {
        const rawTab=url.searchParams.get('tab'),tab=typeof rawTab==='string'&&/^[a-z0-9]{4,16}$/.test(rawTab)?rawTab:'x';
        if ([...pvClaims.values()].some(c=>c.pid===player.id&&c.tab!==tab&&now-c.t<=PV_CLAIM_TTL_MS))
          return send(res,409,{error:'Another tab is driving this account. Use voice in that tab.'});
      }
      if (sub === 'leave' && req.method === 'POST') { const call=privateCalls.endPlayer(player.id,now);if(call){voiceLeave(call.from);voiceLeave(call.to);}voiceLeave(player.id); return send(res, 200, { ok: true }); }
      if (!me) { const df = voiceDrops.get(player.id); if (df && now - df < 60000) return send(res, 409, { error: "the voice room is full (max " + VOICE_MAX + ") - tap Voice to try again" }); return send(res, 409, { error: 'not in a voice room' }); }
      if(mine.startsWith('dm:')){const call=privateCalls.get(player.id,now);if(!call||call.state!=='accepted'){voiceLeave(player.id);return send(res,409,{error:'private call ended'});}if(mm.size===2)call.expires=now+120000;}
      me.last = now;
      if (sub === '' && req.method === 'GET') {
        const hide = await blockedSet(player.id, [...mm.keys(), ...me.queue.map(q => q.from)]); // senders of already-queued signals too: they may have left the room
        const drained = me.queue.splice(0, me.queue.length);
        if (mine.startsWith('dm:') && hide.size) { voiceLeave(player.id); return send(res, 409, { error: 'call ended' }); }
        const signals = drained.filter(q => !hide.has(q.from)); // a signal queued before a block must not be delivered after it
        return send(res, 200, Object.assign(voiceView(mine, player.id, hide), { signals }));
      }
      if (sub === 'signal' && req.method === 'POST') {
        const body = await readBody(req);
        const r = voiceRate.get(player.id) || { t: now, n: 0 };
        if (now - r.t > 1000) { r.t = now; r.n = 0; } r.n++; voiceRate.set(player.id, r);
        if (r.n > 40) return send(res, 429, { error: 'too many signals' });
        const to = (await blockedSet(player.id, [String(body.to || '')])).size ? null : mm.get(String(body.to || ''));
        if (!to || to === me) return send(res, 404, { error: 'peer not in room' });
        const call=mine.startsWith('dm:')?privateCalls.get(player.id,now):null;
        if(call&&String(body.callId||'')!==call.id)return send(res,409,{error:'Private signal belongs to another invitation'});
        const data = JSON.stringify(body.data || null);
        if (data.length > 8000) return send(res, 413, { error: 'signal too large' });
        if (to.queue.length < 200) to.queue.push({ from: player.id, data: body.data, ...(call?{callId:call.id}:{}) });
        return send(res, 200, { ok: true });
      }
      if (sub === 'report' && req.method === 'POST') {
        if (!hit(reportHits, 'voice:' + player.id, now, 60000, 10)) return send(res, 429, { error: 'too many reports' });
        const body = await readBody(req);
        const target = mm.has(String(body.target || '')) ? String(body.target) : null;
        if (!target || target === player.id) return send(res, 404, { error: 'person not in room' });
        const reason = String(body.reason || 'unspecified').slice(0, 200);
        await store.addReport({ reporter: player.id, target, room: mine, reason, at: now });
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'unknown voice action' });
    }
    if (action === 'ludo') {
      const sub = parts[4] || '';
      const now = Date.now();
      sweepGames(now);
      let g = ludoGames.get(playerGame.get(player.id));
      if (g) Ludo.advance(g, now);
      if (g) await persistGame(g);
      if (req.method === 'GET' && !sub) { await ludoReward(g, player); return send(res, 200, { game: g ? Ludo.view(g, player.id) : null }); }
      if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
      if (sub === 'new') {
        const body = await readBody(req);
        if (g && g.status !== 'finished') return send(res, 409, { error: 'finish or leave your current game first', game: Ludo.view(g, player.id) });
        const me = { pid: player.id, name: player.name };
        if (body.mode === 'computer') {
          g = Ludo.newGame('g_' + crypto.randomBytes(5).toString('hex'), me, { pid: 'bot_' + crypto.randomBytes(3).toString('hex'), name: 'Computer', bot: true }, now);
        } else {
          g = null;
          for (const c of ludoGames.values()) if (c.status === 'waiting' && c.players[0].pid !== player.id) { g = c; break; }
          if (g) { g.players[1] = me; g.status = 'playing'; g.turnAt = now; g.rev++; Ludo.advance(g, now); }
          else g = Ludo.newGame('g_' + crypto.randomBytes(5).toString('hex'), me, null, now);
        }
        ludoGames.set(g.id, g);
        await persistGame(g);
        for (const p of g.players) if (p && !p.bot) playerGame.set(p.pid, g.id);
        return send(res, 201, { game: Ludo.view(g, player.id) });
      }
      if (!g) return send(res, 404, { error: 'no game' });
      if (sub === 'leave') {
        if (g.status === 'playing') {
          const i = g.players.findIndex(p => p && p.pid === player.id);
          if (i < 0) { playerGame.delete(player.id); return send(res, 409, { error: 'not in this game' }); }
          g.status = 'finished'; g.winner = 1 - i; g.phase = 'done'; g.forfeit = true; g.turnAt = now; g.rev++;
          g.log.push(player.name + ' left the game');
          await ludoReward(g, player);
        } else if (g.status === 'waiting') ludoGames.delete(g.id);
        playerGame.delete(player.id);
        if (g.status === 'finished') await persistGame(g); else await store.deleteGame(g.id).catch(() => {});
        return send(res, 200, { game: null });
      }
      if (g.status !== 'playing') return send(res, 409, { error: 'game not in progress', game: Ludo.view(g, player.id) });
      if (g.players[g.turn].pid !== player.id) return send(res, 409, { error: 'not your turn', game: Ludo.view(g, player.id) });
      try {
        if (sub === 'roll') Ludo.roll(g, now);
        else if (sub === 'move') { const body = await readBody(req); const pc = Number(body.piece); if (!Number.isInteger(pc)) throw new Error('piece must be 0-3'); Ludo.move(g, pc, now); }
        else return send(res, 404, { error: 'unknown ludo action' });
      } catch (e) { return send(res, 409, { error: e.message, game: Ludo.view(g, player.id) }); }
      Ludo.advance(g, now);
      await persistGame(g);
      await ludoReward(g, player);
      return send(res, 200, { game: Ludo.view(g, player.id) });
    }
    if (action === 'echo') {
      const sub = parts[4] || '';
      const now = Date.now();
      sweepEcho(now);
      let g = echoGames.get(playerEcho.get(player.id));
      if (g) Echo.advance(g, now);
      if (req.method === 'GET' && !sub) return send(res, 200, { game: g ? Echo.view(g, player.id) : null });
      if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
      if (sub === 'new') {
        const body = await readBody(req);
        if (g && g.status !== 'finished') return send(res, 409, { error: 'finish or leave your current game first', game: Echo.view(g, player.id) });
        const me = { pid: player.id, name: player.name };
        if (body && body.mode === 'computer') {
          g = Echo.newGame('e_' + crypto.randomBytes(5).toString('hex'), me, { pid: 'bot_' + crypto.randomBytes(3).toString('hex'), name: 'Computer', bot: true }, now);
          Echo.start(g, now);
        } else {
          g = null;
          for (const c of echoGames.values()) if (c.status === 'waiting' && c.players[0].pid !== player.id) { g = c; break; }
          if (g) Echo.join(g, me, now);
          else g = Echo.newGame('e_' + crypto.randomBytes(5).toString('hex'), me, null, now);
        }
        echoGames.set(g.id, g);
        for (const p of g.players) if (p && !p.bot) playerEcho.set(p.pid, g.id);
        return send(res, 201, { game: Echo.view(g, player.id) });
      }
      if (!g) return send(res, 404, { error: 'no game' });
      if (sub === 'leave') {
        if (g.status === 'playing') {
          const i = g.players.findIndex(p => p && p.pid === player.id);
          g.status = 'finished'; g.winner = 1 - i; g.phase = 'done'; g.forfeit = true; g.rev++;
          g.log.push(player.name + ' left the game');
        } else if (g.status === 'waiting') echoGames.delete(g.id);
        playerEcho.delete(player.id);
        return send(res, 200, { game: null });
      }
      if (sub === 'submit') {
        const body = await readBody(req);
        try { Echo.submit(g, player.id, body && body.seq, now); } catch (e) { return send(res, 409, { error: e.message, game: Echo.view(g, player.id) }); }
        Echo.advance(g, now);
        return send(res, 200, { game: Echo.view(g, player.id) });
      }
      return send(res, 404, { error: 'unknown echo action' });
    }

    if (action === 'freeze') {
      const sub = parts[4] || '';
      const now = Date.now();
      sweepFreeze(now);
      let g = freezeGames.get(playerFreeze.get(player.id));
      if (g) Freeze.advance(g, now);
      if (req.method === 'GET' && !sub) return send(res, 200, { game: g ? Freeze.view(g, player.id) : null });
      if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
      if (sub === 'new') {
        const body = await readBody(req);
        if (g && g.status !== 'finished') return send(res, 409, { error: 'finish or leave your current game first', game: Freeze.view(g, player.id) });
        const me = { pid: player.id, name: player.name };
        if (body && body.mode === 'computer') {
          g = Freeze.newGame('f_' + crypto.randomBytes(5).toString('hex'), me, { pid: 'bot_' + crypto.randomBytes(3).toString('hex'), name: 'Computer', bot: true }, now);
          Freeze.start(g, now);
        } else {
          g = null;
          for (const c of freezeGames.values()) if (c.status === 'waiting' && c.players[0].pid !== player.id) { g = c; break; }
          if (g) Freeze.join(g, me, now);
          else g = Freeze.newGame('f_' + crypto.randomBytes(5).toString('hex'), me, null, now);
        }
        freezeGames.set(g.id, g);
        for (const p of g.players) if (p && !p.bot) playerFreeze.set(p.pid, g.id);
        return send(res, 201, { game: Freeze.view(g, player.id) });
      }
      if (!g) return send(res, 404, { error: 'no game' });
      if (sub === 'leave') {
        if (g.status === 'playing') {
          const i = g.players.findIndex(p => p && p.pid === player.id);
          g.status = 'finished'; g.winner = 1 - i; g.phase = 'done'; g.forfeit = true; g.rev++;
          g.log.push(player.name + ' left the game');
        } else if (g.status === 'waiting') freezeGames.delete(g.id);
        playerFreeze.delete(player.id);
        return send(res, 200, { game: null });
      }
      if (sub === 'tap') {
        const body = await readBody(req);
        try { Freeze.freeze(g, player.id, now, body && body.reactionMs); } catch (e) { return send(res, 409, { error: e.message, game: Freeze.view(g, player.id) }); }
        Freeze.advance(g, now);
        return send(res, 200, { game: Freeze.view(g, player.id) });
      }
      return send(res, 404, { error: 'unknown freeze action' });
    }
    if (req.method === 'POST' && action === 'ping') {
      if (!hit(pingPlayerRate, player.id, Date.now(), PING_RL_WIN, PING_RL_PLAYER)) return send(res, 429, { error: 'pinging too fast' });
      const body = await readBody(req);
      player.lastSeen = Date.now();
      // While another tab owns this account's live vehicle claim, it also owns
      // the advertised driver position/city. A background tab cannot move that driver.
      const pingTab580 = typeof body?.tab === 'string' && /^[a-z0-9]{4,16}$/.test(body.tab) ? body.tab : 'x';
      if ([...pvClaims.values()].some(c => c.pid === player.id && c.tab !== pingTab580 && player.lastSeen - c.t <= PV_CLAIM_TTL_MS)) {
        await store.putPlayer(player);
        return send(res, 200, { exploringTogether: await presenceCount(), pvDenied: !!body?.pv, positionSuppressed: true });
      }
      if (body && CITIES.some(c => c[0] === body.city)) player.city = body.city;
      let dropGot = 0;
      if (body && typeof body === 'object' && isFinite(+body.x) && isFinite(+body.z)) {
        const pcity = CITIES.some(c => c[0] === body.city) ? body.city : (player.city || 'kerala');
        if (trackPos(player.id, pcity, +body.x, +body.z, Date.now()) === 'too-fast') { rejects.ping++; return send(res, 200, { exploringTogether: await presenceCount(), positionAccepted: false }); }
        { const d = dropOfDay(); if (pcity === d.city && Math.hypot(+body.x - d.x, +body.z - d.z) <= d.radius && body.moving !== undefined && !state_transit_guard(body)) {
            if (await store.awardDrop(d.day, player.id, d.reward)) dropGot = d.reward;
        } }
        // parked-vehicle claim: one holder per vehicle per city, in memory (single dyno); stale claims expire
        let pv = typeof body.pv === 'string' && /^[a-z]{2,12}(:[0-8]|:air:[0-3]:(plane|heli))$/.test(body.pv) ? body.pv : null, pvDenied = false; // Dec 3: airport apron bays (city:air:<apron>:plane|heli) join the canonical street-bay id set - aircraft were unclaimable ("That vehicle is taken") while the regex only knew street bays
        if(pv && pv.split(':')[0] !== pcity){pv=null;pvDenied=true;} // Canonical 0..8 IDs only: client builds at most nine sequential shared bays. This does not prove a particular bay spawned.
        // a claim belongs to the player's reported valid city only
        const tab = typeof body.tab === 'string' && /^[a-z0-9]{4,16}$/.test(body.tab) ? body.tab : 'x', nowMs = Date.now();
        for (const [k, c] of pvClaims) if (nowMs - c.t > PV_CLAIM_TTL_MS || (c.pid === player.id && c.tab === tab && k !== pv)) pvClaims.delete(k);
        if(pv && [...pvClaims].some(([k,c])=>c.pid===player.id&&c.tab!==tab&&k!==pv)){pv=null;pvDenied=true;} // one account cannot reserve a second bay from a different tab
        if (pv) {
          const c = pvClaims.get(pv);
          if (c && !(c.pid === player.id && c.tab === tab)) { pv = null; pvDenied = true; } else pvClaims.set(pv, { pid: player.id, tab, t: nowMs });
        }
        // 118w beach-ball relay: last-toucher-owns with VALIDATED takeover - a client can only report a ball it owns, a stale ball, or a ball it stands next to whose owner went quiet; positions cannot teleport
        if (Array.isArray(body.bb)) {
          const bc = player.city || 'kerala'; let bm = cityBalls.get(bc); if (!bm) { bm = new Map(); cityBalls.set(bc, bm); }
          for (const row of body.bb.slice(0, 3)) {
            if (!Array.isArray(row) || row.length < 5) continue;
            const [bid, bx, bz, bvx, bvz] = row;
            if (typeof bid !== 'string' || !/^bb[0-2]$/.test(bid)) continue;
            if (![bx, bz, bvx, bvz].every(v => Number.isFinite(+v))) continue;
            const fx = +bx, fz = +bz, fvx = +bvx, fvz = +bvz;
            if (Math.abs(fx) > 132 || Math.abs(fz) > 132 || Math.hypot(fvx, fvz) > 15) continue;
            const cur = bm.get(bid);
            if (cur && nowMs - cur.t <= 6000 && (cur.pid !== player.id || cur.tab !== tab)) {
              const near = Math.hypot(+body.x - cur.x, +body.z - cur.z) <= 4; // takeover requires standing next to the ball...
              if (!near || nowMs - cur.t <= 1200) continue; // ...and the current owner quiet for a beat
            }
            if (cur && nowMs - cur.t <= 6000 && Math.hypot(fx - cur.x, fz - cur.z) > (nowMs - cur.t) / 1000 * 15 + 2.5) continue; // no teleports
            bm.set(bid, { x: fx, z: fz, vx: fvx, vz: fvz, pid: player.id, tab, t: nowMs });
          }
        }
        player.pos = { x: +body.x, z: +body.z, dir: +body.dir || 0, moving: !!body.moving, veh: ['car', 'scooter', 'roadster', 'supercar', 'suv', 'pickup', 'van', 'taxi', 'bike', 'bicycle', 'boat', 'flyster', 'plane', 'heli'].includes(body.veh) ? body.veh : null /* Dec 3: plane/heli presence (aircraft ships) - other players were shown on foot while someone flew past */, pv, y: Math.max(0, Math.min(60, +body.y || 0)) };
        if ((body.veh === 'plane' || body.veh === 'heli') && +body.y >= 10 && !(player.facts && player.facts.flew)) { player.facts = Object.assign({}, player.facts || {}, { flew: true }); store.setPlayerFact(player.id, 'flew', true).catch(() => {}); } // Pilot badge: server only records flight it can verify from presence
      }
      // legacy city:* voice memberships migrate into the single world room on ping; travel never ejects voice.
      const vCur = voiceOf.get(player.id), vWant = 'world';
      if (vCur && vCur.startsWith('dm:')) { // a 1:1 call is not a city room: ordinary same-city pings leave it alone; actually travelling to another city ends it (no auto-join of the city room)
        const seen = citySeenAt.get(player.id);
        if (seen && seen.city !== (player.city || 'kerala')) {const call=privateCalls.endPlayer(player.id,Date.now());if(call){voiceLeave(call.from);voiceLeave(call.to);}voiceLeave(player.id);}
      } else if (vCur && vCur !== vWant) {
        const mOld = voiceRooms.get(vCur), meOld = mOld && mOld.get(player.id);
        const listenOnly = meOld ? !!meOld.listenOnly : false;
        voiceLeave(player.id);
        let mNew = voiceRooms.get(vWant); if (!mNew) { mNew = new Map(); voiceRooms.set(vWant, mNew); }
        if (mNew.size < VOICE_MAX) { mNew.set(player.id, { name: player.name, last: Date.now(), queue: [], listenOnly }); voiceOf.set(player.id, vWant); }
        else voiceDrops.set(player.id, Date.now()); // destination room full: client poll gets the precise 409 and offers rejoin
      }
      citySeenAt.set(player.id, { city: player.city || 'kerala', t: Date.now() });
      await store.putPlayer(player);
      return send(res, 200, { exploringTogether: await presenceCount(), pvDenied: !!(body && body.pv && player.pos && !player.pos.pv), dropClaimed: dropGot || undefined });
    }
    if (action === 'events') {
      const now = Date.now(), eid = parts[4] || '', sub = parts[5] || '';
      if (req.method === 'GET' && !eid) {
        const city = CITIES.some(c => c[0] === url.searchParams.get('city')) ? url.searchParams.get('city') : (player.city || 'kerala');
        const pres = await eventPresence(now); Events.sweep(eventsDb, now, pres);
        const mine = [...eventsDb.values()].filter(e => e.host.id === player.id && !e.cancelled && e.endsAt > now).map(e => Events.view(e, now, player.id, pres));
        return send(res, 200, { city, stage: Events.STAGE_CITIES.includes(city), now: new Date(now).toISOString(), kinds: Events.KINDS, durable: store.showStore === true && !eventsDirty, events: Events.list(eventsDb, now, city, player.id, pres), mine });
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'use POST' });
      const body = await readBody(req);
      const host = { id: player.id, name: player.name };
      let r; const pres = await eventPresence(now); Events.sweep(eventsDb, now, pres);
      if (!eid) r = Events.create(eventsDb, now, host, body || {});
      else if (sub === 'join') r = Events.join(eventsDb, now, host, eid, String((body || {}).role || ''));
      else if (sub === 'leave') r = Events.leave(eventsDb, now, host, eid);
      else if (sub === 'cancel') r = Events.cancel(eventsDb, now, host, eid);
      else return send(res, 404, { error: 'unknown event action' });
      if (r.error) return send(res, r.code || 400, { error: r.error, kinds: r.kinds });
      // write-through to the existing database so shows survive a restart; a failed write logs and
      // the in-memory show continues (the durable flag only promises persistence while PG is up)
      try {
        if (!eid) await eventWrite(async () => { await store.saveShow(r.event); await store.saveSignup(r.event.id, player.id, 'dancer', player.name); });
        else if (sub === 'join') await eventWrite(async () => { await store.saveSignup(eid, player.id, String((body || {}).role), player.name); });
        else if (sub === 'leave') await eventWrite(async () => { await store.removeSignup(eid, player.id); });
        else if (sub === 'cancel') await eventWrite(async () => { await store.saveShow(r.event); });
      } catch (err) { /* already logged by the chain's onError; the in-memory show continues */ }
      return send(res, 200, { event: Events.view(r.event, now, player.id, pres) });
    }
    if (req.method === 'POST' && action === 'emote') {
      const body = await readBody(req);
      if (String(body.emote || '') === 'none') { emotes.delete(player.id); return send(res, 200, { ok: true }); }
      if (!EMOTES.includes(String(body.emote || ''))) return send(res, 400, { error: 'unknown emote', emotes: EMOTES });
      emotes.set(player.id, { e: body.emote, t: Date.now() });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && action === 'pickups') {
      const now = Date.now();
      const city = CITIES.some(c => c[0] === url.searchParams.get('city')) ? url.searchParams.get('city') : (player.city || 'kerala');
      const sl = slotsFor(player.id, city, now);
      return send(res, 200, { city, radius: PICK_RADIUS, slots: sl.map(x => Object.assign(slotView(x, city), { readyIn: Math.max(0, x.ready - now) })) });
    }
    if (req.method === 'POST' && action === 'collect') {
      const body = await readBody(req);
      let value, slotInfo = null;
      if (body && body.slot !== undefined) {
        const now = Date.now();
        if (!hit(collectRate, player.id + ':s', now, 1000, 6) || !hit(collectRate, player.id + ':m', now, 60000, 90)) return send(res, 429, { error: 'collecting too fast' });
        const cityId0 = CITIES.some(c => c[0] === body.city) ? body.city : (player.city || 'kerala');
        if (!spotsOf(cityId0).length) return send(res, 409, { error: 'pickups out of date' });
        const sl = slotsFor(player.id, cityId0, now)[+body.slot];
        if (!sl) return send(res, 409, { error: 'pickups out of date' });
        if (now < sl.ready) return send(res, 409, { error: 'not available yet' });
        const cx = +body.x, cz = +body.z;
        if (!isFinite(cx) || !isFinite(cz)) return send(res, 400, { error: 'position required' });
        const sp = spotsOf(cityId0)[sl.spot];
        if (Math.hypot(cx - sp[0], cz - sp[1]) > PICK_RADIUS) { rejects.near++; return send(res, 409, { error: 'too far from that pickup' }); }
        if (trackPos(player.id, cityId0, cx, cz, now) === 'too-fast') { rejects.fast++; return send(res, 409, { error: 'moving too fast' }); }
        value = ITEMS[sl.item];
        const delay = 16000 + Math.floor(Math.random() * 19000);
        const arr = slotsFor(player.id, cityId0, now), taken = new Set(arr.map(q => q.spot));
        const nxt = newSlot(sl.id, now, delay, cityId0, taken); arr[sl.id] = nxt;
        slotInfo = { next: slotView(nxt, cityId0), readyIn: delay };
      } else {
      // Count authenticated legacy attempts even when off rejects them, so cutover monitoring cannot hide old tabs.
      legacyCollects++; legacyPlayers.set(player.id, Date.now()); if (legacyCollects % 20 === 1) console.log('legacy-collect count=' + legacyCollects);
      if (LEGACY_MODE === 'off') return send(res, 410, { error: 'please reload the game' });
      if (!ITEMS[String(body.item || '')]) return send(res, 400, { error: 'unknown item', items: Object.keys(ITEMS) });
      value = LEGACY_MODE === 'full' ? ITEMS[String(body.item)] : LEGACY_FLAT; // old clients cannot choose the value any more
      // full preserves historical scoring behaviour without a 429. The v20 silent-error claim was a later comment, not recovered source.
      // Retained v25 shows an explicit410 reload toast but returns before optimistic-score reconciliation. The old exploit therefore stays open in this mode (disclosed, not fixed). The limiter below only
      // applies to the opt-in flat mode, which already changes legacy values and needs a communicated transition.
      if (LEGACY_MODE !== 'full') { const nw = Date.now(); if (!hit(collectRate, player.id + ':ls', nw, 5000, 8) || !hit(collectRate, player.id + ':lm', nw, 60000, 90)) return send(res, 429, { error: 'collecting too fast' }); }
      }
      const now2 = Date.now();
      const cityId = CITIES.some(c => c[0] === body.city) ? body.city : (player.city || 'kerala');
      player.lastSeen = now2; player.city = cityId;
      const newTotal = await store.addPoints(player.id, value);
      if (newTotal === null) return send(res, 404, { error: 'player not found' });
      player.points = newTotal;
      await store.putPlayer(player); // no longer touches points
      if (player.district !== 'none') await store.bumpDistrict(player.district, 0, value);
      await store.bumpCity(cityId, value);
      return send(res, 200, Object.assign({ player: publicPlayer(player), gained: value }, slotInfo || {}));
    }
    if (req.method === 'POST' && action === 'badges' && parts[4] === 'attest') { /* short-lived signed permission to claim a badge with the verified wallet; no gas, no funds */
      if (!badgeAttestor) return send(res, 503, { error: 'badges are not configured' });
      if (!hit(attestHits, player.id, Date.now(), 60000, 6)) return send(res, 429, { error: 'too many requests' });
      const body = await readBody(req);
      const def = BADGE_DEFS.find(b => b.id === Number((body || {}).badgeId));
      if (!def) return send(res, 400, { error: 'unknown badge' });
      if (!player.walletVerified || !/^0x[0-9a-fA-F]{40}$/.test(player.wallet || '')) return send(res, 400, { error: 'verify your wallet first' });
      const fm = await founderMap();
      if (!def.ok(player, fm.get(player.id))) return send(res, 403, { error: 'not eligible yet: ' + def.rule });
      const deadline = Math.floor(Date.now() / 1000) + 600;
      return send(res, 200, { badgeId: def.id, name: def.name, wallet: player.wallet, deadline, signature: badgeAttestor.signClaim(player.wallet, def.id, deadline), contract: BADGES_ADDRESS, chainId: 99901 });
    }
    if (req.method === 'POST' && action === 'season' && parts[4] === 'checkpoint') { /* signed permission to publish this player's season points and achievement bits on Elysium; stats only, no value */
      if (!seasonSigner) return send(res, 503, { error: 'season record is not configured' });
      if (!hit(attestHits, 's' + player.id, Date.now(), 60000, 6)) return send(res, 429, { error: 'too many requests' });
      if (!player.walletVerified || !/^0x[0-9a-fA-F]{40}$/.test(player.wallet || '')) return send(res, 400, { error: 'verify your wallet first' });
      const fm = await founderMap(), pts = Math.max(0, Math.min(1e9, Math.floor(Number(player.points) || 0)));
      let mask = 0; if (fm.get(player.id)) mask |= 1; if (pts >= 100) mask |= 2; if (pts >= 500) mask |= 4; if (pts >= 1000) mask |= 8;
      const deadline = Math.floor(Date.now() / 1000) + 600;
      return send(res, 200, { season: 1, points: pts, achievements: mask, wallet: player.wallet, deadline, signature: seasonSigner.signCheckpoint(player.wallet, 1, pts, mask, deadline), contract: SEASON_ADDRESS, chainId: 99901 });
    }
    if (req.method === 'PUT' && action === 'wallet') { /* EVM wallet link (Dec 1): address only, no signature verify yet - chain-specific verified auth lands with the chain integration pass */
      const body = await readBody(req);
      const address = String((body || {}).address || '');
      if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return send(res, 400, { error: 'invalid wallet address' });
      player.wallet = address.toLowerCase();
      player.walletVerified = false; // linking a new address clears the old proof
      player.lastSeen = Date.now();
      await store.putPlayer(player);
      await store.setWallet(player.id, player.wallet, false);
      return send(res, 200, { player: publicPlayer(player) });
    }

    if (req.method === 'POST' && action === 'wallet' && parts[4] === 'verify') { /* verified wallet sign-in: personal_sign proof, no gas, no on-chain write */
      const body = await readBody(req);
      const address = String((body || {}).address || '').toLowerCase();
      const message = String((body || {}).message || '');
      const signature = String((body || {}).signature || '');
      if (!message.startsWith('Vagro wallet link\n')) return send(res, 400, { error: 'unexpected message' });
      const tsMatch = message.match(/ts:(\d+)/);
      if (!tsMatch || Math.abs(Date.now() - Number(tsMatch[1])) > 10 * 60 * 1000) return send(res, 400, { error: 'stale signature' });
      if (!verifyPersonalSign(message, signature, address)) return send(res, 401, { error: 'signature does not match address' });
      player.wallet = address;
      player.walletVerified = true;
      player.lastSeen = Date.now();
      await store.putPlayer(player);
      await store.setWallet(player.id, address, true);
      return send(res, 200, { player: publicPlayer(player) });
    }

    if (req.method === 'PATCH' && action === 'look') {
      const body = await readBody(req);
      player.look = cleanLook(body, player.look);
      player.lastSeen = Date.now();
      await store.putPlayer(player);
      return send(res, 200, { player: publicPlayer(player) });
    }
    return send(res, 404, { error: 'unknown player action' });
  }

  if (req.method === 'GET' && url.pathname === '/api/leaderboards') {
    const players = (await store.allPlayers()).map(publicPlayer);
    const rows = await store.districtRows();
    const districts = DISTRICTS.map(([id, en]) => {
      const row = rows.find(r => r.id === id) || { points: 0, players: 0 };
      return { id, name: en, points: Number(row.points), playing: Number(row.players) };
    }).sort((a, b) => b.points - a.points || String(a.name).localeCompare(String(b.name))); // ties break alphabetically, stable order
    const cityRows = await store.cityRows();
    const counts = await store.activeCityCounts(Date.now() - PRESENCE_TTL_MS);
    const cities = CITIES.map(([id, name, local, country, parent, note]) => ({
      id, name, local, country, parent: parent || null, note: note || null,
      points: Number((cityRows.find(r => r.id === id) || { points: 0 }).points),
      online: counts[id] || 0,
    })).sort((a, b) => b.points - a.points || b.online - a.online || String(a.name).localeCompare(String(b.name)));
    return send(res, 200, { players, districts, cities, exploringTogether: await presenceCount() });
  }
  if (req.method === 'GET' && url.pathname === '/api/cities') {
    const cityRows = await store.cityRows();
    const nowC = Date.now();
    const counts = await store.activeCityCounts(nowC - PRESENCE_TTL_MS);
    return send(res, 200, { goal: CITY_GOAL, cities: CITIES.map(([id, name, local, country, parent, note]) => ({
      id, name, local, country, parent: parent || null, note: note || null,
      points: Number((cityRows.find(r => r.id === id) || { points: 0 }).points),
      online: counts[id] || 0,
      live: [...eventsDb.values()].filter(e => e.city === id && !e.cancelled && e.startsAt <= nowC && e.endsAt > nowC).map(e => e.kind), // kinds only - no host identity
    })) });
  }

  if (req.method === 'GET' && url.pathname === '/api/world') {
    const now = Date.now();
    const city = CITIES.some(c => c[0] === url.searchParams.get('city')) ? url.searchParams.get('city') : 'kerala';
    const counts = await store.activeCityCounts(now - PRESENCE_TTL_MS);
    // Use the caller's already-stored same-city position. No coordinates in URLs
    // or added location storage, and callers cannot choose another player's origin.
    let origin = null;
    const nearId = url.searchParams.get('near');
    if (nearId) { const me = await store.getPlayer(nearId);
      if (me && checkToken(me.token, req.headers.authorization) && (me.city || 'kerala') === city && me.pos && Number.isFinite(me.pos.x) && Number.isFinite(me.pos.z)) origin = { x: me.pos.x, z: me.pos.z };
    }
    const here = (await store.activePlayersInCity(now - PRESENCE_TTL_MS, city, 60, origin)).filter(p => p.pos && isFinite(+p.pos.x));
    const players = here.map(p => {
      const em = emotes.get(p.id);
      return { id: p.id, name: p.name, district: p.district, city, look: p.look, pos: (p.pos && p.pos.pv && ((pvClaims.get(p.pos.pv) || {}).pid !== p.id || now - (pvClaims.get(p.pos.pv)?.t || 0) > PV_CLAIM_TTL_MS)) ? Object.assign({}, p.pos, { pv: null }) : p.pos, emote: em && now - em.t < (EMOTE_MS[em.e] || 4000) ? em.e : null };
    });
    for (const [id, em] of emotes) if (now - em.t > (EMOTE_MS[em.e] || 4000) + 2000) emotes.delete(id);
    const cityRows = await store.cityRows();
    const pts = Number((cityRows.find(r => r.id === city) || { points: 0 }).points);
    const bmW = cityBalls.get(city), bb = []; // 118w: serve fresh ball states; sweep stale
    if (bmW) { for (const [bid, v] of bmW) { if (now - v.t < 10000) bb.push([bid, v.x, v.z, v.vx, v.vz, v.pid]); else bmW.delete(bid); } }
    return send(res, 200, { now, players, city, online: counts[city] || 0, bb,
      goal: { points: pts % CITY_GOAL, target: CITY_GOAL, rounds: Math.floor(pts / CITY_GOAL) },
      exploringTogether: Object.values(counts).reduce((a, b) => a + b, 0) });
  }

  if (req.method === 'GET' && url.pathname === '/api/events') {
    const city = url.searchParams.get('city') || 'kerala';
    if (!CITIES.some(c => c[0] === city)) return send(res, 400, { error: 'unknown city' });
    const now = Date.now();
    return send(res, 200, { city, stage: Events.STAGE_CITIES.includes(city), now: new Date(now).toISOString(), kinds: Events.KINDS, durable: store.showStore === true && !eventsDirty, events: Events.list(eventsDb, now, city, null, await eventPresence(now)) });
  }
  if (req.method === 'GET' && url.pathname === '/api/season/me') {
    const player = await store.getPlayer(url.searchParams.get('id') || '');
    if (!player || !checkToken(player.token, req.headers.authorization)) return send(res, 401, { error: 'Sign in to view your rank.' });
    const standing = await store.seasonRank(player.id);
    return send(res, 200, { ...seasonTime(), standing, joinedAfterSeason: Date.parse(player.joinedAt) >= SEASON_END },
      { 'Cache-Control': 'private, no-store' });
  }
  if (req.method === 'GET' && url.pathname === '/api/season') { // public: names + points only
    const fm = await founderMap(); const top = await store.seasonTop(10);
    const d = dropOfDay();
    return send(res, 200, {
      season: 'Season 1', ...seasonTime(), top: top.map((p, i) => ({ rank: i + 1, name: p.name, points: Number(p.points), founder: fm.get(p.id) || null })),
      founders: { claimed: Math.min(FOUNDER_CAP, await store.playerCount()), cap: FOUNDER_CAP },
      drop: { cityName: d.cityName, reward: d.reward, endsAt: d.endsAt, claimed: await store.dropClaimCount(d.day) },
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/drop') { const d = dropOfDay(); return send(res, 200, { drop: d, claimed: await store.dropClaimCount(d.day), now: Date.now() }); }
  if (req.method === 'GET' && url.pathname === '/api/founder') { const n = (await founderMap()).get(String(url.searchParams.get('id') || '')) || null; return send(res, 200, { founder: n, cap: FOUNDER_CAP }); }
  if (url.pathname.startsWith('/api/privy/')) { /* Privy email sign-in: init (send code) / verify (link or recover) */
    if (!PRIVY_ON) return send(res, 503, { error: 'email sign-in is not configured' });
    const ip = clientIp(req);
    if (req.method === 'GET' && url.pathname === '/api/privy/status') return send(res, 200, { enabled: true });
    if (req.method === 'POST' && url.pathname === '/api/privy/init') {
      if (privyLimited(ip, 'init', 5)) return send(res, 429, { error: 'too many code requests, try again in a few minutes' });
      const body = (await readBody(req).catch(() => ({}))) || {};
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'enter a valid email' });
      const r = await fetch('https://auth.privy.io/api/v1/passwordless/init', { method: 'POST', headers: PRIVY_HEADERS, body: JSON.stringify({ email }) });
      return r.ok ? send(res, 200, { sent: true }) : send(res, 502, { error: 'could not send a code, try again' });
    }
    if (req.method === 'POST' && url.pathname === '/api/privy/verify') {
      if (privyLimited(ip, 'verify', 10)) return send(res, 429, { error: 'too many attempts, try again in a few minutes' });
      const body = (await readBody(req).catch(() => ({}))) || {};
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);
      const mode = body.mode === 'recover' ? 'recover' : body.mode === 'auto' ? 'auto' : 'link';
      const ticket = String(body.ticket || '');
      let did = null, tEmail = email;
      if (mode === 'link' && ticket) { // second step of email sign-up: a short-lived ticket minted after the code was verified
        const [td, te, tx, tsig] = ticket.split('|');
        const want = crypto.createHmac('sha256', PRIVY_TICKET_KEY).update(td + '|' + te + '|' + tx).digest('hex');
        if (!tsig || tsig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(tsig), Buffer.from(want)) || Number(tx) < Date.now()) return send(res, 401, { error: 'email check expired, verify your email again' });
        did = td; tEmail = te;
      } else if (!email || code.length !== 6) return send(res, 400, { error: 'enter the 6-digit code' });
      let acctEmail = tEmail;
      if (!did) {
      const r = await fetch('https://auth.privy.io/api/v1/passwordless/authenticate', { method: 'POST', headers: PRIVY_HEADERS, body: JSON.stringify({ email, code }) });
      if (!r.ok) return send(res, 401, { error: 'that code did not work' });
      const j = await r.json().catch(() => ({}));
      for (const t of [j.privy_access_token, j.token]) { if (t && !did) did = await privyVerifyJwt(t); }
      if (!did) return send(res, 502, { error: 'could not verify the sign-in' });
      const u = await privyUser(did);
      const acct = u && Array.isArray(u.linked_accounts) ? u.linked_accounts.find(a => a.type === 'email' && String(a.address).toLowerCase() === email) : null;
      if (!acct) return send(res, 502, { error: 'could not confirm the email' });
      }
      const link = await store.getPrivyLink(did);
      if (mode === 'auto' && !link) { const tx = Date.now() + 600e3; const tk = did + '|' + email + '|' + tx; return send(res, 200, { needsJoin: true, ticket: tk + '|' + crypto.createHmac('sha256', PRIVY_TICKET_KEY).update(tk).digest('hex') }); }
      if (mode === 'recover' || mode === 'auto') {
        if (!link) return send(res, 404, { error: 'no explorer is linked to this email yet' });
        const pl = await store.getPlayer(link.player_id);
        if (!pl) return send(res, 404, { error: 'linked explorer no longer exists' });
        const rawToken = crypto.randomBytes(24).toString('hex');
        const newStored = HASH_TOKENS ? hashToken(rawToken) : rawToken;
        await store.setToken(pl.id, newStored, pl.token); pl.token = newStored;
        return send(res, 200, { player: publicPlayer(pl), token: rawToken, email });
      }
      const m = /^Bearer (.+)$/.exec(String(req.headers.authorization || ''));
      const pid = String(body.playerId || '');
      const pl = pid ? await store.getPlayer(pid) : null;
      if (!pl || !m || !checkToken(pl.token, req.headers.authorization)) return send(res, 401, { error: 'sign in to your explorer first' });
      if (link && link.player_id !== pl.id) return send(res, 409, { error: 'this email is already linked to another explorer. Use Recover instead.' });
      await store.putPrivyLink(did, pl.id, acctEmail);
      return send(res, 200, { linked: true, email: acctEmail });
    }
    return send(res, 404, { error: 'unknown route' });
  }
  if (req.method === 'GET' && url.pathname === '/api/presence') {
    return send(res, 200, { exploringTogether: await presenceCount() });
  }
  if (req.method === 'POST' && url.pathname === '/api/voice-diag') {
    const b = await readBody(req).catch(() => ({}));
    const ok = v => String(v || '').replace(/[^a-z-]/g, '').slice(0, 14);
    voiceDiagN = (voiceDiagN || 0) + 1;
    if (voiceDiagN <= 5000) console.log('voice-diag', ok(b.s), 'ice=' + ok(b.ice), 'role=' + ok(b.role), 'pair=' + ok(b.pair), 'gather=' + ok(b.gather), 'rx=' + Math.min(99999999, Number(b.rx) || 0), 'ac=' + ok(b.ac), 'pan=' + ok(b.pan), 'ael=' + ok(b.ael), 'ms=' + Math.min(99999, Number(b.ms) || 0));
    return send(res, 200, { ok: true });
  }
    if (req.method === 'GET' && url.pathname === '/api/voice-ice') { // public ICE config + voice transport flag: STUN + TURN relays (static-auth credentials, per-request, 24h TTL)
      const user = (Math.floor(Date.now() / 1000) + 86400) + ':littleworld';
      const cred = crypto.createHmac('sha1', TURN_STATIC_SECRET).update(user).digest('base64');
      return send(res, 200, { transport: VOICE_TRANSPORT, iceServers: [
        { urls: ['stun:stun.cloudflare.com:3478', 'stun:openrelay.metered.ca:80'] },
        { urls: ['turn:staticauth.openrelay.metered.ca:80', 'turn:staticauth.openrelay.metered.ca:443', 'turn:staticauth.openrelay.metered.ca:443?transport=tcp'], username: user, credential: cred },
        { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }, // legacy public creds; kept as a second relay option while they still answer
      ] });
    }
  if (req.method === 'GET' && url.pathname === '/api/health') {
    { const cut = Date.now() - 86400000; for (const [k, t] of legacyPlayers) if (t < cut) legacyPlayers.delete(k); }
    return send(res, 200, { ok: true, storage: store.kind, voice: VOICE_ENABLED, voiceTransport: VOICE_TRANSPORT, social: SOCIAL, pairVoice: PAIR_VOICE, dmRetentionDays: SOCIAL || dmPurgeState.active ? DM_RETENTION_DAYS : null, dmPurge: SOCIAL || dmPurgeState.active ? dmPurgeState : null, voiceMax: VOICE_MAX, legacyMode: LEGACY_MODE, legacyCollects, legacyPlayers24h: legacyPlayers.size });
  }
  return send(res, 404, { error: 'not found' });
}

function sweepFreezeGames(now) {
  for (const [id, g] of freezeGames) {
    if (g.status === 'waiting' && now - g.created > Freeze.CFG.WAIT_MS) { freezeGames.delete(id); playerFreeze.delete(g.players[0].pid); }
    else if (g.status === 'finished' && now - g.phaseAt > Freeze.CFG.DONE_KEEP_MS) { freezeGames.delete(id); for (const p of g.players) if (p && !p.bot) playerFreeze.delete(p.pid); }
  }
}
function sweepFreeze(now) { sweepFreezeGames(now); for (const g of freezeGames.values()) Freeze.advance(g, now); }
function sweepEcho(now) {
  for (const [id, g] of echoGames) {
    if (g.status === 'waiting' && now - g.created > Echo.WAIT_MS) { echoGames.delete(id); playerEcho.delete(g.players[0].pid); }
    else if (g.status === 'finished' && now - g.phaseAt > Echo.DONE_KEEP_MS) { echoGames.delete(id); for (const p of g.players) if (p && !p.bot) playerEcho.delete(p.pid); }
  }
}
const citySeenAt = new Map(); // playerId -> { city, t } of last ping (stage-show host grace is per show city)
async function eventPresence(now) {
  const ids = new Set();
  for (const e of eventsDb.values()) if (!e.cancelled && e.endsAt > now) { ids.add(e.host.id); for (const id of e.dancers.keys()) ids.add(id); for (const id of e.audience) ids.add(id); }
  let rows = [];
  try { rows = await store.activePlayersByIds([...ids]); } // narrow: only show members, never the whole active world
  catch (err) { console.error('event presence lookup failed (counts degrade, shows keep running):', err.message); }
  for (const [id, s] of citySeenAt) if (s.t < now - Events.HOST_GRACE_MS * 2) citySeenAt.delete(id);
  return Events.buildPresence(rows, citySeenAt, now, PRESENCE_TTL_MS);
}
async function presenceCount() {
  const counts = await store.activeCityCounts(Date.now() - PRESENCE_TTL_MS);
  return Object.values(counts).reduce((a, b) => a + b, 0);
}

async function main() {
  Events.setBootAt(Date.now());
  store = process.env.DATABASE_URL ? await initPostgres(process.env.DATABASE_URL) : initJson(DATA_FILE);
  Events.setChangeSink(ch => {
    eventWrite(async () => {
      for (const e of ch.cancelled) await store.saveShow(e);
      if (ch.deleted.length) await store.deleteShows(ch.deleted);
    }).catch(() => { if (ch.deleted.length) { pendingEventDeletes.push(ch.deleted); if (pendingEventDeletes.length > 64) pendingEventDeletes.splice(0, pendingEventDeletes.length - 64); } });
  });
  // retention + recovery cadence while the server keeps running: every sweep retries a dirty state
  // (reconcile re-syncs everything from memory) and applies the 10-minute deletion rule. Deletions
  // normally land at the 10-minute mark via the request-driven sweep sink; this bounds recovery of
  // a failed delete to one sweep interval and covers idle servers with no API traffic.
  const purgeEvery = +process.env.EVENT_PURGE_SWEEP_MS > 0 ? +process.env.EVENT_PURGE_SWEEP_MS : 60000;
  setInterval(() => {
    const nowSweep = Date.now();
    for (const [pid, t] of tracks) if (nowSweep - t.t > 3600000) tracks.delete(pid);
    for (const [pid, e] of pickupSlots) if (!e || e.touched < nowSweep - 3600000) pickupSlots.delete(pid);
    for (const [id, em] of emotes) if (nowSweep - em.t > (EMOTE_MS[em.e] || 4000) + 60000) emotes.delete(id);
    sweepGames(nowSweep); sweepEcho(nowSweep); sweepFreeze(nowSweep); voiceSweep(nowSweep);
    eventWrite(async () => {
      if (eventsDirty || pendingEventDeletes.length) await reconcileEvents();
      const n = await store.purgeShows(Date.now() - Events.LIMITS.keepEndedMs);
      if (n) console.log('events: purged', n, 'show(s) past the 10-minute keep window');
    }).catch(() => {});
  }, purgeEvery).unref();
  { // DM retention: delete messages older than DM_RETENTION_DAYS at boot and then every sweep (DM_PURGE_SWEEP_MS, default 1 h).
    // With SOCIAL off the sweep still runs if dm_messages already exists (after a switch-off), so the expiry promise survives it; a fresh OFF install never creates the table.
    const dmPurge = async () => { try { if (!SOCIAL && !(await store.hasDmTable())) return; dmPurgeState.active = true; const n = await store.purgeDms(dmCutoff()); dmPurgeState.lastOkAt = new Date().toISOString(); dmPurgeState.deleted += n; if (n) console.log('dm: deleted', n, 'message(s) past the', DM_RETENTION_DAYS, 'day retention'); } catch (e) { dmPurgeState.failures++; dmPurgeState.lastError = String(e.message || e).slice(0, 200); console.error('dm purge failed:', dmPurgeState.lastError); } };
    await dmPurge(); setInterval(dmPurge, +process.env.DM_PURGE_SWEEP_MS > 0 ? +process.env.DM_PURGE_SWEEP_MS : 3600000).unref();
  }
  await loadLudo();
  await loadEvents();
  const server = http.createServer(async (req, res) => {
    try { //297 malformed request URLs/Host must receive400, not reject outside the handler and exit the server
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const parts = url.pathname.split('/').filter(Boolean);
      if (req.method === 'POST' && url.pathname === '/ely-rpc') { // same-origin proxy to the fixed Elysium RPC (browser CORS blocks direct calls); passport feature
        if (rpcInflight >= RPC_MAX_INFLIGHT) return send(res, 429, { error: 'rpc busy' });
        rpcInflight++;
        try {
          const chunks = []; let len = 0, tooBig = false;
          for await (const chunk of req) {
            len += chunk.length;
            if (len > RPC_MAX_BODY) { tooBig = true; break; }
            chunks.push(chunk);
          }
          if (tooBig) return send(res, 413, { error: 'body too large' });
          const upstream = await fetch(process.env.ELY_RPC_UPSTREAM || 'https://rpc.elysium.kinetiq.xyz', {
            method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000),
            headers: { 'Content-Type': 'application/json' }, body: Buffer.concat(chunks),
          }); // fixed upstream only, server holds no keys; redirects are not followed
          if (upstream.status >= 300 && upstream.status < 400) return send(res, 502, { error: 'elysium proxy failed' });
          const parts = []; let n = 0;
          const reader = upstream.body && upstream.body.getReader ? upstream.body.getReader() : null;
          if (!reader) {
            const buf = Buffer.from(await upstream.arrayBuffer());
            if (buf.length > RPC_MAX_BODY) return send(res, 502, { error: 'upstream response too large' });
            res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
            return res.end(buf);
          }
          while (true) {
            const step = await reader.read();
            if (step.done) break;
            n += step.value.byteLength;
            if (n > RPC_MAX_BODY) { await reader.cancel().catch(() => {}); return send(res, 502, { error: 'upstream response too large' }); }
            parts.push(Buffer.from(step.value));
          }
          res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
          return res.end(Buffer.concat(parts));
        } catch { return send(res, 502, { error: 'elysium proxy failed' }); }
        finally { rpcInflight--; }
      }
      if (parts[0] === 'api') return await handleApi(req, res, url, parts);
      if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
      return send(res, 405, { error: 'method not allowed' });
    } catch (err) {
      const tooBig = err && err.message === 'body too large';
      try { if (!res.headersSent) send(res, tooBig ? 413 : 400, { error: err && err.message ? err.message : 'bad request' }); } catch {}
      if (tooBig || (err && err.message === 'request timeout')) res.on('finish', () => req.destroy());
    }
  });
  server.listen(PORT, () => {
    console.log(`Vagro (independent recreation) on http://localhost:${server.address().port} - storage: ${store.kind}`);
  });
}

main().catch(err => { console.error('startup failed:', err); process.exit(1); });
