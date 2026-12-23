// Sensación en primera persona (client/js/player/gameFeel.js, triggerBuffer.js, audio/ownShotLedger.js y la mezcla
// del disparo en audio/shotMix.js): lógica pura.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createShake, addTrauma, stepShake, legacyShakeToTrauma, addFireTrauma, FIRE_SHAKE_CAP, hitPunch, HIT_PUNCH,
  strafeTiltTarget, STRAFE_TILT, ammoLevel, lowAmmoTickRounds, lowHealthAmount, heartbeatBpm, LOW_HEALTH,
  stepBounce, reloadPulses
} from '../client/js/player/gameFeel.js';
import { bufferedTrigger, clearTriggerBuffer, TRIGGER_BUFFER_MS } from '../client/js/player/triggerBuffer.js';
import { createOwnShotLedger, OWN_SHOT_ECHO_MAX_MS } from '../client/js/audio/ownShotLedger.js';
import { ownShotSends, shotVolumeJitter, SHOT_VOLUME_JITTER_DB, OWN_ROOM_SEND } from '../client/js/audio/shotMix.js';
import { MAG_RELOAD_PHASES, planReload } from '../shared/reloadPlan.js';

const out = () => ({ x: 0, y: 0, roll: 0, pitch: 0, yaw: 0 });

test('el trauma se suma, no pasa de 1 y se apaga solo hasta cero', () => {
  const s = createShake(3);
  addTrauma(s, 0.4);
  addTrauma(s, 0.4);
  assert.ok(Math.abs(s.trauma - 0.8) < 1e-9);
  addTrauma(s, 5);
  assert.equal(s.trauma, 1);
  const o = out();
  for (let i = 0; i < 120; i++) stepShake(s, 1 / 60, 1, o);
  assert.equal(s.trauma, 0);
  assert.deepEqual(o, out());
});

test('la sacudida es suave (sin saltos de un fotograma a otro) y el ajuste en 0 la apaga', () => {
  const s = createShake(1);
  addTrauma(s, 1);
  const a = stepShake(s, 1 / 120, 1, out());
  const b = stepShake(s, 1 / 120, 1, out());
  assert.ok(Math.abs(a.x - b.x) < 0.01, 'el desplazamiento cambia poco entre fotogramas seguidos');
  const off = createShake(1);
  addTrauma(off, 1);
  assert.deepEqual(stepShake(off, 1 / 60, 0, out()), out());
});

test('las llamadas viejas de sacudida dan más trauma cuanto más fuertes y largas', () => {
  assert.ok(legacyShakeToTrauma(0.6, 0.7) > legacyShakeToTrauma(0.14, 0.38));
  assert.ok(legacyShakeToTrauma(0.6, 0.7) <= 1);
  assert.equal(legacyShakeToTrauma(0), 0);
});

test('los disparos seguidos no pasan del tope y apuntando sacuden menos', () => {
  const s = createShake();
  for (let i = 0; i < 30; i++) addFireTrauma(s, 'assault_rifle');
  assert.ok(s.trauma <= FIRE_SHAKE_CAP + 1e-9);
  const hip = createShake();
  const ads = createShake();
  addFireTrauma(hip, 'shotgun', false);
  addFireTrauma(ads, 'shotgun', true);
  assert.ok(ads.trauma < hip.trauma);
  const fists = createShake();
  addFireTrauma(fists, 'fists');
  assert.equal(fists.trauma, 0);
});

test('golpe recibido: ladea al lado contrario al tirador, crece con el daño y tiene tope', () => {
  assert.ok(hitPunch(30, 1).roll > 0);
  assert.ok(hitPunch(30, -1).roll < 0);
  assert.ok(Math.abs(hitPunch(60, 1).roll) > Math.abs(hitPunch(10, 1).roll));
  assert.ok(Math.abs(hitPunch(500, 1).roll) <= HIT_PUNCH.maxRoll + 1e-9);
  assert.ok(hitPunch(500, 1).trauma <= HIT_PUNCH.maxTrauma + 1e-9);
});

test('moverse a la derecha ladea la vista a la derecha (rotateZ negativo), con tope', () => {
  assert.ok(strafeTiltTarget(4.5, 4.5) < 0);
  assert.ok(strafeTiltTarget(-4.5, 4.5) > 0);
  assert.equal(strafeTiltTarget(0, 4.5), -0);
  assert.ok(Math.abs(strafeTiltTarget(100, 4.5)) <= STRAFE_TILT.cameraRad * 1.2 + 1e-9);
});

test('nivel del cargador: ámbar desde la mitad, rojo (aviso de recarga) con el 30 % o menos, vacío en 0', () => {
  assert.equal(ammoLevel(30, 30), 'ok');
  assert.equal(ammoLevel(16, 30), 'ok');
  assert.equal(ammoLevel(15, 30), 'low');
  assert.equal(ammoLevel(10, 30), 'low');
  assert.equal(ammoLevel(9, 30), 'critical');
  assert.equal(ammoLevel(0, 30), 'empty');
  assert.equal(ammoLevel(3, 7), 'low');
  assert.equal(ammoLevel(2, 7), 'critical');
  // Recortada (2 cartuchos): llena no avisa, con uno tampoco; solo vacía
  assert.equal(ammoLevel(2, 2), 'ok');
  assert.equal(ammoLevel(1, 2), 'low');
  assert.equal(ammoLevel(0, 2), 'empty');
  // Lanzacohetes (1): sin aviso con el cohete puesto
  assert.equal(ammoLevel(1, 1), 'ok');
  assert.equal(ammoLevel(5, 0), 'ok');
  assert.equal(lowAmmoTickRounds(30), 4);
  assert.equal(lowAmmoTickRounds(8), 3);
  assert.equal(lowAmmoTickRounds(1), 0);
});

