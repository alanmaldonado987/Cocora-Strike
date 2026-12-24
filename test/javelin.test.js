// test/javelin.test.js
// Javelin: no dispara sin blanco fijado (ni demasiado cerca, ni sin línea de visión); con blanco, el misil sube y
// cae desde arriba sobre el punto, y si se fijó a un jugador lo persigue.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';
import { hasLineOfSight, DEFAULT_MAP_SEED } from '../shared/mapData.js';

function room() {
  const events = [];
  const io = { emit(ev, d) { events.push([ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'a', emit() {} }, 'Ana');
  r.addHumanPlayer({ id: 'b', emit() {} }, 'Beto');
  // Siempre el mismo mapa: con la semilla al azar, en alguno (202609) el claro elegido deja un árbol en el camino del misil
  r.nextSeed = DEFAULT_MAP_SEED;
  r.startGame({});
  const a = r.players.get('a');
  const b = r.players.get('b');
  // Un claro con línea de visión a 60 m (el mapa tiene relieve, árboles y casas)
  let spot = null;
  for (let x = -200; x <= 200 && !spot; x += 40) {
    for (let z = -200; z <= 200 && !spot; z += 40) {
      const y = r.map.getFloorBelowY(x, 400, z);
      const y2 = r.map.getFloorBelowY(x, 400, z + 60);
      if (r.map.isInWater(x, y + 0.5, z)) continue;
      // Línea de visión y también el arco del misil despejado (sin palmas ni árboles en medio)
      const apex = { x, y: Math.max(y, y2) + 36, z: z + 21 };
      if (
        hasLineOfSight(r.map, { x, y: y + 1.6, z }, { x, y: y2 + 1.2, z: z + 60 }, 0.05) &&
        hasLineOfSight(r.map, { x, y: y + 1.6, z }, apex, 0.05) &&
        hasLineOfSight(r.map, apex, { x, y: y2 + 1.2, z: z + 60 }, 0.05)
      ) {
        spot = { x, z, y, y2 };
      }
    }
  }
  assert.ok(spot, 'hay un claro para probar');
  Object.assign(a, { state: 'ground', x: spot.x, y: spot.y, z: spot.z, yaw: 0, hp: 100 });
  Object.assign(b, { state: 'ground', x: spot.x, y: spot.y2, z: spot.z + 60, hp: 100 });
  a.weapons.javelin.unlocked = true;
  a.weapons.javelin.mag = 1;
  a.equipped = 'javelin';
  a.lastShotAt = 0;
  return { r, a, b, events };
}

const eye = (a) => ({ x: a.x, y: a.y + 1.6, z: a.z });

test('javelin: sin blanco fijado no dispara (ni gasta el misil)', () => {
  const { r, a } = room();
  r.handleShoot('a', { origin: eye(a), dir: { x: 0, y: 0, z: 1 } });
  assert.equal(r.projectiles.size, 0);
  assert.equal(a.weapons.javelin.mag, 1);
  // Demasiado cerca
  r.handleShoot('a', { origin: eye(a), dir: { x: 0, y: 0, z: 1 }, target: { x: a.x, y: a.y + 0.5, z: a.z + 5 } });
  assert.equal(r.projectiles.size, 0);
});

test('javelin: fijado a un jugador, sube, cae desde arriba y lo alcanza', () => {
  const { r, a, b, events } = room();
  const tgt = { x: b.x, y: b.y + 1.2, z: b.z };
  r.handleShoot('a', { origin: eye(a), dir: { x: 0, y: 0, z: 1 }, target: tgt, lockId: 'b' });
  assert.equal(r.projectiles.size, 1, 'sale el misil');
  assert.equal(a.weapons.javelin.mag, 0);
  const pr = [...r.projectiles.values()][0];
  assert.equal(pr.lockId, 'b');
  let maxY = -Infinity;
  let now = Date.now();
  // Beto se mueve: el misil lo sigue
  for (let i = 0; i < 400 && r.projectiles.has(pr.id); i++) {
    b.x += 0.05;
    now += 33;
    r.updateExplosives(0.033, now);
    maxY = Math.max(maxY, pr.y);
  }
  assert.ok(!r.projectiles.has(pr.id), 'explotó');
  assert.ok(maxY > Math.max(a.y, b.y) + 20, `ataque desde arriba (cumbre ${maxY.toFixed(1)})`);
  const dmg = events.filter(([ev, d]) => ev === S2C.PLAYER_DAMAGED && d.targetId === 'b');
  assert.ok(dmg.length > 0, 'le hizo daño a Beto');
});

test('javelin: el fijado tarda ~1.4 s con el blanco en el centro y se pierde al soltar la mira', async () => {
  const { createJavelinLock, stepJavelinLock, JAVELIN_LOCK } = await import('../shared/javelinLock.js');
  const st = createJavelinLock();
  const cand = { x: 10, y: 0, z: 50, lockId: null };
  for (let t = 0; t < JAVELIN_LOCK.lockSec - 0.1; t += 0.05) stepJavelinLock(st, 0.05, true, cand);
  assert.equal(st.locked, false);
  for (let i = 0; i < 3; i++) stepJavelinLock(st, 0.05, true, cand);
  assert.equal(st.locked, true);
  for (let i = 0; i < 4; i++) stepJavelinLock(st, 0.05, true, { ...cand, x: cand.x + 1 });
  assert.equal(st.locked, true, 'pequeños temblores no lo pierden');
  assert.equal(st.target.x, 10, 'el punto fijado no sigue a la mira');
  // Mirar a otro sitio más del margen: se pierde
  for (let i = 0; i < 8; i++) stepJavelinLock(st, 0.05, true, { x: 80, y: 0, z: 50, lockId: null });
  assert.equal(st.locked, false);
  stepJavelinLock(st, 0.05, false, cand);
  assert.equal(st.progress, 0);
  assert.equal(st.target, null);
});
