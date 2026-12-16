// Escenario «Carguero» del modo Resurgimiento (shared/map/scenarios/carguero.js): un buque portacontenedores en
// altamar. El terreno del mapa ES la cubierta (dentro del casco) y el fondo del mar (fuera); barandas invisibles en
// todo el borde: nadie se cae.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapGen.js';
import { generateMap, MAP_IDS } from '../shared/map/mapRegistry.js';
import { CARGUERO_DECK_Y, CARGUERO_SEA_Y, shipHalfWidthAt, SHIP } from '../shared/map/scenarios/carguero.js';
import { CONTAINER_FLOOR_Y } from '../shared/map/scenarios/carguero.data.js';
import { SURFACE } from '../shared/config.js';
import { classifyFootstepSurface, FOOTSTEP } from '../shared/footstepSurface.js';
import { resolveSlidingHorizontal } from '../shared/physics/collision.js';
import { stepGrenade } from '../shared/grenade.js';
import { RESURGENCE_MAP_IDS } from '../shared/resurgenceMode.js';

const ship = generateMap(7, 'carguero');
const onDeck = (x, z, m = 0) => z >= SHIP.bowZ && z <= SHIP.sternZ && Math.abs(x) <= shipHalfWidthAt(z) - m;

test('carguero: registrado y en Resurgimiento', () => {
  assert.ok(MAP_IDS.includes('carguero'));
  assert.ok(RESURGENCE_MAP_IDS.includes('carguero'));
  assert.equal(ship.mapId, 'carguero');
});

test('carguero: misma forma que el valle', () => {
  const valle = generateCocoraMap(7);
  for (const k of Object.keys(valle)) {
    assert.ok(k in ship, `falta ${k}`);
    if (typeof valle[k] === 'function') assert.equal(typeof ship[k], 'function', k);
  }
  assert.ok(ship.scenarioPieces.length > 30, `${ship.scenarioPieces.length} piezas`);
});

test('carguero: la cubierta está muy por encima del mar y el terreno es la cubierta dentro del casco', () => {
  assert.ok(CARGUERO_DECK_Y - CARGUERO_SEA_Y >= 6, 'francobordo');
  for (const [x, z] of [[0, 0], [12, 30], [-12, -40], [0, -60], [14, 60]]) {
    assert.equal(ship.getTerrainHeightAt(x, z), CARGUERO_DECK_Y, `cubierta en ${x},${z}`);
    assert.equal(ship.getGroundHeightAt(x, z), CARGUERO_DECK_Y);
    assert.equal(ship.isInWater(x, CARGUERO_DECK_Y + 0.5, z), false);
  }
  assert.ok(ship.getTerrainHeightAt(40, 0) < CARGUERO_SEA_Y, 'fuera del casco, el fondo del mar');
  assert.equal(ship.getSurfaceAt(0, 0), SURFACE.SHIP_DECK);
  assert.equal(classifyFootstepSurface(ship, 0, CARGUERO_DECK_Y, -2), FOOTSTEP.METAL, 'pasos de chapa');
});

test('carguero: reapariciones y bases sobre la cubierta y libres', () => {
  assert.ok(ship.spawnPoints.length >= 12 && ship.spawnPoints.length <= 20, `${ship.spawnPoints.length} puntos`);
  for (const p of [...ship.spawnPoints, ship.teamBases.A, ship.teamBases.B]) {
    assert.ok(onDeck(p.x, p.z, 1.5), `fuera de la cubierta: ${p.x},${p.z}`);
    const near = ship.colliders.queryNear(p.x, p.z, 0.6).filter(
      (c) => c.enabled !== false && c.minY < CARGUERO_DECK_Y + 2 && p.x >= c.minX - 0.6 && p.x <= c.maxX + 0.6 && p.z >= c.minZ - 0.6 && p.z <= c.maxZ + 0.6
    );
    assert.equal(near.length, 0, `colisionador junto a ${p.x},${p.z}: ${near.map((c) => c.tag).join(',')}`);
  }
  assert.ok(ship.teamBases.A.z < -30 && ship.teamBases.B.z > 30, 'bases en proa y en popa');
});

test('carguero: nadie se cae (a pie, por los costados, la proa y la popa) y las granadas no salen', () => {
  const y = CARGUERO_DECK_Y;
  for (const [x, z, tx, tz] of [[12, 0, 40, 0], [-12, 20, -40, 20], [0, -55, 0, -95], [-4, -60, -30, -80], [0, 66, 0, 95], [10, -50, 30, -75]]) {
    let px = x, pz = z;
    for (let i = 0; i < 80; i++) {
      const step = resolveSlidingHorizontal(ship, px + (tx - x) / 80, y, pz + (tz - z) / 80);
      px = step.x;
      pz = step.z;
    }
    assert.ok(onDeck(px, pz), `a pie desde ${x},${z} acabó en ${px.toFixed(1)},${pz.toFixed(1)}`);
  }
  const g = { x: 10, y: y + 1.6, z: 0, vx: 28, vy: 9, vz: 3, resting: false };
  for (let i = 0; i < 600 && !g.resting; i++) stepGrenade(ship, g);
  assert.ok(onDeck(g.x, g.z, -0.5), `la granada acabó en ${g.x.toFixed(1)},${g.z.toFixed(1)}`);
});

test('carguero: los contenedores van sobre la cubierta o sobre otro contenedor', () => {
  const containers = ship.colliders.allColliders.filter((c) => c.meta?.container !== undefined && c.meta.part === 'cuerpo');
  assert.ok(containers.length >= 30, `${containers.length} cajas de contenedores`);
  const bottoms = new Set(containers.map((c) => Math.round((c.minY - CARGUERO_DECK_Y) * 100) / 100));
  for (const b of bottoms) assert.ok(b === 0 || b > 2, `contenedor flotando a ${b} m de la cubierta`);
  for (const c of containers) assert.ok(onDeck((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2, 1), 'contenedor fuera de la cubierta');
});

test('carguero: en altamar, sin suelo dibujado, y fijo salvo el botín', () => {
  assert.equal(ship.biome, 'ocean');
  assert.equal(ship.drawGround, false);
  assert.equal(ship.seaLevel, CARGUERO_SEA_Y);
  assert.ok(ship.ship && ship.ship.outline.length >= 5, 'contorno del casco para el cliente');
  assert.deepEqual(ship.boundaryOutline, ship.ship.outline, 'la baranda va por el borde del casco');
  assert.equal(ship.fenceStyle, 'rail');
  const otro = generateMap(99, 'carguero');
  assert.deepEqual(otro.scenarioPieces, ship.scenarioPieces);
  assert.notDeepEqual(otro.lootSpawns, ship.lootSpawns);
  assert.ok(ship.lootSpawns.length >= 16);
  for (const l of ship.lootSpawns) {
    assert.ok(onDeck(l.x, l.z, 1), `botín fuera: ${l.x},${l.z}`);
    // sobre la cubierta o, dentro de un contenedor abierto, sobre su piso de madera
    assert.ok(l.y === CARGUERO_DECK_Y || Math.abs(l.y - CARGUERO_DECK_Y - CONTAINER_FLOOR_Y) < 1e-6, `botín a ${l.y}`);
  }
});