test('poca vida: nada por encima del umbral; latido más rápido cuanto menos vida', () => {
  assert.equal(lowHealthAmount(80, 100), 0);
  assert.equal(lowHealthAmount(0, 100), 0);
  assert.ok(lowHealthAmount(10, 100) > lowHealthAmount(25, 100));
  assert.ok(heartbeatBpm(1) > heartbeatBpm(0));
  assert.equal(heartbeatBpm(0), LOW_HEALTH.bpmMin);
});

test('el retroceso del arma vuelve a cero pasándose un poco (rebote) y se queda quieto', () => {
  const s = { x: 0.1, v: 0 };
  let min = s.x;
  for (let i = 0; i < 120; i++) {
    stepBounce(s, 1 / 60, 17);
    min = Math.min(min, s.x);
  }
  assert.ok(min < 0, 'se pasa del centro');
  assert.ok(min > -0.03, 'el rebote es corto');
  assert.equal(s.x, 0);
});

test('pulsos de la recarga: cargador (y cerrojo en vacío), cada cartucho y el bombeo', () => {
  const tac = reloadPulses({ kind: 'tactical' }, MAG_RELOAD_PHASES.tactical);
  assert.equal(tac.length, 1);
  assert.equal(tac[0].at, MAG_RELOAD_PHASES.tactical.magIn);
  const empty = reloadPulses({ kind: 'empty' }, MAG_RELOAD_PHASES.empty);
  assert.equal(empty.length, 2);
  const shells = planReload('shotgun', 0, 3);
  const sp = reloadPulses(shells, MAG_RELOAD_PHASES.legacy);
  assert.equal(sp.length, 4);
  for (let i = 1; i < sp.length; i++) assert.ok(sp[i].at >= sp[i - 1].at);
  assert.deepEqual(reloadPulses(null, MAG_RELOAD_PHASES.legacy), []);
});

test('clic guardado: dentro de la ventana sale después; fuera de ella se pierde', () => {
  const buf = { until: 0 };
  // Faltan 80 ms para que el arma esté lista: el clic se guarda
  assert.equal(bufferedTrigger(buf, 1000, true, 0.08), true);
  assert.equal(bufferedTrigger(buf, 1050, false, 0.03), true);
  clearTriggerBuffer(buf);
  assert.equal(bufferedTrigger(buf, 1060, false, 0), false);
  // Faltan 300 ms: demasiado pronto, no se guarda
  const early = { until: 0 };
  bufferedTrigger(early, 2000, true, 0.3);
  assert.equal(bufferedTrigger(early, 2050, false, 0.25), false);
  // Caduca sola
  const old = { until: 0 };
  bufferedTrigger(old, 3000, true, 0.05);
  assert.equal(bufferedTrigger(old, 3000 + TRIGGER_BUFFER_MS + 1, false, 0), false);
});

test('el eco del servidor no repite el disparo propio que ya sonó; uno rechazado caduca', () => {
  const l = createOwnShotLedger();
  l.note('rifle', 0);
  l.note('rifle', 10);
  assert.equal(l.consume('rifle', 100), true);
  assert.equal(l.consume('rifle', 110), true);
  assert.equal(l.consume('rifle', 120), false);
  assert.equal(l.consume('pistol', 120), false);
  l.note('smg', 0);
  assert.equal(l.consume('smg', OWN_SHOT_ECHO_MAX_MS + 1), false);
});

test('mezcla del disparo propio: más sala larga adentro, volumen al azar dentro de ±1,5 dB', () => {
  const out0 = ownShotSends(0);
  const in1 = ownShotSends(1);
  assert.equal(out0.hall, 0);
  assert.ok(in1.hall > 0 && in1.room > out0.room);
  assert.ok(out0.room < OWN_ROOM_SEND);
  const lim = 10 ** (SHOT_VOLUME_JITTER_DB / 20);
  assert.ok(Math.abs(shotVolumeJitter(() => 1) - lim) < 1e-9);
  assert.ok(Math.abs(shotVolumeJitter(() => 0) - 1 / lim) < 1e-9);
});

test('tamaño del arma: más pequeña abre la cámara del arma en cadera; apuntando, el encuadre de siempre', async () => {
  const { viewmodelFov, viewmodelShift, VIEWMODEL_SIZE } = await import('../client/js/player/gameFeel.js');
  assert.ok(Math.abs(viewmodelFov(55, 1, 0) - 55) < 1e-9);
  assert.ok(viewmodelFov(55, 0.85, 0) > 55);
  assert.ok(viewmodelFov(55, 0.7, 0) > viewmodelFov(55, 0.85, 0));
  assert.ok(Math.abs(viewmodelFov(55, 0.7, 1) - 55) < 1e-9, 'apuntando no cambia la mira');
  // El tamaño en pantalla es proporcional al ajuste (tangente)
  const t = (f) => Math.tan((f * Math.PI) / 360);
  assert.ok(Math.abs(t(55) / t(viewmodelFov(55, 0.8, 0)) - 0.8) < 1e-9);
  assert.equal(viewmodelFov(55, NaN, 0), viewmodelFov(55, VIEWMODEL_SIZE.def, 0));
  assert.equal(viewmodelShift(1, 0).x, 0);
  const s = viewmodelShift(0.7, 0);
  assert.ok(s.x > 0 && s.y < 0, 'a la derecha y abajo');
  assert.equal(viewmodelShift(0.7, 1).x, 0);
});
