// Detailed vehicle bodies: Kenney Car Kit 3.1, CC0 (https://kenney.nl/assets/car-kit).
// License copy: public/art/vehicles/LICENSE.txt. Downloaded from a public mirror of the official kit.
// Only free-licensed assets are used; nothing is copied from commercial games (Main 11:18).
import * as THREE from '/vendor/three.module.js';
import { GLTFLoader } from '/vendor/GLTFLoader.js';

// game kind -> kit model. Bikes/scooter/bicycle have no model in the kit: they keep the procedural build.
const FILES = { car: 'sedan', taxi: 'taxi', suv: 'suv', pickup: 'truck-flat', van: 'van', roadster: 'hatchback-sports', supercar: 'race' };
const loader = new GLTFLoader();
const cache = new Map();
export const GLB_VEH = FILES;

export function loadGlbVehicle(kind) {
  const file = FILES[kind];
  if (!file) return Promise.resolve(null);
  if (!cache.has(kind)) {
    /* asset loader retry: up to 3 tries with 0.8s then 2s backoff; a final failure is NOT cached for the session, so the next spawn tries again (the code-drawn fallback car shows meanwhile) */
    const once = () => new Promise(res => loader.load('/art/vehicles/' + file + '.glb', g => res(g.scene), undefined, () => res(null)));
    cache.set(kind, (async () => {
      for (const wait of [0, 800, 2000]) { if (wait) await new Promise(r => setTimeout(r, wait)); const g = await once(); if (g) return g; }
      cache.delete(kind); return null;
    })());
  }
  return cache.get(kind).then(src => {
    if (!src) return null;
    const wrap = new THREE.Group();
    const m = src.clone(true); // clone shares geometry/materials with the cache: see sharedAssets below
    m.scale.setScalar(.9);
    m.position.y = .27; // kit origin sits .3 above the wheel contact patch (.27 after scaling)
    m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    wrap.add(m);
    wrap.userData.sharedAssets = true; // geometry/materials belong to the cache: disposeVehicleModel must not free them
    return wrap;
  });
}
