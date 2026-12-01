/* Little World on Elysium (chain id 99901, HYPE gas).
   On-chain Explorer Passport: the same in-game landmark stamps as the Sui testnet build,
   recorded on the Elysium L2 (Kinetiq L2 on Arbitrum, settling to HyperEVM).
   Stamps record in-game exploration only - they do NOT verify real-world travel or location.
   Non-financial collectible: no token, no transfer market, no sale, no value promise.
   Every transaction is signed by the player's own wallet; the game never holds keys.
   Chain facts: https://docs.elysiumswap.finance/network.html */
import { BrowserProvider, Contract, JsonRpcProvider, getAddress } from 'https://esm.sh/ethers@6.13.5';

const CHAIN_ID = window.LWElysiumChainId || 99901; // test hook override for local EVM testing
const CHAIN_ID_HEX = '0x' + CHAIN_ID.toString(16);
const RPC_URL = window.LWElysiumRpc || '/ely-rpc'; // same-origin proxy to the fixed upstream RPC (browser CORS blocks direct calls)
const EXPLORER = window.LWElysiumExplorer || 'https://elyscan.live';
const ADD_CHAIN_PARAMS = { chainId: CHAIN_ID_HEX, chainName: 'Elysium', nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: ['https://rpc.elysium.kinetiq.xyz'], blockExplorerUrls: [EXPLORER] };

/* Contract address on Elysium mainnet. null = deployment pending (contract source is in
   /contracts/ExplorerPassport.sol; deployment is a gated step funded by the deployment wallet). */
const PASSPORT_ADDRESS = window.LWElysiumContract || null;
const ABI = [
  'function mint() external',
  'function stamp(uint8 cityId) external',
  'function hasPassport(address player) external view returns (bool)',
  'function stampsOf(address player) external view returns (uint256)',
];

/* FROZEN explicit city->on-chain-id map (contract MAX_CITY_ID 36). NEVER renumber existing
   entries - old on-chain stamps must keep their meaning. New cities APPEND with the next free id only.
   Identical ids to the Sui build so a stamp means the same city on both chains. */
const CITY_ID_MAP = Object.freeze({ amsterdam:0, athens:1, auckland:2, bangkok:3, beijing:4, berlin:5, bogota:6, buenosaires:7, cairo:8, capetown:9, delhi:10, dubai:11, hongkong:12, istanbul:13, jakarta:14, kualalumpur:15, lagos:16, lima:17, lisbon:18, london:19, losangeles:20, madrid:21, marrakesh:22, mexicocity:23, moscow:24, mumbai:25, nairobi:26, newyork:27, paris:28, rio:29, rome:30, seoul:31, singapore:32, stockholm:33, sydney:34, tokyo:35, toronto:36 });
const CITY_IDS = Object.keys(CITY_ID_MAP); // index order = id order

const state = { account: null, signer: null, hasPassport: false, stamps: new Set(), busy: false };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const short = a => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';

function ui(msg, cls) { const el = $('elysium-status'); if (el) { el.textContent = msg; el.className = 'ely-status' + (cls ? ' ' + cls : ''); } }
function uiLink(msg, url, cls) {
  const el = $('elysium-status'); if (!el) return;
  el.className = 'ely-status' + (cls ? ' ' + cls : ''); el.replaceChildren();
  el.append(document.createTextNode(msg));
  if (url) {
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noreferrer noopener'; a.textContent = ' view on explorer';
    el.append(a);
  }
}

function readContract() {
  if (!PASSPORT_ADDRESS || !state.account) return null;
  const provider = new JsonRpcProvider(new URL(RPC_URL, location.origin).href, CHAIN_ID, { staticNetwork: true });
  return new Contract(PASSPORT_ADDRESS, ABI, provider);
}

async function refreshPassport() {
  const c = readContract();
  if (!c) { state.hasPassport = false; state.stamps = new Set(); return; }
  const [has, bitmap] = await Promise.all([c.hasPassport(state.account), c.stampsOf(state.account)]);
  state.hasPassport = Boolean(has);
  const bits = BigInt(bitmap);
  state.stamps = new Set();
  for (let i = 0; i < CITY_IDS.length; i++) if ((bits >> BigInt(i)) & 1n) state.stamps.add(i);
}

async function ensureChain(ethereum) {
  const current = await ethereum.request({ method: 'eth_chainId' });
  if (current === CHAIN_ID_HEX) return;
  try {
    await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_ID_HEX }] });
  } catch (e) {
    if (e && (e.code === 4902 || /unrecognized|not added|unknown chain/i.test(String(e.message || '')))) {
      await ethereum.request({ method: 'wallet_addEthereumChain', params: [ADD_CHAIN_PARAMS] });
    } else { throw e; }
  }
}

async function connectWallet() {
  if (!PASSPORT_ADDRESS) return;
  const ethereum = window.ethereum;
  if (!ethereum) { ui('No EVM wallet found in this browser. Install a wallet such as MetaMask, then connect to play on Elysium.', 'ely-warn'); return; }
  const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
  if (!accounts || !accounts.length) { ui('No account approved in the wallet.', 'ely-warn'); return; }
  await ensureChain(ethereum);
  const provider = new BrowserProvider(ethereum, CHAIN_ID);
  state.signer = await provider.getSigner();
  state.account = getAddress(accounts[0]);
  try { await refreshPassport(); } catch (e) { ui('Connected, but could not read the passport contract: ' + String(e.message || e).slice(0, 120), 'ely-warn'); }
  render();
}

