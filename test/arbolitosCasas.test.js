// test/arbolitosCasas.test.js
// Cada casa del Cocora tiene un arbolito de Navidad dentro de un cuarto, con un regalo pequeño al pie que siempre
// está y que entrega más mientras más grande es la casa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { generateCocoraMap } from '../shared/mapData.js';
import { DH_TYPES, MINI_TREE_HEIGHT } from '../shared/map/destructibleHouses.js';
import { TOWN_BUILDINGS } from '../shared/map/salentoTown.js';
import { HOUSE_GIFTS, HOUSE_GIFT_SCALE } from '../server/room/loot.js';
import { WEAPONS } from '../shared/config.js';
import { measureHouse } from '../tools/medir_casas.mjs';

const map = generateCocoraMap(7);

test('cada casa tiene su arbolito dentro de un cuarto, sobre el piso, con sitio para el regalo', () => {
  assert.ok(map.destructibleHouses.length >= 5);
  for (const h of map.destructibleHouses) {
    const type = DH_TYPES[h.key];
    assert.ok(h.tree && h.treeGift, `${h.key}: sin arbolito`);
    // Sobre el piso de la casa y con el techo por encima de la estrella
    const up = h.tree.y - h.y - type.floorY;
    assert.ok(up > -0.05 && up < 0.2, `${h.key}: arbolito a ${up.toFixed(2)} m del piso`);
    const above = map.colliders.queryNear(h.tree.x, h.tree.z, 0.6).filter(
      (c) => c.type === 'box' && c.meta?.house === h.id && c.minX <= h.tree.x && c.maxX >= h.tree.x && c.minZ <= h.tree.z && c.maxZ >= h.tree.z && c.minY > h.tree.y + 0.3
    );
    assert.ok(above.length > 0, `${h.key}: sin techo encima`);
    assert.ok(Math.min(...above.map((c) => c.minY)) >= h.tree.y + MINI_TREE_HEIGHT, `${h.key}: el arbolito no cabe`);
    // Dentro de un cuarto (no en el corredor): en el plano de la casa cae en un espacio cerrado
    const m = measureHouse(map, h);
    const { nx, label } = m.plano;
    const q = ((Math.round(h.rotY / (Math.PI / 2)) % 4) + 4) % 4;
    // (se mira la celda del regalo, la de al lado: la del arbolito la ocupa su tronco)
    const dx = h.treeGift.x - h.x;
    const dz = h.treeGift.z - h.z;
    const [lx, lz] = q === 0 ? [dx, dz] : q === 1 ? [-dz, dx] : q === 2 ? [-dx, -dz] : [dz, -dx];
    const i = Math.floor((lx + type.dims[0] / 2 + 1.5) / 0.125);
    const j = Math.floor((lz + type.dims[2] / 2 + 1.5) / 0.125);
    // (un rincón angosto de un cuarto, como el de al lado de una ducha, queda sin letra en el plano: vale el cuarto
    // que tenga a menos de 1 m)
    let id = label[j * nx + i];
    for (let r = 1; r <= 8 && !m.rooms.some((x) => x.id === id); r++) {
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (m.rooms.some((x) => x.id === label[(j + dj) * nx + i + di])) id = label[(j + dj) * nx + i + di];
    }
    const room = m.rooms.find((r) => r.id === id);
    // (en un edificio de pueblo el corredor de atrás da a un patio cerrado por tapias y se une a la sala por un paso
    // sin puerta: el plano lo cuenta todo como corredor abierto, pero para llegar ahí hay que entrar al edificio)
    assert.ok(room && (room.abierto < 0.2 || TOWN_BUILDINGS.has(h.key)), `${h.key}: el arbolito quedó en ${room ? 'un corredor' : 'ningún espacio'}`);
    // El regalo, a un paso (bajo el borde de la copa), y el botín suelto de la casa, aparte
    const d = Math.hypot(h.treeGift.x - h.tree.x, h.treeGift.z - h.tree.z);
    assert.ok(d > 0.4 && d < 0.6, `${h.key}: regalo a ${d.toFixed(2)} m`);
    for (const l of map.lootSpawns) assert.ok(Math.hypot(l.x - h.tree.x, l.z - h.tree.z) >= 1.19, `${h.key}: botín pegado al arbolito`);
    // Solo choca el tronco
    const trunk = map.colliders.queryNear(h.tree.x, h.tree.z, 0.5).filter((c) => c.tag === 'house_tree');
    assert.equal(trunk.length, 1, `${h.key}: tronco`);
    assert.ok(trunk[0].r < 0.3 && trunk[0].meta.house === h.id);
  }
});

test('el servidor pone un regalo pequeño al pie de cada arbolito y entrega más en las casas grandes', () => {
  const io = { emit() {}, to: () => ({ emit() {} }) };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  let seed = 99;
  const rng = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  r.spawnInitialLoot(rng);
  const gifts = [...r.loot.values()].filter((g) => g.houseGift !== undefined);
  assert.equal(gifts.length, r.map.destructibleHouses.length, 'uno por casa');
  for (const g of gifts) {
    const h = r.map.destructibleHouses[g.houseGift];
    const tier = HOUSE_GIFTS[h.key];
    assert.ok(tier, h.key);
    assert.equal(g.type, 'gift');
    assert.equal(g.scale, HOUSE_GIFT_SCALE);
    assert.ok(Math.hypot(g.x - h.treeGift.x, g.z - h.treeGift.z) < 0.02, `${h.key}: el regalo está al pie del arbolito`);
    // Un arma de fuego o pesada primero, y lo que promete su casa
    assert.ok(WEAPONS[g.contents[0].type], `${h.key}: ${g.contents[0].type}`);
    assert.deepEqual(g.contents.slice(1).map((c) => c.type), tier.extras, h.key);
    assert.ok(g.contents.length <= 4);
  }
  // La finca más grande entrega más cosas que la choza
  assert.ok(HOUSE_GIFTS.finca_modular_v2.extras.length > HOUSE_GIFTS.choza_destructible.extras.length);
  assert.ok(HOUSE_GIFTS.finca_modular_v2.rolls > HOUSE_GIFTS.choza_destructible.rolls);
  // Al abrirlo, sus objetos caen cerca, dentro del cuarto (un regalo del valle los tira a 2,1–2,9 m; el sitio seguro
  // de cada objeto puede correrlo un poco para no dejarlo en un mueble)
  const g = gifts[0];
  const p = r.createFreshParticipant('p1', 'Uno');
  r.players.set('p1', p);
  Object.assign(p, { x: g.x + 0.8, y: g.y, z: g.z, state: 'ground', alive: true, onGround: true });
  const before = new Set(r.loot.keys());
  const count = g.contents.length;
  r.openGift(p, g);
  assert.equal(g.opened, true);
  const dropped = [...r.loot.values()].filter((it) => !before.has(it.id));
  assert.equal(dropped.length, count);
  for (const it of dropped) assert.ok(Math.hypot(it.x - g.x, it.z - g.z) < 2.2, `${it.type} cayó a ${Math.hypot(it.x - g.x, it.z - g.z).toFixed(2)} m`);
});
