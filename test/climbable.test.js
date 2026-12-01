// Barriles y refugio: se puede trepar (salto sobre obstáculos) y quedarse encima
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCocoraMap, DEFAULT_MAP_SEED, findVaultableObstacle } from '../shared/mapData.js';
import { CLIMBABLE_ERA_KEYS } from '../shared/map/eraStructures.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);

test('escalada: las cajas de barriles y refugio son transitables; las de otras edificaciones macizas no', () => {
  for (const [i, e] of map.eraStructures.entries()) {
    const boxes = map.colliders.allColliders.filter((c) => c.tag === 'era_structure' && c.meta?.era === i);
    assert.ok(boxes.length > 0);
    if (CLIMBABLE_ERA_KEYS.has(e.key)) assert.ok(boxes.every((c) => c.walkableTop), `${e.key}: todas transitables`);
    else assert.ok(boxes.some((c) => !c.walkableTop), `${e.key}: conserva cajas macizas`);
  }
});

test('escalada: el salto sobre obstáculos deja encima de los barriles', () => {
  const e = map.eraStructures.find((x) => x.key === 'barrels');
  assert.ok(e, 'hay barriles en el mapa');
  let onTop = 0;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
    for (const r of [1.6, 2.0]) {
      const x = e.x + Math.sin(a) * r;
      const z = e.z + Math.cos(a) * r;
      const y = map.getGroundHeightAt(x, z, map.getTerrainHeightAt(x, z) + 0.3);
      const v = findVaultableObstacle(map, x, y, z, Math.atan2(e.x - x, e.z - z));
      if (v && v.endY - y > 0.9) onTop++;
    }
  }
  assert.ok(onTop >= 5, `aterriza encima desde ${onTop} posiciones`);
});
