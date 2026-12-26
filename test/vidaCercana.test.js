// La vida y el cargador de un rival solo le llegan a quien lo tiene cerca (S2C.NEAR_STATE): no van en el world_tick, que es
// igual para toda la sala. A quién se le manda qué lo decide la sala (rust/cocora-sala/src/pruebas/cerca.rs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEAR_STATE_RADIUS, PLAYER_HOT_FIELDS, PLAYER_COLD_FIELDS, WorldTickDecoder, WorldTickEncoder } from '../shared/snapshotCodec.js';
import { OVERHEAD_PLATE_MAX_DISTANCE } from '../client/js/player/animLod.js';

test('vida cercana: el radio cubre de sobra la distancia a la que se ve la placa del rival', () => {
  assert.ok(NEAR_STATE_RADIUS >= OVERHEAD_PLATE_MAX_DISTANCE + 10);
});

test('vida cercana: el world_tick no lleva vida, cargador ni chaleco', () => {
  for (const k of ['hp', 'mag', 'armor']) {
    assert.ok(!PLAYER_HOT_FIELDS.includes(k), k);
    assert.ok(!PLAYER_COLD_FIELDS.includes(k), k);
  }
});

test('vida cercana: el cliente junta lo recibido con el tick y deja sin vida a quien no está en la lista', () => {
  const player = (id, shield) => ({ id, name: id, x: 0, y: 20, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, alive: true, state: 'ground', shield });
  // 100 en el tick: «lleva escudo», como nuevo para quien no lo ve de cerca
  const players = { h1: player('h1', 0), h2: player('h2', 100), h3: player('h3', 100) };
  const key = new WorldTickEncoder().encodeKeyframe({ t: 0, players, wildlife: null, plane: null, storm: {}, aliveCount: 3 });
  const dec = new WorldTickDecoder();
  dec.setNear({ h1: [100, 30, 0, 0], h2: [37, 12, 55, 33] });
  const snap = dec.decode(key).players;
  assert.deepEqual([snap.h1.hp, snap.h1.mag], [100, 30]);
  assert.deepEqual([snap.h2.hp, snap.h2.mag, snap.h2.armor, snap.h2.shield], [37, 12, 55, 33], 'de cerca, lo exacto');
  assert.deepEqual([snap.h3.hp, snap.h3.mag, snap.h3.armor], [undefined, undefined, undefined]);
  assert.equal(snap.h3.shield, 100, 'de lejos, solo que lo lleva');
});
