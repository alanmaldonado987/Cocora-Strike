// test/reloadPlan.test.js
// Recargas (punto 4 de los bugs de armas 2.2): táctica frente a vacía, la munición entra al meter el cargador (se
// conserva si se corta después), escopeta cartucho a cartucho interrumpible al disparar y revólver.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../shared/config.js';
import { planReload, RELOAD_SPECS, MAG_RELOAD_PHASES } from '../shared/reloadPlan.js';
import { sampleReloadMotion, createReloadSample } from '../client/js/player/reloadMotion.js';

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
