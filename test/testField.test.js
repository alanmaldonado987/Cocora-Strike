// Campo de pruebas: mapa plano (shared/map/flatMap.js), el modo en la sala (rust/cocora-sala/src/campo.rs) y el saneado de
// sus comandos (shared/testField.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapGen.js';
import { FLAT_TEST_MAP_SEED, GRID_SIZE, WATER_LEVEL, DEFAULT_MAP_SEED } from '../shared/config.js';
import {
  FLAT_GROUND_Y,
  FLOOR_HEIGHT,
  TEST_FIELD_ZONES,
  TEST_FIELD_FLOORS,
  TEST_FIELD_TERMINALS,
  TEST_FIELD_SPAWN,
  TEST_FIELD_PADS,
  vehicleBaySpot,
  testFieldLayout,
  testFieldZoneAt,
  findTestFieldZone,
  SHOWCASE_COUNT,
  HANGAR
} from '../shared/map/flatMap.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';
import { ERA_STRUCTURE_MODELS } from '../shared/map/eraStructures.js';
import { CASAS_3D } from '../shared/map/casas3d.data.js';
import { EVENTOS_3D } from '../shared/map/eventos3d.data.js';

test('mapa plano: misma forma que el del Valle, suelo a 20 m, sin agua y con sus zonas', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  const valley = generateCocoraMap(DEFAULT_MAP_SEED);
  assert.equal(flat.kind, 'flat');
  assert.equal(valley.kind, undefined); // el Valle no lleva kind: su huella (mapFingerprint) no cambia
  // Todas las claves del mapa del Valle están (los consumidores no necesitan ramas)
  for (const k of Object.keys(valley)) assert.ok(k in flat, `falta ${k}`);
  for (const k of Object.keys(valley.props)) assert.ok(Array.isArray(flat.props[k]), `falta props.${k}`);
  assert.equal(flat.heightGrid.length, (GRID_SIZE + 1) ** 2);
  assert.ok(FLAT_GROUND_Y > WATER_LEVEL + 1);
  for (const [x, z] of [[0, 0], [300, -300], [-310, 310], [55, 77]]) {
    assert.equal(flat.getTerrainHeightAt(x, z), FLAT_GROUND_Y);
    assert.equal(flat.isInWater(x, FLAT_GROUND_Y - 10, z), false);
  }
  assert.ok(flat.landmarks.length >= Object.keys(TEST_FIELD_ZONES).length, 'landmarks no vacío (los bots lo usan)');
  // Pasillo de estructuras: uno de cada modelo, menos las casas (van al barrio) y el decorado de eventos
  const hallKeys = Object.keys(ERA_STRUCTURE_MODELS).filter((k) => !(k in CASAS_3D) && !(k in EVENTOS_3D));
  assert.ok(hallKeys.length >= 5, 'pasillo de estructuras con modelos');
  for (const key of hallKeys) assert.ok(flat.eraStructures.some((e) => e.key === key), `pasillo de estructuras sin ${key}`);
  assert.ok(flat.destructibleHouses.length >= 5, 'barrio destructible');
  assert.ok(flat.doors.length > 0 && flat.windows.length > 0, 'las casas traen puertas y ventanas');
  assert.equal(flat.bridges.length, 0);
  assert.equal(flat.wildlifeSpawns.length, 0);
  assert.equal(testFieldLayout().pedestals.length, SHOWCASE_COUNT);
});

test('mapa plano: las cajas del circuito tienen colisión y su techo se pisa', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  const tallest = testFieldLayout().boxes.find((b) => b.kind === 'vault' && b.maxY - b.minY === 3);
  const cx = (tallest.minX + tallest.maxX) / 2;
  const cz = (tallest.minZ + tallest.maxZ) / 2;
  const near = flat.colliders.queryNear(cx, cz, 0.5);
  assert.ok(near.some((c) => c.tag === 'test_field'), 'colisionador del circuito');
  assert.equal(flat.getFloorBelowY(cx, tallest.maxY + 0.5, cz), tallest.maxY, 'se puede estar de pie encima');
});

/** Colisionadores sólidos a la altura del cuerpo (r m alrededor de x, z). */
function blockers(map, x, z, r = 0.8) {
  return map.colliders.queryNear(x, z, r + 1).filter((c) => {
    if (c.enabled === false || c.minY > FLAT_GROUND_Y + 1.8 || c.maxY < FLAT_GROUND_Y + 0.3) return false;
    if (c.r) return Math.hypot(c.x - x, c.z - z) < c.r + r;
    return x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r;
  });
}

