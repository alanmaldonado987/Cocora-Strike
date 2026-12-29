// test/arbolitosCasas.test.js
// Cada casa del Cocora tiene un arbolito de Navidad dentro de un cuarto, con un regalo pequeño al pie que siempre
// está y que entrega más mientras más grande es la casa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapData.js';
import { DH_TYPES, MINI_TREE_HEIGHT } from '../shared/map/destructibleHouses.js';
import { TOWN_BUILDINGS } from '../shared/map/salentoTown.js';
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
