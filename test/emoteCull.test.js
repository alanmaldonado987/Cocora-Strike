// Avatar que deja de animarse (oculto: muerto sin cuerpo tendido, en la sala, fuera de la bodega) a mitad del gesto
// del porro: el humo que ya salió (en el mundo) y el peso del gesto se quitan ya, y al volver a verse se da el gesto del
// servidor de nuevo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

async function loadSmokeFx() {
  // Lienzo mínimo para la textura del humo (en Node no hay document)
  const ctx = { fillStyle: '', createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} };
  globalThis.document ??= /** @type {any} */ ({ createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  const three = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
  const src = read('player/smokeFx.js').replace("from 'three'", `from '${three}'`);
  const mod = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
  return { ...mod, THREE: await import(three) };
}

test('smokeFx.clear: quita ya todas las bocanadas (sin esperar a que se desvanezcan) y deja seguir emitiendo', async () => {
  const { createSmokeFx, THREE } = await loadSmokeFx();
  const scene = new THREE.Group();
  const fx = createSmokeFx();
  const opts = { parent: scene, lit: true, exhale: 1, ember: new THREE.Vector3(0, 1.5, 0), mouth: new THREE.Vector3(0, 1.6, 0), dir: new THREE.Vector3(0, 0.6, 0.7) };
  for (let i = 0; i < 30; i++) fx.update(1 / 60, opts);
  assert.ok(fx.puffs > 5, `hay humo (${fx.puffs})`);
  const group = scene.getObjectByName('smokeFx');
  assert.ok(group.children.some((s) => s.visible));
  fx.clear();
  assert.equal(fx.puffs, 0);
  assert.ok(group.children.every((s) => !s.visible && s.material.opacity === 0), 'nada visible en el mundo');
  // Sin emitir, update no resucita nada
  fx.update(1 / 60, { ...opts, lit: false, exhale: 0 });
  assert.equal(fx.puffs, 0);
  // Y vuelve a emitir con normalidad
  for (let i = 0; i < 10; i++) fx.update(1 / 60, opts);
  assert.ok(fx.puffs > 0);
  fx.dispose();
});

test('soldierAvatar.suspend: humo, porro, clip y peso del gesto fuera ya; key olvidada para que setEmote lo vuelva a dar', () => {
  const src = read('player/soldierAvatar.js');
  const fn = /\n {4}suspend\(\) \{[\s\S]*?\n {4}\},\n/.exec(src)?.[0];
  assert.ok(fn, 'existe suspend()');
  for (const re of [/tpSmoke\.clear\(\);/, /actions\.get\(def\.clip\)\?\.stop\(\)/, /emoteSt\.action = null;/, /emoteSt\.key = '';/, /st\.emoteBlend = 0;/]) {
    assert.match(fn, re);
  }
  // tpSmoke.clear quita el humo y guarda el porro
  assert.match(read('player/tpSmoke.js'), /clear\(\) \{\s*fx\?\.clear\(\);\s*prop\.visible = ember\.visible = false;/);
  // Con emoteBlend en 0 el arma ya no queda oculta por el gesto al volver a verse
  assert.match(src, /const emoteHides = Boolean\(emoteSt\.action\) \|\| st\.emoteBlend > EMOTE_WEAPON_BACK_AT;/);
});

/** Avatar falso: cuenta suspend y setEmote. */
function fakeAvatar() {
  const calls = [];
  return { calls, root: { visible: true }, suspend: () => calls.push('suspend'), setEmote: (v) => calls.push(`emote:${v}`) };
}

test('remoteAvatarState: ocultar suspende una vez; oculto, el gesto se guarda; al volver se da el del servidor', async () => {
  const { hideRemoteAvatar, showRemoteAvatar, applyRemoteEmote, suspendAvatar } = await import('../client/js/net/remoteAvatarState.js');
  const entry = { avatar: fakeAvatar() };
  applyRemoteEmote(entry, 'porro#2');
  assert.deepEqual(entry.avatar.calls, ['emote:porro#2'], 'visible: se da al momento');
  hideRemoteAvatar(entry);
  hideRemoteAvatar(entry);
  assert.equal(entry.avatar.root.visible, false);
  assert.deepEqual(entry.avatar.calls, ['emote:porro#2', 'suspend'], 'una sola vez');
  applyRemoteEmote(entry, '');
  applyRemoteEmote(entry, 'salsa#3');
  assert.equal(entry.avatar.calls.length, 2, 'oculto: no se anima');
  showRemoteAvatar(entry);
  assert.equal(entry.avatar.root.visible, true);
  assert.deepEqual(entry.avatar.calls.slice(2), ['emote:salsa#3'], 'al volver, el gesto de ahora');
  showRemoteAvatar(entry);
  assert.equal(entry.avatar.calls.length, 3);
  // El jugador local (controller.suspendAvatarFx) usa la misma función
  const local = { avatar: fakeAvatar() };
  assert.equal(suspendAvatar(local), true);
  assert.equal(suspendAvatar(local), false);
  local.avatarSuspended = false;
  assert.equal(suspendAvatar(local), true);
  assert.deepEqual(local.avatar.calls, ['suspend', 'suspend']);
  assert.equal(suspendAvatar({}), false, 'sin avatar, nada');
});

test('network y controller usan remoteAvatarState al ocultar, mostrar y morir', () => {
  const net = read('net/network.js');
  assert.match(net, /hideAvatar\(entry\) \{\n\s*hideRemoteAvatar\(entry\);/);
  assert.match(net, /showAvatar\(entry\) \{\n\s*showRemoteAvatar\(entry\);/);
  assert.match(net, /applyRemoteEmote\(entry, pData\.emote\);/);
  const upd = net.slice(net.indexOf('  updateInterpolation('));
  assert.doesNotMatch(upd.slice(0, upd.indexOf('\n  }\n')), /entry\.avatar\.root\.visible = (true|false)/);
  const ctl = read('player/controller.js');
  assert.match(ctl, /suspendAvatarFx\(\) \{\n\s*suspendAvatar\(this\);/);
  assert.match(ctl, /if \(!this\.active\) \{\n\s*if \(this\.avatar\) this\.avatar\.root\.visible = false;\n\s*this\.suspendAvatarFx\(\);/);
  assert.match(ctl, /if \(!this\.alive\) this\.suspendAvatarFx\(\);\n\s*else this\.avatarSuspended = false;/);
});