test('torre: cada piso es una sala cerrada; se llega por el ascensor a un sitio libre y dentro de su piso', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  assert.deepEqual(TEST_FIELD_FLOORS, ['recepcion', 'tiro', 'obstaculos', 'arena', 'barrio', 'estructuras', 'vitrinas', 'pista']);
  for (const [key, zone] of Object.entries(TEST_FIELD_ZONES)) {
    const a = zone.arrive;
    assert.equal(blockers(flat, a.x, a.z).length, 0, `salida del ascensor libre en ${key}`);
    assert.equal(testFieldZoneAt(a.x, a.z), key, `la salida de ${key} está en su piso`);
    assert.equal(flat.getGroundHeightAt(a.x, a.z), FLAT_GROUND_Y, `${key}: el techo no cuenta como suelo`);
  }
  // Se aparece fuera, en la plaza, mirando a la entrada de la recepción
  assert.equal(testFieldZoneAt(TEST_FIELD_SPAWN.x, TEST_FIELD_SPAWN.z), 'entrada');
  assert.equal(TEST_FIELD_SPAWN.yaw, Math.PI);
  // Las salas no se tocan y tienen muros (y techo, salvo la arena y el hangar)
  const halls = TEST_FIELD_FLOORS.map((k) => [k, TEST_FIELD_ZONES[k].hall]);
  for (let i = 0; i < halls.length; i++) {
    for (let j = i + 1; j < halls.length; j++) {
      const [ka, a] = halls[i];
      const [kb, b] = halls[j];
      const apart = a.maxX + 3 < b.minX || b.maxX + 3 < a.minX || a.maxZ + 3 < b.minZ || b.maxZ + 3 < a.minZ;
      assert.ok(apart, `${ka} y ${kb} separados`);
    }
  }
  const boxes = testFieldLayout().boxes;
  for (const key of TEST_FIELD_FLOORS.slice(1)) {
    const h = TEST_FIELD_ZONES[key].hall;
    const walls = boxes.filter((b) => b.kind === 'hall_wall' && b.maxX >= h.minX - 1 && b.minX <= h.maxX + 1 && b.maxZ >= h.minZ - 1 && b.minZ <= h.maxZ + 1);
    assert.equal(walls.length, 4, `${key}: cuatro muros`);
    const roof = boxes.some((b) => b.kind === 'ceiling' && b.minX <= h.minX && b.maxX >= h.maxX && b.minZ <= h.minZ && b.maxZ >= h.maxZ && b.minY === FLAT_GROUND_Y + FLOOR_HEIGHT);
    assert.equal(roof, TEST_FIELD_ZONES[key].roof, `${key}: techo`);
  }
});

test('torre: las consolas y el ascensor de cada piso se alcanzan; lo de cada piso queda dentro de su sala', () => {
  const flat = generateCocoraMap(FLAT_TEST_MAP_SEED);
  for (const key of TEST_FIELD_FLOORS) {
    const mine = TEST_FIELD_TERMINALS.filter((t) => t.zone === key);
    const kinds = mine.map((t) => t.kind).sort();
    assert.deepEqual(kinds, key === 'pista' ? ['console', 'elevator', 'garage'] : ['console', 'elevator'], `${key}: ascensor y consola`);
    for (const t of mine) {
      assert.equal(testFieldZoneAt(t.x, t.z), key, `${t.id} dentro de su piso`);
      // Delante de la pantalla, a 1,3 m, se puede estar de pie
      const fx = t.x + Math.sin(t.yaw) * 1.3;
      const fz = t.z + Math.cos(t.yaw) * 1.3;
      assert.equal(blockers(flat, fx, fz, 0.35).length, 0, `delante de ${t.id} hay sitio`);
    }
  }
  for (const h of flat.destructibleHouses) assert.equal(testFieldZoneAt(h.x, h.z), 'barrio', `casa ${h.key} en el barrio`);
  const hall = TEST_FIELD_ZONES.barrio.hall;
  for (const c of flat.colliders.allColliders) {
    if (c.tag !== 'house_chunk') continue;
    assert.ok(c.minX >= hall.minX && c.maxX <= hall.maxX && c.minZ >= hall.minZ && c.maxZ <= hall.maxZ, 'trozos de casa dentro del barrio');
  }
  for (const s of flat.eraStructures) assert.equal(testFieldZoneAt(s.x, s.z), 'estructuras', `${s.key} en el pasillo`);
  for (const p of testFieldLayout().pedestals) assert.equal(testFieldZoneAt(p.x, p.z), 'vitrinas');
  Object.keys(VEHICLE_TYPES).forEach((type, i) => {
    const { x, z } = vehicleBaySpot(i);
    assert.equal(testFieldZoneAt(x, z), 'pista', `${type} en el hangar`);
    assert.equal(blockers(flat, x, z, 3).length, 0, `${type}: sitio libre`);
  });
  // Los sitios donde sale lo que se pide desde las consolas: dentro de su piso y libres
  for (const [name, pad] of Object.entries(TEST_FIELD_PADS)) {
    const zone = pad.zone;
    for (let i = 0; i < pad.count; i++) {
      const x = pad.x + pad.dx * i;
      const z = pad.z + pad.dz * i;
      assert.equal(testFieldZoneAt(x, z), zone, `${name}[${i}] en ${zone}`);
      assert.equal(blockers(flat, x, z, 1).length, 0, `${name}[${i}] libre`);
    }
  }
});

