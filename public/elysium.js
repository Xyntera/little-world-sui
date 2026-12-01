/* Little World on Elysium (chain id 99901, HYPE gas).
   On-chain Explorer Passport: in-game landmark stamps recorded
   on the Elysium L2 (Kinetiq L2 on Arbitrum, settling to HyperEVM).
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

/* ExplorerPassport on Elysium mainnet. Deployed 2026-12-01 (tx 0x6cf5d2df3ec2b79c95726349d49241bc1e65e93bf5c321bf1f265ce64ef32d41).
   Source: /contracts/ExplorerPassport.sol */
const PASSPORT_ADDRESS = window.LWElysiumContract || '0x7Ea1B6Ff078F16956Ac5968411Fd173bD87C7752';
/* ExplorerPassportNFT on Elysium mainnet. Deployed 2026-12-01 (tx 0xa9fa8c3427933598979c3772aff9defd7e01d2e30d7ace35a005fb9d264d7f72).
   One unique soulbound passport NFT per wallet. Source: /contracts/ExplorerPassportNFT.sol */
const NFT_ADDRESS = window.LWElysiumNftContract || '0xd02f9A54185eAf0706719169077d79649a068Ab4';
const NFT_ABI = [
  'function mint() external returns (uint256)',
  'function passportIdOf(address player) external view returns (uint256)',
  'function totalMinted() external view returns (uint256)',
  'function tokenURI(uint256 tokenId) external view returns (string)',
];
/* VAGRO coin contract address. Empty until the coin launches - the UI shows a placeholder and NEVER a fake address. */
const CA_ADDRESS = window.LWVagroCoin || '';
const ABI = [
  'function mint() external',
  'function stamp(uint8 cityId) external',
  'function hasPassport(address player) external view returns (bool)',
  'function stampsOf(address player) external view returns (uint256)',
];

/* FROZEN explicit city->on-chain-id map (contract MAX_CITY_ID 36). NEVER renumber existing
   entries - old on-chain stamps must keep their meaning. New cities APPEND with the next free id only. */
const CITY_ID_MAP = Object.freeze({ amsterdam:0, athens:1, auckland:2, bangkok:3, beijing:4, berlin:5, bogota:6, buenosaires:7, cairo:8, capetown:9, delhi:10, dubai:11, hongkong:12, istanbul:13, jakarta:14, kualalumpur:15, lagos:16, lima:17, lisbon:18, london:19, losangeles:20, madrid:21, marrakesh:22, mexicocity:23, moscow:24, mumbai:25, nairobi:26, newyork:27, paris:28, rio:29, rome:30, seoul:31, singapore:32, stockholm:33, sydney:34, tokyo:35, toronto:36 });
const CITY_IDS = Object.keys(CITY_ID_MAP); // index order = id order

const state = { account: null, signer: null, hasPassport: false, stamps: new Set(), nftId: 0, busy: false };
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
  try {
    const provider = new JsonRpcProvider(new URL(RPC_URL, location.origin).href, CHAIN_ID, { staticNetwork: true });
    const nft = new Contract(NFT_ADDRESS, NFT_ABI, provider);
    state.nftId = Number(await nft.passportIdOf(state.account));
  } catch { state.nftId = 0; }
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

