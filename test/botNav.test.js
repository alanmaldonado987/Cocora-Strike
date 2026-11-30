// IA de bots: rutas por malla de navegación (Recast) y puntería de granadas
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { init as initRecast, NavMeshQuery } from '@recast-navigation/core';
import { generateSoloNavMesh } from '@recast-navigation/generators';
import { nextNavWaypoint, botGrenadeAim } from '../server/room/botNav.js';
import { buildNavConfig, buildNavGeometry } from '../server/nav/navGeometry.js';
import { generateCocoraMap, initPhysicsEngine, attachPhysicsWorld, DEFAULT_MAP_SEED } from '../shared/mapData.js';
import { launchGrenade, grenadeHandPoint, stepGrenadeN } from '../shared/grenade.js';

let wallNav;
let map;
before(async () => {
  await initRecast();
  await initPhysicsEngine();
  // Suelo de 40x40 m con una pared de 16 m de largo en z=0 (de x=-8 a x=8)
  const pos = [-20, 0, -20, 20, 0, -20, 20, 0, 20, -20, 0, 20];
  const idx = [0, 3, 2, 0, 2, 1];
  const b = pos.length / 3;
  for (const [x, y, z] of [[-8, 0, -0.3], [8, 0, -0.3], [8, 0, 0.3], [-8, 0, 0.3], [-8, 3, -0.3], [8, 3, -0.3], [8, 3, 0.3], [-8, 3, 0.3]]) pos.push(x, y, z);
  for (const t of [4, 7, 6, 4, 6, 5, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]) idx.push(b + t);
  const solo = buildNavConfig();
  delete solo.tileSize; // malla única (no por teselas)
  const r = generateSoloNavMesh(new Float32Array(pos), new Uint32Array(idx), solo);
  assert.ok(r.success);
  wallNav = { query: new NavMeshQuery(r.navMesh) };
  map = generateCocoraMap(DEFAULT_MAP_SEED);
  attachPhysicsWorld(map);
});

const budget = (n = 10) => ({ left: n, spend() { return this.left-- > 0; } });

test('bots: la ruta rodea la pared en vez de ir recto contra ella', () => {
  const ai = {};
  const bot = { x: 0, y: 0, z: -6 };
  const goal = { x: 0, z: 6 };
  const wp = nextNavWaypoint(ai, bot, goal, 0, wallNav, 0, budget());
  assert.ok(wp, 'hay ruta');
  assert.ok(ai.navPath.length >= 3, `ruta con esquinas (${ai.navPath.length})`);
  assert.ok(Math.abs(wp.x) >= 7.5, `la primera esquina va al extremo de la pared (x=${wp.x.toFixed(2)})`);
});

test('bots: avanza de esquina en esquina y no recalcula sin presupuesto', () => {
  const ai = {};
  const bot = { x: 0, y: 0, z: -6 };
  const goal = { x: 0, z: 6 };
  const first = nextNavWaypoint(ai, bot, goal, 0, wallNav, 0, budget());
  Object.assign(bot, { x: first.x, z: first.z });
  const second = nextNavWaypoint(ai, bot, goal, 10, wallNav, 0, budget(0));
  assert.notDeepEqual(second, first, 'al llegar a una esquina pasa a la siguiente');
  const none = nextNavWaypoint({}, { x: 0, y: 0, z: -6 }, goal, 0, wallNav, 0, budget(0));
  assert.equal(none, null, 'sin presupuesto ni ruta previa: sigue recto');
  assert.equal(nextNavWaypoint({}, bot, goal, 0, null, 0, budget()), null, 'sin malla: sigue recto');
});

