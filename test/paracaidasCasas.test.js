// test/paracaidasCasas.test.js
// Bajar en paracaídas dirigido contra una casa destructible no deja al jugador dentro de una pared. Antes, la baranda
// del corredor o el alero (que el choque horizontal deja pasar como escalón) quedaban dentro del cuerpo al bajar, y
// el choque lo sacaba por la cara más cercana: hasta 2 m hacia adentro, dentro del muro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAP_SEED,
  SIM_DT,
  PLAYER_RADIUS,
  PLAYER_STATE,
  generateCocoraMap,
  createPlayerKinematicState,
  stepPlayer
} from '../shared/mapData.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);

/** Cajas macizas que atraviesan el torso (a 1 m de los pies) cerca del centro del cuerpo. */
function torsoInsideWall(st) {
  const y = st.y + 1.0;
  return map.colliders.queryNear(st.x, st.z, 1).filter((c) => {
    if (c.enabled === false || c.type !== 'box' || c.walkableTop || c.minY >= y || c.maxY <= y) return false;
    const dx = st.x - Math.max(c.minX, Math.min(c.maxX, st.x));
    const dz = st.z - Math.max(c.minZ, Math.min(c.maxZ, st.z));
    return Math.hypot(dx, dz) < PLAYER_RADIUS * 0.6;
  });
}

/** Baja desde 30 m sobre la casa, a `dist` m de ella, empujando hacia su centro (con un desvío de `jitter` rad). */
function dropTowards(house, ang, dist, jitter, state) {
  const dx = -Math.cos(ang + jitter);
  const dz = -Math.sin(ang + jitter);
  const st = createPlayerKinematicState({
    x: house.x + Math.cos(ang) * dist, y: house.y + 30, z: house.z + Math.sin(ang) * dist, onGround: false, state
  });
  const input = { moveX: dx, moveZ: dz, yaw: Math.atan2(dx, dz), pitch: 0, buttons: 0 };
  for (let n = 0; st.state !== PLAYER_STATE.GROUND && n < 3000; n++) stepPlayer(st, input, SIM_DT, map);
  return st;
}

for (const key of ['finca_destructible', 'finca_modular_v1', 'finca_modular_v2', 'choza_destructible', 'finca_destructible_v2']) {
  test(`paracaídas: dirigido contra ${key} no aterriza dentro de un muro`, () => {
    const house = map.destructibleHouses.find((h) => h.key === key);
    assert.ok(house, `falta ${key} en el mapa`);
    let near = 0;
    const bad = [];
    for (let a = 0; a < 72; a++) {
      const ang = (a / 72) * Math.PI * 2;
      for (const dist of [50, 65]) {
        for (const state of [PLAYER_STATE.PARACHUTING, PLAYER_STATE.SKYDIVING]) {
          const st = dropTowards(house, ang, dist, 0, state);
          assert.equal(st.state, PLAYER_STATE.GROUND);
          if (Math.hypot(st.x - house.x, st.z - house.z) > 14) continue;
          near++;
          if (torsoInsideWall(st).length) bad.push(`${state} ${a * 5}° ${dist} m: pies en (${st.x.toFixed(2)}, ${st.y.toFixed(2)}, ${st.z.toFixed(2)})`);
        }
      }
    }
    assert.ok(near > 40, `pocos aterrizajes junto a la casa (${near})`);
    assert.deepEqual(bad, []);
  });
}
