// test/fincasDestructibles.test.js
// Fincas de "Modelos 3D/Elementos 3D/Casas 3D" (tools/bake_casas_3d.mjs) como casas destructibles: se colocan en el
// mapa con su cuadrícula de fragmentos y sus puertas, y los disparos les quitan vida hasta romperlas.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateCocoraMap } from '../shared/mapData.js';
import { CASAS_3D } from '../shared/map/casas3d.data.js';
import { ERA_STRUCTURE_MODELS } from '../shared/map/eraStructures.js';
import { ERA_COLLISION_PROXY } from '../shared/map/eraCollisionProxy.data.js';
import {
  HOUSE_GLASS_STYLE,
  SHUTTER_HP,
  SHUTTER_STYLE,
  DH_CELL_HP,
  DH_TYPES,
  dhCellCoords,
  fractureTriangles
} from '../shared/map/destructibleHouses.js';
import { S2C } from '../shared/protocol.js';

const KEYS = Object.keys(CASAS_3D);

test('casas horneadas (npm run casas): registradas como modelo, con proxy de colisión y tipo destructible', () => {
  // Las de "Modelos 3D/Elementos 3D/Casas 3D": hoy las tres fincas; las nuevas entran solas
  for (const key of ['finca_destructible', 'finca_modular_v1', 'finca_modular_v2']) assert.ok(KEYS.includes(key), key);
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
    assert.ok(fs.existsSync(new URL(`../client/assets/models/structures/${key}.glb`, import.meta.url)), `${key}.glb`);
  }
});

test('el mapa levanta las fincas destructibles con fragmentos y puertas del juego', () => {
  const map = generateCocoraMap(7);
  const fincas = map.destructibleHouses.filter((h) => KEYS.includes(h.key));
  assert.ok(fincas.length >= 3, `fincas en el mapa: ${fincas.length}`);
  assert.deepEqual(new Set(fincas.map((h) => h.key)), new Set(KEYS), 'los tres modelos aparecen');
  for (const h of fincas) {
    // Una casa se parte en bloques de ~2 m: al menos uno por cada 4 m² de planta (la choza es chica)
    const t = DH_TYPES[h.key];
    assert.ok(h.cells.size >= (t.dims[0] * t.dims[2]) / 4, `${h.key}: ${h.cells.size} fragmentos`);
    for (const cell of h.cells.values()) {
      assert.equal(cell.hp, DH_CELL_HP);
      // (el alféizar saltable de una ventana, 'sill', también es de su fragmento)
      for (const col of cell.colliders) assert.ok(col.tag === 'house_chunk' || col.tag === 'sill', col.tag);
    }
    assert.ok(h.doorIds.length >= 1, `${h.key} con puertas`);
    for (const id of h.doorIds) {
      const d = map.doors.find((x) => x.id === id);
      if (d.shutter) continue; // contraventanas: la prueba de ventanas
      assert.ok(d && d.house === h.id && !d.destroyed && d.collider, id);
      // (una puerta doble de la finca, dos hojas juntas, mide hasta ~2,4 m)
      assert.ok(d.width > 0.7 && d.width < 2.5 && d.height >= 1.7, `${id} ${d.width}x${d.height}`);
    }
  }
});

test('cada casa trae botín propio dentro, sobre su piso y sin nada encima', () => {
  const map = generateCocoraMap(7);
  for (const h of map.destructibleHouses) {
    const spots = map.lootSpawns.filter((l) => Math.hypot(l.x - h.x, l.z - h.z) < DH_TYPES[h.key].size * 0.6);
    assert.ok(spots.length >= 3, `${h.key}: ${spots.length} puntos de botín`);
    for (const l of spots) {
      const inside = map.colliders.queryNear(l.x, l.z, 0.3).filter((c) => c.enabled !== false && c.type === 'box' && c.minX < l.x + 0.1 && c.maxX > l.x - 0.1 && c.minZ < l.z + 0.1 && c.maxZ > l.z - 0.1 && c.minY < l.y + 0.4 && c.maxY > l.y + 0.05);
      assert.equal(inside.length, 0, `${h.key}: botín metido en ${inside[0]?.tag}`);
    }
  }
});

/** Sala mínima con la lógica de puertas, ventanas y casas (server/room/interactables.js) sobre un mapa real. */
/** Disparos reales del servidor (combat.js) de A hacia un punto, a 6 m. */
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
