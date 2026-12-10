// Repetición al morir: la grabadora guarda lo dibujado de cada jugador (acotado en tiempo y ritmo), interpola entre
// fotogramas y la línea de tiempo frena en cámara lenta alrededor de la muerte
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReplayRecorder, killcamTimeline, REPLAY_HISTORY_S, REPLAY_HZ } from '../client/js/player/replayRecorder.js';

test('graba a ritmo acotado e interpola posición y giro', () => {
  const r = createReplayRecorder();
  r.record('a', 0, { x: 0, z: 0, yaw: 3.0, mode: 'walk' }, { name: 'A' });
  r.record('a', 5, { x: 99 }); // demasiado pronto: se ignora
  r.record('a', 100, { x: 10, z: 2, yaw: -3.0, mode: 'sprint' });
  assert.deepEqual(r.range('a'), [0, 100]);
  assert.equal(r.info('a').name, 'A');
  const f = r.makeFrame();
  assert.ok(r.sample('a', 50, f));
  assert.equal(f.x, 5);
  assert.equal(f.z, 1);
  assert.equal(f.mode, 'walk'); // lo discreto, del anterior
  assert.ok(Math.abs(Math.abs(f.yaw) - Math.PI) < 0.01); // gira por el camino corto
  r.sample('a', 500, f);
  assert.equal(f.x, 10); // después del último, se queda ahí
  assert.equal(r.sample('nadie', 0, f), false);
});

test('el anillo guarda solo los últimos segundos', () => {
  const r = createReplayRecorder();
  const step = 1000 / REPLAY_HZ;
  for (let i = 0; i < REPLAY_HZ * 20; i++) r.record('a', i * step, { x: i });
  const [first, last] = r.range('a');
  assert.ok(last - first <= (REPLAY_HISTORY_S + 0.3) * 1000);
  assert.ok(last - first >= REPLAY_HISTORY_S * 1000 - step);
});

test('a pocos FPS el historial también se corta por tiempo', () => {
  const r = createReplayRecorder();
  for (let i = 0; i < 100; i++) r.record('a', i * 1000, { x: i });
  const [first, last] = r.range('a');
  assert.ok(last - first <= REPLAY_HISTORY_S * 1000);
});

test('no interpola un teletransporte', () => {
  const r = createReplayRecorder();
  r.record('a', 0, { x: 0 });
  r.record('a', 100, { x: 300 });
  const f = r.makeFrame();
  r.sample('a', 60, f);
  assert.equal(f.x, 0);
});

test('disparos por tramo y olvido', () => {
  const r = createReplayRecorder();
  r.recordShot(100, { shooterId: 'k', weapon: 'ak' });
  r.recordShot(200, { shooterId: 'k', weapon: 'ak' });
  assert.equal(r.shotsBetween(100, 300).length, 1);
  assert.equal(r.shotsBetween(0, 300).length, 2);
  r.record('a', 0, {});
  r.forget('a');
  assert.equal(r.range('a'), null);
});

test('línea de tiempo: normal, frenada, cámara lenta y remate', () => {
  const tl = killcamTimeline(10000, 0);
  assert.equal(tl.start, 10000 - 2600);
  assert.equal(tl.speedAt(tl.start), 1);
  assert.equal(tl.phaseAt(tl.start), 'lead');
  assert.equal(tl.phaseAt(10000), 'slow');
  assert.ok(tl.speedAt(10000) < 0.3);
  assert.equal(tl.phaseAt(tl.end - 1), 'tail');
  assert.ok(tl.end > 10000);
  // Con poca grabación empieza donde empieza la grabación
  assert.equal(killcamTimeline(10000, 9000).start, 9000);
  // Dura unos segundos reales
  let rt = tl.start, real = 0;
  while (rt < tl.end) { rt += 16 * tl.speedAt(rt); real += 16; }
  assert.ok(real > 4000 && real < 8000, `dura ${real} ms`);
});

test('vehículos: alabeo, dirección y rotor se interpolan; vehículo y asiento del jugador se conservan', () => {
  const r = createReplayRecorder();
  r.record('veh:1', 0, { x: 0, roll: 0, steer: -0.4, rotor: 0 }, { vehicleType: 'moto', vehicleId: '1' });
  r.record('veh:1', 100, { x: 4, roll: 0.2, steer: 0.4, rotor: 1 });
  r.record('p', 0, { veh: '1', seat: 0 });
  const f = r.makeFrame();
  r.sample('veh:1', 50, f);
  assert.equal(f.x, 2);
  assert.ok(Math.abs(f.roll - 0.1) < 1e-9);
  assert.ok(Math.abs(f.steer) < 1e-9);
  assert.equal(f.rotor, 0.5);
  r.sample('p', 0, f);
  assert.equal(f.veh, '1');
  assert.equal(f.seat, 0);
  assert.deepEqual(r.idsWithPrefix('veh:'), ['veh:1']);
});

test('sucesos por tramo y limpieza de pistas viejas', () => {
  const r = createReplayRecorder();
  r.recordEvent(100, { kind: 'explosion', data: { x: 1 } });
  assert.equal(r.eventsBetween(0, 200)[0].data.x, 1);
  assert.equal(r.eventsBetween(100, 200).length, 0);
  r.record('prj:1', 0, { x: 0 });
  r.record('a', 20000, { x: 0 });
  r.prune(20000);
  assert.equal(r.range('prj:1'), null);
  assert.ok(r.range('a'));
});
