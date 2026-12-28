// Casas con la luz prendida de noche (shared/map/destructibleHouses.js: litHouseIds, HOUSE_NIGHT_LIGHTS): salen de la
// semilla, así que el servidor (contraventanas abiertas) y el cliente (bombillo) eligen las mismas; y el bombillo
// cuelga en un sitio libre y bajo techo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap } from '../shared/mapData.js';
import { HOUSE_NIGHT_LIGHTS, litHouseIds } from '../shared/map/destructibleHouses.js';

test('un tercio de las casas con arbolito, las mismas para la misma semilla', () => {
  const map = generateCocoraMap(7);
  const withTree = map.destructibleHouses.filter((h) => h.tree);
  const lit = litHouseIds(map, 7);
  assert.equal(lit.size, Math.ceil(withTree.length * HOUSE_NIGHT_LIGHTS.share));
  for (const id of lit) assert.ok(map.destructibleHouses[id].tree, `casa ${id} sin arbolito`);
  assert.deepEqual([...litHouseIds(map, 7)], [...lit]);
  assert.notDeepEqual([...litHouseIds(map, 8)].sort(), [...lit].sort(), 'otra semilla, otras casas');
  assert.equal(litHouseIds(null, 7).size, 0);
  assert.equal(litHouseIds({ destructibleHouses: [] }, 7).size, 0);
});

test('el bombillo de cada casa cuelga en un sitio libre y bajo techo', () => {
  const map = generateCocoraMap(7);
  for (const h of map.destructibleHouses) {
    if (!h.tree) continue;
    const { x, z } = h.tree;
    const y = h.tree.y + HOUSE_NIGHT_LIGHTS.bulbHeight;
    const over = map.colliders.queryNear(x, z, 0.6).filter((k) => k.type === 'box' && k.minX <= x && k.maxX >= x && k.minZ <= z && k.maxZ >= z);
    assert.ok(!over.some((k) => k.minY <= y && k.maxY >= y), `${h.key}: el bombillo queda dentro de un choque`);
    assert.ok(over.some((k) => k.minY > y), `${h.key}: sin techo sobre el bombillo`);
  }
});
