// Castillo San Felipe (shared/map/scenarios/castillo.js): todo el castillo es terreno, así que lo que importa es que
// a cada sitio donde aparece alguien o algo se pueda llegar caminando desde la calle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOVEMENT_CONFIG } from '../shared/config.js';
import { generateMap } from '../shared/mapData.js';
import { CASTILLO_H, CASTILLO_HALF, CASTILLO_TIERS, CASTILLO_Y, castilloProps, castilloTerrainAt, inRing } from '../shared/map/scenarios/castillo.js';

const map = generateMap(7, 'castillo_san_felipe');
const S = 0.5;
const W = Math.round((CASTILLO_HALF.x * 2) / S) + 1;
const H = Math.round((CASTILLO_HALF.z * 2) / S) + 1;
const cell = (x, z) => Math.round((z + CASTILLO_HALF.z) / S) * W + Math.round((x + CASTILLO_HALF.x) / S);

/** Nudos a los que se llega a pie desde la calle, con el escalón y la pendiente del jugador. */
function reachable() {
  const h = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) h[j * W + i] = map.getTerrainHeightAt(-CASTILLO_HALF.x + i * S, -CASTILLO_HALF.z + j * S);
  const seen = new Uint8Array(W * H);
  const queue = [0];
  seen[0] = 1;
  while (queue.length) {
    const k = queue.pop();
    const i = k % W, j = (k - i) / W;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const q = b * W + a;
      const rise = h[q] - h[k];
      if (!seen[q] && (rise <= MOVEMENT_CONFIG.maxStepHeight || rise / S <= MOVEMENT_CONFIG.maxWalkableSlope)) { seen[q] = 1; queue.push(q); }
    }
  }
  return seen;
}
const seen = reachable();

test('a todas las plataformas se sube caminando desde la calle', () => {
  assert.equal(map.getTerrainHeightAt(-CASTILLO_HALF.x, -CASTILLO_HALF.z), CASTILLO_Y, 'la esquina es calle');
  for (const tier of CASTILLO_TIERS) {
    if (tier.key === 'block') continue; // la plataforma pequeña del sur es solo cobertura
    let found = false;
    for (let j = 0; j < H && !found; j += 2) {
      for (let i = 0; i < W && !found; i += 2) {
        const x = -CASTILLO_HALF.x + i * S, z = -CASTILLO_HALF.z + j * S;
        found = seen[j * W + i] === 1 && inRing(x, -z, tier.ring) && Math.abs(castilloTerrainAt(x, z) - CASTILLO_Y - tier.top) < 0.01;
      }
    }
    assert.ok(found, `no se llega a la plataforma ${tier.key}`);
  }
  assert.ok(CASTILLO_H.bonete > CASTILLO_H.purple && CASTILLO_H.purple > CASTILLO_H.t1);
});

