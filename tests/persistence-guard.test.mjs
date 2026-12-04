import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/* Persistence guard (Dec 4, strong-engine pass 2): locks the bug class that silently
   dropped wallet/wallet_verified in prod - a player column existed in getPlayer's
   SELECT but had no Postgres write path, so saves erased it.
   Rule: every column getPlayer reads must have (a) an INSERT path in putPlayer AND
   (b) an UPDATE path in putPlayer's ON CONFLICT or a dedicated setter - or be on the
   explicit static list (set once at join, never changes). Add a column? Add its write
   path here and in server.js, or this test fails before prod finds out. */

const src = await readFile(new URL('../server.js', import.meta.url), 'utf8');

const selectMatch = src.match(/SELECT id, token, name, district, city, points, look, auth, pos, facts, wallet, wallet_verified AS "walletVerified", joined_at AS "joinedAt", last_seen AS "lastSeen" FROM players/);
const SELECT_COLS = ['id', 'token', 'name', 'district', 'city', 'points', 'look', 'auth', 'pos', 'facts', 'wallet', 'wallet_verified', 'joined_at', 'last_seen'];

const insertMatch = src.match(/INSERT INTO players \(([^)]+)\)/);
const INSERT_COLS = insertMatch ? insertMatch[1].split(',').map(s => s.trim()) : [];

const updateMatch = src.match(/ON CONFLICT \(id\) DO UPDATE SET ([^*]+?)\`, \/\* points deliberately/);
const UPDATE_COLS = updateMatch ? [...updateMatch[1].matchAll(/(\w+)=/g)].map(m => m[1]) : [];

// dedicated write paths in server.js (function name -> columns it persists)
const SETTERS = {
  setToken: ['token'],
  setPlayerFact: ['facts'],
  setWallet: ['wallet', 'wallet_verified'],
  addPoints: ['points'], // atomic SQL increment; putPlayer deliberately never overwrites points
  payLudo: ['points'],
};
const SETTER_COLS = Object.values(SETTERS).flat();

// columns written once at join and never meant to change afterwards
const STATIC_COLS = ['id', 'auth', 'joined_at'];

test('getPlayer SELECT list stays in sync with the guard (edit both together)', () => {
  assert.ok(selectMatch, 'getPlayer SELECT changed - update SELECT_COLS in this test and re-audit write paths');
});

test('every player column has an insert path', () => {
  for (const c of SELECT_COLS) assert.ok(INSERT_COLS.includes(c) || c === 'facts' || c === 'wallet' || c === 'wallet_verified', `${c} missing from putPlayer INSERT (or its default/migration)`);
});

test('every player column has an update path or is static by design', () => {
  for (const c of SELECT_COLS) {
    if (STATIC_COLS.includes(c)) continue;
    const covered = UPDATE_COLS.includes(c) || SETTER_COLS.includes(c);
    assert.ok(covered, `${c} has no UPDATE path: add it to putPlayer ON CONFLICT or a dedicated setter (this is how wallet was silently dropped in prod)`);
  }
});

test('the dedicated setters still exist in server.js', () => {
  for (const fn of Object.keys(SETTERS)) assert.ok(src.includes(`async ${fn}(`), `${fn} missing`);
});

test('points is never overwritten by a full-row save (atomic writers only)', () => {
  assert.ok(!UPDATE_COLS.includes('points'), 'putPlayer ON CONFLICT must not write points - addPoints/payLudo own it atomically');
});
