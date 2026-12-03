// test/reloadPlan.test.js
// Recargas (punto 4 de los bugs de armas 2.2): táctica frente a vacía, la munición entra al meter el cargador (se
// conserva si se corta después), escopeta cartucho a cartucho interrumpible al disparar y revólver.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/config.js';
import { planReload, RELOAD_SPECS, MAG_RELOAD_PHASES } from '../shared/reloadPlan.js';
import { sampleReloadMotion, createReloadSample } from '../client/js/player/reloadMotion.js';
import { GameRoom } from '../server/gameRoom.js';

function makeRoom() {
  const events = [];
  const io = { emit() {}, to: () => ({ emit() {} }) };
  const room = new GameRoom(io);
  room.addHumanPlayer({ id: 'p1', emit(ev, payload) { events.push({ ev, payload }); } }, 'Tester');
  room.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(room.tickInterval);
  const p = room.players.get('p1');
  p.state = 'ground';
  p.onGround = true;
  room.io = { emit() {}, to: () => ({ emit: (ev, payload) => events.push({ ev, payload }) }) };
  return { room, p, events };
}

function arm(p, id, mag, reserve = 90) {
  p.weapons[id].unlocked = true;
  p.weapons[id].mag = mag;
  p.equipped = id;
  p.reserveAmmo = reserve;
}

test('plan: táctica si queda bala en la recámara, en vacío más larga; la munición entra con el cargador', () => {
  for (const [id, spec] of Object.entries(RELOAD_SPECS)) {
    if (spec.style !== 'mag') continue;
    const tac = planReload(id, 5, 10);
    const emp = planReload(id, 0, 10);
    assert.equal(tac.kind, 'tactical', id);
    assert.equal(emp.kind, 'empty', id);
    assert.equal(tac.durationMs, WEAPONS[id].reloadMs, `${id}: la táctica dura reloadMs`);
    const extra = emp.durationMs / tac.durationMs;
    assert.ok(extra > 1.15 && extra < 1.4, `${id}: la vacía dura ${Math.round((extra - 1) * 100)} % más`);
    assert.deepEqual(tac.inserts, [{ at: MAG_RELOAD_PHASES.tactical.magIn, rounds: 10 }]);
    assert.ok(emp.inserts[0].at < 0.7, 'en vacío el cargador entra antes de soltar el cerrojo');
  }
  // Revólver: igual siempre; armas sin plan propio (lanzadores): como antes, al final
  assert.equal(planReload('revolver', 0, 6).durationMs, planReload('revolver', 4, 2).durationMs);
  assert.deepEqual(planReload('rocket_launcher', 0, 1).inserts, [{ at: 1, rounds: 1 }]);
});

test('plan: escopeta cartucho a cartucho, más corta con pocos cartuchos y bombea solo si estaba vacía', () => {
  const two = planReload('shotgun', 4, 2);
  const six = planReload('shotgun', 0, 6);
  assert.equal(two.kind, 'shells');
  assert.equal(two.shells, 2);
  assert.equal(two.inserts.length, 2);
  assert.ok(two.durationMs < six.durationMs * 0.5, 'dos cartuchos tardan mucho menos que seis');
  assert.equal(two.pump, false);
  assert.equal(six.pump, true);
  // Cada cartucho entra dentro de su ciclo, en orden
  for (let i = 1; i < six.inserts.length; i++) assert.ok(six.inserts[i].at > six.inserts[i - 1].at);
  assert.ok(six.inserts[0].at > six.startFrac && six.inserts.at(-1).at < six.endFrac);
});

test('coreografía: la táctica no toca la manija y la vacía sí (mano en el cerrojo tras el cargador)', () => {
  const fg = { x: 0, y: -0.02, z: 0.3 };
  const muzzle = { x: 0, y: 0, z: 0.8 };
  const at = (plan, p) => ({ ...sampleReloadMotion('assault_rifle', p, fg, muzzle, createReloadSample(), plan).hand });
  const tac = planReload('assault_rifle', 10, 20);
  const emp = planReload('assault_rifle', 0, 30);
  // A mitad del tramo de la manija de la vacía, la mano está arriba (cerrojo); en la táctica va de vuelta al guardamanos
  const pEmp = (MAG_RELOAD_PHASES.empty.seat + MAG_RELOAD_PHASES.empty.charge) / 2;
  assert.ok(at(emp, pEmp).y > 0, 'vacía: mano en la manija de carga');
  const hTac = at(tac, 0.95);
  assert.ok(Math.hypot(hTac.x - fg.x, hTac.y - fg.y, hTac.z - fg.z) < 0.02, 'táctica: vuelve al guardamanos');
  // Escopeta sin bombear: al final la mano vuelve al guardamanos sin ir hacia atrás
  const sg = planReload('shotgun', 4, 2);
  const hEnd = sampleReloadMotion('shotgun', (sg.endFrac + 1) / 2, fg, muzzle, createReloadSample(), sg).hand;
  assert.ok(hEnd.z > fg.z - 0.12, 'no bombea con cartucho en la recámara');
});

test('servidor: la munición entra al meter el cargador y se conserva si la recarga se corta después', () => {
  const { room, p, events } = makeRoom();
  arm(p, 'assault_rifle', 0, 60);
  room.startReloadForPlayer(p);
  assert.equal(p.reloadKind, 'empty');
  const t0 = p.reloadingUntil - planReload('assault_rifle', 0, 30).durationMs;
  const magInAt = t0 + MAG_RELOAD_PHASES.empty.magIn * (p.reloadingUntil - t0);
  room.advanceReload(p, magInAt - 5);
  assert.equal(p.weapons.assault_rifle.mag, 0, 'antes del cargador, nada');
  room.advanceReload(p, magInAt + 5);
  assert.equal(p.weapons.assault_rifle.mag, 30, 'con el cargador dentro, munición');
  assert.equal(p.reserveAmmo, 30);
  assert.ok(events.some((e) => e.ev === 'ammo_update'), 'el jugador ve la munición nueva');
  assert.ok(p.reloadingUntil > 0, 'la recarga sigue (soltar el cerrojo)');
  // Cambiar de arma ahora no la quita
  room.handleSwitchWeapon('p1', 'pistol');
  assert.equal(p.weapons.assault_rifle.mag, 30);
});

test('servidor: la escopeta mete cartuchos uno a uno y disparar la interrumpe si ya hay alguno dentro', () => {
  const { room, p } = makeRoom();
  arm(p, 'shotgun', 0, 20);
  room.startReloadForPlayer(p);
  const plan = planReload('shotgun', 0, 6);
  const t0 = p.reloadingUntil - plan.durationMs;
  // Sin cartuchos dentro, disparar no corta la recarga
  assert.equal(room.interruptShellReload(p, 'shotgun', t0 + 10), false);
  // Tras el segundo cartucho
  const now = t0 + plan.inserts[1].at * plan.durationMs + 5;
  assert.equal(room.interruptShellReload(p, 'shotgun', now), true);
  assert.equal(p.weapons.shotgun.mag, 2);
  assert.equal(p.reserveAmmo, 18);
  assert.equal(p.reloadingUntil, 0);
  // Un fusil no se interrumpe disparando
  arm(p, 'rifle', 3, 60);
  room.startReloadForPlayer(p);
  assert.equal(room.interruptShellReload(p, 'rifle', Date.now() + 10), false);
});
