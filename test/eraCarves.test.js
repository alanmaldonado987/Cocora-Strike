// Huecos en la colisión de las edificaciones de época (eraStructures.js): la puerta de las ruinas de Unity
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subtractBox } from '../shared/map/eraStructures.js';
import { generateCocoraMap, DEFAULT_MAP_SEED, PLAYER_RADIUS } from '../shared/mapData.js';

test('subtractBox: sin cruce queda igual; con cruce, los trozos cubren la caja menos el hueco', () => {
  const out = [];
  subtractBox([0, 4, 0, 3, 0, 1], [5, 6, 0, 3, 0, 1], (...b) => out.push(b));
  assert.deepEqual(out, [[0, 4, 0, 3, 0, 1]]);
  const pieces = [];
  subtractBox([0, 4, 0, 3, 0, 1], [1, 2, 0, 2, -1, 2], (...b) => pieces.push(b));
  const vol = (b) => (b[1] - b[0]) * (b[3] - b[2]) * (b[5] - b[4]);
  assert.equal(pieces.reduce((a, b) => a + vol(b), 0), 12 - 2);
  for (const b of pieces) assert.ok(!(b[0] < 2 && b[1] > 1 && b[2] < 2 && b[3] > 0), 'ningún trozo invade el hueco');
});

test('ruinas de Unity: el botín de dentro se alcanza caminando desde afuera (puerta abierta en la colisión)', () => {
  const m = generateCocoraMap(DEFAULT_MAP_SEED);
  const cols = m.colliders.allColliders.filter((c) => c.type === 'box' && c.tag === 'era_structure');
  const R = PLAYER_RADIUS;
  const cell = 0.1;
  for (const rh of m.ruinedHouses) {
    const y0 = rh.floorY + 0.4;
    const y1 = rh.floorY + 1.7;
    const near = cols.filter((c) => c.maxY > y0 && c.minY < y1 && c.maxX > rh.x - 9 && c.minX < rh.x + 9 && c.maxZ > rh.z - 9 && c.minZ < rh.z + 9);
    const N = Math.round(18 / cell);
    const blocked = new Uint8Array(N * N);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = rh.x - 9 + (i + 0.5) * cell;
        const z = rh.z - 9 + (j + 0.5) * cell;
        for (const c of near) {
          if (x > c.minX - R && x < c.maxX + R && z > c.minZ - R && z < c.maxZ + R) {
            blocked[i * N + j] = 1;
            break;
          }
        }
      }
    }
    const seen = new Uint8Array(N * N);
    const q = [0];
    seen[0] = 1;
    while (q.length) {
      const v = q.pop();
      const i = Math.floor(v / N);
      const j = v % N;
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const w = a * N + b;
        if (!seen[w] && !blocked[w]) {
          seen[w] = 1;
          q.push(w);
        }
      }
    }
    const loot = m.lootSpawns.filter((l) => Math.hypot(l.x - rh.x, l.z - rh.z) < 3);
    assert.equal(loot.length, 2);
    for (const l of loot) {
      const k = Math.floor((l.x - rh.x + 9) / cell) * N + Math.floor((l.z - rh.z + 9) / cell);
      assert.ok(seen[k], `botín alcanzable en la ruina ${rh.x},${rh.z}`);
    }
  }
});
