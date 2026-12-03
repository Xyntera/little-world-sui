/* Little World - Update 150 S150a: piloted inter-city transit scene (LABELLED SCHEMATIC open sea/sky -
   NOT real route geography; see dev/TRAVEL-DESIGN.md). buildTransit returns the worldData-shaped object
   app.js already consumes, so updatePlayer/updateCamera/updateBalls keep working unchanged. */
import * as THREE from '/vendor/three.module.js';

const SKY = '#8fd0f0', FOG = '#c4e4f0', SEA = '#3f8fbf', SUN = ['#fff2d8', 1.9];
export const TRANSIT_LIM = 400; // bounded arena, much larger than a city; crossing progress = distance toward the beacon


/* Road crossing (Main 10:40 order, first slice): one long highway from the Hub to a neighbor city.
   Schematic corridor like the air/sea crossings - NOT real route geography. Terrain bands along the
   drive: green meadows, golden hills, a rocky mountain pass, then a pine descent. The drivable floor
   stays flat (groundY .5) and every rock/tree/hill keeps a collider OFF the asphalt, so car handling
   and collision rules are exactly the city ones. Deterministic LCG, same pattern as buildTransit. */
export const ROAD_LIM = 420;
export const roadPhase = dest => { let h = 0; for (const c of String(dest || 'hub')) h = (h * 31 + c.charCodeAt(0)) & 0xffff; return h / 0xffff * Math.PI * 2; };
export const roadX = (z, ph = 0) => 34 * Math.sin(z / 130 + ph) + 12 * Math.sin(z / 47 + ph * .7); // gentle S-curves, phase-shifted per corridor, never leaves the arena
// Terrain palettes per corridor (Main 10:40 "everything terrains different"): same band structure, different country.
const ROAD_PALETTES = {
  default: { bands: ['#6f9e5a', '#b3a05c', '#8d887c', '#5d8a52'], leaf: '#3f7a3a', hill: '#c2b06a', rock: '#7d786c', pine: '#2e5a34', snow: '#f0f2f4', sky: '#a8d4ee', fog: '#cfdde6' },
  desert: { bands: ['#d8c284', '#c9a86a', '#9a8878', '#d0b878'], leaf: '#7a9a4a', hill: '#d4b070', rock: '#a08876', pine: '#6a8a4a', snow: '#f4f0e8', sky: '#b8ddf0', fog: '#ecdfc4' },
  green: { bands: ['#5f9a50', '#a8b45c', '#8d887c', '#4f8a4c'], leaf: '#2f7a34', hill: '#b8c06a', rock: '#7d786c', pine: '#276030', snow: '#f0f2f4', sky: '#9cd0ea', fog: '#d4e4d8' },
  tropics: { bands: ['#4f8a44', '#7a9a4e', '#8a8a7a', '#3f7a40'], leaf: '#1f6a30', hill: '#8aa05a', rock: '#8f9488', pine: '#1f5a2c', snow: '#eef2ee', sky: '#a2d8e8', fog: '#d0e4d4' },
};
export const ROAD_TERRAIN = { dubai: 'desert', delhi: 'green', bangkok: 'tropics', kualalumpur: 'tropics', singapore: 'tropics', london: 'green', amsterdam: 'green', berlin: 'green', madrid: 'desert', moscow: 'green', cairo: 'desert', lagos: 'tropics', lagosisland: 'tropics', losangeles: 'desert', mexicocity: 'desert', lima: 'desert', bogota: 'green', buenosaires: 'green', rio: 'tropics' }; // unlisted destinations take the default corridor; madrid reads as the dry Spanish plateau; nairobi/capetown keep the default savanna-toned corridor

