'use strict';
/* EIP-712 attestation signer for VagroBadges (Elysium). Server-side only; the key lives in a config var. */
const crypto = require('crypto');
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

const pad32 = v => { const b = Buffer.alloc(32); let x = BigInt(v); for (let i = 31; i >= 0 && x > 0n; i--) { b[i] = Number(x & 0xffn); x >>= 8n; } return b; };
const addr32 = a => Buffer.concat([Buffer.alloc(12), Buffer.from(String(a).replace(/^0x/, ''), 'hex')]);
const CHAIN_ID = 99901;
function makeAttestor(keyHex, contract, domainName) {
  domainName = domainName || 'Vagro Badges';
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(keyHex || '') || !/^0x[0-9a-fA-F]{40}$/.test(contract || '')) return null;
  const d = Buffer.from(keyHex.replace(/^0x/, ''), 'hex');
  const ecdh = crypto.createECDH('secp256k1'); ecdh.setPrivateKey(d);
  const pub = ecdh.getPublicKey(null, 'uncompressed'); // 04 || x || y
  const address = '0x' + keccak256(pub.subarray(1)).subarray(12).toString('hex');
  const domainTypeHash = keccak256(Buffer.from('EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'));
  const domainSep = keccak256(Buffer.concat([domainTypeHash, keccak256(Buffer.from(domainName)), keccak256(Buffer.from('1')), pad32(CHAIN_ID), addr32(contract)]));
  const claimTypeHash = keccak256(Buffer.from('Claim(address player,uint256 badgeId,uint256 deadline)'));
  /* ECDSA over secp256k1 with RFC 6979 deterministic nonce (HMAC-SHA256), low-s. */
  const dBig = BigInt('0x' + d.toString('hex'));
  const hm = (k, ...parts) => crypto.createHmac('sha256', k).update(Buffer.concat(parts)).digest();
  function nonces(h1) {
    let K = Buffer.alloc(32, 0), V = Buffer.alloc(32, 1);
    K = hm(K, V, Buffer.from([0]), pad32(dBig), h1); V = hm(K, V);
    K = hm(K, V, Buffer.from([1]), pad32(dBig), h1); V = hm(K, V);
    return { next() { for (;;) { V = hm(K, V); const k = BigInt('0x' + V.toString('hex')); if (k > 0n && k < SEC_N) return k; K = hm(K, V, Buffer.from([0])); V = hm(K, V); } } };
  }
  function signDigest(digest) {
    const e = BigInt('0x' + digest.toString('hex')) % SEC_N, gen = nonces(digest);
    for (let tries = 0; tries < 20; tries++) {
      const k = gen.next(), R = ecMul(k, SEC_G); if (!R) continue;
      const r = R[0] % SEC_N; if (r === 0n) continue;
      let s = modP(invMod(k, SEC_N) * (e + r * dBig), SEC_N); if (s === 0n) continue;
      if (s > SEC_N / 2n) s = SEC_N - s;
      for (const rec of [0, 1]) if ((ecrecoverAddress(digest, r, s, rec) || '').toLowerCase() === address.toLowerCase()) return Buffer.concat([pad32(r), pad32(s), Buffer.from([27 + rec])]);
    }
    throw new Error('sign failed');
  }
  function signClaim(player, badgeId, deadline) {
    const digest = keccak256(Buffer.concat([Buffer.from([0x19, 0x01]), domainSep, keccak256(Buffer.concat([claimTypeHash, addr32(player), pad32(badgeId), pad32(deadline)]))]));
    return '0x' + signDigest(digest).toString('hex');
  }
  const cpTypeHash = keccak256(Buffer.from('Checkpoint(address player,uint256 season,uint256 points,uint256 achievements,uint256 deadline)'));
  function signCheckpoint(player, season, points, achievements, deadline) { // VagroSeason: same key, own domain
    const digest = keccak256(Buffer.concat([Buffer.from([0x19, 0x01]), domainSep, keccak256(Buffer.concat([cpTypeHash, addr32(player), pad32(season), pad32(points), pad32(achievements), pad32(deadline)]))]));
    return '0x' + signDigest(digest).toString('hex');
  }
  return { address, signClaim, signCheckpoint };
}
module.exports = { makeAttestor, keccak256, CHAIN_ID };
