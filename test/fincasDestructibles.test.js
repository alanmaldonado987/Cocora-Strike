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
import { interactablesMethods } from '../server/room/interactables.js';
import { S2C } from '../shared/protocol.js';
import { GameRoom } from '../server/gameRoom.js';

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
function houseRoom(map) {
  const events = [];
  const room = Object.assign(Object.create(interactablesMethods), {
    map,
    doorsById: new Map(),
    windowsById: new Map(),
    io: { emit: (ev, data) => events.push([ev, data]) }
  });
  room.syncMapInteractiveIndex();
  return { room, events };
}

/** Disparos reales del servidor (combat.js) de A hacia un punto, a 6 m. */
function shootAt(map, target, normal, times = 1) {
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.map = map;
  room.syncMapInteractiveIndex();
  room.phase = 'playing';
  const a = room.createFreshParticipant('a', 'A');
  const origin = { x: target.x + normal.x * 6, y: target.y, z: target.z + normal.z * 6 };
  Object.assign(a, { alive: true, state: 'ground', x: origin.x, y: origin.y - 1.6, z: origin.z, equipped: 'pistol' });
  a.weapons.pistol.unlocked = true;
  a.weapons.pistol.mag = 10;
  room.players.set('a', a);
  const dir = { x: -normal.x, y: 0, z: -normal.z };
  for (let i = 0; i < times; i++) {
    a.lastShotAt = 0;
    a.weapons.pistol.mag = 10;
    room.executeAuthoritativeShot(a, origin, dir, 'pistol', 1, null);
  }
  return room;
}

test('las balas no dañan la estructura de una casa (solo agujeros); las explosiones sí la derrumban', () => {
  const map = generateCocoraMap(7);
  const h = map.destructibleHouses.find((x) => x.key === 'finca_modular_v2');
  const g = DH_TYPES[h.key].grid;
  // Muro exterior: un fragmento con un muro de cara a +X o -X del mundo, al que se le dispara 30 veces
  const wall = map.colliders.allColliders.find((c) => c.tag === 'house_chunk' && c.meta?.house === h.id && c.maxZ - c.minZ > 1 && c.maxX - c.minX < 0.6 && c.maxY - c.minY > 1.5);
  assert.ok(wall, 'muro');
  const hp0 = h.cells.get(wall.meta.cell).hp;
  const target = { x: wall.maxX, y: (wall.minY + wall.maxY) / 2, z: (wall.minZ + wall.maxZ) / 2 };
  shootAt(map, target, { x: 1, z: 0 }, 30);
  assert.equal(h.cells.get(wall.meta.cell).hp, hp0, 'el muro no pierde vida por balas');
  assert.ok([...h.cells.values()].every((c) => !c.destroyed));

  // Una explosión al pie de la casa sí rompe fragmentos; si cae toda la fila del suelo, se derrumba entera
  const { room, events } = houseRoom(map);
  const cell = [...h.cells.values()].find((c) => dhCellCoords(c.c, g)[1] === 0);
  room.damageHousesByBlast((cell.min[0] + cell.max[0]) / 2, cell.min[1] + 0.5, (cell.min[2] + cell.max[2]) / 2, { radius: 8, damage: 200 });
  assert.ok(cell.destroyed, 'la explosión rompe el fragmento');
  assert.ok(events.some(([ev]) => ev === S2C.HOUSE_CHUNKS_DESTROYED));
  for (const col of cell.colliders) assert.equal(col.enabled, false, 'sin colisión');
  const ground = [...h.cells.values()].filter((c) => !c.destroyed && dhCellCoords(c.c, g)[1] === 0);
  for (const c of ground) room.damageHousesByBlast((c.min[0] + c.max[0]) / 2, c.min[1] + 0.5, (c.min[2] + c.max[2]) / 2, { radius: 4, damage: 400 });
  assert.ok([...h.cells.values()].every((c) => c.destroyed), 'sin apoyo se cae todo');
  // Lo que estaba en la casa se rompe con ella
  for (const id of h.windowIds) assert.ok(room.windowsById.get(id).broken, `${id} sigue entero en una casa derrumbada`);
  for (const id of h.doorIds) assert.ok(room.doorsById.get(id).destroyed, `${id} sigue en pie en una casa derrumbada`);
  // La base (piso y zócalo) no se destruye: queda con colisión, a la altura del piso, y nada más sigue en pie
  const own = map.colliders.allColliders.filter((c) => c.tag === 'house_chunk' && c.meta?.house === h.id);
  const left = own.filter((c) => c.enabled !== false);
  assert.ok(left.length > 0 && left.every((c) => c.meta.base), 'solo queda la base');
  const floorTop = Math.max(...left.map((c) => c.maxY));
  const t = DH_TYPES[h.key];
  assert.ok(floorTop >= h.y + t.floorY && floorTop < h.y + t.floorY + 0.16, `piso a ${(floorTop - h.y).toFixed(2)} m`);
  const area = left.filter((c) => c.maxY === floorTop).reduce((s, c) => s + (c.maxX - c.minX) * (c.maxZ - c.minZ), 0);
  assert.ok(area > t.dims[0] * t.dims[2] * 0.4, `piso de ${area.toFixed(0)} m²`);
});