test('hangar: circuito dentro de la sala; plazas y slalom dentro del óvalo; zonas del garaje cerca del ascensor', () => {
  const { cx, cz, half, r, w } = HANGAR.track;
  const hall = TEST_FIELD_ZONES.pista.hall;
  // Óvalo completo (con los pianos) dentro de la sala
  assert.ok(cx - half - r - w / 2 - 1.2 > hall.minX && cx + half + r + w / 2 + 1.2 < hall.maxX);
  assert.ok(cz - r - w / 2 - 1.2 > hall.minZ && cz + r + w / 2 + 1.2 < hall.maxZ);
  /** Distancia de (x, z) a la línea central del óvalo. */
  const toTrack = (x, z) => {
    const dx = Math.max(Math.abs(x - cx) - half, 0);
    return Math.abs(Math.hypot(dx, z - cz) - r);
  };
  const bayHalf = Math.hypot(HANGAR.bay.w, HANGAR.bay.d) / 2;
  Object.keys(VEHICLE_TYPES).forEach((type, i) => {
    const { x, z } = vehicleBaySpot(i);
    assert.ok(toTrack(x, z) > w / 2 + bayHalf, `plaza de ${type} fuera del asfalto`);
    assert.ok(Math.hypot(Math.max(Math.abs(x - cx) - half, 0), z - cz) < r, `plaza de ${type} dentro del óvalo`);
  });
  const arrive = TEST_FIELD_ZONES.pista.arrive;
  for (const name of ['terrestre', 'helipuerto']) {
    const pad = TEST_FIELD_PADS[name];
    for (let i = 0; i < pad.count; i++) {
      const x = pad.x + pad.dx * i;
      const z = pad.z + pad.dz * i;
      assert.ok(Math.hypot(x - arrive.x, z - arrive.z) < 65, `${name}[${i}] cerca del ascensor`);
      assert.ok(toTrack(x, z) > w / 2 + 6, `${name}[${i}] fuera del circuito`);
    }
  }
  const g = HANGAR.ground;
  assert.ok(g.x + g.w / 2 < HANGAR.helipads[0].x - HANGAR.helipadR, 'la zona terrestre no pisa el helipuerto');
});

test('torre: nombres de los pisos para tp', () => {
  assert.equal(findTestFieldZone('arena'), 'arena');
  assert.equal(findTestFieldZone('3'), 'arena');
  assert.equal(findTestFieldZone('0'), 'recepcion');
  assert.equal(findTestFieldZone('PB'), 'recepcion');
  assert.equal(findTestFieldZone('base'), 'entrada');
  assert.equal(findTestFieldZone('hangar'), 'pista');
  assert.equal(findTestFieldZone('99'), null);
  assert.equal(findTestFieldZone('luna'), null);
  assert.equal(findTestFieldZone('constructor'), null);
});

test('mapa plano: no cambia el mapa del Valle (misma semilla, mismo mapa)', () => {
  const a = generateCocoraMap(DEFAULT_MAP_SEED);
  const b = generateCocoraMap(DEFAULT_MAP_SEED);
  assert.equal(a.eraStructures.length, b.eraStructures.length);
  assert.equal(a.colliders.allColliders.length, b.colliders.allColliders.length);
  assert.equal(a.getTerrainHeightAt(56, 4), b.getTerrainHeightAt(56, 4));
});
