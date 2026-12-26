// Los puentes del Valle del Cocora dejan pasar un carro (paso libre horneado por npm run puentes, COLLECTIONS.puentes.paso)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/map/mapRegistry.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';
import { createVehicleEvents, createVehicleState, stepVehicle } from '../shared/physics/vehicleController.js';

const DT = 1 / 60;
const map = generateMap(2026, 'cocora');
const CARS = Object.values(VEHICLE_TYPES).filter((t) => !t.flight);
const widest = Math.max(...CARS.map((t) => t.width));

/** Maneja derecho por el puente, de una orilla a la otra; devuelve si llegó y el golpe más fuerte. */
function cross(br, type, dir) {
  const end = br.totalHalf + 4;
  const x0 = br.x - dir * (br.totalHalf + 7);
  const veh = createVehicleState(type, x0, map.getGroundHeightAt(x0, br.z, br.deckY + 1), br.z, (dir * Math.PI) / 2);
  veh.engine = true;
  const ev = createVehicleEvents();
  let crash = 0;
  for (let t = 0; t < 15; t += DT) {
    stepVehicle(veh, { moveX: 0, moveZ: Math.hypot(veh.vx, veh.vz) > 7 ? 0 : 1, buttons: 0 }, DT, map, ev);
    crash = Math.max(crash, ev.crashSpeed);
    if ((veh.x - br.x) * dir > end) return { ok: true, crash };
  }
  return { ok: false, crash };
}

test('puentes: el tablero es más ancho que el carro más ancho, con holgura a los lados', () => {
  assert.equal(map.bridges.length, 2);
  for (const br of map.bridges) assert.ok(br.widthHalf * 2 >= widest + 1.5, `${br.key}: ${(br.widthHalf * 2).toFixed(2)} m`);
});

test('puentes: el camino de entrada queda sin rocas ni árboles en cualquier semilla', () => {
  for (const seed of [2026, 5, 555, 12345]) {
    const m = seed === 2026 ? map : generateMap(seed, 'cocora');
    for (const br of m.bridges) {
      const inWay = m.colliders.allColliders.filter((c) => {
        if (c.meta?.bridge !== undefined || c.maxZ < br.z - 1.3 || c.minZ > br.z + 1.3) return false;
        if (c.maxX < br.x - br.totalHalf - 16 || c.minX > br.x + br.totalHalf + 16) return false;
        return c.maxY > m.getTerrainHeightAt((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2) + 0.45;
      });
      assert.deepEqual(inWay.map((c) => c.tag), [], `semilla ${seed}, ${br.key}`);
    }
  }
});

test('puentes: todos los vehículos de tierra cruzan los dos puentes en los dos sentidos sin chocar', () => {
  for (const br of map.bridges) {
    for (const t of CARS) {
      for (const dir of [1, -1]) {
        const r = cross(br, t.id, dir);
        assert.ok(r.ok, `${t.id} no cruzó ${br.key} (sentido ${dir})`);
        assert.ok(r.crash < 0.5, `${t.id} chocó en ${br.key} (${r.crash.toFixed(1)} m/s)`);
      }
    }
  }
});
