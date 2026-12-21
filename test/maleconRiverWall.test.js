// test/maleconRiverWall.test.js
// Orilla del río en el Central y el Norte del Gran Malecón: muro de concreto que no se pasa caminando (ni buceando) y
// andén entre el muro y la baranda por el que se corre sin chocar con nada.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, isSwimmingAt } from '../shared/mapData.js';
import { SIM_DT, PLAYER_STATE } from '../shared/config.js';
import { stepPlayer, createPlayerKinematicState } from '../shared/physics/playerController.js';
import { findVaultableObstacle } from '../shared/physics/vault.js';
import { UNIFIED_SEGMENTS } from '../shared/map/maleconUnified.js';
import { NORTH_IN_CENTRAL, RIVER_WALL, riverLedgeExit, riverWallCz, riverWallPolyline } from '../shared/map/maleconRiverWall.js';

const S = Math.SQRT1_2;
const at = (cx, cz) => [(cx - cz) * S, (cx + cz) * S];
const corr = (p) => [(p.x + p.z) * S, (-p.x + p.z) * S];
let map;
before(() => {
  map = generateMap(20300, 'malecon_rio');
});

function body(cx, cz, swimming = false) {
  const [x, z] = at(cx, cz);
  return createPlayerKinematicState({ x, y: swimming ? map.waterLevel - 1.36 : 0.24, z, state: PLAYER_STATE.GROUND, isSwimming: swimming, onGround: true });
}
/** Un paso empujando hacia (dcx, dcz) del corredor. */
function push(s, dcx, dcz) {
  const [x, z] = at(dcx, dcz);
  const n = Math.hypot(x, z) || 1;
  stepPlayer(s, { moveX: x / n, moveZ: z / n, yaw: Math.atan2(x, z), pitch: 0, buttons: 0 }, SIM_DT, map);
}

test('la línea del muro usa las mismas distancias entre sectores que el mapa unido y no salta en las uniones', () => {
  const [c, n] = ['central', 'north'].map((k) => UNIFIED_SEGMENTS.find((s) => s.key === k));
  assert.ok(Math.abs(n.shift[0] - c.shift[0] - NORTH_IN_CENTRAL.dcx) < 1e-9);
  assert.ok(Math.abs(n.shift[1] - c.shift[1] - NORTH_IN_CENTRAL.dcz) < 1e-9);
  assert.equal(riverWallCz('south', 0), null, 'la Zona Sur tiene sus propios muros');
  for (const g of [-426, -76]) assert.ok(Math.abs(map.getRiverEdgeCz(g - 0.1) - map.getRiverEdgeCz(g + 0.1)) < 0.5, `unión ${g}`);
});

test('el muro no se pasa caminando y por fuera de él hay agua', () => {
  for (let cx = -690; cx < -85; cx += 6) {
    const edge = map.getRiverEdgeCz(cx);
    const s = body(cx, edge + 1);
    for (let i = 0; i < 1.5 / SIM_DT; i++) push(s, 0, -1);
    assert.ok(!s.isSwimming && s.y > 0, `cx ${cx}: el muro lo detiene`);
    const [x, z] = at(cx, edge - 0.6);
    assert.ok(isSwimmingAt(map, x, map.waterLevel - 1.36, z), `cx ${cx}: agua al otro lado`);
  }
});

test('por el andén junto al río se corre de punta a punta, en los dos sentidos, sin frenarse', () => {
  const line = [];
  for (const seg of UNIFIED_SEGMENTS.filter((s) => s.key !== 'south')) {
    const to = seg.key === 'north' ? seg.window[1] - 5 : seg.window[1];
    for (const [cx, cz] of riverWallPolyline(seg.key, seg.window[0], to)) line.push([cx + seg.shift[0], cz + seg.shift[1]]);
  }
  // Por el medio del andén
  const path = [];
  for (let i = 1; i + 1 < line.length; i++) {
    const [a, b] = [line[i - 1], line[i + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    path.push([line[i][0] - ((b[1] - a[1]) / l) * (RIVER_WALL.ledge * 0.55), line[i][1] + ((b[0] - a[0]) / l) * (RIVER_WALL.ledge * 0.55)]);
  }
  for (const way of [path, [...path].reverse()]) {
    const s = body(way[1][0], way[1][1]);
    let k = 2;
    let t = 0;
    while (k < way.length && t < 200) {
      const [cx, cz] = corr(s);
      const dx = way[k][0] - cx;
      const dz = way[k][1] - cz;
      if (Math.hypot(dx, dz) < 0.25 || (way[k][0] - way[k - 1][0]) * dx + (way[k][1] - way[k - 1][1]) * dz < 0) {
        k++;
        continue;
      }
      const [px, pz] = [s.x, s.z];
      push(s, dx, dz);
      t += SIM_DT;
      if (t > 1) assert.ok(Math.hypot(s.x - px, s.z - pz) / SIM_DT > 2.5, `frenado en cx ${cx.toFixed(1)}, cz ${cz.toFixed(1)}`);
    }
    assert.equal(k, way.length, 'llega a la otra punta');
    assert.ok(!s.isSwimming && s.y > 0);
  }
});

test('del río se sale trepando el muro, y del andén al paseo saltando la baranda (los bots, con riverLedgeExit)', () => {
  for (let cx = -690; cx < -85; cx += 15) {
    const s = body(cx, map.getRiverEdgeCz(cx) - 4, true);
    for (let i = 0; i < 6 / SIM_DT && (s.isSwimming || s.isVaulting); i++) push(s, 0, 1);
    assert.ok(!s.isSwimming && s.y > 0.2, `cx ${cx}: sale del río`);
    const inside = riverLedgeExit(map, s.x, s.z);
    assert.ok(inside, `cx ${cx}: queda en el andén`);
    assert.equal(riverLedgeExit(map, inside.x, inside.z), null, 'el punto de salida ya es el paseo');
    assert.ok(findVaultableObstacle(map, s.x, s.y, s.z, Math.atan2(inside.x - s.x, inside.z - s.z)), `cx ${cx}: la baranda se salta`);
  }
});