export function buildRoad(scene, dest) {
  const ph = roadPhase(dest);
  const PAL = ROAD_PALETTES[ROAD_TERRAIN[dest] || 'default'];
  const world = new THREE.Group(); scene.add(world);
  const colliders = [], occluders = [], clouds = [], places = [];
  let s = 424242; const R = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;

  // terrain bands (four ground strips, no overlap, all at the same drivable height)
  const BANDS = [
    { z0: ROAD_LIM + 40, z1: 180, color: PAL.bands[0] },   // meadows
    { z0: 180, z1: 20, color: PAL.bands[1] },              // golden hills
    { z0: 20, z1: -220, color: PAL.bands[2] },             // mountain pass
    { z0: -220, z1: -ROAD_LIM - 40, color: PAL.bands[3] }, // pine descent
  ];
  for (const b of BANDS) {
    const len = Math.abs(b.z0 - b.z1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LIM * 2 + 240, len), new THREE.MeshStandardMaterial({ color: b.color, roughness: 1, metalness: 0 }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, .5, (b.z0 + b.z1) / 2); m.receiveShadow = true; world.add(m);
  }

  // the highway: asphalt segments following roadX, with edge lines and centre dashes
  const asphalt = new THREE.MeshStandardMaterial({ color: '#2c2f33', roughness: .9, metalness: 0 });
  const lineMat = new THREE.MeshStandardMaterial({ color: '#e8e4d8', roughness: .8 });
  const dashMat = new THREE.MeshStandardMaterial({ color: '#f2c14e', roughness: .8 });
  const HW = 4.2; // half width of the driving surface
  for (let z = ROAD_LIM + 30; z > -ROAD_LIM - 30; z -= 12) {
    const x0 = roadX(z, ph), x1 = roadX(z - 12, ph);
    const dx = x1 - x0, len = Math.hypot(dx, 12) + .4, yaw = Math.atan2(dx, -12);
    const seg = new THREE.Mesh(new THREE.BoxGeometry(HW * 2, .12, len), asphalt);
    seg.position.set((x0 + x1) / 2, .56, z - 6); seg.rotation.y = yaw; seg.receiveShadow = true; world.add(seg);
    for (const side of [-1, 1]) { // edge lines
      const e = new THREE.Mesh(new THREE.BoxGeometry(.24, .13, len), lineMat);
      e.position.set((x0 + x1) / 2 + side * (HW - .3) * Math.cos(yaw), .57, z - 6 - side * (HW - .3) * Math.sin(yaw)); e.rotation.y = yaw; world.add(e);
    }
    if ((z / 12) % 2 === 0) { // centre dash every other segment
      const d = new THREE.Mesh(new THREE.BoxGeometry(.3, .13, 5), dashMat);
      d.position.set((x0 + x1) / 2, .575, z - 6); d.rotation.y = yaw; world.add(d);
    }
  }

  const rock = c => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true });
  const clearOfRoad = (x, z, margin) => Math.abs(x - roadX(z, ph)) > HW + margin;

  // meadows: scattered leafy trees
  const leaf = rock(PAL.leaf), trunk = rock('#7a5a3a');
  for (let i = 0; i < 46; i++) {
    const z = 180 + R() * (ROAD_LIM - 160), x = (R() * 2 - 1) * (ROAD_LIM + 60);
    if (!clearOfRoad(x, z, 8)) continue;
    const g = new THREE.Group(), h = 3 + R() * 3;
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(.35, .5, h * .5, 6), trunk); tr.position.y = h * .25; g.add(tr);
    const lv = new THREE.Mesh(new THREE.SphereGeometry(h * .55, 8, 6), leaf); lv.position.y = h * .75; lv.scale.y = 1.15; g.add(lv);
    g.position.set(x, .5, z); world.add(g); colliders.push({ x, z, r: 1.2 });
  }
  // golden hills: smooth bare bumps on both sides
  const hillM = rock(PAL.hill);
  for (let i = 0; i < 26; i++) {
    const z = 20 + R() * 160, x = (R() * 2 - 1) * (ROAD_LIM + 40);
    if (!clearOfRoad(x, z, 14)) continue;
    const r = 14 + R() * 18;
    const h = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), hillM);
    h.scale.y = .28 + R() * .12; h.position.set(x, .4, z); world.add(h);
    colliders.push({ x, z, r: r * .8 });
  }
  // mountain pass: tall rocky frustums with snow caps flanking the road
  const rockM = rock(PAL.rock), snowM = rock(PAL.snow);
  for (let z = 10; z > -220; z -= 16) {
    for (const side of [-1, 1]) {
      if (R() < .18) continue; // gaps keep it natural
      const x = roadX(z, ph) + side * (26 + R() * 60);
      if (Math.abs(x) > ROAD_LIM + 80) continue;
      const h = 18 + R() * 26, r = 8 + R() * 10;
      const f = new THREE.Mesh(new THREE.CylinderGeometry(r * .45, r, h, 5), rockM);
      f.position.set(x, .5 + h / 2, z); f.rotation.y = R() * Math.PI; world.add(f);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * .18, r * .45, h * .22, 5), snowM);
      cap.position.set(x, .5 + h * 1.02, z); cap.rotation.y = f.rotation.y; world.add(cap);
      colliders.push({ x, z, r: r * .85 });
    }
  }
  // pine descent: dark conifers
  const pineM = rock(PAL.pine);
  for (let i = 0; i < 40; i++) {
    const z = -220 - R() * (ROAD_LIM - 200), x = (R() * 2 - 1) * (ROAD_LIM + 60);
    if (!clearOfRoad(x, z, 8)) continue;
    const h = 4 + R() * 4;
    const p = new THREE.Mesh(new THREE.ConeGeometry(h * .38, h, 7), pineM);
    p.position.set(x, .5 + h / 2, z); world.add(p); colliders.push({ x, z, r: 1.1 });
  }
  // Side landscape (Main 11:17 "add side mountains terrans etc"): layered country on BOTH sides of the
  // highway - rolling ground, mid ridges with cliffs, and distant ranges at the horizon. Every near
  // mass keeps a collider OFF the asphalt (clearOfRoad); distant ranges sit beyond the drive line.
  // The drivable floor stays flat and the asphalt/collision rules are untouched.
  const ridgeM = rock(PAL.rock), farM = rock(PAL.hill);
  // rolling side ground between the road shoulder and the ridges
  for (let i = 0; i < 60; i++) {
    const z = ROAD_LIM - R() * (ROAD_LIM * 2), x = (R() * 2 - 1) * 260;
    if (!clearOfRoad(x, z, 18)) continue;
    const r = 16 + R() * 26;
    const h = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 7), farM);
    h.scale.y = .18 + R() * .14; h.position.set(x, .4, z); world.add(h);
    colliders.push({ x, z, r: r * .8 });
  }
  // mid-distance ridges with cliff faces, both sides
  for (let z = ROAD_LIM; z > -ROAD_LIM; z -= 26) {
    for (const side of [-1, 1]) {
      if (R() < .25) continue;
      const x = roadX(z, ph) + side * (95 + R() * 85);
      if (Math.abs(x) > ROAD_LIM + 60) continue;
      const h = 14 + R() * 24, r = 16 + R() * 18;
      const f = new THREE.Mesh(new THREE.CylinderGeometry(r * .35, r, h, 6), ridgeM);
      f.position.set(x, .5 + h / 2, z); f.rotation.y = R() * Math.PI; world.add(f);
      colliders.push({ x, z, r: r * .8 });
      if (R() < .5) { // cliff companion slab
        const w = new THREE.Mesh(new THREE.BoxGeometry(r * 1.2, h * .7, r * .6), ridgeM);
        w.position.set(x + side * r * .9, .5 + h * .35, z + (R() * 8 - 4)); w.rotation.y = R() * .6; world.add(w);
        colliders.push({ x: x + side * r * .9, z, r: r * .6 });
      }
    }
  }
  // distant ranges: tall silhouettes near the horizon, beyond the drive line (no colliders needed)
  for (let z = ROAD_LIM + 20; z > -ROAD_LIM - 20; z -= 52) {
    for (const side of [-1, 1]) {
      const x = roadX(z, ph) + side * (300 + R() * 120);
      const h = 60 + R() * 55, r = 45 + R() * 35;
      const f = new THREE.Mesh(new THREE.CylinderGeometry(r * .25, r, h, 5), farM);
      f.position.set(x, h / 2 - 2, z); f.rotation.y = R() * Math.PI; world.add(f);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * .1, r * .25, h * .2, 5), snowM);
      cap.position.set(x, h * .98 - 2, z); cap.rotation.y = f.rotation.y; world.add(cap);
    }
  }
  // orange guide posts along the right edge, no colliders (visual lane aid)
  const postM = new THREE.MeshStandardMaterial({ color: '#ff7a1f', emissive: '#ff7a1f', emissiveIntensity: .5, roughness: .6 });
  for (let z = ROAD_LIM; z > -ROAD_LIM; z -= 22) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, 1.6, 5), postM);
    p.position.set(roadX(z, ph) + HW + .9, 1.3, z); world.add(p);
  }
  // clouds (same pattern as air/sea)
  for (let i = 0; i < 12; i++) {
    const c = new THREE.Group();
    const a = new THREE.Mesh(new THREE.SphereGeometry(3 + R() * 2, 8, 6), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true }));
    a.scale.y = .5; c.add(a);
    c.position.set((R() * 2 - 1) * ROAD_LIM, 55 + R() * 25, (R() * 2 - 1) * ROAD_LIM);
    world.add(c); clouds.push(c);
  }
  // destination beacon at the road's end (same language as air/sea: pillar + ring + light shaft)
  const bz = -ROAD_LIM + 10, bx = roadX(bz, ph);
  const bg = new THREE.MeshStandardMaterial({ color: '#ffd24a', emissive: '#ffd24a', emissiveIntensity: 1, roughness: .5, fog: false });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 160, 10), bg);
  pillar.position.set(bx, 80.5, bz - 30); world.add(pillar);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.5, 3.2, 260, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: .22, fog: false, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.set(bx, 130, bz - 30); world.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(10, .6, 8, 40), bg.clone());
  ring.rotation.x = -Math.PI / 2; ring.position.set(bx, 1.1, bz - 30); world.add(ring);
  places.push({ name: 'Destination', x: bx, z: bz - 30, r: 12 });

  const lim = ROAD_LIM + 40;
  return {
    group: world, colliders, occluders, itemSpots: [], places, clouds, butterflies: [],
    sky: PAL.sky, fog: PAL.fog, sun: ['#fff2d8', 1.9],
    groundY: () => .5,
    clamp: (x, z) => [Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, z))],
    inSea: () => false, inSeaOpen: () => false, inSwim: () => false,
    transit: { kind: 'road', beacon: { x: bx, z: bz - 30, r: 12 } },
  };
}

