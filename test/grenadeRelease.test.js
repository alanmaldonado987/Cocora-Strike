// test/grenadeRelease.test.js
// Lanzables del jugador local (client/js/player/grenadeThrow.js): al soltar el botón empieza el gesto y el lanzamiento
// se manda al servidor en el fotograma en que la mano suelta (throwMotion.planThrow().releaseS), con el tiempo cocinado
// de ese instante; con G se vuelve al arma de antes al acabar de seguir; la mecha agotada suelta en el acto; morir
// antes de soltar no lanza; cambiar de arma antes de soltar lo lanza primero (el disparo llega antes que el cambio).
// Durante la ventana sin soltar: cambiar de explosivo (9) no hace nada, otro clic o G queda en cola y sale después, la
// mecha que se agota lo suelta ya y el aviso de mecha del HUD sigue contando. trySwitchWeapon y selectOrCycleThrowable
// son los de verdad (weapons.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { grenadeThrowMethods } = await import('../client/js/player/grenadeThrow.js');
const { planThrow, throwTraits } = await import('../client/js/player/throwMotion.js');
const { PLAYER_STATE, EXPLOSIVES } = await import('../shared/mapData.js');
const { weaponMethods } = await import('../client/js/player/weapons.js');

const FRAG = 'v2:granada-fragmentacion';

function makePlayer(skin = FRAG) {
  const sent = [];
  const rig = { calls: [], throwClock: -1 };
  rig.beginThrow = (plan) => rig.calls.push(['begin', plan]);
  rig.releaseThrowNow = () => rig.calls.push(['release']);
  rig.cancelThrow = () => rig.calls.push(['cancel']);
  const p = Object.assign(Object.create(Object.assign({}, weaponMethods, grenadeThrowMethods)), {
    active: true,
    alive: true,
    state: PLAYER_STATE.GROUND,
    isSwimming: false,
    currentMap: {},
    equipped: 'throwable',
    throwables: { [skin]: 3, 'v2:granada-humo': 2 },
    weaponSkins: { throwable: skin },
    weapons: { throwable: { unlocked: true }, rifle: { unlocked: true } },
    fpRig: rig,
    pendingCookMs: 0,
    grenadeCookStart: null,
    grenadeReturnWeapon: null,
    endSlide() {},
    fireCadenceState: { burstActive: false, cooldownSec: 0 },
    setEquippedWeaponVisual() {},
    setWeaponSkins(s) {
      this.weaponSkins = s;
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

test('no se prepara otro mientras el brazo aún no soltó: queda en cola (mantenido) y empieza al soltar; tras soltar, sí', () => {
  const { p } = makePlayer();
  p.startGrenadeCook('mouse', 0);
  p.releaseGrenade('mouse', 500);
  assert.equal(p.startGrenadeCook('mouse', 520), false);
  assert.equal(p.grenadeCookStart, null);
  frame(p, 2000);
  assert.equal(p.grenadeCookStart, 2000, 'el clic aún mantenido empieza a preparar al salir el anterior');
  p.releaseGrenade('mouse', 2100);
  frame(p, 3000);
  assert.equal(p.startGrenadeCook('mouse', 3010), true);
});

test('ventana sin soltar: cambiar de explosivo (9) no hace nada; después de soltar, sí', () => {
  const { p } = makePlayer();
  p.startGrenadeCook('mouse', 0);
  p.releaseGrenade('mouse', 100);
  p.selectOrCycleThrowable();
  assert.equal(p.weaponSkins.throwable, FRAG, 'el que se anima es el que sale');
  frame(p, 1000);
  p.selectOrCycleThrowable();
  assert.notEqual(p.weaponSkins.throwable, FRAG);
});

test('ventana sin soltar: otro clic queda en cola y sale después (clic rápido), sin perderse', () => {
  const { p, sent } = makePlayer();
  p.startGrenadeCook('mouse', 0);
  p.releaseGrenade('mouse', 500);
  assert.equal(p.startGrenadeCook('mouse', 520), false);
  p.releaseGrenade('mouse', 540);
  frame(p, 700);
  assert.equal(sent.length, 1);
  assert.ok(p.throwPending && !p.throwPending.sent, 'el de la cola ya va');
  frame(p, 1200);
  assert.equal(sent.length, 2);
});

test('ventana sin soltar: si la mecha se agota sale ya (explota en la mano) y el HUD sigue contando hasta entonces', () => {
  const { p, sent } = makePlayer();
  const fuse = EXPLOSIVES[FRAG].fuseMs;
  p.startGrenadeCook('mouse', 0);
  p.releaseGrenade('mouse', fuse - 50);
  assert.ok(Math.abs(p.grenadeCookLeftMs(fuse - 20) - 20) < 1e-9, 'el aviso de mecha no desaparece al soltar');
  frame(p, fuse + 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cookMs, fuse);
  assert.equal(p.grenadeCookLeftMs(fuse + 2), -1);
});

test('detonador en tercera persona: un clic recién sacado el C4 espera al mínimo del servidor (sin gesto ni clic antes)', async () => {
  const { DETONATOR_MIN_EQUIP_MS } = await import('../shared/placedExplosives.js');
  const C4 = 'v2:bomba-mochila';
  const { p } = makePlayer(C4);
  const presses = [];
  Object.assign(p, {
    viewMode: 'third',
    throwables: { [C4]: 0 },
    plantedCharges: 1,
    onDetonateRequest: () => presses.push(p._nowForTest),
    avatar: { triggerDetonator: () => presses.push('gesto') }
  });
  p.equipped = 'rifle';
  frame(p, 0);
  p.equipped = 'throwable'; // saca el C4 (sin cargas en la mochila: el detonador sale solo)
  frame(p, 1000);
  assert.equal(p.detonatorUp(), true);
  p.processThrowableMouse(true, 1050);
  frame(p, 1100);
  frame(p, 1000 + DETONATOR_MIN_EQUIP_MS - 10);
  assert.deepEqual(presses, [], 'aún no: el servidor lo rechazaría');
  frame(p, 1000 + DETONATOR_MIN_EQUIP_MS + 100);
  assert.equal(presses.filter((x) => x !== 'gesto').length, 1, 'sale en cuanto vale');
  assert.ok(presses.includes('gesto'));
});
