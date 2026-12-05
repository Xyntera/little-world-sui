import { trails, recordVisit, savedVisit, trailProgress } from '/passport-trails.js';
import { trailBadge } from '/trail-art.js';
import { seasonClock } from '/season-clock.js';
import { founderCard, shareFounderCard } from '/founder-card.js';
import { cameraFootprintFraction } from '/camera-footprint.js';
import { createClipRecorder, pickClipMime } from '/cliprec.js';
import { clearVehicleExit } from '/vehicle-exit.js';
import { createDrivePractice } from '/drive-practice.js';
import { createFootball } from '/football.js';
import { STAGE_DANCES, danceName, stageGroups } from '/stage-groups.js';
import { detailVehicle } from '/vehicle-detail.js';
import { chooseTaxiApproach, taxiApproachClear } from '/taxi-approach.js';
/* Little World - independent 3D game inspired by Little Kerala. Three.js client wired to this app's own /api. */
import * as THREE from '/vendor/three.module.js';
import { buildWorld, DISTRICTS, WORLD, districtAt, districtZone, shoreXAt } from '/world.js';
import { buildCity, CITY_DEFS, CITY_AIRPORTS, LANDMARK_NAMES, LANDMARK_FACTS, CITY_ITEMS, STAGE_THEMES } from '/cities.js';
import { buildTransit, roadX, roadPhase } from '/transit.js';
import { loadGlbVehicle, GLB_VEH } from '/vehicles-glb.js';
import { LAND_PATH } from '/worldmap.js';
import { createDiscovery } from '/discovery.js';
import { createOuting } from '/city-outing.js';
import { createFootballVisit } from '/football-visit.js';
import { cameraLineClear } from '/camera-clearance.js';
import { createLocalMap, drawExploreMap } from '/localmap.js';
import { syncBeat, beatNow, buildAvatar, animateAvatar, ridePose, setRidePose, SKIN_TONES, HAIR_COLORS, PRESETS } from '/avatar.js';
import { OUTFITS } from '/outfits.js';

const HAIR_STYLES = ['Short', 'Plait', 'Bun', 'Mullappoo', 'Curly', 'Ponytail', 'Long', 'Spiky'];
const ITEM_TYPES = [
  { name: 'flower', en: 'Flower', points: 5, w: .42 },
  { name: 'mango', en: 'Mango', points: 10, w: .3 },
  { name: 'jackfruit', en: 'Jackfruit', points: 15, w: .16 },
  { name: 'umbrella', en: 'Umbrella', points: 25, w: .09 },
  { name: 'banana', en: 'Banana', points: 100, w: .03 },
];
const cityItem = t => (CITY_ITEMS[state.city] || {})[t.name];
const itemLabel = t => cityItem(t) ? cityItem(t)[0] : t.en; // Dec 1: English everywhere, no Malayalam
/* Dec 1: home-country pick (was Kerala district). account.district holds the country id ('none' if
   unpicked). The live list comes from /api/districts; this static copy is the offline fallback. */
const COUNTRIES_FALLBACK = ['Argentina', 'Australia', 'Brazil', 'Canada', 'China', 'Colombia', 'Egypt', 'France', 'Germany', 'Greece', 'Hong Kong', 'India', 'Indonesia', 'Italy', 'Japan', 'Kenya', 'Malaysia', 'Mexico', 'Morocco', 'Netherlands', 'New Zealand', 'Nigeria', 'Peru', 'Portugal', 'Russia', 'Singapore', 'South Africa', 'South Korea', 'Spain', 'Sweden', 'Thailand', 'Turkey', 'UAE', 'UK', 'USA']
  .map(n => ({ id: n.toLowerCase().replace(/[^a-z0-9]+/g, ''), name: n }));
let COUNTRIES = COUNTRIES_FALLBACK;
const countryName = id => { const c = COUNTRIES.find(c => c.id === id); return c ? c.name : ''; };
const EMO = { wave: 'waves', laugh: 'laughs', dance: 'dances', party: 'parties', heart: 'sends love', clap: 'claps', bow: 'bows', bhangra: 'does bhangra', disco: 'goes disco', robot: 'does the robot', spin: 'spins', moonwalk: 'moonwalks', garba: 'does garba', kathak: 'dances kathak', salsa: 'dances salsa', breakdance: 'breakdances', ballet: 'dances ballet', hula: 'dances hula', jump: 'jumps', sit: 'sits' };
const DANCES = ['dance', 'party', 'bhangra', 'disco', 'robot', 'spin', 'moonwalk', 'garba', 'kathak', 'salsa', 'breakdance', 'ballet', 'hula', 'jump'];
const LS_KEY = 'lk.account.v1';
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const state = {
  account: null, points: 0, stage: 'intro', panel: 'none',
  monsoon: false, muted: false, apiDown: false, districtIdx: -1, city: 'kerala',
};

/* ---------- API ---------- */
async function api(path, opts) {
  const account = state.account;
  const res = await fetch('/api' + path, Object.assign({
    headers: Object.assign({ 'Content-Type': 'application/json' },
      state.account && state.account.token ? { Authorization: 'Bearer ' + state.account.token } : {}),
  }, opts || {}));
  if (!res.ok) {
    let m = 'api ' + res.status; try { const j = await res.clone().json(); if (j && j.error) m = j.error; } catch {}
    if (res.status === 404 && m === 'player not found' && account?.playerId && account === state.account &&
        path.split(/[/?]/)[2] === account.playerId && path.startsWith('/players/')) {
      // The free host's disk resets when it sleeps, so a saved session outlives its server-side
      // player. Rejoin silently with the same name/look instead of showing the raw 404 text.
      recoverStaleSession();
      m = 'Session expired while the game server slept - reconnecting you now.';
    }
    const e = new Error(m); e.status = res.status; throw e;
  }
  return res.json();
}
let sessionRecovery = null;
async function recoverStaleSession() {
  if (sessionRecovery) return sessionRecovery;
  const acc = state.account;
  sessionRecovery = (async () => {
    try {
      const district = COUNTRIES.some(c => c.id === acc.district) ? acc.district : 'none';
      const r = await api('/join', { method: 'POST', body: JSON.stringify({ name: acc.name || 'Guest', district, adult: true, look: acc.look || {} }) });
      if (acc !== state.account) return false; // account changed while rejoining; leave the newer one alone
      state.account = { playerId: r.player.id, token: r.token, name: r.player.name, district: r.player.district, look: r.player.look };
      saveAccount();
      setPoints(r.player.points);
      if (state.panel === 'board') renderBoard();
      if (state.panel === 'passport') renderPassport();
      state._pingAckGen = -1; // collects gate until a ping under the new session acks this city
      if (V.on) voiceCleanup(); // voice was joined under the forgotten id; user taps once to rejoin
      pushToast('The game server slept and forgot this session - you are back as ' + r.player.name + '. Points restart on this free demo host.', 'session-recover');
      return true;
    } catch {
      if (acc !== state.account) return false;
      pushToast('The game server is unreachable right now - you can keep exploring, progress will not save.', 'session-recover');
      return false;
    } finally { setTimeout(() => { sessionRecovery = null; }, 5000); }
  })();
  return sessionRecovery;
}
async function boundedRead(path){
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
 try{return await api(path,{signal:abort.signal});}finally{clearTimeout(timer);}
}
const saveAccount = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(state.account)); } catch {} };
const loadAccount = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { return null; } };

/* ---------- audio ---------- */
let AC = null;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch {} } return AC; }
function chime(freqs, dur, type) {
  if (state.muted) return; const ac = audio(); if (!ac) return;
  freqs.forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(.0001, ac.currentTime + i * .07);
    g.gain.exponentialRampToValueAtTime(.22, ac.currentTime + i * .07 + .02);
    g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + i * .07 + (dur || .3));
    o.connect(g).connect(ac.destination);
    o.onended=()=>{o.disconnect();g.disconnect();};
    o.start(ac.currentTime + i * .07); o.stop(ac.currentTime + i * .07 + (dur || .3) + .05);
  });
}
let transitNode = null;
function transitSound(on, kind) { // 150i: crossing engine/ambience - air: low hum; sea: water noise. Follows the rainSound pattern; gain follows the crossing's own pacing (set in updatePlayer)
  const ac = audio(); if (!ac) return;
  if (on && !transitNode) {
    if (ac.state === 'suspended') ac.resume().catch(() => {}); // crossings start from a gate click (a user gesture), so resume is permitted
    const g = ac.createGain(); g.gain.value = 0;
    if (kind === 'air' || kind === 'road') {
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = kind === 'road' ? 58 : 82;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'road' ? 240 : 320;
      o.connect(f).connect(g).connect(ac.destination); o.start();
      transitNode = { o, f, g, kind };
    } else {
      const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * .5;
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
      src.connect(f).connect(g).connect(ac.destination); src.start();
      transitNode = { src, f, g, kind };
    }
  } else if (!on && transitNode) { try { (transitNode.o || transitNode.src).stop(); } catch {} for(const n of [transitNode.o||transitNode.src,transitNode.f,transitNode.g]){try{n.disconnect();}catch{}} transitNode = null; }
}
let rainNode = null;
function rainSound(on) {
  const ac = audio(); if (!ac) return;
  if (on && !rainNode) {
    const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * .5;
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = .4;
    const g = ac.createGain(); g.gain.value = state.muted ? 0 : .12;
    src.connect(f).connect(g).connect(ac.destination); src.start();
    rainNode = { src, f, g };
  } else if (!on && rainNode) { try { rainNode.src.stop(); } catch {} for(const n of [rainNode.src,rainNode.f,rainNode.g]){try{n.disconnect();}catch{}} rainNode = null; }
  if (rainNode) rainNode.g.gain.value = state.muted ? 0 : .12;
}

/* ---------- toasts ---------- */
const toastHome=$('toasts').parentElement;
function pushToast(text, key, deco) {
  if (key) document.querySelectorAll('#toasts .lk-toast[data-key="' + key + '"]').forEach(n => n.remove());
  const el = document.createElement('div');
  el.className = 'lk-toast' + (deco ? ' lk-deco' : ''); el.textContent = text; if (key) el.dataset.key = key;
  $('toasts').appendChild(el); while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  setTimeout(() => el.remove(), 3400);
}

/* ---------- stage / panels ---------- */
function setStage(s) {
  if(s!=='play')closeRideSheets();
  state.stage = s;
  $('intro').hidden = s !== 'intro';
  $('play').hidden = s === 'intro';
  $('onboard').hidden = s !== 'onboard';
  $('district-tag').hidden = !(s === 'play');
}
function setPanel(p) {
  closeGate();
  state.panel = state.panel === p ? 'none' : p;
  document.body.classList.toggle('lk-panel-open',state.panel!=='none');
  if(state.panel!=='none'){closeRideSheets();state._resetInput?.();}
  if (state.panel !== 'none' && typeof hideArrival === 'function') hideArrival(); // a side panel owns the screen; don't float the arrival banner over it
  (state.panel==='voice'?$('voice-feedback'):state.panel==='echo'?$('echo-feedback'):toastHome).appendChild($('toasts'));
  $('toasts').classList.toggle('is-panel', state.panel !== 'none'); // panels own the screen: decorative toasts hide behind them, must-see feedback (errors, refusals, confirmations) still shows
  $('panel-explore').hidden = state.panel !== 'explore';
  $('explore-discovery').hidden=!discovery.available;$('explore-discovery').textContent=state._protoPrague?'Open bridge discovery walk':state.city==='cairo'?'Open Cairo discovery walk':state.city==='london'?'Open London discovery walk':state.city==='paris'?'Open Paris discovery walk':state.city==='tokyo'?'Open Tokyo discovery walk':'Open Sydney discovery walk';
  $('panel-discovery').hidden=state.panel!=='discovery';
  if(state.panel==='explore'){drawExploreMap($('explore-map-preview'),worldData,player);outing.render();footballVisit.render();}
  if(state.panel==='explore'){
    const panel=$('panel-explore');
    panel.querySelectorAll('[data-srcset]').forEach(el=>{el.srcset=el.dataset.srcset;delete el.dataset.srcset;});
    panel.querySelectorAll('[data-src]').forEach(el=>{el.src=el.dataset.src;delete el.dataset.src;});
  }
  $('panel-board').hidden = state.panel !== 'board';
  $('panel-look').hidden = state.panel !== 'look';
  $('panel-help').hidden = state.panel !== 'help';
  $('panel-travel').hidden = state.panel !== 'travel';
  $('panel-localmap').hidden = state.panel !== 'localmap';
  if (state.panel === 'localmap') localMap.refresh(state.city);
  $('panel-goals').hidden = state.panel !== 'goals';
  if (state.panel === 'goals') renderGoals();
  $('panel-settings').hidden = state.panel !== 'settings';
  if (state.panel === 'settings') renderSettings();
  $('panel-launchpad').hidden = state.panel !== 'launchpad';
  if (state.panel === 'launchpad') loadLaunchpad();
  $('panel-passport').hidden = state.panel !== 'passport';
  if (state.panel === 'passport') renderPassport();
  $('panel-games').hidden = state.panel !== 'games';
  $('panel-ludo').hidden = state.panel !== 'ludo';
  $('panel-echo').hidden = state.panel !== 'echo';
  $('panel-freeze').hidden = state.panel !== 'freeze';
  $('panel-voice').hidden = state.panel !== 'voice';
  $('panel-dm').hidden = state.panel !== 'dm' || !SOCIAL_ON;
  if (state.panel === 'dm' && SOCIAL_ON) dmOpen(); else dmStop();
  $('panel-account').hidden = state.panel !== 'account';
  if (state.panel === 'account') acctOpen();
  $('panel-chat').hidden = state.panel !== 'chat';
  if (state.panel === 'chat') chatOpen(); else chatStop();
  $('panel-events').hidden = state.panel !== 'events';
  if (state.panel === 'events') renderEvents();
  if (state.panel === 'ludo') ludoOpen(); else ludoStop();
  if (state.panel === 'echo') echoOpen(); else echoStop();
  if (state.panel === 'freeze') freezeOpen(); else freezeStop();
  if (state.panel === 'travel') renderTravel();
  if (state.panel === 'board') renderBoard(); else boardClock.stop();
  if (state.panel === 'look') renderLook();
}
function setPoints(n) {
  state.points = n;
  $('points-num').textContent = n;
  $('board-points').textContent = n;
  if (state.account) $('board-you-note').textContent = state.account.name + ' · lifetime points';
}

/* ================= 3D ================= */
let renderer, scene, camera, worldData, sun, hemi;

/* Dusk grade (reference mood pass): cool/darken per-world sky+fog, warm/dim sun. Constant tweaks only - same lights, same passes. */
const _duskHSL = {};
function duskCool(hex) { const c = new THREE.Color(hex); c.getHSL(_duskHSL); c.setHSL((_duskHSL.h + .045) % 1, Math.min(1, _duskHSL.s * .75), Math.max(.11, _duskHSL.l * .6)); return '#' + c.getHexString(); } // shift hue toward blue, moderate desat+darken (readability kept)
function duskWarm(hex) { return '#' + new THREE.Color(hex).lerp(new THREE.Color('#ffc98f'), .8).getHexString(); }
const DUSK_SKY = duskCool('#8fd3ee'), DUSK_FOG = duskCool('#a8dcee');
function applyDuskGrade(w) { w.sky = duskCool(w.sky || '#8fd3ee'); w.fog = duskCool(w.fog || '#a8dcee'); w.sun = w.sun ? [duskWarm(w.sun[0]), w.sun[1] * .9] : ['#ffc98f', 1.72]; return w; }
let player = null, playerVel = new THREE.Vector3();
const cam = { yaw: Math.PI, pitch: .42, dist: 8.2, fp: false, target: new THREE.Vector3() };
const keys = {};
const remotes = new Map();
const pickups = [];
const labelPool = [];
let rainPts = null;

const labelMeasure = document.createElement('canvas').getContext('2d');
function makeLabel(cls, html) {
  const el = document.createElement('div');
  el.className = 'lk-label3d ' + cls; el.innerHTML = html;
  $('labels').appendChild(el);
  labelMeasure.font = '700 14px system-ui, sans-serif';
  return { el, pos: new THREE.Vector3(), visible: true, width: Math.ceil(labelMeasure.measureText(el.textContent).width) + 26, height: 30, screen: null };
}
const _v = new THREE.Vector3();
function placeLabel(l, x, y, z, inset, occupied) {
  l.screen = null;
  _v.set(x, y, z).project(camera);
  if (_v.z > 1 || (inset && Math.abs(_v.x) > inset)) { l.el.style.display = 'none'; return; }
  const px=(_v.x*.5+.5)*innerWidth, py=(-_v.y*.5+.5)*innerHeight;
  const rect={left:px-l.width/2,right:px+l.width/2,top:py-l.height,bottom:py};
  if(occupied && (rect.left<8||rect.right>innerWidth-8||rect.top<8||rect.bottom>innerHeight-8||occupied.some(r=>rect.left<r.right+6&&rect.right>r.left-6&&rect.top<r.bottom+6&&rect.bottom>r.top-6))){l.el.style.display='none';return;}
  l.screen=rect;if(occupied)occupied.push(rect);
  l.el.style.display = 'block';
  l.el.style.left = ((_v.x * .5 + .5) * 100) + '%';
  l.el.style.top = ((-_v.y * .5 + .5) * 100) + '%';
}

function initThree() {
  const canvas = $('canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: new URLSearchParams(location.search).has('capture') }); // capture param: local capture builds only, lets tooling read canvas pixels
  if (new URLSearchParams(location.search).has('capture')) window.__game = { get state() { return state; }, get renderer() { return renderer; }, get scene() { return typeof scene !== 'undefined' ? scene : null; } }; // capture-only debug hook
  // Pause local simulation while the renderer has no usable graphics context.
  const recovery=document.createElement('section');recovery.id='graphics-recovery';recovery.hidden=true;recovery.setAttribute('role','status');recovery.setAttribute('aria-live','polite');
  recovery.innerHTML='<strong>Graphics paused</strong><p>Waiting for the picture to return. Movement is paused. Keep this tab open to keep session-only finds.</p>';
  document.body.append(recovery);
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();state.graphicsDown=true;state._resetInput?.();$('play').inert=true;recovery.hidden=false;document.body.classList.add('lk-graphics-down');});
  canvas.addEventListener('webglcontextrestored',()=>{state.graphicsDown=false;state._resetInput?.();$('play').inert=false;recovery.hidden=true;document.body.classList.remove('lk-graphics-down');sizeRenderer();});
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; /* perf pass (Dec 1): PCF is ~2x cheaper than PCFSoft on mid phones, near-identical at this scene scale */
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();

  scene.background = new THREE.Color(DUSK_SKY);
  scene.fog = new THREE.Fog(DUSK_FOG, 70, 320);

  camera = new THREE.PerspectiveCamera(55, 1, .1, 900);

  hemi = new THREE.HemisphereLight('#8ab2da', '#4e7a54', 1.05);
  scene.add(hemi);
  sun = new THREE.DirectionalLight('#ffc98f', 1.85);
  sun.position.set(-68, 64, -36);
  sun.castShadow = true;
  const SMALL_SCREEN=matchMedia('(max-width: 640px)').matches;
  sun.shadow.mapSize.set(SMALL_SCREEN ? 1024 : 2048, SMALL_SCREEN ? 1024 : 2048); // 4x fewer shadow texels on phones; softens shadow edges slightly
  sun.shadow.camera.left = -70; sun.shadow.camera.right = 70;
  sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70;
  sun.shadow.camera.far = 400; sun.shadow.bias = -.0004;
  scene.add(sun); scene.add(sun.target);

  worldData = applyDuskGrade(buildWorld(scene));

  // rain (hidden until monsoon)
  const rainGeo = new THREE.BufferGeometry();
  const N = 1400, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pos[i * 3] = rand(-40, 40); pos[i * 3 + 1] = rand(0, 40); pos[i * 3 + 2] = rand(-40, 40); }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  rainPts = new THREE.Points(rainGeo, new THREE.PointsMaterial({ color: '#cfe6f2', size: .14, transparent: true, opacity: .7 }));
  rainPts.frustumCulled = false; // recycled camera-local drops do not share a fixed world-space bound
  rainPts.visible = false; scene.add(rainPts);

  window.addEventListener('resize', sizeRenderer);
  sizeRenderer();
}
function prefGet(k, d) { try { return localStorage.getItem('vagro.pref.' + k) || d; } catch { return d; } }
function prefSet(k, v) { try { localStorage.setItem('vagro.pref.' + k, v); } catch { /* private mode: setting lasts this session only */ } }
function applyTextScale() { document.documentElement.style.setProperty('--ui-scale', prefGet('text', '1')); document.documentElement.style.fontSize = (Number(prefGet('text', '1')) * 100) + '%'; }
function renderSettings() {
  const q = prefGet('quality', 'auto'), t = prefGet('text', '1'), ds = prefGet('dragspeed', '1');
  { const cs = prefGet('clipstyle', 'cine'); document.querySelectorAll('#panel-settings [data-cs]').forEach(b => b.classList.toggle('is-on', b.dataset.cs === cs)); }
  { const cl = prefGet('cliplen', '30'); document.querySelectorAll('#panel-settings [data-cl]').forEach(b => b.classList.toggle('is-on', b.dataset.cl === cl)); }
  document.querySelectorAll('#panel-settings [data-ds]').forEach(b => b.classList.toggle('is-on', b.dataset.ds === ds));
  document.querySelectorAll('#panel-settings [data-q]').forEach(b => b.classList.toggle('is-on', b.dataset.q === q));
  document.querySelectorAll('#panel-settings [data-t]').forEach(b => b.classList.toggle('is-on', b.dataset.t === t));
  const hb = $('st-hints'); if (hb) { const on = prefGet('hints', 'off') === 'on'; hb.textContent = on ? 'On' : 'Off'; hb.setAttribute('aria-pressed', String(on)); hb.classList.toggle('is-on', on); }
  const s = $('st-sound'); s.textContent = state.muted ? 'Off' : 'On'; s.setAttribute('aria-pressed', String(!state.muted)); s.classList.toggle('is-on', !state.muted);
}
const GOALS = [['collect', 'Collect 5 items', 5], ['stamp', 'Stamp a landmark', 1], ['chat', 'Say hello in chat', 1], ['city', 'Visit 2 cities', 2]];
function goalDay() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
function goalState() { try { const s = JSON.parse(localStorage.getItem('vagro.goals') || '{}'); if (s.day === goalDay()) return s; } catch { /* fresh day */ } return { day: goalDay(), n: {}, cities: [] }; }
function bumpGoal(key, city) {
  try {
    const s = goalState(), g = GOALS.find(x => x[0] === key); if (!g) return;
    const before = s.n[key] || 0; if (before >= g[2]) return;
    if (key === 'city') { if (!city || s.cities.includes(city)) return; s.cities.push(city); s.n.city = s.cities.length; } else s.n[key] = before + 1;
    localStorage.setItem('vagro.goals', JSON.stringify(s));
    if (s.n[key] >= g[2]) { pushToast('Goal done: ' + g[1], 'goal'); if (GOALS.every(x => (s.n[x[0]] || 0) >= x[2])) setTimeout(() => pushToast('All of today\'s goals done. See you tomorrow.', 'goal'), 1200); }
  } catch { /* goals are cosmetic */ }
}
function renderGoals() {
  const s = goalState(), ul = $('goal-list'); ul.replaceChildren();
  for (const [k, label, need] of GOALS) {
    const n = Math.min(s.n[k] || 0, need), li = document.createElement('li'); li.className = 'gl-item' + (n >= need ? ' is-done' : '');
    const t = document.createElement('span'); t.textContent = label; const c = document.createElement('b'); c.textContent = n >= need ? 'Done' : n + ' / ' + need;
    const bar = document.createElement('i'); bar.style.setProperty('--p', Math.round(n / need * 100) + '%');
    li.append(t, c, bar); ul.append(li);
  }
}
function sizeRenderer() {
  const w = $('stage').clientWidth || innerWidth, h = $('stage').clientHeight || innerHeight;
  const compact=w<=640||h<=500;
  const q=prefGet('quality','auto'),ratio=q==='saver'?1:q==='high'?Math.min(window.devicePixelRatio||1,2.5):Math.min(window.devicePixelRatio||1,compact?1.5:2,q==='auto'&&state._autoCap?state._autoCap:9);
  if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

/* ---------- pickups ---------- */
function pickupModel(type) {
  const g = new THREE.Group();
  const std = (c, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, flatShading: true, roughness: .7 }, o || {}));
  const ci = state.city === 'kerala' ? null : cityItem(type);
  if (ci && ci[1] !== 'flower') {
    const C = ci[2], G = THREE;
    const add = (geo, col, f) => { const m = new G.Mesh(geo, std(col || C, { emissive: C, emissiveIntensity: .25 })); if (f) f(m); g.add(m); return m; };
    switch (ci[1]) {
      case 'disc': add(new G.CylinderGeometry(.42, .42, .16, 12)); add(new G.CylinderGeometry(.32, .32, .1, 12), '#ffffff', m => m.position.y = .12); break;
      case 'ring': add(new G.TorusGeometry(.34, .14, 7, 12), null, m => m.rotation.x = Math.PI / 2); break;
      case 'crescent': add(new G.TorusGeometry(.4, .15, 7, 10, 3.6)); break;
      case 'long': add(new G.CylinderGeometry(.13, .13, 1.1, 8), null, m => m.rotation.z = 1.1); break;
      case 'dome': add(new G.SphereGeometry(.45, 10, 6, 0, 6.28, 0, 1.57)); add(new G.CylinderGeometry(.45, .45, .1, 10), '#e8e0cf', m => m.position.y = -.05); break;
      case 'gem': add(new G.OctahedronGeometry(.48)); break;
      case 'cup': add(new G.CylinderGeometry(.36, .26, .5, 10)); add(new G.TorusGeometry(.2, .05, 5, 8), '#e8e0cf', m => { m.position.set(.38, 0, 0); }); break;
      case 'box': add(new G.BoxGeometry(.7, .5, .5)); add(new G.BoxGeometry(.72, .1, .1), '#ffffff', m => m.position.y = .1); break;
      case 'coin': add(new G.CylinderGeometry(.45, .45, .1, 14), null, m => m.rotation.x = Math.PI / 2); break;
      case 'cone': add(new G.ConeGeometry(.42, .8, 8)); break;
      case 'ball': add(new G.SphereGeometry(.42, 10, 8)); add(new G.CylinderGeometry(.05, .05, .2, 5), '#5b4326', m => m.position.y = .5); break;
      default: add(new G.SphereGeometry(.4, 8, 6));
    }
  } else if (ci && ci[1] === 'flower') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .9, 5), std('#3a8c46')); stem.position.y = -.45; g.add(stem);
    for (let i = 0; i < 5; i++) { const pt = new THREE.Mesh(new THREE.SphereGeometry(.18, 7, 6), std(ci[2], { emissive: ci[2], emissiveIntensity: .3 })); pt.position.set(Math.cos(i / 5 * 6.28) * .26, .05, Math.sin(i / 5 * 6.28) * .26); g.add(pt); }
    const c0 = new THREE.Mesh(new THREE.SphereGeometry(.17, 8, 6), std('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: .5 })); c0.position.y = .1; g.add(c0);
  } else if (type.name === 'flower') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .9, 5), std('#3a8c46')); stem.position.y = -.45; g.add(stem);
    for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(.18, 7, 6), std('#ff8fb0', { emissive: '#ff8fb0', emissiveIntensity: .3 })); p.position.set(Math.cos(i / 5 * 6.28) * .26, .05, Math.sin(i / 5 * 6.28) * .26); g.add(p); }
    const c = new THREE.Mesh(new THREE.SphereGeometry(.17, 8, 6), std('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: .5 })); c.position.y = .1; g.add(c);
  } else if (type.name === 'mango') {
    const m = new THREE.Mesh(new THREE.SphereGeometry(.4, 10, 8), std('#ffb43a', { emissive: '#ff9d2a', emissiveIntensity: .3 })); m.scale.set(.85, 1.05, .8); g.add(m);
    const l = new THREE.Mesh(new THREE.BoxGeometry(.3, .04, .16), std('#3a8c46')); l.position.set(.1, .42, 0); l.rotation.z = .5; g.add(l);
  } else if (type.name === 'jackfruit') {
    const m = new THREE.Mesh(new THREE.SphereGeometry(.45, 9, 7), std('#7fae3f', { emissive: '#5a8c2f', emissiveIntensity: .25 })); m.scale.y = 1.25; g.add(m);
    for (let i = 0; i < 8; i++) { const s = new THREE.Mesh(new THREE.ConeGeometry(.07, .16, 4), std('#5a8c2f')); const a = i / 8 * 6.28; s.position.set(Math.cos(a) * .45, (i % 3 - 1) * .3, Math.sin(a) * .45); s.rotation.set(Math.sin(a), 0, -Math.cos(a)); g.add(s); }
  } else if (type.name === 'umbrella') {
    const c = new THREE.Mesh(new THREE.ConeGeometry(.62, .5, 10), std('#e8452c', { emissive: '#c22a1a', emissiveIntensity: .3 })); c.position.y = .2; g.add(c);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1, 5), std('#5b4326')); tip.position.y = -.3; g.add(tip);
    const top = new THREE.Mesh(new THREE.SphereGeometry(.06, 6, 5), std('#ffd23f')); top.position.y = .5; g.add(top);
  } else { // banana
    const m = new THREE.Mesh(new THREE.TorusGeometry(.42, .15, 7, 10, 2.4), std('#ffd23f', { emissive: '#e8b23d', emissiveIntensity: .4 })); m.rotation.z = -.6; g.add(m);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
function buildBalls() {
  for (const b of balls) { scene.remove(b.mesh); disposeVehicleModel(b.mesh); }
  balls = (worldData.beachBalls || []).map(d => { const mesh = beachBallModel(); mesh.position.set(d.x, worldData.groundY(d.x, d.z) + .5, d.z); scene.add(mesh); return { id: d.id, x: d.x, z: d.z, vx: 0, vz: 0, owner: null, claimT: 0, mesh }; });
}
function adoptBalls(list, recovering=false) { // 118v: server-relayed ball states; my own owned balls stay locally simulated
  const present=new Set(list.filter(row=>Array.isArray(row)&&row.length>=6).map(row=>row[0]));
  for(const b of balls)if(!present.has(b.id)&&(recovering||(b.owner!=='me'&&(b.owner||b.tx!==undefined)))){b.owner=null;b.vx=b.vz=0;delete b.tx;delete b.tz;delete b.tvx;delete b.tvz;}
  for (const row of list) { if (!Array.isArray(row) || row.length < 6) continue; const b = balls.find(b => b.id === row[0]); if (!b || (!recovering&&b.owner === 'me')) continue;
    if(recovering)b.owner=null;
    if (!recovering&&row[5] && state.account && row[5] === state.account.playerId) continue; // my other tab owns it
    b.owner = row[5] || null; b.tx = +row[1]; b.tz = +row[2]; b.tvx = +row[3]; b.tvz = +row[4]; }
}
function updateBalls(dt) {
  if(worldSnapshotStale)return;
  if (!balls.length || !worldData || !worldData.clampSwim || !worldData.inSwim) return;
  for (const b of balls) {
    if (b.owner !== 'me' && b.tx !== undefined) { // remote-owned: ease toward the reported state
      b.vx = b.tvx || 0; b.vz = b.tvz || 0;
      b.x += (b.tx - b.x) * Math.min(1, dt * 8); b.z += (b.tz - b.z) * Math.min(1, dt * 8);
    } else {
      b.x += b.vx * dt; b.z += b.vz * dt;
      const fr = Math.exp(-dt * (worldData.inSwim(b.x, b.z) ? 3.2 : 2.0)); b.vx *= fr; b.vz *= fr;
      if (Math.hypot(b.vx, b.vz) < .05) { b.vx = 0; b.vz = 0; }
      if (player && !player.vkind && state.stage === 'play') { // on-foot push (vehicles drive past: documented simplification)
        const dx = b.x - player.x, dz = b.z - player.z, d = Math.hypot(dx, dz);
        if (d < .95 && d > 1e-4) {
          const ps = player.moving ? ((keys['shift'] || state.runTouch) ? 8.4 : 5.4) : 0;
          b.vx += dx / d * (2.2 + ps * .9) * dt * 6; b.vz += dz / d * (2.2 + ps * .9) * dt * 6;
          b.x = player.x + dx / d * .95; b.z = player.z + dz / d * .95;
          b.owner = 'me'; b.claimT = Date.now();
        }
      }
      for (const cc of worldData.colliders) { // circle vs world: push out + soft bounce
        if (cc.wallEast || cc.off) continue;
        if (cc.hw !== undefined) { const dx = b.x - cc.x, dz = b.z - cc.z, px = cc.hw + .5 - Math.abs(dx), pz = cc.hd + .5 - Math.abs(dz);
          if (px > 0 && pz > 0) { if (px < pz) { b.x = cc.x + (dx >= 0 ? 1 : -1) * (cc.hw + .5); b.vx = -b.vx * .4; } else { b.z = cc.z + (dz >= 0 ? 1 : -1) * (cc.hd + .5); b.vz = -b.vz * .4; } } }
        else { const dx = b.x - cc.x, dz = b.z - cc.z, d = Math.hypot(dx, dz), m = cc.r + .5;
          if (d < m && d > 1e-4) { b.x = cc.x + dx / d * m; b.z = cc.z + dz / d * m; const dot = (b.vx * dx + b.vz * dz) / d; if (dot < 0) { b.vx -= 1.4 * dot * dx / d; b.vz -= 1.4 * dot * dz / d; } } }
      }
      if (worldData.inSeaOpen && worldData.inSeaOpen(b.x, b.z) && !worldData.inSea(b.x, b.z)) { // 148 soak zone: past the swim band, inside BALL_OUT - heavy drag + gentle onshore wash-back (surf.ori/at give the water axis + waterline; gameplay arrangement, not a current model)
        const sf = worldData.surf; if (sf) { const wl = sf.ori === 'e' || sf.ori === 'w' ? sf.at(b.z) : sf.at(b.x); const sg = (sf.ori === 'e' || sf.ori === 's') ? -1 : 1; // onshore direction along the water axis
          const dr = Math.exp(-dt * .8); b.vx *= dr; b.vz *= dr; // 148: light open-sea drag - a running push (~8-10 u/s at the band edge after the accepted in-band friction) carries ~4-5u out before the wash-back wins (probe148ball-tuned)
          if (sf.ori === 'e' || sf.ori === 'w') b.vx += sg * 3 * dt; else b.vz += sg * 3 * dt;
          const ax = (sf.ori === 'e' || sf.ori === 'w') ? 'vx' : 'vz'; if (Math.sign(b[ax]) === Math.sign(sg) && Math.abs(b[ax]) > 2.5) b[ax] = Math.sign(b[ax]) * 2.5; } } // 148: cap only the ONSHORE wash-back speed - a seaward entry keeps its carry (dbg148: an uncapped-axis 2.5 clamp killed the soak at the first step)
      const cl = worldData.clampBall ? worldData.clampBall(b.x, b.z) : worldData.clampSwim(b.x, b.z); b.x = cl[0]; b.z = cl[1]; // 148: balls soak past the swim band into the BALL_OUT zone (was: never past the swim band)
      if (b.owner === 'me' && Date.now() - b.claimT > 4000 && !b.vx && !b.vz) b.owner = null; // release a resting ball
    }
    const inW = worldData.inSwim(b.x, b.z) || (worldData.inSeaOpen && worldData.inSeaOpen(b.x, b.z)), bob = inW ? Math.sin(performance.now() / 400 + b.x) * .06 : 0; // 148: float+bob in the open-sea soak zone too
    b.mesh.position.set(b.x, (inW ? .85 : worldData.groundY(b.x, b.z) + .5) + bob, b.z); // sea surface is y=1.0 (cities.js sea slab top); a floating ball rides ~2/3 emerged
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > .01) { _v.set(b.vz / sp, 0, -b.vx / sp); b.mesh.rotateOnWorldAxis(_v, Math.min(.35, sp * dt / .5)); }
  }
}
let waves = [], surfT = 0; // 118x: surfT advances in BOTH the RAF frame and __lk.step so probes see true animation
function buildWaves() { // 118x: stylized surf - 3 foam ribbons per shore city on the swim band; ambient visual only
  for (const w of waves) { scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); }
  waves = [];
  const sf = worldData && worldData.surf; if (!sf) return;
  const NS = 64;
  for (let k = 0; k < 3; k++) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((NS + 1) * 2 * 3), 3));
    const idx = [];
    for (let i = 0; i < NS; i++) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide }) /* DoubleSide: ribbon winding is orientation-dependent (east/north normals point down) */);
    mesh.renderOrder = 2; mesh.frustumCulled = false; // ribbon crosses the whole shore - skip culling
    scene.add(mesh);
    waves.push({ k, mesh, geo, NS });
  }
  updateWaves(0);
}
function updateWaves(dt) {
  if (!waves.length || !worldData || !worldData.surf) { if (waves.length && (!worldData || !worldData.surf)) for (const w of waves) w.mesh.visible = false; return; } // 195: hide stale ribbons on surf-less cities (they kept the PREVIOUS city's positions)
  surfT += dt;
  for (const w of waves) w.mesh.visible = true; // 195: a surf city restores them
  const sf = worldData.surf, dir = (sf.ori === 's' || sf.ori === 'e') ? 1 : -1, BASE = [2.0, 4.8, 7.6];
  for (const w of waves) {
    const ph = surfT * .9 + w.k * 2.1;
    const off0 = BASE[w.k] - 3.1 * (0.5 + 0.5 * Math.sin(ph));
    w.mesh.material.opacity = .14 + .34 * (0.5 + 0.5 * Math.sin(ph - .7));
    const p = w.geo.attributes.position.array;
    for (let i = 0; i <= w.NS; i++) {
      const l = -sf.lim + (2 * sf.lim) * i / w.NS, wl = sf.at(l);
      const hwl = .5 + .4 * (0.5 + 0.5 * Math.sin(l * 0.5 + ph * 2)); // patchy foam width
      const off = Math.max(off0 + 0.9 * Math.sin(l * 0.28 + ph * 1.3) + 0.45 * Math.sin(l * 0.11 - ph * 0.7), hwl); // scalloped crest; clamped so the WHOLE ribbon stays at/seaward of the waterline - it touches the beach and dissolves, never crosses it (Main pixel verdicts: low paved beach-access ramps share groundY with sand and cannot be told apart by elevation - containment wins over run-up)
      let landOff = off - hwl; // >= 0 by construction
      const waterOff = off + hwl;
      const lp = sf.ori === 's' ? [l, wl + landOff] : sf.ori === 'e' ? [wl + landOff, l] : sf.ori === 'w' ? [wl - landOff, l] : [l, wl - landOff];
      if (worldData.groundY(lp[0], lp[1]) > 0.98) landOff = 0.15; // raised/paved land at the waterline: start the foam just seaward, over the water surface
      let ax, az, bx, bz;
      if (sf.ori === 's') { ax = l; az = wl + landOff; bx = l; bz = wl + dir * waterOff; }
      else if (sf.ori === 'e') { ax = wl + landOff; az = l; bx = wl + dir * waterOff; bz = l; }
      else if (sf.ori === 'w') { ax = wl - landOff; az = l; bx = wl - dir * waterOff; bz = l; }
      else { ax = l; az = wl - landOff; bx = l; bz = wl - dir * waterOff; }
      const gyA = worldData.groundY(ax, az), gyB = worldData.groundY(bx, bz); const ya = Math.max(1.02, gyA + .04), yb = Math.max(1.02, gyB + .04); // land edge is AT the waterline now, over the slab: 1.02 floor everywhere // the y>=1.02 floor applies ONLY over the water slab (sea surface y=1.0, starts exactly at the waterline); on dry sand the wash HUGS the beach (was: floor floated foam .4u over low sand - Main 19:03 pixel verdict)
      const o = i * 6;
      p[o] = ax; p[o + 1] = ya; p[o + 2] = az; p[o + 3] = bx; p[o + 4] = yb; p[o + 5] = bz;
    }
    w.geo.attributes.position.needsUpdate = true;
  }
}
function spawnPickup(spot, forcedType, slot) {
  const total = ITEM_TYPES.reduce((s, t) => s + t.w, 0);
  let r = Math.random() * total, type = ITEM_TYPES[0];
  for (const t of ITEM_TYPES) { r -= t.w; if (r <= 0) { type = t; break; } }
  if (forcedType) type = forcedType;
  const model = pickupModel(type);
  model.position.set(spot.x, worldData.groundY() + 1.25, spot.z);
  scene.add(model);
  const label = makeLabel('lk-item-tag', itemLabel(type) + ' · <b>' + type.points + '</b>');
  const p = { model, label, type, x: spot.x, z: spot.z, t: rand(0, 9), alive: true, slot: slot === undefined ? null : slot };
  pickups.push(p);
  return p;
}
function seedPickups(cx, cz, n, radius) {
  for (let i = 0; i < n; i++) {
    const spot = worldData.itemSpots[Math.floor(Math.random() * worldData.itemSpots.length)];
    if (cx === null) spawnPickup({ x: spot.x + rand(-1, 1) * (state.city === 'kerala' ? 4 : 1), z: spot.z + rand(-1, 1) * (state.city === 'kerala' ? 4 : 1) });
    else { const zz = clamp(cz + rand(-radius, radius), WORLD.north + 5, WORLD.south - 5); spawnPickup({ x: clamp(cx + rand(-radius, radius), shoreXAt(zz) + 8, 60), z: zz }); }
  }
}
// Avatars own resources across separate builds; clones share only within one avatar.
function disposeModel(m) { disposeVehicleModel(m); }
function removePickup(p) { scene.remove(p.model); disposeVehicleModel(p.model); if (p.label && p.label.el) p.label.el.remove(); const i = pickups.indexOf(p); if (i >= 0) pickups.splice(i, 1); }
/* ---------- 118v: playable beach balls (push physics; sync via ping/poll relay) ---------- */
let balls = [];
function beachBallModel() {
  const std = (c, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, flatShading: true, roughness: .7 }, o || {})); // same idiom as pickupModel
  const g = new THREE.Group(), C = ['#e8452c', '#ffd23f', '#2f7bd9'];
  const base = new THREE.Mesh(new THREE.SphereGeometry(.5, 14, 12), std('#f4f4f4', { emissive: '#ffffff', emissiveIntensity: .15 })); base.castShadow = true; g.add(base);
  for (let i = 0; i < 3; i++) { const panel = new THREE.Mesh(new THREE.SphereGeometry(.505, 5, 12, i * 2.094, 1.05, 0, 6.283), std(C[i], { emissive: C[i], emissiveIntensity: .25 })); panel.castShadow = true; g.add(panel); }
  return g;
}
function slotSpot(sl) { return { x: sl.x, z: sl.z }; } // exact server-owned coordinates
// server decides what each pickup is worth; the client only places them. Falls back to local pickups if the server is unreachable.
let pickupSyncId = 0, pickupSetId = 0; //296 pending request ordering is separate from the last applied slot set
async function syncPickups() {
  if (state._protoPrague) { state._pickupsReady = true; return; } /* Update 168a: preview world has no spots - never pull the host city's slots over it */
  if (!state.account || !state.account.token) { state._pickupsReady = true; return; }
  const mine = ++pickupSyncId, city = state.city, gen = state._cityGen, account=state.account;
  try {
    const r = await boundedRead('/players/' + account.playerId + '/pickups?city=' + encodeURIComponent(city));
    if (account!==state.account || mine !== pickupSyncId || city !== state.city || gen !== state._cityGen) return; // stale refresh: leave the new city's set and readiness alone
    pickupSetId = mine;
    for (const p of [...pickups]) removePickup(p);
    for (const sl of r.slots) { const t = ITEM_TYPES.find(x => x.name === sl.item); if (!t) continue;
      const spawn = () => { if (account===state.account && mine === pickupSetId && city === state.city && gen === state._cityGen) spawnPickup(slotSpot(sl), t, sl.id); };
      if (Number.isFinite(sl.readyIn) && sl.readyIn > 0) setTimeout(spawn, sl.readyIn); else spawn(); //295 refresh must respect the server's remaining cooldown, not respawn an unavailable slot
    }
    state._pickupsReady = true;
    if(state._collectRecovery){state._collectRecovery=false;$('collect-recovery').hidden=true;pushToast('Collecting updated. Your login and saved points are kept.', 'collect', true);}
    return true;
  } catch { if (account===state.account && mine === pickupSyncId && city === state.city && gen === state._cityGen) state._pickupsReady = !state._collectRecovery; /* no legacy fallback while recovering an expired protocol */ return false; }
}
function respawnPickup(p) {
  const spot = worldData.itemSpots[Math.floor(Math.random() * worldData.itemSpots.length)];
  const j = state.city === 'kerala' ? 3 : 1; p.x = spot.x + rand(-j, j); p.z = spot.z + rand(-j, j);
  p.model.position.set(p.x, worldData.groundY() + 1.25, p.z);
  p.alive = true; p.popT = undefined; p.growT = 0; p.model.visible = true; p.model.scale.set(.25, .25, .25); p.label.el.style.display = 'block';
}

/* ---------- player ---------- */
function spawnPlayer(x, z) {
  if (player) { scene.remove(player.group); disposeModel(player.group); if (player.nameTag) player.nameTag.el.remove(); }
  const group = buildAvatar(state.account ? state.account.look : null);
  group.position.set(x, worldData.groundY(), z);
  scene.add(group);
  player = { group, x, z, dir: 0, moving: false, nameTag: null };
  if (state.account) {
    const cn = countryName(state.account.district); // Dec 1: home country tag (English), any city
    player.nameTag = makeLabel('lk-nametag', esc(state.account.name) + (cn ? ' <span>(' + esc(cn) + ')</span>' : ''));
  }
  cam.target.set(x, 1.6, z);
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- vehicles ---------- */
const FLY = { minStart: .12, minThrust: .35, taperBelow: .4, climbDrain: .045, hoverDrain: .012, fall: 3.5, refill: .06, reserve: .02 };
const VEH = { car: { speed: 15, label: 'Car', hide: true }, scooter: { speed: 10.5, label: 'Scooter', hide: false }, roadster: { speed: 20, label: 'Roadster-style car', hide: true }, supercar: { speed: 21, label: 'Wedge supercar', hide: true }, suv: { speed: 14, label: 'SUV', hide: true }, pickup: { speed: 13, label: 'Pickup truck', hide: true }, van: { speed: 12, label: 'Van', hide: true }, taxi: { speed: 13, label: 'Taxi (in-game, no fares)', hide: true, color: '#f2c21b' }, bike: { speed: 17, label: 'Sport bike', hide: false }, bicycle: { speed: 8, label: 'Bicycle', hide: false }, boat: { speed: 9, label: 'Boat', hide: false }, flyster: { speed: 20, label: 'Sky Roadster-style (fictional)', hide: true, fly: true, color: '#22d3c5' }, plane: { speed: 24, label: 'Prop plane', hide: true, fly: true, color: '#e84a3a' }, heli: { speed: 18, label: 'Helicopter', hide: true, fly: true, color: '#f2a13a' } };
const VPHYS = { // Dec 4 arcade-car tuning (fictional): accel/brake in u/s2, drag while driving and coast drag after release in 1/s
  car: { accel: 9, brake: 16, drag: .35, coast: .8 }, suv: { accel: 8, brake: 15, drag: .35, coast: .8 },
  pickup: { accel: 8, brake: 15, drag: .35, coast: .8 }, van: { accel: 7.5, brake: 14, drag: .35, coast: .8 },
  taxi: { accel: 9, brake: 16, drag: .35, coast: .8 },
  roadster: { accel: 13, brake: 22, drag: .3, coast: .7 }, supercar: { accel: 14, brake: 24, drag: .3, coast: .7 },
  scooter: { accel: 7, brake: 12, drag: .3, coast: .8 }, bike: { accel: 11, brake: 18, drag: .3, coast: .7 },
  bicycle: { accel: 4.5, brake: 9, drag: .5, coast: 1.2 },
  boat: { accel: 3, brake: 5, drag: .25, coast: .35 } }; // boats: heavy push, long glide
const FLYK = new Set(['flyster', 'plane', 'heli']); // kinds that use the thrust-gas flight model (Dec 3: generalized from flyster-only for the prop plane + helicopter)
function buildVehicle(kind, color) {
  const g = new THREE.Group();
  const std = (c, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, flatShading: true, roughness: .6 }, o || {}));
  const add = (geo, c, f, o) => { const m = new THREE.Mesh(geo, std(c, o)); if (f) f(m); m.castShadow = true; g.add(m); return m; };
  const wheel = (x, y, z, r) => add(new THREE.CylinderGeometry(r, r, .28, 12), '#1c1c1c', m => { m.rotation.z = Math.PI / 2; m.position.set(x, y, z); });
  const GL = { roughness: .15, transparent: true, opacity: .42 };
  const cabin = (y, zf, zb, w) => { // seats + wheel visible through transparent glass
    add(new THREE.BoxGeometry(w, .5, .5), '#3a3f4a', m => m.position.set(-w * .65, y, zb));
    add(new THREE.BoxGeometry(w, .5, .5), '#3a3f4a', m => m.position.set(w * .65, y, zb));
    add(new THREE.BoxGeometry(w * 2.6, .35, .45), '#3a3f4a', m => m.position.set(0, y - .1, zb - .55));
    add(new THREE.TorusGeometry(.17, .03, 6, 10), '#15171c', m => { m.position.set(-w * .65, y + .25, zf); m.rotation.x = 1.1; });
    add(new THREE.BoxGeometry(w * 3, .18, .3), '#22262e', m => m.position.set(0, y + .05, zf + .3));
  };
  const lamp = (x, y, z, c) => add(new THREE.BoxGeometry(.4, .14, .08), '#fff7c2', m => m.position.set(x, y, z), { emissive: c || '#fff2a0', emissiveIntensity: .85 });
  const tail = (x, y, z) => add(new THREE.BoxGeometry(.4, .12, .06), '#ff3b30', m => m.position.set(x, y, z), { emissive: '#ff2a1a', emissiveIntensity: .7 });
  if (kind === 'flyster') { // fictional flying Roadster-style car: roadster body, perimeter thruster nozzles, tank behind the seat, glow underside
    const r = buildVehicle('roadster', color);
    const mk = (geo, c, f, o) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(Object.assign({ color: c, flatShading: true, roughness: .5 }, o || {}))); f(m); m.castShadow = true; r.add(m); };
    // thruster layout inspired by the public description (corner nozzles, front yaw nozzles, rear nozzles, gas tank behind the seat); fictional, no Tesla assets
    const glow = { emissive: '#4de8ff', emissiveIntensity: 1 };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      mk(new THREE.CylinderGeometry(.2, .26, .3, 8), '#2a2d34', m => m.position.set(sx * 1.0, .32, sz * 1.5));
      mk(new THREE.CylinderGeometry(.14, .14, .05, 8), '#7ff7ff', m => m.position.set(sx * 1.0, .16, sz * 1.5), glow);
    }
    for (const sx of [-1, 1]) mk(new THREE.BoxGeometry(.22, .14, .3), '#2a2d34', m => { m.position.set(sx * .55, .72, 1.95); m.rotation.y = sx * .5; });
    for (const sx of [-1, 1]) {
      mk(new THREE.CylinderGeometry(.24, .3, .5, 8), '#2a2d34', m => { m.rotation.x = Math.PI / 2; m.position.set(sx * .5, .62, -2.3); });
      mk(new THREE.CylinderGeometry(.17, .17, .05, 8), '#7ff7ff', m => { m.rotation.x = Math.PI / 2; m.position.set(sx * .5, .62, -2.58); }, glow);
    }
    mk(new THREE.CylinderGeometry(.34, .34, 1.1, 10), '#c9ced6', m => { m.rotation.z = Math.PI / 2; m.position.set(0, .98, -1.0); });
    mk(new THREE.BoxGeometry(1.4, .06, 2.6), '#7ff7ff', m => m.position.set(0, .22, 0), { emissive: '#4de8ff', emissiveIntensity: .6, transparent: true, opacity: .55 });
    return r;
  }
  if (kind === 'plane') { // Dec 3: high-wing prop plane, original stylized build (user order 12:52: "add airplane"); forward is +z (vehicle convention)
    add(new THREE.BoxGeometry(1.1, 1.0, 4.6), color, m => m.position.set(0, .95, 0)); // fuselage
    add(new THREE.CylinderGeometry(.28, .5, .8, 10), color, m => { m.rotation.x = Math.PI / 2; m.position.set(0, .95, 2.55); }); // tapered nose
    add(new THREE.BoxGeometry(1.02, .55, 1.3), '#9fd3f0', m => m.position.set(0, 1.35, 1.1), GL); // cabin glass
    add(new THREE.BoxGeometry(7.4, .14, 1.5), color, m => m.position.set(0, 1.78, .3)); // high wing
    add(new THREE.BoxGeometry(.16, .5, 1.5), color, m => m.position.set(-3.6, 1.55, .3)); // wing tips
    add(new THREE.BoxGeometry(.16, .5, 1.5), color, m => m.position.set(3.6, 1.55, .3));
    add(new THREE.BoxGeometry(.14, 1.1, .9), color, m => m.position.set(0, 1.85, -2.15)); // tail fin
    add(new THREE.BoxGeometry(2.6, .12, .9), color, m => m.position.set(0, 1.45, -2.15)); // stabilizer
    add(new THREE.BoxGeometry(.5, .16, .3), '#d8d8d8', m => m.position.set(0, 1.55, -2.6)); // tailcone light housing
    { const gear = new THREE.Group(); gear.name = 'gear'; g.add(gear); // tricycle gear: tucks away in flight
      for (const sx of [-1, 1]) for (const zz of [1.2, -1.0]) gear.attach(add(new THREE.BoxGeometry(.12, .5, .12), '#8a8f98', m => m.position.set(sx * .55, .35, zz))); // gear legs
      for (const [wx, wy, wz, wr] of [[-.55, .18, 1.2, .22], [.55, .18, 1.2, .22], [0, .16, 2.3, .18]]) gear.attach(wheel(wx, wy, wz, wr)); }
    add(new THREE.CylinderGeometry(.12, .12, .3, 8), '#2a2d34', m => { m.rotation.x = Math.PI / 2; m.position.set(0, .95, 2.9); }); // prop hub
    const prop = add(new THREE.BoxGeometry(.16, 2.2, .05), '#3a3f4a', m => m.position.set(0, .95, 3.02)); prop.name = 'prop';
    const prop2 = add(new THREE.BoxGeometry(.16, 2.2, .05), '#3a3f4a', m => { m.position.set(0, .95, 3.02); m.rotation.z = Math.PI / 2; });
    prop.attach(prop2); prop2.position.set(0, 0, 0); // cross blades spin as one
    tail(-.4, 1.5, -2.6); tail(.4, 1.5, -2.6);
    return g;
  }
  if (kind === 'heli') { // Dec 3: light helicopter, original stylized build (user order 12:52: "helicopter"); forward is +z
    add(new THREE.BoxGeometry(1.5, 1.1, 2.7), color, m => m.position.set(0, 1.0, .2)); // body
    add(new THREE.BoxGeometry(1.3, .75, 1.0), '#9fd3f0', m => m.position.set(0, 1.15, 1.35), GL); // nose glass
    add(new THREE.CylinderGeometry(.1, .2, 2.9, 8), color, m => { m.rotation.x = Math.PI / 2; m.position.set(0, 1.2, -2.3); }); // tail boom
    add(new THREE.BoxGeometry(.12, .9, .55), color, m => m.position.set(0, 1.5, -3.6)); // tail fin
    add(new THREE.BoxGeometry(1.7, .1, .4), color, m => m.position.set(0, 1.25, -3.3)); // tail stabilizer
    const tr = add(new THREE.BoxGeometry(.06, 1.1, .12), '#3a3f4a', m => m.position.set(.14, 1.5, -3.75)); tr.name = 'trotor'; // tail rotor
    add(new THREE.CylinderGeometry(.09, .11, .45, 8), '#2a2d34', m => m.position.set(0, 1.75, .2)); // mast
    const mr = new THREE.Group(); mr.name = 'rotor'; mr.position.set(0, 2.0, .2); g.add(mr); // main rotor hub
    const mk2 = (geo, c, f) => { const m = new THREE.Mesh(geo, std(c)); f(m); m.castShadow = true; mr.add(m); return m; };
    mk2(new THREE.BoxGeometry(5.8, .06, .3), '#2f333c', m => m.position.set(0, 0, 0));
    mk2(new THREE.BoxGeometry(.3, .06, 5.8), '#2f333c', m => m.position.set(0, 0, 0));
    mk2(new THREE.CylinderGeometry(.16, .16, .18, 8), '#4a4f58', m => m.position.set(0, 0, 0));
    for (const sx of [-1, 1]) { add(new THREE.BoxGeometry(.12, .12, 3.0), '#8a8f98', m => m.position.set(sx * .68, .12, .1)); for (const sz of [-.8, .9]) add(new THREE.BoxGeometry(.1, .45, .1), '#8a8f98', m => { m.position.set(sx * .68, .35, sz); m.rotation.z = sx * .25; }); } // skids + struts
    tail(-.4, 1.0, -1.25); tail(.4, 1.0, -1.25);
    return g;
  }
  if (kind === 'car') { // compact hatchback: short, upright, sloped rear glass
    add(new THREE.BoxGeometry(1.6, .6, 3.1), color, m => m.position.y = .62);
    add(new THREE.BoxGeometry(1.5, .5, 1.6), color, m => m.position.set(0, 1.12, -.2));
    add(new THREE.BoxGeometry(1.52, .38, 1.3), '#9fd3f0', m => m.position.set(0, 1.14, -.15), GL);
    add(new THREE.BoxGeometry(1.5, .45, .5), color, m => { m.position.set(0, 1.02, -1.1); m.rotation.x = -.5; });
    cabin(.95, .35, -.3, .35); lamp(-.5, .68, 1.56); lamp(.5, .68, 1.56); tail(-.55, .75, -1.57); tail(.55, .75, -1.57);
    [[-.85, .36, 1.0], [.85, .36, 1.0], [-.85, .36, -1.0], [.85, .36, -1.0]].forEach(w => wheel(w[0], w[1], w[2], .36));
  } else if (kind === 'roadster') { // open two-seater: long low hood, no roof, driver visible, light bar, swept fenders
    add(new THREE.BoxGeometry(1.85, .36, 4.1), color, m => m.position.y = .48);
    add(new THREE.BoxGeometry(1.5, .26, 1.5), color, m => { m.position.set(0, .7, 1.25); m.rotation.x = .06; });
    add(new THREE.BoxGeometry(1.7, .3, 1.0), color, m => m.position.set(0, .72, -1.5));
    add(new THREE.BoxGeometry(1.4, .3, .08), '#9fd3f0', m => { m.position.set(0, .98, .35); m.rotation.x = -.6; }, GL);
    add(new THREE.BoxGeometry(.5, .48, .45), '#2a2d34', m => m.position.set(-.4, .75, -.45));
    add(new THREE.BoxGeometry(.5, .48, .45), '#2a2d34', m => m.position.set(.4, .75, -.45));
    add(new THREE.BoxGeometry(.28, .42, .26), '#e8e2cf', m => m.position.set(-.4, 1.1, -.45));
    add(new THREE.BoxGeometry(.22, .22, .22), '#c98f6b', m => m.position.set(-.4, 1.42, -.45));
    add(new THREE.BoxGeometry(1.2, .06, .12), '#e8f6ff', m => m.position.set(0, .66, 2.04), { emissive: '#bfe8ff', emissiveIntensity: .9 });
    add(new THREE.BoxGeometry(1.7, .04, .4), '#1c1c1c', m => m.position.set(0, 1.0, -2.0));
    tail(-.7, .6, -2.06); tail(.7, .6, -2.06);
    [[-.95, .37, 1.3], [.95, .37, 1.3], [-.98, .4, -1.3], [.98, .4, -1.3]].forEach(w => wheel(w[0], w[1], w[2], w[2] > 0 ? .37 : .42));
  } else if (kind === 'supercar') { // low wedge, tilted nose, big rear wing, side intakes
    add(new THREE.BoxGeometry(1.95, .3, 4.3), color, m => m.position.y = .42);
    add(new THREE.BoxGeometry(1.8, .24, 1.7), color, m => { m.position.set(0, .56, 1.5); m.rotation.x = .22; });
    add(new THREE.BoxGeometry(1.5, .34, 1.6), '#9fd3f0', m => { m.position.set(0, .8, -.2); m.rotation.x = -.05; }, GL);
    add(new THREE.BoxGeometry(1.2, .1, 1.1), color, m => m.position.set(0, .98, -.35));
    add(new THREE.BoxGeometry(.5, .2, .9), '#15171c', m => m.position.set(-1.0, .5, -.9));
    add(new THREE.BoxGeometry(.5, .2, .9), '#15171c', m => m.position.set(1.0, .5, -.9));
    add(new THREE.BoxGeometry(2.0, .06, .55), '#15171c', m => m.position.set(0, 1.12, -2.0));
    add(new THREE.BoxGeometry(.08, .35, .3), '#15171c', m => m.position.set(-.7, .9, -1.95));
    add(new THREE.BoxGeometry(.08, .35, .3), '#15171c', m => m.position.set(.7, .9, -1.95));
    lamp(-.6, .52, 2.16, '#bfe8ff'); lamp(.6, .52, 2.16, '#bfe8ff'); tail(-.6, .62, -2.18); tail(.6, .62, -2.18);
    cabin(.68, 0, -.25, .3);
    [[-1.0, .38, 1.4], [1.0, .38, 1.4], [-1.05, .42, -1.35], [1.05, .42, -1.35]].forEach(w => wheel(w[0], w[1], w[2], w[2] > 0 ? .38 : .44));
  } else if (kind === 'taxi') {
    add(new THREE.BoxGeometry(1.75, .6, 3.8), color, m => m.position.y = .65);
    add(new THREE.BoxGeometry(1.55, .6, 1.9), color, m => m.position.set(0, 1.2, -.2));
    add(new THREE.BoxGeometry(1.58, .42, 1.6), '#9fd3f0', m => m.position.set(0, 1.22, -.2), GL); cabin(1.05, .45, -.3, .4);
    add(new THREE.BoxGeometry(.7, .2, .3), '#fff7c2', m => m.position.set(0, 1.6, -.2), { emissive: '#fff2a0', emissiveIntensity: .9 });
    add(new THREE.BoxGeometry(1.76, .12, 3.8), '#1c1c1c', m => m.position.y = .85);
    add(new THREE.BoxGeometry(.4, .2, .08), '#fff7c2', m => m.position.set(-.6, .7, 1.92), { emissive: '#fff2a0', emissiveIntensity: .8 });
    add(new THREE.BoxGeometry(.4, .2, .08), '#fff7c2', m => m.position.set(.6, .7, 1.92), { emissive: '#fff2a0', emissiveIntensity: .8 });
    [[-.9, .38, 1.2], [.9, .38, 1.2], [-.9, .38, -1.2], [.9, .38, -1.2]].forEach(w => wheel(w[0], w[1], w[2], .38));
  } else if (kind === 'bike') {
    add(new THREE.BoxGeometry(.5, .4, 1.9), color, m => m.position.y = .6);
    add(new THREE.BoxGeometry(.55, .45, .7), color, m => m.position.set(0, .95, .55));
    add(new THREE.BoxGeometry(.9, .07, .07), '#222', m => m.position.set(0, 1.2, .8));
    add(new THREE.BoxGeometry(.45, .1, .8), '#2a2a2a', m => m.position.set(0, .88, -.35));
    add(new THREE.BoxGeometry(.4, .3, .5), color, m => m.position.set(0, .9, -.95));
    wheel(0, .36, .85, .36); wheel(0, .36, -.85, .36);
    add(new THREE.BoxGeometry(.28, .2, .08), '#fff7c2', m => m.position.set(0, 1.0, 1.1), { emissive: '#fff2a0', emissiveIntensity: .9 });
  } else if (kind === 'bicycle') {
    add(new THREE.BoxGeometry(.08, .08, 1.5), color, m => m.position.y = .75);
    add(new THREE.BoxGeometry(.08, .7, .08), color, m => m.position.set(0, .7, .75));
    add(new THREE.BoxGeometry(.7, .05, .05), '#222', m => m.position.set(0, 1.1, .75));
    add(new THREE.BoxGeometry(.15, .05, .35), '#2a2a2a', m => m.position.set(0, 1.05, -.45));
    wheel(0, .4, .75, .4); wheel(0, .4, -.75, .4);
  } else if (kind === 'suv' || kind === 'van') {
    const van = kind === 'van', L = van ? 4.2 : 3.9, H = van ? 1.5 : 1.0;
    add(new THREE.BoxGeometry(1.9, .7, L), color, m => m.position.y = .8);
    add(new THREE.BoxGeometry(1.8, H * .75, van ? L - .7 : L * .62), color, m => m.position.set(0, 1.3 + (H - 1) * .3, van ? -.3 : -.5));
    add(new THREE.BoxGeometry(1.84, H * .4, van ? 1.2 : L * .5), '#9fd3f0', m => m.position.set(0, 1.45 + (H - 1) * .35, van ? .7 : -.4), GL);
    if (!van) { add(new THREE.BoxGeometry(.06, .08, L * .5), '#222', m => m.position.set(-.8, 1.95, -.4)); add(new THREE.BoxGeometry(.06, .08, L * .5), '#222', m => m.position.set(.8, 1.95, -.4)); add(new THREE.CylinderGeometry(.42, .42, .2, 10), '#1c1c1c', m => { m.rotation.x = Math.PI / 2; m.position.set(0, 1.1, -L / 2 - .12); }); }
    else { add(new THREE.BoxGeometry(.04, .8, 1.6), '#cfcab8', m => m.position.set(-.96, 1.35, -.9)); add(new THREE.BoxGeometry(1.6, .12, .12), '#e2a52b', m => m.position.set(0, 1.1, -L / 2 - .02)); }
    cabin(1.15, L * .12, -.2, .4);
    add(new THREE.BoxGeometry(.45, .2, .08), '#fff7c2', m => m.position.set(-.65, .85, L / 2 + .02), { emissive: '#fff2a0', emissiveIntensity: .8 });
    add(new THREE.BoxGeometry(.45, .2, .08), '#fff7c2', m => m.position.set(.65, .85, L / 2 + .02), { emissive: '#fff2a0', emissiveIntensity: .8 });
    [[-1, .45, L * .3], [1, .45, L * .3], [-1, .45, -L * .3], [1, .45, -L * .3]].forEach(w => wheel(w[0], w[1], w[2], .46));
  } else if (kind === 'pickup') {
    add(new THREE.BoxGeometry(1.9, .6, 4.4), color, m => m.position.y = .75);
    add(new THREE.BoxGeometry(1.8, .8, 1.5), color, m => m.position.set(0, 1.35, .7));
    add(new THREE.BoxGeometry(1.84, .4, 1.3), '#9fd3f0', m => m.position.set(0, 1.45, .75), GL); cabin(1.15, 1.1, .45, .4);
    add(new THREE.BoxGeometry(.06, .3, 1.8), '#3a3d44', m => m.position.set(-.9, 1.5, -1.25)); add(new THREE.BoxGeometry(.06, .3, 1.8), '#3a3d44', m => m.position.set(.9, 1.5, -1.25));
    add(new THREE.BoxGeometry(1.7, .35, 1.8), '#3a3d44', m => m.position.set(0, 1.18, -1.25));
    add(new THREE.BoxGeometry(.45, .2, .08), '#fff7c2', m => m.position.set(-.65, .85, 2.22), { emissive: '#fff2a0', emissiveIntensity: .8 });
    add(new THREE.BoxGeometry(.45, .2, .08), '#fff7c2', m => m.position.set(.65, .85, 2.22), { emissive: '#fff2a0', emissiveIntensity: .8 });
    [[-1, .46, 1.4], [1, .46, 1.4], [-1, .46, -1.4], [1, .46, -1.4]].forEach(w => wheel(w[0], w[1], w[2], .48));
  } else if (kind === 'boat') {
    add(new THREE.BoxGeometry(1.7, .6, 3.6), color, m => m.position.y = .2);
    add(new THREE.ConeGeometry(.85, 1.4, 4), color, m => { m.position.set(0, .2, 2.5); m.rotation.set(Math.PI / 2, Math.PI / 4, 0); });
    add(new THREE.BoxGeometry(1.2, .6, 1.2), '#f2f0e6', m => m.position.set(0, .8, -.6));
    add(new THREE.BoxGeometry(1.0, .3, .06), '#9fd3f0', m => m.position.set(0, .9, .02), { roughness: .15 });
  } else {
    add(new THREE.BoxGeometry(.5, .35, 1.7), color, m => m.position.y = .55);
    add(new THREE.BoxGeometry(.55, .5, .5), color, m => m.position.set(0, .8, .75));
    add(new THREE.BoxGeometry(.9, .08, .08), '#222', m => m.position.set(0, 1.25, .62));
    add(new THREE.BoxGeometry(.5, .12, .7), '#2a2a2a', m => m.position.set(0, .82, -.15));
    wheel(0, .33, .75, .33); wheel(0, .33, -.75, .33);
    add(new THREE.BoxGeometry(.25, .18, .08), '#fff7c2', m => m.position.set(0, .95, .98), { emissive: '#fff2a0', emissiveIntensity: .8 });
  }
  detailVehicle(g,kind);
  return g;
}
const VEH_COLORS = ['#d94b3d', '#2f7fd1', '#e8b923', '#2fa86a', '#8a4fc7'];
// Avatar, vehicle, pickup and beach-ball builders own their geometry/materials; parked models are reused until clearParked.
const TEX_SLOTS = ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap']; // envMap/lightMap excluded: scene-shared, never per-city
function disposeVehicleModel(root) {
  if (root.userData && root.userData.sharedAssets) return; // GLB kit instances share cached geometry/materials
  const geometries = new Set(), materials = new Set(), textures = new Set();
  root.traverse(o => { if(o.geometry)geometries.add(o.geometry); if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m)); });
  root.traverse(o => { if (o.isLight && o.castShadow && o.shadow && o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; } }); // three.js never auto-frees light shadow maps
  for (const m of materials) { if (m.userData && m.userData.shared) { materials.delete(m); continue; } // material cached across city reloads (e.g. the London dial): leave it and its texture alone
    for (const s of TEX_SLOTS) if (m[s]) textures.add(m[s]); } // Dec 4: dispose generated CanvasTextures too - city hops used to leak GPU textures (Hub LED towers, sign meshes) until the phone lost its GL context
  geometries.forEach(g=>g.dispose()); materials.forEach(m=>m.dispose()); textures.forEach(t=>t.dispose());
}
function swapToGlb(holder, built, kind) {
  loadGlbVehicle(kind).then(model => { if (!model || holder.veh !== built || holder.vkind !== kind) return;
    scene.remove(built); disposeVehicleModel(built);
    model.position.copy(built.position); model.rotation.copy(built.rotation);
    holder.veh = model; scene.add(model); mountHeadlight(holder); });
}
const glbQueue = new Set(); let glbPumpT = null; // P2-7: remote GLB upgrades wait for idle time and a 160 u sight range
function deferRemoteGlb(holder, kind) { holder._glbKind = kind; glbQueue.add(holder); if (!glbPumpT) glbPumpT = setTimeout(() => { glbPumpT = null; pumpGlbQueue(); }, 1600); }
function pumpGlbQueue() {
  const run = () => {
    let n = 0;
    for (const h of [...glbQueue]) {
      if (!h.veh || h.vkind !== h._glbKind || !GLB_VEH[h.vkind]) { glbQueue.delete(h); continue; }
      if (Math.hypot(h.group.position.x - player.x, h.group.position.z - player.z) > 160) continue; // out of sight: a later idle pass retries
      if (n >= 2) break; // burst cap: at most two swaps per idle tick
      glbQueue.delete(h); n++; swapToGlb(h, h.veh, h.vkind);
    }
    if (glbQueue.size && !glbPumpT) glbPumpT = setTimeout(() => { glbPumpT = null; pumpGlbQueue(); }, 2500);
  };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 3000 }); else run();
}
function setVehicle(holder, kind, seed, existingModel=null) {
  // holder: { group (avatar), veh (vehicle group or null), vkind }
  if (holder === player && holder.vkind !== kind) occRestore(); // 149: x-ray clones must not outlive the driven vehicle

  if (holder.vkind === kind && !(holder === player && holder.pk && !kind)) return;
  if (holder === player && holder.pk) releaseParked(kind);
  if (holder === player) player.alt = 0;
  if (holder.veh) { scene.remove(holder.veh); disposeVehicleModel(holder.veh); holder.veh = null; }
  holder.vkind = kind || null;
  holder.group.visible = true;
  setRidePose(holder.group, !!(kind && VEH[kind] && !VEH[kind].hide));
  if (kind && VEH[kind]) {
    holder.veh = existingModel || buildVehicle(kind, VEH[kind].color || VEH_COLORS[Math.abs(seed | 0) % VEH_COLORS.length]);
    holder.veh.position.copy(holder.group.position); holder.veh.rotation.y = holder.group.rotation.y;
    scene.add(holder.veh);
    holder.group.visible = !VEH[kind].hide;
    if (!existingModel && GLB_VEH[kind]) { // detailed kit body replaces the placeholder when loaded
      if (holder === player) swapToGlb(holder, holder.veh, kind); // your own ride: right away
      else deferRemoteGlb(holder, kind); // remote rides: idle-time and only when near enough to see (P2-7 join payload)
    }
    mountHeadlight(holder);
  }
}
function mountHeadlight(holder) { // GTA-style night polish: a single warm beam from the player's own ride (4-wheelers only); remote rides stay unlit for perf
  if (holder !== player || !holder.veh) return;
  const kind = holder.vkind;
  if (!kind || ({ scooter: 1, bicycle: 1, boat: 1, flyster: 1, plane: 1, heli: 1 })[kind]) return;
  if (!holder.headlight) {
    const L = new THREE.SpotLight('#ffe6b3', 0, 26, .5, .55, 1.0);
    const tgt = new THREE.Object3D(); tgt.position.set(0, -.4, 9);
    L.target = tgt; holder.headlight = L; holder.headlightTgt = tgt;
  }
  holder.veh.add(holder.headlight); holder.veh.add(holder.headlightTgt);
  holder.headlight.position.set(0, .8, 1.35);
}
function syncVehicle(holder) {
  if (!holder.veh) return;
  const g = holder.group;
  holder.veh.position.set(g.position.x, g.position.y, g.position.z);
  holder.veh.rotation.y = g.rotation.y;
  const lean = holder._lean || 0; holder.veh.rotation.z = lean; g.rotation.z = lean; // bank rider and vehicle together into turns
  if (FLYK.has(holder.vkind)) { const alt = holder.alt || 0; g.position.y += alt; holder.veh.position.y = g.position.y; holder.veh.rotation.z = lean + Math.sin(performance.now() / 500) * .03 * (alt > .3 ? 1 : 0); const vv = holder._vvel || 0; holder.veh.rotation.x = Math.max(-.3, Math.min(.3, vv * .035)); } else if (holder.veh) holder.veh.rotation.x = 0; // nose follows the climb/dive, capped
  if (holder.vkind === 'plane') { const pm = holder.veh.getObjectByName('prop'); if (pm) pm.rotation.z = performance.now() / ((holder.alt || 0) > .3 || holder.moving ? 18 : 90); const gr = holder.veh.getObjectByName('gear'); if (gr) gr.visible = (holder.alt || 0) < 2; } // prop: fast in flight, idle tick-over on the ground; gear tucks away above 2 u
  if (holder.vkind === 'heli') { const fast = (holder.alt || 0) > .3 || holder.moving; const rm = holder.veh.getObjectByName('rotor'); if (rm) rm.rotation.y = performance.now() / (fast ? 55 : 220); const tm = holder.veh.getObjectByName('trotor'); if (tm) tm.rotation.x = performance.now() / (fast ? 30 : 130); } // rotors: fast in flight, lazy idle on the ground
  if (holder.vkind === 'scooter' || holder.vkind === 'bike') g.position.y += .45;
  if (holder.vkind === 'bicycle') g.position.y += .5;
  if (holder.vkind === 'boat') { const bob = Math.sin(performance.now() / 600) * .06; holder.veh.position.y = .85 + bob; g.position.y = 1.15 + bob; }
  if (holder.vkind === 'scooter' || holder.vkind === 'bike' || holder.vkind === 'bicycle') { // riding pose; bicycle pedals by distance
    const dx = g.position.x - (holder._ppx === undefined ? g.position.x : holder._ppx), dz = g.position.z - (holder._ppz === undefined ? g.position.z : holder._ppz);
    holder._ppx = g.position.x; holder._ppz = g.position.z;
    holder._ped = (holder._ped || 0) + Math.hypot(dx, dz) * 1.5;
    ridePose(g, holder.vkind, holder._ped);
  }
}
function idSeed(id) { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }
function toggleRide(kind) {
  if (!player || state.transit) return; // 150: the route vehicle is the crossing
  if ((player.alt || 0) > .3) { pushToast('Land first.', 'fly'); return; }
  if (state.taxi) {if(['drive','stopped'].includes(state.taxi.phase)){if(!endTaxiRide())return;}else cancelTaxi();}
  const next = player.vkind === kind ? null : kind;
  if(!next&&kind!=='boat'){if(parkCurrentVehicle()){closeRideSheets();ping();}return;}
  if(next&&next!=='boat'&&!player.vkind){const nearby=nearestParked();if(nearby?.kind===next){enterParked();closeRideSheets();return;}}
  if(next&&next!=='boat'&&parked.filter(p=>p.localDrop).length>=12){pushToast('There are 12 vehicles parked on this page. Get into one nearby instead.','park',true);return;}
  const B = worldData.boat;
  if (next === 'boat') {
    if (!B) { pushToast('Boats are in coastal cities with a harbour. Try New York, Sydney or Dubai.'); return; }
    if (!B.nearShore(player.x, player.z)) { pushToast('Walk to the water to board a boat.'); return; }
    [player.x, player.z] = B.toWater(player.x, player.z);
  } else if (player.vkind === 'boat') {
    if (!B || !B.nearShore(player.x, player.z)) { pushToast('Sail back to the shore to get off.'); return; }
    [player.x, player.z] = B.toLand(player.x, player.z);
  }
  if (next && next !== 'boat' && worldData.inSwim && worldData.inSwim(player.x, player.z)) { pushToast('Climb out of the water first.'); return; } // 118t: no mounting vehicles while swimming (pool or sea)
  if(next&&next!=='boat'&&player.veh&&player.vkind!=='boat'&&!parkCurrentVehicle())return;
  setVehicle(player, next, idSeed(state.account ? state.account.playerId : 'x'));
  document.querySelectorAll('#ride-menu [data-veh]').forEach(b => b.classList.toggle('is-on', b.dataset.veh === next)); $('btn-ride').classList.toggle('is-on', !!next); closeRideSheets();
  pushToast(next ? VEH[next].label + ' on. Tap it again to get off.' : 'On foot', null, true);
  ping();
}


let rideSheetVersion=0;
function closeRideSheets(){rideSheetVersion++;for(const id of ['ride-menu','taxi-panel'])$(id)?.classList.remove('open');document.body.classList.remove('lk-ride-open');}
function openRideSheet(id){closeRideSheets();$(id).classList.add('open');document.body.classList.add('lk-ride-open');state._resetInput?.();}

/* ---------- in-game taxi service (free, no fares, local visuals) ---------- */
function taxiPlaces() {
  const ps = (worldData.places || []).filter(p => p.name && p.name !== 'Pool' && !/^Harbour/.test(p.name));
  // Generated quarters can share a name. Compass labels distinguish stops without inventing local names.
  const counts = new Map(); for (const p of ps) counts.set(p.name, (counts.get(p.name) || 0) + 1);
  const sector = p => (p.z < 0 ? 'north' : 'south') + (p.x < 0 ? 'west' : 'east');
  return ps.map(p => ({ name: p.name, taxiLabel: p.name.replace(/ \(.*$/, '') + (counts.get(p.name) > 1 ? ' (' + sector(p) + ')' : ''), x: p.x, z: p.z, r: p.r || 0, d: Math.hypot(p.x - player.x, p.z - player.z) })).sort((u, v) => u.d - v.d);
}
function openTaxiPanel() {
  if (state.journey) return;
  closeRideSheets();
  if (!player) return;
  if ((player.alt || 0) > .3) { pushToast('Land first.', 'fly'); return; }
  if (state.taxi) {if(['drive','stopped'].includes(state.taxi.phase))endTaxiRide();else cancelTaxi('Taxi cancelled.');return;}
  if (player.vkind === 'boat') { pushToast('Come ashore first, taxis do not sail.', 'taxi'); return; }
  if (worldData.inPool && worldData.inPool(player.x, player.z)) { pushToast('Climb out of the pool first.', 'taxi'); return; }
  const ps = taxiPlaces();
  if (!ps.length) { pushToast('No taxi stops here yet.', 'taxi'); return; }
  const box = $('taxi-panel'),sourceWorld=worldData;box.replaceChildren();
  const title=document.createElement('div');title.className='lk-sub';title.textContent='Free taxi to...';
  const search=document.createElement('input');search.type='search';search.placeholder='Search all destinations';search.setAttribute('aria-label','Search taxi destinations');search.className='lk-taxisearch';
  const status=document.createElement('div');status.className='lk-sub';status.setAttribute('aria-live','polite');
  const list=document.createElement('div');list.className='lk-taxidestinations';
  const more=document.createElement('button');more.type='button';more.className='lk-ridebtn';more.textContent='Show more destinations';
  const c=document.createElement('button');c.type='button';c.className='lk-ridebtn';c.textContent='Cancel';c.onclick=closeRideSheets;
  box.append(title,search,status,list,more,c);
  let limit=8,renderVersion=0;const drops=new Map(),bay0=taxiPickupBay();
  function renderStops(){
   if(worldData!==sourceWorld){closeRideSheets();return;}
   const version=++renderVersion,sheet=rideSheetVersion;
   const current=()=>version===renderVersion&&sheet===rideSheetVersion&&worldData===sourceWorld&&box.classList.contains('open');
   const q=search.value.trim().toLocaleLowerCase(),matches=ps.filter(p=>p.taxiLabel.toLocaleLowerCase().includes(q)),shown=matches.slice(0,limit);list.replaceChildren();
   const summary=matches.length?'Showing '+shown.length+' of '+matches.length+' destinations'+(q?' matching your search':', nearest first')+'.':'No destinations match. Try another name.';
   const pending=[];
   function update(p,b,drop){b.textContent=p.taxiLabel+' · '+Math.round(p.d)+' m from you'+(!drop?' · no road route':drop.walk>6?' · taxi drops ~'+drop.walk+' m from the stop':'');b.disabled=!drop;}
   for(const p of shown){
    const b=document.createElement('button');b.type='button';b.className='lk-ridebtn';
    if(drops.has(p))update(p,b,drops.get(p));else{b.disabled=true;b.textContent=p.taxiLabel+' · checking road route...';pending.push([p,b]);}
    b.onclick=()=>{if(!current()||b.disabled)return;closeRideSheets();startTaxi(p);};list.append(b);
   }
   status.textContent=summary+(pending.length?' Checking road routes...':'');more.hidden=shown.length>=matches.length;
   // Paint the sheet and let input/cancel run between route checks instead of blocking on all eight stops.
   function next(){requestAnimationFrame(()=>setTimeout(()=>{
    if(!current())return;
    const entry=pending.shift();if(!entry){status.textContent=summary;return;}
    const[p,b]=entry,drop=bay0?taxiDropoff(p.x,p.z,p.r||0,bay0.x,bay0.z):null;
    drops.set(p,drop);update(p,b,drop);
    if(pending.length)next();else status.textContent=summary;
   },0));}
   if(pending.length)next();
  }
  search.oninput=()=>{limit=8;renderStops();};
  more.onclick=()=>{limit+=8;renderStops();};
  openRideSheet('taxi-panel');renderStops();
}
function startTaxi(p) {
  const bay = taxiPickupBay(); // the cab only uses the road network - pickup happens at a legal roadside bay
  if (!bay) { pushToast('No clear roadside pickup here. Step closer to a road and try again.', 'taxi', true); return; }
  const drop = taxiDropoff(p.x, p.z, p.r || 0, bay.x, bay.z); // reachability is bay->curb: the player walks to the bay, the cab drives the roads
  if (!drop) { pushToast('No clear road for a taxi to ' + p.name.replace(/ \(.*$/, '') + ' right now. Try walking or another stop.', 'taxi', true); return; }
  const horiz = bay.ax ? bay.ax === 'z' : (bay.z === 0 || bay.z === 40 || Math.abs(Math.abs(bay.z) - 78) < .01);
  const approach=chooseTaxiApproach(bay,horiz,(x,z,m)=>worldData.roadAsphalt(x,z,m),taxiBlockedAt,(x0,z0,x1,z1)=>taxiClearLine(x0,z0,x1,z1,2.4));
  const {x:ax,z:az,heading}=approach;
  // Only replace the current ride after a valid pickup and destination have been planned.
  if(player.veh&&player.vkind!=='boat'&&!state.taxi&&!parkCurrentVehicle())return;
  if(state.taxi)cancelTaxi(); // one successful hail owns one cab
  if (player.vkind) setVehicle(player, null, 0);
  document.querySelectorAll('#ride-menu [data-veh]').forEach(b => b.classList.remove('is-on'));
  const car = buildVehicle('taxi', VEH.taxi.color);
  car.position.set(ax, worldData.groundY(), az); car.rotation.y = heading; scene.add(car);
  state.taxi = { phase: 'arrive', bay, target: p, drop, car, stuckT: 0, lastD: 1e9 };taxiControl();
  pushToast(bay.walk > 8 ? 'Taxi coming to the roadside ~' + bay.walk + ' m from you. Meet it there - free, no fare.' : 'Taxi on the way to you. Free, no fare.', 'taxi', true);
}
function taxiControl(){const b=$('btn-endtaxi'),t=state.taxi;b.hidden=!t;b.textContent=t&&t.phase==='stopped'?'Try exit':t&&t.phase==='drive'?'End ride':'Cancel taxi';b.setAttribute('aria-label',t&&t.phase==='stopped'?'Try exiting the stopped taxi':t&&t.phase==='drive'?'End taxi ride here':'Cancel taxi pickup');}
function taxiPlanDistance(t) {
 if(!t?.route?.length)return null;
 let d=Math.hypot(t.route[0][0]-player.x,t.route[0][1]-player.z);
 for(let i=1;i<t.route.length;i++)d+=Math.hypot(t.route[i][0]-t.route[i-1][0],t.route[i][1]-t.route[i-1][1]);
 return Math.ceil(d/10)*10;
}
let taxiStatusEl=null,taxiStatusKey='';
function taxiStatus(){
 const t=state.taxi;
 if(!t){if(taxiStatusEl)taxiStatusEl.hidden=true;taxiStatusKey='';return;}
 if(!taxiStatusEl){taxiStatusEl=document.createElement('section');taxiStatusEl.id='taxi-status';taxiStatusEl.setAttribute('aria-label','Current free game taxi');const label=document.createElement('span'),note=document.createElement('small'),map=document.createElement('button');map.type='button';map.onclick=()=>{if(state.taxi)setPanel('localmap');};const resume=document.createElement('button');resume.type='button';resume.textContent='Continue ride';resume.onclick=()=>{if(state.taxi?.phase==='stopped'){const t=state.taxi;if(t.finish?.arrival){t.target={x:t.bay.x,z:t.bay.z,name:'Pickup roadside',taxiLabel:'Pickup roadside'};t.drop={x:t.bay.x,z:t.bay.z,walk:0};}t.phase='drive';t.finish=null;t.route=null;t.bx=player.x;t.bz=player.z;for(const k of ['stuckT','driveT','totalT','progT','blockedN','avoidI','avoid','marginI'])t[k]=0;t.progD=null;t.rerouted=false;t.crawl=false;state._resetInput?.();taxiControl();taxiStatus();}};taxiStatusEl.append(label,note,map,resume);document.body.append(taxiStatusEl);}
 const name=t.target.taxiLabel||t.target.name.replace(/ \(.*$/,''),distance=t.bay?Math.round(Math.hypot(t.bay.x-player.x,t.bay.z-player.z)):0;
 const plan=t.phase==='drive'?taxiPlanDistance(t):null,walk=t.drop?.walk||0;
 const remaining=Math.max(0,Math.ceil(120-(t.waitT||0))),key=JSON.stringify([t.phase,name,distance,remaining,plan,walk]);
 taxiStatusEl.hidden=false;if(key===taxiStatusKey)return;taxiStatusKey=key;
 const canReturn=!t.finish?.arrival||Math.hypot(t.bay.x-player.x,t.bay.z-player.z)>8;
 taxiStatusEl.children[3].hidden=t.phase!=='stopped'||!canReturn;taxiStatusEl.children[3].textContent=t.finish?.arrival?'Return to pickup':'Continue ride';
 taxiStatusEl.children[0].textContent=t.phase==='stopped'?'Taxi stopped':t.phase==='arrive'?'Taxi coming for '+name:t.phase==='wait'?'Taxi waiting · '+remaining+' s left':'Riding to '+name;
 taxiStatusEl.children[1].textContent=t.phase==='stopped'?(t.finish?.arrival?(canReturn?'At the destination, but no clear exit here. Try exit again, or return to the pickup roadside.':'No clear exit here at the pickup roadside. Try exit again when the way is clear, or use Travel to leave.'):'No clear exit here. Try exit again, or continue to open ground.'):t.phase==='drive'?(plan===null?'Planning road route':('~'+plan+' game units on current plan'))+(walk>6?' · then ~'+walk+' on foot':'')+' · Free ride · End ride stops here':distance+' game units to pickup, direct · '+(t.phase==='wait'?'walk to the cab to board':'meet the cab at the roadside');
 taxiStatusEl.children[2].hidden=false;taxiStatusEl.children[2].textContent=['drive','stopped'].includes(t.phase)?'Ride map':'Pickup map';
}
function disposeTaxiCar(car) {
  scene.remove(car); disposeVehicleModel(car);
}
function cancelTaxi(msg) {
  const t = state.taxi; if (!t) return;
  if (t.car) { disposeTaxiCar(t.car); t.car = null; }
  state.taxi = null;taxiControl();taxiStatus();
  if (player.vkind === 'taxi') setVehicle(player, null, 0);
  $('btn-ride').classList.remove('is-on');
  if (msg) pushToast(msg, 'taxi');
}
// Every occupied ride ending uses a clear pedestrian exit, including automatic arrivals.
function finishTaxiRide(msg,arrival=false){
 const t=state.taxi;if(!['drive','stopped'].includes(t?.phase))return false;
 const exit=vehicleExitPoint();
 if(!exit){t.finish={msg,arrival};t.phase='stopped';state._resetInput?.();taxiControl();taxiStatus();pushToast('Taxi stopped. No clear place to get out here.','taxi',true);return false;}
 cancelTaxi(msg);player.x=exit.x;player.z=exit.z;state._resetInput?.();
 if(arrival&&t.drop?.walk>6)localMap.chooseTaxiArrival(state.city,t.target);
 return true;
}
function endTaxiRide(){const f=state.taxi?.finish;return finishTaxiRide(f?.msg||'Taxi ride ended here.',!!f?.arrival);}
/* taxi waypoint routing: A* over a coarse occupancy grid so rides do not get stuck on buildings */
function taxiBlockedAt(x, z, m) {
  if (worldData.plaza && Math.hypot(x - worldData.plaza.x, z - worldData.plaza.z) < worldData.plaza.r + m) return true; // the landmark plaza is for walking: taxis detour, never cut across
  if (poolRectHit(x, z, Math.max(m, 2.19))) return true; // taxi corner sweep 2.19 (hx 1.04, hz 1.93): no heading can overhang water
  if (onStageRect(x, z, m)) return true;
  const [cx, cz] = worldData.clamp(x, z); if (Math.abs(cx - x) > .01 || Math.abs(cz - z) > .01) return true;
  for (const c of worldData.colliders) { if (c.off || c.wallEast) continue;
    if (c.hw) { if (Math.abs(x - c.x) < c.hw + m && Math.abs(z - c.z) < c.hd + m) return true; continue; } // box footprint, same axes as physics pushout
    if (Math.hypot(x - c.x, z - c.z) < c.r + m) return true; }
  return false;
}
function taxiClearLine(x0, z0, x1, z1, m) {
  if (taxiBlockedAt(x0,z0,m) || taxiBlockedAt(x1,z1,m)) return false;
  // Continuous expanded footprints: free cell centres alone can miss a thin obstacle between them.
  for (const c of worldData.colliders) {
    if(c.off||c.wallEast)continue;
    if(c.hw!==undefined){
      let lo=0,hi=1;const bounds=[[x0,x1-x0,c.x-c.hw-m,c.x+c.hw+m],[z0,z1-z0,c.z-c.hd-m,c.z+c.hd+m]];
      let hit=true;for(const[p,d,min,max]of bounds){if(Math.abs(d)<1e-12){if(p<min||p>max){hit=false;break;}}else{let a=(min-p)/d,b=(max-p)/d;if(a>b)[a,b]=[b,a];lo=Math.max(lo,a);hi=Math.min(hi,b);if(lo>hi){hit=false;break;}}}if(hit)return false;
    }else if(Number.isFinite(c.r)){
      const dx=x1-x0,dz=z1-z0,l=dx*dx+dz*dz,t=l?clamp(((c.x-x0)*dx+(c.z-z0)*dz)/l,0,1):0;
      if(Math.hypot(x0+t*dx-c.x,z0+t*dz-c.z)<=c.r+m)return false;
    }
  }
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d/.25));
  for (let i = 1; i < n; i++) { const t = i / n; if (taxiBlockedAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, m)) return false; }
  return true;
}
const TAXI_MARGINS = [2.2, 1.6, 1.45]; // cleanest-first; bottom stays above the 1.35 vehicle body margin
/* curbside drop-off: a named stop is the PLACE; the taxi stops at the nearest point that has a
   clear full footprint (>= taxi corner sweep 2.19 + epsilon) AND is reachable at the cleanest
   route margin, and the player walks the rest. The car never enters dense plaza furniture. */
function taxiClearanceAt(x, z) {
  let cl = 6;
  for (const c of worldData.colliders) { if (c.off || c.wallEast) continue; const d = Math.hypot(x - c.x, z - c.z) - c.r; if (d < cl) cl = d; }
  return cl;
}
function invalidateTaxiNavigation(){if(!worldData)return;delete worldData._taxiG;delete worldData._curbs;if(state.taxi?.phase==='drive')state.taxi.route=null;}
function taxiGrid(margin) {
  const cache = worldData._taxiG || (worldData._taxiG = {});
  return cache[margin] || (cache[margin] = (() => {
    const CS = 2;
    const minX = worldData.clamp(-1e9, 0)[0], maxX = worldData.clamp(1e9, 0)[0];
    const minZ = worldData.clamp(0, -1e9)[1], maxZ = worldData.clamp(0, 1e9)[1];
    const w = Math.max(2, Math.ceil((maxX - minX) / CS)), h = Math.max(2, Math.ceil((maxZ - minZ) / CS));
    const blocked = new Uint8Array(w * h), road = new Uint8Array(w * h);
    for (let gz = 0; gz < h; gz++) for (let gx = 0; gx < w; gx++) {
      const cx = minX + (gx + .5) * CS, cz = minZ + (gz + .5) * CS;
      if (taxiBlockedAt(cx, cz, margin)) blocked[gz * w + gx] = 1;
      if (worldData.roadAsphalt && worldData.roadAsphalt(cx, cz, -1.4)) road[gz * w + gx] = 1; else blocked[gz * w + gx] = 1; // HARD RULE: the cab occupies asphalt only - fields/plazas are ineligible, not merely expensive
    }
    return { minX, minZ, w, h, blocked, road, CS };
  })());
}
function taxiCellOf(G, x, z) { return [Math.min(G.w - 1, Math.max(0, Math.floor((x - G.minX) / G.CS))), Math.min(G.h - 1, Math.max(0, Math.floor((z - G.minZ) / G.CS)))]; }
function taxiFree(G, gx, gz) { return gx >= 0 && gz >= 0 && gx < G.w && gz < G.h && !G.blocked[gz * G.w + gx]; }
function taxiNearestFree(G, gx, gz) { if (taxiFree(G, gx, gz)) return [gx, gz];
  for (let r = 1; r < 12; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dz)) === r && taxiFree(G, gx + dx, gz + dz)) return [gx + dx, gz + dz]; }
  return null; }
function taxiCurbPoints() { // legal taxi stops: road centre-line points with a clear whole-car footprint, cached per city
  if (worldData._curbs) return worldData._curbs;
  const pts = [];
  if (worldData.roadAsphalt && worldData.roads) {
    const minX = worldData.clamp(-1e9, 0)[0] + 2, maxX = worldData.clamp(1e9, 0)[0] - 2;
    const minZ = worldData.clamp(0, -1e9)[1] + 2, maxZ = worldData.clamp(0, 1e9)[1] - 2;
    for (const rd of worldData.roads) {
      if (rd.pts) { // 176: real-network cities (Prague) carry road polylines, not axis segments - sample along the arc, same legal-stop tests; ax follows the dominant axis for the bay-orientation heuristic
        for (let i = 0; i + 1 < rd.pts.length; i++) { const [x1, z1] = rd.pts[i], [x2, z2] = rd.pts[i + 1]; const L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(L / 2));
          for (let k = 0; k <= n; k++) { const x = x1 + (x2 - x1) * k / n, z = z1 + (z2 - z1) * k / n; if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
            if (worldData.roadAsphalt(x, z, -1.4) && !taxiBlockedAt(x, z, 2.4)) pts.push([x, z, Math.abs(x2 - x1) > Math.abs(z2 - z1) ? 'z' : 'x']); } }
        continue;
      }
      const lo = Math.max(rd.from, rd.ax === 'z' ? minX : minZ), hi = Math.min(rd.to, rd.ax === 'z' ? maxX : maxZ);
      for (let t = lo; t <= hi; t += 2) { const x = rd.ax === 'z' ? t : rd.c, z = rd.ax === 'z' ? rd.c : t;
        if (worldData.roadAsphalt(x, z, -1.4) && !taxiBlockedAt(x, z, 2.4)) pts.push([x, z, rd.ax]); }
    }
  }
  return worldData._curbs = pts;
}
function taxiPickupBay() { // where the taxi legally waits for THIS hail: nearest clear roadside point to the player
  let best = null, bd = 1e18;
  for (const [x, z, ax] of taxiCurbPoints()) { if(taxiBlockedAt(x,z,2.4)||!worldData.roadAsphalt?.(x,z,-1.4))continue; const d = Math.hypot(x - player.x, z - player.z); if (d < bd) { bd = d; best = { x, z, ax }; } }
  return best ? { x: best.x, z: best.z, ax: best.ax, walk: Math.round(bd) } : null;
}
const TAXI_DIRS=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,Math.SQRT2],[1,-1,Math.SQRT2],[-1,1,Math.SQRT2],[-1,-1,Math.SQRT2]];
function taxiEdgeClear(G,cx,cz,di,margin){
  const[dx,dz,cost]=TAXI_DIRS[di],nx=cx+dx,nz=cz+dz;
  if(!taxiFree(G,nx,nz)||dx&&dz&&(!taxiFree(G,cx+dx,cz)||!taxiFree(G,cx,cz+dz)))return false;
  const edges=G.edges||(G.edges=new Uint8Array(G.w*G.h*8)),key=(cz*G.w+cx)*8+di;
  if(!edges[key]){
    const x=G.minX+(cx+.5)*G.CS,z=G.minZ+(cz+.5)*G.CS;
    let clear=taxiClearLine(x,z,x+dx*G.CS,z+dz*G.CS,margin);const n=Math.ceil(G.CS*cost/.25);
    for(let k=1;clear&&k<n;k++)if(worldData.roadAsphalt&&!worldData.roadAsphalt(x+dx*G.CS*k/n,z+dz*G.CS*k/n,-1.4))clear=false;
    edges[key]=clear?1:2;edges[(nz*G.w+nx)*8+(di<4?di^1:di^3)]=edges[key];
  }
  return edges[key]===1;
}
function taxiReachable(G,start,margin){
  // Cache just the latest pickup component, bounded to one grid-sized bitmap per margin.
  const key=start[1]*G.w+start[0];if(G.reachable&&G.reachable[key])return G.reachable;
  const seen=new Uint8Array(G.w*G.h),queue=new Int32Array(G.w*G.h);let head=0,tail=1;queue[0]=key;seen[key]=1;
  while(head<tail){const p=queue[head++],x=p%G.w,z=Math.floor(p/G.w);for(let di=0;di<8;di++){const[dx,dz]=TAXI_DIRS[di],nx=x+dx,nz=z+dz;if(nx<0||nz<0||nx>=G.w||nz>=G.h)continue;const q=nz*G.w+nx;if(!seen[q]&&taxiEdgeClear(G,x,z,di,margin)){seen[q]=1;queue[tail++]=q;}}}
  G.reachable=seen;return seen;
}
function taxiDropoff(tx, tz, r, fromX, fromZ) {
  // curbside drop-off: the taxi stops ON the road network at the clear point nearest the stop;
  // the last walk from curb to the stop is disclosed in the panel and on arrival
  const margin=TAXI_MARGINS[0],G=taxiGrid(margin),cell=taxiCellOf(G,fromX,fromZ),start=taxiNearestFree(G,...cell);
  if(!start)return null;
  const connected=taxiReachable(G,start,margin);
  const cands = taxiCurbPoints().map(([x, z]) => ({ x, z, d: Math.hypot(x - tx, z - tz) })).sort((u, v) => u.d - v.d);
  for (const c of cands) {
    if(taxiBlockedAt(c.x,c.z,2.4)||!worldData.roadAsphalt?.(c.x,c.z,-1.4))continue;
    const cell=taxiCellOf(G,c.x,c.z),free=taxiNearestFree(G,...cell);
    if(!free||!connected[free[1]*G.w+free[0]])continue;
    if(taxiRoute(fromX,fromZ,c.x,c.z,margin,5))return {x:c.x,z:c.z,walk:Math.round(c.d)};
  }
  return null; // no reachable curbside on asphalt: the ride is declined honestly
}
function taxiRoute(fx, fz, tx, tz, margin, arriveR) {
  margin = margin || TAXI_MARGINS[0];
  const G = taxiGrid(margin);
  const s0 = taxiCellOf(G, fx, fz), g0 = taxiCellOf(G, tx, tz);
  const S = taxiNearestFree(G, s0[0], s0[1]);
  if(!S)return null;
  const reachable=taxiReachable(G,S,margin);
  // goal: any free cell inside the arrival ring counts (large stops can have a blocked center);
  // pick the ring candidate nearest the start, fall back to nearest free cell to the center
  let T = null, goalPt = null;
  if (arriveR) {
    const rr = Math.max(4, arriveR - 2);
    let best = 1e18;
    for (let a = 0; a < 24; a++) {
      const px = tx + Math.sin(a / 24 * 2 * Math.PI) * rr, pz = tz + Math.cos(a / 24 * 2 * Math.PI) * rr;
      // The exact ring point is appended to the route, not its snapped grid centre.
      // A free cell can straddle an asphalt edge: reject that off-road terminal point.
      if (taxiBlockedAt(px, pz, margin) || (worldData.roadAsphalt && !worldData.roadAsphalt(px, pz, -1.4))) continue;
      const [gx, gz] = taxiCellOf(G, px, pz);
      if (taxiFree(G, gx, gz) && reachable[gz*G.w+gx]) { const dd = Math.hypot(px - fx, pz - fz); if (dd < best) { best = dd; T = [gx, gz]; goalPt = [px, pz]; } }
    }
  }
  if (!T) {
    // Same bounded goal search as nearest-free, but do not select a different island.
    for(let r=0;r<12&&!T;r++)for(let dz=-r;dz<=r&&!T;dz++)for(let dx=-r;dx<=r;dx++){
      if(Math.max(Math.abs(dx),Math.abs(dz))!==r)continue;
      const gx=g0[0]+dx,gz=g0[1]+dz;
      if(taxiFree(G,gx,gz)&&reachable[gz*G.w+gx]){T=[gx,gz];if(gx!==g0[0]||gz!==g0[1])goalPt=[G.minX+(gx+.5)*G.CS,G.minZ+(gz+.5)*G.CS];break;}
    }
  }
  if (!S || !T) return null;
  const W = G.w, H = G.h, idx = (x, z) => z * W + x;
  const dist = new Float64Array(W * H).fill(Infinity), prev = new Int32Array(W * H).fill(-1), closed = new Uint8Array(W * H);
  dist[idx(S[0], S[1])] = 0;
  const heap = [[0, S[0], S[1]]]; // [f, gx, gz] binary min-heap
  const push = e => { heap.push(e); for (let i = heap.length - 1; i > 0;) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[j], heap[i]] = [heap[i], heap[j]]; i = j; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let i = 0;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const heur = (x, z) => { const dx = Math.abs(x - T[0]), dz = Math.abs(z - T[1]); return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz); };
  const DIRS = TAXI_DIRS;
  let found = false, guard = W * H * 2, pops = 0;
  while (heap.length && guard-- > 0) {
    const [, cx, cz] = pop(); const ci = idx(cx, cz); pops++;
    if (closed[ci]) continue; closed[ci] = 1;
    if (cx === T[0] && cz === T[1]) { found = true; break; }
    for (let di=0;di<DIRS.length;di++) {
      const [dx,dz,cost]=DIRS[di];
      const nx = cx + dx, nz = cz + dz;
      if (!taxiFree(G, nx, nz)) continue;
      if (dx && dz && (!taxiFree(G, cx + dx, cz) || !taxiFree(G, cx, cz + dz))) continue; // no corner cutting
      if(!taxiEdgeClear(G,cx,cz,di,margin))continue;
      const ni = idx(nx, nz), nd = dist[ci] + cost; // only asphalt cells are expandable (see taxiGrid): the taxi drives the roads, hard constraint
      if (nd < dist[ni]) { dist[ni] = nd; prev[ni] = ci; push([nd + heur(nx, nz), nx, nz]); }
    }
  }
  if (!found) return null;
  const cells = []; for (let ci = idx(T[0], T[1]); ci >= 0; ci = prev[ci]) cells.push([ci % W, (ci / W) | 0]);
  cells.reverse();
  const pts = cells.map(([gx, gz]) => [G.minX + (gx + .5) * G.CS, G.minZ + (gz + .5) * G.CS]);
  pts[0] = [fx, fz]; // anchor smoothing at the car's TRUE position, not the snapped free cell centre:
                     // the drive heads straight from the car to route[0], so the first leg must be the
                     // one clear-line covers - a snapped centre can sit past a pool/stage corner and
                     // strand the car reverting at the water edge (sydney old town square refusal)
  pts.push(goalPt || [tx, tz]);
  // Quarter-unit probes keep smoothing and corner relocation from skipping short asphalt gaps.
  const roadLine = (x0, z0, x1, z1) => { if (!worldData.roadAsphalt) return true;
    const d = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(d / .25));
    for (let k = 0; k <= n; k++) { const t = k / n; if (!worldData.roadAsphalt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, -1.4)) return false; }
    return true; };
  const out = [pts[0]]; let a = pts[0], i = 1;
  while (i < pts.length) { let j = pts.length - 1, tried = 0;
    for (; j > i; j--) { if (taxiClearLine(a[0], a[1], pts[j][0], pts[j][1], margin) && roadLine(a[0], a[1], pts[j][0], pts[j][1])) break; if (++tried >= 30) { j = i; break; } } // road-true shortcuts are found near the far end; don't quadratic-scan field cuts
    out.push(pts[j]); a = pts[j]; i = j + 1; }
  out.shift();
  out.unshift([fx, fz]); // keep the true start as route[0]: when the shortcut pass collapses the entry segment, the first drive target is a real corner whose incoming arm is the car's actual approach - it must be flaggable too
  for (let k = 1; k < out.length - 1; k++) { // sharp corners get a tight-approach flag ONLY where a pivot-in-place fits the asphalt (body diagonal 2.19); at narrow junctions it cannot, so the natural early-shift arc through the junction box is the feasible turn
    const a1 = Math.atan2(out[k][0] - out[k - 1][0], out[k][1] - out[k - 1][1]), a2 = Math.atan2(out[k + 1][0] - out[k][0], out[k + 1][1] - out[k][1]);
    let da = Math.abs(a2 - a1); if (da > Math.PI) da = 2 * Math.PI - da;
    if (da <= .45 || !worldData.roadAsphalt) continue;
    const fits = (cx, cz) => { // body-diagonal pivot disc must sit fully on asphalt
      if (!worldData.roadAsphalt(cx, cz, 0)) return false;
      for (let q = 0; q < 8; q++) if (!worldData.roadAsphalt(cx + Math.sin(q / 8 * 2 * Math.PI) * 2.19, cz + Math.cos(q / 8 * 2 * Math.PI) * 2.19, 0)) return false;
      return true; };
    let bp = fits(out[k][0], out[k][1]) ? out[k] : null; // corner cuts across a junction box are unsteerable: shift the turn point to the wide side so the body aligns before entering the new arm
    for (let q = 0; q < 8 && !bp; q++) for (const rr of [1.5, 3]) { const cx = out[k][0] + Math.sin(q / 8 * 2 * Math.PI) * rr, cz = out[k][1] + Math.cos(q / 8 * 2 * Math.PI) * rr;
      if (fits(cx, cz) && taxiClearLine(out[k - 1][0], out[k - 1][1], cx, cz, margin) && taxiClearLine(cx, cz, out[k + 1][0], out[k + 1][1], margin) && roadLine(out[k - 1][0], out[k - 1][1], cx, cz) && roadLine(cx, cz, out[k + 1][0], out[k + 1][1])) { bp = [cx, cz]; break; } }
    if (bp) out[k] = [bp[0], bp[1], 'c']; }
  // Validate every final leg, including adjacent fallback, true start/terminal and relocated turns.
  for(let k=1;k<out.length;k++)if(!taxiClearLine(out[k-1][0],out[k-1][1],out[k][0],out[k][1],margin)||!roadLine(out[k-1][0],out[k-1][1],out[k][0],out[k][1]))return null;
  return out.length ? out : null;
}
function taxiStep(dt) {
  const t = state.taxi; if (!t) return null;
  if (state.stage !== 'play') { cancelTaxi(); return null; }
  if(t.phase==='stopped')return [0,0];
  if (t.phase === 'arrive') { // roll in to the roadside bay along the corridor
    const goal = t.bay || player;
    const dx = goal.x - t.car.position.x, dz = goal.z - t.car.position.z, d = Math.hypot(dx, dz);
    if (d < 1.2) { if(!taxiApproachClear(t.car.position.x,t.car.position.z,goal.x,goal.z,(x,z,m)=>worldData.roadAsphalt(x,z,m),taxiBlockedAt,.5,(x0,z0,x1,z1)=>taxiClearLine(x0,z0,x1,z1,2.4))){cancelTaxi('The roadside approach is blocked. Try another pickup point.');return null;} t.car.position.set(goal.x, t.car.position.y, goal.z); t.phase = 'wait'; t.waitT = 0;
      if (Math.hypot(player.x - goal.x, player.z - goal.z) >= 2.6) pushToast('Your taxi is waiting at the roadside' + (t.bay && t.bay.walk > 8 ? ', ~' + t.bay.walk + ' m from you' : '') + '.', 'taxi', true);
      return null; }
    const s = Math.min(d, 13 * dt),nx=t.car.position.x+dx/d*s,nz=t.car.position.z+dz/d*s;
    if(!taxiApproachClear(t.car.position.x,t.car.position.z,nx,nz,(x,z,m)=>worldData.roadAsphalt(x,z,m),taxiBlockedAt,.5,(x0,z0,x1,z1)=>taxiClearLine(x0,z0,x1,z1,2.4))){cancelTaxi('The roadside approach is blocked. Try another pickup point.');return null;}
    t.car.position.x += dx / d * s; t.car.position.z += dz / d * s; t.car.rotation.y = Math.atan2(dx, dz);
    t.stuckT += dt; if (t.stuckT > 8) cancelTaxi('The taxi could not reach the roadside. Try again.');
    return null;
  }
  if (t.phase === 'wait') { // parked at the bay; the player walks the last steps to the cab
    const d = Math.hypot(player.x - t.car.position.x, player.z - t.car.position.z);
    const boardingClear = d < 2.6 && clearVehicleExit(worldData, player.x, player.z, t.car.position.x, t.car.position.z, null, .45);
    if (d < 2.6 && !boardingClear && !t.boardBlocked) { t.boardBlocked = true; pushToast('Walk around the obstacle to board the taxi.', 'taxi', true); }
    if (d >= 2.6) t.boardBlocked = false;
    if (boardingClear) { // board at the cab only across a clear short pedestrian segment
      player.x = t.car.position.x; player.z = t.car.position.z; player.dir = t.car.rotation.y;
      const boardedCar=t.car; t.car = null; setVehicle(player, 'taxi', 0, boardedCar); $('btn-ride').classList.add('is-on'); t.phase = 'drive';state._resetInput?.();taxiControl();
      pushToast('Hop in: heading to ' + (t.target.taxiLabel || t.target.name.replace(/ \(.*$/, '')) + '.', 'taxi', true); return null; }
    t.waitT = (t.waitT || 0) + dt; if (t.waitT > 120) cancelTaxi('Your taxi waited and left.');
    return null;
  }
  const goal = t.drop || t.target;
  const ddx = goal.x - player.x, ddz = goal.z - player.z, d = Math.hypot(ddx, ddz);
  const arriveR = t.drop ? 5 : Math.max(8, (t.target.r || 0) + 5);
  if (d < arriveR) { const n = t.target.taxiLabel || t.target.name.replace(/ \(.*$/, '');
    return finishTaxiRide(t.drop && t.drop.walk > 6 ? 'Dropped off near ' + n + '. The last ~' + t.drop.walk + ' m are on foot.' : 'Arrived at ' + n + '. Free ride, no fare.',true)?null:[0,0]; }
  const moved = Math.hypot(player.x - (t.bx == null ? player.x : t.bx), player.z - (t.bz == null ? player.z : t.bz));
  t.bx = player.x; t.bz = player.z;
  // stuck = not actually MOVING - a detour route legitimately drives away from the goal for a while
  if (moved < .02) t.stuckT += dt; else t.stuckT = Math.max(0, t.stuckT - dt * 2);
  if (t.stuckT > 2.5) {
    if ((t.marginI || 0) < TAXI_MARGINS.length - 1 || !t.rerouted) {
      if ((t.marginI || 0) < TAXI_MARGINS.length - 1) t.marginI = (t.marginI || 0) + 1; else t.rerouted = true;
      t.route = null; t.stuckT = 0; t.lastD = 1e9; t.progD = null; return null;
    }
    return finishTaxiRide('The taxi could not get closer. Dropped you here.')?null:[0,0];
  }
  t.driveT = (t.driveT || 0) + dt; // absolute budget: replan looser, then give up, so a ride can never wander forever
  if (t.driveT > 25 && (t.marginI || 0) < TAXI_MARGINS.length - 1) { t.marginI = (t.marginI || 0) + 1; t.route = null; t.driveT = 0; t.stuckT = 0; t.lastD = 1e9; t.progD = null; return null; }
  if (!t.route) { t.route = taxiRoute(player.x, player.z, goal.x, goal.z, TAXI_MARGINS[t.marginI || 0], arriveR);
    if (!t.route) { return finishTaxiRide('No clear road route from here - the cab stays on asphalt. Dropped you here.')?null:[0,0]; } }
  while (t.route.length > 1 && Math.hypot(t.route[0][0] - player.x, t.route[0][1] - player.z) < (t.route[0][2] === 'c' ? 0.5 : 1.6)) t.route.shift();

  // progress-aware give-up: margin replans reset driveT, so a genuinely long but steadily approaching
  // route (a quarter reachable only by a perimeter road) outlived the old flat cap and was cancelled
  // metres short with a misleading "no clear way". Runs AFTER the route exists and is shifted, so the
  // baseline is planned-route remaining (a detour following its plan counts even while it drives away
  // from the goal), falling back to goal distance. Cancel only when the last 12s brought no advance,
  // or at a hard total cap - stuck detection (stuckT) is unchanged and still fires first.
  t.totalT = (t.totalT || 0) + dt;
  let adv;
  if (t.route && t.route.length) { adv = Math.hypot(t.route[0][0] - player.x, t.route[0][1] - player.z);
    for (let i = 1; i < t.route.length; i++) adv += Math.hypot(t.route[i][0] - t.route[i - 1][0], t.route[i][1] - t.route[i - 1][1]); }
  else adv = Math.hypot(goal.x - player.x, goal.z - player.z);
  if (t.progD == null || adv < t.progD - 8) { t.progD = adv; t.progT = t.totalT; }
  if ((t.totalT > 40 && t.totalT - (t.progT || 0) > 12) || t.totalT > 150) { return finishTaxiRide('The taxi could not find a clear way there. Dropped you here.')?null:[0,0]; }
  // blocked-frame recovery (taxi-local steering; physics unchanged): if revert physics stopped us,
  // probe escalating heading offsets around the desired heading, then replan once offsets run out
  if (moved < .02) {
    t.blockedN = (t.blockedN || 0) + 1;
    if (t.blockedN > 4) {
      const seq = [.5, -.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3];
      t.avoidI = (t.avoidI || 0) + 1; t.blockedN = 0;
      if (t.avoidI > seq.length) { t.avoidI = 0; t.avoid = 0; t.route = null; }
      else t.avoid = seq[t.avoidI - 1];
    }
  } else { t.blockedN = 0; t.avoidI = 0; t.avoid = 0; }
  if (!t.route) { t.route = taxiRoute(player.x, player.z, goal.x, goal.z, TAXI_MARGINS[t.marginI || 0], arriveR); // the avoid-probe replan path used to fall through to a null deref
    if (!t.route) { return finishTaxiRide('No clear road route from here - the cab stays on asphalt. Dropped you here.')?null:[0,0]; } }
  const dx = t.route[0][0] - player.x, dz = t.route[0][1] - player.z, dw = Math.hypot(dx, dz) || 1;
  const hd = Math.atan2(dx / dw, dz / dw) + (t.avoid || 0);
  const dYaw = Math.abs(((hd - player.dir + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  t.crawl = !!(t.route[0][2] === 'c' && dw < 1.8) || !!(t.crawl && dYaw > 0.22); // crawl from a flagged sharp corner until the body has finished the yaw swing - at full speed the lerp slews the body diagonally into the new arm and a corner leaves the asphalt near the edge
  return [Math.sin(hd), Math.cos(hd)];
}

/* ---------- remotes ---------- */
let worldConnection=null,worldSnapshotStale=false;
function worldConnectionStatus(stale){
 worldSnapshotStale=stale;
 for(const R of remotes.values()){R.tag.el.innerHTML=R.base+(stale?' <span>· last known</span>':R.emote?' <span class="lk-emote">· '+EMO[R.emote]+'</span>':'');}
 if(!worldConnection){worldConnection=document.createElement('aside');worldConnection.id='world-connection';worldConnection.setAttribute('role','status');const text=document.createElement('span');text.textContent='Nearby players are not updating. Their positions may be old. Shared beach balls are paused. You can keep exploring.';const retry=document.createElement('button');retry.type='button';retry.textContent='Retry connection';retry.onclick=async()=>{retry.disabled=true;try{await ping();await pollWorld();}finally{retry.disabled=false;}};worldConnection.append(text,retry);document.body.append(worldConnection);}
 worldConnection.hidden=!stale||state.stage!=='play'||!!state.transit||!!state._protoPrague;
}
let worldPollSeq=0,worldPollApplied=0; //303 older overlapping responses cannot rewind a newer applied snapshot
async function pollWorld() {
  if (!state.account || state.apiDown) return;
  if (state.transit) return; // 150: no origin-room remotes rendered in the transit scene, no cross-mutation
  if (state._protoPrague) return; // 170: preview is LOCAL-ONLY (Main 6:30): no host-room remotes, presence, goal or ball state leaks into the preview, and the preview never repaints from the host room
  const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),10000);
  const _ps=++worldPollSeq, _pg = state._cityGen, _pc = state.city; // 150f: lifecycle pin - see guard after the await
  try {
    const _t0 = Date.now(); const r = await api('/world?city=' + state.city + '&near=' + encodeURIComponent(state.account.playerId),{signal:abort.signal}); if (state.transit || state._protoPrague || _pg !== state._cityGen || _pc !== state.city) { window.__lkStalePoll = (window.__lkStalePoll || 0) + 1; return; } // 150e+f/170: a poll from an earlier scene/mode (pre-transit, pre-abort, pre-arrival, pre-travel, pre-preview) must never repaint the current one - no origin remotes, no stale presence count
    if(_ps<worldPollApplied)return;worldPollApplied=_ps;const recoveringBalls=worldSnapshotStale;worldConnectionStatus(false); // only successful snapshots advance applied order; a newer failed request does not discard useful recovery
    if (r.now) syncBeat(r.now, _t0, Date.now());
    const seen = new Set();
    for (const rp of r.players) {
      if (state.account && rp.id === state.account.playerId) { state.selfPv = (!player || !player.pk) && Date.now() > (state.selfPvIgnore || 0) ? (rp.pos.pv || null) : null; continue; }
      seen.add(rp.id);
      let R = remotes.get(rp.id);
      const cn = countryName(rp.district); // Dec 1: country id -> English name
      if (!R) {
        const group = buildAvatar(rp.look);
        group.position.set(rp.pos.x || 0, worldData.groundY(rp.pos.x || 0, rp.pos.z || 0), rp.pos.z || 0);
        scene.add(group);
        const base = esc(rp.name) + (cn ? ' <span>(' + esc(cn) + ')</span>' : '');
        R = { base, emote: null, group, veh: null, vkind: null, tag: makeLabel('lk-nametag lk-nametag-remote', base), tx: rp.pos.x || 0, tz: rp.pos.z || 0, dir: rp.pos.dir || 0, moving: !!rp.pos.moving };
        remotes.set(rp.id, R);
      } else {
        const nx = rp.pos.x || 0, nz = rp.pos.z || 0, nowT = Date.now();
        { // remote run derivation: the protocol carries no run flag, so measure target displacement
          // between world polls. Walk 5.4 vs run 8.4 units/sec separates cleanly at the ~3.5s poll
          // cadence; EMA + hysteresis keeps the classification stable through stop/start mixes.
          if (R.posT) { const dtp = (nowT - R.posT) / 1000;
            if (dtp > .25) { const inst = Math.hypot(nx - R.tx, nz - R.tz) / dtp;
              if (inst > 30) { R.spd = undefined; R.run = false; } // teleport/travel jump, not motion: re-init next poll
              else { R.spd = R.spd === undefined ? inst : R.spd + (inst - R.spd) * .4;
                R.run = R.run ? R.spd > 6.2 : R.spd > 7.0; } } }
          R.posT = nowT; }
        R.tx = nx; R.tz = nz; R.dir = rp.pos.dir || 0; R.moving = !!rp.pos.moving;
        const lk = JSON.stringify(rp.look || null);
        if (R.lk !== lk) { // the player changed their look: rebuild their avatar in place so everyone sees it
          const old = R.group, ng = buildAvatar(rp.look);
          ng.position.copy(old.position); ng.rotation.y = old.rotation.y; ng.visible = old.visible; setRidePose(ng, !!(R.vkind && VEH[R.vkind] && !VEH[R.vkind].hide));
          scene.add(ng); scene.remove(old); disposeModel(old); R.group = ng; R.lk = lk;
        }
      }
      if (R.lk === undefined) R.lk = JSON.stringify(rp.look || null);
      R.name = rp.name;
      R.pv = rp.pos.pv || null; R.alt = rp.pos.y || 0;
      setVehicle(R, rp.pos.veh && VEH[rp.pos.veh] ? rp.pos.veh : null, idSeed(rp.id));
      if ((rp.emote || null) !== R.emote) { R.emote = rp.emote || null; R.tag.el.innerHTML = R.base + (R.emote ? ' <span class="lk-emote">· ' + EMO[R.emote] + '</span>' : ''); }
    }
    for (const [id, R] of remotes) {
      if (!seen.has(id)) { if (R.veh) { scene.remove(R.veh); disposeVehicleModel(R.veh); } scene.remove(R.group); disposeModel(R.group); R.tag.el.remove(); remotes.delete(id); }
    }
    $('presence-num').textContent = r.online || 1;
    if (r.goal) { $('goal-num').textContent = r.goal.points + '/' + r.goal.target; $('goal-bar').style.width = Math.min(100, r.goal.points / r.goal.target * 100) + '%'; if (state._round !== undefined && r.goal.rounds > state._round && state._roundCity === state.city) { pushToast('🎉 City goal reached! ' + ((CITY_DEFS[state.city] || {}).name || 'Kerala') + ' collected 500 points together', null, true); chime([523, 659, 784, 1047], .5); } state._round = r.goal.rounds; state._roundCity = state.city; }
    if(recoveringBalls)for(const b of balls){b.owner=null;b.vx=b.vz=0;delete b.tx;delete b.tz;delete b.tvx;delete b.tvz;}
    if (Array.isArray(r.bb) && r.city === state.city) adoptBalls(r.bb,recoveringBalls); // 118v
  } catch {if(_pg===state._cityGen&&_pc===state.city&&_ps>=worldPollApplied&&!state.transit&&!state._protoPrague)worldConnectionStatus(true);} finally {clearTimeout(timeout);}
}
const TAB_ID = Math.random().toString(36).slice(2, 12);
let parkPingSeq556=0,parkPingApplied556=0;
async function ping() {
  if (!state.account || !state.account.token || !player) return;
  const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),10000);
  const account = state.account;
  const parkSeq556=++parkPingSeq556;
  const g = state._cityGen, c = state.city, pk = player.pk, entry = player._parkEntry; // a ping sent before travel must never ack the new city
  try {
    const pr = await api('/players/' + state.account.playerId + '/ping', {
      method: 'POST',signal:abort.signal,
      body: JSON.stringify((state.transit || state._protoPrague) // 150/170: the broadcast stays the frozen departure snapshot - the origin avatar stands at the gate; transit/preview coords/altitude/vehicle never reach the origin room
        ? { x: +(state.transit ? state.transit.snap : state._protoSnap).x.toFixed(1), z: +(state.transit ? state.transit.snap : state._protoSnap).z.toFixed(1), dir: +(state.transit ? state.transit.snap : state._protoSnap).dir.toFixed(2), moving: false, city: state.city, veh: null, pv: null, tab: TAB_ID, y: 0 }
        : { x: +player.x.toFixed(1), z: +player.z.toFixed(1), dir: +player.dir.toFixed(2), moving: player.moving, city: state.city, veh: player.vkind || null, pv: player.pk&&!player.pk.localDrop ? player.pk.id : null, tab: TAB_ID, y: +(player.alt || 0).toFixed(1), bb: !worldSnapshotStale&&balls.length ? balls.filter(b => b.owner === 'me').map(b => [b.id, +b.x.toFixed(1), +b.z.toFixed(1), +b.vx.toFixed(1), +b.vz.toFixed(1)]) : undefined }), // 118v
    });
    if (state.account !== account || pr?.positionAccepted === false) return;
    if (g === state._cityGen && c === state.city) state._positionSuppressed = !!pr?.positionSuppressed;
    if (pr && pr.dropClaimed) { pushToast('Daily drop found! +' + pr.dropClaimed + ' points', 'drop', true); resyncPoints(); dropRefresh(); }
    if (pr?.positionSuppressed && g === state._cityGen && c === state.city && V.on) {
      // Only silence this tab. A server leave would also eject the active driver tab.
      voiceCleanup();
      pushToast('Voice stopped on this tab. Another tab is driving this account. Return there, or park there before rejoining here.', 'voice-tab', true);
    }
    if (!pr?.positionSuppressed && g === state._cityGen && c === state.city) { state._pingAckGen = g; state.apiDown = false; } //294 current authenticated ping restores ordinary world polling after a temporary collecting failure
    const currentPark556=parkSeq556>=parkPingApplied556;if(currentPark556)parkPingApplied556=parkSeq556;
    if (currentPark556 && pr && pr.pvDenied && g === state._cityGen && c === state.city && pk && player.pk === pk && entry === player._parkEntry) { loseParkedClaim('That vehicle is taken.'); }
  } catch {} finally {clearTimeout(timeout);}
}

/*269 row10: recover a newer client rejected by a legacy scoring cutover without reloading
  or changing the server mode. A truly old cached client still needs a communicated reload. */
async function recoverCollecting(){
 const city=state.city,gen=state._cityGen,account=state.account;
 const current=()=>city===state.city&&gen===state._cityGen&&account===state.account;
 state._collectRecovery=true;state._pickupsReady=false;
 const box=$('collect-recovery'),retry=$('collect-retry');box.hidden=false;retry.disabled=true;
 $('collect-recovery-status').textContent='Updating collecting. Your login and saved points stay here.';
 const pointsOk=await resyncPoints();if(!current())return;
 const ok=pointsOk&&await syncPickups();if(!current())return;
 retry.disabled=false;if(!ok&&state._collectRecovery)$('collect-recovery-status').textContent='Collecting is paused. Connection failed; your saved points are not reset. You can still explore.';
}
// A refused slot remains server-owned. Refresh after a bounded rate-limit pause.
function pauseCollectingRate(){
 if(state._collectRecovery)return;
 const city=state.city,gen=state._cityGen,account=state.account;
 state._collectRecovery=true;state._pickupsReady=false;
 $('collect-recovery').hidden=false;$('collect-retry').disabled=true;
 $('collect-recovery-status').textContent='Collecting paused for a minute. Your saved points are kept. You can still explore.';
 setTimeout(()=>{if(city===state.city&&gen===state._cityGen&&account===state.account&&state._collectRecovery)recoverCollecting();},60000);
}
/* ---------- collect ---------- */
async function resyncPoints() { // applies only if it is still the latest resync requested, so an older response can never clobber a newer score
  const sq = (state._ptsSeq = (state._ptsSeq || 0) + 1);
  const account=state.account;
  try { const me = await boundedRead('/players/' + account.playerId); if(account!==state.account||sq!==state._ptsSeq)return false;setPoints(me.player.points);return true; } catch {return false;}
}
async function onCollect(p) {
  const account=state.account;
  const collectSeq=state._collectSeq=(state._collectSeq||0)+1;
  const cty = state.city, gen = state._cityGen, sync = pickupSetId; // pinned: response handlers must not touch a city the player has since left
  p.alive = false; p.popT = 0; p.label.el.style.display = 'none'; // pop-out below replaces the old instant vanish; label still hides at once
  fireSparkles(p.x, worldData.groundY() + 1.25, p.z); bumpGoal('collect');
  if (p.slot === null) setTimeout(() => { if (account===state.account && sync===pickupSetId && pickups.includes(p) && state.city === cty && gen === state._cityGen) respawnPickup(p); }, rand(16000, 35000));
  const pending = p.slot === null && !!state.account; // slot-less (fallback) collects: the server alone decides the award, so no number until it answers
  if (pending) { popup('···', p.x, p.z); pushToast(itemLabel(p.type) + ' ···', 'collect', true); }
  else {
    setPoints(state.points + p.type.points);
    popup('+' + p.type.points, p.x, p.z);
    { const now = Date.now(), nm = p.type.name; // identical pickups in a burst aggregate into one refreshing toast instead of stacking duplicates
      if (state._ct && state._ct.nm === nm && now - state._ct.at < 2500) state._ct.sum += p.type.points; else state._ct = { nm, sum: p.type.points };
      state._ct.at = now;
      pushToast('+' + state._ct.sum + ' points · ' + itemLabel(p.type), 'collect'); }
  }
  chime(p.type.points >= 100 ? [523, 659, 784, 1047] : p.type.points >= 25 ? [523, 659, 784] : [523, 659], .32);
  if (!state.account) return;
  try {
    const r = await api('/players/' + account.playerId + '/collect', { method: 'POST', body: JSON.stringify(p.slot === null ? { item: p.type.name, city: cty } : { slot: p.slot, city: cty, x: +player.x.toFixed(2), z: +player.z.toFixed(2) }) });
    if(account!==state.account)return;
    if (gen !== state._cityGen) { await resyncPoints(); return; } // resolved after travel: never apply the old city's response to the new city
    state._ptsSeq = (state._ptsSeq || 0) + 1; // this success is newer than any in-flight resync: a late resync must not apply over it
    if(collectSeq<(state._collectApplied||0)){resyncPoints();}
    else{state._collectApplied=collectSeq;setPoints(r.player.points);}
    if (pending) { const d = r.gained; if (d > 0) { popup('+' + d, p.x, p.z); pushToast('+' + d + ' points · ' + itemLabel(p.type), 'collect', true); } } // show the value the server actually awarded
    if (p.slot !== null && r.next) { const nx = r.next, city = cty; setTimeout(() => { if (account!==state.account || city !== state.city || gen !== state._cityGen || sync !== pickupSetId) return; removePickup(p); const t = ITEM_TYPES.find(x => x.name === nx.item); if (t) spawnPickup(slotSpot(nx), t, nx.id); }, r.readyIn); }
  } catch (e) {
    if(account!==state.account)return;
    const st = e && e.status;
    if(gen!==state._cityGen){await resyncPoints();return;} //287 stale failures cannot remove/sync pickups in a later visit
    if (st === 410) { if(gen!==state._cityGen){await resyncPoints();return;} if(!state._collectRecovery)await recoverCollecting(); return; }
    if(p.slot!==null&&st===429)pauseCollectingRate();
    if (p.slot !== null && st === 409) { removePickup(p); syncPickups(); }
    else if (st !== 429) state.apiDown = true;
    await resyncPoints(); // drop the optimistic points the server did not accept (latest-resync-wins, safe across travel)
  }
}
function popup(text, x, z) {
  const el = document.createElement('div');
  el.className = 'lk-popup'; el.textContent = text;
  $('labels').appendChild(el);
  _v.set(x, 2.4, z).project(camera);
  el.style.left = ((_v.x * .5 + .5) * 100) + '%';
  el.style.top = ((-_v.y * .5 + .5) * 100) + '%';
  setTimeout(() => el.classList.add('go'), 20);
  setTimeout(() => el.remove(), 1500);
}

/* ---------- input ---------- */
function worldInputOwned(){return !!state.graphicsDown||state.stage!=='play'||(state.panel&&state.panel!=='none')||!$('mmenu').hidden||!$('panel-gate').hidden||document.body.classList.contains('lk-ride-open')||!!($('discovery-hud')&&!$('discovery-hud').hidden&&$('discovery-question')&&!$('discovery-question').hidden);}
function bindInput() {
  const canvas = $('canvas');
  addEventListener('keydown', e => {
    if(e.key==='Escape'&&!$('panel-gate').hidden){closeGate();$('btn-gate').focus();e.preventDefault();return;}
    if(e.key==='Escape'&&document.body.classList.contains('lk-ride-open')){closeRideSheets();$('btn-ride').focus();e.preventDefault();return;}
    if(worldInputOwned())return;
    if (e.target && e.target.closest && e.target.closest('input,select,textarea,button,a,[role="button"],[contenteditable]:not([contenteditable="false"])')) return; // interactive UI owns its keyboard activation, not world shortcuts
    keys[e.key.toLowerCase()] = true;
    if (!e.repeat && state.stage === 'play' && !/INPUT|TEXTAREA/.test((e.target || {}).tagName || '')) { if (e.key.toLowerCase() === 'e') useParkedButton(); else if (e.key.toLowerCase() === 'f') toggleFP(); else if (e.key.toLowerCase() === 'c') toggleRide('car'); else if (e.key.toLowerCase() === 'x') toggleRide('scooter'); else if (e.key.toLowerCase() === 'v') toggleRide('roadster'); else if (e.key.toLowerCase() === 'b') toggleRide('boat'); else if (e.key.toLowerCase() === 'n') toggleRide('suv'); else if (e.key.toLowerCase() === 'm') toggleRide('supercar'); }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  });
  addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

  // drag to look (mouse + right-half touch), left-half touch = joystick
  let drag = null, joy = null, pinch = null;
  const pinchGap = q => Math.hypot(q.a.x-q.b.x,q.a.y-q.b.y);
  const joyBase = $('joy'), joyKnob = $('joy-knob');
  canvas.addEventListener('pointerdown', e => {
    if(worldInputOwned())return;
    if (e.pointerType === 'touch' && e.clientX < innerWidth * .45) {
      if(joy)return; //273 one movement finger owns the stick until it ends
      joy = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 };
      joyBase.style.left = (e.clientX - 55) + 'px'; joyBase.style.top = (e.clientY - 55) + 'px';
      joyBase.hidden = false;
    } else {
      //615 only two right-side touch fingers zoom; a left movement finger stays independent.
      if(pinch)return;
      if(drag){
        if(e.pointerType!=='touch'||drag.type!=='touch')return;
        pinch={a:drag,b:{id:e.pointerId,x:e.clientX,y:e.clientY},dist:cam.dist};
        pinch.gap=pinchGap(pinch);drag=null;
      }else drag = { id: e.pointerId, type:e.pointerType, x: e.clientX, y: e.clientY };
    }
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if(pinch&&(e.pointerId===pinch.a.id||e.pointerId===pinch.b.id)){
      const finger=e.pointerId===pinch.a.id?pinch.a:pinch.b;
      finger.x=e.clientX;finger.y=e.clientY;
      const gap=pinchGap(pinch);
      // Ignore nearly coincident starts rather than amplify tiny tracking changes.
      if(pinch.gap>=18&&gap>=8)cam.dist=clamp(pinch.dist*pinch.gap/gap,4.5,15);
    }else if (drag && e.pointerId === drag.id) {
      const dsp = Number(prefGet('dragspeed', '1')) || 1; /* list item 56: camera drag speed setting */
      cam.yaw -= (e.clientX - drag.x) * .0052 * dsp;
      cam.pitch = cam.fp && !(player && player.vkind) ? clamp(cam.pitch + (e.clientY - drag.y) * .003 * dsp, -1.25, 1.25) : clamp(cam.pitch + (e.clientY - drag.y) * .003 * dsp, .12, 1.1);
      drag.x = e.clientX; drag.y = e.clientY;
    } else if (joy && e.pointerId === joy.id) {
      joy.dx = clamp((e.clientX - joy.x0) / 46, -1, 1);
      joy.dy = clamp((e.clientY - joy.y0) / 46, -1, 1);
      joyKnob.style.transform = 'translate(' + joy.dx * 30 + 'px,' + joy.dy * 30 + 'px)';
    }
  });
  const end = e => {
    if(pinch&&(e.pointerId===pinch.a.id||e.pointerId===pinch.b.id))pinch=null; // remaining finger cannot jump the view; lift and start again
    if (drag && e.pointerId === drag.id) drag = null;
    if (joy && e.pointerId === joy.id) { joy = null; joyBase.hidden = true; joyKnob.style.transform = ''; }
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end); canvas.addEventListener('lostpointercapture', end);
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = clamp(cam.dist + e.deltaY * .01, 4.5, 15); }, { passive: false });
  state._joy = () => joy;
  // A released key/touch may never reach this tab after focus changes. Stop stale input on return.
  const resetInput = () => {
    for (const k of Object.keys(keys)) delete keys[k];
    state.runTouch = state.flyUp = state.flyDown = false;
    drag = joy = pinch = null; joyBase.hidden = true; joyKnob.style.transform = '';
  };
  state._resetInput=resetInput;
  addEventListener('blur', resetInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) resetInput(); });
}

/* ---------- movement ---------- */
function updatePlayer(dt) {
  if (!player || state.graphicsDown) return;
  if (state.transit) state.transit.tEl = (state.transit.tEl || 0) + dt; // 150h: crossing clock advances whether or not the vehicle is moving (landing beat must complete even at a stop)
  { const show = state.stage === 'play'; if (state._rideShown !== show) { state._rideShown = show; $('ride-bar').style.display = show ? 'flex' : 'none'; } }
  let ix = 0, iz = 0;
  if (keys['w'] || keys['arrowup']) iz += 1;
  if (keys['s'] || keys['arrowdown']) iz -= 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  const joy = state._joy && state._joy();
  if (joy) { ix += joy.dx; iz -= joy.dy; }
  if(worldInputOwned()){ix=iz=0;}
  if (state.journey) { ix = 0; iz = 0; if (player) player.moving = false; }
  { const tv = taxiStep(dt);taxiStatus(); if (tv) { const sn = Math.sin(cam.yaw), cs = Math.cos(cam.yaw); ix = sn * tv[1] - cs * tv[0]; iz = sn * tv[0] + cs * tv[1]; } }
  const mag = Math.hypot(ix, iz);
  player.moving = mag > .12;
  if (!player.moving) player._sp = .35;
  const sinM = Math.sin(cam.yaw), cosM = Math.cos(cam.yaw);
  const taxiDriving = player.vkind === 'taxi' && state.taxi && state.taxi.phase === 'drive';
  // Dec 4 arcade-car physics (strong-engine pass 4): ground/water vehicles accelerate, brake harder
  // than they accelerate, drag toward their top, and COAST on release (inertia) instead of the old
  // instant full-speed/instant stop. Walking, ride-cabs, aircraft and sea/air crossings keep their
  // own tuned models - unchanged.
  const usePhys = !!player.vkind && !FLYK.has(player.vkind) && !state.transit && !taxiDriving;
  let vx = 0, vz = 0, hasV = false;
  if (usePhys) {
    const ph = VPHYS[player.vkind] || VPHYS.car, top = VEH[player.vkind].speed;
    vx = player._vx || 0; vz = player._vz || 0;
    if (player.moving) {
      ix /= Math.max(1, mag); iz /= Math.max(1, mag);
      const dx = sinM * iz - cosM * ix, dz = cosM * iz + sinM * ix;
      const rate = (vx * dx + vz * dz) < -0.5 ? ph.brake : ph.accel; // input against the motion brakes hard
      vx += dx * rate * dt; vz += dz * rate * dt;
      vx -= vx * Math.min(1, ph.drag * dt); vz -= vz * Math.min(1, ph.drag * dt); // aero+rolling drag caps the approach to top speed
      const sp = Math.hypot(vx, vz); if (sp > top) { vx *= top / sp; vz *= top / sp; }
    } else {
      vx -= vx * Math.min(1, ph.coast * dt); vz -= vz * Math.min(1, ph.coast * dt); // released: inertia carries the roll, drag eats it
      if (Math.hypot(vx, vz) < .15) vx = vz = 0;
    }
    player._vx = vx; player._vz = vz;
    hasV = Math.hypot(vx, vz) > .0001;
    if (hasV && !player.moving) player.moving = true; // coasting still rolls (anim, wake, presence)
  } else if (player.moving) {
    ix /= Math.max(1, mag); iz /= Math.max(1, mag);
    const swim = !player.vkind && worldData.inSwim && worldData.inSwim(player.x, player.z); // 118t: pool OR sea swim band
    let run = player.vkind ? VEH[player.vkind].speed : swim ? 2.8 : ((keys['shift'] || state.runTouch) ? 8.4 : 5.4);
    if (state.transit) { // 150h: crossing pacing beats (simulated clock, so stepped probes see the same values as real play)
      const t = state.transit;
      if (t.kind === 'sea') run *= 1.5; // open-water pace: the old city-boat 9 u/s made an 87s crossing; 13.5 lands ~58s (air unchanged at 20, ~39s)
      if (t.landT != null) { t._spd = Math.max(0, 1 - (t.tEl - t.landT) / 1.4); run *= t._spd; } // landing beat: ease to a stop over ~1.4s
      else { t._spd = .35 + .65 * Math.min(1, (t.tEl || 0) / 1.2); run *= t._spd; } // takeoff beat: spool up over ~1.2s
    }
    if (taxiDriving && state.taxi.crawl) run = Math.min(run, 2.5);
    // on-foot start ramp (~0.18 s) so walking eases in; top speeds are unchanged
    if (!player.vkind) { player._sp = Math.min(1, (player._sp == null ? .35 : player._sp) + dt / .18); run *= player._sp; }
    vx = (sinM * iz - cosM * ix) * run; vz = (cosM * iz + sinM * ix) * run;
    hasV = true;
  }
  if (hasV) {
    player._px = player.x; player._pz = player.z; player._pd = player.dir;
    player.x += vx * dt; player.z += vz * dt;
    const targetDir = Math.atan2(vx, vz);
    let d = targetDir - player.dir;
    while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    player.dir += d * Math.min(1, dt * (player.vkind ? 5 : 12));
    // banking: lean the vehicle (and rider) into turns, proportional to the turn being made; two-wheelers lean most
    { const leanK = ({ scooter: .3, bike: .3, bicycle: .25, boat: .12, plane: .22, heli: .18 })[player.vkind] || (player.vkind ? .08 : 0);
      const lt = Math.max(-1, Math.min(1, d)) * leanK;
      player._lean = (player._lean || 0) + (lt - (player._lean || 0)) * Math.min(1, dt * 7); }
  }
  if (!player.moving || !player.vkind) player._lean = (player._lean || 0) * Math.max(0, 1 - dt * 7);
  if (FLYK.has(player.vkind)) {
    // limited-burst flight (fictional game values): a thrust-gas tank drains while climbing or hovering, thrust tapers when it runs low,
    // an empty tank cushions a controlled descent, and the tank refills on the ground. Landing still only happens on clear ground.
    if (player.gas == null) player.gas = 1;
    const wantUp = (keys[' '] || state.flyUp) ? 1 : 0, dn = (keys['x'] || state.flyDown) ? 1 : 0, was = player.alt || 0;
    const up = wantUp && (player.gas > FLY.minStart || was > .3) && player.gas > 0 ? 1 : 0;
    if (wantUp && !up && was <= .3 && (state.gasToastAt || 0) < Date.now()) { state.gasToastAt = Date.now() + 4000; pushToast('Thrust tank too low to lift off. It refills on the ground.', 'fly'); }
    else if (was > .3 && !parkSpotClearLand(player.x, player.z) && player.gas <= FLY.reserve + .001 && (state.reserveToastAt || 0) < Date.now()) { state.reserveToastAt = Date.now() + 6000; pushToast('Low-reserve hover. Steer to clear ground to land.', 'fly'); }
    const factor = FLY.minThrust + (1 - FLY.minThrust) * Math.min(1, player.gas / FLY.taperBelow);
    let alt = was;
    if (up) alt += 9 * factor * dt; else if (dn) alt -= 9 * dt;
    else if (was > .6 && player.gas <= 0) alt -= Math.min(FLY.fall, 1 + was * .3) * dt;
    if (!up && !dn && was > 0 && was < .6) alt = 0;
    const safeHere = parkSpotClearLand(player.x, player.z);
    if (alt <= .05) { // landing: only on clear ground (never pool or water); otherwise hover
      if (safeHere) alt = 0; else { alt = Math.max(alt, 2.2); if ((was > 2.3 || dn) && Date.now() >= (state.landingToastAt || 0)) { state.landingToastAt=Date.now()+4000;pushToast('No safe place to land here (pool, water or buildings). Hovering.', 'fly'); } }
    }
    player._vvel = dt > 0 ? (Math.min(40, Math.max(0, alt)) - was) / dt : 0;
    if (!state._flewToast && alt >= 10 && (player.vkind === 'plane' || player.vkind === 'heli')) { state._flewToast = true; let seen = false; try { seen = localStorage.getItem('vagroPilot') === '1'; if (!seen) localStorage.setItem('vagroPilot', '1'); } catch (e) {} if (!seen) pushToast('Pilot badge earned - your flight was logged.', 'fly'); }
    player.alt = Math.min(40, Math.max(0, alt));
    if (player.alt > .3) { // draining: climbing costs most, hovering a little; a reserve keeps the hover over unsafe ground
      const rate = (up && player.alt < 39.9) ? FLY.climbDrain : FLY.hoverDrain;
      const floor = (!safeHere && player.alt <= 2.4) ? FLY.reserve : 0;
      player.gas = Math.max(floor, player.gas - rate * dt);
      if (player.gas < .2 && !state.gasLowToast) { state.gasLowToast = true; pushToast('Thrust gas low. Land soon, thrust is fading.', 'fly'); }
    } else { player.gas = Math.min(1, player.gas + FLY.refill * dt); if (player.gas > .5) state.gasLowToast = false; }
  }
  const flying = FLYK.has(player.vkind) && (player.alt || 0) > 1.5;
  // Dec 4 air-blockage rebuild: every collider has a blocking TOP (c.h, metres). Aircraft clear a
  // collider only by flying above its top - no more global 26 m fiction. Colliders whose builders
  // have not recorded a true height yet keep the legacy 26 m roof line, so unlabeled sites behave
  // exactly as before; labeled sites (Hub towers, billboards, landmark spire) use their real heights.
  const airClear = c => flying && (player.alt || 0) > (c.h != null ? c.h : 26);
  const roofToast = c => { if (flying && (state._roofToastAt || 0) < Date.now()) { state._roofToastAt = Date.now() + 7000; const top = c && c.h != null ? c.h : 26; pushToast(top >= 900 ? 'That landmark reaches the sky. Fly around it.' : 'Buildings block you this low. Climb past ' + top + ' m to fly over them.', 'fly'); } };
  // collisions
  const onBoat = player.vkind === 'boat' && worldData.boat;
  { // resolve collisions and the map edge together: overlapping colliders next to the edge could push each other back inside, so repeat a few passes and fall back to the last valid position
    const cols = onBoat ? worldData.boat.colliders : worldData.colliders, clampFn = onBoat ? worldData.boat.clamp : (!player.vkind && worldData.clampSwim ? worldData.clampSwim : worldData.clamp); // 118t: on-foot players may wade into the sea swim band; vehicles/taxis keep the dry clamp
    const pr = onBoat || !player.vkind ? .45 : ({ scooter: .8, bike: .9, bicycle: .55 }[player.vkind] || 1.35); // vehicles keep a wider body margin than pedestrians
    const scanCols = pad => !onBoat && worldData.colliderScan ? worldData.colliderScan(() => player, pad) : cols; //210 Prague static-block broad phase; order/live push position retained
    const push = () => { for (const c of scanCols(pr)) {
      if (c.wallEast || c.off) continue;
      if (airClear(c)) continue; // above this collider's own roof: clear. The centre landmark carries h:999 - it blocks at any altitude, as before
      if (c.hw) { // box footprint (buildings): expand by body margin and push out along the least-penetrated axis, so corners are covered as tightly as faces
        const bdx = player.x - c.x, bdz = player.z - c.z, ex = c.hw + pr, ez = c.hd + pr;
        if (Math.abs(bdx) < ex && Math.abs(bdz) < ez) {
          if (ex - Math.abs(bdx) < ez - Math.abs(bdz)) player.x = c.x + Math.sign(bdx || 1) * ex; else player.z = c.z + Math.sign(bdz || 1) * ez;
          roofToast(c);
        }
        continue;
      }
      const dx = player.x - c.x, dz = player.z - c.z, dist = Math.hypot(dx, dz), min = c.r + pr;
      if (dist < min && dist > .0001) { player.x = c.x + dx / dist * min; player.z = c.z + dz / dist * min; roofToast(c); }
    } };
    for (let pass = 0; pass < 4; pass++) { push(); [player.x, player.z] = clampFn(player.x, player.z); }
    if (player._px !== undefined && Array.from(scanCols(.3)).some(c => !c.wallEast && !c.off && !airClear(c) && (c.hw ? (Math.abs(player.x - c.x) < c.hw + .3 && Math.abs(player.z - c.z) < c.hd + .3) : Math.hypot(player.x - c.x, player.z - c.z) < c.r + .3))) { player.x = player._px; player.z = player._pz; if (usePhys) { player._vx = 0; player._vz = 0; } } // the stuck-revert ignores colliders the aircraft already clears; a real stop kills momentum
  }
  if (player.vkind && !onBoat && !flying && player._px !== undefined && poolBodyHit(player.x, player.z, player.dir, player.vkind)) { player.x = player._px; player.z = player._pz; player.dir = player._pd;  if (usePhys) { player._vx = 0; player._vz = 0; } }
  if (player.vkind === 'taxi' && state.taxi && state.taxi.phase === 'drive' && player._px !== undefined && taxiBodyOffRoad(player.x, player.z, player.dir)) { player.x = player._px; player.z = player._pz; player.dir = player._pd; } // ride cabs: the whole swept body stays on the asphalt union - no field/kerb cutting at turns; blocked-frame probe + budgets in taxiStep keep progress or refuse honestly // revert heading too: turning in place can swing the body over water without moving the centre // whole oriented footprint stays off the water (was centre-point only: wheels/body visibly overhung the pond edge)
  if (player.vkind && !onBoat && !flying && player._px !== undefined && onStageRect(player.x, player.z, .6) && !onStageRect(player._px, player._pz, .6)) { player.x = player._px; player.z = player._pz;  if (usePhys) { player._vx = 0; player._vz = 0; } } // vehicles may leave but never enter the stage platform, ramp or court
  const swimming = !player.vkind && worldData.inSwim && worldData.inSwim(player.x, player.z); // 118t: pool OR sea swim band
  if (swimming !== !!state._swim) { state._swim = swimming; if (swimming) pushToast(worldData.inSea && worldData.inSea(player.x, player.z) ? 'Swimming. Head back to the shore to get out.' : 'Swimming. Walk out any side.', 'swim', true); } // 118t: sea-specific exit hint
  player.group.position.set(player.x, worldData.groundY(player.x, player.z) - (swimming ? .45 : 0), player.z);
  player.group.rotation.y = player.dir;
  if(player.group.visible)animateAvatar(player.group, dt, player.moving && !player.vkind, (keys['shift'] || state.runTouch) ? 1.4 : 1, swimming, player.vkind ? null : myEmote);
  splashStep(dt, player.x, player.z, swimming && player.moving);
  syncVehicle(player);
  if (player.headlight) player.headlight.intensity = player.veh ? 30 : 0; // lit whenever the ride is out; dusk grade is the baseline look
  { const spRaw = player._px !== undefined ? Math.hypot(player.x - player._px, player.z - player._pz) / Math.max(dt, 1e-4) : 0; // u/s actually travelled
    player._kmh = (player._kmh || 0) + (spRaw * 3.6 - (player._kmh || 0)) * Math.min(1, dt * 8); // 1 u = 1 m: u/s * 3.6 = km/h (fictional game scale)
    const showSp = !!player.vkind && !FLYK.has(player.vkind) && state.stage === 'play' && !state.transit;
    if (showSp !== !!state._spOn) { state._spOn = showSp; $('speedo').style.display = showSp ? 'block' : 'none'; }
    if (showSp) { const v = Math.round(player._kmh); if (v !== state._spV) { state._spV = v; $('speedo-num').textContent = v; } } }
  updateParked(); updateGate();
  if (transitNode) { const t = state.transit, lvl = (!t || state.muted) ? 0 : (player.moving ? .04 + .08 * (t._spd == null ? 1 : t._spd) : .03); const ac2 = audio(); if (ac2) transitNode.g.gain.setTargetAtTime(lvl, ac2.currentTime, .15); } // 150i: engine/ambience swells with the crossing's own pacing, idles low, respects mute
  if (state.transit) { const bc = worldData.transit && worldData.transit.beacon; // 150: reaching the beacon completes the crossing; 150h: as a short landing beat, not an instant cut
    if (bc) { const bd = Math.hypot(player.x - bc.x, player.z - bc.z), t = state.transit;
      if (t.landT == null && bd < bc.r) { t.landT = t.tEl || 0; pushToast((t.kind === 'air' ? 'Landing in ' : 'Sailing into ') + t.label + '...', null, true); chime([330, 392, 523], .4); }
      if (t.landT != null && bd > bc.r * 2.5) { t.landT = null; } // veered away mid-beat: landing cancels, crossing continues
      if (t.landT != null && (t.tEl || 0) - t.landT > 1.5) { arriveTransit(); return; } } }

  // district detection
  const idx = state.transit ? -2 : districtAt(player.x, player.z); // Update 83: 2D partition lookup (east rectangles + coastal bands); 150: transit coords are not in any city district
  if (state.city !== 'kerala') {
    if (state.districtIdx !== -2 || state.transit) { state.districtIdx = -2; $('dt-en').textContent = state.transit ? ((state.transit.kind === 'air' ? 'Flight to ' : 'Crossing to ') + state.transit.label) : (state._protoPrague ? 'Prague (proto)' : ((CITY_DEFS[state.city] || {}).name || state.city)); $('dt-ml').textContent = state._protoPrague ? 'local preview · progress frozen' : ''; } // 150: crossing label replaces the city tag mid-transit
  } else if (idx >= 0 && idx < DISTRICTS.length && idx !== state.districtIdx) {
    state.districtIdx = idx;
    const d = DISTRICTS[idx];
    $('dt-en').textContent = d[1]; $('dt-ml').textContent = ''; // Dec 1: no Malayalam in the UI
    if (state.stage === 'play' && state.account) pushToast('Welcome to ' + d[1] + '!', 'district-welcome', true);
  }
}

/* ---------- camera ---------- */
const _cr = new THREE.Raycaster(), _cd = new THREE.Vector3(), _cr2 = new THREE.Raycaster(), _cd2 = new THREE.Vector3();
const _vR = new THREE.Vector3(), _dR = new THREE.Vector3();
// 153: occlusion must be detected from BOTH directions. A FrontSide triangle only registers when a ray
// approaches its front, so a ray whose ORIGIN sits inside an occluder (vehicle under a canopy proxy, camera
// jammed inside a wall) exits through backfaces and misses entirely - the 149 origin-inside miss. The reverse
// ray approaches the same surfaces from outside and catches them. Returns the distance from `from` to the
// first surface crossing along the segment, or null.
function occSegment(from, dirUnit, far, oc) {
  _cr.set(from, dirUnit); _cr.far = far;
  const h = _cr.intersectObjects(oc, true)[0];
  if (h) return { d: h.distance, fwd: true };
  _cr2.set(_vR.copy(from).addScaledVector(dirUnit, far), _dR.copy(dirUnit).negate()); _cr2.far = far;
  const h2 = _cr2.intersectObjects(oc, true)[0];
  return h2 ? { d: far - h2.distance, fwd: false } : null;
}
// Update 149: driving camera occlusion - local x-ray for the driven vehicle.
// Measured (probe149occ): after mergeStatic, worldData.occluders are ghost meshes / empty group shells -
// sydney keeps its visible building geometry in ~9 merged material buckets, so fading "the blocking mesh"
// would either do nothing (ghost) or fade a whole city-wide bucket (global transparency). De-merging into
// per-cell buckets would raise draw calls against the 79a mobile perf hold. So while the view line to the
// driven vehicle is blocked, the LOCAL player's vehicle + rider render through the blocker instead:
// per-mesh material clones (shared materials untouched, remote players untouched, nothing global),
// restored on unblock / vehicle exit / mode or city change.
const occStash = new Map(); // mesh -> { orig, renderOrder }
function occXrayOn(root) {
  if (!root) return;
  root.traverse(o => {
    if (!o.isMesh || occStash.has(o)) return;
    occStash.set(o, { orig: o.material, renderOrder: o.renderOrder });
    const m = o.material.clone(); m.transparent = true; m.opacity = .85; m.depthTest = false; m.depthWrite = false;
    o.material = m; o.renderOrder = 997;
  });
}
function occRestore() {
  for (const [o, s] of occStash) { o.material.dispose(); o.material = s.orig; o.renderOrder = s.renderOrder; }
  occStash.clear();
}
//248 reusable scratch for optional shoulder checks, never shared with centered camera scratch.
let observationCardRect=null;
const shoulderBase=new THREE.Vector3(),shoulderSide=new THREE.Vector3(),shoulderCandidate=new THREE.Vector3(),shoulderMid={x:0,z:0};
function updateCamera(dt) {
  if (!player || window.__lkFreeCam) return;
  if(camera.zoom!==1){camera.zoom=1;camera.updateProjectionMatrix();}
  //247 remove only the previous optional side offset before the unchanged centered camera update.
  if(cam._sideOffset){camera.position.sub(cam._sideOffset);cam._sideOffset.set(0,0,0);}
  { const tgt = player.moving ? Math.min(1, ((player.vkind && VEH[player.vkind] ? VEH[player.vkind].speed : (keys['shift'] || state.runTouch) ? 8.4 : 5.4)) / 21) : 0; // speed-feel signal: normalized to fastest vehicle so on-foot stays subtle
    cam._spd = (cam._spd || 0) + (tgt - (cam._spd || 0)) * Math.min(1, dt * 3); }
  const vk = player.vkind, big = vk && vk !== 'scooter' && vk !== 'bicycle', dd = cam.dist * (vk === "plane" || vk === "heli" ? 2.1 : big ? 1.3 : 1) * (1 + .18 * (cam._spd || 0)); // pull back slightly with speed
  const swimNow = !vk && worldData.inSwim && worldData.inSwim(player.x, player.z); // 118t // avatar rides .45 lower while swimming; keep the eye with it
  cam.target.lerp(_v.set(player.x, worldData.groundY(player.x, player.z) + (FLYK.has(player.vkind) ? 1.7 : big ? 2.4 : 1.55) + (player.alt || 0) - (swimNow ? .45 : 0), player.z), 1 - Math.exp(-dt * 6));
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  // first person applies on foot only; any vehicle temporarily renders third person and FP resumes on exit
  { // 201b: enclosed-space auto-FP (Prague nave): save the user's fp preference on entry, restore on exit; fires only on transitions, so a manual toggle while inside sticks until the next crossing
    const indoorNow = !vk && !!((worldData.indoors && worldData.indoors(player.x, player.z)) || (worldData.narrowView && worldData.narrowView(player.x, player.z)));
    if (indoorNow !== cam._indoorPrev) {
      if (indoorNow) { cam._fpSaved = cam.fp; cam._pitchSaved = cam.pitch; if (!cam.fp) { cam.fp = true; cam.pitch = worldData.narrowView && worldData.narrowView(player.x,player.z) ? .05 : clamp(cam.pitch - .3, -.85, .85); } } // 201c: settle near eye level on auto-entry, like the manual toggle
      else if (cam._fpSaved !== undefined) { cam.fp = cam._fpSaved; if (cam._pitchSaved !== undefined) cam.pitch = cam._pitchSaved; cam._fpSaved = undefined; cam._pitchSaved = undefined; } // 201c: restore the saved pitch too
      cam._indoorPrev = indoorNow;
      const vb = $('btn-view'); if (vb) { vb.classList.toggle('is-on', cam.fp); vb.setAttribute('aria-pressed', cam.fp ? 'true' : 'false'); } // 201c: keep the View button in sync with auto-FP (Main 11:14)
    }
  }
  const fpMode = cam.fp && !vk;
  if (!fpMode && cam._fpMode && cam.fp && vk && cam.pitch < .3) cam.pitch = .42; // vehicle forced us back to third person: restore a usable framing once
  cam._fpMode = fpMode;
  if (vk && cam.fp && !cam._vehNoted) { cam._vehNoted = true; pushToast('First person pauses while you ride - it resumes when you step off.', null, true); }
  if (!vk) cam._vehNoted = false;
  player.group.visible = !fpMode && !(player.vkind && VEH[player.vkind] && VEH[player.vkind].hide); // respect per-vehicle avatar visibility, same as remote players
  if (fpMode) {
    const fx = Math.sin(cam.yaw) * cp, fy = -sp, fz = Math.cos(cam.yaw) * cp; // same forward the orbit camera looks along
    camera.position.lerp(_v.set(cam.target.x + fx * .18, cam.target.y + .12, cam.target.z + fz * .18), 1 - Math.exp(-dt * 12));
    { // gentle head bob while moving on foot on the ground; envelope eases in/out, frozen airborne or swimming
      const grounded = !(player.alt > .05) && !swimNow;
      const bobT = grounded && player.moving ? (keys['shift'] || state.runTouch ? 1 : .62) : 0;
      cam._bobA = (cam._bobA || 0) + (bobT - (cam._bobA || 0)) * Math.min(1, dt * 4);
      cam._bob = (cam._bob || 0) + dt * 8.5 * cam._bobA;
      camera.position.y += Math.sin(cam._bob * 2) * .045 * cam._bobA;
    }
    camera.lookAt(cam.target.x + fx * 4, cam.target.y + .12 + fy * 4, cam.target.z + fz * 4);
  } else {
    const ox = -Math.sin(cam.yaw) * cp * dd, oz = -Math.cos(cam.yaw) * cp * dd;
    _v.set(cam.target.x + ox, cam.target.y + sp * dd, cam.target.z + oz);
    { // camera collision: pull the camera in along the view line so it never sits inside a building or prop
      const cols = worldData.colliders; if (cols) {
        const tx = cam.target.x, tz = cam.target.z; let f = 1, rf = 1;
        // Footprint sampling is ground-only; riding uses the actual 3D occluder ray below.
        // This avoids pulling an airborne camera toward a building footprint far below it.
        if(!vk)f=cameraFootprintFraction(tx,tz,_v.x,_v.z,!fpMode&&worldData.clothingVenue?worldData.clothingVenue.cameraColliders(player,cols):cols,.25,cam.target.y,_v.y); // true tops: the line clears benches and ponds overhead, buildings still block
        { const oc = worldData.occluders; if (oc && oc.length) { const seg = occSegment(cam.target, _cd.set(_v.x - tx, _v.y - cam.target.y, _v.z - tz).normalize(), dd, oc);
          if (seg && seg.fwd) rf = Math.max(1.1, seg.d - .6) / dd; // 153: pull-in only on a true forward crossing - with the target inside the occluder it would drag the camera inside too
          if (vk && seg && seg.d < dd - .3) { occXrayOn(player.veh); if (player.group.visible) occXrayOn(player.group); cam._occX = .35; } // 149+153: blocked while driving (either ray direction) -> x-ray the local vehicle + rider
        } }
        { const _minD = worldData.camMinDist ? worldData.camMinDist(tx, tz) : 3.4; // 201: per-city interior floor (Prague nave); absent -> 3.4 everywhere, other cities byte-identical
      const occT = (f < 1 || rf < 1) ? 1 - (f = Math.min(Math.max(Math.min(1, _minD / Math.max(dd, _minD)), f), rf)) : 0; cam._occ = (cam._occ || 0) + (occT - (cam._occ || 0)) * Math.min(1, dt * 6); if (occT > 0) _v.set(tx + (_v.x - tx) * f, cam.target.y + (_v.y - cam.target.y) * f + (vk ? 0 : (1 - f) * 1.4), tz + (_v.z - tz) * f); } // smooth the lookAt offset so passing a building edge doesn't snap the view
      } }
    { /* 189+191: terrain sight-line lift (Prague 187, Main 8:49 + 190 response): on a convex slope the
         orbit line can clip the ground and hide the avatar. 189 cleared the line to the TARGET (head
         height) only and under-lifted (a single-pass need applied at the camera end raises a sample at
         t by only t*lift); the shoulder still hid the whole body. 191: the FEET line must clear too
         (a vertical body column is visible when its lowest sight-line clears). Required lift for a
         straight line is exactly max(need/t) over samples; cap it at 3.5u and, if the cap leaves the
         line occluded, pull the camera in along the same direction (composing with the building
         pull-in above) until both lines clear, never closer than ~3.2u. yaw/dist inputs untouched;
         the per-frame recompute eases back out when the slope no longer demands it. Flat cities: both
         lines sit above groundY+.55/+.35 at every sample, never engages (verified on the postcard
         config - byte-identical still). */
      const gyT = worldData.groundY;
      if (gyT) {
        const feetY = gyT(player.x, player.z) + (player.alt || 0) + .2;
        const reqLift = () => {
          let lift = 0;
          for (let s2 = 1; s2 <= 8; s2++) {
            const t2 = s2 / 9, sx = cam.target.x + (_v.x - cam.target.x) * t2, sz = cam.target.z + (_v.z - cam.target.z) * t2;
            const g = gyT(sx, sz);
            const nH = (g + .55 - (cam.target.y + (_v.y - cam.target.y) * t2)) / t2;
            const nF = (g + .35 - (feetY + (_v.y - feetY) * t2)) / t2;
            if (nH > lift) lift = nH; if (nF > lift) lift = nF;
          }
          return lift;
        };
        let lift = reqLift();
        if (lift > 3.5) { // too much sky for a follow cam: pull in along the line instead
          const bx = _v.x - cam.target.x, by = _v.y - cam.target.y, bz = _v.z - cam.target.z;
          const minF = Math.min(.8, 3.2 / Math.max(3.2, Math.hypot(bx, by, bz)));
          let f = .85, done = false;
          for (; f >= minF - .001; f -= .15) {
            _v.set(cam.target.x + bx * f, cam.target.y + by * f, cam.target.z + bz * f);
            lift = reqLift(); if (lift <= 3.5) { done = true; break; }
          }
          if (!done) { _v.set(cam.target.x + bx * minF, cam.target.y + by * minF, cam.target.z + bz * minF); lift = reqLift(); }
        }
        if (lift > 0) _v.y += Math.min(lift, 3.5);
      } }
    cam._occX = Math.max(0, (cam._occX || 0) - dt); if (!cam._occX && occStash.size) occRestore(); // 149
    camera.position.lerp(_v, 1 - Math.exp(-dt * (camera.position.distanceTo(_v) > 6 ? 5 : 8)));
    { // transition clamp: the eased camera can still cut through an occluder mid-move (or leave the
      // vehicle hidden behind one during the transition). Keep the target->camera segment clear every
      // frame: if geometry sits between the look target and the lerped camera, pull the camera to just
      // in front of it. No new camera motion - the accepted pull-in path and easing are unchanged.
      const oc2 = worldData.occluders;
      if (oc2 && oc2.length) {
        _cd2.set(camera.position.x - cam.target.x, camera.position.y - cam.target.y, camera.position.z - cam.target.z);
        const cdist = _cd2.length();
        if (cdist > .5) {
          const seg2 = occSegment(cam.target, _cd2.normalize(), cdist, oc2); // 153: two-way - a lerped camera inside the occluder must clamp too (wall-jam first frame)
          // forward crossing: stay just in front of the surface (never pushed through it, even at close range)
          if (seg2 && seg2.fwd && seg2.d < cdist - .05) { const nf = Math.max(.45, seg2.d - .6);
            camera.position.set(cam.target.x + _cd2.x * nf, cam.target.y + _cd2.y * nf, cam.target.z + _cd2.z * nf); }
        }
      } }
    { // 189: the eased camera itself must stay above the terrain skin mid-move (teleports, city loads, fast drops)
      const gyC = worldData.groundY; if (gyC) { const gm = gyC(camera.position.x, camera.position.z) + .35; if (camera.position.y < gm) camera.position.y = gm; } }
    //614 lower the ordinary on-foot aim; preserve the settled stage aim and vehicle/FP branches.
    { const oc = cam._occ || 0, ahead = oc * 1.2, stageLower=!vk&&state.city!=='kerala'&&onStage(player.x,player.z)?.5:0;cam._stageLower=(cam._stageLower||0)+(stageLower-(cam._stageLower||0))*Math.min(1,dt*6);camera.lookAt(cam.target.x + Math.sin(cam.yaw) * ahead, cam.target.y + (state.city === 'kerala' ? 0 : vk ? 1.1 : .6) - cam._stageLower - oc * 1.0, cam.target.z + Math.cos(cam.yaw) * ahead); }
  }
  { const fovT = (state._protoPrague&&!fpMode&&innerWidth<640?72:55) * (1 + .1 * (cam._spd || 0)); // mild speed FOV stretch, smoothed
    if (Math.abs(camera.fov - fovT) > .02) { camera.fov += (fovT - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); } }
  //623 Keep the on-stage body above its own card when there is clear space below the HUD.
  // Cache the card geometry until its content, action lane or viewport changes. No camera position,
  // yaw, pitch input or distance setting is changed; only the on-stage look direction eases lower.
  {let correction=0;
   if(cam._stageClearWorld!==worldData){cam._stageClearWorld=worldData;cam._stageClearAngle=0;}
   const chip=$('stage-chip');
   if(!fpMode&&!vk&&state.city!=='kerala'&&!state._protoPrague&&state.stage==='play'&&!state.transit&&!state.journey&&onStage(player.x,player.z)&&!worldInputOwned()&&chip?.classList.contains('stage-controls')){
    if(!stageFrameRect){const r=chip.getBoundingClientRect();stageFrameRect={left:r.left,right:r.right,top:r.top,height:r.height};}
    camera.updateMatrixWorld();
    const r=stageFrameRect,base=player.group.position,half=.65;
    const project=(x,y,z)=>stageFramePoint.set(x,y,z).project(camera);
    const foot=project(base.x,base.y,base.z),fy=foot.y,fx=(foot.x+1)*innerWidth/2;
    const headY=project(base.x,base.y+3.2,base.z).y;
    const edgeX=(project(base.x+Math.cos(cam.yaw)*half,base.y+1.6,base.z-Math.sin(cam.yaw)*half).x+1)*innerWidth/2;
    const radius=Math.abs(edgeX-fx)+4;
    if(r.height>0&&fx+radius>r.left&&fx-radius<r.right){
     let hudBottom=0;for(const b of labelControlBounds())if(b.bottom<innerHeight*.4&&b.top>=0)hudBottom=Math.max(hudBottom,b.bottom);
     const tan=Math.tan(camera.fov*Math.PI/360),wanted=1-2*(r.top-12)/innerHeight,headLimit=1-2*(hudBottom+12)/innerHeight;
     const need=Math.atan(wanted*tan)-Math.atan(fy*tan),room=Math.atan(headLimit*tan)-Math.atan(headY*tan);
     correction=Math.max(0,Math.min(need,room,.32));
    }
   }
   cam._stageClearAngle=(cam._stageClearAngle||0)+(correction-(cam._stageClearAngle||0))*Math.min(1,dt*6);
   if(!fpMode&&!vk&&state.city!=='kerala'&&!state._protoPrague&&cam._stageClearAngle>1e-5)camera.rotateX(-cam._stageClearAngle);
  }
  //640 Fit the body between the HUD and portrait observation sheet. The collision-safe
  // position and manual yaw, pitch and distance stay intact; only this rendered view widens.
  {let zoom=1,correction=0;const h=$('discovery-hud'),q=$('discovery-question');
   if(cam._observationWorld!==worldData){cam._observationWorld=worldData;cam._observationZoom=1;cam._observationAngle=0;}
   if(!fpMode&&!vk&&state.stage==='play'&&innerWidth<=640&&innerHeight>innerWidth&&h&&!h.hidden&&q&&!q.hidden&&state.panel==='none'){
    camera.updateMatrixWorld();if(!observationCardRect)observationCardRect=h.getBoundingClientRect();const r=observationCardRect,base=player.group.position;
    const tan=Math.tan(camera.fov*Math.PI/360),foot=stageFramePoint.set(base.x,base.y-.2,base.z).project(camera).y;
    const head=stageFramePoint.set(base.x,base.y+3.2,base.z).project(camera).y;
    let hudBottom=0;for(const b of labelControlBounds())if(b.bottom<innerHeight*.4&&b.top>=0)hudBottom=Math.max(hudBottom,b.bottom);
    const fa=Math.atan(foot*tan),ha=Math.atan(head*tan),bottom=1-2*(r.top-12)/innerHeight,top=1-2*(hudBottom+12)/innerHeight;
    const fit=t=>Math.max(0,Math.atan(bottom*t)-fa)<=Math.atan(top*t)-ha;
    let lo=tan,hi=Math.tan(100*Math.PI/360);
    if(!fit(lo)){for(let i=0;i<12;i++){const mid=(lo+hi)/2;if(fit(mid))hi=mid;else lo=mid;}lo=hi;}
    zoom=tan/lo;correction=Math.max(0,Math.min(Math.atan(bottom*lo)-fa,.6));
   }
   cam._observationZoom=(cam._observationZoom??1)+(zoom-(cam._observationZoom??1))*Math.min(1,dt*8);
   cam._observationAngle=(cam._observationAngle||0)+(correction-(cam._observationAngle||0))*Math.min(1,dt*8);
   if(Math.abs(cam._observationZoom-1)<1e-5)cam._observationZoom=1;
   if(cam._observationAngle<1e-5)cam._observationAngle=0;
   if(!fpMode&&!vk){if(camera.zoom!==cam._observationZoom){camera.zoom=cam._observationZoom;camera.updateProjectionMatrix();}if(cam._observationAngle)camera.rotateX(-cam._observationAngle);}
  }
  { //247 local-preview narrow on-foot shoulder. Centered fallback is the original camera, not a new pull-in.
    const enabled=state._protoPrague&&!fpMode&&!vk&&innerWidth<640;
    cam._sideAmount=enabled?Math.min(1.3,(cam._sideAmount||0)+dt*3):0;
    if(!cam._sideOffset)cam._sideOffset=new THREE.Vector3();
    if(cam._sideAmount){
      const base=shoulderBase.copy(camera.position),side=shoulderSide.set(-Math.cos(cam.yaw)*cam._sideAmount,0,Math.sin(cam.yaw)*cam._sideAmount),candidate=shoulderCandidate.copy(base).add(side);
      const mid=shoulderMid;mid.x=(cam.target.x+candidate.x)/2;mid.z=(cam.target.z+candidate.z)/2;
      const radius=Math.hypot(candidate.x-cam.target.x,candidate.z-cam.target.z)/2+1.6;
      const scan=()=>worldData.colliderScan?worldData.colliderScan(()=>mid,radius):(worldData.colliders||[]);
      let clear=cameraLineClear(cam.target,candidate,scan())&&cameraLineClear(base,candidate,scan());
      for(let i=1;clear&&i<=16;i++){const t=i/16,x=cam.target.x+(candidate.x-cam.target.x)*t,z=cam.target.z+(candidate.z-cam.target.z)*t,y=cam.target.y+(candidate.y-cam.target.y)*t;if(worldData.groundY&&(y<worldData.groundY(x,z)+.35||base.y<worldData.groundY(base.x+side.x*t,base.z+side.z*t)+.35))clear=false;}
      if(clear){camera.position.copy(candidate);cam._sideOffset.copy(side);const oc=cam._occ||0,ahead=oc*1.2;camera.lookAt(cam.target.x+Math.sin(cam.yaw)*ahead+side.x*.5,cam.target.y+1.1-oc,cam.target.z+Math.cos(cam.yaw)*ahead+side.z*.5);}
      else cam._sideAmount=0;
    }
  }
  //478 check the rendered world too: merged buildings can outlive their old occluder proxies.
  if (vk && worldData.group) {
    cam._visibleOccWait = (cam._visibleOccWait || 0) - dt;
    if (cam._visibleOccWorld !== worldData || cam._visibleOccWait <= 0) {
      cam._visibleOccWorld = worldData; cam._visibleOccWait = .15;
      _cd.set(player.x, worldData.groundY(player.x, player.z) + (player.alt || 0) + .8, player.z).sub(camera.position);
      const distance = _cd.length();
      _cr.set(camera.position, _cd.normalize()); _cr.far = Math.max(0, distance - .5);
      worldData.group.updateWorldMatrix(true, true);
      cam._visibleOccBlocked = distance > .5 && _cr.intersectObject(worldData.group, true).some(h => h.object.visible && h.distance < distance - .5);
    }
    if (cam._visibleOccBlocked) { occXrayOn(player.veh); if(player.group.visible)occXrayOn(player.group); cam._occX = .35; }
  } else { cam._visibleOccBlocked = false; cam._visibleOccWorld = null; cam._visibleOccWait = 0; }
  worldData.clothingVenue?.cameraCutaway(camera,player,!fpMode&&!vk,dt);
  sun.position.set(cam.target.x - 68, 64, cam.target.z - 36);
  sun.target.position.copy(cam.target);
}
function recenterView(){
 if(!player||state.stage!=='play')return;
 state._resetInput?.();cam._clueView=null;cam.yaw=player.dir;
 if(!$('mmenu').hidden)$('btn-menu').click();
 pushToast('View centered behind your facing direction.','camera');
}
function toggleFP() {
  cam._clueView=null;
  cam.fp = !cam.fp;
  if (cam.fp) cam.pitch = worldData.narrowView && worldData.narrowView(player.x,player.z) ? .05 : clamp(cam.pitch - .3, -.85, .85); // settle near eye level when entering first person
  else cam.pitch = cam.pitch < .3 ? .42 : clamp(cam.pitch, .12, 1.1); // hand the orbit camera a usable framing, not an FP pitch
  const b = $('btn-view'); if (b) { b.classList.toggle('is-on', cam.fp); b.setAttribute('aria-pressed', cam.fp ? 'true' : 'false'); }
}

/* ---------- remotes anim ---------- */
const splashes = []; let splashT = 0;
function splashStep(dt, x, z, on) {
  splashT -= dt;
  if (on && splashT <= 0 && splashes.length < 12) {
    splashT = .45;
    const m = new THREE.Mesh(new THREE.RingGeometry(.35, .5, 20), new THREE.MeshBasicMaterial({ color: '#e8fbff', transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, worldData.groundY() + .06, z); m.userData.age = 0; scene.add(m); splashes.push(m);
  }
  for (let i = splashes.length - 1; i >= 0; i--) {
    const m = splashes[i]; m.userData.age += dt; const k = m.userData.age / .9;
    m.scale.setScalar(1 + k * 3); m.material.opacity = Math.max(0, .8 * (1 - k));
    if (k >= 1) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); splashes.splice(i, 1); }
  }
}
function updateRemotes(dt) {
  if(worldSnapshotStale)return;
  for (const R of remotes.values()) {
    const g = R.group;
    const dx = R.tx - g.position.x, dz = R.tz - g.position.z;
    const dist = Math.hypot(dx, dz);
    const moving = dist > .05;
    const k = R.vkind ? 3 : 7;
    if (dist > (R.vkind ? 30 : 12)) { g.position.set(R.tx, worldData.groundY(R.tx, R.tz), R.tz); }
    else { g.position.x += dx * Math.min(1, dt * k); g.position.z += dz * Math.min(1, dt * k); }
    g.position.y = worldData.groundY(g.position.x, g.position.z) - (!R.vkind && worldData.inSwim && worldData.inSwim(g.position.x, g.position.z) ? .45 : 0); //406 sample terrain and swim state at the interpolated body, not its future network target
    let d = R.dir - g.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    g.rotation.y += d * Math.min(1, dt * 8);
    { const sw = !R.vkind && worldData.inSwim && worldData.inSwim(g.position.x, g.position.z); if(g.visible)animateAvatar(g, dt, moving && !R.vkind, R.run && !R.vkind ? 1.6 : 1, sw, R.vkind || worldSnapshotStale ? null : R.emote); } // 118t: remote swimmers in the sea band too
    syncVehicle(R);
  }
}

/* ---------- labels ---------- */
//333 Labels keep their avatar anchors, but use bounded screen lanes instead of overprinting.
function placeNameTag(tag,x,y,z,occupied){
 tag.screen=null;_v.set(x,y,z).project(camera);
 if(_v.z>1||_v.z< -1||Math.abs(_v.x)>1.1||Math.abs(_v.y)>1.1){tag.el.style.display='none';return;}
 const text=tag.el.textContent,measureKey=text+'|'+innerWidth;
 if(tag._nameMeasure!==measureKey){
  tag.el.style.display='block';tag.el.style.visibility='hidden';tag.el.style.maxWidth=Math.min(240,innerWidth-16)+'px';
  tag.width=tag.el.offsetWidth;tag.height=tag.el.offsetHeight;tag._nameMeasure=measureKey;tag.el.style.visibility='';
 }
 const anchorX=(_v.x*.5+.5)*innerWidth,anchorY=(-_v.y*.5+.5)*innerHeight;
 const px=Math.max(8+tag.width/2,Math.min(innerWidth-8-tag.width/2,anchorX));
 if(Math.abs(px-anchorX)>48){tag.el.style.display='none';return;}
 for(const rise of[0,tag.height+6,(tag.height+6)*2]){
  const py=anchorY-rise,r={left:px-tag.width/2,right:px+tag.width/2,top:py-tag.height,bottom:py};
  if(r.top<8||r.bottom>innerHeight-8||occupied.some(q=>r.left<q.right+6&&r.right>q.left-6&&r.top<q.bottom+6&&r.bottom>q.top-6))continue;
  tag.screen=r;occupied.push(r);tag.el.style.display='block';tag.el.style.left=px+'px';tag.el.style.top=py+'px';return;
 }
 tag.el.style.display='none';
}
// Shared layout cache for control lanes. Label DOM writes do not invalidate it.
let labelBoundsCache=null,labelBoundsObserver=null,labelBoundsResize=null,labelBoundsNodes=[];
function labelControlBounds(){
 const selector='#ride-bar>button,.lk-hud,.lk-goal,#landmark-hint,#map-marker',nodes=[...document.querySelectorAll(selector)];
 if(!labelBoundsObserver){labelBoundsObserver=new MutationObserver(()=>{labelBoundsCache=null;});labelBoundsResize=new ResizeObserver(()=>{labelBoundsCache=null;});labelBoundsObserver.observe(document.body,{attributes:true,attributeFilter:['class','style']});addEventListener('resize',()=>{labelBoundsCache=null;});addEventListener('scroll',()=>{labelBoundsCache=null;},true);}
 if(nodes.length!==labelBoundsNodes.length||nodes.some((n,i)=>n!==labelBoundsNodes[i])){labelBoundsObserver.disconnect();labelBoundsResize.disconnect();labelBoundsObserver.observe(document.body,{attributes:true,attributeFilter:['class','style']});for(const ancestor of document.querySelectorAll('#play,#ride-bar'))labelBoundsObserver.observe(ancestor,{attributes:true});for(const node of nodes){labelBoundsObserver.observe(node,{attributes:true,childList:true,subtree:true,characterData:true});labelBoundsResize.observe(node);}labelBoundsNodes=nodes;labelBoundsCache=null;}
 if(labelBoundsObserver.takeRecords().length)labelBoundsCache=null;
 if(labelBoundsCache)return labelBoundsCache;
 const bounds=[];for(const el of nodes){if(el.hidden)continue;const style=getComputedStyle(el);if(style.display==='none'||style.visibility==='hidden')continue;const r=el.getBoundingClientRect();if(r.width&&r.height)bounds.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom});}
 return labelBoundsCache=bounds;
}
function updateLabels() {
  camera.updateMatrixWorld();
  const occupied=[];
  for(const id of ['world-connection','stage-chip','taxi-status','football-practice','drive-practice','outing-handoff']){
    const el=$(id);if(!el||el.hidden)continue;const style=getComputedStyle(el);if(style.display==='none'||style.visibility==='hidden')continue;
    const r=el.getBoundingClientRect();if(r.width&&r.height)occupied.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom});
  }
  occupied.push(...labelControlBounds());
  if(player?.nameTag){const fpNow=cam.fp&&!player.vkind;if(fpNow){player.nameTag.screen=null;player.nameTag.el.style.display='none';}else{const swm=!player.vkind&&worldData.inSwim&&worldData.inSwim(player.x,player.z);placeNameTag(player.nameTag,swm?player.x+Math.sin(player.dir)*.8:player.x,player.group.position.y+(swm?1.7:3.25),swm?player.z+Math.cos(player.dir)*.8:player.z,occupied);}}
  const ordered=[...remotes.entries()].sort((a,b)=>{const d=r=>r.group.position.distanceToSquared(camera.position);return d(a[1])-d(b[1])||String(a[0]).localeCompare(String(b[0]));});
  for(const[,R]of ordered){const sw=!R.vkind&&worldData.inSwim&&worldData.inSwim(R.group.position.x,R.group.position.z);placeNameTag(R.tag,sw?R.group.position.x+Math.sin(R.dir)*.8:R.group.position.x,R.group.position.y+(sw?1.7:3.25),sw?R.group.position.z+Math.cos(R.dir)*.8:R.group.position.z,occupied);}
  // pickup labels: only the 3 nearest within 28 units, and never clipped at the screen edge (they used to pile up and overflow on phones)
  const near = [];
  for (const p of pickups) {
    if (!p.alive) { continue; }
    const dx = p.x - camera.position.x, dz = p.z - camera.position.z, d2 = dx * dx + dz * dz;
    const pdx = player ? p.x - player.x : 99, pdz = player ? p.z - player.z : 99;
    if (d2 > 784 || pdx * pdx + pdz * pdz < 30.25) p.label.el.style.display = 'none'; else near.push([d2, p]);
  }
  near.sort((a, b) => a[0] - b[0]);
  let shown=0;for(const [,p] of near){if(shown<3){placeLabel(p.label,p.x,p.model.position.y+1.05,p.z,.82,occupied);if(p.label.screen)shown++;}else p.label.el.style.display='none';}
}

/* ---------- stage: perform + watch ---------- */
const onStage = (x, z) => { const s = worldData.stage; return !!(s && Math.abs(x - s.x) < s.w / 2 && Math.abs(z - s.z) < s.d / 2); };
const stageSpots = new Map(); // remoteId -> spotlight cone
let mySpot = null;
function makeSpot() {
  const m = new THREE.Mesh(new THREE.ConeGeometry(2.2, 9, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: .16, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = Math.PI; // wide end down
  return m;
}
function stageChipEl() {
  let el = document.getElementById('stage-chip');
  if (!el) {
    el = document.createElement('div'); el.id = 'stage-chip';
    el.style.display = 'none';
    document.body.appendChild(el);
  }
  return el;
}
let stageT = 0, stageDanceChoice='dance', stageFrameRect=null;
const stageFramePoint=new THREE.Vector3();
addEventListener('resize',()=>{stageFrameRect=null;observationCardRect=null;});
function clearStageEffects() {
  for(const m of stageSpots.values()){scene.remove(m);m.geometry.dispose();m.material.dispose();}stageSpots.clear();
  if(mySpot){scene.remove(mySpot);mySpot.geometry.dispose();mySpot.material.dispose();mySpot=null;}
}
function stageTick(dt) {
  const wb = worldData && worldData.stage && worldData.stage.beams;
  if (wb) { const t = performance.now() / 1000; for (let i = 0; i < wb.length; i++) { wb[i].rotation.x = .55 + Math.cos(t * .45 + i * 1.7) * .22; wb[i].rotation.z = Math.sin(t * .6 + i * 2.1) * .5; } }
  if (performance.now() - liveShowT > 15000) { liveShowT = performance.now(); pollLiveShow(); }
  stageT -= dt; if (stageT > 0) return; stageT = .3;
  if(player){
  if (myEmote && ((myEmote !== 'sit' && performance.now() - myEmoteAt > (myEmote === 'jump' ? 3500 : DANCES.includes(myEmote) ? 8000 : 4000)) || player.moving || player.vkind)) { myEmote = null; }
  syncLocalEmoteTag();
  if (myEmote !== state._emoBtn) { state._emoBtn = myEmote; document.querySelectorAll('[data-emote]').forEach(b => b.classList.toggle('lk-on', b.dataset.emote === myEmote)); const sb2 = $('btn-sit'); if (sb2) sb2.classList.toggle('is-on', myEmote === 'sit'); }
  }
  const chip = stageChipEl();
  if (!worldData.stage || !player) { clearStageEffects();chip.style.display = 'none'; return; }
  for(const [id,m] of stageSpots)if(!remotes.has(id)){scene.remove(m);m.geometry.dispose();m.material.dispose();stageSpots.delete(id);}
  { // group dancing: count nearby players doing the same move; they already share one beat clock
    let n = 0; if (!worldSnapshotStale && myEmote && DANCES.includes(myEmote)) { n = 1; for (const R of remotes.values()) if (R.emote === myEmote && !R.vkind && Math.hypot(R.group.position.x - player.x, R.group.position.z - player.z) < 12) n++; }
    if (n !== state._crew) { if (n > 1) pushToast('In sync with ' + (n - 1) + ' other dancer' + (n > 2 ? 's' : '') + '.', 'dance', true); state._crew = n; }
  }
  const mePerforming = onStage(player.x, player.z) && DANCES.includes(myEmote);
  const performers = [];
  for (const [id, R] of remotes) {
    const perf = !worldSnapshotStale && !R.vkind && onStage(R.group.position.x, R.group.position.z) && DANCES.includes(R.emote);
    if (perf) performers.push(R);
    if (perf && !stageSpots.has(id)) { const m = makeSpot(); scene.add(m); stageSpots.set(id, m); }
    if (!perf && stageSpots.has(id)) { scene.remove(stageSpots.get(id)); stageSpots.get(id).geometry.dispose(); stageSpots.get(id).material.dispose(); stageSpots.delete(id); }
  }
  for (const [id, R] of remotes) { const m = stageSpots.get(id); if (m) m.position.set(R.group.position.x, R.group.position.y + 5.6, R.group.position.z); }
  if (mePerforming && !mySpot) { mySpot = makeSpot(); scene.add(mySpot); }
  if (!mePerforming && mySpot) { scene.remove(mySpot); mySpot.geometry.dispose(); mySpot.material.dispose(); mySpot = null; }
  if (mySpot) mySpot.position.set(player.x, player.group.position.y + 5.6, player.z);
  const s = worldData.stage;
  const nearStage = Math.hypot(player.x - s.x, player.z - s.z) < 34;
  const groups=worldSnapshotStale?[]:stageGroups(remotes.values(),s),canDance=onStage(player.x,player.z)&&!player.vkind;
  const joinGroup=canDance?groups.find(g=>g.move!==myEmote):null;
  let text='',moves=[];
  if (mePerforming) {
    let watching = 0;
    for (const R of remotes.values()) if (!onStage(R.group.position.x, R.group.position.z) && Math.hypot(R.group.position.x - s.x, R.group.position.z - s.z) < 30) watching++;
    const matching=groups.find(g=>g.move===myEmote)?.count||0;
    text=worldSnapshotStale?danceName(myEmote)+' · nearby updates paused':danceName(myEmote)+' · '+(matching+1)+' dancing · '+watching+' nearby';moves=['stop'];
  } else if (!worldSnapshotStale && performers.length && nearStage && !onStage(player.x,player.z)) {
    text=performers.map(R=>R.name||'A nearby player').join(', ')+' is performing';moves=['clap'];
  } else if (nearStage && onStage(player.x, player.z) && !player.vkind) {
    text=(liveShow?liveShow.title+' is on - ':'')+'You are on stage'+(worldSnapshotStale?' · nearby updates paused':'');moves=['start'];
  } else if (nearStage && liveShow) {
    text=liveShow.title+' is on - hosted by '+liveShow.host.name;
  }
  // Keep the same buttons across periodic ticks so a held pointer does not lose its target.
  const key=JSON.stringify([text,moves,canDance,joinGroup,worldSnapshotStale,state._cityGen]);const chipWorld=worldData;
  if(chip.dataset.content!==key){
    stageFrameRect=null;chip.dataset.content=key;chip.replaceChildren();chip.classList.toggle('stage-controls',canDance);chip.classList.toggle('stage-has-group',!!joinGroup);const label=document.createElement('span');label.className='stage-status';label.textContent=text;chip.append(label);
    if(canDance){
      const view=document.createElement('button');view.type='button';view.className='stage-view';view.textContent='Frame stage';view.setAttribute('aria-label','Frame the performer from the audience side. Drag to adjust afterward.');view.onclick=()=>{if(worldData!==chipWorld||!player||player.vkind||state.stage!=='play'||state.transit||state.journey||!onStage(player.x,player.z)||worldInputOwned())return;state._resetInput?.();if(cam.fp)toggleFP();cam.yaw=Math.PI;cam.pitch=.3;cam.dist=10;};chip.append(view);
      const select=document.createElement('select');select.setAttribute('aria-label','Stage dance style');select.id='stage-dance-style';
      for(const move of STAGE_DANCES){const o=document.createElement('option');o.value=move;o.textContent=danceName(move);select.append(o);}select.value=stageDanceChoice;select.onchange=()=>{stageDanceChoice=select.value;};chip.append(select);
      if(mePerforming){const change=document.createElement('button');change.textContent='Change';change.className='stage-change';change.type='button';change.onclick=()=>{if(worldData===chipWorld&&state.stage==='play'&&!state.transit&&!state.journey&&!player.vkind&&onStage(player.x,player.z)&&stageDanceChoice!==myEmote)sendEmote(stageDanceChoice);};chip.append(change);}
      if(joinGroup){const join=document.createElement('button');join.type='button';join.textContent='Join '+danceName(joinGroup.move)+' ('+joinGroup.count+')';join.dataset.stageMove='join';join.onclick=()=>{if(worldSnapshotStale||worldData!==chipWorld||state.stage!=='play'||state.transit||state.journey||player.vkind||!onStage(player.x,player.z))return;const fresh=stageGroups(remotes.values(),worldData.stage).find(g=>g.move===joinGroup.move);if(!fresh){pushToast('That dance ended. Choose a move or wait for the next one.','stage');return;}stageDanceChoice=fresh.move;if(myEmote!==fresh.move)sendEmote(fresh.move);};chip.append(join);}
      const note=document.createElement('small');note.className='stage-note';note.id='stage-timing-note';note.textContent=worldSnapshotStale?'8s moves · nearby updates paused':'8s moves · shared beat · updates may lag';chip.append(note);select.setAttribute('aria-describedby','stage-timing-note');
    }
    for(const move of moves){const b=document.createElement('button');b.type='button';b.dataset.stageMove=move;b.className='stage-primary';b.textContent=move==='stop'?'Stop':move==='clap'?'Clap':move==='start'?'Start dance':danceName(move);
      b.onclick=()=>{if(worldData!==chipWorld||state.stage!=='play'||state.transit||state.journey||!player||!worldData.stage)return;
        if(move==='clap'){if(!onStage(player.x,player.z)&&Math.hypot(player.x-worldData.stage.x,player.z-worldData.stage.z)<34)sendEmote('clap');}
        else if(onStage(player.x,player.z)&&!player.vkind){if(move==='stop'){if(DANCES.includes(myEmote))sendEmote(myEmote);}else sendEmote(move==='start'?stageDanceChoice:move);}
      };chip.append(b);
    }
  }
  chip.style.display=text?(canDance?'grid':'flex'):'none';
}
let liveShow = null, liveShowT = 0;
let liveShowSeq=0,liveShowPending=false;
async function pollLiveShow() {
  if(liveShowPending)return;
  const seq=++liveShowSeq,city=state.city,gen=state._cityGen;
  if (state.stage !== 'play' || state.transit || state._protoPrague) { liveShow = null; return; }
  liveShowPending=true;
  try { const d = await boundedRead('/events?city=' + encodeURIComponent(city || 'kerala')); if(seq!==liveShowSeq||city!==state.city||gen!==state._cityGen||state.transit||state._protoPrague)return;liveShow = d.stage ? (d.events.find(e => e.status === 'live') || null) : null; } catch { if(seq===liveShowSeq&&city===state.city&&gen===state._cityGen)liveShow = null; }finally{liveShowPending=false;}
}

let drivePractice=null;function drivePracticeTick(dt){if(!drivePractice)drivePractice=createDrivePractice({onMap:()=>setPanel('localmap'),getWorld:()=>worldData,getPlayer:()=>player,isPlaying:()=>state.stage==='play'&&!state.transit&&!state.journey&&!state.taxi&&!state._protoPrague,blocked:taxiBlockedAt,segmentClear:taxiClearLine,scene:()=>scene});drivePractice.tick(dt);}
const clothingAction=document.createElement('button');clothingAction.id='btn-venue-look';clothingAction.type='button';clothingAction.className='lk-ridebtn';clothingAction.textContent='Try styles';clothingAction.hidden=true;clothingAction.setAttribute('aria-label','Try free clothing at the Style Pavilion');$('ride-bar').append(clothingAction);
function nearClothingVenue(){const q=worldData?.clothingVenue;return q&&player&&state.stage==='play'&&!state.transit&&!state.journey&&!state.taxi&&!state._protoPrague&&!player.vkind&&(player.alt||0)<.3&&Math.hypot(player.x-q.x,player.z-q.z)<5;}
clothingAction.onclick=()=>{if(nearClothingVenue()&&!worldInputOwned()){setPanel('look');outing.record('fitting');}};
function clothingVenueTick(){clothingAction.hidden=!nearClothingVenue()||worldInputOwned();}
let football=null;function footballTick(dt){if(!football)football=createFootball({getWorld:()=>worldData,getPlayer:()=>player,getCity:()=>state.city,isPlaying:()=>state.stage==='play'&&!state.transit&&!state.journey&&!state._protoPrague,scene:()=>scene,onGoal:field=>footballVisit.recordGoal(field),onMessage:t=>pushToast(t,'football')});football.tick(dt);}

/* ---------- main loop ---------- */
let lastT = 0,discoveryCollectionView=false;
const discovery=createDiscovery({onLook:target=>{
 if(!player||player.vkind||state.stage!=='play'||state.panel!=='none'||state.transit||state.journey||!Number.isFinite(target.x)||!Number.isFinite(target.y)||!Number.isFinite(target.z))return;
 const dx=target.x-player.x,dz=target.z-player.z;if(Math.hypot(dx,dz)<.1)return;
 const prior={fp:cam.fp,yaw:cam.yaw,pitch:cam.pitch},w=worldData,p=player,anchor={x:p.x,z:p.z},token={};
 state._resetInput?.();if(!cam.fp)toggleFP();cam.yaw=Math.atan2(dx,dz);
 const eyeY=worldData.groundY(player.x,player.z)+1.67+(player.alt||0);cam.pitch=clamp(-Math.atan2(target.y-eyeY,Math.hypot(dx,dz)),-1.25,1.25);cam._clueView=token;
 const available=()=>cam._clueView===token&&worldData===w&&player===p&&cam.fp&&!player.vkind&&state.stage==='play'&&!state.transit&&!state.journey&&!state.taxi&&Math.hypot(player.x-anchor.x,player.z-anchor.z)<.15;
 pushToast('Clue view. Drag to adjust. Back to question restores your previous view.','camera');
 return {available,restore:()=>{if(!available())return false;state._resetInput?.();if(cam.fp!==prior.fp)toggleFP();cam.yaw=prior.yaw;cam.pitch=prior.pitch;cam._clueView=null;return true;}};
},onInspect:()=>state._resetInput?.(),getViewYaw:()=>cam.yaw,getPlayer:()=>player,getWorld:()=>worldData,getCity:()=>state._protoPrague?'prague':state.city,onMap:()=>setPanel('localmap'),onReveal:(seen,finished,trail)=>{
 if(seen.length)outing.record('story');
 localMap.clearCompletedDiscovery();
 discoveryCollectionView=false;appendDiscoveryCollection(false);
 $('discovery-trail-name').textContent=discovery.city==='cairo'?"THE PAPER-MAKER'S ENVELOPE":discovery.city==='london'?"THE TIMEKEEPER'S LETTER":discovery.city==='paris'?"THE GARDENER'S SKETCHBOOK":discovery.city==='tokyo'?"THE LANTERN-MAKER'S PAPER LIGHT":discovery.city==='sydney'?"THE STAGEHAND'S PAPER BOAT":"BRIDGE KEEPER'S TRAIL";const body=$('discovery-stories');body.replaceChildren();for(const [i,item] of trail.entries()){const card=document.createElement('section'),h=document.createElement('h3'),p=document.createElement('p');h.textContent=(item.found?'Found · ':item.current?'Next · ':'Locked · ')+item.title;p.textContent=item.found?seen[i].story:item.current?item.clue:'Find the earlier fragment to reveal this story.';card.className='discovery-journal-card';card.append(h,p);if(item.found){const note=document.createElement('p');note.className='discovery-observation';note.textContent='You noticed: '+seen[i].observation;card.append(note);}body.append(card);}if(finished){const ending=document.createElement('section'),h=document.createElement('h3'),p=document.createElement('p');ending.className='discovery-journal-card discovery-ending';h.textContent=discovery.city==='cairo'?"The paper-maker's last fold":discovery.city==='london'?"The timekeeper's last line":discovery.city==='paris'?"The gardener's last page":discovery.city==='tokyo'?"The lantern-maker's last note":discovery.city==='sydney'?"The stagehand's last note":"The keeper's last note";p.textContent=discovery.ending;ending.append(h,p);body.append(ending);}
 $('discovery-summary').textContent=finished?'Complete: all three fragments found. Session only; no points or stamps.':seen.length+' / 3 fragments found. Continue shows a direct bearing, not a walking route. Session only; refresh clears this trail. No points or stamps.';$('discovery-continue').textContent=finished?'Back to the world':'Continue trail · show next bearing';setPanel('discovery');$('panel-discovery').scrollTop=0;$('discovery-continue').focus({preventScroll:true});
}});
new ResizeObserver(()=>{observationCardRect=null;}).observe($('discovery-hud'));
// One browser-session collection across the five existing public-world walks. No storage or rewards.
function appendDiscoveryCollection(archive){
 let box=$('discovery-collection');if(!box){box=document.createElement('section');box.id='discovery-collection';}box.replaceChildren();box.classList.toggle('is-trail-entry',!archive);
 // Keep the next walk action above the full journal; the collection page keeps its own layout.
 if(archive){$('discovery-summary').after(box);$('discovery-stories').after($('discovery-continue'));}else{$('discovery-summary').after($('discovery-continue'));$('discovery-continue').after(box);}
 const entries=discovery.collection,total=entries.reduce((n,q)=>n+q.seen.length,0),complete=entries.filter(q=>q.finished).length;
 const h=document.createElement('h3'),note=document.createElement('p');h.textContent=total===15?'World collection complete · 15 / 15':'World collection · '+total+' / 15 fragments';note.textContent=complete+' / 5 city walks complete. Fictional game observations. This page session only; refresh clears all. No points or stamps.';box.append(h,note);
 if(!archive){box.replaceChildren();const open=document.createElement('button');open.className='lk-btn';open.type='button';open.textContent='Read world collection · '+total+' / 15';open.onclick=openDiscoveryCollection;box.append(open);return;}
 // Resume only the city already loaded. Choosing a walk never travels or resets earlier finds.
 const here=entries.find(item=>item.city===(state._protoPrague?'prague':state.city));
 if(here&&!here.finished&&discovery.available){const city=here.city,w=worldData,walk=document.createElement('button'),ready=()=>state.stage==='play'&&state.city===city&&worldData===w&&!state.transit&&!state.journey&&!state.taxi&&player&&!player.vkind&&(player.alt||0)<.3&&!w.inPool?.(player.x,player.z)&&!w.inWater?.(player.x,player.z);
  walk.type='button';walk.className='lk-btn collection-walk';walk.id='collection-walk-'+city;walk.textContent=(here.seen.length?'Continue ':'Start ')+here.name+' walk · show bearing';walk.disabled=!ready();walk.onclick=()=>{if(state.panel!=='discovery'||!discoveryCollectionView||!ready()||!discovery.available)return;if(discovery.start()){const next=discovery.mapStops.find(q=>q.current);if(next)localMap.chooseTarget(city,next);setPanel('none');}};box.append(walk);
  if(walk.disabled){const help=document.createElement('p');help.textContent='Finish your ride and step onto dry ground to start this walk.';box.append(help);}
 }
 for(const item of entries){const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=item.name+' · '+item.seen.length+' / 3'+(item.finished?' · Complete':'')+(item.city===here?.city?' · Here':'');details.append(summary);
 const status=document.createElement('p');status.textContent=item.seen.length?item.finished?'All three observations found.': 'Paused after '+item.seen.length+' finds. Return to this city and open its walk to continue.':'No finds yet. Use Travel to visit this city, then Explore to open its walk.';details.append(status);
 for(const find of item.seen){const title=document.createElement('h4'),story=document.createElement('p'),obs=document.createElement('p');title.textContent=find.title;story.textContent=find.story;obs.textContent='You noticed: '+find.observation;details.append(title,story,obs);}box.append(details);}
 if(archive){const travel=document.createElement('button');travel.className='lk-btn';travel.textContent='Choose a city in Travel';travel.onclick=()=>setPanel('travel');box.append(travel);}
}
function openDiscoveryCollection(){discoveryCollectionView=true;$('discovery-trail-name').textContent='WORLD DISCOVERY COLLECTION';$('discovery-summary').textContent='Five existing city walks, one collection. Pause and return between cities without losing finds on this page.';$('discovery-stories').replaceChildren();appendDiscoveryCollection(true);$('discovery-continue').textContent='Back to the world';if(state.panel!=='discovery')setPanel('discovery');$('panel-discovery').scrollTop=0;}
const collectionButton=document.createElement('button');collectionButton.className='lk-btn';collectionButton.id='explore-collection';collectionButton.textContent='World discovery collection';collectionButton.onclick=openDiscoveryCollection;$('explore-discovery').after(collectionButton);
const localMap = createLocalMap({getVehiclesPaused:()=>worldSnapshotStale,getVehicles:()=>parked.filter(p=>player?.pk!==p&&(!worldSnapshotStale||p.localDrop)&&!parkedBusy(p)).map(p=>({x:p.bx,z:p.bz,name:(p.leftHere?'Parked here: ':'Free vehicle bay: ')+VEH[p.kind].label.replace(/ \(.*$/,''),vehicle:true,leftHere:!!p.leftHere,vehicleId:p.id,r:4.6})),getTaxiCab:()=>{const t=state.taxi;return t?.car&&['arrive','wait'].includes(t.phase)?{x:t.car.position.x,z:t.car.position.z,heading:t.car.rotation.y,waiting:t.phase==='wait'}:null;},getTaxiDestination:()=>['drive','stopped'].includes(state.taxi?.phase)&&state.taxi.drop?{target:state.taxi.target,drop:state.taxi.drop,name:state.taxi.target.taxiLabel||state.taxi.target.name,stopped:state.taxi.phase==='stopped'}:null,getPractice:()=>drivePractice?.snapshot, getTaxiRoute:()=>['drive','stopped'].includes(state.taxi?.phase)&&state.taxi.route?.length?[[player.x,player.z],...state.taxi.route.map(q=>[q[0],q[1]])]:null, getTaxiPickup:()=>state.taxi&&['arrive','wait'].includes(state.taxi.phase)?state.taxi.bay:null, getDiscovery:()=>discovery.mapStops,  getLandmarkName: () => state._protoPrague ? null : LANDMARK_NAMES[state.city], getWorld: () => worldData, getPlayer: () => player, getCityName: () => state._protoPrague ? 'Prague (proto)' : state.city === 'kerala' ? 'Kerala' : (CITY_DEFS[state.city] || {}).name || 'City', onChoose: () => setPanel('none'),onTaxi:target=>{if(state.journey||state.transit||state.taxi||!player||(player.alt||0)>.3||player.vkind==='boat'||worldData.inPool?.(player.x,player.z)){pushToast('Step onto dry ground and finish your current ride first.','taxi');return;}const stop=taxiPlaces().find(p=>p.x===target.x&&p.z===target.z);if(!stop)return;startTaxi(stop);if(state.taxi)setPanel('none');} });
const outing=createOuting({canHandoff:()=>!worldInputOwned()&&!DANCES.includes(myEmote),getCity:()=>state._protoPrague?'prague':state.city,getWorld:()=>worldData,isReady:()=>!!player&&state.stage==='play'&&!state.transit&&!state.journey&&!state.taxi&&!player.vkind&&(player.alt||0)<.3&&!worldData?.inPool?.(player.x,player.z)&&!worldData?.inWater?.(player.x,player.z),onNavigate:q=>q?localMap.chooseTarget(state.city,q):localMap.chooseStage(state.city),onDiscovery:()=>{if(discovery.start())setPanel('none');},onMessage:t=>{if(state.panel==='none')pushToast(t,'outing',true);},hasStory:()=>discovery.collection.some(q=>q.city==='sydney'&&q.seen.length>0)});
const footballVisit=createFootballVisit({getPractice:f=>({near:!!f&&!!football?.canStart(f),active:!!football?.isPractice(f)}),onPractice:f=>{if(!football?.canStart(f))return;if(football.isPractice(f)||football.startPractice(f))setPanel('none');},getCity:()=>state.city,getWorld:()=>worldData,getPlayer:()=>player,isReady:()=>!!player&&state.stage==='play'&&!state.transit&&!state.journey&&!state.taxi&&!player.vkind&&(player.alt||0)<.3&&!worldData?.inPool?.(player.x,player.z)&&!worldData?.inWater?.(player.x,player.z),onNavigate:q=>localMap.chooseTarget(state.city,q)});
let localMapLast = 0;
/* 151b: perf qualification overlay - open any city with ?perf=1 and it shows live fps + renderer load,
   so an actual-phone visit produces numbers for the 79a/runtime qualification hold (no test campaign needed). */
let perfEl = null, perfAcc = 0, perfN = 0, perfLast = 0;
if (typeof location !== 'undefined' && /[?&]perf=1/.test(location.search)) {
  perfEl = document.createElement('div');
  perfEl.style.cssText = 'position:absolute;top:44px;left:8px;z-index:40;background:rgba(11,51,44,.9);color:#f4eed6;font:12px/1.5 monospace;padding:6px 10px;border-radius:8px;pointer-events:none;white-space:pre';
  document.body.appendChild(perfEl);
}
let aqAcc = 0, aqN = 0, aqLast = 0, aqSlow = 0;
function autoQuality(t) { /* auto quality: if 3 straight 2s windows run under 30fps, lower the render scale one step (never below 1, never raised again this session, so it cannot flip-flop). Only on the 'auto' setting. */
  if (document.hidden || state.transit) { aqLast = 0; return; }
  if (!aqLast) { aqLast = t; return; }
  aqAcc += t - aqLast; aqLast = t; aqN++;
  if (aqAcc < 2000) return;
  const fps = aqN / aqAcc * 1000; aqAcc = 0; aqN = 0;
  if (prefGet('quality', 'auto') !== 'auto') { aqSlow = 0; return; }
  aqSlow = fps < 30 ? aqSlow + 1 : 0;
  if (aqSlow >= 3) { aqSlow = 0; const cur = renderer.getPixelRatio(); if (cur > 1.01) { state._autoCap = Math.max(1, +(cur - .25).toFixed(2)); sizeRenderer(); } }
}
function perfTick(t) {
  autoQuality(t);
  if (!perfEl) return;
  perfAcc += t - (perfLast || t); perfLast = t; perfN++;
  if (perfAcc >= 500) { const fps = Math.round(perfN / perfAcc * 1000), ri = renderer.info.render;
    perfEl.textContent = fps + ' fps · ' + ri.calls + ' draws · ' + (ri.triangles / 1000).toFixed(0) + 'k tris · ' + (state.transit ? 'transit' : state.city || '-');
    perfAcc = 0; perfN = 0; }
}
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(.05, (t - lastT) / 1000 || .016); lastT = t;
  if(state.graphicsDown||renderer.getContext().isContextLost())return;
  perfTick(t);
  { const n = Math.min(3, Math.ceil(dt / .02)), h = dt / n; for (let i = 0; i < n; i++) updatePlayer(h); } /* slow frames (under 50fps) are split into equal sub-steps of at most 20ms, so a hitch cannot make a vehicle tunnel or turn differently than at full speed; 60fps+ frames stay a single step (no judder) */
  updateCamera(dt);
  updateRemotes(dt);
  updateBalls(dt); // 118v
  updateWaves(dt); // 118x
  if (t - localMapLast > 250) { localMap.tick(state.city, cam.yaw);discovery.tick();outing.render();if(state.panel==='explore'){drawExploreMap($('explore-map-preview'),worldData,player);outing.render();footballVisit.render();} localMapLast = t; }
  { const lh = $('landmark-hint'), nm = (state.transit || state._protoPrague) ? null : LANDMARK_NAMES[state.city]; if (lh) { if (state._protoPrague && player && state.stage === 'play') { lh.hidden = false; const t = 'Prague (proto) · local dev preview · schematic geography · no stamps or points in preview'; if (lh.textContent !== t) lh.textContent = t; } else if (state.transit && player) { /* Update 168a: proto branch first - nm null above keeps the stamp/arrival branch unreachable in preview */ lh.hidden = false; const bc = worldData.transit && worldData.transit.beacon; const d = bc ? Math.max(0, Math.round(Math.hypot(player.x - bc.x, player.z - bc.z) - bc.r)) : 0; const t = (state.transit.kind === 'air' ? 'Flight to ' : 'Crossing to ') + state.transit.label + ' · ' + d + ' m to the beacon' + ' · schematic crossing, just you out here'; if (lh.textContent !== t) lh.textContent = t; } else if (nm && player && state.stage === 'play') { lh.hidden = false; const dist = Math.round(Math.hypot(player.x, player.z + 26)); const hintsOn = prefGet('hints', 'off') === 'on', nmShort = nm.replace(/ \([^)]*\)\s*$/, ''); const t = discovery.hudHint || (hintsOn ? 'Landmark (low-poly): ' + nm + ' · ' + dist + ' m' + ((state._passport && state._passport[state.city]) ? ' · ★ stamped in your passport' : ' · ☆ walk up to stamp it') + ((state._travFound && state._travFound[state.city]) ? ' · ☺ little traveler met' : ' · ☺ find the little traveler') : nmShort + ' · ' + dist + ' m' + ((state._passport && state._passport[state.city]) ? ' · ★' : '')); if (lh.textContent !== t) lh.textContent = t;
      // landmark arrival moment: first entry into the landmark disc per city visit - client-side only, session state only
      if (state._lmCity !== state.city) { state._lmCity = state.city; state._lmR = 0; state._lmArrived = false; hideArrival(); }
      if (!state._lmR) { let r = 0; for (const c of (worldData.colliders || [])) if (c.x === 0 && c.z === -26 && !c.off && c.r > r) r = c.r; state._lmR = r || 8; }
      if (!state._lmArrived && dist <= state._lmR + 1.5) { state._lmArrived = true; showArrival(nm); fireSparkles(player.x, 1.1, player.z); } // disc edge + small margin: fires at the walkable boundary for solid landmarks, at the structure base for walk-through towers
    } else lh.hidden = true; } }
  const time = t / 1000;
  if (state._trav && player && state.stage === 'play') { const tv = state._trav;
    tv.group.position.y = tv.y + Math.sin(time * 2) * .06; // idle bob
    if (!(state._travFound && state._travFound[state.city]) && Math.hypot(player.x - tv.x, player.z - tv.z) < 2.5) { (state._travFound = state._travFound || {})[state.city] = 1; pushToast('You found the little traveler! ☺', 'trav', true); fireSparkles(tv.x, 1, tv.z); if (Object.keys(state._travFound).length >= Object.keys(LANDMARK_NAMES).length && !state._travDone) { state._travDone = true; setTimeout(() => pushToast('You met every little traveler in the world! ☺', 'travall', true), 3600); } } } // session-only find; no points, no persistence
  for (const p of pickups) {
    if (!p.alive) { // collect pop-out: quick overshoot then shrink away while rising; ends hidden with scale reset
      if (p.popT !== undefined) { p.popT += dt; const k = p.popT / .3;
        if (k >= 1) { p.model.visible = false; p.model.scale.set(1, 1, 1); p.popT = undefined; }
        else { const u = k < .4 ? 1 + .45 * (k / .4) : 1.45 * Math.max(0, 1 - (k - .4) / .6);
          p.model.scale.set(u, u, u); p.model.position.y = worldData.groundY() + 1.25 + k * 1.1; } }
      continue; }
    if (p.growT !== undefined) { p.growT += dt; const k = Math.min(1, p.growT / .35); // respawn grow-in: fast ease-out, tiny settle overshoot
      const u = .25 + .75 * (1 - (1 - k) * (1 - k)) + .12 * Math.sin(k * Math.PI);
      if (k >= 1) { p.model.scale.set(1, 1, 1); p.growT = undefined; } else p.model.scale.set(u, u, u); }
    p.model.rotation.y += dt * 1.4;
    p.model.position.y = worldData.groundY() + 1.25 + Math.sin(time * 2 + p.t) * .22;
    if (state._collectRecovery || !state._pickupsReady || state._pingAckGen !== state._cityGen || Date.now() < (state._collectHoldUntil || 0)) continue;
    const dx = p.x - (player ? player.x : 1e9), dz = p.z - (player ? player.z : 1e9);
    if (dx * dx + dz * dz < 4.6) onCollect(p);
  }
  for (const c of worldData.clouds) { c.position.x += dt * .7; if (c.position.x > 220) c.position.x = -220; }
  for (const b of worldData.butterflies) {
    b.userData.t += dt;
    b.userData.w1.rotation.y = Math.sin(b.userData.t * 14) * .8;
    b.userData.w2.rotation.y = -Math.sin(b.userData.t * 14) * .8;
    b.position.x += Math.sin(b.userData.t * .7) * dt * 1.2;
    b.position.z += Math.cos(b.userData.t * .5) * dt * 1.2;
    b.position.y = 2.2 + Math.sin(b.userData.t * 1.7) * .5;
  }
  if (rainPts && rainPts.visible) {
    const arr = rainPts.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] -= dt * 26;
      if (arr[i + 1] < 0) { arr[i] = camera.position.x + rand(-40, 40); arr[i + 1] = 38; arr[i + 2] = camera.position.z + rand(-40, 40); }
    }
    rainPts.geometry.attributes.position.needsUpdate = true;
  }
  sparksTick(dt);
  updateLabels();
  stageTick(dt);
  footballTick(dt);drivePracticeTick(dt);clothingVenueTick();
  renderer.render(scene, camera);
  if (state._snapCb) { const cb = state._snapCb; state._snapCb = null; try { renderer.domElement.toBlob(cb, 'image/png'); } catch { cb(null); } } /* photo mode: read the canvas in the same task as the render, no preserveDrawingBuffer needed */
}

/* ---------- landmark arrival moment (client-side only; no points, no persistence, no sharing) ---------- */
let arrivalTimer = 0;
function showArrival(nm) {
  const el = $('landmark-arrival'); if (!el) return;
  bumpGoal('stamp');
  (state._passport = state._passport || {})[state.city] = nm; // session-only landmark stamps; never persisted, no points
  try { recordVisit(localStorage, state.account?.playerId, state.city); } catch { /* Session stamps work without storage. */ }
  try { // trail progress toast: tell the player how far each trail has come when this city is a stop on it
    const vis = c => { try { return savedVisit(localStorage, state.account?.playerId, c); } catch { return false; } };
    const wc = window.LWElysium?.collection?.()?.cities || [];
    for (const t of trails) if (t.cities.includes(state.city)) { const r = trailProgress(t, state._passport, wc, vis); pushToast(r.next ? t.name + ': ' + r.count + '/' + r.stops.length + ' stops. Next: ' + r.next.charAt(0).toUpperCase() + r.next.slice(1) : t.name + ' complete. Badge earned in your Passport.', 'trail-progress'); }
  } catch { /* toast is cosmetic */ }
  window.LW_SESSION_PASSPORT = state._passport; window.LW_PLAYER_NAME = (state.account && state.account.name) || window.LW_PLAYER_NAME; if (window.LWElysium && window.LWElysium.sessionStamp) window.LWElysium.sessionStamp(state.city);
  if (Object.keys(state._passport).length >= Object.keys(LANDMARK_NAMES).length && !state._passportDone) { state._passportDone = true; for (let i = 1; i <= 3; i++) setTimeout(() => { if (player) fireSparkles(player.x, 1.1 + i * .5, player.z); }, i * 450); } // full passport: one extra sparkle salute, session flag only
  $('la-name').textContent = nm;
  const fact = LANDMARK_FACTS[state.city];
  $('la-sub').textContent = (CITY_DEFS[state.city] ? CITY_DEFS[state.city].name : '') + (fact ? ' · ' + fact : '');
  const panelOpen = state.panel && state.panel !== 'none';
  el.hidden = !!panelOpen; // stamp lands either way; the banner yields to any open side panel
  if (!panelOpen) { clearTimeout(arrivalTimer); arrivalTimer = setTimeout(hideArrival, 5500); }
}
function hideArrival() { const el = $('landmark-arrival'); if (el) el.hidden = true; clearTimeout(arrivalTimer); }
/* ---------- little traveler hide-and-seek (client-side, session-only; no points, no persistence, no sharing) ---------- */
function spawnTraveler(id) {
  let a = 0; for (const ch of id) a = (a * 31 + ch.charCodeAt(0)) % 628; a /= 100; // deterministic per-city angle
  let dr = 0; for (const c of (worldData.colliders || [])) if (c.x === 0 && c.z === -26 && !c.off && c.r > dr) dr = c.r; dr = (dr || 8) + 5.5;
  let x = 0, z = 0, ok = false;
  for (let i = 0; i < 12 && !ok; i++) { x = Math.sin(a) * dr; z = -26 + Math.cos(a) * dr; ok = true;
    for (const c of (worldData.colliders || [])) { if (c.off || typeof c.x !== 'number' || typeof c.r !== 'number') continue; if (Math.hypot(x - c.x, z - c.z) < c.r + .8) { ok = false; break; } }
    if (!ok) a += .55; }
  const g = new THREE.Group(), mm = c => new THREE.MeshStandardMaterial({ color: c, roughness: .8 });
  const add = (m, px, py, pz) => { m.position.set(px, py, pz); m.castShadow = true; g.add(m); };
  add(new THREE.Mesh(new THREE.CylinderGeometry(.28, .34, .7, 8), mm('#7a4ae8')), 0, .55, 0); // body
  add(new THREE.Mesh(new THREE.SphereGeometry(.26, 10, 8), mm('#f2c98a')), 0, 1.1, 0); // head
  add(new THREE.Mesh(new THREE.ConeGeometry(.3, .42, 8), mm('#e83a6a')), 0, 1.42, 0); // hat
  add(new THREE.Mesh(new THREE.BoxGeometry(.3, .34, .16), mm('#3a6ae8')), 0, .62, -.3); // little backpack
  const gy = worldData.groundY ? worldData.groundY(x, z) : 0;
  g.position.set(x, gy, z); worldData.group.add(g);
  state._trav = { x, z, y: gy, group: g };
}
let sparks = null;
function fireSparkles(x, y, z) {
  if (!sparks) {
    const n = 70, pos = new Float32Array(n * 3);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sparks = { pts: new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffd873', size: .2, transparent: true, opacity: .95 })), vel: new Float32Array(n * 3), t: 0 };
    sparks.pts.visible = false; scene.add(sparks.pts);
  }
  const a = sparks.pts.geometry.attributes.position.array, v = sparks.vel;
  for (let i = 0; i < a.length; i += 3) {
    a[i] = x; a[i + 1] = y; a[i + 2] = z;
    const an = Math.random() * 6.283, sp = 1.5 + Math.random() * 3;
    v[i] = Math.cos(an) * sp; v[i + 1] = 2.5 + Math.random() * 3.5; v[i + 2] = Math.sin(an) * sp;
  }
  sparks.t = 1.4; sparks.pts.material.opacity = .95; sparks.pts.visible = true;
  sparks.pts.geometry.attributes.position.needsUpdate = true;
  sparks.pts.geometry.computeBoundingSphere();
}
function sparksTick(dt) {
  if (!sparks || !sparks.pts.visible) return;
  sparks.t -= dt;
  const a = sparks.pts.geometry.attributes.position.array, v = sparks.vel;
  for (let i = 0; i < a.length; i += 3) { v[i + 1] -= dt * 6; a[i] += v[i] * dt; a[i + 1] += v[i + 1] * dt; a[i + 2] += v[i + 2] * dt; if (a[i + 1] < .1) a[i + 1] = .1; }
  sparks.pts.material.opacity = Math.max(0, sparks.t / 1.4) * .95;
  sparks.pts.geometry.attributes.position.needsUpdate = true;
  sparks.pts.geometry.computeBoundingSphere();
  if (sparks.t <= 0) sparks.pts.visible = false;
}

/* ---------- monsoon ---------- */
function setMonsoon(on) {
  state.monsoon = on;
  rainPts.visible = on;
  const atmosphere=worldData.group&&worldData.group.getObjectByName('prague-atmosphere');if(atmosphere)atmosphere.visible=!on;
  scene.background.set(on ? '#5e7d8c' : (worldData.sky || DUSK_SKY));
  scene.fog.color.set(on ? '#6e8b99' : (worldData.fog || '#a8dcee'));
  scene.fog.near = on ? 40 : 70; scene.fog.far = on ? 200 : 320;
  sun.intensity = on ? .8 : (worldData.sun ? worldData.sun[1] : 1.72); hemi.intensity = on ? .55 : .95;
  $('btn-monsoon').classList.toggle('is-on', on);
  rainSound(on);
  if (on) pushToast('Monsoon rain!', null, true);
}

/* ---------- leaderboard ---------- */
let boardTab = 'players', boardSeq=0;
const boardClock = seasonClock($('board-clock'), renderBoard);
/* list item 43: a tiny haptic tick on HUD and ride buttons (Android; iPhone Safari has no vibrate and ignores it). Skipped for reduced-motion users and when sound-off is not relevant: it is only 8ms. */
addEventListener('pointerdown', e => { try { if (!navigator.vibrate || !e.isTrusted || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return; const t = e.target && e.target.closest && e.target.closest('button.lk-icon, button.lk-ridebtn, #btn-enter, #btn-shutter'); if (t && !t.disabled) navigator.vibrate(8); } catch { /* haptics are optional */ } }, { passive: true });
/* list item 54: keep the screen awake while playing. Needs a user gesture; re-requested after the tab returns (the browser drops the lock when hidden). Silent no-op where unsupported or refused. */
let wakeLock = null;
async function keepAwake() { try { if (!navigator.wakeLock || document.hidden || wakeLock) return; wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch { wakeLock = null; } }
addEventListener('pointerdown', () => { if (state.stage === 'play') keepAwake(); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.stage === 'play') keepAwake(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.panel === 'board' && boardTab === 'players') renderBoard();
});
async function renderBoard() {
  const seq=++boardSeq,tab=boardTab;
  document.querySelectorAll('[data-board]').forEach(b=>b.classList.toggle('is-on',b.dataset.board===tab));
  $('board-list').innerHTML='<li class="lk-sub">Loading scores...</li>';
  boardClock.stop();
  $('board-season').hidden = true;
  const account = state.account;
  let data, personal;
  try {
    if (tab === 'players') {
      [data, personal] = await Promise.all([
        boundedRead('/season'),
        account?.token ? boundedRead('/season/me?id=' + encodeURIComponent(account.playerId)).catch(() => null) : null
      ]);
    } else data = await boundedRead('/leaderboards');
  } catch { data = null; }
  if(seq!==boardSeq||tab!==boardTab||state.panel!=='board'||account!==state.account)return;
  if(!data){$('board-list').innerHTML='<li class="lk-sub">Scores are unavailable right now. This does not reset your points.</li>';const retry=document.createElement('button');retry.id='board-retry';retry.type='button';retry.className='lk-btn';retry.textContent='Retry scores';retry.onclick=renderBoard;const li=document.createElement('li');li.append(retry);$('board-list').append(li);return;}
  let rows = [];
  if (boardTab === 'players') {
    $('board-season').hidden = false;
    boardClock.sync(data);
    const standing = personal?.standing;
    const label = data.status === 'ended' ? 'Your final rank' : 'Your rank';
    $('board-rank').textContent = standing ? label + ': #' + standing.rank + ' · ' + standing.points + ' points'
      : personal?.joinedAfterSeason ? 'You joined after Season 1.' : account?.token ? 'Your rank is unavailable.' : '';
    rows = data.top.map(p => ({ name: p.name, sub: p.founder ? 'Founder #' + p.founder : 'Explorer',
      points: p.points, you: p.rank === standing?.rank }));
  } else if (boardTab === 'districts') {
    const ds = data.districts;
    const myId = state.account ? state.account.district : null; // Dec 1: country id directly
    rows = ds.map(d => ({ name: d.name, sub: (d.playing || 0) + ' picked', points: d.points, you: d.id === myId && d.points > 0 }));
  } else if (boardTab === 'countries') {
    const by = {};
    for (const c of (data ? data.cities : [])) { by[c.country] = by[c.country] || { name: c.country, sub: '', points: 0, online: 0 }; by[c.country].points += c.points; by[c.country].online += c.online; }
    rows = Object.values(by).sort((a, b) => b.points - a.points || String(a.name).localeCompare(String(b.name))).map(c => ({ name: c.name, sub: c.online + ' online', points: c.points }));
  } else {
    rows = (data ? data.cities : []).map(c => ({ name: c.name, sub: c.country + ' · ' + c.online + ' online', points: c.points, you: c.id === state.city }));
  }
  $('board-list').innerHTML = rows.length ? rows.map((d, i) =>
    '<li class="lk-board-row' + (d.you ? ' is-you' : '') + '"><span class="lk-rank">' + (i + 1) + '</span>' +
    '<span class="lk-board-name"><strong>' + esc(d.name) + '</strong><span class="lk-ml">' + esc(d.sub || '') + '</span></span>' +
    '<span class="lk-score">' + d.points + '</span></li>').join('') : '<li class="lk-sub">No scores yet.</li>';
}

/* ---------- look panel ---------- */
let lookDraft = null,lookSaving=false,lookPlaceOnly=false,lookMotion='idle';
function chipRow(el, items, selected, onPick, render) {
  el.innerHTML = '';
  items.forEach((it, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lk-chip' + (i === selected ? ' is-on' : '');
    if (render) render(b, it, i); else b.textContent = typeof it === 'string' ? it : it.name;
    b.onclick = () => { onPick(i); renderLook(); applyLookDraft(); };
    el.appendChild(b);
  });
}
function renderLook() {
  if (!lookDraft) lookDraft = Object.assign({ preset: 0, skin: 3, hair: 0, hairColor: 0 }, state.account ? state.account.look : null);
  renderWardrobe();
  chipRow($('look-outfits'), OUTFITS, lookDraft.outfit | 0, i => { lookDraft.outfit = i; lookDraft.outfitVar = 0; });
  chipRow($('look-outfitvars'), (OUTFITS[lookDraft.outfit | 0].pal || []).length > 1 ? ['Style A', 'Style B', 'Style C'] : [], lookDraft.outfitVar | 0, i => lookDraft.outfitVar = i);
  chipRow($('look-presets'), PRESETS, lookDraft.preset, i => lookDraft.preset = i);
  chipRow($('look-skins'), SKIN_TONES, lookDraft.skin, i => lookDraft.skin = i, (b, c) => { b.style.background = c; b.classList.add('lk-chip-swatch'); });
  chipRow($('look-hairs'), HAIR_STYLES, lookDraft.hair, i => lookDraft.hair = i);
  chipRow($('look-haircolors'), HAIR_COLORS, lookDraft.hairColor, i => lookDraft.hairColor = i, (b, c) => { b.style.background = c; b.classList.add('lk-chip-swatch'); });
  $('look-colorway-label').hidden = (OUTFITS[lookDraft.outfit | 0].pal || []).length < 2;
  lookPreviewStart();
}
function renderWardrobe(){
 const host=$('look-wardrobe');if(!host)return;host.replaceChildren();
 const city=state.city||'kerala',selected=OUTFITS[lookDraft.outfit|0]||OUTFITS[0];
 $('look-selection').textContent=selected.name+' · '+(selected.desc||'Your base outfit')+' · Free';
 const local=OUTFITS.some(o=>o.city===city);const filter=$('look-filter');filter.disabled=!local;filter.textContent=local?(lookPlaceOnly?'Show all styles':'Styles for this place'):'All world styles';filter.setAttribute('aria-pressed',String(lookPlaceOnly&&local));
 const styles=OUTFITS.map((o,i)=>({o,i})).filter(({o,i})=>!lookPlaceOnly||!local||o.city===city||i===0).sort((a,b)=>Number(b.o.city===city)-Number(a.o.city===city));
 for(const{o,i}of styles){const b=document.createElement('button');b.type='button';b.className='lk-style-card'+(i===(lookDraft.outfit|0)?' is-on':'');b.setAttribute('aria-pressed',String(i===(lookDraft.outfit|0)));
 const title=document.createElement('strong');title.textContent=o.name;const desc=document.createElement('span');desc.textContent=o.desc||'Your base outfit';const palette=document.createElement('span');palette.className='lk-style-palette';for(const c of o.pal[0]){const sw=document.createElement('i');sw.style.background=c;palette.append(sw);}const status=document.createElement('small');status.textContent=i===(lookDraft.outfit|0)?'Trying on · Free':o.city===city?'Featured here · Free':'Try on · Free';b.append(title,desc,palette,status);
 b.onclick=()=>{lookDraft.outfit=i;lookDraft.outfitVar=0;renderLook();applyLookDraft();};host.append(b);}
}
/* turntable preview inside the Look panel: the panel covers the whole screen on phones, so the player could not see the outfit before saving */
let lookPrev = null;
function lookPreviewStart() {
  const host = $('look-preview'); if (!host) return;host.style.position='relative';
  if (!lookPrev) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); r.setSize(240, 240);
    const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight('#ffffff', '#6a7a88', 1.15)); const dl = new THREE.DirectionalLight('#ffffff', 1.5); dl.position.set(3, 6, 5); sc.add(dl);
    const cm = new THREE.PerspectiveCamera(30, 1, .1, 50); cm.position.set(0, 1.25, 6.2); cm.lookAt(0, 1.05, 0);
    const notice=document.createElement('p');notice.id='look-preview-status';notice.className='lk-sub';notice.style.cssText='position:absolute;inset:32px 16px;margin:0;text-align:center';notice.setAttribute('role','status');notice.hidden=true;notice.textContent='Preview paused. Waiting for graphics to return. Your selection is kept here.';
    lookPrev = { r, sc, cm, g: null, key: '', down:false, yaw:0, spin:false, pointer:null };host.append(r.domElement,notice);
    const canvas=r.domElement;canvas.tabIndex=0;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Outfit preview. Use left and right arrow keys to turn. Home returns to front.');canvas.setAttribute('aria-describedby','look-turn-hint');
    const sync=()=>{for(const[id,on]of[['look-front',!lookPrev.spin&&Math.abs(Math.sin(lookPrev.yaw/2))<.001],['look-back',!lookPrev.spin&&Math.abs(Math.cos(lookPrev.yaw/2))<.001],['look-spin',lookPrev.spin]]){const b=$(id);b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));}};
    const turn=yaw=>{lookPrev.spin=false;lookPrev.yaw=yaw;sync();};
    $('look-front').onclick=()=>turn(0);$('look-back').onclick=()=>turn(Math.PI);$('look-spin').onclick=()=>{lookPrev.spin=!lookPrev.spin;sync();};
    canvas.addEventListener('pointerdown',e=>{if(lookPrev.down||lookPrev.pointer!==null||e.button!==0)return;lookPrev.pointer=e.pointerId;lookPrev.pointerX=e.clientX;lookPrev.spin=false;sync();canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true});});
    canvas.addEventListener('pointermove',e=>{if(lookPrev.pointer!==e.pointerId)return;lookPrev.yaw+=(e.clientX-lookPrev.pointerX)*.018;lookPrev.pointerX=e.clientX;sync();});
    const release=e=>{if(lookPrev.pointer===e.pointerId){lookPrev.pointer=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);}};canvas.addEventListener('pointerup',release);canvas.addEventListener('pointercancel',release);canvas.addEventListener('lostpointercapture',()=>{lookPrev.pointer=null;});
    canvas.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'||e.key==='Home'){e.preventDefault();turn(e.key==='Home'?0:lookPrev.yaw+(e.key==='ArrowRight'?1:-1)*Math.PI/8);}});

    r.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();if(lookPrev?.r!==r)return;lookPrev.down=true;r.domElement.style.visibility='hidden';notice.hidden=false;});
    r.domElement.addEventListener('webglcontextrestored',()=>{if(lookPrev?.r!==r)return;lookPrev.down=false;r.domElement.style.visibility='';notice.hidden=true;});
  }
  const tick = now => {
    const dt=lookPrev?.lastTime?Math.min(.05,Math.max(0,(now-lookPrev.lastTime)/1000)):1/60;if(lookPrev)lookPrev.lastTime=now;
    if ($('panel-look').hidden || !lookPrev) { if(lookPrev){lookPrev.running=false;lookPrev.pointer=null;lookPrev.lastTime=0;}return; }
    if(lookPrev.down||lookPrev.r.getContext().isContextLost()){requestAnimationFrame(tick);return;}
    const key = JSON.stringify(lookDraft);
    if (key !== lookPrev.key) { if (lookPrev.g) { lookPrev.sc.remove(lookPrev.g); disposeModel(lookPrev.g); } lookPrev.g = buildAvatar(lookDraft); lookPrev.sc.add(lookPrev.g); lookPrev.key = key; }
    if(lookPrev.spin)lookPrev.yaw=(lookPrev.yaw+dt*.45)%(Math.PI*2);lookPrev.g.rotation.y=lookPrev.yaw;animateAvatar(lookPrev.g,dt,lookMotion!=='idle',lookMotion==='run'?1.4:1,false,null);lookPrev.r.render(lookPrev.sc, lookPrev.cm); requestAnimationFrame(tick);
  };
  if (!lookPrev.running) { lookPrev.running = true; requestAnimationFrame(tick); }
}
function applyLookDraft() {
  if (!player) return;
  const pos = { x: player.x, z: player.z, dir: player.dir };
  occRestore(); // Restore/dispose temporary rider x-ray clones before replacing their owner.
  scene.remove(player.group); disposeModel(player.group);
  player.group = buildAvatar(lookDraft); setRidePose(player.group, !!(player.vkind && VEH[player.vkind] && !VEH[player.vkind].hide));
  player.group.visible = !(player.vkind && VEH[player.vkind]?.hide);
  player.group.position.set(pos.x, worldData.groundY(pos.x, pos.z), pos.z);
  player.group.rotation.y = pos.dir;
  scene.add(player.group);
}
function lookSaveStatus(text){let el=$('look-save-status');if(!el){el=document.createElement('p');el.id='look-save-status';el.className='lk-sub';el.setAttribute('role','status');$('look-save').parentElement.after(el);}el.textContent=text;}
async function saveLook() {
  if (!lookDraft || lookSaving) return;
  const submitted={...lookDraft},account=state.account,button=$('look-save');
  lookSaving=true;button.disabled=true;button.textContent='Saving...';lookSaveStatus('Saving this look...');
  try {
    if(account?.token){await api('/players/'+account.playerId+'/look',{method:'PATCH',body:JSON.stringify(submitted)});}
    if(account!==state.account)return;
    if(account){account.look={...submitted};saveAccount();}
    const unchanged=JSON.stringify(lookDraft)===JSON.stringify(submitted);
    document.querySelectorAll('#toasts [data-key="look-save"]').forEach(el=>el.remove());
    lookSaveStatus(account?.token?'Look saved.':'Look applied here. Online sharing is unavailable.');
    if(unchanged&&state.panel==='look'){setPanel('none');pushToast(account?.token?'Look saved':'Look applied here. Online sharing is unavailable.','look-save');}
    else if(!unchanged)lookSaveStatus('Previous look saved. Your newer changes still need Save.');
  } catch {
    if(account===state.account){lookSaveStatus('Could not save. Your preview is kept here. Try Save again.');if(state.panel!=='look')pushToast('Could not save your look. Reopen Look to retry.','look-save');}
  } finally {lookSaving=false;button.disabled=false;button.textContent='Save';}
}

/* ---------- join ---------- */
/* ---------- Wallet: Elysium connect + verified sign-in (Dec 1). Elysium = Kinetiq's Hyperliquid L2, chain id 99901, HYPE gas. Verified sign-in = EIP-191 personal_sign, no gas, no on-chain write. ---------- */
const ELY_CHAIN = { chainId: '0x1863d', chainName: 'Elysium', nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: ['https://rpc.elysium.kinetiq.xyz'], blockExplorerUrls: ['https://elyscan.live'] };
async function walletEnsureChain() {
  const current = await window.ethereum.request({ method: 'eth_chainId' });
  if (String(current).toLowerCase() === ELY_CHAIN.chainId) return;
  try { await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: ELY_CHAIN.chainId }] }); }
  catch (e) {
    if (e && (e.code === 4902 || /unrecognized|unknown chain|not added/i.test(String((e && e.message) || '')))) {
      await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [ELY_CHAIN] });
    } else throw e;
  }
}

async function walletConnect() {
  if (!window.ethereum) { pushToast('No EVM wallet found in this browser. Install MetaMask or another EVM wallet, or just play as a guest.'); return null; }
  try {
    const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
    const address = String((accounts && accounts[0]) || '').toLowerCase();
    if (!address) return null;
    await walletEnsureChain();
    state.wallet = address; state.walletVerified = false;
    try { localStorage.setItem('lk.wallet', address); } catch {}
    walletBadgeRender();
    if (state.account && state.account.playerId) { await walletLink().catch(() => {}); walletSignIn().catch(() => {}); }
    return address;
  } catch (e) { pushToast(e && e.code === 4001 ? 'Wallet connection cancelled.' : 'Could not switch the wallet to Elysium. You can switch networks in your wallet and retry.'); return null; }
}

async function walletSignIn() { /* one signature proves wallet ownership; no gas, no transaction */
  if (!state.wallet || !state.account || !state.account.playerId || !window.ethereum) return false;
  const message = 'Vagro wallet link\nplayer:' + state.account.playerId + '\nts:' + Date.now() + '\nchain: Elysium (99901)';
  try {
    const signature = await window.ethereum.request({ method: 'personal_sign', params: [message, state.wallet] });
    const r = await api('/players/' + state.account.playerId + '/wallet/verify', { method: 'POST', body: JSON.stringify({ address: state.wallet, message, signature }) });
    state.walletVerified = Boolean(r && r.player && r.player.walletVerified);
    walletBadgeRender();
    if (state.walletVerified) pushToast('Wallet verified on Elysium. Signed only - no gas spent.');
    return state.walletVerified;
  } catch { pushToast('Wallet verification was not completed. Your play is unaffected.'); walletBadgeRender(); return false; }
}

function walletBadgeRender() {
  const badge = $('wallet-badge'); if (!badge) return;
  if (!state.wallet) { badge.hidden = true; return; }
  badge.hidden = false;
  badge.textContent = (state.walletVerified ? '\u2b21 Elysium \u00b7 ' : '\u2b21 ') + walletShort(state.wallet) + (state.walletVerified ? ' \u2713' : ' \u00b7 tap to verify');
  badge.classList.toggle('lk-wallet-verified', Boolean(state.walletVerified));
}

async function walletLink() {
  if (!state.wallet || !state.account || !state.account.playerId) return;
  await api('/players/' + state.account.playerId + '/wallet', { method: 'PUT', body: JSON.stringify({ address: state.wallet }) });
}

function walletShort(a) { return a ? a.slice(0, 6) + '\u2026' + a.slice(-4) : ''; }

async function join(name, districtId) { // Dec 1: districtId is a country id string ('none' when unpicked)
  const district = districtId && districtId !== 'none' ? districtId : 'none';
  const rnd = n => Math.floor(Math.random() * n); // new explorers get a random look from the existing options; they can change it any time in Look
  const look = { preset: rnd(8), skin: rnd(8), hair: rnd(8), hairColor: rnd(4) };
  try {
    const r = await api('/join', { method: 'POST', body: JSON.stringify({ name, district, adult: true, look }) });
    state.account = { playerId: r.player.id, token: r.token, name: r.player.name, district, look: r.player.look };
    saveAccount();
    setPoints(r.player.points);
    window.LW_PLAYER_NAME = r.player.name; if (window.LWElysium && window.LWElysium.sessionStamp) window.LWElysium.sessionStamp(state.city);
    if (state.wallet) walletLink().then(() => walletSignIn()).catch(() => {});
    if (state.emailTicket) { const tk = state.emailTicket; state.emailTicket = null; api('/privy/verify', { method: 'POST', body: JSON.stringify({ mode: 'link', ticket: tk, playerId: r.player.id }) }).then(() => pushToast('Explorer saved to your email', 'invite', true)).catch(() => pushToast('Could not save the email, try the Email button in the menu')); }
  } catch {
    state.account = { playerId: null, token: null, name, district, look };
    saveAccount();
    setPoints(state.points + 15);
    state.apiDown = true;
  }
  state.districtIdx = -1;
  const { zc } = districtZone(3); // the country pick no longer moves the Kerala spawn (Ernakulam default)
  spawnPlayer(-20, zc + 8);
  seedPickups(-20, zc + 8, 10, 26); syncPickups();
  setStage('play');
  startPresence();
  pushToast('Welcome! +15 points', null, true);
  state.panel = 'none'; setPanel('none'); loadCity('elysiumhub'); // new players start at the Elysium Hub, the map is one tap away in the menu
  chime([392, 523, 659], .4);
}


document.addEventListener('click', e => { if (e.target && e.target.id === 'btn-enter') useParkedButton(); });
for (const [id, k] of [['btn-fup', 'flyUp'], ['btn-fdown', 'flyDown']]) { const e = document.getElementById(id); if (!e) continue; let owner=null; e.addEventListener('pointerdown', ev => { ev.preventDefault(); if(worldInputOwned()||state[k])return; owner=ev.pointerId;state[k] = true; }); for (const t of ['pointerup', 'pointerleave', 'pointercancel']) e.addEventListener(t, ev => { if(ev.pointerId===owner){owner=null;state[k] = false;} }); }
/* ---------- parked vehicles: walk up and get in (per city, not Kerala) ---------- */
const PARK_KINDS = ['taxi', 'roadster', 'supercar', 'suv', 'pickup', 'van', 'bike', 'car', 'flyster']; // Dec 3 (Main 1:07, user order): no street-parked aircraft - planes/helis live at airports (buildParked apron block)
const PARK_COLORS = { heli: '#f2a13a', plane: '#e84a3a', flyster: '#22d3c5', roadster: '#c8372d', supercar: '#2f7fd1', suv: '#2c3e50', pickup: '#2fa86a', van: '#e8e4d8', bike: '#8a4fc7', car: '#d94b3d' };
const parked = [];
function clearParked() {
  invalidateTaxiNavigation();
  for (const p of parked) { scene.remove(p.mesh); disposeVehicleModel(p.mesh); }
  parked.length = 0; if (typeof parkMarker !== 'undefined' && parkMarker) parkMarker.visible = false; const b = $('btn-enter'); if (b) b.style.display = 'none';
}
function poolRectHit(x, z, m) { const p = worldData.pool; return !!(p && Math.abs(x - p.x) < p.hw + m && Math.abs(z - p.z) < p.hd + m); } // vehicle body margin off the water, not just the centre point
const VEH_FOOT = { car: [.99, 1.6], scooter: [.45, 1.08], roadster: [1.12, 2.15], supercar: [1.25, 2.32], suv: [1.14, 2.09], pickup: [1.14, 2.23], van: [1.14, 2.17], taxi: [1.04, 1.93], bike: [.45, 1.21], bicycle: [.35, 1.15], flyster: [1.26, 2.37], plane: [3.7, 2.95], heli: [2.9, 3.85] }; // measured mesh xz half-extents (side, forward)
function taxiBodyOffRoad(x, z, dir) { // any oriented corner off the asphalt union = violation (centre-band routing alone lets the body cut fields at turns)
  if (!worldData.roadAsphalt) return false;
  const ft = VEH_FOOT.taxi, hx = ft[0], hz = ft[1], s = Math.sin(dir), c = Math.cos(dir);
  for (const a of [-1, 1]) for (const b of [-1, 1]) if (!worldData.roadAsphalt(x + a * hx * c + b * hz * s, z - a * hx * s + b * hz * c, 0)) return true;
  return false; }
function poolBodyHit(x, z, dir, kind) { // oriented actual footprint vs pool water rect: SAT on 4 axes, so no heading can overhang
  const p = worldData.pool; if (!p) return false;
  const ft = VEH_FOOT[kind] || [1.1, 2], hx = ft[0], hz = ft[1], s = Math.sin(dir), c = Math.cos(dir);
  const corners = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) corners.push([x + a * hx * c + b * hz * s, z - a * hx * s + b * hz * c]);
  const axes = [[1, 0], [0, 1], [s, c], [c, -s]];
  for (const ax of axes) { let mnA = 1e9, mxA = -1e9, mnB = 1e9, mxB = -1e9;
    for (const q of corners) { const d = q[0] * ax[0] + q[1] * ax[1]; if (d < mnA) mnA = d; if (d > mxA) mxA = d; }
    for (const q of [[p.x - p.hw, p.z - p.hd], [p.x + p.hw, p.z - p.hd], [p.x + p.hw, p.z + p.hd], [p.x - p.hw, p.z + p.hd]]) { const d = q[0] * ax[0] + q[1] * ax[1]; if (d < mnB) mnB = d; if (d > mxB) mxB = d; }
    if (mxA < mnB || mxB < mnA) return false; }
  return true;
}
function onStageRect(x, z, m) { const s = worldData.stage; return !!(s && Math.abs(x - s.x) < s.w / 2 + m && z - s.z > -s.d / 2 - m && z - s.z < s.d / 2 + 12 + m); }
function parkSpotClear(x, z, kind, dir) { // whole ORIENTED body of this kind must clear road asphalt and pool water - center-only checks let bodies overhang
  if (worldData.noPark && worldData.noPark(x, z)) return false; // e.g. the roundabout island: drivable-around ground, not a parking bay
  if (worldData.roadAsphalt && kind && VEH_FOOT[kind]) { const ft = VEH_FOOT[kind], s = Math.sin(dir || 0), c = Math.cos(dir || 0);
    for (const a of [-1, 1]) for (const b of [-1, 1]) if (worldData.roadAsphalt(x + a * ft[0] * c + b * ft[1] * s, z - a * ft[0] * s + b * ft[1] * c, .3)) return false; }
  else if (worldData.roadAsphalt && worldData.roadAsphalt(x, z, 2.3)) return false;
  if (worldData.pool && kind && poolBodyHit(x, z, dir || 0, kind)) return false;
  else if (worldData.inPool && worldData.inPool(x, z)) return false;
  if (worldData.inRiver) { const ft = (kind && VEH_FOOT[kind]) || [1.1, 2], s = Math.sin(dir || 0), c = Math.cos(dir || 0); // whole oriented footprint stays out of the river band (Update 111: parked vehicles stood in the moved london/paris channels, main 10:15)
    if (worldData.inRiver(x, z, .5)) return false;
    for (const a of [-1, 1]) for (const b of [-1, 1]) if (worldData.inRiver(x + a * ft[0] * c + b * ft[1] * s, z - a * ft[0] * s + b * ft[1] * c, .5)) return false; }
  const [cx, cz] = worldData.clamp(x, z); if (Math.abs(cx - x) > .01 || Math.abs(cz - z) > .01) return false;
  if (onStageRect(x, z, 4)) return false;
  for (const c of worldData.colliders) { if (c.wallEast) continue; if (c.hw !== undefined) { if (worldData.parkRectGuard && Math.abs(x - c.x) < c.hw + 3.4 && Math.abs(z - c.z) < c.hd + 3.4) return false; continue; } if (Math.hypot(x - c.x, z - c.z) < c.r + 3.4) return false; }
  if (worldData.harbour && worldData.boat && worldData.boat.nearShore && worldData.boat.nearShore(x, z)) return false;
  return true;
}
function parkSpotClearLand(x, z) { // for landing: ground, not pool, inside the playable area, not inside a collider
  if (onStageRect(x, z, 1.5)) return false;
  if (worldData.inPool && worldData.inPool(x, z)) return false;
  const [cx, cz] = worldData.clamp(x, z); if (Math.abs(cx - x) > .01 || Math.abs(cz - z) > .01) return false;
  for (const c of worldData.colliders) { if (c.wallEast || c.off) continue; if (c.hw !== undefined) { if (worldData.parkRectGuard && Math.abs(x - c.x) < c.hw + 1.6 && Math.abs(z - c.z) < c.hd + 1.6) return false; continue; } if (Math.hypot(x - c.x, z - c.z) < c.r + 1.6) return false; }
  return true;
}
function buildParked() {
  clearParked();
  const sx = worldData.spawn.x, sz = worldData.spawn.z, pts = [];
  for (const r of [13, 18, 23, 28, 34, 40]) for (let k = 0; k < 12; k++) { const an = k * .5236 + r * .37; pts.push([sx + Math.sin(an) * r, sz + Math.cos(an) * r]); }
  for (const kind of PARK_KINDS) {
    let spotDir = 0;
    const spot = pts.find(([x, z]) => { const d0 = Math.atan2(sx - x, sz - z) + (parked.length % 2 ? .5 : -.5); const ok = parkSpotClear(x, z, kind, d0) && parked.every(p => Math.hypot(p.bx - x, p.bz - z) > 7); if (ok) spotDir = d0; return ok; });
    if (!spot) continue;
    const i = parked.length, id = state.city + ':' + i, dir = spotDir;
    const mesh = buildVehicle(kind, kind === 'taxi' ? VEH.taxi.color : PARK_COLORS[kind]);
    mesh.position.set(spot[0], worldData.groundY(), spot[1]); mesh.rotation.y = dir; scene.add(mesh);
    const col = { x: spot[0], z: spot[1], r: kind === 'bike' ? .9 : 1.9, off: false };
    worldData.colliders.push(col);
    parked.push({ id, kind, bx: spot[0], bz: spot[1], dir, mesh, col });
  }
  parkAirportAircraft();
}
// Dec 3 (Main 1:07, user order): aircraft at airports only - one rideable plane + one rideable heli parked on each airport apron.
// Cities keep a single unrotated airport (cities.js); kerala's four aprons are rotated -PI/2 (world.js), so offsets use the same transform its colliders use.
function parkAirportAircraft() {
  const apList = worldData.airports || (worldData.airport ? [worldData.airport] : []);
  const apRot = worldData.airports ? -Math.PI / 2 : 0, cs = Math.cos(apRot), sn = Math.sin(apRot);
  let apIdx = 0;
  for (const ap of apList) {
    for (const [kind, lx, lz, dir] of [['plane', 0, 7.5, Math.PI / 2], ['heli', 16, 10, -0.5]]) {
      const x = ap.x + lx * cs + lz * sn, z = ap.z - lx * sn + lz * cs;
      if (!parkSpotClear(x, z, kind, dir)) continue;
      const id = state.city + ':air:' + apIdx + ':' + kind;
      const mesh = buildVehicle(kind, PARK_COLORS[kind]);
      mesh.position.set(x, worldData.groundY(), z); mesh.rotation.y = dir + apRot; scene.add(mesh);
      const col = { x, z, r: kind === 'heli' ? 2.2 : 2.6, off: false };
      worldData.colliders.push(col);
      parked.push({ id, kind, bx: x, bz: z, dir: dir + apRot, mesh, col });
    }
    apIdx++;
  }
}
function loseParkedClaim(message){if(player.pk&&!player.pk.localDrop)player.pk._deniedPoll563=worldPollSeq;player._parkClaimLost=true;try{setVehicle(player,null,0);}finally{player._parkClaimLost=false;}pushToast(message,'park',true);}
function parkedBusy(p) { if(p.localDrop)return false; if(p._deniedPoll563!==undefined&&worldPollApplied<=p._deniedPoll563)return true; if (state.selfPv === p.id && player.pk !== p) return true; for (const R of remotes.values()) if (R.pv === p.id) return true; return false; }
function nearestParked() {
  const available=p=>(!worldSnapshotStale||p.localDrop)&&!parkedBusy(p);
  const selected=localMap.selectedVehicle,target=selected&&parked.find(p=>p.id===selected&&p!==player.pk&&available(p));
  if(target&&Math.hypot(target.bx-player.x,target.bz-player.z)<4.6)return target;
  let best = null, bd = 4.6;
  for (const p of parked) { if (player.pk === p || !available(p)) continue; const d = Math.hypot(p.bx - player.x, p.bz - player.z); if (d < bd) { bd = d; best = p; } }
  return best;
}
let parkMarker = null;
function markParked(p) {
  if (!parkMarker) { parkMarker = new THREE.Mesh(new THREE.ConeGeometry(.35, .7, 4), new THREE.MeshBasicMaterial({ color: '#ffd24a' })); parkMarker.rotation.x = Math.PI; scene.add(parkMarker); }
  parkMarker.visible = !!p; if (p) parkMarker.position.set(p.bx, worldData.groundY() + 3.1 + Math.sin(performance.now() / 250) * .15, p.bz);
}
function enterParked() {
  if (!player || state.taxi || player.pk) return;
  if ((player.alt || 0) > .3) { pushToast('Land first, then get in.', 'park'); return; }
  if (worldData.inSwim?.(player.x, player.z) || worldData.inPool?.(player.x, player.z)) { pushToast('Climb out of the water first.', 'park'); return; }
  const p = nearestParked(); if (!p) {if(worldSnapshotStale)pushToast('Shared vehicle availability is paused. Retry the connection, or use a vehicle parked on this page.','park',true);return;}
  if (!clearVehicleExit(worldData, player.x, player.z, p.bx, p.bz, p.col, .45)) { pushToast('No clear way to this vehicle. Walk around the obstacle and try again.', 'park', true); return; }
  if (player.vkind) setVehicle(player, null, 0);
  player.x = p.bx; player.z = p.bz; player.dir = p.dir;
  setVehicle(player, p.kind, 0, p.mesh);
  p.mesh.visible = true; p.col.off = true; invalidateTaxiNavigation(); player.pk = p; player._parkEntry = (player._parkEntry || 0) + 1;
  $('btn-ride').classList.add('is-on');
  pushToast('Driving the ' + VEH[p.kind].label + '. Tap Get out to park it here. Local to this page.', 'park', true);
  ping();
}
function releaseParked(nextKind) {
  const p = player.pk; if (!p) return;
  if(!player._parkClaimLost){p.bx=player.x;p.bz=player.z;p.dir=player.dir;p.col.x=p.bx;p.col.z=p.bz;p.leftHere=true;}
  player.pk = null; player.veh = null; state.selfPv = null; state.selfPvIgnore = Date.now() + 4000;
  if (!nextKind) {
    const f = player.dir, rx = Math.cos(f), rz = -Math.sin(f);
    for (const s of [2.4, -2.4]) {
      const x = player.x + rx * s, z = player.z + rz * s, [cx, cz] = worldData.clamp(x, z);
      if (Math.abs(cx - x) > .01 || Math.abs(cz - z) > .01) continue;
      if (!clearVehicleExit(worldData,player.x,player.z,x,z,p.col)) continue;
      player.x = x; player.z = z; break;
    }
  }
  if (FLYK.has(p.kind)) player.gas = 1;
  p.mesh.position.set(p.bx, worldData.groundY(p.bx,p.bz), p.bz); p.mesh.rotation.y = p.dir; p.mesh.visible = !parkedBusy(p); p.col.off = parkedBusy(p); invalidateTaxiNavigation();
  if (!nextKind) clearOfParked(p);
  $('btn-ride').classList.remove('is-on');
  if (!nextKind&&!player._parkClaimLost) pushToast(VEH[p.kind].label + ' parked here. Walk up to get back in. This page only.', 'park', true);
}
function clearOfParked(p) {
  const m = p.mesh; m.updateMatrixWorld(true);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const c = Math.cos(p.dir), sn = Math.sin(p.dir);
  m.traverse(o => { if (!o.geometry) return; o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox, e = o.matrixWorld.elements;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const dx = e[0] * x + e[4] * y + e[8] * z + e[12] - p.bx, dz = e[2] * x + e[6] * y + e[10] * z + e[14] - p.bz;
      const lx = c * dx - sn * dz, lz = sn * dx + c * dz; x0 = Math.min(x0, lx); x1 = Math.max(x1, lx); z0 = Math.min(z0, lz); z1 = Math.max(z1, lz); } });
  const dx = player.x - p.bx, dz = player.z - p.bz, lx = c * dx - sn * dz, lz = sn * dx + c * dz, M = .55;
  if (lx < x0 - M || lx > x1 + M || lz < z0 - M || lz > z1 + M) return;
  const cand = [[x1 + M + .3, lz], [x0 - M - .3, lz], [lx, z1 + M + .3], [lx, z0 - M - .3]];
  for (const [nx, nz] of cand) {
    const x = p.bx + c * nx + sn * nz, z = p.bz - sn * nx + c * nz, [cx, cz] = worldData.clamp(x, z);
    if (Math.abs(cx - x) > .01 || Math.abs(cz - z) > .01) continue;
    if (!clearVehicleExit(worldData,player.x,player.z,x,z,p.col)) continue;
    player.x = x; player.z = z; return;
  }
}
function updateParked() {
  if (!parked.length || !player) { if (parkMarker) parkMarker.visible = false; return; }
  const me = state.account && state.account.playerId;
  for (const p of parked) {
    if (player.pk === p) continue;
    const busy = parkedBusy(p); p.mesh.visible = !busy; if(p.col.off!==busy){p.col.off=busy;invalidateTaxiNavigation();}
  }
  if (player.pk) for (const [id, R] of remotes) if (R.pv === player.pk.id && me && id < me) { loseParkedClaim('Someone else got in first.'); break; }
  { const fl = FLYK.has(player.vkind); document.body.classList.toggle('lk-flying', fl); document.body.classList.toggle('lk-riding', !!player.vkind); { const g = $('gas'); if (g) { g.style.display = fl ? '' : 'none'; if (fl) { const v = Math.round((player.gas == null ? 1 : player.gas) * 100), a = Math.round(player.alt || 0); g.firstElementChild.style.width = v + '%'; const t = v + '% · ' + a + ' m'; if (g.lastElementChild.textContent !== t) g.lastElementChild.textContent = t; g.setAttribute('aria-label', 'Thrust gas ' + v + ' percent, altitude ' + a + ' meters'); g.classList.toggle('low', v < 20); } } } for (const id of ['btn-fup', 'btn-fdown']) { const e = $(id); if (e) e.style.display = fl ? '' : 'none'; } }
  const b = $('btn-enter'); if (!b) return;
  const swim = !player.vkind && worldData.inSwim && worldData.inSwim(player.x, player.z); // 118t: pool OR sea swim band
  if (player.pk||player.veh&&player.vkind!=='boat'&&!state.taxi) { markParked(null); b.style.display = ''; b.textContent = 'Get out'; }
  else if (!player.vkind && !swim && !state.taxi) { const p = nearestParked(); markParked(p); if (p) { b.style.display = ''; b.textContent = 'Get in: ' + VEH[p.kind].label.replace(/ \(.*$/, ''); } else b.style.display = 'none'; }
  else { markParked(null); b.style.display = 'none'; }
}
function vehicleExitPoint(){
 const ft=VEH_FOOT[player.vkind]||[1.1,2],f=player.dir,c=Math.cos(f),sn=Math.sin(f);
 for(const[a,b]of [[ft[0]+.9,0],[-ft[0]-.9,0],[0,ft[1]+.9],[0,-ft[1]-.9],...[1,-1].flatMap(sx=>[1,-1].map(sz=>[sx*(ft[0]+.9),sz*(ft[1]+.9)]))]){
  const x=player.x+c*a+sn*b,z=player.z-sn*a+c*b,[cx,cz]=worldData.clamp(x,z);
  if(Math.abs(cx-x)>.01||Math.abs(cz-z)>.01||worldData.inSwim?.(x,z))continue;
  if(worldData.colliders.some(q=>!q.off&&!q.wallEast&&q!==player.pk?.col&&(q.hw!==undefined?Math.abs(x-q.x)<q.hw+.55&&Math.abs(z-q.z)<q.hd+.55:Math.hypot(x-q.x,z-q.z)<q.r+.55)))continue;
  if(!clearVehicleExit(worldData,player.x,player.z,x,z,player.pk?.col))continue;
  return{x,z};
 }return null;
}
let localParkSeq=0;
function parkCurrentVehicle(){
 if(!player?.veh||player.vkind==='boat'||state.taxi)return false;
 if((player.alt||0)>.3){pushToast('Land first, then get out.','park');return false;}
 const exit=vehicleExitPoint();if(!exit){pushToast('No clear place to get out here. Move to open ground and try again.','park',true);return false;}
 if(!player.pk){const col={x:player.x,z:player.z,r:player.vkind==='bike'?.9:1.9,off:true},p={id:'local-'+(++localParkSeq),kind:player.vkind,bx:player.x,bz:player.z,dir:player.dir,mesh:player.veh,col,localDrop:true};parked.push(p);worldData.colliders.push(col);player.pk=p;}
 setVehicle(player,null,0);player.x=exit.x;player.z=exit.z;state._resetInput?.();updateParked();return true;
}
function useParkedButton() { if (!player || state.journey || state.transit) return;if(player.pk||player.veh&&player.vkind!=='boat'&&!state.taxi){parkCurrentVehicle();ping();}else enterParked(); }

/* ---------- Update 150: piloted inter-city crossings (design + isolation requirements: dev/TRAVEL-DESIGN.md) ----------
   LABELLED SCHEMATIC open sea/sky - NOT real route geography. Local-only v1: no shared transit presence;
   the broadcast stays the frozen departure snapshot (the origin avatar stands at the gate until arrival). */
function loadTransit(dest, apIdx, kind, label) {
 document.body.classList.add('lk-crossing-scene');
 worldSnapshotStale=false;if(worldConnection)worldConnection.hidden=true;
  state._resetInput?.();
  if(V.joining&&!V.on)voiceLeave(); // a pending permission/join belongs to the departure scene
  document.querySelectorAll('#toasts [data-key="district-welcome"]').forEach(n=>n.remove()); //284 leaving Kerala clears its district welcome
  clearStageEffects();liveShow=null;liveShowT=0;liveShowSeq++;
  cam._sideAmount=0;if(cam._sideOffset)cam._sideOffset.set(0,0,0); //249 new camera basis
  // Same teardown/restore ordering as loadCity, incl. the 149 occRestore path.
  if (state.taxi) cancelTaxi();
  if (player && player.pk) setVehicle(player, null, 0); else occRestore();
  if (worldData && worldData.group) { scene.remove(worldData.group); disposeVehicleModel(worldData.group); }
  for (const p of pickups) { scene.remove(p.model); disposeVehicleModel(p.model); p.label.el.remove(); } pickups.length = 0;
  for (const b of balls) { scene.remove(b.mesh); disposeVehicleModel(b.mesh); } balls = [];
  for (const R of remotes.values()) { if (R.veh) { scene.remove(R.veh); disposeVehicleModel(R.veh); } scene.remove(R.group); disposeModel(R.group); R.tag.el.remove(); }
  remotes.clear();
  clearParked();
  state.transit = { kind, dest, apIdx, label, from: state.city, snap: { x: player.x, z: player.z, dir: player.dir } };
  worldData = buildTransit(scene, kind, dest);
  { const h = document.querySelector('.lk-hints'); if (h) { if (!state._hints0) state._hints0 = h.innerHTML; h.innerHTML = kind === 'air'
    ? '<span>WASD to steer</span><span class="lk-dot">·</span><span>Space to climb</span><span class="lk-dot">·</span><span>X to descend</span><span class="lk-dot">·</span><span>Reach the beacon</span>'
    : kind === 'road'
    ? '<span>WASD to drive</span><span class="lk-dot">·</span><span>Follow the road</span><span class="lk-dot">·</span><span>Reach the beacon</span>'
    : '<span>WASD to sail</span><span class="lk-dot">·</span><span>Reach the beacon</span>'; } // 150: crossing controls replace the on-foot hints
    for (const id of ['btn-run', 'btn-jump', 'btn-sit', 'btn-ride']) { const b = $(id); if (b) b.style.display = 'none'; }
    $('toasts').innerHTML = ''; // 150e: no stale journey toast (e.g. a previous "Turned back") survives into a new crossing
    { const pn = $('presence-num'); if (pn) { if (!state._pres0) state._pres0 = { n: pn.textContent }; pn.textContent = '1'; const dim = pn.parentElement && pn.parentElement.querySelector('.lk-pill-dim'); if (dim) { if (!state._presDim0) state._presDim0 = dim.textContent; dim.textContent = 'on this crossing'; } } } } // 150e: crossing is local-only - no shared-presence implication
  scene.background.set(worldData.sky); scene.fog.color.set(worldData.fog);
  sun.color.set(worldData.sun[0]); sun.intensity = worldData.sun[1];
  setVehicle(player, kind === 'air' ? 'flyster' : kind === 'road' ? 'car' : 'boat', 0);
  player.gas = 1;
  player.x = kind === 'road' ? roadX(380, roadPhase(dest)) : 0; player.z = 380; player.dir = Math.PI / 2; // facing -z, toward the beacon
  player.alt = kind === 'air' ? 18 : 0;
  cam.yaw = Math.PI; cam.pitch = .3; cam.dist = 16;
  cam.target.set(player.x, 3, 380);
  $('brand-city').textContent = (kind === 'air' ? 'Flight to ' : kind === 'road' ? 'Drive to ' : 'Crossing to ') + label;
  transitSound(true, kind);
  ping();
}
function arriveTransit() {
  { const h = document.querySelector('.lk-hints'); if (h && state._hints0) h.innerHTML = state._hints0; for (const id of ['btn-run', 'btn-jump', 'btn-sit', 'btn-ride']) { const b = $(id); if (b) b.style.display = ''; } const pn = $('presence-num'); if (pn) { if (state._pres0) { pn.textContent = state._pres0.n; state._pres0 = null; } const dim = pn.parentElement && pn.parentElement.querySelector('.lk-pill-dim'); if (dim && state._presDim0) { dim.textContent = state._presDim0; state._presDim0 = null; } } } // 150: restore on-foot HUD + presence pill (pollWorld refreshes the count)
  const t = state.transit; if (!t) return; state.transit = null;
  transitSound(false);
  setVehicle(player, null, 0); player.alt = 0; // the route vehicle never persists into the destination city
  enterPlace(t.dest, placeName(t.dest));
  const g = t.kind === 'air' ? ((worldData.airports && worldData.airports[t.apIdx || 0]) || worldData.airport) : t.kind === 'road' ? worldData.roadGate : worldData.ferry;
  if (g) { const [ax, az] = worldData.clamp ? worldData.clamp(g.arrive[0], g.arrive[1]) : g.arrive; player.x = ax; player.z = az; player.group.position.set(ax, worldData.groundY(ax, az), az); if (g.yaw !== undefined) cam.yaw = g.yaw; cam.target.set(ax, 1.5, az); }
  chime([392, 523, 659], .35);
  ping(); pollWorld();
}
function abortTransit() {
  { const h = document.querySelector('.lk-hints'); if (h && state._hints0) h.innerHTML = state._hints0; for (const id of ['btn-run', 'btn-jump', 'btn-sit', 'btn-ride']) { const b = $(id); if (b) b.style.display = ''; } const pn = $('presence-num'); if (pn) { if (state._pres0) { pn.textContent = state._pres0.n; state._pres0 = null; } const dim = pn.parentElement && pn.parentElement.querySelector('.lk-pill-dim'); if (dim && state._presDim0) { dim.textContent = state._presDim0; state._presDim0 = null; } } } // 150: restore on-foot HUD + presence pill (pollWorld refreshes the count)
  const t = state.transit; if (!t) return; state.transit = null;
  transitSound(false);
  setVehicle(player, null, 0); player.alt = 0;
  loadCity(t.from);
  const [ax, az] = worldData.clamp ? worldData.clamp(t.snap.x, t.snap.z) : [t.snap.x, t.snap.z];
  player.x = ax; player.z = az; player.dir = t.snap.dir; player.group.position.set(ax, worldData.groundY(ax, az), az);
  cam.target.set(ax, 1.5, az);
  pushToast('Turned back - still in ' + placeName(t.from) + '.', null, true);
  ping(); pollWorld();
}
function startCrossing(kind, dest, apIdx, label) {
  if (state.journey || state.transit || nearGate()!==kind) return;
  $('panel-gate').hidden = true; setPanel('none'); closeRideSheets();
  loadTransit(dest, apIdx, kind, label || placeName(dest));
  pushToast(kind === 'air' ? 'Taking the controls - fly to the beacon.' : kind === 'road' ? 'Taking the wheel - follow the road to the beacon.' : 'Taking the helm - sail to the beacon.', null, true);
}

/* ---------- travel (Little World) ---------- */
function loadCity(id) {
 bumpGoal('city', id);
 clothingAction.hidden=true;
 document.body.classList.remove('lk-crossing-scene');
 closeGate();
 worldSnapshotStale=false;if(worldConnection)worldConnection.hidden=true;
  state._resetInput?.();
  if(!state._journeyGo)cancelJourney();
  closeRideSheets();
  document.querySelectorAll('#toasts [data-key="district-welcome"]').forEach(n=>n.remove()); //284 old district identity cannot follow a world change
  clearStageEffects();liveShow=null;liveShowT=0;liveShowSeq++;
  if(player && player.vkind)setVehicle(player,null,0); //272 release old vehicle before its world/park bays are torn down
  //249 a world load positions the camera afresh: no old shoulder offset belongs to the new world.
  cam._sideAmount=0;if(cam._sideOffset)cam._sideOffset.set(0,0,0);
  state._protoPrague = false; /* 168a: the preview flag dies with the world it described - traveling onward restores normal city behavior */
  { const gl = document.querySelector('.lk-goal'); if (gl) gl.style.display = ''; const hs = document.querySelector('.lk-hints span'); if (hs && state._protoHints) { hs.textContent = state._protoHints; state._protoHints = null; } } /* 175: restore host HUD texts the preview replaced */
  if (state._protoPres) { const pn = $('presence-num'); if (pn) { pn.textContent = state._protoPres.n; const dim = pn.parentElement && pn.parentElement.querySelector('.lk-pill-dim'); if (dim && state._protoPres.d) dim.textContent = state._protoPres.d; } state._protoPres = null; } // 170: restore the real presence pill
  if (worldData && worldData.group) { scene.remove(worldData.group); disposeVehicleModel(worldData.group); }
  for (const p of pickups) { scene.remove(p.model); disposeVehicleModel(p.model); p.label.el.remove(); }
  pickups.length = 0;
  for (const b of balls) { scene.remove(b.mesh); disposeVehicleModel(b.mesh); } balls = []; // 118v
  for (const R of remotes.values()) { if (R.veh) { scene.remove(R.veh); disposeVehicleModel(R.veh); } scene.remove(R.group); disposeModel(R.group); R.tag.el.remove(); }
  remotes.clear();
  const prevCity = state.city;
  if(prevCity&&prevCity!==id&&V.joining&&!V.on)voiceLeave();
  state.city = id; state.districtIdx = -1; state._round = undefined;
  if (id !== 'kerala') { cam.pitch = .24; cam.dist = 12; } //614 mobile starts closer too; wheel/drag remain available
  if (state.taxi) cancelTaxi();
  if (player && player.pk) setVehicle(player, null, 0);
  clearParked();
  const _kids = new Set(scene.children);
  try { worldData = applyDuskGrade(id === 'kerala' ? buildWorld(scene) : buildCity(scene, id)); }
  catch (err) { /* fault containment: a broken city builder must not leave an empty scene. Drop whatever it half-added, then fall back to the Hub (or rethrow if the Hub itself fails) */
    console.error('city build failed', id, err);
    for (const c of [...scene.children]) if (!_kids.has(c)) { scene.remove(c); disposeVehicleModel(c); }
    worldData = null;
    if (id === 'elysiumhub' || id === 'kerala') throw err;
    pushToast('That city could not load. Taking you to the Hub.', null, true);
    return loadCity('elysiumhub');
  }
  if (!state.monsoon) { scene.background.set(worldData.sky || DUSK_SKY); scene.fog.color.set(worldData.fog || DUSK_FOG); }
  sun.color.set(worldData.sun ? worldData.sun[0] : '#ffc98f'); sun.intensity = state.monsoon ? .8 : (worldData.sun ? worldData.sun[1] : 1.72); // per-city climate tint (design inspiration), monsoon override preserved
  if (id === 'kerala') {
    const zc = districtZone(state.account && state.account.district >= 0 ? state.account.district : 3).zc;
    spawnPlayer(-20, zc + 8); seedPickups(-20, zc + 8, 10, 26); parkAirportAircraft(); // Dec 3 (Main 1:07): kerala skips street parking but its four airports still get their aircraft
  } else {
    spawnPlayer(worldData.spawn.x, worldData.spawn.z); seedPickups(null, null, 40, 0); buildParked(); buildBalls(); buildWaves(); /* 118v, 118x */
  }
  state._cityGen = (state._cityGen || 0) + 1; state._pickupsReady = false; // generation guard: responses from before this load must not touch this city
  state._pingAckGen = (state.account && state.account.token) ? -1 : state._cityGen; // logged-in: collects gate on the arrival ping ack; logged-out: nothing to ack
  state._collectHoldUntil = Date.now() + 1500; // UX-only: no instant auto-collect at the spawn point after travel
  syncPickups();
  { const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    camera.position.set(cam.target.x - Math.sin(cam.yaw) * cp * cam.dist, cam.target.y + sp * cam.dist, cam.target.z - Math.cos(cam.yaw) * cp * cam.dist); camera.lookAt(cam.target); }
  state._trav = null; if (id !== 'kerala' && LANDMARK_NAMES[id]) spawnTraveler(id);
  $('brand-city').textContent = id === 'kerala' ? 'Kerala' : CITY_DEFS[id].name;
  ping(); pollWorld();
}
const PLACE_LL = { elysiumhub: [0, 0] /* symbolic: the Hub is not a real place, pinned at 0,0 on the map */, kerala: [10.5, 76.3], mumbai: [19.08, 72.88], delhi: [28.61, 77.21], dubai: [25.2, 55.27], london: [51.51, -0.13], paris: [48.86, 2.35], newyork: [40.71, -74.01], tokyo: [35.68, 139.69], sydney: [-33.87, 151.21], rio: [-22.91, -43.17], cairo: [30.04, 31.24], capetown: [-33.92, 18.42], singapore: [1.35, 103.82], istanbul: [41.01, 28.98], rome: [41.9, 12.5], berlin: [52.52, 13.4], moscow: [55.75, 37.62], beijing: [39.9, 116.4], seoul: [37.57, 126.98], bangkok: [13.76, 100.5], hongkong: [22.32, 114.17], losangeles: [34.05, -118.24], mexicocity: [19.43, -99.13], buenosaires: [-34.6, -58.38], toronto: [43.65, -79.38], madrid: [40.4169, -3.7033], lisbon: [38.72528, -9.15], amsterdam: [52.37278, 4.89361], marrakesh: [31.63, -8.00889], lima: [-12.06, -77.0375], bogota: [4.711, -74.072], bogotadowntown: [4.59796, -74.07524], lagosisland: [6.4508, 3.3902], /* Update 123: district pin at the SOURCED Primatial Cathedral coordinate (MediaWiki API) - the real district position, explicit on the map */ /* pin coordinate sourced 29 Oct 2026: 4.7110 N, 74.0720 W (30yearweather.com/bogota; corroborated worldcitiesencyclopedia.com/city/bogota-colombia) */ auckland: [-36.8485, 174.7633], lagos: [6.455, 3.394], stockholm: [59.3294, 18.0687], kualalumpur: [3.14778, 101.69528], /* pin coordinate sourced 29 Oct 2026: 3.14778 N, 101.69528 E (en.wikipedia.org/wiki/Kuala_Lumpur; corroborated geodatos.net/en/coordinates/malaysia/kuala-lumpur 3.1412 N, 101.68653 E) */ /* pin coordinate sourced 29 Oct 2026: 59.32938 N, 18.06871 E (geonames.org/2673730/stockholm; corroborated en.wikipedia.org/wiki/Stockholm 59.32944 N, 18.06861 E) */ /* pin coordinate sourced 29 Oct 2026: 6.45407 N, 3.39467 E (geodatos.net/en/coordinates/nigeria/lagos; corroborated en.wikipedia.org/wiki/Lagos 6.45611 N, 3.39361 E; coordmap.com's 6.5244 N disagrees, not used) */ /* pin coordinate sourced 29 Oct 2026: 36.8485 S, 174.7633 E (longitude-latitude-maps.com/city/153_8,Auckland,Auckland,New+Zealand; corroborated en.wikipedia.org/wiki/Auckland 36.8492 S, 174.7653 E) */ nairobi: [-1.28639, 36.81722], jakarta: [-6.18, 106.83], athens: [37.98, 23.73] };
function enterPlace(id, name) {
  if (state.journey && !state._journeyGo) return;
  if (id !== state.city) { loadCity(id); pushToast('Welcome to ' + name, null, true); chime([392, 523, 659], .35); }
  try { localStorage.setItem('lk.lastCity', id); } catch {}
  try { const rc = JSON.parse(localStorage.getItem('vagro.pref.recent') || '[]').filter(x => x !== id && x !== 'elysiumhub'); if (id !== 'elysiumhub') rc.unshift(id); localStorage.setItem('vagro.pref.recent', JSON.stringify(rc.slice(0, 4))); } catch {}
  setPanel('none');
}

/* ---------- airports and ferries (free, in-game, no booking) ---------- */
const PLANE_SVG = '<svg viewBox="0 0 120 56"><ellipse cx="58" cy="30" rx="48" ry="8" fill="#f4f1e6"/><path d="M104 30 L118 22 L112 31 Z" fill="#f4f1e6"/><path d="M12 30 L2 14 L16 22 Z" fill="#e8452c"/><path d="M50 30 L72 6 L80 6 L68 30 Z" fill="#e8452c"/><path d="M50 32 L72 52 L80 52 L68 32 Z" fill="#c93a24"/><g fill="#2a4a66"><rect x="30" y="26" width="4" height="4"/><rect x="38" y="26" width="4" height="4"/><rect x="92" y="26" width="6" height="4"/></g></svg>';
const SHIP_SVG = '<svg viewBox="0 0 120 56"><path d="M4 34 H116 L102 50 H20 Z" fill="#1f4f7a"/><rect x="26" y="22" width="62" height="12" fill="#f2f0e6"/><rect x="34" y="12" width="36" height="10" fill="#f2f0e6"/><rect x="62" y="4" width="8" height="8" fill="#e8b923"/><g fill="#2a4a66"><rect x="30" y="25" width="6" height="4"/><rect x="42" y="25" width="6" height="4"/><rect x="54" y="25" width="6" height="4"/><rect x="66" y="25" width="6" height="4"/><rect x="40" y="15" width="6" height="4"/><rect x="52" y="15" width="6" height="4"/></g><path d="M0 52 Q15 46 30 52 T60 52 T90 52 T120 52" stroke="#bfe4f0" stroke-width="3" fill="none"/></svg>';
const CAR_SVG = '<svg viewBox="0 0 120 56"><path d="M14 38 L22 22 H84 L100 38 Z" fill="#e8452c"/><rect x="8" y="36" width="104" height="10" rx="4" fill="#c93a24"/><rect x="30" y="25" width="22" height="10" fill="#bfe4f0"/><rect x="58" y="25" width="22" height="10" fill="#bfe4f0"/><circle cx="30" cy="47" r="7" fill="#22282e"/><circle cx="30" cy="47" r="3" fill="#8a929a"/><circle cx="90" cy="47" r="7" fill="#22282e"/><circle cx="90" cy="47" r="3" fill="#8a929a"/></svg>';
const ROAD_LINKS = { // land-corridor network (Main 11:17 'all cities that are connected in lands'): direct highway links only where the real world has a land/causeway/bridge route; overseas pairs stay air/sea. Hub is the symbolic home, linked as the entry point.
  elysiumhub: ['mumbai', 'dubai'], mumbai: ['elysiumhub', 'delhi', 'kerala'], delhi: ['mumbai', 'bangkok'], bangkok: ['delhi', 'kualalumpur'], kualalumpur: ['bangkok', 'singapore'], singapore: ['kualalumpur'], dubai: ['elysiumhub'],
  paris: ['london', 'amsterdam', 'madrid', 'rome'], london: ['paris'], amsterdam: ['paris', 'berlin'], berlin: ['amsterdam', 'moscow'], moscow: ['berlin'],
  madrid: ['paris', 'lisbon'], lisbon: ['madrid'], rome: ['paris'], athens: ['istanbul'], istanbul: ['athens'],
  cairo: ['nairobi'], nairobi: ['cairo', 'lagos', 'capetown'], lagos: ['nairobi', 'lagosisland'], lagosisland: ['lagos'], capetown: ['nairobi'],
  toronto: ['newyork'], newyork: ['toronto', 'losangeles'], losangeles: ['newyork', 'mexicocity'], mexicocity: ['losangeles'],
  bogota: ['bogotadowntown', 'lima'], bogotadowntown: ['bogota'], lima: ['bogota', 'buenosaires'], buenosaires: ['lima', 'rio'], rio: ['buenosaires'],
  kerala: ['mumbai'] };
// Americas batch: Toronto-New York-LA-Mexico City follows the real interstate/Pacific corridor; Bogota-Downtown is the city-district road; Bogota-Lima-Buenos Aires-Rio follows the Pan-American/Mercosur corridors. NO North<->South America link: the Darien gap has no road, and no island links (tokyo, sydney, auckland, jakarta stay air/sea).
// Africa batch: Lagos-Lagos Island is the real bridge; Lagos-Nairobi follows the Lagos-Mombasa corridor; Cairo-Nairobi-Cape Town is the Cape to Cairo highway. Marrakesh has no open land route to any other listed city (Morocco-Algeria border is closed) and stays air/sea.
// Europe batch: london via the Channel Tunnel, the rest are real overland borders. Stockholm has no land route to any other listed city (Baltic in the way) and stays air/sea; Athens<->Istanbul is the real Greece-Turkey border drive.
const placeName = id => id === 'kerala' ? 'Kerala' : (CITY_DEFS[id] ? CITY_DEFS[id].name : id);
const isCoastal = id => id === 'kerala' || !!(CITY_DEFS[id] && CITY_DEFS[id].water);
function nearGate() {
  if (!player || !worldData || player.vkind || state.taxi || state.journey || state.transit) return null; // 150
  for (const [k, g] of [...(worldData.airports || (worldData.airport ? [worldData.airport] : [])).map(a => ['air', a]), ['sea', worldData.ferry], ['road', worldData.roadGate]]) if (g && Math.hypot(player.x - g.x, player.z - g.z) < g.r) { state._gateHere = g; return k; }
  return null;
}
function updateGate() {
  const b = $('btn-gate'); if (!b) return;
  if (state.transit) { b.style.display = ''; b.textContent = 'Turn back'; return; } // 150
  const k = nearGate();
  if (k !== state._gate) { state._gate = k; }
  if (!k) { b.style.display = 'none'; return; }
  b.style.display = ''; b.textContent = k === 'air' ? 'Fly somewhere' : k === 'road' ? 'Drive somewhere' : 'Take the ferry';
}
function closeGate(){$('panel-gate').hidden=true;document.body.classList.remove('lk-gate-open');state._resetInput?.();}
function openGate(kind) {
  closeRideSheets();state._resetInput?.();
  const sourceWorld=worldData,sourceCity=state.city,sourceGen=state._cityGen,sourceAccount=state.account?.playerId;
  const current=()=>worldData===sourceWorld&&state.city===sourceCity&&state._cityGen===sourceGen&&state.account?.playerId===sourceAccount&&!$('panel-gate').hidden;
  const list = $('gate-list'); list.innerHTML = '';
  $('gate-eyebrow').textContent = kind === 'air' ? 'AIRPORT' : kind === 'road' ? 'HIGHWAY' : 'FERRY';
  $('gate-title').textContent = kind === 'air' ? 'Where to?' : kind === 'road' ? 'Where to by road?' : 'Where to by sea?';
  $('gate-sub').textContent = (kind === 'air' ? 'Short flight, about six seconds.' : kind === 'road' ? 'A real drive through changing country - meadows, hills and a mountain pass. Pilot it myself recommended.' : 'A slower sailing, about ten seconds. Ferries run between coastal places only.') + ' Free, in-game only. No tickets or booking.';
  // Kerala has four international airports (Kannur, Kozhikode, Kochi, Thiruvananthapuram); each is its own destination
  const KAP = [['Kannur', 'CNN'], ['Kozhikode', 'CCJ'], ['Kochi', 'COK'], ['Thiruvananthapuram', 'TRV']];
  const here = state._gateHere;
  const dests = [];
  if (kind === 'road') { for (const id of (ROAD_LINKS[state.city] || [])) dests.push([id, 0, placeName(id), 'Highway gate']); }
  for (const id of kind === 'road' ? [] : ['kerala', ...Object.keys(CITY_DEFS)]) {
    if (kind === 'sea') { if (id !== state.city && isCoastal(id)) dests.push([id, 0, placeName(id), 'Ferry dock']); continue; }
    if (id === 'kerala') KAP.forEach(([n, c], i) => { const wa = state.city === 'kerala' && worldData.airports && worldData.airports[i]; if (wa && here && wa.x === here.x && wa.z === here.z) return; dests.push([id, i, 'Kerala: ' + n, 'Airport ' + c]); });
    else if (id !== state.city) { const ap = CITY_AIRPORTS[id]; dests.push([id, 0, placeName(id), ap ? ap.code + ' \u00b7 ' + ap.name : 'Airport']); }
  }
  dests.sort((a, b) => a[2].localeCompare(b[2]));
  if (!isCoastal(state.city) && kind === 'sea') { list.innerHTML = '<li class="lk-sub">No ferry from here.</li>'; }
  if (kind === 'road' && !dests.length) { list.innerHTML = '<li class="lk-sub">No road link from here yet.</li>'; }
  for (const [id, ai, label, sub] of dests) {
    const li = document.createElement('li'), b = document.createElement('button'); b.className = 'lk-city';
    b.innerHTML = '<strong>' + esc(label) + '</strong><span>' + esc(sub) + '</span>';
    b.onclick = () => { if(!current())return;const pi = $('gate-pilot'); if (pi && pi.checked) startCrossing(kind, id, ai, label); else startJourney(kind, id, ai, label); }; li.appendChild(b); list.appendChild(li); // 150: pilot-it-myself toggle
  }
  let filter=$('gate-search'),results=$('gate-results');
  if(!filter){filter=document.createElement('input');filter.id='gate-search';filter.type='search';filter.className='lk-taxisearch';filter.setAttribute('aria-label','Search flight or ferry destinations');results=document.createElement('p');results.id='gate-results';results.className='lk-sub';results.setAttribute('role','status');list.before(filter,results);}
  filter.placeholder=kind==='air'?'Search destination or airport code':kind==='road'?'Search road destination':'Search ferry destination';filter.value='';
  const filterStops=()=>{const query=filter.value.trim().toLocaleLowerCase(),stops=[...list.children].filter(li=>li.querySelector('button'));let shown=0;for(const li of stops){const match=!query||li.textContent.toLocaleLowerCase().includes(query);li.hidden=!match;if(match)shown++;}results.textContent=shown?'Showing '+shown+' of '+stops.length+' destinations.':'No destinations match. Try another name'+(kind==='air'?' or airport code':'')+'.';};
  filter.oninput=filterStops;filterStops();
  $('panel-gate').hidden = false;document.body.classList.add('lk-gate-open');
  if (state.account && state.account.token) api('/players/' + state.account.playerId + '/events').then(d => {
    if(!current())return;const mine = d.mine || [];
    if (mine.length) { const w = document.createElement('li'); w.className = 'lk-sub'; w.textContent = 'You are hosting a show in ' + placeName(mine[0].city) + '. If you are away from that city for more than 3 minutes it ends.'; list.prepend(w); }
  }).catch(() => {});
}
let journeyVersion=0,journeyCancel=null;
function cancelJourney(){journeyVersion++;if(journeyCancel){journeyCancel();journeyCancel=null;}state.journey=false;$('journey').hidden=true;}
function startJourney(kind, dest, apIdx, label) {
  if (state.journey || state.transit || nearGate()!==kind) return; state.journey = true; // 150
  $('panel-gate').hidden = true; setPanel('none'); closeRideSheets();
  const j = $('journey'), secs = kind === 'air' ? 6 : kind === 'road' ? 12 : 10, deadline = Date.now() + secs * 1000;
  j.classList.toggle('sea', kind === 'sea'); j.style.setProperty('--jt', secs + 's');
  $('j-vehicle').innerHTML = kind === 'air' ? PLANE_SVG : kind === 'road' ? CAR_SVG : SHIP_SVG; $('j-vehicle').style.animation = 'none'; void $('j-vehicle').offsetWidth; $('j-vehicle').style.animation = '';
  $('j-text').textContent = (kind === 'air' ? 'Flying to ' : kind === 'road' ? 'Driving to ' : 'Sailing to ') + (label || placeName(dest));
  $('j-sub').textContent = kind === 'air' ? 'Fasten your seatbelt.' : kind === 'road' ? 'Watch the country change.' : 'Enjoy the sea breeze.';
  j.hidden = false; chime([330, 392, 494], .3);
  const version=++journeyVersion,sourceWorld=worldData,sourceGen=state._cityGen;
  let back=$('j-back');if(!back){back=document.createElement('button');back.id='j-back';back.type='button';back.className='lk-btn lk-btn-ghost';back.style.cssText='position:relative;margin-top:18px;min-height:44px';back.textContent='Turn back';j.append(back);}back.hidden=false;
  back.onclick=()=>{if(version!==journeyVersion||!state.journey||worldData!==sourceWorld||state._cityGen!==sourceGen)return;cancelJourney();state._resetInput?.();pushToast('Trip cancelled. Still in '+placeName(state.city)+'.','journey');};
  let done = false,timer;
  const cleanup=()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',onVis);};
  journeyCancel=cleanup;
  const finish = () => {
    if(done||version!==journeyVersion)return;
    if(worldData!==sourceWorld||state._cityGen!==sourceGen){cancelJourney();return;}
    done=true;back.hidden=true;cleanup();journeyCancel=null;
    try {
      state._journeyGo = true; enterPlace(dest, placeName(dest)); state._journeyGo = false;
      const g = kind === 'air' ? ((worldData.airports && worldData.airports[apIdx || 0]) || worldData.airport) : kind === 'road' ? worldData.roadGate : worldData.ferry;
      if (g && player) { const [ax, az] = worldData.clamp ? worldData.clamp(g.arrive[0], g.arrive[1]) : g.arrive; player.x = ax; player.z = az; player.group.position.set(ax, worldData.groundY(ax, az), az); if (g.yaw !== undefined) cam.yaw = g.yaw; cam.target.set(ax, 1.5, az); }
      $('j-text').textContent = 'Welcome to ' + placeName(dest);
    } catch (e) { console.error(e); state._journeyGo = false; pushToast('The trip hit a problem. You are still where you were.'); }
    setTimeout(() => { if(version===journeyVersion){$('journey').hidden = true; state.journey = false;} }, 900);
  };
  const onVis = () => { if (!document.hidden && Date.now() >= deadline) finish(); };
  document.addEventListener('visibilitychange', onVis);
  timer=setTimeout(finish, secs * 1000);
}
let evSeq=0,evActionPending=false;
function eventFeedback(text){let el=$('events-feedback');if(!el){el=document.createElement('p');el.id='events-feedback';el.className='lk-sub';el.setAttribute('role','status');$('events-list').before(el);}el.textContent=text;el.dataset.city=state.city;}
async function eventAction(path,body,message,city,gen,me){
 if(evActionPending)return;
 evActionPending=true;clearTimeout(evPoll);eventFeedback('Updating show. Please wait.');
 $('panel-events').querySelectorAll('button:not([data-close])').forEach(b=>b.disabled=true);
 const current=()=>state.panel==='events'&&city===state.city&&gen===state._cityGen&&me===state.account?.playerId;
 try{await api('/players/'+me+'/events'+path,{method:'POST',body:JSON.stringify(body||{})});if(current())eventFeedback(message||'Show updated.');}
 catch(e){if(current())eventFeedback(String(e.message||'Could not update the show. Try again.'));}
 finally{evActionPending=false;if(!current())eventFeedback('');renderEvents();}
}

let evPoll = 0, evKind = 'open-stage', evStart = 0;
const EV_STARTS = [['Now', 0], ['In 15 min', 15], ['In 1 hour', 60]];
async function renderEvents() {
  clearTimeout(evPoll);
  if (state.panel !== 'events') return;
  if(evActionPending){eventFeedback('Updating show. Please wait.');return;}
  const seq=++evSeq,city=state.city,gen=state._cityGen,me=state.account&&state.account.playerId;
  const current=()=>seq===evSeq&&state.panel==='events'&&city===state.city&&gen===state._cityGen&&me===(state.account&&state.account.playerId);
  const list = $('events-list'), host = $('events-host');
  let data;
  host.querySelectorAll('button,select,input').forEach(b=>b.disabled=true);list.querySelectorAll('button').forEach(b=>b.disabled=true);
  try { data = await boundedRead(state.account?'/players/'+state.account.playerId+'/events?city='+encodeURIComponent(city||'kerala'):'/events?city='+encodeURIComponent(city||'kerala')); }
  catch {if(current()){host.replaceChildren();list.replaceChildren();const li=document.createElement('li');li.className='lk-sub';li.textContent='Shows could not update. The old list is unavailable until you reconnect.';const retry=document.createElement('button');retry.type='button';retry.className='lk-btn lk-btn-ghost';retry.textContent='Retry shows';retry.onclick=()=>{if(current())renderEvents();};li.append(document.createElement('br'),retry);list.append(li);}return;}

  if(!current()||evActionPending)return;
  if($('events-feedback')?.dataset.city!==state.city)eventFeedback('');
  const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  list.innerHTML = '';
  if (!data.stage) { host.innerHTML = ''; list.innerHTML = '<li class="lk-sub">No stage in this city yet.</li>'; return; }
  host.innerHTML = '';
  const findStage=document.createElement('button');findStage.type='button';findStage.className='lk-btn lk-btn-ghost';findStage.textContent='Find stage · direct bearing';findStage.style.minHeight='44px';findStage.onclick=()=>{if(!current())return;localMap.chooseStage(state.city);};host.append(findStage);
  const kinds = Object.entries(data.kinds);
  const mkChips = (rows, cur, on) => { const d = document.createElement('div'); d.className = 'lk-chips'; rows.forEach(([k, label]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'lk-chip' + (k === cur ? ' is-on' : ''); b.textContent = label; b.onclick = () => { on(k); renderEvents(); }; d.appendChild(b); }); return d; };
  const nt = document.createElement('p'); nt.className = 'lk-sub'; nt.setAttribute('role','status');nt.textContent = (data.durable===true ? 'Show saving is available. Saved shows can return after a restart; the host has 3 minutes to return before cancellation. ' : data.durable===false ? 'Show saving is unavailable right now. Shows can still run, but unsaved changes may be lost if the game restarts. ' : 'Show saving status is unknown. Restart recovery is not confirmed. ') + 'Ended or cancelled shows expire after 10 minutes; cleanup usually follows within a minute, but may take longer while the database is unreachable. Signing up is a list - you still walk onto the stage and dance.'; host.appendChild(nt);
  const h = document.createElement('h2'); h.className = 'lk-h2'; h.textContent = 'HOST A SHOW'; host.appendChild(h);
  host.appendChild(mkChips(kinds, evKind, k => evKind = k));
  host.appendChild(mkChips(EV_STARTS.map(([l, m]) => [m, l]), evStart, m => evStart = +m));
  const go = document.createElement('button'); go.className = 'lk-btn'; go.type = 'button'; go.textContent = 'Put it on the stage';
  go.onclick = async () => {
    if(!current()){pushToast('Shows changed. Reopen Shows before choosing.');return;}
    if (!state.account) return pushToast('Join first to host a show');
    await eventAction('',{kind:evKind,city:city||'kerala',startsAt:evStart?new Date(Date.now()+evStart*60000).toISOString():'now'},'Show added.',city,gen,me);
  };
  host.appendChild(go);
  const hl = document.createElement('h2'); hl.className = 'lk-h2'; hl.textContent = 'ON THE STAGE'; host.appendChild(hl);
  if (!data.events.length) { const li = document.createElement('li'); li.className = 'lk-sub'; li.textContent = 'No shows yet. Nobody has put one on - be the first.'; list.appendChild(li); }
  for (const e of data.events) {
    const li = document.createElement('li'); li.className = 'lk-ev' + (e.status === 'live' ? ' is-live' : '');
    const t = document.createElement('strong'); t.textContent = e.title + (e.status === 'live' ? ' - on now' : '');
    const w = document.createElement('span'); w.textContent = fmt.format(new Date(e.startsAt)) + ' · ' + e.host.name + ' · ' + e.signedUpDancers + '/' + e.dancerSlots + ' signed up to dance' + (e.status === 'live' && e.onStageNow !== null ? ' · ' + e.onStageNow + ' on the stage now' : '') + ' · ' + e.audienceCount + ' signed up to watch';
    li.append(t, w);
    const row = document.createElement('div'); row.className = 'lk-ev-row';
    const act = (label,path,body,toast) => {const b=document.createElement('button');b.type='button';b.className='lk-btn lk-btn-ghost';b.textContent=label;b.onclick=()=>{if(!current()){eventFeedback('Shows changed. Reopen Shows before choosing.');return;}return eventAction('/'+e.id+'/'+path,body,toast,city,gen,me);};row.appendChild(b);};
    if (me) {
      if (e.you === 'host') act('Cancel show', 'cancel');
      else { if (e.you !== 'dancer') act('Dance in it', 'join', { role: 'dancer' }, 'You are on the list. Walk onto the stage and dance.'); if (e.you !== 'audience') act('Watch', 'join', { role: 'audience' }); if (e.you) act('Leave', 'leave'); }
    }
    if (row.children.length) li.appendChild(row);
    list.appendChild(li);
  }
  evPoll = setTimeout(renderEvents, 10000);
}
let travelSeq=0;
async function renderTravel() {
  const seq=++travelSeq;let liveStats=true;$('travel-retry')?.remove();$('travel-results').textContent='Loading places and live stats...';
  const list = $('travel-list'); list.innerHTML = '<li class="lk-sub">Loading places…</li>';
  let rows;
  try { rows = (await boundedRead('/cities')).cities; } catch { liveStats=false;rows = Object.keys(CITY_DEFS).map(id => ({ id, name: CITY_DEFS[id].name, country: '', online: 0, points: 0 })); rows.unshift({ id: 'kerala', name: 'Kerala', country: 'India', online: 0, points: 0 }); }
  if(seq!==travelSeq||state.panel!=='travel')return;
  rows = rows.map(c => c.id === 'kerala' ? Object.assign({}, c, { name: 'Kerala' }) : c).sort((a, b) => a.name.localeCompare(b.name));
  // map: land outlines only, pins only for places that are actually built
  const NS = 'http://www.w3.org/2000/svg', svg = $('world-map'); svg.innerHTML = '';
  const mk = (t, a, par) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); (par || svg).appendChild(e); return e; };
  mk('rect', { x: 0, y: 0, width: 360, height: 180, fill: '#12394a' });
  mk('path', { d: LAND_PATH, fill: '#3b6b55', stroke: 'none' });
  for (const c of rows) {
    const ll = PLACE_LL[c.id]; if (!ll) continue;
    const g = mk('g', { 'data-place-id': c.id, tabindex: 0, role: 'button', 'aria-label': 'Go to ' + c.name, style: 'cursor:pointer' });
    mk('circle', { cx: ll[1] + 180, cy: 90 - ll[0], r: c.id === state.city ? 4.2 : (c.parent ? 2.3 : 3.2), fill: c.parent ? '#12394a' : (c.id === state.city ? '#ffd23f' : '#ff8a4c'), stroke: c.parent ? '#ff8a4c' : '#fff', 'stroke-width': c.parent ? 1.2 : 0.8 }, g); /* Update 123: district pins are smaller + hollow - a district is not another city */
    mk('circle', { cx: ll[1] + 180, cy: 90 - ll[0], r: 7, fill: 'transparent' }, g);
    const go = () => enterPlace(c.id, c.name); g.onclick = go; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') go(); };
    const t = mk('title', {}, g); t.textContent = c.name + (c.parent ? ' (district of ' + (((rows.find(r => r.id === c.parent) || {}).name) || c.parent) + ')' : '');
  }
  list.innerHTML = '';
  for (const c of rows) {
    const li = document.createElement('li'); li.dataset.placeId = c.id;
    li.dataset.search = [c.name, c.country || '', LANDMARK_NAMES[c.id] || '', (STAGE_THEMES[c.id] || {}).name || ''].join(' ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
    const b = document.createElement('button'); b.className = 'lk-city' + (c.id === state.city ? ' is-here' : '') + (c.parent ? ' lk-district' : '');
    const lm = LANDMARK_NAMES[c.id];
    const st = (STAGE_THEMES[c.id] || {}).name || 'City stage';
    const live = (liveStats?(c.live || []):[]).map(k => (EVENT_KINDS || {})[k] || k);
    b.innerHTML = '<strong>' + esc(c.name) + '</strong><span>' + esc(c.parent ? ('District of ' + (((rows.find(r => r.id === c.parent) || {}).name) || c.parent) + (c.note ? ' - ' + c.note : '')) : (c.country || '')) + '</span><em>' + (lm ? esc(lm) + ' stand-in' : '') + ((state._passport && state._passport[c.id]) ? ' ★' : '') + ((state._travFound && state._travFound[c.id]) ? ' · ☺' : '') + '</em><em>' + esc(st) + (liveStats?' · ' + (c.online || 0) + ' online · ' + (c.points || 0) + ' pts':' · Live stats unavailable') + '</em>' + (live.length ? '<em class="lk-live">Live now: ' + esc(live.join(' + ')) + '</em>' : '');
    b.onclick = () => enterPlace(c.id, c.name);
    li.appendChild(b); list.appendChild(li);
  }
  const search = $('travel-search'), status = $('travel-results');
  { /* #40 recent places: up to 3 chips of the last places visited, hidden when there are none */
    $('travel-recent')?.remove(); let rc = []; try { rc = JSON.parse(localStorage.getItem('vagro.pref.recent') || '[]'); } catch {}
    rc = rc.filter(id => id !== state.city && rows.some(r => r.id === id)).slice(0, 3);
    if (rc.length) { const bar = document.createElement('div'); bar.id = 'travel-recent'; bar.className = 'lk-recent'; bar.setAttribute('aria-label', 'Recent places');
      for (const id of rc) { const r = rows.find(x => x.id === id), b = document.createElement('button'); b.type = 'button'; b.textContent = r.name; b.onclick = () => enterPlace(r.id, r.name); bar.appendChild(b); }
      $('travel-search').after(bar); }
  }
  const applySearch = () => {
    const query = search.value.trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
    const words = query.split(/\s+/).filter(Boolean), shown = new Set();
    for (const li of list.children) { const match = words.every(w => li.dataset.search.includes(w)); li.hidden = !match; if (match) shown.add(li.dataset.placeId); }
    for (const pin of svg.querySelectorAll('[data-place-id]')) { const match = shown.has(pin.dataset.placeId); pin.style.display = match ? '' : 'none'; pin.setAttribute('tabindex', match ? '0' : '-1'); }
    status.textContent = (shown.size ? shown.size + ' of ' + rows.length + ' places' : 'No places match. Try a city, country or landmark.')+(liveStats?'':' · offline catalog; live scores, people and shows unavailable. Retry live stats when connected.');
  };
  search.oninput = applySearch; applySearch();
  if(!liveStats){const retry=document.createElement('button');retry.id='travel-retry';retry.type='button';retry.className='lk-btn lk-btn-ghost';retry.textContent='Retry live stats';retry.onclick=()=>{if(seq===travelSeq&&state.panel==='travel')renderTravel();};status.after(retry);}
}
function renderTrails() {
  const list = $('trail-list');
  list.replaceChildren();
  const wallet = window.LWElysium?.collection?.();
  const visited = city => {
    try { return savedVisit(localStorage, state.account?.playerId, city); } catch { return false; }
  };
  for (const trail of trails) {
    const { stops, count, next } = trailProgress(trail, state._passport || {}, wallet?.cities || [], visited);
    const row = document.createElement('article');
    const title = document.createElement('strong'), detail = document.createElement('p');
    title.textContent = next ? trail.name + ' · ' + count + '/' + stops.length : '★ ' + trail.name + ' badge';
    detail.textContent = stops.map(s => (s.collected ? '✓ ' : '') + placeName(s.city)).join(' · ');
    const art = document.createElement('div'); art.className = 'trail-art-wrap'; art.innerHTML = trailBadge(trail.name, !next, count, stops.length);
    const txt = document.createElement('div'); txt.className = 'trail-txt'; txt.append(title, detail); row.append(art, txt);
    if (next) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'lk-btn lk-btn-ghost';
      button.textContent = next === state.city ? 'Find ' + LANDMARK_NAMES[next] : 'Visit ' + placeName(next);
      button.onclick = () => {
        enterPlace(next, placeName(next));
        pushToast('Walk to ' + LANDMARK_NAMES[next] + ' for your stamp.', 'trail', true);
      };
      txt.append(button);
    } else if (wallet?.nftId) {
      const label = document.createElement('small');
      label.textContent = 'Shown with passport NFT #' + wallet.nftId;
      txt.append(label);
    }
    list.append(row);
  }
}
window.addEventListener('vagro-passport-wallet', () => { if (state.panel === 'passport') renderTrails(); });
let elysiumLoad = null; // P2-7: ethers + the Elysium panel load on first passport open, not at join
function loadElysium() { if (!elysiumLoad) elysiumLoad = import('/elysium.js').catch(() => { elysiumLoad = null; }); return elysiumLoad; }
function renderPassport() {
  loadElysium();
  renderBadges();
  renderTrails();
  const got = state._passport || {}, ids = Object.keys(LANDMARK_NAMES);
  window.LW_SESSION_PASSPORT = got; if (window.LWElysium && window.LWElysium.sessionStamp) window.LWElysium.sessionStamp(state.city);
  const account = state.account, card = $('passport-founder'), button = $('share-founder');
  if (state._founderFor !== account?.playerId) {
    state._founderFor = account?.playerId;
    state._founderNo = null;
    card.hidden = true;
    button.onclick = null;
    if (account?.playerId) boundedRead('/founder?id=' + encodeURIComponent(account.playerId)).then(async result => {
      if (state.account !== account) return;
      state._founderNo = result.founder;
      if (!result.founder) return;
      const canvas = card.querySelector('canvas');
      const file = await founderCard(canvas, account.name, result.founder);
      if (state.account !== account) return;
      canvas.setAttribute('aria-label', account.name + ', Founder #' + result.founder);
      button.onclick = () => shareFounderCard(file);
      card.hidden = false;
      if (state.panel === 'passport') renderPassport();
    }).catch(() => { if (state.account === account) state._founderFor = null; });
  }
  const tn = Object.keys(state._travFound || {}).length;
  $('passport-count').textContent = (state._founderNo ? 'Founder #' + state._founderNo + ' (first 1000 explorers). ' : '') + Object.keys(got).length + ' of ' + ids.length + ' landmark stamps' + (tn ? ' · ' + tn + ' of ' + ids.length + ' little travelers met' : '') + '. These session stamps reset when you refresh or close the game; any stamps you mint on-chain below stay on Elysium.' + (Object.keys(got).length >= ids.length ? ' Passport complete!' : '');
  { /* #41 passport ring: orange progress ring of landmark stamps collected */
    let ring = $('passport-ring'); if (!ring) { ring = document.createElement('div'); ring.id = 'passport-ring'; ring.className = 'lk-ring'; $('passport-count').before(ring); }
    const n = Object.keys(got).length, tot = Math.max(1, ids.length), C = 2 * Math.PI * 34;
    ring.innerHTML = '<svg viewBox="0 0 80 80" role="img" aria-label="' + n + ' of ' + tot + ' landmark stamps"><circle cx="40" cy="40" r="34" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="7"/><circle cx="40" cy="40" r="34" fill="none" stroke="#ff8a2a" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (C * Math.min(1, n / tot)).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 40 40)"/></svg><b>' + n + '<small>/' + tot + '</small></b>';
  }
  const list = $('passport-list'); list.innerHTML = '';
  ids.map(id => ({ id, name: (CITY_DEFS[id] || {}).name || id, lm: LANDMARK_NAMES[id] })).sort((a, b) => a.name.localeCompare(b.name)).forEach(c => {
    const li = document.createElement('li'), d = document.createElement('div');
    d.className = 'lk-stamp' + (got[c.id] ? ' is-got' : '');
    d.innerHTML = '<strong>' + esc(c.name) + '</strong><span class="lk-mark' + (got[c.id] ? '' : ' is-no') + '">' + (got[c.id] ? '★' : '☆') + '</span><em>' + esc(c.lm) + '</em>' + (state._travFound && state._travFound[c.id] ? '<em>☺ little traveler met</em>' : '');
    li.appendChild(d); list.appendChild(li);
  });
}
function enterWorld() {
  let last = null; try { last = localStorage.getItem('lk.lastCity'); } catch {}
  if (last && (last === 'kerala' || CITY_DEFS[last])) { loadCity(last); }
  else { if (state.city === 'kerala') loadCity('elysiumhub'); state.panel = 'none'; } // first visit: everyone starts at the Elysium Hub
}
let myEmote = null, myEmoteAt = 0, emoteRequestSeq=0;
function syncLocalEmoteTag(){
 const tag=player?.nameTag?.el;if(!tag)return;
 if(player._base===undefined)player._base=tag.innerHTML;
 const visible=EMO[myEmote]?myEmote:null;
 if(player._tagEmote===visible)return;
 player._tagEmote=visible;tag.innerHTML=player._base+(visible?' <span class="lk-emote">· '+EMO[visible]+'</span>':'');
}
async function sendEmote(e) {
  if (state.journey) return;
  if (!state.account || !state.account.token) return;
  const seq=++emoteRequestSeq,owner=player,city=state.city,next=myEmote===e?null:e;
  myEmote=next;if(next)myEmoteAt=performance.now();syncLocalEmoteTag();
  try { await api('/players/' + state.account.playerId + '/emote', { method: 'POST', body: JSON.stringify({ emote: next||'none' }) });
   if(seq===emoteRequestSeq&&owner===player&&city===state.city&&myEmote===next){document.querySelectorAll('#toasts [data-key="emote-status"]').forEach(el=>el.remove());if(DANCES.includes(next)&&!player.vkind&&onStage(player.x,player.z))outing.record('dance');}
  }
  catch {
   // A late failure must not clear a newer move or alter the next city/player.
   if(seq!==emoteRequestSeq||owner!==player||city!==state.city)return;
   if(next&&myEmote===next){myEmote=null;syncLocalEmoteTag();}
   pushToast(next?'Could not confirm sharing. Stopped here; others may still see the move briefly.':'Stopped on this screen. Others may still see the previous move briefly.','emote-status');
  }
}

/* ---------- presence ---------- */
let presenceStarted = false;
function startPresence() {
  if (presenceStarted) return; presenceStarted = true;
  pollWorld();
  try { // first-run tips, shown once per device, never blocking: movement, collecting, menu
    if (!localStorage.getItem('vagro.tips1')) {
      localStorage.setItem('vagro.tips1', '1');
      const tips = ['Start at the Hub. Pick a place on the map and travel by walking, taxi, ferry or plane', 'Drag the left side of the screen to walk', 'Walk into glowing items to collect points', 'Open Menu for chat, map, goals and settings'];
      if (prefGet('hints', 'off') === 'on') tips.forEach((t, i) => setTimeout(() => pushToast(t, 'tip', true), 2500 + i * 4200));
    }
  } catch { /* storage blocked: skip tips */ }
  { // connection state: tell the player when they are offline, and refresh at once on return so frozen or ghost players clear
    const bar = document.createElement('div'); bar.id = 'net-banner'; bar.setAttribute('role', 'status'); bar.hidden = true; bar.textContent = 'You are offline. Reconnecting...'; document.body.appendChild(bar);
    const set = off => { bar.hidden = !off; };
    window.addEventListener('offline', () => set(true));
    window.addEventListener('online', () => { set(false); state.apiDown = false; pollWorld(); ping(); pushToast('Back online', 'net'); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { set(navigator.onLine === false); pollWorld(); } });
    set(navigator.onLine === false);
  }
  const loop = (fn, slow, fast) => { const t = () => { const riding = (player && player.vkind) || [...remotes.values()].some(R => R.vkind); setTimeout(async () => { try{await fn();}finally{t();} }, riding ? fast : slow); }; t(); };
  loop(pollWorld, 3500, 1200);
  loop(ping, 4000, 1000);
}

/* ---------- boot ---------- */
function boot() {
  initThree();
  bindInput();

  // countries into select (Dec 1: was Kerala districts) - live list from the server, static fallback
  const sel = $('ob-district');
  const fillCountries = list => {
    COUNTRIES = list;
    sel.innerHTML = '<option value="none">No country</option>';
    list.forEach(c => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; sel.appendChild(o); });
  };
  boundedRead('/districts').then(r => fillCountries(r && r.districts && r.districts.length ? r.districts : COUNTRIES_FALLBACK)).catch(() => fillCountries(COUNTRIES_FALLBACK));

  let joining = false;
  const refreshJoinBtn = () => { $('ob-join').disabled = joining || !($('ob-adult').checked && $('ob-name').value.trim()); };
  sel.onchange = refreshJoinBtn; $('ob-adult').onchange = refreshJoinBtn;
  $('ob-name').oninput = refreshJoinBtn;
  $('ob-join').onclick = async () => {
    if (joining || !$('ob-adult').checked || !$('ob-name').value.trim()) return;
    joining = true;
    refreshJoinBtn();
    try { await join($('ob-name').value.trim().slice(0, 24), sel.value); }
    finally { joining = false; refreshJoinBtn(); }
  };
  { /* Dec 2: email sign-in sits next to wallet on the join screen (recover an explorer saved with Privy email) */
    const be = $('ob-email'), fm = $('ob-email-form'), st = $('ob-email-status'); let step = 'email', em = '', busy = false;
    fetch('/api/privy/status').then(r => r.ok ? r.json() : null).then(j => { if (j && j.enabled) be.hidden = false; }).catch(() => {});
    be.onclick = () => { fm.hidden = !fm.hidden; if (!fm.hidden) $('ob-email-addr').focus(); };
    fm.onsubmit = async ev => {
      ev.preventDefault(); if (busy) return; busy = true; $('ob-email-go').disabled = true;
      try {
        if (step === 'email') {
          const email = $('ob-email-addr').value.trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { st.textContent = 'Enter a valid email.'; return; }
          await api('/privy/init', { method: 'POST', body: JSON.stringify({ email }) });
          em = email; step = 'code'; $('ob-email-addr').disabled = true; $('ob-email-code').hidden = false; $('ob-email-code').focus();
          $('ob-email-go').textContent = 'Verify'; st.textContent = 'We sent a 6-digit code to ' + email + '. It can take a minute.';
        } else {
          const code = $('ob-email-code').value.replace(/\D/g, '');
          if (code.length !== 6) { st.textContent = 'Enter the 6-digit code.'; return; }
          const r = await api('/privy/verify', { method: 'POST', body: JSON.stringify({ mode: 'auto', email: em, code }) });
          if (r.needsJoin) { state.emailTicket = r.ticket; st.textContent = 'Email verified. Now enter your name, tick the 18+ box and tap Join with email.'; $('ob-email-code').hidden = true; $('ob-email-go').hidden = true; $('ob-join').textContent = 'Join with email'; $('ob-name').focus(); return; }
          state.account = { playerId: r.player.id, token: r.token, name: r.player.name, district: r.player.district, look: r.player.look };
          saveAccount(); st.textContent = 'Welcome back, ' + r.player.name + '. Loading...'; setTimeout(() => location.reload(), 700);
        }
      } catch (e) { st.textContent = (e.message && /no explorer/.test(e.message)) ? 'No explorer is saved with this email yet. Play as guest, then tap Email in the menu to save it.' : (e.message || 'Something went wrong. Try again.'); }
      finally { busy = false; $('ob-email-go').disabled = false; }
    };
  }
  $('ob-wallet').onclick = async () => { /* dual entry: optional wallet before joining */
    const address = await walletConnect(); const status = $('ob-wallet-status');
    if (address) { status.hidden = false; status.textContent = 'Wallet linked: ' + walletShort(address) + '. Your player will be tied to this wallet.'; $('ob-wallet').textContent = 'Wallet: ' + walletShort(address); }
  };

  try { const savedWallet = localStorage.getItem('lk.wallet'); if (savedWallet) state.wallet = savedWallet; } catch {}
  walletBadgeRender();
  const walletBadgeEl = $('wallet-badge'); if (walletBadgeEl) walletBadgeEl.onclick = () => { if (!state.wallet) walletConnect(); else if (!state.walletVerified) walletSignIn(); };
  $('intro-skip').textContent = loadAccount()?.playerId ? 'Continue adventure' : 'Play';
  $('intro-skip').onclick = () => {
    audio(); // unlock audio on gesture
    const acc = loadAccount();
    if (acc && acc.playerId) {
      state.account = acc;
      if (typeof acc.district === 'number') { acc.district = 'none'; saveAccount(); }
      window.LW_PLAYER_NAME = acc.name || window.LW_PLAYER_NAME;
      setPoints(acc.points || 15);
      if (acc.playerId) resyncPoints();
      state.districtIdx = -1;
      const { zc } = districtZone(3); // Dec 1: country pick no longer moves the spawn
      spawnPlayer(-20, zc + 8);
      seedPickups(-20, zc + 8, 10, 26); syncPickups();
      setStage('play');
      startPresence();
      enterWorld();
    } else setStage('onboard');
  };
  $('intro-copy').onclick = async () => { try { await navigator.clipboard.writeText(location.href); pushToast('Link copied'); } catch {} };
  $('intro-wa').href = 'https://wa.me/?text=' + encodeURIComponent('Come explore: walk, ride and collect across ' + Object.keys(CITY_DEFS).length + ' cities and Kerala in the browser. ' + location.href);

  $('points-pill').onclick = () => setPanel('board');
  $('btn-help').onclick = () => setPanel('help');
  $('btn-events').onclick = () => setPanel('events');
  $('btn-travel').onclick = () => setPanel('travel');
  $('btn-localmap').onclick = () => setPanel('localmap');
  $('btn-explore').onclick = () => setPanel('explore');
  $('explore-world').onclick = () => $('btn-travel').click();
  $('explore-map').onclick = () => setPanel('localmap');
  $('explore-map-inline').onclick = () => setPanel('localmap');
  $('discovery-continue').onclick=()=>{if(!discoveryCollectionView&&discovery.start()){const next=discovery.mapStops.find(q=>q.current);if(next)localMap.chooseTarget(state._protoPrague?'prague':state.city,next);}setPanel('none');};
  $('explore-discovery').onclick=()=>{if(discovery.start())setPanel('none');};
  $('explore-close').onclick = () => setPanel('none');
  $('map-marker').onclick = () => setPanel('localmap');
  $('btn-passport').onclick = () => setPanel('passport');
  $('btn-launchpad').onclick = () => setPanel('launchpad');
  $('btn-settings').onclick = () => setPanel('settings');
  $('btn-goals').onclick = () => setPanel('goals');
  { // Elysium Hub stations: a one-tap button appears next to a station (Launchpad, Badges, Travel)
    const b = document.createElement('button'); b.id = 'hub-act'; b.type = 'button'; b.hidden = true; document.body.appendChild(b);
    const TXT = { launchpad: 'Open the Launchpad', passport: 'Open Badges and Passport', travel: 'Choose where to travel' };
    let cur = '';
    b.onclick = () => { if (cur) setPanel(cur); };
    setInterval(() => {
      try {
        if (state.city !== 'elysiumhub' || !player || !worldData || !worldData.places || state.panel !== 'none' || state.transit) { b.hidden = true; return; }
        const hit = worldData.places.find(p => p.act && Math.hypot(p.x - player.x, p.z - player.z) < (p.r || 6) + 3);
        cur = hit ? hit.act : ''; b.hidden = !hit; if (hit) b.textContent = TXT[hit.act] || 'Open';
      } catch { b.hidden = true; }
      try { if (state.city === 'elysiumhub' && !state._hubNotice) { state._hubNotice = true; if (!localStorage.getItem('vagro.hubnote')) { localStorage.setItem('vagro.hubnote', '1'); pushToast('Hub boards show live market data. Not endorsed, not financial advice.', 'hubnote'); } } } catch { /* cosmetic */ }
    }, 500);
    // live price boards: refresh every 30 s while in the Hub; a failed fetch shows "price unavailable", never an old or guessed number
    let lastP = 0, lastLeds = null;
    setInterval(async () => {
      if (state.city !== 'elysiumhub' || document.hidden) return;
      const leds = worldData && worldData.group && worldData.group.userData && worldData.group.userData.leds; if (!leds || !leds.length) return;
      if (leds === lastLeds && Date.now() - lastP < 29000) return;
      lastLeds = leds; lastP = Date.now();
      let rows = null; try { const r = await api('/hub/prices'); rows = r && r.tokens; } catch { rows = null; }
      worldData.group.userData.rows = rows || [];
      for (const l of leds) l.draw(rows ? (rows.find(t => t.sym === l.sym) || { usd: null }) : { usd: null });
    }, 2000);
    // animate the facades (scan sweep, ticker, pulse) at about 5 fps, only for towers within 100 units, and only while the tab is visible
    setInterval(() => {
      if (state.city !== 'elysiumhub' || document.hidden || !player) return;
      const leds = worldData && worldData.group && worldData.group.userData && worldData.group.userData.leds; if (!leds) return;
      const now = performance.now();
      // lite mode: Saver graphics or reduced motion = one refresh per 1.5 s; Auto also drops to that pace if the facades prove slow on this device (average draw over 22 ms)
      const lite = prefGet('quality', 'auto') === 'saver' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || state._ledSlow;
      for (const l of leds) { const p = l.pos; if (p && Math.hypot(p[0] - player.x, p[1] - player.z) > 100) continue; if (lite && now - (l._last || 0) < 1500) continue; l._last = now; const t0 = performance.now(); l.render(now); const dt = performance.now() - t0; state._ledAvg = (state._ledAvg || dt) * .8 + dt * .2; if (state._ledAvg > 22 && !state._ledSlow && prefGet('quality', 'auto') !== 'high') state._ledSlow = true; }
    }, 200);
  }
  $('st-sound').onclick = () => { $('btn-mute').onclick(); prefSet('muted', state.muted ? '1' : '0'); renderSettings(); };
  $('st-hints').onclick = () => { prefSet('hints', prefGet('hints', 'off') === 'on' ? 'off' : 'on'); renderSettings(); };
  $('st-help').onclick = () => setPanel('help');
  document.querySelectorAll('#panel-settings [data-q]').forEach(b => b.onclick = () => { prefSet('quality', b.dataset.q); sizeRenderer(); renderSettings(); });
  document.querySelectorAll('#panel-settings [data-cs]').forEach(b => b.onclick = () => { prefSet('clipstyle', b.dataset.cs); renderSettings(); });
  document.querySelectorAll('#panel-settings [data-cl]').forEach(b => b.onclick = () => { prefSet('cliplen', b.dataset.cl); renderSettings(); });
  document.querySelectorAll('#panel-settings [data-ds]').forEach(b => b.onclick = () => { prefSet('dragspeed', b.dataset.ds); renderSettings(); });
  document.querySelectorAll('#panel-settings [data-t]').forEach(b => b.onclick = () => { prefSet('text', b.dataset.t); applyTextScale(); renderSettings(); });
  applyTextScale();
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && state.transit) { ev.preventDefault(); abortTransit(); } }); // escape hatch: Esc always turns a crossing back
  $('btn-gate').onclick = () => { if (state.transit) { abortTransit(); return; } const k = nearGate(); if (k) openGate(k); }; // 150: during a crossing the button turns the player back
  $('gate-close').onclick = closeGate;
  $('btn-games').onclick = () => setPanel('games');
  $('btn-voice').onclick = () => setPanel('voice');
  $('btn-chat').onclick = () => setPanel('chat');
  $('btn-account').onclick = () => setPanel('account');
  $('btn-account').hidden = true; fetch('/api/privy/status').then(r => r.ok ? r.json() : null).then(j => { if (j && j.enabled) $('btn-account').hidden = false; }).catch(() => {});
  $('acct-tab-link').onclick = () => acctSet('link'); $('acct-tab-recover').onclick = () => acctSet('recover'); $('acct-form').onsubmit = acctSubmit;
  $('btn-invite').onclick = async () => {
    const link = 'https://www.vagro.xyz/';
    const text = 'Come explore Vagro with me - a free multiplayer world on the Elysium chain.';
    if (navigator.share) { try { await navigator.share({ title: 'Vagro', text, url: link }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(link); pushToast('Invite link copied: vagro.xyz', 'invite', true); }
    catch (e) { pushToast('Invite link: vagro.xyz', 'invite', true); }
  };
  voiceWire();
  ludoWire(); echoWire();
freezeWire();
gamesWire();
  document.querySelectorAll('[data-board]').forEach(b => b.onclick = () => { boardTab = b.dataset.board; renderBoard(); });
  document.querySelectorAll('[data-emote]').forEach(b => b.onclick = () => sendEmote(b.dataset.emote));

  // One labeled menu on every screen: the world keeps movement and nearby actions.
  const mmenuQ = window.matchMedia('(max-width: 640px), (max-height: 500px) and (orientation: landscape)');
  const setMobileMenu = open => {
    $('mmenu').hidden = !open;
    document.body.classList.toggle('lk-menu-open',open);
    if(open){closeRideSheets();setPanel('none');state._resetInput?.();$('camera-distance').max=String(Math.max(15,cam.dist));syncCameraDistance();$('menu-close').focus();}
    $('btn-menu').setAttribute('aria-expanded', String(open));
  };
  function applyMenuMode() {
    const icons=document.querySelector('.lk-hud-icons');
    const settings=new Set(['btn-settings','btn-monsoon','btn-mute','btn-full','btn-help','btn-view','btn-recenter','btn-scene-details']);
    const you=new Set(['btn-look','btn-chat','btn-messages','btn-account','btn-invite','btn-voice']);
    for(const button of [...icons.children])$(settings.has(button.id)?'mmenu-settings':you.has(button.id)?'mmenu-you':'mmenu-play').append(button);
    $('mmenu-you').append($('btn-sit'));
    $('mmenu-you').append($('btn-ride'));
    $('btn-menu').hidden=false;
    document.body.classList.add('lk-mmenu-on');
  }
  //621 Keep the stage above the actual wrapped action lane, not an assumed single row.
  const actionLane=$('ride-bar');
  const actionLaneSize=new ResizeObserver(entries=>{for(const e of entries)if(e.target===actionLane){stageFrameRect=null;const h=Math.max(48,e.borderBoxSize?.[0]?.blockSize||actionLane.getBoundingClientRect().height);document.documentElement.style.setProperty('--world-actions-height',h+'px');document.body.classList.toggle('lk-actions-wrapped',h>72);}});
  actionLaneSize.observe(actionLane);
  //617 One-pointer and keyboard alternative to a two-finger pinch. No saved preference or mode.
  function syncCameraDistance(){
    const range=$('camera-distance'),firstPerson=cam.fp&&!(player&&player.vkind);
    range.value=String(cam.dist);range.disabled=firstPerson;
    $('camera-distance-value').textContent=cam.dist.toFixed(1);
    range.setAttribute('aria-valuetext',cam.dist.toFixed(1)+' camera distance');
    $('camera-distance-help').textContent=firstPerson?'First person on foot does not use distance. Use View above to return to third person.':'Third-person view only. Use one finger or focus the slider and use arrow keys.';
  }
  $('camera-distance').addEventListener('input',()=>{
    if($('mmenu').hidden||state.stage!=='play'||state.graphicsDown||(cam.fp&&!(player&&player.vkind)))return;
    const value=Number($('camera-distance').value);if(Number.isFinite(value))cam.dist=clamp(value,4.5,Number($('camera-distance').max));
    syncCameraDistance();
  });
  $('menu-close').onclick=()=>{setMobileMenu(false);$('btn-menu').focus();};
  $('btn-menu').onclick = () => setMobileMenu($('mmenu').hidden);
  $('mmenu').addEventListener('click', e => { if (e.target.closest('button')) setMobileMenu(false); });
  document.addEventListener('click', e => { const m = $('mmenu'); if (!m.hidden && !e.target.closest('#mmenu') && !e.target.closest('#btn-menu')) setMobileMenu(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('mmenu').hidden) {
      setMobileMenu(false); $('btn-menu').focus(); e.preventDefault();
    }
  });
  if (mmenuQ.addEventListener) mmenuQ.addEventListener('change', applyMenuMode);
  applyMenuMode();
{ const rb = $('btn-run'); if (rb) { let runPointer=null; rb.addEventListener('pointerdown', ev => { ev.preventDefault(); if(worldInputOwned()||state.runTouch)return; runPointer=ev.pointerId;state.runTouch = true; }); for (const t of ['pointerup', 'pointerleave', 'pointercancel']) rb.addEventListener(t, ev => { if(ev.pointerId===runPointer){runPointer=null;state.runTouch = false;} }); }
  const jb = $('btn-jump'); if (jb) jb.onclick = () => sendEmote('jump');
  const sb = $('btn-sit'); if (sb) sb.onclick = () => sendEmote('sit'); }
  $('collect-retry').onclick=()=>recoverCollecting();
  $('btn-endtaxi').onclick=()=>{if(['drive','stopped'].includes(state.taxi?.phase))endTaxiRide();else if(state.taxi)cancelTaxi('Taxi cancelled.');};
  $('btn-look').onclick = () => setPanel('look');
  $('btn-moves').onclick = () => setPanel('look');
  $('btn-view').onclick = () => toggleFP();
  const recenter=document.createElement('button');recenter.type='button';recenter.className='lk-icon';recenter.id='btn-recenter';recenter.textContent='Center view';recenter.setAttribute('aria-label','Center camera behind the direction you face, keeping zoom and view mode');$('btn-view').after(recenter);recenter.onclick=recenterView;$('mmenu-settings').append(recenter);
  // Optional page-only scene view: retain safety/status/action controls.
  const sceneDetails=document.createElement('button');sceneDetails.type='button';sceneDetails.id='btn-scene-details';sceneDetails.className='lk-icon';sceneDetails.textContent='Hide scene text';sceneDetails.setAttribute('aria-label','Hide city goal, landmark hint and movement hints');sceneDetails.setAttribute('aria-pressed','false');$('btn-view').after(sceneDetails);$('mmenu-settings').append(sceneDetails);
  sceneDetails.onclick=()=>{const hidden=document.body.classList.toggle('lk-scene-text-hidden');sceneDetails.textContent=hidden?'Show scene text':'Hide scene text';sceneDetails.setAttribute('aria-pressed',String(hidden));sceneDetails.setAttribute('aria-label',hidden?'Show city goal, landmark hint and movement hints':'Hide city goal, landmark hint and movement hints');};
  $('btn-monsoon').onclick = () => setMonsoon(!state.monsoon);
  $('btn-ride').onclick = () => {if(document.body.classList.contains('lk-ride-open'))closeRideSheets();else openRideSheet('ride-menu');}; $('btn-calltaxi').onclick = openTaxiPanel; document.querySelectorAll('#ride-menu [data-veh]').forEach(b => { b.onclick = () => toggleRide(b.dataset.veh); });
  $('btn-mute').onclick = () => { state.muted = !state.muted; $('btn-mute').textContent = state.muted ? 'Muted' : 'Sound'; if (rainNode) rainNode.g.gain.value = state.muted ? 0 : .12; if (transitNode) transitNode.g.gain.value = state.muted ? 0 : .03; };

  { /* list item 34: photo mode */
    const bar = document.createElement('div'); bar.id = 'photo-bar';
    const shut = document.createElement('button'); shut.id = 'btn-shutter'; shut.type = 'button'; shut.setAttribute('aria-label', 'Take photo');
    const done = document.createElement('button'); done.id = 'btn-photo-exit'; done.type = 'button'; done.textContent = 'Done';
    bar.append(shut, done); $('stage').append(bar);
    const setPhoto = on => { document.body.classList.toggle('lk-photo', on); if (on) { try { setPanel('none'); } catch { /* no panel open */ } const m = $('mmenu'); if (m) m.hidden = true; } };
    $('btn-photo').onclick = () => setPhoto(true);
    done.onclick = () => setPhoto(false);
    shut.onclick = () => { state._snapCb = async blob => {
      if (!blob) { pushToast('Could not take the photo', 'photo', true); return; }
      const file = new File([blob], 'vagro-photo.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Vagro' }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      const url = URL.createObjectURL(blob), l = document.createElement('a'); l.href = url; l.download = file.name; l.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      pushToast('Photo saved to your device', 'photo', true); }; };
  }
  { const clipRec = createClipRecorder({ canvas: $('canvas'), cam, toast: pushToast }); let clipTicker = 0;
    if (!pickClipMime()) $('btn-clip').hidden = true;
    { let hornT = 0; const honk = () => { const t = Date.now(); if (t - hornT < 350 || !player || !player.vkind || FLYK.has(player.vkind)) return; hornT = t; chime(player.vkind === 'bike' ? [1760, 1760] : [349, 440], .32, 'square'); };
      $('btn-horn').addEventListener('pointerdown', e => { e.preventDefault(); honk(); });
      addEventListener('keydown', e => { if ((e.key === 'h' || e.key === 'H') && !e.repeat && !/INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '')) honk(); }); }
    $('btn-clip').onclick = () => {
      if (!clipRec.recording) {
        const clipLen = Number(prefGet('cliplen', '30')) || 30; const ok = clipRec.start(how => { clearInterval(clipTicker); $('btn-clip').classList.remove('lk-on'); document.body.classList.remove('lk-recording'); $('btn-clip').textContent = 'Clip';
          if (how === 'saved') pushToast('Clip saved to your device', 'clip', true);
          else if (how === 'shared') pushToast('Clip shared', 'clip', true); }, clipLen * 1000, prefGet('clipstyle', 'cine'));
        if (ok) { $('btn-clip').classList.add('lk-on'); document.body.classList.add('lk-recording');
          const ct0 = Date.now();
          clipTicker = setInterval(() => { const left = clipLen - Math.floor((Date.now() - ct0) / 1000); $('btn-clip').textContent = left > 0 ? left + 's' : 'Clip'; if (left <= 0) clearInterval(clipTicker); }, 500);
          pushToast('Recording ' + clipLen + 's clip - cinematic shots on', 'clip', true); }
      } else clipRec.stop();
    };
    window.__lkClip = clipRec; }
  if (prefGet('muted', '0') === '1' && !state.muted) $('btn-mute').onclick();
  $('btn-full').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); };
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => setPanel('none'));
  $('look-save').onclick = saveLook;
  $('look-filter').onclick=()=>{lookPlaceOnly=!lookPlaceOnly;renderWardrobe();};
  $('look-motion').onclick=e=>{const b=e.target.closest('[data-preview-motion]');if(!b)return;lookMotion=b.dataset.previewMotion;for(const btn of $('look-motion').children){const on=btn===b;btn.classList.toggle('is-on',on);btn.setAttribute('aria-pressed',String(on));}};

  // ambient world behind intro: spawn a temp camera focus mid-map
  seedPickups(null, null, 48, 0);
  spawnPlayer(-20, districtZone(3).zc + 8);
  requestAnimationFrame(loop);
  setStage('intro');
}
/* ---------- Voice (WebRTC mesh, opt-in) ---------- */
const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }]; // fallback until /api/voice-ice answers; the endpoint adds TURN relays so mobile/carrier-grade NAT pairs can connect
const V = { on: false, stream: null, peers: new Map(), muted: false, blocked: new Set(), timer: null, members: [], listenOnly: false, hearSet: new Set(), inSet: new Set(), ac: null, pan: new Map(), lisT: null, ice: null, hearMax: 12, resumeHook: false, transport: null, lk: null, lkAudio: new Map(), scope: 'global', room: null }; /* transport: 'livekit' = media via LiveKit Cloud SFU (Dec 1), 'p2p' = WebRTC mesh fallback; our server stays source of truth for membership/mute/block/report. scope: 'global' (world room) or 'area' (same-city room, Dec 1) */
try { const s = localStorage.getItem('lk.voice.scope'); if (s === 'area' || s === 'global') V.scope = s; } catch {}
try { JSON.parse(localStorage.getItem('lk.voice.blocked') || '[]').forEach(x => V.blocked.add(x)); } catch {}
const vApi = (p, body) => api('/players/' + state.account.playerId + '/voice' + p + '?tab=' + encodeURIComponent(TAB_ID), body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) });
function voiceWire() {
  fetch('/api/voice-ice').then(r => r.ok ? r.json() : null).then(c => { if (c && Array.isArray(c.iceServers) && c.iceServers.length) V.ice = c.iceServers; if (c && c.transport) V.transport = c.transport; }).catch(() => {});
  fetch('/api/health').then(r => r.json()).then(h => { $('btn-voice').hidden = !h.voice; $('btn-mic').hidden = !h.voice; SOCIAL_ON = h.social === true;PAIR_UI_ON=h.pairVoice===true&&h.voice===true;$('btn-messages').hidden=!SOCIAL_ON;if(SOCIAL_ON&&h.dmRetentionDays)$('dm-retention').textContent='Messages are stored as readable text on the server and expire after '+h.dmRetentionDays+' days. Backups may keep copies longer.'; { const vb = document.getElementById('voice-blocked'); if (vb) vb.hidden = !SOCIAL_ON; } if (h.voiceMax) $('voice-max-n').textContent = h.voiceMax; }).catch(() => {});
  $('voice-scope-area').onclick = () => voiceSetScope('area');
  $('voice-scope-global').onclick = () => voiceSetScope('global');
  $('voice-join').onclick = () => voiceJoin(false);
  $('voice-listen').onclick = () => voiceJoin(true);
  $('voice-cancel').onclick = () => voiceLeave();
  $('voice-leave').onclick = () => voiceLeave(); $('voice-tap').onclick = voiceTap;
  $('btn-mic').onclick = () => micToggle(); micBtnRender(); voiceScopeRender();
  $('voice-mute').onclick = () => { V.muted = !V.muted; if (V.stream) V.stream.getAudioTracks().forEach(t => t.enabled = !V.muted); if (V.lk) V.lk.localParticipant.setMicrophoneEnabled(!V.muted).catch(() => {}); voiceRender(); };
}
function micBtnRender() { // on-screen voice toggle (tap to talk, tap again to mute; mic off until tapped)
  const b = $('btn-mic'); if (!b) return;
  const live = V.on && !V.listenOnly, on = live && !V.muted;
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.setAttribute('aria-label', on ? 'Voice live: your microphone is on. Tap to mute.' : (live ? 'Voice muted. Tap to unmute.' : 'Voice: tap to join the world voice room and talk'));
  b.setAttribute('data-caption', on ? 'LIVE · TAP TO MUTE' : (live ? 'MUTED · TAP TO UNMUTE' : 'TAP TO TALK'));
  b.classList.toggle('lk-mic-live', on);
  b.classList.toggle('lk-mic-muted', live && V.muted);
  if (!on) b.classList.remove('lk-mic-speaking');
}
async function micToggle() {
  if (!state.account || !state.account.token) { pushToast('Join the game first'); return; }
  if (!window.RTCPeerConnection) { pushToast('This browser does not support voice chat.'); return; }
  if (V.busy) return;
  if (!V.on) { await voiceJoin(false); }
  else if (V.listenOnly) {
    const session=voiceSession,city=state.city,gen=state._cityGen;
    const current=()=>session===voiceSession&&city===state.city&&gen===state._cityGen&&!state.transit&&V.on&&V.listenOnly;
    V.busy = true;
    try { // preflight permission BEFORE leaving: a denied upgrade must keep the listen-only session and never claim the mic
      let probe = null;
      try { probe = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
      catch { if(current())pushToast('Microphone not allowed. Still listening.'); return; }
      probe.getTracks().forEach(t => t.stop());
      if(!current())return;
      try { await vApi('/leave', {}); } catch {}
      if(!current())return;
      voiceCleanup();
    } finally { if(session===voiceSession)V.busy = false; }
    await voiceJoin(false);
  }
  else { V.muted = !V.muted; if (V.stream) V.stream.getAudioTracks().forEach(t => t.enabled = !V.muted); if (V.lk) V.lk.localParticipant.setMicrophoneEnabled(!V.muted).catch(() => {}); voiceRender(); }
  micBtnRender();
}
let voiceSession=0,voicePendingJoin=null;
function voiceJoinUi(){
 const pending=!!V.joining,leaving=!!V.leaving,el=$('voice-join-status');
 $('voice-join').disabled=$('voice-listen').disabled=pending||leaving;
 el.hidden=!pending&&!leaving&&!V.captureMessage;el.textContent=leaving?'Finishing voice exit. Microphone is off.':V.joining==='permission'?'Waiting for microphone permission. You can cancel here.':pending?'Joining the voice room. You can cancel here.':V.captureMessage||'';
 $('voice-cancel').hidden=!pending||leaving;
}
function voiceWatchCapture(stream,session){
 const tracks=stream.getAudioTracks();
 const ended=()=>{if(session!==voiceSession||V.stream!==stream)return;voiceLeave();V.captureMessage='Microphone stopped. You left voice. Rejoin or choose Listen only.';voiceJoinUi();};
 for(const t of tracks)t.addEventListener('ended',ended);
 V.captureCleanup=()=>{for(const t of tracks)t.removeEventListener('ended',ended);};
 if(tracks.some(t=>t.readyState==='ended'))ended();
}
async function voiceJoin(listenOnly) {
  if(state._positionSuppressed){pushToast('Another tab is driving this account. Park there before joining voice here.');return;}
  if (state._protoPrague) { pushToast('Voice is off in this local preview.'); return; } // 172 (Main 6:42): voice stays out of the host room while the preview lives
  if (!state.account || !state.account.token) { pushToast('Join the game first'); return; }
  if (!window.RTCPeerConnection) { pushToast('This browser does not support voice chat.'); return; }
  if (!listenOnly && !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { pushToast('Microphone is not available here. You can join listen-only.'); return; }
  if(V.leaving){pushToast('Finishing voice exit. Try again in a moment.');return;}
  if (V.busy) return; // a join/upgrade is already in flight - never double-join
  V.busy = true;
  const session=++voiceSession;
  V.captureMessage=null;V.joining=listenOnly?'room':'permission';voiceJoinUi();
  try {
  V.listenOnly = listenOnly; V.muted = false;
  if (!listenOnly) {
    try { const stream=await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1, latency: 0 } });if(session!==voiceSession){stream.getTracks().forEach(t=>t.stop());return;}V.stream=stream;voiceWatchCapture(stream,session);if(session!==voiceSession)return; }
    catch { if(session===voiceSession)pushToast('Microphone not allowed. You can join listen-only.');return; }
  }
  if(state._positionSuppressed){voiceCleanup();pushToast('Another tab is driving this account. Microphone stopped here.');return;}
  V.joining='room';voiceJoinUi();
  let jr;
  try { const pending=vApi('/join', { listenOnly, tab: TAB_ID, scope: V.scope, city: state.city });voicePendingJoin=pending;try{jr=await pending;}finally{if(voicePendingJoin===pending)voicePendingJoin=null;} } catch (e) { if(session===voiceSession){pushToast(e.message);voiceCleanup();}return; }
  if(session!==voiceSession)return;
  if (jr && jr.hear) { V.hearSet = new Set(jr.hear); V.inSet = new Set(jr.inbound || []); } if (jr && jr.room) V.room = jr.room;
  try { if (!V.ac && (window.AudioContext || window.webkitAudioContext)) { V.ac = new (window.AudioContext || window.webkitAudioContext)(); const ac=V.ac;ac.onstatechange=()=>{if(V.ac===ac&&V.on)voiceRender();};if (V.ac.state === 'suspended') V.ac.resume().catch(() => {}); } } catch {}
  V.on = true; $('voice-intro').hidden = true; $('voice-live').hidden = false; voiceScopeRender();
  if (V.transport === 'livekit') { try { await voiceLiveKitJoin(session, listenOnly); } catch (e) { if (session === voiceSession) { V.transport = 'p2p'; pushToast('Live voice service unavailable; using direct voice.'); } } } /* LiveKit failure falls back to the P2P mesh for this session */
  if (V.stream) voiceLevelWatch(V.stream, session);
  clearInterval(V.timer); V.timer = setInterval(voicePoll, 1000); clearInterval(V.st); V.st = setInterval(voiceStats, 2000); voicePoll();
  if (!V.resumeHook) { V.resumeHook = true; const resumeAudio = () => { if (!V.on) return; if (V.ac && (V.ac.state === 'suspended' || V.ac.state === 'interrupted')) V.ac.resume().catch(() => {}); for (const p of V.peers.values()) if (p.audio) p.audio.play().catch(() => {}); for (const a of V.lkAudio.values()) a.el.play().catch(() => {}); }; document.addEventListener('touchend', resumeAudio, { passive: true }); document.addEventListener('click', resumeAudio); } // mobile browsers can re-suspend audio after the join gesture; any later tap revives it
  } finally { if(session===voiceSession){V.busy=false;V.joining=null;voiceJoinUi();} }
}
async function voiceLiveKitJoin(session, listenOnly) { /* LiveKit SFU media path (Dec 1): one global room; membership, block and report stay on our server; playback through the same proven <audio> element path */
  if (!window.LivekitClient) throw new Error('LiveKit client not loaded');
  const tk = await vApi('/livekit-token', { listenOnly: !!listenOnly });
  if (session !== voiceSession || !tk || !tk.token) throw new Error('no LiveKit token');
  const room = new LivekitClient.Room({ adaptiveStream: false, dynacast: false, publishDefaults: { dtx: true, red: false, audioBitrate: 64000 } }); /* dtx on, RED off, 64kbps Opus: low-latency speech */
  V.lk = room;
  room.on(LivekitClient.RoomEvent.TrackSubscribed, (track, pub, participant) => {
    if (track.kind !== 'audio') return;
    const id = String(participant.identity);
    const old = V.lkAudio.get(id); if (old) { try { old.el.remove(); } catch {} V.lkAudio.delete(id); }
    const el = track.attach(); el.autoplay = true; el.setAttribute('playsinline', ''); el.muted = V.blocked.has(id);
    document.body.appendChild(el);
    V.lkAudio.set(id, { el, track });
    el.play().catch(() => {}); /* a failed autoplay is revived by the tap-resume hook and voiceTap */
    voiceRender();
  });
  room.on(LivekitClient.RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
    const id = String(participant.identity), a = V.lkAudio.get(id);
    if (a) { try { track.detach(a.el); a.el.remove(); } catch {} V.lkAudio.delete(id); }
    voiceRender();
  });
  room.on(LivekitClient.RoomEvent.Disconnected, () => { if (V.lk === room && V.on) pushToast('Voice connection dropped. Leave and rejoin voice.'); });
  await room.connect(tk.url, tk.token);
  if (session !== voiceSession) { try { room.disconnect(); } catch {} if (V.lk === room) V.lk = null; throw new Error('stale session'); }
  if (!listenOnly && V.stream) { const mt = V.stream.getAudioTracks()[0]; if (mt) await room.localParticipant.publishTrack(mt, { source: LivekitClient.Track.Source.Microphone }); }
  fetch('/api/voice-diag', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ s: 'lk-connected', pan: 'el', ael: listenOnly ? 'listen' : 'pub' }) }).catch(() => {});
}
function voiceScopeLabel() { return V.scope === 'area' ? 'Area (' + String(state.city || '').replace(/-/g, ' ') + ')' : 'Global'; }
function voiceScopeRender() { /* Area/Global switch (Dec 1): gold marks the active scope */
  const a = $('voice-scope-area'), g = $('voice-scope-global'); if (!a || !g) return;
  a.className = 'lk-btn ' + (V.scope === 'area' ? 'lk-btn-gold' : 'lk-btn-ghost');
  g.className = 'lk-btn ' + (V.scope === 'global' ? 'lk-btn-gold' : 'lk-btn-ghost');
  a.textContent = 'Area'; g.textContent = 'Global';
}
async function voiceSetScope(scope) { /* switching rooms while live is a clean leave+join in the same mic mode; no new permission prompt since the session restarts */
  if (V.scope === scope || V.busy || V.leaving) return;
  V.scope = scope; try { localStorage.setItem('lk.voice.scope', scope); } catch {}
  voiceScopeRender();
  if (!V.on) return;
  const wasListen = V.listenOnly;
  await voiceLeave();
  await voiceJoin(wasListen);
}
function voiceCleanup() {
  voiceSession++;V.joining=null;V.pollStale=false;
  if(V.captureCleanup){V.captureCleanup();V.captureCleanup=null;}
  clearInterval(V.timer); V.timer = null; clearInterval(V.st); V.st = null; V.on = false; V.busy = false;
  clearInterval(V.lisT); V.lisT = null;
  for (const id of [...V.pan.keys()]) voiceDetach(id);
  for (const [id, p] of V.peers) { try { p.pc.close(); } catch {} if (p.audio) p.audio.remove(); }
  V.peers.clear(); V.hearSet = new Set(); V.inSet = new Set();
  if (V.lk) { try { V.lk.disconnect(); } catch {} V.lk = null; }
  for (const a of V.lkAudio.values()) { try { a.el.remove(); } catch {} } V.lkAudio.clear();
  V.speaking = false; if (V.levelTimer) { clearInterval(V.levelTimer); V.levelTimer = null; } if (V.levelCleanup) { V.levelCleanup(); V.levelCleanup = null; }
  if (V.ac) { try { V.ac.close(); } catch {} V.ac = null; }
  if (V.stream) { V.stream.getTracks().forEach(t => t.stop()); V.stream = null; }
  $('voice-intro').hidden = false; $('voice-live').hidden = true; $('btn-voice').textContent = 'Voice'; micBtnRender();voiceJoinUi();
}
async function voiceLeave() { if(V.leaving)return;const pending=voicePendingJoin;V.leaving=true;voiceCleanup();try { if(pending){try{await pending;}catch{}}await vApi('/leave', {}); } catch {}finally{V.leaving=false;voiceJoinUi();} }
let voiceGenSeq = 0;
function voiceAttach(id, p, stream) { /* global voice (Dec 1): every audible peer plays at full level. Playback is a plain <audio> element: Web Audio MediaStreamSource->destination is silent on iOS Safari and some mobile browsers even with a running AudioContext, which was the Dec 1 silent-voice bug (ICE connected, rx flowed, nothing heard). */
  if(!V.on||V.peers.get(id)!==p)return;
  if (!p.audio) { p.audio = document.createElement('audio'); p.audio.autoplay = true; p.audio.setAttribute('playsinline', ''); document.body.appendChild(p.audio); }
  p.audio.srcObject = stream; p.audio.muted = V.blocked.has(id); p.attachPath = 'el';
  p.audio.play().then(() => { if(!V.on||V.peers.get(id)!==p)return;p.needTap = false; voiceRender(); }).catch(() => { if(!V.on||V.peers.get(id)!==p)return;p.needTap = true; voiceRender(); });
}
function voiceDetach(id) { const n = V.pan.get(id); if (n) { try { n.src.disconnect(); if (n.pan) n.pan.disconnect(); n.g.disconnect(); } catch {} V.pan.delete(id); } }
function voiceClosePeer(id) { const p = V.peers.get(id); if (!p) return; voiceDetach(id); try { p.pc.close(); } catch {} if (p.audio) p.audio.remove(); V.peers.delete(id); }
function voiceDiag(s, p) { // outcome + network path only: no audio, no ids, no addresses
  (async () => {
    let pair = '';
    try {
      const st = await p.pc.getStats(); let cp = null, loc = null, rem = null;
      st.forEach(r => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || !cp)) cp = r; });
      if (cp) { st.forEach(r => { if (r.id === cp.localCandidateId) loc = r; if (r.id === cp.remoteCandidateId) rem = r; });
        pair = (loc ? loc.candidateType : '?') + '>' + (rem ? rem.candidateType : '?'); }
    } catch {}
    let idOf = null; for (const [pid, pp] of V.peers) if (pp === p) { idOf = pid; break; }
    fetch('/api/voice-diag', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ s, ice: p.pc.iceConnectionState, ms: Date.now() - p.t0, role: p.lower ? 'caller' : 'callee', pair, gather: p.gather ? [...p.gather].join('+') : '', rx: p.rx || 0, ac: V.ac ? V.ac.state : 'none', pan: pOf ? (pOf.attachPath || 'none') : 'none', ael: p.audio ? (p.audio.paused ? 'paused' : 'playing') : 'none' }) }).catch(() => {});
  })();
}
function voiceTuneSdp(desc) { /* low-latency Opus (Dec 1): 10ms frames, in-band FEC, DTX in silence, mono, 64kbps cap. fmtp/ptime-only edits; caller falls back to untouched SDP if a browser rejects the rewrite. */
  if (!desc || !desc.sdp) return desc;
  try {
    const pts = [];
    desc.sdp.split('\r\n').forEach(l => { const m = /^a=rtpmap:(\d+) opus\//.exec(l); if (m) pts.push(m[1]); });
    if (!pts.length) return desc;
    const hasPtime = /^a=ptime:/m.test(desc.sdp);
    const drop = /^(minptime|useinbandfec|usedtx|stereo|sprop-stereo|maxaveragebitrate)=/;
    const out = [];
    desc.sdp.split('\r\n').forEach(l => {
      if (/^a=ptime:/.test(l)) { out.push('a=ptime:10'); return; }
      const m = /^a=fmtp:(\d+) (.*)$/.exec(l);
      if (m && pts.includes(m[1])) {
        const kept = m[2].split(';').map(s => s.trim()).filter(s => s && !drop.test(s));
        out.push('a=fmtp:' + m[1] + ' ' + kept.concat(['minptime=10','useinbandfec=1','usedtx=1','stereo=0','sprop-stereo=0','maxaveragebitrate=64000']).join(';'));
        if (!hasPtime) out.push('a=ptime:10');
        return;
      }
      out.push(l);
    });
    return { type: desc.type, sdp: out.join('\r\n') };
  } catch { return desc; }
}
function voicePeer(id, gen, lower) {
  const session=voiceSession;
  const pc = new RTCPeerConnection({ iceServers: window.LW_VOICE_ICE || V.ice || ICE, iceTransportPolicy: window.LW_VOICE_FORCE_RELAY ? 'relay' : 'all' });
  const p = { pc, audio: null, state: 'new', pending: [], gen, rgen: 0, lower, t0: Date.now(), rx: 0, rxAt: 0, flowing: false, needTap: false, diag: false, audible: V.hearSet.has(id), trackStream: null, gather: new Set() };
  V.peers.set(id, p);
  const current=()=>V.on&&session===voiceSession&&V.peers.get(id)===p;
  try { if (V.stream) V.stream.getTracks().forEach(t => pc.addTrack(t, V.stream)); else pc.addTransceiver('audio', { direction: 'recvonly' }); }
  catch(e){if(V.peers.get(id)===p)V.peers.delete(id);try{pc.close();}catch{}throw e;}
  const send = data => {if(!current())return;return vApi('/signal', { to: id, data: Object.assign({ g: p.gen, f: p.rgen }, data) }).catch(() => {});};
  p.send = send;
  pc.onicecandidate = e => { if (e.candidate) { p.gather.add(e.candidate.type || 'unknown'); send({ c: e.candidate }); } };
  pc.onconnectionstatechange = () => { if(!current())return;p.state = pc.connectionState; if (!p.diag && (p.state === 'connected' || p.state === 'failed')) { p.diag = true; voiceDiag(p.state, p); if (p.state === 'connected') setTimeout(() => { if (current() && p.pc.connectionState === 'connected') voiceDiag('flow', p); }, 8000); } voiceRender(); };
  pc.ontrack = e => {
    if(!current())return;
    try { for (const rc of p.pc.getReceivers()) { if ('playoutDelayHint' in rc) rc.playoutDelayHint = 0; if ('jitterBufferTarget' in rc) rc.jitterBufferTarget = 0; if ('jitterBufferDelayHint' in rc) rc.jitterBufferDelayHint = 0; } } catch {} /* minimum receive-side buffering; unsupported properties skipped */
    const stream = e.streams[0] || new MediaStream([e.track]);
    p.trackStream = stream;
    if (p.audible) voiceAttach(id, p, stream); // inbound-only peers send us nothing we play; the connection exists so they hear us
  };
  return p;
}
async function voiceStats() {
  const session=voiceSession;
  for (const [id, p] of V.peers) {
    if (p.pc.connectionState !== 'connected') continue;
    try {
      const st = await p.pc.getStats(); if(!V.on||session!==voiceSession||V.peers.get(id)!==p)return; let rx = 0;
      st.forEach(r => { if (r.type === 'inbound-rtp' && (r.kind || r.mediaType) === 'audio') rx += r.bytesReceived || 0; });
      if (rx > p.rx) p.rxAt = Date.now(); p.rx = rx; p.flowing = Date.now() - p.rxAt < 4000 && rx > 0;
    } catch {}
  }
  if(V.on&&session===voiceSession)voiceRender();
}
async function voicePoll() {
  if (!V.on || V.busy) return;
  const session=voiceSession;
  V.busy = true;
  try { await voicePollInner(); } catch {} finally { if(session===voiceSession)V.busy = false; }
}
async function voicePollInner() {
  const session=voiceSession,city=state.city,gen=state._cityGen;
  const current=()=>V.on&&session===voiceSession&&city===state.city&&gen===state._cityGen; //299 each async negotiation continuation belongs to this room visit
  let r;
  const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),10000);
  try { r = await api('/players/'+state.account.playerId+'/voice?tab='+encodeURIComponent(TAB_ID),{signal:abort.signal}); }
  catch (e) { if(current()){if(e.status===409){voiceCleanup();pushToast(/voice room is full/.test(e.message)?e.message:'You left the voice room (connection paused too long). Tap Voice to rejoin.');}else{V.pollStale=true;voiceRender();}}return; }
  finally {clearTimeout(timeout);}
  if(!V.on||session!==voiceSession)return;
  if (V.scope === 'area' && city !== state.city) { const wasListen = V.listenOnly; setTimeout(() => { if (V.on && !V.leaving) voiceLeave().then(() => voiceJoin(wasListen)); }, 0); return; } /* area room follows the player across city travel: clean leave+join into the new city's room (mic permission persists, no new prompt) */
  if(city!==state.city||gen!==state._cityGen)return;
  V.pollStale=false;V.members = r.members; if (r.hearMax) V.hearMax = r.hearMax;
  const me = state.account.playerId;
  if (V.transport === 'livekit' && V.lk) { /* LiveKit carries media; mesh peers stay off this session */ V.hearSet = new Set(r.hear || []); V.inSet = new Set(r.inbound || []); for (const [id, p] of [...V.peers]) { voiceDetach(id); voiceClosePeer(id); } } else {
  const hearNew = new Set(r.hear || []), inNew = new Set(r.inbound || []);
  const ids = new Set([...hearNew, ...inNew]); // connect only to voices nearby and to those nearby enough to hear us - not the whole room
  for (const [id, p] of [...V.peers]) { if (!ids.has(id)) { voiceDetach(id); voiceClosePeer(id); } else if (p.audible !== hearNew.has(id)) { p.audible = hearNew.has(id); if (p.audible && p.trackStream) voiceAttach(id, p, p.trackStream); if (!p.audible) { voiceDetach(id); if (p.audio) { p.audio.remove(); p.audio = null; } } } }
  V.hearSet = hearNew; V.inSet = inNew;
  // the lower id calls. A stuck or failed call is rebuilt with a newer generation.
  for (const m of r.members) {
    if (m.id === me || me > m.id || !ids.has(m.id)) continue;
    let p = V.peers.get(m.id);
    if (p && (p.pc.connectionState === 'failed' || (p.pc.connectionState !== 'connected' && Date.now() - p.t0 > 15000))) { if (!p.diag) { p.diag = true; voiceDiag('timeout', p); } voiceClosePeer(m.id); p = null; }
    if (!p) {
      try {
        p = voicePeer(m.id, Date.now() * 100 + (++voiceGenSeq % 100), true);
        const off = await p.pc.createOffer(); if(!current()||V.peers.get(m.id)!==p)return; try { await p.pc.setLocalDescription(voiceTuneSdp(off)); } catch { await p.pc.setLocalDescription(off); }
        if(!current()||V.peers.get(m.id)!==p)return;
        p.send({ d: p.pc.localDescription });
      } catch {
        if(!current())return;
        if(V.peers.get(m.id)===p)voiceClosePeer(m.id);
        // A failed local offer must not skip other nearby voices or this poll's signals.
      }
    }
  }
  for (const sg of r.signals) {
    if(!current())return;
    if (!ids.has(sg.from) || !sg.data) continue;
    const g = sg.data.g || 0, f = sg.data.f || 0, lowerIsThem = sg.from < me;
    let p = V.peers.get(sg.from);
    if (lowerIsThem) { // they call us: a newer generation replaces our side, an older one is ignored
      if (p && g < p.rgen) continue;
      if (!p || g > p.rgen) { voiceClosePeer(sg.from); try{p = voicePeer(sg.from, g, false);p.rgen = g;}catch{continue;} }
    } else { // we call them: accept only replies to our current call
      if (!p || f !== p.gen) continue;
    }
    try {
      if (sg.data.d) {
        await p.pc.setRemoteDescription(sg.data.d);
        if(!current()||V.peers.get(sg.from)!==p)return;
        for (const c of p.pending.splice(0)) { await p.pc.addIceCandidate(c).catch(() => {}); if(!current()||V.peers.get(sg.from)!==p)return; }
        if (sg.data.d.type === 'offer') { const an = await p.pc.createAnswer(); if(!current()||V.peers.get(sg.from)!==p)return; try { await p.pc.setLocalDescription(voiceTuneSdp(an)); } catch { await p.pc.setLocalDescription(an); } if(!current()||V.peers.get(sg.from)!==p)return; p.send({ d: p.pc.localDescription }); }
      } else if (sg.data.c) { if (p.pc.remoteDescription) await p.pc.addIceCandidate(sg.data.c).catch(() => {}); else if(p.pending.length<64)p.pending.push(sg.data.c); }
    } catch {
      if(!current())return;
      if(V.peers.get(sg.from)===p)voiceClosePeer(sg.from);
    }
  }
  } /* end p2p mesh block */
  if(current())voiceRender();
}
function voiceSoundNeedsTap(){return !!((V.ac&&V.pan.size&&['suspended','interrupted'].includes(V.ac.state))||[...V.peers.values()].some(p=>p.needTap));}
function voiceTap() { const hadAc = V.ac && ['suspended','interrupted'].includes(V.ac.state); if (hadAc) V.ac.resume().then(() => { for (const [id, p] of V.peers) if (!p.audio && V.pan.has(id)) p.needTap = false; voiceRender(); }).catch(() => voiceRender()); for (const p of V.peers.values()) if (p.audio) p.audio.play().then(() => { p.needTap = false; voiceRender(); }).catch(() => {}); for (const a of V.lkAudio.values()) a.el.play().catch(() => {}); }
function voicePeerLabel(p) {
  if (!p) return 'connecting';
  if (p.needTap) return 'connected · tap "Turn on sound"';
  if (p.pc.connectionState === 'failed') return 'could not connect (your networks may block voice)';
  if (p.pc.connectionState === 'disconnected') return 'connection dropped, retrying';
  if (p.pc.connectionState === 'connected') return p.flowing ? 'connected · audio arriving' : 'connected · waiting for audio';
  return 'connecting';
}
function voiceLevelWatch(stream, session) { // local speaking indicator from real mic level
  try {
    if (!V.ac) return;
    const src = V.ac.createMediaStreamSource(stream);
    const an = V.ac.createAnalyser(); an.fftSize = 256;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    V.levelCleanup = () => { try { src.disconnect(); an.disconnect(); } catch {} };
    V.levelTimer = setInterval(() => {
      if (session !== voiceSession || V.stream !== stream || !V.on) return;
      an.getByteTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) { const d = (buf[i] - 128) / 128; sum += d * d; }
      const s = !V.muted && Math.sqrt(sum / buf.length) > 0.02;
      if (s !== !!V.speaking) { V.speaking = s; const b = $('btn-mic'); if (b) b.classList.toggle('lk-mic-speaking', s); voiceRender(); }
    }, 200);
  } catch {}
}
function voiceRender() {
  if (!V.on) return;
  $('btn-voice').textContent = V.listenOnly ? 'Voice: listening' : (V.muted ? 'Voice: muted' : 'Voice: LIVE');
  const others = V.members.filter(m => m.id !== state.account.playerId);
  const linked = others.filter(m => V.peers.has(m.id));
  const conn = linked.filter(m => { const p = V.peers.get(m.id); return p && p.pc.connectionState === 'connected'; });
  const flow = conn.filter(m => V.peers.get(m.id).flowing && V.hearSet.has(m.id));
  let msg;
  if (!others.length) msg = 'You are in the room. Waiting for someone else to join.';
  else if (!linked.length) msg = 'No voice connections yet. ' + others.length + (others.length === 1 ? ' person is' : ' people are') + ' in the world voice room.';
  else if (!conn.length) msg = 'Connecting to ' + linked.length + (linked.length === 1 ? ' voice' : ' voices') + '. Nobody can hear anyone yet.';
  else msg = 'Connected to ' + conn.length + ' of ' + linked.length + '. Audio arriving from ' + flow.length + '.' + (others.length > linked.length ? ' ' + others.length + ' total in the room - you hear up to ' + V.hearMax + '.' : '') + (V.listenOnly ? '' : (V.muted ? ' Your mic is muted.' : ' Your mic is sent to connected people.'));
  if(V.pollStale)msg='Voice room updates are delayed. Nearby people and connections may be out of date. Existing audio may continue. Retrying...';
  if (voiceSoundNeedsTap()) msg += ' Sound playback is paused in this browser. Tap "Turn on sound".';
  $('voice-status').textContent = voiceScopeLabel() + ' room. ' + msg;
  $('voice-tap').hidden = !voiceSoundNeedsTap();
  $('voice-mute').hidden = V.listenOnly; $('voice-mute').textContent = V.muted ? 'Unmute mic' : 'Mute mic';
  micBtnRender();
  const ul = $('voice-list'),listKey=JSON.stringify([voiceSession,state.account.playerId,V.speaking,V.members.map(m=>[m.id,m.name,m.listenOnly,V.hearSet.has(m.id),V.blocked.has(m.id),V.peers.get(m.id)?.gen,V.peers.has(m.id)?voicePeerLabel(V.peers.get(m.id)):null])]);
  if(ul.dataset.content===listKey)return;ul.dataset.content=listKey;ul.innerHTML = '';
  for (const m of V.members) {
    const li = document.createElement('li'); const me = m.id === state.account.playerId; const p = V.peers.get(m.id);
    li.className = 'lk-vm' + (me && V.speaking ? ' is-speaking' : '') + (m.listenOnly ? ' is-listen' : '') + (me && V.muted ? ' is-muted' : '');
    li.innerHTML = '<i class="lk-av" aria-hidden="true">' + esc((m.name || '?').trim().charAt(0).toUpperCase()) + '</i><span>' + esc(m.name) + (me ? ' (you)' : '') + (me && V.muted && !m.listenOnly ? ' · muted' : '') + (me && V.speaking ? ' · speaking' : '') + (m.listenOnly ? ' · listening' : '') + (!me && V.hearSet.has(m.id) ? ' · nearby' : '') + (!me && V.peers.has(m.id) ? ' · ' + voicePeerLabel(p) : (!me ? ' · in the room' : '')) + '</span>';
    if (!me) {
      const mb = document.createElement('button'); mb.className = 'lk-mini'; mb.textContent = V.blocked.has(m.id) ? 'Unmute' : 'Mute'; mb.setAttribute('aria-label', (V.blocked.has(m.id) ? 'Unmute ' : 'Mute ') + m.name);
      mb.onclick = () => { if (V.blocked.has(m.id)) V.blocked.delete(m.id); else V.blocked.add(m.id); try { localStorage.setItem('lk.voice.blocked', JSON.stringify([...V.blocked])); } catch {} if (p && p.audio) p.audio.muted = V.blocked.has(m.id); const la = V.lkAudio.get(m.id); if (la) la.el.muted = V.blocked.has(m.id); const n = V.pan.get(m.id); if (n) n.g.gain.value = V.blocked.has(m.id) ? 0 : 1; voiceRender(); };
      const rb = document.createElement('button'); rb.className = 'lk-mini'; rb.textContent = 'Report'; rb.setAttribute('aria-label', 'Report ' + m.name);
      rb.onclick = async () => { const why = prompt('What happened? (short note, saved for the site owner)'); if (why === null) return; try { await vApi('/report', { target: m.id, reason: why }); V.blocked.add(m.id); if (p && p.audio) p.audio.muted = true; const lar = V.lkAudio.get(m.id); if (lar) lar.el.muted = true; const n = V.pan.get(m.id); if (n) n.g.gain.value = 0; pushToast('Reported and muted ' + m.name); voiceRender(); } catch { pushToast('Could not send report'); } };
      li.appendChild(mb); li.appendChild(rb);
      if (SOCIAL_ON) { const dmb = document.createElement('button'); dmb.className = 'lk-mini'; dmb.textContent = 'Message'; dmb.setAttribute('aria-label', 'Message ' + m.name); dmb.onclick = () => { DM.mode='thread';DM.peer = { id: m.id, name: m.name }; if (state.panel === 'dm') state.panel = 'none'; setPanel('dm'); }; li.appendChild(dmb); }
    }
    ul.appendChild(li);
  }
}
window.__voice = V;
/* ---------- Ludo ---------- */
let ludoApplied = 0, ludoBarrier = 0;
let ludoSeq = 0;
let ludoPollPending=false,ludoStale=false;
let ludoTimer = null, ludoG = null, ludoBusy = false, ludoRewarded = null;
const LUDO_COL = ['#e0483b', '#2f7bd9'];
const LUDO_START = [0, 26], LUDO_SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
function ludoStop() { clearInterval(ludoTimer); ludoTimer = null; }
function ludoOpen() {
  ludoStop(); ludoPoll();
  ludoTimer = setInterval(ludoPoll, 1500);
}
async function ludoCall(path, body) {
  if(ludoStale&&['/roll','/move'].includes(path))return;
  if (!state.account || !state.account.token) { pushToast('Join first to play'); return; }
  if (ludoBusy) return; ludoBusy = true;
  const seq=++ludoSeq, me=state.account.playerId; ludoBarrier=seq;
  try {
    const r = await api('/players/' + state.account.playerId + '/ludo' + path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    if(seq===ludoSeq&&me===(state.account&&state.account.playerId)){ludoApplied=seq;ludoStale=false;ludoG = r.game; ludoRender();}
  } catch (e) { pushToast(String(e.message || e)); await ludoPoll(true); }
  ludoBusy = false;
}
async function ludoPoll(force) {
  if(ludoPollPending)return;
  if (ludoBusy && !force) return;
  if (!state.account || !state.account.token) { ludoG = null; ludoRender(); return; }
  const seq=++ludoSeq, me=state.account.playerId;
  ludoPollPending=true;
  try { const r = await boundedRead('/players/' + state.account.playerId + '/ludo'); if(seq<ludoBarrier||seq<ludoApplied||me!==state.account?.playerId)return;ludoApplied=seq;ludoStale=false;ludoG=r.game;ludoRender(); }catch{if(seq>=ludoBarrier&&seq>=ludoApplied&&me===state.account?.playerId){ludoStale=true;ludoRender();}}finally{ludoPollPending=false;}
}
function ludoWire() {
  $('ludo-find').onclick = () => ludoCall('/new', { mode: 'human' });
  $('ludo-bot').onclick = () => ludoCall('/new', { mode: 'computer' });
  $('ludo-roll').onclick = () => ludoCall('/roll', {});
  $('ludo-leave').onclick = () => { ludoCall('/leave', {}); };
}

const EVENT_KINDS = { 'open-stage': 'Open Stage', 'dance-night': 'Dance Night', 'music-hour': 'Music Hour', 'folk-show': 'Folk Show', 'party-time': 'Party Time' };

/* ---------- Echo Dance ---------- */
let echoApplied = 0, echoBarrier = 0;
let echoSeq = 0, echoDemo = 0, echoDeal = null;
let echoPollPending=false,echoStale=false;
let echoTimer = null, echoG = null, echoBusy = false, echoAnimRev = 0, echoPick = [];
const ECHO_MOVES = ['dance', 'party', 'bhangra', 'disco', 'robot', 'spin', 'moonwalk', 'garba'];
const ECHO_LABEL = { dance: 'Dance', party: 'Party', bhangra: 'Bhangra', disco: 'Disco', robot: 'Robot', spin: 'Spin', moonwalk: 'Moonwalk', garba: 'Garba' };
function echoStop() { clearInterval(echoTimer); echoTimer = null; echoDemo++; echoAnimRev = 0; }
function echoOpen() { echoStop(); echoPoll(); echoTimer = setInterval(echoPoll, 1500); }
async function echoCall(path, body) {
  if (!state.account || !state.account.token) { pushToast('Join first to play'); return; }
  if (echoBusy) return; echoBusy = true;
  const seq=++echoSeq, me=state.account.playerId; echoBarrier=seq;
  try {
    const r = await api('/players/' + state.account.playerId + '/echo' + path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    if(seq===echoSeq&&me===(state.account&&state.account.playerId)){echoApplied=seq;echoStale=false;echoG = r.game; echoRender();}
  } catch (e) { pushToast(String(e.message || e)); await echoPoll(true); }
  finally { echoBusy = false; }
}
async function echoPoll(force) {
  if(echoPollPending)return;
  if (echoBusy && !force) return;
  if (!state.account || !state.account.token) { echoG = null; echoRender(); return; }
  const seq=++echoSeq, me=state.account.playerId;
  echoPollPending=true;
  try { const r = await boundedRead('/players/' + state.account.playerId + '/echo'); if(seq<echoBarrier||seq<echoApplied||me!==(state.account&&state.account.playerId))return; echoApplied=seq;echoStale=false; echoG = r.game; echoRender(); } catch {if(seq>=echoBarrier&&seq>=echoApplied&&me===state.account?.playerId){if(!echoStale){echoDemo++;echoAnimRev=0;}echoStale=true;echoRender();}}finally{echoPollPending=false;}
}
function echoRender() {
  if(state.panel!=='echo')return;
  const g = echoG, menu = $('echo-menu'), game = $('echo-game');
  // mobile watch mode: compact top banner (CSS, <=520px) so the dancing avatar stays visible below
  $('panel-echo').classList.toggle('echo-watch', !!(g && g.status === 'playing' && g.phase === 'watch'));
  menu.hidden = !!g; game.hidden = !g;
  if (!g) { echoAnimRev = 0; echoDeal = null; echoPick = []; return; }
  if(echoStale){myEmote=null;$('echo-status').textContent='Game updates paused. Waiting to reconnect before the next move.';$('echo-big').textContent='Connecting...';for(const b of $('echo-pad').children)b.disabled=true;$('echo-submit').hidden=$('echo-clear').hidden=true;return;}
  const deal = JSON.stringify([g.id,g.round,g.attempts]);
  if(deal!==echoDeal){echoDeal=deal;echoPick=[];$('echo-picked').textContent='';}
  const names = g.players.map((p, i) => p ? p.name + (i === g.you ? ' (you)' : '') : 'Waiting…');
  let st;
  if (g.status === 'waiting') st = 'Waiting for another dancer to join… (the computer is available if nobody comes)';
  else if (g.status === 'finished') st = g.forfeit ? (g.winner === g.you ? 'They left - you win!' : 'Game over.') : g.draw ? "A draw - nobody's memory gave in!" : (g.winner === g.you ? 'You remembered best - you win!' : names[g.winner] + ' remembered best.');
  else if (g.phase === 'watch') st = 'Round ' + g.round + ' - watch the ' + g.seqLen + ' moves…';
  else st = 'Round ' + g.round + ' - tap the ' + g.seqLen + ' moves in order' + (g.submitted[g.you] ? ' (submitted - waiting for ' + (names[1 - g.you] || 'the other dancer') + ')' : '') + ' · ' + Math.ceil(g.inputMs / 1000) + 's';
  $('echo-status').textContent = st;
  $('echo-leave').textContent = g.status === 'finished' ? 'Back to menu' : 'Leave game';
  // watch animation: play the served sequence once per round, big in the middle
  const big = $('echo-big');
  if (g.status === 'playing' && g.phase === 'watch' && g.seq && echoAnimRev !== g.rev) {
    echoAnimRev = g.rev; echoPick = [];
    let k = 0; const demo=echoDemo; big.textContent = '…';
    const stepIt = () => {
      if(state.panel!=='echo'||demo!==echoDemo)return;
      if (!echoG || echoG.rev !== g.rev || k >= g.seq.length) { if (echoG && echoG.rev === g.rev) big.textContent = ''; return; }
      const mv = g.seq[k++];
      big.textContent = ECHO_LABEL[mv];
      myEmote = mv; myEmoteAt = performance.now(); // local-only avatar dance; not broadcast, auto-clears like a manual emote
      setTimeout(stepIt, 800);
    };
    setTimeout(stepIt, 600);
  }
  if (g.phase !== 'watch') big.textContent = '';
  // input pad
  const pad = $('echo-pad');
  const canInput = g.status === 'playing' && g.phase === 'input' && !g.submitted[g.you];
  if (!pad.children.length) for (const m of ECHO_MOVES) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lk-chip'; b.textContent = ECHO_LABEL[m];
    b.onclick = () => { if (!echoStale && state.panel==='echo' && echoG && echoG.status==='playing' && echoG.phase==='input' && !echoG.submitted[echoG.you] && echoPick.length < echoG.seqLen) { echoPick.push(m); $('echo-picked').textContent = echoPick.map(x => ECHO_LABEL[x]).join(' · '); $('echo-submit').disabled = echoPick.length !== echoG.seqLen; } };
    pad.appendChild(b);
  }
  for (const b of pad.children) { b.disabled = !canInput; b.style.opacity = canInput ? '1' : '.45'; }
  if (!canInput && g.phase !== 'input') $('echo-picked').textContent = '';
  else if (!canInput) $('echo-picked').textContent = 'Submitted.';
  $('echo-submit').hidden = !canInput; $('echo-clear').hidden = !canInput;
  $('echo-submit').disabled = echoPick.length !== g.seqLen;
  $('echo-log').innerHTML = g.log.slice().reverse().map(l => '<li>' + esc(l) + '</li>').join('');
}
function echoWire() {
  $('echo-find').onclick = () => echoCall('/new', { mode: 'human' });
  $('echo-bot').onclick = () => echoCall('/new', { mode: 'computer' });
  $('echo-leave').onclick = () => { echoCall('/leave', {}); };
  $('echo-clear').onclick = () => { echoPick = []; $('echo-picked').textContent = ''; echoRender(); };
  $('echo-submit').onclick = () => { if (!echoStale && echoG && echoPick.length === echoG.seqLen) { const seq = echoPick.slice(); echoCall('/submit', { seq }); } }; // preserve recalled moves for same-phase retry after failure
  $('ludo-toecho').onclick = e => { e.preventDefault(); setPanel('echo'); };
  $('echo-toludo').onclick = e => { e.preventDefault(); setPanel('ludo'); };
}

/* ---------- Freeze Beat ---------- */
let freezeApplied = 0, freezeBarrier = 0;
let freezeSeq = 0;
let freezePollPending=false,freezeStale=false;
let freezeTimer = null, freezeG = null, freezeBusy = false, freezeSeenRound = 0, freezeSeenAt = 0;
let freezeActx = null, freezeBeatIt = null, freezeSound = false;
try { freezeSound = localStorage.getItem('lk_freeze_sound') === '1'; } catch (e) {}
function freezeBeatStop() { clearInterval(freezeBeatIt); freezeBeatIt = null; }
function freezeBeatStart() {
  if (!freezeSound || freezeBeatIt) return;
  try {
    freezeActx = freezeActx || new (window.AudioContext || window.webkitAudioContext)();
    if (freezeActx.state === 'suspended') freezeActx.resume();
    let step = 0;
    freezeBeatIt = setInterval(() => { // original generated kick pattern, no audio assets
      const t = freezeActx.currentTime;
      const o = freezeActx.createOscillator(), gn = freezeActx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(step % 4 === 0 ? 160 : 110, t);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
      gn.gain.setValueAtTime(0.22, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      o.connect(gn); gn.connect(freezeActx.destination); o.start(t); o.stop(t + 0.16);
      step++;
    }, 240);
  } catch (e) {}
}
function freezeStop() { clearInterval(freezeTimer); freezeTimer = null; freezeBeatStop(); }
function freezeOpen() { freezeStop(); freezePoll(); freezeTimer = setInterval(freezePoll, 500); }
async function freezeCall(path, body) {
  if (!state.account || !state.account.token) { pushToast('Join first to play'); return; }
  if (freezeBusy) return; freezeBusy = true;
  const seq=++freezeSeq, me=state.account.playerId; freezeBarrier=seq;
  try {
    const r = await api('/players/' + state.account.playerId + '/freeze' + path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    if(seq===freezeSeq&&me===(state.account&&state.account.playerId)){freezeApplied=seq;freezeStale=false;freezeG = r.game; freezeRender();}
  } catch (e) { pushToast(String(e.message || e)); await freezePoll(true); }
  finally { freezeBusy = false; }
}
async function freezePoll(force) {
  if(freezePollPending)return;
  if (freezeBusy && !force) return;
  if (!state.account || !state.account.token) { freezeG = null; freezeRender(); return; }
  const seq=++freezeSeq, me=state.account.playerId;
  freezePollPending=true;
  try { const r = await boundedRead('/players/' + state.account.playerId + '/freeze'); if(seq<freezeBarrier||seq<freezeApplied||me!==(state.account&&state.account.playerId))return; freezeApplied=seq;freezeStale=false; freezeG = r.game; freezeRender(); } catch (e) {if(seq>=freezeBarrier&&seq>=freezeApplied&&me===state.account?.playerId){freezeStale=true;freezeRender();}}finally{freezePollPending=false;}
}
function freezeRender() {
  if(state.panel!=='freeze'){freezeBeatStop();return;}
  const g = freezeG, menu = $('freeze-menu'), game = $('freeze-game');
  $('panel-freeze').classList.toggle('freeze-live', !!(g && g.status === 'playing'));
  menu.hidden = !!g; game.hidden = !g;
  if (!g) { freezeSeenRound = 0; freezeBeatStop(); return; }
  if(freezeStale){freezeBeatStop();myEmote=null;$('freeze-status').textContent='Game updates paused. Waiting to reconnect before the next cue.';$('freeze-big').textContent='Connecting...';$('freeze-big').className='';$('freeze-tap').disabled=true;$('freeze-tap').hidden=true;return;}
  const names = g.players.map((p, i) => p ? (p.bot && p.name !== 'Computer' ? p.name + ' (computer)' : p.name) + (i === g.you ? ' (you)' : '') : 'Waiting…');
  let st;
  if (g.status === 'waiting') st = 'Waiting for another dancer… (the computer is available if nobody comes)';
  else if (g.status === 'finished') st = g.forfeit ? (g.winner === g.you ? 'They left - you win!' : 'Game over.') : g.draw ? 'A draw - nobody froze best!' : (g.winner === g.you ? 'You froze fastest - you win!' : names[g.winner] + ' froze fastest.');
  else if (g.phase === 'play') st = 'Round ' + g.round + ' - dance! Freeze the instant the beat stops.' + (g.fouled[g.you] ? ' Too early - this round is lost.' : '');
  else st = 'Round ' + g.round + ' - FREEZE NOW!' + (g.tapped[g.you] ? ' Frozen - waiting…' : '');
  $('freeze-status').textContent = st;
  $('freeze-score').textContent = g.status === 'waiting' ? '' : names.map((n, i) => n + ' ' + '●'.repeat(g.players[i].wins) + '○'.repeat(Math.max(0, g.winTarget - g.players[i].wins))).join('  ·  ');
  $('freeze-leave').textContent = g.status === 'finished' ? 'Back to menu' : 'Leave game';
  const playing = g.status === 'playing' && g.phase === 'play';
  if (playing) freezeBeatStart(); else freezeBeatStop(); // silence is the stop cue's other half
  const big = $('freeze-big');
  if (g.status === 'playing' && g.phase === 'stop') {
    // key on the ROUND, not the rev: the other player's tap bumps rev mid-window
    // and must not restart this device's reaction clock
    if (freezeSeenRound !== g.round) { freezeSeenRound = g.round; freezeSeenAt = performance.now(); myEmote = null; } // reaction measured from the cue on this device; avatar freezes locally
    big.textContent = 'FREEZE!'; big.className = 'freeze-stopcue';
  } else if (g.status === 'playing' && g.phase === 'play') {
    big.textContent = g.fouled[g.you] ? 'Too early!' : 'Dance…'; big.className = 'freeze-playcue';
    if (!g.fouled[g.you]) { myEmote = 'dance'; myEmoteAt = performance.now(); } // local-only avatar dance; not broadcast, auto-clears like a manual emote
  } else { big.textContent = ''; big.className = ''; freezeSeenRound = 0; }
  const tapLive = g.status === 'playing' && (g.phase === 'play' || g.phase === 'stop') && !g.tapped[g.you] && !g.fouled[g.you];
  $('freeze-tap').hidden = g.status !== 'playing'; // end state shows no dead button
  $('freeze-tap').disabled = !tapLive;
  $('freeze-sound').textContent = 'Sound: ' + (freezeSound ? 'on' : 'off');
  $('freeze-log').innerHTML = g.log.slice().reverse().map(l => '<li>' + esc(l) + '</li>').join('');
}

function gamesWire() {
  $('games-ludo').onclick = () => setPanel('ludo');
  $('games-echo').onclick = () => setPanel('echo');
  $('games-freeze').onclick = () => setPanel('freeze');
  $('ludo-togames').onclick = e => { e.preventDefault(); setPanel('games'); };
  $('echo-togames').onclick = e => { e.preventDefault(); setPanel('games'); };
  $('freeze-togames').onclick = e => { e.preventDefault(); setPanel('games'); };
}
function freezeWire() {
  $('freeze-find').onclick = () => freezeCall('/new', { mode: 'human' });
  $('freeze-bot').onclick = () => freezeCall('/new', { mode: 'computer' });
  $('freeze-leave').onclick = () => freezeCall('/leave', {});
  $('freeze-sound').onclick = () => { freezeSound = !freezeSound; try { localStorage.setItem('lk_freeze_sound', freezeSound ? '1' : '0'); } catch (e) {} if (!freezeSound) freezeBeatStop(); freezeRender(); };
  $('freeze-tap').onclick = () => {
    if (freezeStale || !freezeG || freezeG.status !== 'playing') return;
    if (freezeG.phase === 'stop' && freezeSeenAt) { const ms = Math.round(performance.now() - freezeSeenAt); freezeCall('/tap', { reactionMs: ms }); } // retain cue origin for same-round retry after network failure
    else freezeCall('/tap', {}); // during the music this is a false start and loses the round
  };
  $('freeze-toludo').onclick = e => { e.preventDefault(); setPanel('ludo'); };
  $('freeze-toecho').onclick = e => { e.preventDefault(); setPanel('echo'); };
  $('ludo-tofreeze').onclick = e => { e.preventDefault(); setPanel('freeze'); };
  $('echo-tofreeze').onclick = e => { e.preventDefault(); setPanel('freeze'); };
}
function ludoXY(g, pl, prog, idx) {
  const cx = 150, cy = 150;
  if (prog === -1) { const bx = pl === 0 ? 60 : 240, by = pl === 0 ? 38 : 262; return [bx + (idx % 2) * 22 - 11, by + Math.floor(idx / 2) * 22 - 11]; }
  if (prog === 56) { return [cx + (pl === 0 ? -34 : 34) + (idx - 1.5) * 7, cy + 34]; }
  const ang = a => (a / 52) * Math.PI * 2 - Math.PI / 2;
  if (prog <= 50) { const a = ang((LUDO_START[pl] + prog) % 52); return [cx + 118 * Math.cos(a), cy + 118 * Math.sin(a)]; }
  const a = ang((LUDO_START[pl] + 50) % 52), r = 118 - (prog - 50) * 16; return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}
function ludoRender() {
  const g = ludoG;
  $('ludo-menu').hidden = !!g; $('ludo-game').hidden = !g;
  if (!g) return;
  const NS = 'http://www.w3.org/2000/svg', svg = $('ludo-board'); svg.innerHTML = '';
  const el = (t, a, parent) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); (parent || svg).appendChild(e); return e; };
  el('circle', { cx: 150, cy: 150, r: 128, fill: '#0f3a32', stroke: 'rgba(255,255,255,.2)' });
  for (let i = 0; i < 52; i++) {
    const a = (i / 52) * Math.PI * 2 - Math.PI / 2, safe = LUDO_SAFE.includes(i);
    el('circle', { cx: 150 + 118 * Math.cos(a), cy: 150 + 118 * Math.sin(a), r: safe ? 6 : 4.5, fill: i === 0 ? LUDO_COL[0] : i === 26 ? LUDO_COL[1] : safe ? '#ffd23f' : 'rgba(255,255,255,.25)' });
  }
  for (let pl = 0; pl < 2; pl++) for (let k = 1; k <= 5; k++) { const [x, y] = ludoXY(g, pl, 50 + k, 0); el('circle', { cx: x, cy: y, r: 4.5, fill: LUDO_COL[pl], opacity: .4 }); }
  for (let pl = 0; pl < 2; pl++) { const [bx, by] = ludoXY(g, pl, -1, 0); el('rect', { x: bx - 22, y: by - 22, width: 66, height: 66, rx: 12, fill: LUDO_COL[pl], opacity: .18 }); }
  const names = g.players.map((p, i) => p ? p.name + (i === g.you ? ' (you)' : '') : 'Waiting…');
  g.pieces.forEach((arr, pl) => arr.forEach((prog, idx) => {
    const [x, y] = ludoXY(g, pl, prog, idx);
    const movable = !ludoStale && pl === g.you && g.legal.includes(idx);
    const c = el('circle', { cx: x, cy: y, r: movable ? 10 : 8, fill: LUDO_COL[pl], stroke: movable ? '#ffd23f' : '#fff', 'stroke-width': movable ? 3 : 1.5 });
    c.setAttribute('aria-label', (pl === g.you ? 'Your' : 'Their') + ' ' + g.players[pl].color + ' piece ' + (idx + 1) + (prog === -1 ? ', at base' : prog === 56 ? ', home' : ', on the board') + (movable ? ', can move' : ''));
    if (movable) { c.setAttribute('role', 'button'); c.setAttribute('tabindex', '0'); c.style.cursor = 'pointer'; c.setAttribute('class', 'ludo-movable'); const go = () => ludoCall('/move', { piece: idx }); c.addEventListener('click', go); c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }); }
  }));
  const T = (x, y, t, fill) => { const e = el('text', { x, y, 'text-anchor': 'middle', fill, 'font-size': 11, 'font-weight': 700 }); e.textContent = t; };
  T(60, 100, names[0].slice(0, 14), '#ffb3ab'); T(240, 200, names[1].slice(0, 14), '#a9cdf5');
  const done = pl => g.pieces[pl].filter(p => p === 56).length;
  T(150, 146, 'Home', '#f3ead2'); T(150, 162, done(0) + ' - ' + done(1), '#ffd23f');
  const mine = g.turn === g.you;
  let st;
  if (g.status === 'waiting') st = 'Waiting for another player to join… (the computer is available if nobody comes)';
  else if (g.status === 'finished') st = g.winner === g.you ? 'You won!' + (g.reward && g.reward.pid ? ' +' + g.reward.points + ' points' : '') : (g.players[g.winner].name + ' won.');
  else st = mine ? (g.phase === 'roll' ? 'Your turn: roll the dice.' : 'Your turn: tap a glowing piece to move it.') : 'Waiting for ' + g.players[g.turn].name + '…';
  $('ludo-status').textContent = ludoStale?'Game updates paused. Board positions may be old. Waiting to reconnect.':st;
  $('ludo-roll').hidden = !(!ludoStale && g.status === 'playing' && mine && g.phase === 'roll');
  $('ludo-leave').textContent = g.status === 'finished' ? 'Back to menu' : 'Leave game';
  $('ludo-dice').textContent = g.dice ? (mine ? 'You' : g.players[g.turn].name) + ' rolled ' + g.dice : '';
  $('ludo-log').innerHTML = g.log.slice().reverse().map(l => '<li>' + esc(l) + '</li>').join('');
  if (g.status === 'finished' && g.you >= 0 && ludoRewarded !== g.id) { ludoRewarded = g.id; if (g.reward && g.reward.pid === state.account.playerId) { setPoints(state.points + g.reward.points); chime([523, 659, 784], .4); } }
}
document.addEventListener('DOMContentLoaded', boot);
{ const cl = document.getElementById('credits-link'); if (cl) cl.onclick = e => { e.preventDefault(); setPanel('help'); }; }
window.__lk = { footballVisit, outing, get drivePractice(){return drivePractice;}, get football(){return football;}, discovery, loadTransit, abortTransit, arriveTransit, pollWorld, setVehicle, get transitSound() { return transitNode ? { kind: transitNode.kind, gain: +transitNode.g.gain.value.toFixed(3), ac: audio() && audio().state } : null; }, /* 150i */ /* 150 */ occDebug: () => ({ xr: occStash.size, hold: +(cam._occX || 0).toFixed(2) }), /* 149 */ voice: V, ping, cam, taxiRoute, taxiDropoff, taxiCurbPoints, taxiGrid, get worldData() { return worldData; }, remotes, beatNow, FLY, splashes, parkSpotClearLand, buildVehicle, scene, camera, parked, enterParked, useParkedButton, loadCity, startTaxi, taxiPlaces, openTaxiPanel, step(dt) { updatePlayer(dt); footballTick(dt);drivePracticeTick(dt); discovery.tick(); updateRemotes(dt); updateCamera(dt); updateBalls(dt); updateWaves(dt); updateLabels(); } /* 118v 118x */, get remotes() { return remotes; }, state, pickups, cam, get balls() { return balls; }, get waves() { return waves; }, get player() { return player; }, get scene() { return scene; }, get camera() { return camera; }, get world() { return worldData; }, get renderer() { return renderer; }, respawnPickup, get sparks() { return sparks; }, get freeze() { return { g: freezeG, beat: !!freezeBeatIt, sound: freezeSound, actx: freezeActx ? freezeActx.state : null }; } };

/* ---- social DMs / server block / report (SOCIAL flag; every path below is unreachable when SOCIAL_ON is false) ---- */
var SOCIAL_ON = false, PAIR_UI_ON=false;
// DM.gen bumps on open, peer switch, close and block: every async completion checks it plus the peer id before touching the UI.
const DM = { mode:'inbox',peer: null, timer: null, gen: 0, polling: false, loadingOlder: false, seen: new Map(), more: false, all: [], drafts: {}, rev: {}, peerShown: null };
function dmApi(p, body) { return api('/players/' + state.account.playerId + p, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) }); }
const dmLive = (gen, id) => SOCIAL_ON && gen === DM.gen && DM.peer && DM.peer.id === id && state.panel === 'dm';
/* ---------- world text chat (global + area rooms) ---------- */
const CHAT = { bgSeen: 0, tab: 'global', seen: 0, timer: null, gen: 0, busy: false, roomShown: '' };
const chatRoomKey = () => CHAT.tab === 'area' ? 'city:' + state.city : 'global';
function chatStatus(t, err) { const el = $('chat-status'); el.textContent = t || ''; el.style.color = err ? '#e88' : ''; }
function chatSyncTabs() {
  const area = CHAT.tab === 'area';
  $('chat-tab-global').classList.toggle('is-on', !area);
  $('chat-tab-area').classList.toggle('is-on', area);
  $('chat-title').textContent = area ? 'Area chat' : 'Global chat';
  $('chat-scope-note').textContent = area ? 'Only players in ' + (state.city === 'kerala' ? 'Kerala' : (CITY_DEFS[state.city] || {}).name || 'this city') + ' read this room. It follows you when you travel.' : 'Everyone in the world reads this room.';
}
function chatStop() { CHAT.gen++; if (CHAT.timer) { clearInterval(CHAT.timer); CHAT.timer = null; } }
function chatOpen() {
  CHATBG.n = 0; chatBadge(); CHATBG.base = null;
  if (CHAT.timer) { clearInterval(CHAT.timer); CHAT.timer = null; }
  const gen = ++CHAT.gen;
  CHAT.seen = 0; CHAT.roomShown = '';
  $('chat-thread').innerHTML = '';
  chatSyncTabs();
  chatFetch(gen);
  CHAT.timer = setInterval(() => chatFetch(gen), 3000);
}
async function chatFetch(gen) {
  if (CHAT.busy || state.panel !== 'chat' || !state.account || !state.account.playerId) return;
  const room = chatRoomKey();
  if (room !== CHAT.roomShown) { CHAT.roomShown = room; CHAT.seen = 0; $('chat-thread').innerHTML = ''; chatSyncTabs(); } /* travel moved the area room */
  CHAT.busy = true;
  try {
    const r = await api('/players/' + state.account.playerId + '/chat?room=' + encodeURIComponent(room) + '&after=' + CHAT.seen);
    if (gen !== CHAT.gen) return;
    if (r.messages && r.messages.length) chatAppend(r.messages);
  } catch (e) { if (gen === CHAT.gen) chatStatus(e.message, true); }
  finally { CHAT.busy = false; }
}
function chatAppend(list) {
  const ul = $('chat-thread');
  const nearBottom = ul.scrollTop + ul.clientHeight >= ul.scrollHeight - 40;
  for (const m of list) {
    if (!(m.id > CHAT.seen)) continue;
    CHAT.seen = m.id;
    const mine = !!(state.account && m.sender === state.account.playerId);
    const li = document.createElement('li');
    li.className = 'lk-chat-msg' + (mine ? ' is-mine' : '');
    const head = document.createElement('div'); head.className = 'lk-chat-head';
    const who = document.createElement('b'); who.textContent = mine ? 'You' : (m.name || 'Player');
    const tm = document.createElement('time'); const d = m.at ? new Date(m.at) : new Date();
    tm.textContent = isNaN(d) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    head.appendChild(who); head.appendChild(tm);
    const body = document.createElement('div'); body.className = 'lk-chat-body'; body.textContent = m.body;
    li.appendChild(head); li.appendChild(body);
    if (/^\p{Extended_Pictographic}{1,3}$/u.test(String(m.body).trim())) body.classList.add('is-emoji');
    ul.appendChild(li);
    CHAT.bgSeen = Math.max(CHAT.bgSeen || 0, m.id);
  }
  while (ul.children.length > 120) ul.removeChild(ul.firstChild);
  if (nearBottom) ul.scrollTop = ul.scrollHeight;
}
/* unread badge: while the chat panel is closed, poll the global room lightly and count messages from others */
const CHATBG = { n: 0, base: null, busy: false };
function chatBadge() { const mb = $('btn-menu'); if (mb) { let d = mb.querySelector('.lk-badge'); if (!CHATBG.n) { if (d) d.remove(); } else { if (!d) { d = document.createElement('span'); d.className = 'lk-badge'; mb.appendChild(d); } d.textContent = CHATBG.n > 9 ? '9+' : String(CHATBG.n); } } const b = $('btn-chat'); if (!b) return; let s = b.querySelector('.lk-badge'); if (!CHATBG.n) { if (s) s.remove(); return; } if (!s) { s = document.createElement('span'); s.className = 'lk-badge'; b.appendChild(s); } s.textContent = CHATBG.n > 9 ? '9+' : String(CHATBG.n); b.setAttribute('aria-label', 'Text chat, ' + CHATBG.n + ' unread'); }
async function chatBgPoll() {
  if (CHATBG.busy || document.hidden || state.panel === 'chat' || !state.account || !state.account.playerId) { if (state.panel === 'chat') { CHATBG.n = 0; CHATBG.base = Math.max(CHATBG.base || 0, CHAT.bgSeen || 0); chatBadge(); } return; }
  CHATBG.busy = true;
  try {
    const r = await api('/players/' + state.account.playerId + '/chat?room=global&after=' + (CHATBG.base || 0));
    const ms = (r && r.messages) || [];
    if (CHATBG.base === null) { CHATBG.base = ms.length ? ms[ms.length - 1].id : 0; }
    else if (ms.length) { CHATBG.base = ms[ms.length - 1].id; CHATBG.n += ms.filter(m => m.sender !== state.account.playerId).length; chatBadge(); }
  } catch {} finally { CHATBG.busy = false; }
}
setInterval(chatBgPoll, 8000); setTimeout(chatBgPoll, 2500);
function chatSetTab(tab) { if (CHAT.tab === tab) return; CHAT.tab = tab; CHAT.roomShown = ''; CHAT.seen = 0; $('chat-thread').innerHTML = ''; chatSyncTabs(); chatFetch(CHAT.gen); }

/* ---- ACCOUNT: email sign-in via Privy (server-side; link or recover an explorer) ---- */
const ACCT = { mode: 'link', step: 'email', email: '', busy: false };
function acctSet(mode) {
  ACCT.mode = mode; ACCT.step = 'email'; ACCT.email = '';
  $('acct-tab-link').setAttribute('aria-selected', String(mode === 'link'));
  $('acct-tab-recover').setAttribute('aria-selected', String(mode === 'recover'));
  $('acct-title').textContent = mode === 'link' ? 'Save your explorer' : 'Get your explorer back';
  $('acct-sub').textContent = mode === 'link'
    ? 'Add your email so you can get this explorer back on any phone or after a reset. We only use it to sign you in. No spam.'
    : 'Playing on a new phone? Enter the email you saved and we will bring your explorer back here.';
  $('acct-code').hidden = true; $('acct-code').value = ''; $('acct-email').hidden = false; $('acct-email').disabled = false;
  $('acct-go').textContent = 'Send code'; $('acct-status').textContent = '';
}
function acctOpen() { acctSet(ACCT.mode); }
async function acctSubmit(ev) {
  ev.preventDefault(); if (ACCT.busy) return;
  const st = $('acct-status'); ACCT.busy = true; $('acct-go').disabled = true;
  try {
    if (ACCT.step === 'email') {
      const email = $('acct-email').value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { st.textContent = 'Enter a valid email.'; return; }
      if (ACCT.mode === 'link' && !(state.account && state.account.playerId)) { st.textContent = 'Start playing first, then save your explorer.'; return; }
      await api('/privy/init', { method: 'POST', body: JSON.stringify({ email }) });
      ACCT.email = email; ACCT.step = 'code';
      $('acct-email').disabled = true; $('acct-code').hidden = false; $('acct-code').focus();
      $('acct-go').textContent = 'Verify'; st.textContent = 'We sent a 6-digit code to ' + email + '. It can take a minute.';
    } else {
      const code = $('acct-code').value.replace(/\D/g, '');
      if (code.length !== 6) { st.textContent = 'Enter the 6-digit code.'; return; }
      const r = await api('/privy/verify', { method: 'POST', body: JSON.stringify({ mode: ACCT.mode, email: ACCT.email, code, playerId: state.account && state.account.playerId }) });
      if (ACCT.mode === 'link') { st.textContent = 'Saved. This explorer is now linked to ' + r.email + '.'; pushToast('Explorer saved to ' + r.email, 'invite', true); ACCT.step = 'done'; $('acct-code').hidden = true; $('acct-go').hidden = true; }
      else {
        state.account = { playerId: r.player.id, token: r.token, name: r.player.name, district: r.player.district, look: r.player.look };
        saveAccount(); st.textContent = 'Welcome back, ' + r.player.name + '. Reloading...'; setTimeout(() => location.reload(), 900);
      }
    }
  } catch (e) { st.textContent = e.message || 'Something went wrong. Try again.'; }
  finally { ACCT.busy = false; $('acct-go').disabled = false; }
}
/* ---- DAILY DROP: one spot per day for everyone, +points once per explorer per day (points only) ---- */
let DROP = null, dropAt = 0;
async function dropRefresh() {
  try { const r = await fetch('/api/drop'); if (!r.ok) return; DROP = await r.json(); dropAt = Date.now(); } catch {}
  dropChip();
}
function dropChip() {
  const el = document.getElementById('drop-chip'); if (!el) return;
  if (!DROP || !DROP.drop || !state.account || !state.account.playerId) { el.hidden = true; return; }
  const d = DROP.drop; let txt = 'Daily drop: ' + d.cityName + ' +' + d.reward;
  if (player && state.city === d.city && Number.isFinite(player.x)) {
    const dx = d.x - player.x, dz = d.z - player.z, m = Math.round(Math.hypot(dx, dz));
    const ang = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(ang / 45) % 8];
    txt = 'Drop ' + m + 'm ' + dir + ' +' + d.reward;
  }
  el.textContent = txt; el.hidden = false;
}
setInterval(() => { if (state.account && state.account.playerId) { if (Date.now() - dropAt > 120000) dropRefresh(); else dropChip(); } }, 1500);
let dmErr = false; const dmMsg = (t, err) => { $('dm-status').textContent = t; dmErr = !!err; };
function dmSaveDraft() { if (DM.peerShown) { const v = $('dm-input').value; if (v) DM.drafts[DM.peerShown] = v; else delete DM.drafts[DM.peerShown]; } }
const DM_GONE = new Set(); // ids this tab deleted or saw leave: ids are never reused, so a late (held) poll response cannot bring them back
let DM_EPOCH = 0; // bumps on every delete/prune: a poll that started before one is discarded whole, so tombstone eviction can never let a stale response resurrect a row
function dmGone(id) { DM_EPOCH++; DM_GONE.add(id); if (DM_GONE.size > 2000) DM_GONE.delete(DM_GONE.values().next().value); }
function dmAdd(msgs) { for (const m of msgs) if (!DM_GONE.has(m.id)) DM.seen.set(m.id, m); } // history already seen stays on screen: a new message cannot push the oldest one out
function dmRenderThread(keepScroll) {
  const ul = $('dm-thread'), prevH = ul.scrollHeight, prevT = ul.scrollTop; ul.innerHTML = '';
  const all = [...DM.seen.values()].sort((x, y) => x.id - y.id);
  for (const m of all) { const li = document.createElement('li'), mine = m.sender === state.account.playerId; li.className = mine ? 'me' : '';
    const sp = document.createElement('span'); sp.textContent = m.body; li.appendChild(sp);
    if (mine) { const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'dm-del'; bt.textContent = 'Delete'; bt.setAttribute('aria-label', 'Delete this message for both of you'); bt.onclick = () => dmDelete(m.id); li.appendChild(bt); }
    ul.appendChild(li); }
  if (keepScroll) ul.scrollTop = prevT + (ul.scrollHeight - prevH); else ul.scrollTop = ul.scrollHeight;
  $('dm-older').hidden = !DM.more; DM.all = all;
}
async function dmLoadOlder() {
  const gen = DM.gen, id = DM.peer && DM.peer.id; if (!id || !DM.all.length || DM.loadingOlder) return; // one page request at a time
  DM.loadingOlder = true; const ep = DM_EPOCH;
  try { const r = await dmApi('/dm?with=' + encodeURIComponent(id) + '&before=' + DM.all[0].id); if (!dmLive(gen, id) || ep !== DM_EPOCH) return; dmAdd(r.messages); DM.more = r.hasMore; dmRenderThread(true); } // a page that raced a delete/prune is dropped whole; the next tap re-fetches current data
  catch (e) { if (dmLive(gen, id)) dmMsg(e.message); }
  finally { if (gen === DM.gen) DM.loadingOlder = false; }
}
async function dmDelete(mid) { // sender-only; the server removes it for both people. A failed delete leaves the message on screen.
  const gen = DM.gen, id = DM.peer && DM.peer.id;
  try { await api('/players/' + state.account.playerId + '/dm/' + mid, { method: 'DELETE' }); if (!dmLive(gen, id)) return; DM.seen.delete(mid); dmGone(mid); dmRenderThread(true); }
  catch (e) { if (dmLive(gen, id)) dmMsg(e.status === 404 ? 'That message is already gone.' : e.message, true); if (e.status === 404 && dmLive(gen, id)) { DM.seen.delete(mid); dmGone(mid); dmRenderThread(true); } }
}
async function dmPoll() {
  const gen = DM.gen, id = DM.peer && DM.peer.id;
  if (!SOCIAL_ON || !id || state.panel !== 'dm' || DM.polling) return; // never overlap polls: a slow response cannot rewind a newer one
  DM.polling = true;
  try {
    const ep = DM_EPOCH; const before = new Set(DM.seen.keys()); // snapshot BEFORE the request: anything added while it is in flight (my own send) is never a prune candidate
    const r = await dmApi('/dm?with=' + encodeURIComponent(id));
    if (!dmLive(gen, id) || ep !== DM_EPOCH) return;
    const first = DM.seen.size === 0; dmAdd(r.messages); if (first) DM.more = r.hasMore; // `before` = what was on screen when this poll started: a message I send mid-poll is never pruned by it
    { // reconcile deletions/expiry: re-read every page that covers what is on screen (bounded), then drop on-screen ids the server no longer returns inside that covered range
      const fetched = new Set(r.messages.map(m => m.id)); let low = r.hasMore && r.messages.length ? r.messages[0].id : -1, lastMore = r.hasMore, pages = 0, maxPages = Math.min(100, Math.max(20, Math.ceil(before.size / 50) + 2));
      let minSeen = Infinity; for (const k of before) if (k < minSeen) minSeen = k;
      while (lastMore && low > minSeen && pages++ < maxPages) { const o = await dmApi('/dm?with=' + encodeURIComponent(id) + '&before=' + low); if (!dmLive(gen, id) || ep !== DM_EPOCH) return; for (const m of o.messages) fetched.add(m.id); lastMore = o.hasMore; low = o.messages.length ? o.messages[0].id : -1; if (!o.messages.length) lastMore = false; }
      if (lastMore && low > minSeen) { for (const k of before) if (k < low) DM.seen.delete(k); DM.more = true; } // hard bound (100 pages, ~5000 messages): rows older than the reconciled window leave the screen WITHOUT a tombstone (they are not deleted), so Load older re-fetches them current from the server
      for (const k of before) if (k >= (lastMore ? low : -1) && !fetched.has(k)) { DM.seen.delete(k); dmGone(k); }
    }
    if (r.retentionDays && $('dm-retention')) $('dm-retention').textContent = 'Messages are stored as readable text on the server and expire from this chat after ' + r.retentionDays + (r.retentionDays === 1 ? ' day' : ' days') + '. Server backups may keep copies longer. You can remove messages you sent from both chats.';
    const ul = $('dm-thread'); dmRenderThread(DM.seen.size > 50 && ul.scrollTop + ul.clientHeight < ul.scrollHeight - 4);
    if (dmErr) dmMsg(''); // a good poll clears an old error only; confirmations (Reported, Unblocked) are not wiped by the next poll
    $('dm-send').disabled = false; $('dm-unblock').hidden = true;
  } catch (e) {
    if (!dmLive(gen, id)) return;
    dmMsg(e.status === 403 ? 'You cannot message this person.' : e.message, true); $('dm-send').disabled = e.status === 403; $('dm-unblock').hidden = e.status !== 403;
  } finally { if (gen === DM.gen) DM.polling = false; }
}
async function dmBlockedList() {
  const gen = DM.gen; const ul = $('dm-blocked-list'); ul.innerHTML = ''; dmMsg('');
  try {
    const r = await dmApi('/blocks'); if (gen !== DM.gen || state.panel !== 'dm' || DM.peer) return;
    const people = r.people || [];
    if (!people.length) { const li = document.createElement('li'); li.textContent = 'You have not blocked anyone.'; ul.appendChild(li); return; }
    for (const p of people) { const li = document.createElement('li'); const sp = document.createElement('span'); sp.textContent = p.name; const b = document.createElement('button'); b.className = 'lk-mini lk-tap'; b.textContent = 'Unblock'; b.setAttribute('aria-label', 'Unblock ' + p.name);
      b.onclick = async () => { b.disabled = true; try { await dmApi('/unblock', { target: p.id }); } catch (e) { if (gen === DM.gen) dmMsg(e.message); } if (gen === DM.gen && state.panel === 'dm' && !DM.peer) dmBlockedList(); };
      li.appendChild(sp); li.appendChild(b); ul.appendChild(li); }
  } catch (e) { if (gen === DM.gen) dmMsg(e.message); }
}
let dmInboxRows=[],dmInboxMore=false,dmInboxBusy=false;
async function dmInboxLoad(older=false){
 const gen=DM.gen;if(!SOCIAL_ON||DM.mode!=='inbox'||state.panel!=='dm'||dmInboxBusy)return;
 dmInboxBusy=true;const list=$('dm-inbox-list');if(!older){dmInboxRows=[];list.textContent='Loading chats...';} $('dm-inbox-more').disabled=true;
 try{const before=older&&dmInboxRows.length?dmInboxRows.at(-1).latestId:null;
  const r=await dmApi('/dm/inbox'+(before?'?before='+before:''));if(gen!==DM.gen||DM.mode!=='inbox'||state.panel!=='dm')return;
  for(const row of r.conversations)if(!dmInboxRows.some(x=>x.id===row.id))dmInboxRows.push(row);
  dmInboxMore=r.hasMore;list.replaceChildren();
  for(const row of dmInboxRows){const li=document.createElement('li'),b=document.createElement('button'),name=document.createElement('strong'),preview=document.createElement('span');
   b.type='button';b.className='lk-inbox-chat';name.textContent=row.name+(row.unread?' · '+row.unread+' unread':'');preview.textContent=row.body;b.append(name,preview);
   b.onclick=()=>{DM.mode='thread';DM.peer={id:row.id,name:row.name};dmOpen();};li.append(b);list.append(li);}
  if(!dmInboxRows.length)list.textContent='No chats yet. Use Message beside a person in Voice to start one. You do not need to join Voice to read existing chats.';
  $('dm-inbox-more').hidden=!dmInboxMore;dmMsg('');
 }catch{if(gen===DM.gen){list.textContent='Chats are unavailable. Reopen Messages to retry.';dmMsg('Your messages have not been reset.',true);}}
 finally{if(gen===DM.gen){dmInboxBusy=false;$('dm-inbox-more').disabled=false;}}
}
function dmShowInbox(){DM.mode='inbox';DM.peer=null;if(state.panel==='dm')dmOpen();else setPanel('dm');}
function dmOpen() {callCleanupRender();
  dmSaveDraft(); DM.gen++; DM.polling = false; DM.loadingOlder = false;dmInboxBusy=false; clearInterval(DM.timer); DM.timer = null; dmMsg('');
  const inbox=DM.mode==='inbox',thread=!inbox&&!!DM.peer;
  callStop();$('dm-call').hidden=!(PAIR_UI_ON&&thread);if(PAIR_UI_ON&&thread)callOpen();
  $('call-check-area').hidden=!(inbox&&PAIR_UI_ON);$('call-check-open').hidden=true;$('call-check-status').textContent='No background call notifications. Check here for a pending invitation.';
  $('dm-inbox').hidden=!inbox;$('dm-inbox-back').hidden=inbox;
  for (const id of ['dm-thread', 'dm-form', 'dm-safety']) $(id).hidden = !thread;
  $('dm-blocked').hidden = thread||inbox; $('dm-older').hidden = true; $('dm-unblock').hidden = true;
  if(inbox){DM.peerShown=null;$('dm-title').textContent='Messages';dmInboxLoad();return;}
  if (!thread) { DM.peerShown = null; $('dm-title').textContent = 'Blocked people'; dmBlockedList(); return; }
  if (DM.peerShown !== DM.peer.id) { DM.seen = new Map(); DM.more = false; DM.all = []; DM.peerShown = DM.peer.id; }
  $('dm-input').value = DM.drafts[DM.peer.id] || ''; // per-peer draft: one person's unsent text never carries to another
  $('dm-title').textContent = 'Message ' + DM.peer.name; $('dm-thread').innerHTML = ''; $('dm-send').disabled = false;
  dmPoll(); DM.timer = setInterval(dmPoll, 3000);
}
function dmStop() { callStop(); if (DM.timer || DM.peerShown) dmSaveDraft(); DM.gen++; DM.polling = false; DM.loadingOlder = false; clearInterval(DM.timer); DM.timer = null; }
function dmWire() {
 $('call-invite').onclick=()=>callAction('invite');$('call-accept').onclick=()=>callAction('accept');$('call-end').onclick=()=>callAction('end');$('call-options').onclick=callOptions;
  $('chat-tab-global').onclick=()=>chatSetTab('global');$('chat-tab-area').onclick=()=>chatSetTab('area');
  $('chat-quick').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; const i = $('chat-input'); i.value = (i.value ? i.value + ' ' : '') + b.textContent; i.focus(); if (b.textContent.length <= 3 || /\?$/.test(b.textContent)) $('chat-form').requestSubmit(); };
  $('chat-form').onsubmit = async ev => {
    ev.preventDefault(); const text = $('chat-input').value.trim(); if (!text || !state.account || !state.account.playerId) return;
    $('chat-send').disabled = true;
    try {
      const r = await api('/players/' + state.account.playerId + '/chat', { method: 'POST', body: JSON.stringify({ room: chatRoomKey(), body: text }) });
      $('chat-input').value = ''; if (r.message) chatAppend([r.message]); chatStatus(''); bumpGoal('chat');
    } catch (e) { chatStatus(e.status === 429 ? 'Slow down a little.' : e.message, true); }
    finally { $('chat-send').disabled = false; }
  };
  $('call-check').onclick=callInboxCheck;$('call-check-open').onclick=callInboxOpen;$('call-cleanup-retry').onclick=callRetryCleanup;$('btn-messages').onclick=dmShowInbox;$('dm-inbox-back').onclick=dmShowInbox;$('dm-inbox-more').onclick=()=>dmInboxLoad(true);
  $('dm-older').onclick = dmLoadOlder;
  $('dm-input').addEventListener('input', () => { if (DM.peerShown) DM.rev[DM.peerShown] = (DM.rev[DM.peerShown] || 0) + 1; });
  $('dm-form').onsubmit = async ev => {
    ev.preventDefault(); const text = $('dm-input').value.trim(); const gen = DM.gen, id = DM.peer && DM.peer.id; if (!text || !id) return;
    const rev0 = DM.rev[id] || 0; // input revision at click: any typing afterwards (even identical text) means the box holds a NEW draft
    $('dm-send').disabled = true;
    try { await dmApi('/dm', { to: id, body: text }); if ((DM.rev[id] || 0) === rev0) { if (DM.peerShown === id && DM.peer && DM.peer.id === id && state.panel === 'dm' && $('dm-input').value.trim() === text) $('dm-input').value = ''; if (DM.drafts[id] === text) delete DM.drafts[id]; } /* untouched since the click: clear what was sent; edited since: keep it */ if (dmLive(gen, id)) { $('dm-send').disabled = false; dmPoll(); } }
    catch (e) { if (dmLive(gen, id)) { dmMsg(e.status === 403 ? 'You cannot message this person.' : e.message); $('dm-send').disabled = e.status === 403; $('dm-unblock').hidden = e.status !== 403; } }
  };
  $('dm-block').onclick = async () => {
    const id0 = DM.peer && DM.peer.id, name = DM.peer && DM.peer.name; if (!id0 || !confirm('Block ' + name + '? Neither of you can message or voice-chat with the other until you unblock.')) return;
    const gen = ++DM.gen, id = id0; DM.polling = false; DM.loadingOlder = false; // invalidates every in-flight poll/page/send completion from before the block
    $('dm-send').disabled = true; // no sending while the block request is pending; restored below if it fails
    try { await dmApi('/block', { target: id }); if (dmLive(gen, id)) { dmMsg('Blocked. You can unblock from this screen or from the Voice panel (Blocked people).'); DM.polling = false; dmPoll(); } } catch (e) { if (dmLive(gen, id)) { dmMsg(e.message); $('dm-send').disabled = false; } }
  };
  $('dm-unblock').onclick = async () => {
    const id = DM.peer && DM.peer.id; if (!id) return; const gen = ++DM.gen; DM.polling = false; DM.loadingOlder = false;
    try { await dmApi('/unblock', { target: id }); if (dmLive(gen, id)) { dmMsg('Unblocked.'); DM.polling = false; dmPoll(); } } catch (e) { if (dmLive(gen, id)) dmMsg(e.message); }
  };
  $('dm-report').onclick = async () => {
    const gen = DM.gen, id = DM.peer && DM.peer.id; if (!id) return;
    try { await dmApi('/report', { target: id, category: $('dm-cat').value }); if (dmLive(gen, id)) dmMsg('Reported. Reports are only saved for now and nobody reviews them yet, so use Block to stop messages from this person.'); } catch (e) { if (dmLive(gen, id)) dmMsg(e.message); }
  };
  const vb = document.createElement('button'); vb.className = 'lk-mini lk-tap'; vb.id = 'voice-blocked'; vb.textContent = 'Blocked people'; vb.hidden = true; vb.onclick = () => { DM.mode='blocked';DM.peer = null; if (state.panel === 'dm') state.panel = 'none'; setPanel('dm'); };
  $('panel-voice').appendChild(vb);
}
dmWire();

/* Private invitation preview, separately gated from text. No capture or voice join. */
let callComposition=null;const callPendingCleanup=new Map();
function callCleanupRender(){ $('call-cleanup').hidden=!callPendingCleanup.size; }
async function callRetryCleanup(){const button=$('call-cleanup-retry');if(button.disabled)return;button.disabled=true;let failed=false;for(const [id,cleanup] of callPendingCleanup){try{await cleanup();if(callPendingCleanup.get(id)===cleanup)callPendingCleanup.delete(id);}catch{failed=true;}}button.disabled=false;$('call-cleanup-status').textContent=failed?'Still unconfirmed. Audio remains off. Retry when connected.':'';callCleanupRender();}

const CALL_UI={timer:null,gen:0,busy:false,call:null,loaded:false};
function callStop(){callComposition?.dispose();callComposition=null;$('call-options-panel').hidden=true;clearInterval(CALL_UI.timer);CALL_UI.timer=null;CALL_UI.gen++;CALL_UI.busy=false;CALL_UI.loaded=false;CALL_UI.call=null;$('dm-call').hidden=true;}
function callRender(){
 const c=CALL_UI.call,same=c&&DM.peer&&c.peer===DM.peer.id,busy=CALL_UI.busy;
 $('call-state').textContent=!CALL_UI.loaded?'Checking invitation...':!c?'No private call pending.':!same?'Another private invitation or call is pending. End it in its conversation before inviting here.':c.state==='accepted'?'Invitation accepted. No audio connected.':c.incoming?'This person invited you. Accept or decline without using your microphone.':'Waiting for this person to accept. No audio connected.';
 $('call-invite').hidden=!!c||!CALL_UI.loaded;$('call-accept').hidden=!(same&&c.incoming&&c.state==='ringing');$('call-end').hidden=!same;
 $('call-options').hidden=!(same&&c.state==='accepted');$('call-options').disabled=busy;
 $('call-end').textContent=c&&c.state==='accepted'?'End invitation':c&&c.incoming?'Decline':'Cancel invitation';
 for(const id of ['call-invite','call-accept','call-end'])$(id).disabled=busy;
}
function callOpen(){CALL_UI.loaded=false;$('call-error').textContent='';callRender();callCheck();CALL_UI.timer=setInterval(callCheck,3000);}
async function callCheck(){
 if(!PAIR_UI_ON||!DM.peer||state.panel!=='dm'||CALL_UI.busy)return;
 const gen=CALL_UI.gen,id=DM.peer.id;CALL_UI.busy=true;
 try{const r=await dmApi('/private-call');if(gen!==CALL_UI.gen||!dmLive(DM.gen,id))return;const old=CALL_UI.call;CALL_UI.call=r.call;CALL_UI.loaded=true;if(old&&!r.call)$('call-error').textContent='Invitation ended or expired. You can invite again.';else if($('call-error').textContent.startsWith('Could not check'))$('call-error').textContent='';callRender();}
 catch(e){if(gen===CALL_UI.gen){CALL_UI.loaded=false;$('call-error').textContent='Could not check invitation. Retrying while this chat is open.';callRender();}}
 finally{if(gen===CALL_UI.gen){CALL_UI.busy=false;callRender();}}
}
async function callAction(action){
 if(!PAIR_UI_ON||!DM.peer||state.panel!=='dm'||CALL_UI.busy)return;
 const gen=CALL_UI.gen,peer=DM.peer.id,c=CALL_UI.call;
 if(action!=='invite'&&(!c||c.peer!==peer))return;
 CALL_UI.busy=true;$('call-error').textContent='';callRender();
 try{const r=await dmApi('/private-call/'+action,action==='invite'?{to:peer}:{id:c.id});if(gen!==CALL_UI.gen)return;CALL_UI.call=action==='end'?null:r.call;CALL_UI.loaded=true;callRender();}
 catch(e){if(gen===CALL_UI.gen)$('call-error').textContent=e.message;}
 finally{if(gen===CALL_UI.gen){CALL_UI.busy=false;callRender();}}
}

async function callOptions(){
 if(!PAIR_UI_ON||CALL_UI.busy||!DM.peer||!CALL_UI.call||CALL_UI.call.peer!==DM.peer.id||CALL_UI.call.state!=='accepted')return;
 const gen=CALL_UI.gen,c=CALL_UI.call,peer={...DM.peer},owner=state.account.playerId;CALL_UI.busy=true;callRender();
 try{const {mountPrivateCall}=await import('./private-call-composition.js');if(gen!==CALL_UI.gen)return;
  callComposition?.dispose();const root=$('call-options-panel');root.hidden=false;root.style.cssText='position:fixed;inset:0 0 0 31px;z-index:100;background:#103f35;color:#e4eadf;padding:24px;overflow:auto;box-sizing:border-box';
  callComposition=mountPrivateCall(root,{api:dmApi,callId:c.id,peerId:peer.id,playerId:state.account.playerId,peerName:peer.name,iceServers:V.ice||ICE,acquireAudio:()=>navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}}),onCleanupError:()=>{callPendingCleanup.set(c.id,async()=>{if(state.account.playerId!==owner)throw new Error('Rejoin the same account to finish cleanup');try{await dmApi('/private-call/end',{id:c.id});}catch(e){if(e.status!==404)throw e;}});callCleanupRender();},onDismiss:()=>{callComposition?.dispose();callComposition=null;root.hidden=true;}});
 }catch(e){if(gen===CALL_UI.gen)$('call-error').textContent=e.message;}
 finally{if(gen===CALL_UI.gen){CALL_UI.busy=false;callRender();}}
}

let callInboxFound=null;
async function callInboxCheck(){
 if(!PAIR_UI_ON||DM.mode!=='inbox'||state.panel!=='dm'||$('call-check').disabled)return;
 const gen=DM.gen;$('call-check').disabled=true;$('call-check-status').textContent='Checking your private invitation...';$('call-check-open').hidden=true;callInboxFound=null;
 try{const r=await dmApi('/private-call');if(gen!==DM.gen||DM.mode!=='inbox'||state.panel!=='dm')return;
 callInboxFound=r.call;$('call-check-status').textContent=r.call?(r.call.incoming?'Invitation from ':'Invitation with ')+(r.call.peerName||'Unknown player')+'. Opening it does not connect audio.':'No pending private invitation. You can check again.';$('call-check-open').hidden=!r.call;
 }catch{if(gen===DM.gen)$('call-check-status').textContent='Could not check invitations. Try again when connected.';}
 finally{$('call-check').disabled=false;}
}
function callInboxOpen(){if(!PAIR_UI_ON||!callInboxFound||DM.mode!=='inbox'||state.panel!=='dm')return;DM.mode='thread';DM.peer={id:callInboxFound.peer,name:callInboxFound.peerName||'Unknown player'};dmOpen();}

/* HUD v2: keep goal and landmark chips below the HUD even when its pills wrap */
try { const hud = document.querySelector('.lk-hud'); if (hud) { const setH = () => document.documentElement.style.setProperty('--hud-h', Math.ceil(hud.getBoundingClientRect().bottom) + 'px'); setH(); if (window.ResizeObserver) new ResizeObserver(setH).observe(hud); addEventListener('resize', setH); } } catch (e) {}

async function loadLaunchpad() {
  const st = $('lp-status'), ul = $('lp-list'); st.textContent = 'Loading...';
  try {
    const d = await (await fetch('/api/montra/tokens')).json();
    if (!d.tokens) throw new Error('no data');
    ul.replaceChildren();
    for (const t of d.tokens) {
      const li = document.createElement('li'), a = document.createElement('a');
      a.href = 'https://montramarkets.xyz/token/' + encodeURIComponent(t.address); a.target = '_blank'; a.rel = 'noopener noreferrer';
      const n = document.createElement('strong'); n.textContent = t.name + ' (' + t.symbol + ')';
      const m = document.createElement('span'); m.textContent = 'Paired with ' + (t.quote || 'HYPE') + ' · ' + t.holders + ' holders · ' + (typeof t.marketCapUsd === 'number' && isFinite(t.marketCapUsd) && t.marketCapUsd > 0 ? 'mc $' + Math.round(t.marketCapUsd).toLocaleString() : 'mc unavailable');
      const w = document.createElement('em'); w.textContent = 'User-created, not endorsed';
      a.append(n, m, w);
      try { const mine = JSON.parse(localStorage.getItem('lp-yours') || '[]'); if (t.address && mine.some(x => String(x).toLowerCase() === String(t.address).toLowerCase())) { const y = document.createElement('b'); y.className = 'lp-yours'; y.textContent = 'Yours'; a.append(y); } } catch {} /* Dec 3: "Yours" tag for tokens launched from this device (MONTRA.md UX plan) - device-local record only, no server state */
      li.append(a); ul.append(li);
    }
    st.textContent = d.tokens.length ? 'Live from Montra Markets. Names are chosen by creators.' : 'No launches yet.';
  } catch { ul.replaceChildren(); st.textContent = 'Montra is not reachable right now. Try again soon.'; }
}

/* Launchpad form: pick what to launch for, prefill, draw the art in-game, sign with the player's own wallet. */
(() => {
  const f = document.getElementById('lp-form'); if (!f) return;
  const kind = $('lp-kind'), nm = $('lp-name'), sy = $('lp-symbol'), ds = $('lp-desc'), ack = $('lp-ack'), go = $('lp-go'), msg = $('lp-msg');
  const cityName = () => (CITY_DEFS[state.city] && CITY_DEFS[state.city].name) || 'Vagro';
  const who = () => (state.account && state.account.name) || window.LW_PLAYER_NAME || 'Explorer';
  function prefill() {
    const k = kind.value, c = cityName(), w = who();
    const t = { player: [w + ' the Explorer', w, 'The Vagro explorer ' + w + '. Made in the game.'], house: [w + "'s House", 'HOUSE', "A house in " + c + ' in the Vagro world.'], landmark: [(LANDMARK_NAMES[state.city] || c) + ' Landmark', c, 'The ' + c + ' landmark in the Vagro world.'], trail: [w + ' Passport Trail', 'TRAIL', 'Passport trail stamps collected by ' + w + ' in Vagro.'] }[k];
    nm.value = t[0].slice(0, 32); sy.value = t[1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); ds.value = t[2].slice(0, 140);
  }
  kind.onchange = prefill; prefill();
  ack.onchange = () => { go.disabled = !ack.checked; };
  function drawArt(c) { const g = c.getContext('2d'); /* one painter for the live preview and the upload */
    const gr = g.createLinearGradient(0, 0, 512, 512); gr.addColorStop(0, '#1b1410'); gr.addColorStop(1, '#07090b'); g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = '#ff8a2a'; g.lineWidth = 10; g.strokeRect(24, 24, 464, 464); g.fillStyle = '#ffb15c'; g.font = '700 64px Georgia,serif'; g.textAlign = 'center';
    const words = nm.value.split(' '); const lines = []; let cur = ''; for (const wd of words) { if ((cur + ' ' + wd).trim().length > 14) { lines.push(cur); cur = wd; } else cur = (cur + ' ' + wd).trim(); } lines.push(cur);
    lines.slice(0, 3).forEach((l, i) => g.fillText(l, 256, 210 + i * 76)); g.fillStyle = '#f3d9a4'; g.font = '28px Georgia,serif'; g.fillText('$' + sy.value, 256, 440); g.fillStyle = '#8b949b'; g.font = '18px sans-serif'; g.fillText('VAGRO', 256, 478); }
  const artCanvas = document.getElementById('lp-art');
  const preview = () => { if (artCanvas) drawArt(artCanvas); };
  nm.addEventListener('input', preview); sy.addEventListener('input', preview); kind.addEventListener('change', preview); preview(); /* live token art as you type */
  function art() { return new Promise(res => { const c = document.createElement('canvas'); c.width = c.height = 512; drawArt(c); c.toBlob(res, 'image/png'); }); }
  f.onsubmit = async e => {
    e.preventDefault(); if (!ack.checked) return; go.disabled = true; msg.textContent = 'Starting...';
    try {
      const m = await import('/montra-launch.js');
      const r = await m.launchToken({ name: nm.value, symbol: sy.value, description: ds.value, imageBlob: await art() }, t => { msg.textContent = t; });
      if (r.token) try { const mine = JSON.parse(localStorage.getItem('lp-yours') || '[]'); if (!mine.some(x => String(x).toLowerCase() === r.token.toLowerCase())) { mine.push(r.token); localStorage.setItem('lp-yours', JSON.stringify(mine.slice(-40))); } } catch {} /* tag it "Yours" in the list */
      msg.replaceChildren(); const a = document.createElement('a'); a.href = 'https://montramarkets.xyz/token/' + encodeURIComponent(r.token || ''); a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Launched. View your token on Montra'; msg.append(a);
      loadLaunchpad();
    } catch (err) { msg.textContent = String((err && err.shortMessage) || (err && err.message) || err).slice(0, 160); }
    go.disabled = !ack.checked;
  };
})();

/* Dec 4: minting as an in-game experience - emblem cards with real eligibility states (locked with progress, mintable, minted),
   original SVG emblems, mint celebration. Eligibility mirrors server BADGE_DEFS from the player's own record. */
const BADGE_ART = {
  1: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.4-3 8.4-7 10-4-1.6-7-5.6-7-10V6z"/><path d="M12 8.2l1.2 2.4 2.6.4-1.9 1.9.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.9 2.6-.4z"/></svg>',
  2: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2.2 4.8-4.8 2.2 2.2-4.8z"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>',
  3: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v13"/><path d="M12 5.5c3.4 1.2 5.4 4 5.9 8H12z"/><path d="M12 8.5c-2.3.9-3.6 2.7-4 5h4z"/><path d="M4.5 18.5c2.3 1.6 4.7 2 7.5 2s5.2-.4 7.5-2"/></svg>',
  4: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17.5h16"/><path d="M5 17.5L3.8 8l4.7 3.4L12 5.5l3.5 5.9L20.2 8 19 17.5z"/></svg>',
  5: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 13.5L3 11l1.5-1.5 5.5.8 3.4-3.8c.8-.9 2-1.4 2.9-1.2.5.1.8.5.7 1-.2.9-.9 1.9-1.8 2.6l-3.2 2.8.9 5.5-1.5 1.5-2.4-5.2z" transform="rotate(45 12 12)"/><path d="M6 18l2.5-2.5M18 6l-2.5 2.5" transform="rotate(45 12 12)"/></svg>'
};
const SEASON_ART = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5V4.5"/><path d="M4 19.5h16"/><path d="M7.5 15.5l3.5-4 3 2.5 4.5-6"/></svg>';
/* P2-6: read-only chain reconcile. Claimed/published state must survive a new device or cleared storage,
   so renderBadges asks the chain (eth_call via the same-origin /ely-rpc proxy, no ethers, no wallet prompt)
   and treats it as truth; the localStorage maps below only remember tx hashes for the explorer links. */
const CHAIN_READ_TTL = 60000;
let chainReadCache = { wallet: '', at: 0, data: null };
async function chainClaimed(contract, seasonContract, wallet) {
  if (!contract || !/^0x[0-9a-fA-F]{40}$/.test(wallet || '')) return null;
  const key = String(wallet).toLowerCase();
  if (chainReadCache.wallet === key && Date.now() - chainReadCache.at < CHAIN_READ_TTL) return chainReadCache.data;
  try {
    const addr = key.slice(2).padStart(64, '0');
    const call = async (to, data) => {
      const r = await fetch('/ely-rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) });
      const j = await r.json();
      return j && typeof j.result === 'string' && /^0x[0-9a-fA-F]{64}$/.test(j.result) ? BigInt(j.result) : 0n;
    };
    const SEL_TOB = '0xca9e306c', SEL_PTS = '0x4c4bd4c6', SEL_HAS = '0x28d3faed'; /* tokenOfBadge(address,uint256), pointsOf(uint256,address), hasRecord(uint256,address) */
    const SEASON1 = ''.padStart(63, '0') + '1';
    const claimed = {};
    const ids = await Promise.all([1, 2, 3, 4, 5].map(id => call(contract, SEL_TOB + addr + String(id).padStart(64, '0')).catch(() => 0n)));
    ids.forEach((t, i) => { if (t > 0n) claimed[i + 1] = t; });
    let season = null;
    if (seasonContract) { const [p, h] = await Promise.all([call(seasonContract, SEL_PTS + SEASON1 + addr).catch(() => 0n), call(seasonContract, SEL_HAS + SEASON1 + addr).catch(() => 0n)]); season = { points: Number(p), has: h > 0n }; }
    const data = { claimed, season };
    chainReadCache = { wallet: key, at: Date.now(), data };
    return data;
  } catch { return null; }
}
async function renderBadges() {
  const ul = $('badge-list'), msg = $('badge-msg'); if (!ul) return;
  ul.replaceChildren(...[1, 2, 3, 4].map(() => { const sk = document.createElement('li'); sk.className = 'lk-mintcard lk-skel'; sk.setAttribute('aria-hidden', 'true'); return sk; })); /* skeletons: no wrong-state flash while the record loads */
  let info, me = null; /* parallel fetches: the card render waits on both, so they go together */
  try { const [i, m] = await Promise.all([fetch('/api/badges/info').then(r => r.json()), state.account && state.account.playerId ? api('/players/' + state.account.playerId).then(r => r.player).catch(() => null) : Promise.resolve(null)]); info = i; me = m; } catch { return; }
  if (!info.enabled) { ul.replaceChildren(); msg.textContent = 'Badges are not open yet.'; return; }
  const chain = await chainClaimed(info.contract, info.season, (me && me.wallet) || state.wallet); /* read-only reconcile: the chain is the truth for claimed/published, localStorage is only a cache of it (new device, cleared storage) */
  const pts = me ? (Number(me.points) || 0) : (Number(state.points) || 0);
  const TARGET = { 2: 100, 3: 500, 4: 1000 };
  const eligible = b => b.id === 1 ? Boolean(me && me.founder) : b.id === 5 ? Boolean(me && me.pilot) : pts >= (TARGET[b.id] || 0);
  ul.replaceChildren();
  let claimedMap = {}; try { claimedMap = JSON.parse(localStorage.getItem('vagroClaimed') || '{}'); } catch {} /* Dec 4: device-local record of this wallet's mints, so async passport re-renders keep the Minted state and no second tap fires a reverting tx */
  for (const b of info.badges) {
    const li = document.createElement('li');
    const chainTok = chain && chain.claimed[b.id]; /* on-chain mint, seen from any device */
    const claimed = !!claimedMap[b.id] || !!chainTok, ok = eligible(b);
    li.className = 'lk-mintcard ' + (claimed ? 'claimed' : ok ? (state.walletVerified ? 'mintable' : 'needwallet') : 'locked');
    li.dataset.badge = b.id;
    const art = document.createElement('span'); art.className = 'lk-mintcard-art'; const artImg = document.createElement('img'); artImg.src = '/art/badge-' + b.id + '-256.png'; artImg.alt = ''; artImg.loading = 'lazy'; art.append(artImg); /* the real NFT card art, same image wallets show */
    const txt = document.createElement('span'); txt.className = 'lk-mintcard-txt';
    const s = document.createElement('strong'); s.textContent = b.name;
    const r = document.createElement('span'); r.className = 'lk-mintcard-rule'; r.textContent = b.rule;
    txt.append(s, r);
    if (claimed) { const link = document.createElement('a'); link.className = 'lk-mintcard-tx'; link.href = claimedMap[b.id] ? 'https://elyscan.live/tx/' + claimedMap[b.id] : 'https://elyscan.live/token/' + info.contract + '/instance/' + chainTok; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'View on Elysium'; txt.append(link); } /* tx hash from this device when we have it, the token itself when the chain told us */
    if (!claimed && !ok && TARGET[b.id]) {
      const bar = document.createElement('span'); bar.className = 'lk-mintcard-bar';
      const fill = document.createElement('i'); fill.style.width = Math.min(100, Math.round(pts / TARGET[b.id] * 100)) + '%'; bar.append(fill);
      const num = document.createElement('span'); num.className = 'lk-mintcard-num'; num.textContent = pts + ' / ' + TARGET[b.id] + ' points';
      txt.append(bar, num);
    }
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'lk-btn lk-mintcard-mintbtn';
    if (claimed) { btn.textContent = 'Minted \u2713'; btn.disabled = true; }
    else if (!ok) { btn.textContent = 'Locked'; btn.disabled = true; }
    else if (!state.walletVerified) { btn.textContent = 'Verify wallet'; btn.disabled = false; btn.onclick = async () => { await walletConnect(); renderBadges(); }; }
    else {
      btn.textContent = 'Mint';
      btn.onclick = async () => { btn.disabled = true; btn.textContent = 'Minting...'; msg.textContent = 'Checking eligibility...';
        try {
          const att = await api('/players/' + state.account.playerId + '/badges/attest', { method: 'POST', body: JSON.stringify({ badgeId: b.id }) });
          if (att && att.error) throw new Error(att.error);
          const m = await import('/badges.js'); const hash = await m.claimBadge(att, t => { msg.textContent = t; });
          claimedMap[b.id] = hash; try { localStorage.setItem('vagroClaimed', JSON.stringify(claimedMap)); } catch {}
          renderBadges().then(() => { const c = ul.querySelector('[data-badge="' + b.id + '"]'); if (c) c.classList.add('lk-mintcard-minted'); }); /* re-render from the persisted record: a passport refresh can land during the mint and rebuild the rows */
          msg.textContent = 'Minted ' + b.name + '. Transaction ' + hash.slice(0, 12) + '...';
        } catch (e) { msg.textContent = String((e && (e.shortMessage || e.message)) || e).slice(0, 160); btn.textContent = 'Mint'; }
        btn.disabled = !state.walletVerified || !!claimedMap[b.id]; };
    }
    li.append(art, txt, btn); ul.append(li);
  }
  if (info.season) {
    let pub = null; try { pub = JSON.parse(localStorage.getItem('vagroSeasonPub') || 'null'); } catch {} /* Dec 4: device-local record of the last publish; re-arms only when points grew */
    const pubPts = Math.max(pub ? (pub.points || 0) : 0, chain && chain.season ? chain.season.points : 0); /* chain truth wins: a publish from another device still counts */
    const everPub = Boolean(pub && pub.hash) || Boolean(chain && chain.season && chain.season.has);
    const current = pts >= 0 && me ? Boolean((me.points || 0) > pubPts) : false, done = Boolean(me && everPub && (me.points || 0) <= pubPts);
    const li = document.createElement('li'); li.className = 'lk-mintcard ' + (done ? 'claimed' : state.walletVerified ? 'mintable' : 'needwallet');
    const art = document.createElement('span'); art.className = 'lk-mintcard-art'; art.innerHTML = SEASON_ART;
    const txt = document.createElement('span'); txt.className = 'lk-mintcard-txt';
    const s = document.createElement('strong'); s.textContent = 'Season 1 record';
    const r = document.createElement('span'); r.className = 'lk-mintcard-rule'; r.textContent = 'Publish your points and achievements on Elysium. Stats only, it only ever moves forward.';
    txt.append(s, r);
    if (done) { if (pub && pub.hash && (pub.points || 0) >= (chain && chain.season ? chain.season.points : 0)) { const link = document.createElement('a'); link.className = 'lk-mintcard-tx'; link.href = 'https://elyscan.live/tx/' + pub.hash; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'Published at ' + pubPts + ' points · View on Elysium'; txt.append(link); } else { const note = document.createElement('span'); note.className = 'lk-mintcard-rule'; note.textContent = 'Published at ' + pubPts + ' points.'; txt.append(note); } }
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'lk-btn lk-mintcard-mintbtn';
    if (done) { btn.textContent = 'Published \u2713'; btn.disabled = true; }
    else {
      btn.textContent = !state.walletVerified ? 'Verify wallet' : (current ? 'Publish update' : 'Publish record'); btn.disabled = false;
      if (!state.walletVerified) btn.onclick = async () => { await walletConnect(); renderBadges(); };
      else btn.onclick = async () => { btn.disabled = true; btn.textContent = 'Publishing...'; msg.textContent = 'Preparing your record...';
        try {
          const att = await api('/players/' + state.account.playerId + '/season/checkpoint', { method: 'POST', body: '{}' });
          const m = await import('/badges.js'); const hash = await m.publishSeason(att, t => { msg.textContent = t; });
          try { localStorage.setItem('vagroSeasonPub', JSON.stringify({ points: att.points, hash })); } catch {}
          renderBadges(); /* re-render from the persisted record, same race reason as badge mints */
          msg.textContent = 'Published ' + att.points + ' points. Transaction ' + hash.slice(0, 12) + '...';
        } catch (e) { msg.textContent = String((e && (e.shortMessage || e.message)) || e).slice(0, 160); btn.textContent = 'Publish record'; btn.disabled = !state.walletVerified; } };
    }
    li.append(art, txt, btn); ul.append(li);
  }
}
