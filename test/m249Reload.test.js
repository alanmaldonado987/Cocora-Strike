// test/m249Reload.test.js
// Recarga de la M249 con su caja de verdad (tarea 7, client/js/player/fpArmsClips.js): tiempos de cada fase en ms
// escalados a WEAPONS.lmg_m60.reloadMs y llevados por el plan de recarga (shared/reloadPlan.js: táctica o en vacío, que
// además tira de la manija), y la máquina de estados de las piezas del GLB (caja, cinta y tapa de alimentación).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sampleBoxReload, createBoxSample, boxReloadPhases, BOX_RELOAD, BOX_RELOAD_MS, BOX_POINTS, COVER_OPEN_RAD, settleBoxSample
} from '../client/js/player/fpArmsClips.js';
import { planReload, MAG_RELOAD_PHASES } from '../shared/reloadPlan.js';
import { WEAPONS } from '../shared/config.js';
import { GAME_GRIPS, POSE_RECIPES } from '../client/js/player/fpGripPoses.js';

const support = Object.freeze({ x: 0, y: 0.05, z: 0.4 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const RELOAD_MS = WEAPONS.lmg_m60.reloadMs;
const plans = {
  tactical: planReload('lmg_m60', 37, 63),
  empty: planReload('lmg_m60', 0, 100)
};
const ORDER = ['toCover', 'open', 'toBox', 'out', 'pick', 'in', 'belt', 'toClose', 'close'];

/** Recorre la recarga con el plan dado (1/1000 de paso) y guarda cada muestra. */
function sweep(plan) {
  const ph = boxReloadPhases(plan.kind, plan.durationMs, RELOAD_MS);
  const out = createBoxSample();
  const seen = [];
  for (let i = 0; i <= 1000; i++) {
    const s = sampleBoxReload(i / 1000, support, out, ph);
    seen.push({ ...s, hand: { ...s.hand }, boxOffset: { ...s.boxOffset } });
  }
  return { ph, seen };
}

test('fases: en orden, la caja nueva entra antes que la munición del plan y los tiempos son los mismos en ms', () => {
  assert.equal(plans.tactical.kind, 'tactical');
  assert.equal(plans.empty.kind, 'empty');
  for (const plan of Object.values(plans)) {
    const ph = boxReloadPhases(plan.kind, plan.durationMs, RELOAD_MS);
    let prev = 0;
    for (const k of ORDER) {
      assert.ok(ph[k] > prev && ph[k] < 1, `${plan.kind}: ${k}=${ph[k]} tras ${prev}`);
      prev = ph[k];
    }
    // La munición entra (servidor) con la caja ya puesta
    assert.ok(ph.in <= plan.inserts[0].at, `${plan.kind}: caja en ${ph.in}, munición en ${plan.inserts[0].at}`);
    // Mismos ms en las dos recargas para lo común (cambiar la caja dura lo mismo)
    for (const k of ORDER) assert.ok(Math.abs(ph[k] * plan.durationMs - BOX_RELOAD_MS[k] * (RELOAD_MS / BOX_RELOAD_MS.base)) < 1, `${plan.kind} ${k}`);
  }
  // La táctica no toca la manija; la vacía tira de ella después de cerrar la tapa, cuando el plan suelta el cerrojo
  const t = boxReloadPhases('tactical', plans.tactical.durationMs, RELOAD_MS);
  const e = boxReloadPhases('empty', plans.empty.durationMs, RELOAD_MS);
  assert.equal(t.charge, undefined);
  assert.ok(e.toCharge > e.close && e.charge > e.toCharge && e.chargeBack > e.charge && e.chargeBack < 1);
  assert.ok(Math.abs(e.charge - MAG_RELOAD_PHASES.empty.charge) < 0.02, `manija en ${e.charge}`);
  // La táctica de siempre: BOX_RELOAD son sus fracciones
  for (const k of ORDER) assert.ok(Math.abs(t[k] - BOX_RELOAD[k]) < 1e-9, k);
  // Escala con reloadMs (si la recarga del servidor dura más, cada fase dura más en ms)
  const slow = boxReloadPhases('tactical', RELOAD_MS * 1.5, RELOAD_MS * 1.5);
  assert.ok(Math.abs(slow.in - t.in) < 1e-9);
  // Sin asignar por fotograma: la misma tabla para el mismo plan
  assert.equal(boxReloadPhases('empty', plans.empty.durationMs, RELOAD_MS), e);
});

test('piezas: la caja sale de su sitio con la mano, la vieja cae, la nueva entra y queda en su sitio; la tapa se abre y se cierra', () => {
  for (const plan of Object.values(plans)) {
    const { ph, seen } = sweep(plan);
    const order = [];
    for (const s of seen) if (order[order.length - 1] !== s.box) order.push(s.box);
    assert.deepEqual(order, ['seated', 'hand', 'gone', 'hand', 'seated'], plan.kind);
    let worst = 0;
    for (let i = 0; i < seen.length; i++) {
      const s = seen[i];
      if (s.box === 'seated') assert.ok(dist(s.boxOffset, { x: 0, y: 0, z: 0 }) < 1e-9, `${plan.kind}: caja puesta desplazada en ${i}`);
      // La caja en la mano va con la mano (mismo desplazamiento que la mano desde su agarre)
      if (s.box === 'hand') assert.ok(dist({ x: s.hand.x - s.boxOffset.x, y: s.hand.y - s.boxOffset.y, z: s.hand.z - s.boxOffset.z }, BOX_POINTS.box) < 1e-9);
      if (i && s.box !== 'gone' && seen[i - 1].box !== 'gone') worst = Math.max(worst, dist(s.boxOffset, seen[i - 1].boxOffset));
      // La vieja cae mientras no hay caja en la mano (prop 2) y solo entonces
      assert.equal(s.prop === 2, s.box === 'gone');
      // Tapa: abierta del todo mientras la caja no está puesta; la cinta se pone con la tapa abierta
      if (s.box !== 'seated') assert.ok(s.cover > 0.99, `${plan.kind}: tapa cerrada con la caja fuera en ${i}`);
    }
    assert.ok(worst < 0.012, `${plan.kind}: la caja salta ${worst.toFixed(4)} m`);
    assert.ok(seen[0].cover < 1e-9 && seen[1000].cover < 1e-9, 'tapa cerrada al empezar y al acabar');
    assert.ok(seen[Math.round(((ph.in + ph.belt) / 2) * 1000)].cover > 0.99, 'cinta en la bandeja con la tapa abierta');
    // La munición del plan entra con la caja puesta
    assert.equal(seen[Math.round(plan.inserts[0].at * 1000)].box, 'seated');
    // Empieza y acaba en el guardamanos, sin ladeo
    assert.ok(dist(seen[0].hand, support) < 1e-9 && dist(seen[1000].hand, support) < 1e-9);
    assert.equal(seen[1000].grip, 'handguard');
  }
  assert.ok(COVER_OPEN_RAD > 0.5 && COVER_OPEN_RAD < 0.8, 'la tapa abre ~40° (el asa del modelo pasa 5 cm por encima)');
});

test('manija: solo en vacía, después de cerrar la tapa; la mano llega a la manija y tira hacia atrás', () => {
  const t = sweep(plans.tactical).seen;
  assert.ok(t.every((s) => s.charge === 0));
  const { ph, seen } = sweep(plans.empty);
  const peak = seen.reduce((m, s, i) => (s.charge > seen[m].charge ? i : m), 0);
  assert.ok(seen[peak].charge > 0.99 && peak / 1000 > ph.close, `tirón en ${peak / 1000}`);
  assert.ok(seen[Math.round(ph.toCharge * 1000)].charge < 0.05, 'la mano llega a la manija antes de tirar');
  assert.ok(dist(seen[Math.round(ph.toCharge * 1000)].hand, BOX_POINTS.charge) < 0.005);
  // Tirón hacia atrás (hacia la culata, -Z)
  assert.ok(seen[peak].hand.z < BOX_POINTS.charge.z - 0.06);
  assert.ok(seen[1000].charge === 0 && seen.slice(0, Math.round(ph.close * 1000)).every((s) => s.charge === 0));
});

test('agarres: la mano coge la caja por su costado, la tapa por su borde de atrás, y todos los agarres existen', () => {
  const { ph, seen } = sweep(plans.empty);
  assert.ok(dist(seen[Math.round(ph.toBox * 1000)].hand, BOX_POINTS.box) < 0.005);
  assert.ok(dist(seen[Math.round(ph.toCover * 1000)].hand, BOX_POINTS.cover) < 0.005);
  // Caja: la palma junto a su costado izquierdo (x = 0.169 en el modelo), a media altura
  assert.ok(BOX_POINTS.box.x > 0.18 && BOX_POINTS.box.x < 0.23 && BOX_POINTS.box.y < 0 && BOX_POINTS.box.y > -0.15);
  for (const s of seen) assert.ok(POSE_RECIPES[s.grip] || GAME_GRIPS[s.grip], `agarre desconocido ${s.grip}`);
  assert.ok(seen.some((s) => s.grip === 'boxside'), 'la caja se lleva con la mano abierta por su costado');
});

test('recarga cortada: la caja y la tapa vuelven a su sitio con la mezcla de salida, sin saltos ni caja que cae', () => {
  // Cortada en cada momento de la recarga (táctica y vacía): con la mezcla de 1 a 0 la caja vuelve de donde esté (en la
  // mano o, si la vieja ya cayó, desde abajo con la mano) y la tapa se cierra; en 0 todo en su sitio, como sin recargar
  for (const plan of Object.values(plans)) {
    const ph = boxReloadPhases(plan.kind, plan.durationMs, RELOAD_MS);
    for (let i = 0; i <= 100; i++) {
      const p = i / 100;
      let prev = null;
      // (desde el primer fotograma de la salida: con la mezcla en 1 la recarga sigue y la caja puede no estar en la mano)
      for (let j = 99; j >= 0; j--) {
        const blend = j / 100;
        const s = settleBoxSample(sampleBoxReload(p, support, createBoxSample(), ph), blend);
        assert.notEqual(s.box, 'gone', `p ${p}: sin caja al cortar`);
        assert.notEqual(s.prop, 2, 'la vieja no sigue cayendo al cortar');
        assert.ok(s.cover <= 1 && s.cover >= 0);
        const o = { ...s.boxOffset, c: s.cover };
        if (prev) assert.ok(Math.hypot(o.x - prev.x, o.y - prev.y, o.z - prev.z) < 0.012 && Math.abs(o.c - prev.c) < 0.02, `p ${p}: salto al volver`);
        prev = o;
        if (blend === 0) {
          assert.ok(Math.hypot(o.x, o.y, o.z) < 1e-9 && s.cover < 1e-9 && Math.abs(s.boxRoll) < 1e-9, `p ${p}: no vuelve a su sitio`);
          assert.equal(s.box, 'seated');
        }
      }
    }
  }
  // Sin cortar (mezcla 1) la muestra no cambia
  const s = sampleBoxReload(0.35, support, createBoxSample());
  const before = JSON.stringify(s);
  assert.equal(JSON.stringify(settleBoxSample(s, 1)), before);
});