async function writeContract() {
  if (!state.signer) throw new Error('wallet not connected');
  return new Contract(PASSPORT_ADDRESS, ABI, state.signer);
}

async function createPassport() {
  if (state.busy) return;
  state.busy = true; ui('Creating your on-chain passport on Elysium…');
  try {
    const c = await writeContract();
    const tx = await c.mint();
    ui('Transaction sent - waiting for confirmation…');
    await tx.wait();
    await refreshPassport();
    uiLink(state.hasPassport ? 'Passport created on Elysium.' : 'Transaction confirmed - the passport is not visible on-chain yet (indexing can lag).', EXPLORER + '/tx/' + tx.hash, state.hasPassport ? 'ely-ok' : 'ely-warn');
  } catch (e) { uiLink('Could not create passport: ' + String(e.shortMessage || e.message || e).slice(0, 160), null, 'ely-warn'); }
  state.busy = false; render();
}

async function mintStamp(cityId) {
  if (!state.hasPassport || state.busy) return;
  state.busy = true; ui('Minting stamp on Elysium…');
  try {
    const c = await writeContract();
    const tx = await c.stamp(cityId);
    ui('Transaction sent - waiting for confirmation…');
    await tx.wait();
    await refreshPassport();
    if (!state.stamps.has(cityId)) { uiLink('Transaction confirmed - the stamp is not visible on-chain yet (indexing can lag). Check the transaction before retrying.', EXPLORER + '/tx/' + tx.hash, 'ely-warn'); }
    else { ui('Stamp minted on-chain on Elysium.', 'ely-ok'); }
  } catch (e) { uiLink('Mint failed: ' + String(e.shortMessage || e.message || e).slice(0, 160), null, 'ely-warn'); }
  state.busy = false; render();
}

function render() {
  const root = $('elysium-passport'); if (!root) return;
  root.replaceChildren();
  const h = document.createElement('h3'); h.textContent = 'Elysium passport (Hyperliquid L2)';
  const note = document.createElement('p'); note.className = 'ely-note';
  note.textContent = 'In-game exploration record on the Elysium chain (HYPE gas). Stamps record in-game exploration only - not real-world travel. Non-financial collectible; no token, no sale, no value promise.';
  root.append(h, note);
  if (!PASSPORT_ADDRESS) {
    const p = document.createElement('p'); p.className = 'ely-note';
    p.textContent = 'Contract deployment pending - the passport contract is written and tested, and goes live once deployment is approved and funded. Nothing to connect yet.';
    root.append(p);
    return;
  }
  if (!state.account) {
    const b = document.createElement('button'); b.className = 'lk-btn'; b.type = 'button'; b.textContent = 'Connect EVM wallet (Elysium)';
    b.onclick = () => connectWallet().catch(e => ui('Connect failed: ' + (e.message || e), 'ely-warn'));
    root.append(b);
    return;
  }
  const addr = document.createElement('p'); addr.className = 'ely-addr';
  addr.textContent = 'Wallet (Elysium): ' + short(state.account);
  root.append(addr);
  if (!state.hasPassport) {
    const b = document.createElement('button'); b.className = 'lk-btn'; b.type = 'button'; b.disabled = state.busy;
    b.textContent = 'Create on-chain passport';
    b.onclick = () => createPassport();
    root.append(b);
    return;
  }
  const p = document.createElement('p');
  p.innerHTML = 'Passport active · ' + state.stamps.size + ' / ' + CITY_IDS.length + ' on-chain stamps · <a href="' + esc(EXPLORER + '/address/' + state.account) + '" target="_blank" rel="noreferrer noopener">view wallet</a>';
  root.append(p);
  const sessionStamps = (window.LW_SESSION_PASSPORT || {});
  const list = document.createElement('ul'); list.className = 'ely-stamps';
  CITY_IDS.forEach((cid, i) => {
    if (!sessionStamps[cid]) return; // only cities stamped this session can be minted now
    const li = document.createElement('li');
    const onchain = state.stamps.has(i);
    li.textContent = cid + (onchain ? ' · on-chain ✓' : '');
    if (!onchain) {
      const b = document.createElement('button'); b.className = 'lk-btn lk-btn-ghost'; b.type = 'button'; b.disabled = state.busy;
      b.textContent = 'Mint on-chain';
      b.onclick = () => mintStamp(i);
      li.append(' ', b);
    }
    list.append(li);
  });
  if (!list.children.length) {
    const li = document.createElement('li'); li.textContent = 'Stamp a landmark this session, then mint it here.';
    list.append(li);
  }
  root.append(list);
}

window.LWElysium = {
  init() {
    render();
    window.addEventListener('lw-session-stamp', () => render());
  },
  sessionStamp() { window.dispatchEvent(new CustomEvent('lw-session-stamp')); },
};

// boot
try { window.LWElysium.init(); } catch (e) { console.error('elysium init failed', e); }