async function mintNFT() {
  if (state.busy) return;
  state.busy = true; ui('Minting your unique passport NFT on Elysium…');
  try {
    const c = new Contract(NFT_ADDRESS, NFT_ABI, state.signer);
    const tx = await c.mint();
    ui('Transaction sent - waiting for confirmation…');
    await tx.wait();
    await refreshPassport();
    uiLink(state.nftId ? 'Passport NFT #' + state.nftId + ' is yours - soulbound to your wallet.' : 'Transaction confirmed - the NFT is not visible on-chain yet (indexing can lag).', EXPLORER + '/tx/' + tx.hash, state.nftId ? 'ely-ok' : 'ely-warn');
  } catch (e) { uiLink('Could not mint NFT: ' + String(e.shortMessage || e.message || e).slice(0, 160), null, 'ely-warn'); }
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

function playerName() {
  const n = window.LW_PLAYER_NAME || (window.__lk && window.__lk.player && window.__lk.player.name) || '';
  return String(n).trim().slice(0, 24);
}

function render() {
  const root = $('elysium-passport'); if (!root) return;
  root.replaceChildren();
  const name = playerName();
  const h = document.createElement('h3');
  h.textContent = state.account && name ? name + '\u2019s Elysium passport' : 'Elysium passport (Hyperliquid L2)';
  const note = document.createElement('p'); note.className = 'ely-note';
  note.textContent = 'Your travel stamp book on the Elysium blockchain. Create it once with your wallet, then every city landmark you stamp in the game is recorded on-chain. It is yours - nobody can fake it or take it. Creating and stamping cost a tiny bit of HYPE gas (about 0.00002 each). It records in-game exploring only, not real-world travel. No token, no sale, no value promise.';
  root.append(h, note);
  if (!PASSPORT_ADDRESS) {
    const p = document.createElement('p'); p.className = 'ely-note';
    p.textContent = 'Contract deployment pending - the passport contract is written and tested, and goes live once deployment is approved and funded. Nothing to connect yet.';
    root.append(p);
    return;
  }
  if (!state.account) {
    const g = document.createElement('p'); g.className = 'ely-addr';
    g.textContent = name ? name + ' · Guest explorer' : 'Guest explorer';
    const g2 = document.createElement('p'); g2.className = 'ely-note';
    g2.textContent = 'Your game name is just a label for now - a passport only counts with a wallet. Connect one and the passport becomes yours, tied to your wallet, with your name on it.';
    const b = document.createElement('button'); b.className = 'lk-btn'; b.type = 'button'; b.textContent = 'Connect EVM wallet (Elysium)';
    b.onclick = () => connectWallet().catch(e => ui('Connect failed: ' + (e.message || e), 'ely-warn'));
    root.append(g, g2, b);
    appendExtras(root, false);
    return;
  }
  const addr = document.createElement('p'); addr.className = 'ely-addr';
  addr.textContent = (name ? name + ' · ' : '') + 'Wallet (Elysium): ' + short(state.account);
  root.append(addr);
  if (!state.hasPassport) {
    const b = document.createElement('button'); b.className = 'lk-btn'; b.type = 'button'; b.disabled = state.busy;
    b.textContent = 'Create on-chain passport';
    b.onclick = () => createPassport();
    root.append(b);
    appendExtras(root, false);
    return;
  }
  const p = document.createElement('p');
  p.innerHTML = (name ? esc(name) + '\u2019s passport · ' : 'Passport active · ') + state.stamps.size + ' / ' + CITY_IDS.length + ' on-chain stamps · unique to your wallet · <a href="' + esc(EXPLORER + '/address/' + state.account) + '" target="_blank" rel="noreferrer noopener">view on explorer</a>';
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

  appendExtras(root, true);
}

/* NFT, roadmap and VAGRO coin sections - shown in every branch (guests see them as a preview). */
function appendExtras(root, canMint) {
  /* passport NFT: one unique soulbound NFT per explorer */
  const nh = document.createElement('h3'); nh.textContent = 'Passport NFT';
  const nn = document.createElement('p'); nn.className = 'ely-note';
  nn.textContent = 'One unique NFT for your passport, soulbound to your wallet: it can never be transferred or faked. Minting costs a tiny bit of your own HYPE gas (about 0.00004).' + (canMint ? '' : ' Connect a wallet and create your passport to mint it.');
  root.append(nh, nn);
  if (state.nftId) {
    const np = document.createElement('p');
    np.innerHTML = 'Your passport NFT <strong>#' + state.nftId + '</strong> · soulbound · <a href="' + esc(EXPLORER + '/token/' + NFT_ADDRESS + '/instance/' + state.nftId) + '" target="_blank" rel="noreferrer noopener">view on explorer</a>';
    root.append(np);
  } else if (canMint) {
    const b = document.createElement('button'); b.className = 'lk-btn'; b.type = 'button'; b.disabled = state.busy;
    b.textContent = 'Mint my passport NFT';
    b.onclick = () => mintNFT();
    root.append(b);
  }

  /* explorer roadmap: every city, stamped or not */
  const rh = document.createElement('h3'); rh.textContent = 'Explorer roadmap · ' + state.stamps.size + ' / ' + CITY_IDS.length + ' cities';
  const rl = document.createElement('ul'); rl.className = 'ely-stamps';
  CITY_IDS.forEach((cid, i) => {
    const li = document.createElement('li');
    li.textContent = cid + (state.stamps.has(i) ? ' · on-chain ✓' : ' · not stamped yet');
    if (!state.stamps.has(i)) li.style.opacity = '.55';
    rl.append(li);
  });
  root.append(rh, rl);

  /* VAGRO coin CA slot: placeholder until launch, never a fake address */
  const ch = document.createElement('h3'); ch.textContent = 'VAGRO coin';
  const cp = document.createElement('p'); cp.className = 'ely-note';
  if (CA_ADDRESS) {
    cp.innerHTML = 'Contract: <a href="' + esc(EXPLORER + '/address/' + CA_ADDRESS) + '" target="_blank" rel="noreferrer noopener">' + esc(CA_ADDRESS) + '</a>';
  } else {
    cp.textContent = 'Launching soon on Elysium. The official contract address will appear here and only here - never trust an address from anywhere else.';
  }
  root.append(ch, cp);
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
