// Árbol de Navidad gigante de la Plaza de Salento ("Modelos 3D/Elementos 3D/Evento Navidad/Arbol"): un solo árbol de
// 100 m, con la plaza despejada, y sus dos escaleras en espiral (peldaños del proxy, ver ERA_PROXY_PARTS) se suben
// caminando desde el piso hasta la plataforma de la copa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MAP_SEED, SIM_DT, createPlayerKinematicState, generateCocoraMap, stepPlayer } from '../shared/mapData.js';
import { ERA_COLLISION_PROXY } from '../shared/map/eraCollisionProxy.data.js';

const map = generateCocoraMap(DEFAULT_MAP_SEED);
const T = map.christmasTree;
const era = map.eraStructures.find((e) => e.key === 'arbol_navidad');

test('árbol de Navidad: uno solo, de 100 m, en la plaza de Salento y con la plaza despejada', () => {
  assert.ok(T && era, 'map.christmasTree');
  assert.ok(Math.abs(T.height - 100) < 0.5, `alto ${T.height}`);
  assert.equal(map.eraStructures.filter((e) => e.key === 'arbol_navidad').length, 1);
  for (const c of map.colliders.queryNear(T.x, T.z, 40)) {
    if (c.meta?.key === 'arbol_navidad') continue;
    const cx = c.x ?? (c.minX + c.maxX) / 2;
    const cz = c.z ?? (c.minZ + c.maxZ) / 2;
    assert.ok(Math.hypot(cx - T.x, cz - T.z) > 37, `${c.tag} dentro de la plaza del árbol`);
  }
  for (const h of map.destructibleHouses) assert.ok(Math.hypot(h.x - T.x, h.z - T.z) > 43, 'casa en la plaza');
});

/** Peldaños del árbol en el mundo, encadenados en escaleras: cada uno sigue al más cercano un poco más alto. */
function stairs() {
  const t = ERA_COLLISION_PROXY.models.arbol_navidad.treads;
  const all = [];
  for (let i = 0; i < t.length; i += 6) all.push({ x: era.x + t[i], z: era.z + t[i + 1], y: era.y + t[i + 5] });
  all.sort((a, b) => a.y - b.y);
  const used = new Set();
  const out = [];
  for (const start of all) {
    if (used.has(start)) continue;
    const chain = [start];
    used.add(start);
    for (;;) {
      const cur = chain[chain.length - 1];
      let best = null;
      for (const s of all) {
        if (used.has(s) || s.y <= cur.y - 0.01 || s.y - cur.y > 0.5) continue;
        const d = Math.hypot(s.x - cur.x, s.z - cur.z);
        if (d < 3.5 && (!best || d < best.d)) best = { s, d };
      }
      if (!best) break;
      used.add(best.s);
      chain.push(best.s);
    }
    if (chain.length > 60) out.push(chain);
  }
  return out;
}

test('árbol de Navidad: las dos escaleras se suben caminando desde el piso hasta la copa', () => {
  const list = stairs();
  assert.equal(list.length, 2, `escaleras encontradas: ${list.map((c) => c.length).join(', ')}`);
  for (const [n, chain] of list.entries()) {
    assert.ok(chain[0].y - T.y < 0.45, `escalera ${n}: el primer peldaño se sube desde el piso`);
    // Se arranca afuera, frente al primer peldaño
    const f = chain[0];
    const dx = f.x - T.x;
    const dz = f.z - T.z;
    const r = Math.hypot(dx, dz);
    const sx = f.x + (dx / r) * 1.5;
    const sz = f.z + (dz / r) * 1.5;
    const st = createPlayerKinematicState({ x: sx, y: map.getGroundHeightAt(sx, sz, T.y + 1), z: sz, onGround: true, state: 'ground' });
    let idx = 0;
    let since = 0;
    for (let i = 0; i < 150 / SIM_DT && idx < chain.length; i++) {
      const p = chain[idx];
      const ddx = p.x - st.x;
      const ddz = p.z - st.z;
      const d = Math.hypot(ddx, ddz);
      if (d < 0.6) {
        idx++;
        since = 0;
        continue;
      }
      assert.ok(++since < 8 / SIM_DT, `escalera ${n}: trabado en el peldaño ${idx}/${chain.length} (y ${(st.y - T.y).toFixed(2)} m)`);
      stepPlayer(st, { moveX: ddx / d, moveZ: ddz / d, yaw: Math.atan2(ddx, ddz), pitch: 0, buttons: 0 }, SIM_DT, map);
    }
    assert.equal(idx, chain.length, `escalera ${n}: no llegó arriba`);
    assert.ok(st.y - T.y > 80, `escalera ${n}: arriba (${(st.y - T.y).toFixed(1)} m)`);
    // Arriba se camina por la plataforma de la copa (es piso, no solo dibujo) hasta cerca del centro
    const deckY = st.y;
    // Por los escalones de llegada (siguen el giro de la escalera) y luego hacia el centro
    const last = chain[chain.length - 1];
    const prev = chain[chain.length - 2];
    const aLast = Math.atan2(last.z - T.z, last.x - T.x);
    const turn = Math.sign(Math.atan2(Math.sin(aLast - Math.atan2(prev.z - T.z, prev.x - T.x)), Math.cos(aLast - Math.atan2(prev.z - T.z, prev.x - T.x))));
    const aIn = aLast + turn * 0.21;
    const goals = [
      { x: T.x + Math.cos(aIn) * 12, z: T.z + Math.sin(aIn) * 12 },
      { x: T.x + Math.cos(aIn) * 4, z: T.z + Math.sin(aIn) * 4 }
    ];
    for (const goal of goals) {
      for (let i = 0; i < 12 / SIM_DT && Math.hypot(goal.x - st.x, goal.z - st.z) > 0.6; i++) {
        const ddx = goal.x - st.x;
        const ddz = goal.z - st.z;
        const d = Math.hypot(ddx, ddz);
        stepPlayer(st, { moveX: ddx / d, moveZ: ddz / d, yaw: Math.atan2(ddx, ddz), pitch: 0, buttons: 0 }, SIM_DT, map);
        assert.ok(st.y > deckY - 1.5, `escalera ${n}: se cayó de la plataforma (y ${(st.y - T.y).toFixed(1)} m)`);
      }
      assert.ok(Math.hypot(goal.x - st.x, goal.z - st.z) < 1.2, `escalera ${n}: no llegó a (${(goal.x - T.x).toFixed(1)}, ${(goal.z - T.z).toFixed(1)}) en la copa`);
    }
    assert.ok(Math.abs(st.y - deckY) < 1.2 && st.onGround, `escalera ${n}: de pie en la plataforma (y ${(st.y - T.y).toFixed(1)} m)`);
  }
});

