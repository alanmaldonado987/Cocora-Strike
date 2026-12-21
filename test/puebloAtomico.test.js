// Escenario «Pueblo atómico» del modo Resurgimiento (shared/map/scenarios/puebloAtomico.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapGen.js';
import { generateMap } from '../shared/map/mapRegistry.js';
import { PUEBLO_GROUND_Y, PUEBLO_HALF } from '../shared/map/scenarios/puebloAtomico.js';
import { WATER_LEVEL, SURFACE } from '../shared/config.js';
import { resolveSlidingHorizontal } from '../shared/physics/collision.js';
import { stepGrenade } from '../shared/grenade.js';
import { placeBoxes } from '../shared/map/scenarios/scenarioBase.js';
import { PUEBLO_ATOMICO_MODELS } from '../shared/map/scenarios/puebloAtomico.data.js';
import { propBoxes } from '../shared/map/scenarios/puebloProps.js';
import { teamSpawnSlots } from '../server/room/teams.js';

const pueblo = generateMap(7, 'pueblo_atomico');
const inBounds = (b, x, z, m = 0) => x >= b.minX + m && x <= b.maxX - m && z >= b.minZ + m && z <= b.maxZ - m;

test('puebloAtomico: misma forma que el valle', () => {
  const valle = generateCocoraMap(7);
  for (const k of Object.keys(valle)) {
    assert.ok(k in pueblo, `falta ${k}`);
    if (typeof valle[k] === 'function') assert.equal(typeof pueblo[k], 'function', k);
  }
  for (const k of Object.keys(valle.props)) assert.ok(Array.isArray(pueblo.props[k]), `props.${k}`);
  assert.equal(pueblo.mapId, 'pueblo_atomico');
  assert.equal(PUEBLO_HALF, 80);
  assert.ok(PUEBLO_GROUND_Y >= WATER_LEVEL + 3);
  assert.ok(pueblo.scenarioPieces.length > 20);
});

test('puebloAtomico: sin agua en el área jugable', () => {
  const b = pueblo.playBounds;
  for (let x = b.minX; x <= b.maxX; x += 4) {
    for (let z = b.minZ; z <= b.maxZ; z += 4) {
      assert.equal(pueblo.isInWater(x, PUEBLO_GROUND_Y + 0.5, z), false, `agua en ${x},${z}`);
      assert.ok(Math.abs(pueblo.getTerrainHeightAt(x, z) - PUEBLO_GROUND_Y) < 1e-6, `suelo en ${x},${z}`);
    }
  }
});

test('puebloAtomico: reapariciones y bases dentro y libres', () => {
  const b = pueblo.playBounds;
  assert.ok(pueblo.spawnPoints.length >= 12 && pueblo.spawnPoints.length <= 16, `${pueblo.spawnPoints.length} puntos`);
  const points = [...pueblo.spawnPoints, pueblo.teamBases.A, pueblo.teamBases.B];
  for (const p of points) {
    assert.ok(inBounds(b, p.x, p.z, 6), `fuera: ${p.x},${p.z}`);
    const near = pueblo.colliders.queryNear(p.x, p.z, 0.6).filter(
      (c) => c.enabled !== false && c.minY < PUEBLO_GROUND_Y + 2 && p.x >= c.minX - 0.6 && p.x <= c.maxX + 0.6 && p.z >= c.minZ - 0.6 && p.z <= c.maxZ + 0.6
    );
    assert.equal(near.length, 0, `colisionador junto a ${p.x},${p.z}: ${near.map((c) => c.tag).join(',')}`);
  }
});

