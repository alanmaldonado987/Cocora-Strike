// Proxy de colisión de las edificaciones de época: datos al día con los GLB y movimiento contra su forma real
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {
  DEFAULT_MAP_SEED,
  SIM_DT,
  PLAYER_RADIUS,
  PLAYER_HEIGHT,
  PLAYER_INPUT_BUTTONS,
  generateCocoraMap,
  createPlayerKinematicState,
  stepPlayer,
  hasCapsuleClearance
} from '../shared/mapData.js';
import { ERA_PROXY_PARTS, ERA_STRUCTURE_MODELS, eraStructureSize } from '../shared/map/eraStructures.js';
import { ERA_COLLISION_PROXY } from '../shared/map/eraCollisionProxy.data.js';
import { PUENTES_3D } from '../shared/map/puentes3d.data.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);
const SPRINT = PLAYER_INPUT_BUTTONS.SPRINT;

test('eraCollisionProxy: los datos coinciden con los GLB actuales (si no: npm run build:collision)', () => {
  for (const key of Object.keys(ERA_STRUCTURE_MODELS)) {
    const bytes = fs.readFileSync(new URL(`../client/assets/models/structures/${key}.glb`, import.meta.url));
    const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const model = ERA_COLLISION_PROXY.models[key];
    assert.ok(model, `${key} sin proxy`);
    assert.equal(model.glb, hash, `${key}: el GLB cambió, regenerar el proxy`);
  }
});

test('eraCollisionProxy: cada proxy ocupa la caja del modelo (lado mayor = size)', () => {
  const { cell, yStep } = ERA_COLLISION_PROXY;
  for (const [key, { boxes }] of Object.entries(ERA_COLLISION_PROXY.models)) {
    if (key in ERA_PROXY_PARTS) continue; // proxy de solo algunas piezas (árbol de Navidad: escaleras y plataformas)
    let minX = Infinity, maxX = -Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < boxes.length; i += 6) {
      minX = Math.min(minX, boxes[i] * cell);
      maxX = Math.max(maxX, (boxes[i + 1] + 1) * cell);
      maxY = Math.max(maxY, (boxes[i + 3] + 1) * yStep);
      minZ = Math.min(minZ, boxes[i + 4] * cell);
      maxZ = Math.max(maxZ, (boxes[i + 5] + 1) * cell);
    }
    const { w, h, d } = eraStructureSize(key);
    const tol = cell * 2 + 0.02 * Math.max(w, h, d);
    assert.ok(Math.abs(maxX - minX - w) < tol && Math.abs(maxZ - minZ - d) < tol && Math.abs(maxY - h) < tol + yStep,
      `${key}: proxy ${(maxX - minX).toFixed(2)}x${maxY.toFixed(2)}x${(maxZ - minZ).toFixed(2)} vs ${w}x${h}x${d}`);
  }
});

test('eraCollisionProxy: cada edificación del mapa tiene sus cajas de proxy (no una caja maciza)', () => {
  const byEra = new Map();
  for (const c of map.colliders.allColliders) {
    if (c.tag !== 'era_structure') continue;
    byEra.set(c.meta.era, (byEra.get(c.meta.era) || 0) + 1);
  }
  assert.equal(byEra.size, map.eraStructures.length);
  for (const [i, n] of byEra) assert.ok(n > 10, `${map.eraStructures[i].key}: ${n} cajas`);
});

/** Camina hacia (tx, tz) durante `seconds` (moveX/moveZ: dirección en coordenadas del mundo). */
function walkToward(m, start, tx, tz, seconds, buttons = 0) {
  const st = createPlayerKinematicState({ ...start, onGround: true, state: 'ground' });
  let inside = 0;
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    const dx = tx - st.x;
    const dz = tz - st.z;
    const len = Math.hypot(dx, dz) || 1;
    stepPlayer(st, { moveX: dx / len, moveZ: dz / len, yaw: Math.atan2(dx, dz), pitch: 0, buttons }, SIM_DT, m);
    if (st.onGround && !hasCapsuleClearance(m, st.x, st.y + 0.4, st.z, PLAYER_RADIUS * 0.8, PLAYER_HEIGHT - 0.5)) inside++;
  }
  return { st, inside };
}

function startAround(e, angle, dist) {
  const x = e.x + Math.sin(angle) * dist;
  const z = e.z + Math.cos(angle) * dist;
  return { x, y: map.getFloorBelowY(x, e.y + 3, z), z };
}

test('eraCollisionProxy: corriendo contra cada edificación desde 12 lados no se la atraviesa ni se queda dentro', () => {
  let runs = 0;
  for (const e of map.eraStructures) {
    // Los puentes se cruzan a propósito (de un extremo al otro): su recorrido lo prueba test/mapaColisiones.test.js
    if (PUENTES_3D[e.key]) continue;
    for (let k = 0; k < 12; k++) {
      const start = startAround(e, (k / 12) * Math.PI * 2, Math.max(e.w, e.d) * 0.5 + 3);
      if (Math.abs(start.y - e.y) > 1.5) continue; // ladera: no es un recorrido limpio
      const { st, inside } = walkToward(map, start, e.x, e.z, 3, SPRINT);
      const side = (st.x - e.x) * (start.x - e.x) + (st.z - e.z) * (start.z - e.z);
      // Atravesarla sin subir (por una puerta abierta en los dos lados) sería válido; subir por encima también.
      // Lo que no puede pasar es acabar del otro lado a nivel del suelo cruzando cajas, ni quedar dentro de ellas.
      if (side < -0.5) assert.ok(st.y > e.y + 0.3, `${e.key} lado ${k}: atravesó a nivel del suelo`);
      assert.ok(inside <= 3, `${e.key} lado ${k}: ${inside} pasos dentro de las cajas`);
      runs++;
    }
  }
  assert.ok(runs > 100, `recorridos: ${runs}`);
});

test('eraCollisionProxy: la forma real deja llegar más adentro que la caja maciza de antes', () => {
  let deeper = 0;
  for (const e of map.eraStructures) {
    const halfX = (Math.round(e.rotY / (Math.PI / 2)) % 2 === 0 ? e.w : e.d) / 2;
    const halfZ = (Math.round(e.rotY / (Math.PI / 2)) % 2 === 0 ? e.d : e.w) / 2;
    for (let k = 0; k < 12; k++) {
      const start = startAround(e, (k / 12) * Math.PI * 2, Math.max(e.w, e.d) * 0.5 + 3);
      if (Math.abs(start.y - e.y) > 1.5) continue;
      const { st } = walkToward(map, start, e.x, e.z, 3);
      if (Math.abs(st.x - e.x) < halfX - 0.3 && Math.abs(st.z - e.z) < halfZ - 0.3) deeper++;
    }
  }
  assert.ok(deeper > 0, 'ningún recorrido entró en la caja vieja: el proxy se comporta como caja maciza');
});
