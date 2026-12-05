// test/fincasDestructibles.test.js
// Fincas de "Modelos 3D/Elementos 3D/Casas 3D" (tools/bake_casas_3d.mjs) como casas destructibles: se colocan en el
// mapa con su cuadrícula de fragmentos y sus puertas, y los disparos les quitan vida hasta romperlas.

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapData.js';
import { CASAS_3D } from '../shared/map/casas3d.data.js';
import { ERA_STRUCTURE_MODELS } from '../shared/map/eraStructures.js';
import { ERA_COLLISION_PROXY } from '../shared/map/eraCollisionProxy.data.js';
import {
  DH_BULLET_DAMAGE_MULT,
  DH_CELL_HP,
  DH_TYPES,
  dhCellCoords,
  fractureTriangles
} from '../shared/map/destructibleHouses.js';
import { interactablesMethods } from '../server/room/interactables.js';
import { S2C } from '../shared/protocol.js';

const KEYS = Object.keys(CASAS_3D);

test('fincas horneadas: registradas como modelo, con proxy de colisión y tipo destructible', () => {
  assert.deepEqual(KEYS.sort(), ['finca_destructible', 'finca_modular_v1', 'finca_modular_v2']);
  for (const key of KEYS) {
    assert.ok(ERA_STRUCTURE_MODELS[key], `${key} en ERA_STRUCTURE_MODELS`);
    assert.ok(ERA_COLLISION_PROXY.models[key]?.boxes.length > 0, `${key} con proxy`);
    const t = DH_TYPES[key];
    assert.equal(t.size, Math.max(...CASAS_3D[key].dims));
    // La cuadrícula cubre todo el modelo
    const g = t.grid;
    assert.ok(g.x0 <= -t.dims[0] / 2 && g.x0 + g.nx * g.sx >= t.dims[0] / 2, `${key} x`);
    assert.ok(g.y0 <= 0 && g.y0 + g.ny * g.sy >= t.dims[1], `${key} y`);
    assert.ok(g.z0 <= -t.dims[2] / 2 && g.z0 + g.nz * g.sz >= t.dims[2] / 2, `${key} z`);
    assert.ok(t.doors.length >= 1, `${key} tiene puertas`);
  }
});

test('el mapa levanta las fincas destructibles con fragmentos y puertas del juego', () => {
  const map = generateCocoraMap(7);
  const fincas = map.destructibleHouses.filter((h) => KEYS.includes(h.key));
  assert.ok(fincas.length >= 3, `fincas en el mapa: ${fincas.length}`);
  assert.deepEqual(new Set(fincas.map((h) => h.key)), new Set(KEYS), 'los tres modelos aparecen');
  for (const h of fincas) {
    assert.ok(h.cells.size > 30, `${h.key}: ${h.cells.size} fragmentos`);
    for (const cell of h.cells.values()) {
      assert.equal(cell.hp, DH_CELL_HP);
      for (const col of cell.colliders) assert.equal(col.tag, 'house_chunk');
    }
    assert.ok(h.doorIds.length >= 1, `${h.key} con puertas`);
    for (const id of h.doorIds) {
      const d = map.doors.find((x) => x.id === id);
      assert.ok(d && d.house === h.id && !d.destroyed && d.collider, id);
      assert.ok(d.width > 0.7 && d.width < 2 && d.height > 2, `${id} ${d.width}x${d.height}`);
    }
  }
});

test('los disparos dañan los fragmentos de una finca hasta romperlos (y cae lo que quede sin apoyo)', () => {
  const map = generateCocoraMap(7);
  const h = map.destructibleHouses.find((x) => x.key === 'finca_modular_v2');
  const g = DH_TYPES[h.key].grid;
  // Un fragmento de la fila del suelo con colisión
  const cell = [...h.cells.values()].find((c) => dhCellCoords(c.c, g)[1] === 0);
  const events = [];
  const room = Object.assign(Object.create(interactablesMethods), {
    map,
    io: { emit: (ev, data) => events.push([ev, data]) }
  });
  const dmg = 30;
  const point = { x: cell.min[0], y: cell.min[1] + 1, z: cell.min[2] };
  const hits = Math.ceil(DH_CELL_HP / Math.round(dmg * DH_BULLET_DAMAGE_MULT));
  for (let i = 0; i < hits - 1; i++) room.damageHouseCellByShot({ house: h.id, cell: cell.c }, dmg, point);
  assert.ok(!cell.destroyed && cell.hp > 0, 'aguanta varios tiros');
  assert.equal(events.length, 0);
  room.damageHouseCellByShot({ house: h.id, cell: cell.c }, dmg, point);
  assert.ok(cell.destroyed, 'se rompe');
  for (const col of cell.colliders) assert.equal(col.enabled, false, 'sin colisión');
  assert.equal(events.length, 1);
  assert.equal(events[0][0], S2C.HOUSE_CHUNKS_DESTROYED);
  assert.deepEqual(events[0][1].cells, [cell.c]);
  // Otro tiro al fragmento roto no hace nada
  room.damageHouseCellByShot({ house: h.id, cell: cell.c }, dmg, point);
  assert.equal(events.length, 1);
  assert.deepEqual(room.serializeHouseDamage().find(([id]) => id === h.id)[1].includes(cell.c), true);

  // Romper toda la fila del suelo derrumba el resto de la casa
  const ground = [...h.cells.values()].filter((c) => !c.destroyed && dhCellCoords(c.c, g)[1] === 0);
  for (const c of ground) for (let i = 0; i < hits; i++) room.damageHouseCellByShot({ house: h.id, cell: c.c }, dmg, point);
  assert.ok([...h.cells.values()].every((c) => c.destroyed), 'sin apoyo se cae todo');
});

test('fractureTriangles reparte con la cuadrícula del tipo de casa', () => {
  const t = DH_TYPES.finca_destructible;
  const g = t.grid;
  // Un muro de lado a lado del modelo: se parte en varias celdas, todas dentro de la cuadrícula
  const w = t.dims[0] / 2 - 0.1;
  const tri = [
    [-w, 0.2, 0, 0, 0, 1, 0, 0],
    [w, 0.2, 0, 0, 0, 1, 1, 0],
    [w, 3.5, 0, 0, 0, 1, 1, 1]
  ];
  const cells = new Set();
  fractureTriangles([tri], (c) => cells.add(c), t);
  assert.ok(cells.size >= g.nx, `celdas: ${cells.size}`);
  for (const c of cells) assert.ok(c >= 0 && c < g.nx * g.ny * g.nz);
});