test('los puntos de aparición, los puestos de las bases y el botín quedan donde se puede llegar', () => {
  assert.ok(map.spawnPoints.length >= 20);
  for (const p of map.spawnPoints) assert.equal(seen[cell(p.x, p.z)], 1, `aparición aislada en ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
  for (const team of ['A', 'B']) {
    assert.equal(map.teamSlots[team].length, 20, `puestos del bando ${team}`);
    for (const p of map.teamSlots[team]) assert.equal(seen[cell(p.x, p.z)], 1, `puesto aislado del bando ${team}`);
  }
  assert.ok(map.lootSpawns.length > 50);
  for (const l of map.lootSpawns) {
    assert.equal(seen[cell(l.x, l.z)], 1, `botín aislado en ${l.x.toFixed(1)}, ${l.z.toFixed(1)}`);
    assert.ok(Math.abs(l.y - map.getTerrainHeightAt(l.x, l.z)) < 0.01);
  }
});

test('los objetos chocan y están sobre su piso', () => {
  const props = castilloProps();
  for (const kind of ['garita', 'canon', 'muro', 'cajas', 'barriles', 'palma', 'platano', 'mata', 'casa', 'asta', 'monumento']) assert.ok(props.some((p) => p.kind === kind), kind);
  for (const p of props.filter((q) => q.kind === 'muro' || q.kind === 'canon' || q.kind === 'barriles')) {
    const near = map.colliders.queryNear(p.x, -p.n, 1.2);
    assert.ok(near.some((c) => c.meta?.model === p.kind), `${p.kind} sin choque`);
    assert.ok(Math.abs(castilloTerrainAt(p.x, -p.n) - CASTILLO_Y - p.h) < 0.05, `${p.kind} fuera de su piso`);
  }
});

test('la semilla solo cambia el botín', () => {
  const other = generateMap(8, 'castillo_san_felipe');
  assert.deepEqual(other.spawnPoints, map.spawnPoints);
  assert.notDeepEqual(other.lootSpawns.map((l) => [l.x, l.z]), map.lootSpawns.map((l) => [l.x, l.z]));
});

// Disparos y bots no usan la rejilla del jugador sino la malla fina del castillo (map.collisionMesh)
test('los disparos chocan con los pretiles y los pisos, no con la rejilla de 2 m', async () => {
  const { initPhysicsEngine, attachPhysicsWorld, disposePhysicsWorld } = await import('../shared/mapData.js');
  const { parapetPieces } = await import('../shared/map/scenarios/castillo.js');
  const fs = await import('node:fs/promises');
  await initPhysicsEngine({ loadAsset: (rel) => fs.readFile(new URL(`../client/assets/models/${rel}`, import.meta.url)) });
  const m = generateMap(7, 'castillo_san_felipe');
  attachPhysicsWorld(m);
  try {
    // desde debajo del techo invisible del mapa
    const down = (x, z) => 55 - m.physics.raycast(x, 55, z, 0, -1, 0, 200).t;
    const merlon = parapetPieces(CASTILLO_TIERS[0]).merlons[3];
    const spots = [[13, 75], [-36, 62], [-110, 150], [10, 46]];
    for (const [x, z] of spots) assert.ok(Math.abs(down(x, z) - m.getTerrainHeightAt(x, z)) < 0.35, `rayo y suelo no coinciden en ${x}, ${z}`);
    // sobre el pretil (1 m de ancho en una rejilla de 50 cm): el punto más alto a su alrededor llega arriba
    let top = 0;
    for (const dx of [-0.4, 0, 0.4]) for (const dz of [-0.4, 0, 0.4]) top = Math.max(top, down(merlon.x + dx, -merlon.n + dz));
    assert.ok(top > CASTILLO_Y + CASTILLO_H.t1 + 1.2, 'el pretil no para la bala');
  } finally {
    disposePhysicsWorld(m);
  }
});

test('la malla de los bots llega de la calle a cada plataforma', async () => {
  const { init, NavMeshQuery } = await import('@recast-navigation/core');
  const { generateTiledNavMesh } = await import('@recast-navigation/generators');
  const { buildNavGeometry, buildNavConfig, navAgentFor } = await import('../server/nav/navGeometry.js');
  const { computeNavPath } = await import('../server/nav/navService.js');
  await init();
  const geo = buildNavGeometry(map);
  const result = generateTiledNavMesh(geo.positions, geo.indices, buildNavConfig(navAgentFor(map)));
  assert.ok(result.success, result.error);
  const nav = { navMesh: result.navMesh, query: new NavMeshQuery(result.navMesh) };
  const at = (x, n) => ({ x, y: map.getTerrainHeightAt(x, -n), z: -n });
  const from = at(-104, -56);
  // extremo norte, plataforma intermedia, batería del norte, plataforma alta, cima y baluarte del este
  for (const [name, x, n] of [['norte', 10, 100], ['intermedia', -23, -85], ['batería norte', -15, 20], ['alta', 10, -46], ['cima', 13, -75], ['este', 84, -8]]) {
    const to = at(x, n);
    const p = computeNavPath(nav, from, to);
    const end = p?.[p.length - 1];
    assert.ok(end && Math.hypot(end.x - to.x, end.z - to.z) < 2 && Math.abs(end.y - to.y) < 1.5, `los bots no llegan a ${name}`);
  }
  nav.query.destroy();
  nav.navMesh.destroy();
});

test('cada trozo del modelo es una pieza del mapa y los suelos no dan sombra', async () => {
  const fs = await import('node:fs');
  const glb = fs.readFileSync(new URL('../client/assets/models/scenarios/castillo_san_felipe/castillo_san_felipe.glb', import.meta.url));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const holders = json.scenes[0].nodes.map((i) => json.nodes[i].name).sort();
  const pieces = map.scenarioPieces.map((p) => p.model).sort();
  assert.deepEqual(holders, pieces, 'vuelve a correr npm run castillo');
  for (const p of map.scenarioPieces) assert.equal(p.y, CASTILLO_Y);
  const names = json.materials.map((m) => m.name);
  for (const ground of ['castillo_piso_sinsombra', 'castillo_cesped_sinsombra', 'castillo_calle_sinsombra']) assert.ok(names.includes(ground), ground);
  assert.ok(glb.length < 3 * 1024 * 1024, 'el modelo pesa más de 3 MB');
});