export function buildTransit(scene, kind, dest) { // kind: 'air' | 'sea' | 'road'
  if (kind === 'road') return buildRoad(scene, dest);
  const world = new THREE.Group(); scene.add(world);
  const colliders = [], occluders = [], clouds = [], places = [];
  const seaMat = new THREE.MeshStandardMaterial({ color: SEA, roughness: .35, metalness: 0 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(TRANSIT_LIM * 2 + 200, TRANSIT_LIM * 2 + 200, 32, 32), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.y = .5; sea.receiveShadow = true; world.add(sea);
  // clouds (cities.js ~2334 pattern): flat-shaded squashed white spheres drifting high
  let s = 987654; const R = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
  for (let i = 0; i < 14; i++) {
    const c = new THREE.Group();
    const a = new THREE.Mesh(new THREE.SphereGeometry(3 + R() * 2, 8, 6), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true }));
    a.scale.y = .5; c.add(a);
    c.position.set((R() * 2 - 1) * TRANSIT_LIM, 55 + R() * 25, (R() * 2 - 1) * TRANSIT_LIM);
    world.add(c); clouds.push(c);
  }
  // destination beacon: tall glowing pillar + ring on the water, due "north" (-z); arrival radius 12.
  // S150g: fog:false on the beacon materials - scene fog (far 340) would fully hide it from spawn 780
  // units out; a lighthouse beacon the pilot can actually see is the crossing's core navigation aid.
  const bg = new THREE.MeshStandardMaterial({ color: '#ffd24a', emissive: '#ffd24a', emissiveIntensity: 1, roughness: .5, fog: false });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 160, 10), bg);
  pillar.position.set(0, 80.5, -TRANSIT_LIM); world.add(pillar);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(.5, 3.2, 260, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: .22, fog: false, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.set(0, 130, -TRANSIT_LIM); world.add(beam); // soft light shaft above the pillar, visible the whole crossing
  const ring = new THREE.Mesh(new THREE.TorusGeometry(10, .6, 8, 40), bg.clone());
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, 1.1, -TRANSIT_LIM); world.add(ring);
  places.push({ name: 'Destination', x: 0, z: -TRANSIT_LIM, r: 12 });
  const lim = TRANSIT_LIM - 5;
  return {
    group: world, colliders, occluders, itemSpots: [], places, clouds, butterflies: [],
    sky: SKY, fog: FOG, sun: SUN,
    groundY: () => .5,
    clamp: (x, z) => [Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, z))],
    inSea: () => true, inSeaOpen: () => true, inSwim: () => kind === 'sea', // open water everywhere; swim only for sea crossings (ball soak predicates stay honest)
    transit: { kind, beacon: { x: 0, z: -TRANSIT_LIM, r: 12 } },
  };
}
