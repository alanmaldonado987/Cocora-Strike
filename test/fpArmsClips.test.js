// test/fpArmsClips.test.js
// Clips por código de las armas sin pack propio con los brazos del pack (client/js/player/fpArmsClips.js): las recargas
// de la M249, el RPG-7 y el Javelin empiezan y acaban con la mano izquierda en su apoyo y sin saltos (siguen el progreso
// de la recarga del servidor), las piezas en mano salen y entran en orden, los explosivos se lanzan o se colocan según
// su tipo y el gesto de encender deja la llama hasta lanzar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sampleBoxReload, createBoxSample, BOX_RELOAD, sampleRocketReload, sampleTubeReload, createRocketSample, ROCKET_RELOAD,
  sampleThrow, createThrowSample, throwStyle, needsLighter, sampleLight, createLightSample, LIGHT_DUR
} from '../client/js/player/fpArmsClips.js';
import { EXPLOSIVES } from '../shared/config.js';

const support = Object.freeze({ x: 0, y: 0.05, z: 0.4 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Recorre p en 0..1 y comprueba que la mano no salta más de `maxStep` m entre pasos de 1/1000. */
function sweep(sample, maxStep = 0.012) {
  let prev = null;
  let worst = 0;
  const seen = [];
  for (let i = 0; i <= 1000; i++) {
    const s = sample(i / 1000);
    if (prev) worst = Math.max(worst, dist(prev, s.hand));
    prev = { ...s.hand };
    seen.push({ ...s, hand: { ...s.hand } });
  }
  assert.ok(worst < maxStep, `salto de ${worst.toFixed(4)} m`);
  return seen;
}

test('M249: caja vieja fuera, nueva dentro, tapa cerrada y vuelta al guardamanos sin saltos', () => {
  const out = createBoxSample();
  const seen = sweep((p) => sampleBoxReload(p, support, out));
  assert.ok(dist(seen[0].hand, support) < 1e-9 && dist(seen[1000].hand, support) < 1e-9, 'empieza y acaba en el apoyo');
  for (const k of [0, 1000]) {
    assert.ok(Math.abs(seen[k].tiltZ) < 1e-12 && Math.abs(seen[k].drop) < 1e-12 && Math.abs(seen[k].shiftX) < 1e-12);
    assert.equal(seen[k].prop, 0);
  }
  assert.equal(seen[1000].grip, 'handguard');
  // Orden de la caja en la mano: la vieja, cayendo, la nueva, ninguna
  const order = [];
  for (const s of seen) if (order[order.length - 1] !== s.prop) order.push(s.prop);
  assert.deepEqual(order, [0, 1, 2, 3, 0]);
  // La tapa está abierta mientras se cambia la caja y cerrada al final
  assert.ok(seen[Math.round(((BOX_RELOAD.toBox + BOX_RELOAD.in) / 2) * 1000)].cover > 0.99);
  assert.ok(seen[1000].cover < 1e-9);
  // El arma sube y se ladea (se ven la tapa y la caja) en mitad de la recarga
  const mid = seen[500];
  assert.ok(mid.drop < -0.05 && mid.tiltZ < -0.3, `${mid.drop} ${mid.tiltZ}`);
});

test('RPG-7: el cohete aparece en la mano, entra por la boca y queda montado; la mano vuelve a la empuñadura', () => {
  const out = createRocketSample();
  const seat = { x: 0, y: 0.015, z: 0.28 };
  const front = { x: 0, y: -0.06, z: 0.18 };
  const seen = sweep((p) => sampleRocketReload(p, front, seat, out), 0.02);
  assert.ok(dist(seen[0].hand, front) < 1e-9 && dist(seen[1000].hand, front) < 1e-9);
  const order = [];
  for (const s of seen) if (order[order.length - 1] !== s.rocket) order.push(s.rocket);
  assert.deepEqual(order, ['none', 'hand', 'mounted']);
  // Al entrar el cohete está asentado (along 0) y la mano en su cuerpo
  const at = seen[Math.round(ROCKET_RELOAD.insert * 1000)];
  assert.ok(Math.abs(at.along) < 0.01, `along ${at.along}`);
  assert.ok(Math.abs(at.hand.z - seat.z) < 0.02);
  // Antes de meterlo, el cohete va por delante de la boca
  assert.ok(seen[Math.round(ROCKET_RELOAD.up * 1000)].along > 0.25);
});

test('Javelin: baja, trae el tubo nuevo y vuelve al apoyo', () => {
  const out = createRocketSample();
  const seen = sweep((p) => sampleTubeReload(p, support, out), 0.02);
  assert.ok(dist(seen[0].hand, support) < 1e-9 && dist(seen[1000].hand, support) < 1e-9);
  assert.ok(seen[500].drop > 0.05);
  assert.ok(Math.abs(seen[0].tiltZ) < 1e-12 && Math.abs(seen[1000].tiltZ) < 1e-12);
});

test('explosivos: C4 y Claymore se colocan, el resto se lanza; molotov y bomba de tubo se encienden', () => {
  assert.equal(throwStyle(EXPLOSIVES['v2:granada-fragmentacion']), 'overhand');
  assert.equal(throwStyle(EXPLOSIVES['v2:granada-humo']), 'overhand');
  assert.equal(throwStyle(EXPLOSIVES['v2:molotov']), 'overhand');
  assert.equal(throwStyle(EXPLOSIVES['v2:bomba-mochila']), 'place');
  assert.equal(throwStyle(EXPLOSIVES['glb:landmine']), 'place');
  assert.equal(throwStyle(undefined), 'overhand');
  assert.ok(needsLighter('v2:molotov') && needsLighter('v2:bomba-tubo'));
  assert.ok(!needsLighter('v2:granada-fragmentacion') && !needsLighter('glb:landmine'));
});

test('lanzar: por la derecha y sin saltos; el explosivo sale a mitad del gesto', () => {
  for (const style of ['overhand', 'place']) {
    const out = createThrowSample();
    let prev = null;
    for (let i = 0; i <= 1000; i++) {
      const s = sampleThrow(i / 1000, style, out);
      if (style === 'overhand') assert.ok(s.x >= 0, 'nunca cruza al centro');
      if (prev) assert.ok(Math.hypot(s.x - prev.x, s.y - prev.y, s.z - prev.z) < 0.01 && Math.abs(s.rx - prev.rx) < 0.02, `${style} salta en ${i}`);
      prev = { ...s };
      assert.equal(s.released, i / 1000 > 0.5);
    }
    const s0 = sampleThrow(0, style, out);
    assert.ok(Math.abs(s0.x) + Math.abs(s0.y) + Math.abs(s0.z) + Math.abs(s0.rx) < 1e-9, `${style} empieza en cadera`);
  }
  // Colocar: la mano baja y va adelante
  const p = sampleThrow(0.45, 'place', createThrowSample());
  assert.ok(p.y < -0.15 && p.z < -0.1);
});

test('encender: el mechero sube y baja, la chispa prende y la llama queda hasta lanzar', () => {
  const out = createLightSample();
  assert.deepEqual({ ...sampleLight(-1, out) }, { reach: 0, spark: false, flame: 0 });
  let flame = 0;
  let sparks = 0;
  for (let i = 0; i <= 100; i++) {
    const s = sampleLight((i / 100) * LIGHT_DUR * 1.5, out);
    assert.ok(s.flame >= flame - 1e-12, 'la llama no se apaga');
    flame = s.flame;
    if (s.spark) sparks++;
  }
  assert.ok(sparks > 0, 'hay chispa');
  const end = sampleLight(LIGHT_DUR, out);
  assert.ok(end.reach < 1e-9 && end.flame > 0.99, 'al acabar el mechero baja y la llama queda');
  assert.ok(sampleLight(LIGHT_DUR * 0.45, out).reach > 0.9, 'el mechero llega al trapo');
});
