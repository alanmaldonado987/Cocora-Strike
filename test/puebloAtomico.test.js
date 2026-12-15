// Escenario «Pueblo atómico» del modo Resurgimiento (shared/map/scenarios/puebloAtomico.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapGen.js';
import { generateMap } from '../shared/map/mapRegistry.js';
import { PUEBLO_GROUND_Y, PUEBLO_HALF } from '../shared/map/scenarios/puebloAtomico.js';
import { WATER_LEVEL, SURFACE } from '../shared/config.js';
import { resolveSlidingHorizontal } from '../shared/physics/collision.js';
import { stepGrenade } from '../shared/grenade.js';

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