test('puebloAtomico: el borde no se cruza', () => {
  const b = pueblo.playBounds;
  for (const [x, z, tx, tz] of [[70, 0, 95, 0], [-70, 10, -95, 10], [0, 70, 0, 95], [20, -70, 20, -95]]) {
    for (const y of [PUEBLO_GROUND_Y, PUEBLO_GROUND_Y + 8]) {
      let px = x, pz = z;
      for (let i = 0; i < 60; i++) {
        const step = resolveSlidingHorizontal(pueblo, px + (tx - x) / 60, y, pz + (tz - z) / 60);
        px = step.x;
        pz = step.z;
      }
      assert.ok(inBounds(b, px, pz), `a pie desde ${x},${z} a y=${y} acabó en ${px.toFixed(1)},${pz.toFixed(1)}`);
    }
  }
  const g = { x: 0, y: PUEBLO_GROUND_Y + 1.6, z: 72, vx: 0, vy: 9, vz: 28, resting: false };
  for (let i = 0; i < 600 && !g.resting; i++) stepGrenade(pueblo, g);
  assert.ok(inBounds(b, g.x, g.z), `la granada acabó en ${g.x.toFixed(1)},${g.z.toFixed(1)}`);
});

test('puebloAtomico: fijo salvo el botín', () => {
  const otro = generateMap(99, 'pueblo_atomico');
  assert.deepEqual(otro.scenarioPieces, pueblo.scenarioPieces);
  const boxes = (m) => m.colliders.allColliders.map((c) => [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ, c.tag]);
  assert.deepEqual(boxes(otro), boxes(pueblo));
  assert.notDeepEqual(otro.lootSpawns, pueblo.lootSpawns);
  assert.ok(pueblo.lootSpawns.length >= 24);
  for (const l of pueblo.lootSpawns) assert.ok(inBounds(pueblo.playBounds, l.x, l.z, 2));
});

test('puebloAtomico: el suelo se dibuja solo alrededor del escenario y lo rodean montañas de desierto', () => {
  const map = generateMap(7, 'pueblo_atomico');
  assert.ok(map.groundHalf >= PUEBLO_HALF + 30 && map.groundHalf <= 140, `groundHalf ${map.groundHalf}`);
  assert.equal(map.biome, 'desert', 'el paisaje y el cielo del cliente salen de aquí');
  // Nada fuera de la reja del borde: el límite lo marcan la reja (cliente) y las montañas
  for (const p of map.scenarioPieces) {
    assert.ok(Math.abs(p.x) <= PUEBLO_HALF - 1 && Math.abs(p.z) <= PUEBLO_HALF - 1, `${p.model} en ${p.x},${p.z}: fuera del área`);
  }
  // El valle sigue con su suelo entero y su paisaje
  const valle = generateCocoraMap(7);
  assert.equal(valle.groundHalf, undefined);
  assert.equal(valle.biome, undefined);
});

test('puebloAtomico: arena de desierto, calles de concreto y pasto solo en los jardines', () => {
  const s = (x, z) => pueblo.getSurfaceAt(x, z);
  assert.equal(s(0, 24), SURFACE.TOWN_COBBLESTONE, 'calle');
  assert.equal(s(0, 10), SURFACE.TOWN_COBBLESTONE, 'callejón');
  assert.equal(s(-36, 41), SURFACE.GRASS_VALLEY, 'jardín de una casa');
  assert.equal(s(-36, -8), SURFACE.GRASS_VALLEY, 'jardín de una casa');
  for (const [x, z] of [[0, 66], [0, -66], [-75, 0], [75, 60], [-48, 41], [100, 0], [0, -115]]) {
    assert.equal(s(x, z), SURFACE.RIVER_SAND, `arena en ${x},${z}`);
  }
});

/** Cajas que estorban a alguien de pie en (x, z). */
const blocking = (x, z, r) => pueblo.colliders.queryNear(x, z, r).filter((c) =>
  c.tag !== 'bounds' && c.maxY > PUEBLO_GROUND_Y + 0.35 && c.minY < PUEBLO_GROUND_Y + 2 &&
  Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ)) < r);