test('ventanas de las casas: vidrio y contraventanas por vano, se abren con E y se rompen cada una por su lado', () => {
  const map = generateCocoraMap(7);
  for (const h of map.destructibleHouses) {
    // (un vano abierto, sin vidrio ni hojas, sale del horneado con -1 contraventanas: test/edificiosPueblo.test.js)
    assert.equal(h.windowIds.length, DH_TYPES[h.key].windows.filter((w) => w[6] >= 0).length, `${h.key}: ventanas`);
    for (const id of h.windowIds) {
      const w = map.windows.find((x) => x.id === id);
      assert.equal(w.style, HOUSE_GLASS_STYLE);
      assert.ok(w.width > 0.25 && w.height > 0.25 && w.collider?.tag === 'window');
      const leaves = map.doors.filter((d) => d.window === id);
      if (DH_TYPES[h.key].windows[h.windowIds.indexOf(id)][6]) assert.ok(leaves.length >= 1, `${id} sin contraventanas`);
      for (const d of leaves) assert.ok(d.shutter && d.style === SHUTTER_STYLE && d.hp === SHUTTER_HP);
    }
  }
  // Un disparo al vidrio rompe solo ese vidrio
  const w = map.windows.find((x) => x.style === HOUSE_GLASS_STYLE && map.doors.filter((d) => d.window === x.id).length === 2);
  const leaves = map.doors.filter((d) => d.window === w.id);
  const normal = w.axis === 'z' ? { x: 0, z: leaves[0].outwardSign } : { x: leaves[0].outwardSign, z: 0 };
  // Con las contraventanas abiertas (si no, la bala se queda en ellas)
  for (const d of leaves) d.collider.enabled = false;
  const room = shootAt(map, { x: w.x, y: w.y + w.height / 2, z: w.z }, normal);
  assert.ok(room.windowsById.get(w.id).broken, 'el vidrio se rompió');
  assert.equal(map.windows.filter((x) => x.broken).length, 1, 'solo ese vidrio');
  for (const d of leaves) d.collider.enabled = true;
  // Las contraventanas se abren con E y se rompen a tiros, cada una por su lado
  const { room: r2 } = houseRoom(map);
  const p = { id: 'p', alive: true, state: 'ground', x: leaves[0].x + normal.x * 1.5, y: leaves[0].y - 1, z: leaves[0].z + normal.z * 1.5 };
  r2.players = new Map([['p', p]]);
  r2.phase = 'playing';
  r2.handleInteractDoor('p', leaves[0].id);
  assert.ok(leaves[0].isOpen && !leaves[1].isOpen, 'abre solo la hoja que toca');
  r2.damageDoor(leaves[1], SHUTTER_HP);
  assert.ok(leaves[1].destroyed && !leaves[0].destroyed, 'se rompe solo la otra');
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