test('árbol de Navidad: Papá Noel, los regalos y el letrero de la copa no se atraviesan', async () => {
  const fs = await import('node:fs/promises');
  const { readGlbTriangles, normalizeLikeCocoraTemplate, ensureGlbDecoder } = await import('../shared/physics/glbMesh.js');
  const { ERA_STRUCTURE_MODELS } = await import('../shared/map/eraStructures.js');
  await ensureGlbDecoder();
  const bytes = await fs.readFile(new URL('../client/assets/models/structures/arbol_navidad.glb', import.meta.url));
  for (const group of ['Papa_Noel', 'Regalo_1', 'Letrero_Cocora_Strike_2026']) {
    const m = normalizeLikeCocoraTemplate(readGlbTriangles(bytes, (n, g) => g === group), ERA_STRUCTURE_MODELS.arbol_navidad.size);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity;
    for (let i = 0; i < m.positions.length; i += 3) {
      x0 = Math.min(x0, m.positions[i]); x1 = Math.max(x1, m.positions[i]);
      y0 = Math.min(y0, m.positions[i + 1]);
      z0 = Math.min(z0, m.positions[i + 2]); z1 = Math.max(z1, m.positions[i + 2]);
    }
    assert.ok(Number.isFinite(x0), `${group} en el modelo`);
    const cx = era.x + (x0 + x1) / 2;
    const cz = era.z + (z0 + z1) / 2;
    const y = era.y + y0;
    // Algo sólido a la altura del pecho sobre el adorno
    const solid = map.colliders.queryNear(cx, cz, 0.6).some(
      (c) => c.type === 'box' && c.meta?.key === 'arbol_navidad' && !c.walkableTop && c.minY < y + 1.0 && c.maxY > y + 0.6 &&
        c.minX < cx + 0.4 && c.maxX > cx - 0.4 && c.minZ < cz + 0.4 && c.maxZ > cz - 0.4
    ) || map.colliders.queryNear(cx, cz, 0.6).some((c) => c.type === 'box' && c.meta?.key === 'arbol_navidad' && c.minY < y + 1.0 && c.maxY > y + 0.9);
    assert.ok(solid, `${group}: tiene colisión`);
  }
});

test('árbol de Navidad: la plataforma de la copa y su anillo de paseo se pisan enteros (sin huecos)', () => {
  const cv = ERA_COLLISION_PROXY.models.arbol_navidad.carves || [];
  // Las aberturas de escalera (por donde suben las escaleras) son a propósito
  const inStairwell = (x, z) => {
    for (let i = 0; i < cv.length; i += 6) if (x >= cv[i] - 0.3 && x <= cv[i + 1] + 0.3 && z >= cv[i + 4] - 0.3 && z <= cv[i + 5] + 0.3) return true;
    return false;
  };
  let holes = 0;
  let total = 0;
  for (let z = -18; z <= 18; z += 0.5) {
    for (let x = -18; x <= 18; x += 0.5) {
      if (Math.hypot(x, z) > 17.9 || inStairwell(x, z)) continue;
      total++;
      if (map.getFloorBelowY(era.x + x, era.y + 91.3, era.z + z) - era.y < 89.6) holes++;
    }
  }
  assert.ok(total > 3000);
  assert.equal(holes, 0, `huecos en la copa: ${holes} de ${total}`);
});

test('árbol de Navidad: la baranda de la copa no se cruza caminando, corriendo ni agachado (y suena a madera)', async () => {
  const { classifyFootstepSurface } = await import('../shared/footstepSurface.js');
  for (const [label, buttons] of [['caminando', 0], ['corriendo', 2], ['agachado', 4]]) {
    const out = [];
    for (let a = 0; a < 360; a += 10) {
      const dx = Math.cos((a * Math.PI) / 180);
      const dz = Math.sin((a * Math.PI) / 180);
      const x = era.x + dx * 16;
      const z = era.z + dz * 16;
      const y = map.getFloorBelowY(x, era.y + 93, z);
      if (y < era.y + 89.5) continue; // aberturas por donde llegan las escaleras
      const st = createPlayerKinematicState({ x, y, z, onGround: true, state: 'ground' });
      for (let i = 0; i < 3 / SIM_DT; i++) stepPlayer(st, { moveX: dx, moveZ: dz, yaw: Math.atan2(dx, dz), pitch: 0, buttons }, SIM_DT, map);
      if (Math.hypot(st.x - era.x, st.z - era.z) > 18.6) out.push(a);
    }
    assert.deepEqual(out, [], `${label}: cruzó la baranda en ${out.join(', ')}°`);
  }
  const x = era.x + 3;
  const z = era.z - 3;
  assert.equal(classifyFootstepSurface(map, x, map.getFloorBelowY(x, era.y + 92, z), z), 'wood');
});