test('puebloAtomico: los objetos nuevos no tapan salidas, filas de equipos ni botín, y van donde deben', () => {
  const kinds = (k) => pueblo.scenarioProps.filter((p) => p.kind === k);
  const patios = pueblo.scenarioPieces.filter((p) => p.model === 'fence-2x3');
  assert.equal(patios.length, 6);
  for (const y of patios) {
    const near = pueblo.scenarioProps.filter((p) => ['picnic', 'crates'].includes(p.kind) && Math.hypot(p.x - y.x, p.z - y.z) < 6);
    assert.equal(near.length, 1, `patio ${y.x},${y.z}`);
  }
  assert.equal(kinds('tower').length, 4);
  for (const t of kinds('tower')) assert.ok(Math.abs(t.x) > PUEBLO_HALF && Math.abs(t.z) > PUEBLO_HALF, 'las torres, por fuera de la reja');
  assert.ok(kinds('bus')[0].z < -52 && kinds('sedan')[0].z > 52, 'un vehículo por lado');
  for (const p of pueblo.spawnPoints) assert.equal(blocking(p.x, p.z, 0.7).length, 0, `salida ${p.x},${p.z}`);
  const { A, B } = pueblo.teamBases;
  for (const [base, enemy] of [[A, B], [B, A]]) {
    for (const s of teamSpawnSlots(base, enemy, 12)) assert.equal(blocking(s.x, s.z, 0.5).length, 0, `puesto ${s.x},${s.z}`);
  }
  const boxes = pueblo.scenarioProps.flatMap((p) => propBoxes(p));
  for (let seed = 1; seed < 60; seed++) {
    for (const l of generateMap(seed, 'pueblo_atomico').lootSpawns) {
      assert.ok(!boxes.some(([x0, , z0, x1, , z1]) => l.x > x0 && l.x < x1 && l.z > z0 && l.z < z1), `botín dentro de un objeto en ${l.x},${l.z}`);
    }
  }
});

test('puebloAtomico: casas, cercas, materas y árboles conservan sus choques', () => {
  // Los objetos nuevos se suman: las cajas de las piezas del kit son las de su modelo, en su sitio
  for (const p of pueblo.scenarioPieces) {
    for (const [x0, y0, z0, x1, y1, z1] of placeBoxes(PUEBLO_ATOMICO_MODELS[p.model].boxes, p.x, p.z, p.yaw)) {
      const same = pueblo.colliders.queryNear((x0 + x1) / 2, (z0 + z1) / 2, 0.1).some((c) =>
        c.meta?.model === p.model && [[c.minX, x0], [c.maxX, x1], [c.minZ, z0], [c.maxZ, z1], [c.minY, PUEBLO_GROUND_Y + y0], [c.maxY, PUEBLO_GROUND_Y + y1]].every(([a, b]) => Math.abs(a - b) < 1e-6));
      assert.ok(same, `${p.model} en ${p.x},${p.z}`);
    }
  }
  const tall = (m) => Math.max(...PUEBLO_ATOMICO_MODELS[m].boxes.map((b) => b[4]));
  assert.ok(Math.abs(tall('fence-low') - 1.7) < 0.05 && Math.abs(tall('fence-2x3') - 2.7) < 0.05);
  // No se atraviesan a pie: de frente a la cerca de un patio y a una cerca baja de la base
  const patio = pueblo.scenarioPieces.find((p) => p.model === 'fence-2x3');
  const low = pueblo.scenarioPieces.find((p) => p.model === 'fence-low');
  for (const [x, z, dx, dz] of [[patio.x, patio.z + 6, 0, -1], [low.x - 10, low.z, 1, 0]]) {
    let [px, pz] = [x, z];
    for (let i = 0; i < 200; i++) ({ x: px, z: pz } = resolveSlidingHorizontal(pueblo, px + dx * 0.05, PUEBLO_GROUND_Y, pz + dz * 0.05));
    assert.ok(Math.abs(px - x) + Math.abs(pz - z) < 5, `atravesó la cerca: ${px.toFixed(1)},${pz.toFixed(1)}`);
  }
});
