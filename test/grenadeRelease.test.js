// test/grenadeRelease.test.js
// Lanzables del jugador local (client/js/player/grenadeThrow.js): al soltar el botón empieza el gesto y el lanzamiento
// se manda al servidor en el fotograma en que la mano suelta (throwMotion.planThrow().releaseS), con el tiempo cocinado
// de ese instante; con G se vuelve al arma de antes al acabar de seguir; la mecha agotada suelta en el acto; morir
// antes de soltar no lanza; cambiar de arma antes de soltar lo lanza primero (el disparo llega antes que el cambio).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { grenadeThrowMethods } = await import('../client/js/player/grenadeThrow.js');
const { planThrow, throwTraits } = await import('../client/js/player/throwMotion.js');
const { PLAYER_STATE, EXPLOSIVES } = await import('../shared/mapData.js');

const FRAG = 'v2:granada-fragmentacion';

function makePlayer(skin = FRAG) {
  const sent = [];
  const rig = { calls: [], throwClock: -1 };
  rig.beginThrow = (plan) => rig.calls.push(['begin', plan]);
  rig.releaseThrowNow = () => rig.calls.push(['release']);
  rig.cancelThrow = () => rig.calls.push(['cancel']);
  const p = Object.assign(Object.create(grenadeThrowMethods), {
    active: true,
    alive: true,
    state: PLAYER_STATE.GROUND,
    isSwimming: false,
    currentMap: {},
    equipped: 'throwable',
    throwables: { [skin]: 3 },
    weaponSkins: { throwable: skin },
    weapons: { throwable: { unlocked: true }, rifle: { unlocked: true } },
    fpRig: rig,
    pendingCookMs: 0,
    grenadeCookStart: null,
    grenadeReturnWeapon: null,
    endSlide() {},
    selectOrCycleThrowable() {
      this.equipped = 'throwable';
    },
    trySwitchWeapon(w) {
      this.flushPendingThrow?.();
      this.equipped = w;
    },
    executeSinglePostCameraShot() {
      sent.push({ cookMs: this.pendingCookMs, at: this._nowForTest });
      return true;
    }
  });
  return { p, sent, rig };
}

/** Un fotograma: el reloj del gesto se sincroniza antes del viewmodel y el envío se decide después. */
function frame(p, now) {
  p._nowForTest = now;
  p.syncThrowRig(now);
  p.updateGrenadeCook(now);
}

test('soltar el clic: se manda justo en el fotograma de soltar del gesto, con el cocinado de ese instante', () => {
  const { p, sent, rig } = makePlayer();
  assert.equal(p.startGrenadeCook('mouse', 1000), true);
  p.mouseDownLeft = false;
  p.releaseGrenade('mouse', 1600);
  const plan = planThrow(throwTraits(FRAG, EXPLOSIVES[FRAG]), 0.6);
  assert.equal(rig.calls[0][0], 'begin');
  assert.equal(rig.calls[0][1].releaseS, plan.releaseS);
  assert.equal(sent.length, 0, 'aún no: el brazo va atrás');
  const relMs = 1600 + plan.releaseS * 1000;
  frame(p, relMs - 2);
  assert.equal(sent.length, 0);
  assert.ok(rig.throwClock > 0 && rig.throwClock < plan.releaseS);
  frame(p, relMs + 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cookMs, relMs + 1 - 1000, 'la mecha sigue ardiendo hasta soltar');
  assert.deepEqual(rig.calls.at(-1), ['release']);
  frame(p, relMs + 30);
  assert.equal(sent.length, 1, 'una sola vez');
  // Acaba el gesto: el reloj del viewmodel vuelve a -1
  frame(p, 1600 + plan.endS * 1000 + 5);
  assert.equal(rig.throwClock, -1);
  assert.equal(p.throwPending, null);
});

test('con G: vuelve al arma de antes al acabar de seguir el lanzamiento, no al soltar el botón', () => {
  const { p, sent } = makePlayer();
  p.equipped = 'rifle';
  assert.equal(p.startGrenadeCook('key', 0), true);
  assert.equal(p.equipped, 'throwable');
  p.releaseGrenade('key', 2000);
  const plan = planThrow(throwTraits(FRAG, EXPLOSIVES[FRAG]), 2);
  assert.equal(p.equipped, 'throwable');
  frame(p, 2000 + plan.releaseS * 1000 + 1);
  assert.equal(sent.length, 1);
  assert.equal(p.equipped, 'throwable', 'se ve seguir el brazo');
  frame(p, 2000 + plan.returnS * 1000 + 1);
  assert.equal(p.equipped, 'rifle');
});

test('mecha agotada mantenida: sale en el acto (explota en la mano, cookMs = mecha)', () => {
  const { p, sent } = makePlayer();
  p.startGrenadeCook('mouse', 0);
  p.mouseDownLeft = true;
  frame(p, EXPLOSIVES[FRAG].fuseMs + 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cookMs, EXPLOSIVES[FRAG].fuseMs);
});

test('morir antes de soltar no lanza; cambiar de arma antes de soltar lo lanza primero', () => {
  const a = makePlayer();
  a.p.startGrenadeCook('mouse', 0);
  a.p.releaseGrenade('mouse', 100);
  a.p.alive = false;
  frame(a.p, 1000);
  assert.equal(a.sent.length, 0);
  assert.deepEqual(a.rig.calls.at(-1), ['cancel']);
  const b = makePlayer();
  b.p.startGrenadeCook('mouse', 0);
  b.p.releaseGrenade('mouse', 100);
  b.p.trySwitchWeapon('rifle');
  assert.equal(b.sent.length, 1);
  assert.equal(b.p.equipped, 'rifle');
});

test('no se prepara otro mientras el brazo aún no soltó; tras soltar, sí', () => {
  const { p } = makePlayer();
  p.startGrenadeCook('mouse', 0);
  p.releaseGrenade('mouse', 500);
  assert.equal(p.startGrenadeCook('mouse', 520), false);
  frame(p, 2000);
  assert.equal(p.startGrenadeCook('mouse', 2010), true);
});