test('bots: la geometría de navegación incluye terreno, edificios y cajas, sin puertas ni ventanas', () => {
  const geo = buildNavGeometry(map);
  assert.ok(geo.stats.terrainTris > 100000);
  assert.ok(geo.stats.boxes > 100);
  assert.equal(geo.indices.length % 3, 0);
  let maxIdx = 0;
  for (let i = 0; i < geo.indices.length; i++) if (geo.indices[i] > maxIdx) maxIdx = geo.indices[i];
  assert.ok(maxIdx < geo.positions.length / 3, 'índices dentro del arreglo de vértices');
  const doors = map.colliders.allColliders.filter((c) => c.tag === 'door' || c.tag === 'window').length;
  const solid = map.colliders.allColliders.length - doors;
  const stairs = map.buildings.reduce((a, b) => a + b.stairs.length, 0);
  assert.ok(stairs > 0);
  assert.ok(geo.stats.boxes <= solid + stairs * 2, 'puertas y ventanas fuera (+2 barandas por escalera)');
  assert.ok(geo.stats.floorsAndStairs >= stairs, 'pisos y escaleras de los edificios incluidos');
});

test('bots: la granada apuntada cae cerca del objetivo (física real)', () => {
  // Zona abierta y casi plana del mapa de prueba (ver grenade.test.js)
  const base = { x: -205, z: -115 };
  for (const dist of [11, 17, 23]) {
    const eye = { x: base.x, y: map.getTerrainHeightAt(base.x, base.z) + 1.65, z: base.z };
    const target = { x: base.x, z: base.z + dist };
    target.y = map.getTerrainHeightAt(target.x, target.z);
    const aim = botGrenadeAim(eye, target);
    assert.ok(aim, `alcance ${dist} m`);
    const len = Math.hypot(aim.dir.x, aim.dir.y, aim.dir.z);
    const d = { x: aim.dir.x / len, y: aim.dir.y / len, z: aim.dir.z / len };
    const g = launchGrenade(grenadeHandPoint(eye, d), d);
    stepGrenadeN(map, g, 60 * 5);
    const miss = Math.hypot(g.x - target.x, g.z - target.z);
    assert.ok(miss < 6, `a ${dist} m queda a ${miss.toFixed(1)} m del objetivo`);
    assert.ok(aim.cookMs >= 0 && aim.cookMs <= 1500);
  }
  assert.equal(botGrenadeAim({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 80 }), null, 'fuera de alcance');
});

test('bots: una escalera de 34° entre dos pisos es transitable (no la descarta el filtro de cornisas)', () => {
  const pos = [];
  const idx = [];
  const quad = (x0, z0, x1, z1, ya, yb) => {
    const b = pos.length / 3;
    const yAt = (z) => ya + ((yb - ya) * (z - z0)) / (z1 - z0);
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) pos.push(x, yAt(z), z);
    idx.push(b, b + 3, b + 2, b, b + 2, b + 1);
  };
  quad(0, 0, 14, 12, 0, 0); // planta baja
  quad(11, 3.3, 12.9, 8.7, 0, 3.6); // escalera (1.9 m de ancho, 3.6 m de alto en 5.4 m)
  quad(11, 8.8, 12.9, 11.7, 3.6, 3.6); // descanso
  quad(0, 0.3, 11, 11.7, 3.6, 3.6); // piso 2
  const solo = buildNavConfig();
  delete solo.tileSize;
  const r = generateSoloNavMesh(new Float32Array(pos), new Uint32Array(idx), solo);
  const q = new NavMeshQuery(r.navMesh);
  const mid = q.findNearestPoly({ x: 11.95, y: 1.8, z: 6 }, { halfExtents: { x: 0.5, y: 0.5, z: 0.5 } });
  assert.ok(mid.success && mid.nearestRef, 'hay polígono a media escalera');
  const path = q.computePath({ x: 6, y: 0, z: 6 }, { x: 5, y: 3.6, z: 6 }, { halfExtents: { x: 1, y: 0.8, z: 1 } });
  assert.ok(path.success && path.path.at(-1).y > 3.3, 'la ruta de la planta baja llega al piso 2');
});
