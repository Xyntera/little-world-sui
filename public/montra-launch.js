/* In-game token launch through Montra Markets (Elysium). Docs: https://montramarkets.xyz/docs/build
   The player's own wallet signs one launch transaction. The game never holds keys, never takes a fee,
   and attaches the Vagro builder code (ERC-8021 suffix) so launches made here are attributed.
   Tokens are user-created, not made, checked or endorsed by Vagro. */
import { BrowserProvider, Contract, Interface, JsonRpcProvider, getAddress, hexlify, randomBytes, ZeroAddress, ZeroHash, parseEther } from 'https://esm.sh/ethers@6.13.5';
const API = 'https://api.montramarkets.xyz', CHAIN_ID = 99901, CODE = 'vagro';
const toHex = s => [...new TextEncoder().encode(s)].map(b => b.toString(16).padStart(2, '0')).join('');
export const BUILDER_SUFFIX = '0x' + toHex(CODE) + CODE.length.toString(16).padStart(2, '0') + '00' + '80218021802180218021802180218021';
let abiCache = null;
async function abi() { if (!abiCache) abiCache = await (await fetch('/montra-factory-abi.json')).json(); return abiCache.abi || abiCache; }
async function post(path, init) { const r = await fetch(API + path, Object.assign({ method: 'POST' }, init)), b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error || ('Montra ' + r.status)); return b; }
export function cleanSymbol(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }
export async function launchToken({ name, symbol, description, imageBlob, website, firstBuyHype }, say) {
  say = say || (() => {});
  const eth = window.ethereum; if (!eth) throw new Error('No EVM wallet found. Install a wallet such as MetaMask.');
  name = String(name || '').trim().slice(0, 32); symbol = cleanSymbol(symbol);
  if (name.length < 2 || symbol.length < 2) throw new Error('Give it a name and a symbol of 2 to 8 letters or digits.');
  say('Reading Montra settings...');
  const cfg = await (await fetch(API + '/api/config')).json();
  if (!cfg.launchEnabled) throw new Error('Montra launches are paused right now.');
  const row = (cfg.configs || []).find(c => c.enabled && c.quote === ZeroAddress && Number(c.totalFeePips) === 10000);
  if (!row) throw new Error('No open HYPE launch row right now.');
  const factoryAddr = getAddress(cfg.contracts.factory);
  const accounts = await eth.request({ method: 'eth_requestAccounts' });
  const chain = await eth.request({ method: 'eth_chainId' });
  if (parseInt(chain, 16) !== CHAIN_ID) await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x' + CHAIN_ID.toString(16) }] });
  const provider = new BrowserProvider(eth, CHAIN_ID), signer = await provider.getSigner();
  say('Uploading the picture...');
  const image = await post('/api/metadata/image', { headers: { 'content-type': imageBlob.type || 'image/png' }, body: imageBlob });
  const meta = await post('/api/metadata', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, symbol, description: String(description || '').slice(0, 280), image: image.uri, website: website || 'https://www.vagro.xyz/' }) });
  const A = await abi(), iface = new Interface(A), factory = new Contract(factoryAddr, A, signer);
  const fee = await new Contract(factoryAddr, A, new JsonRpcProvider(new URL('/ely-rpc', location.origin).href, CHAIN_ID, { staticNetwork: true, batchMaxCount: 1 })).launchFee();
  const buy = firstBuyHype ? parseEther(String(firstBuyHype)) : 0n;
  const p = { name, symbol, metadataURI: meta.uri, profile: { logo: image.uri, description: String(description || '').slice(0, 280), socials: { telegram: '', twitter: '', discord: '', website: website || 'https://www.vagro.xyz/', extra: '' } }, configId: BigInt(row.id), supply: 0n, salt: hexlify(randomBytes(32)), feeRecipients: [], feeShares: [], firstBuyAmount: buy, firstBuyMinOut: 0n, permit: { deadline: 0n, v: 0, r: ZeroHash, s: ZeroHash } };
  const tx0 = await factory.launch.populateTransaction(p, { value: fee + buy });
  tx0.data = tx0.data + BUILDER_SUFFIX.slice(2);
  say('Confirm in your wallet...');
  const tx = await signer.sendTransaction(tx0);
  say('Launching... waiting for the chain.');
  const rc = await tx.wait();
  let token = null; for (const l of rc.logs) { try { const e = iface.parseLog(l); if (e && e.name === 'TokenLaunched') token = e.args.token; } catch {} }
  return { hash: tx.hash, token };
}
