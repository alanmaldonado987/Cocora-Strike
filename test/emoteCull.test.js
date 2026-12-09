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
  for (const re of [/smoke\?\.clear\(\);/, /actions\.get\(def\.clip\)\?\.stop\(\)/, /emoteSt\.action = null;/, /emoteSt\.key = '';/, /st\.emoteBlend = 0;/, /cigarProp\.visible = false;/]) {
    assert.match(fn, re);
  }
  // Con emoteBlend en 0 el arma ya no queda oculta por el gesto al volver a verse
  assert.match(src, /const emoteHides = Boolean\(emoteSt\.action\) \|\| st\.emoteBlend > EMOTE_WEAPON_BACK_AT;/);
});

test('network: ocultar un remoto lo suspende una vez; al volver a verse se da el gesto guardado del servidor', () => {
  const src = read('net/network.js');
  assert.match(src, /hideAvatar\(entry\) \{\n\s*entry\.avatar\.root\.visible = false;\n\s*if \(entry\.avatarSuspended\) return;\n\s*entry\.avatarSuspended = true;\n\s*entry\.avatar\.suspend\?\.\(\);/);
  assert.match(src, /showAvatar\(entry\) \{\n\s*entry\.avatar\.root\.visible = true;\n\s*if \(!entry\.avatarSuspended\) return;\n\s*entry\.avatarSuspended = false;\n\s*entry\.avatar\.setEmote\?\.\(entry\.emote \|\| ''\);/);
  assert.match(src, /entry\.emote = pData\.emote \|\| '';\n\s*if \(!entry\.avatarSuspended\) entry\.avatar\.setEmote\?\.\(entry\.emote\);/);
  // En updateInterpolation ya no se oculta ni se muestra a mano
  const upd = src.slice(src.indexOf('  updateInterpolation('));
  assert.doesNotMatch(upd.slice(0, upd.indexOf('\n  }\n')), /entry\.avatar\.root\.visible = (true|false)/);
  // Jugador local: muerto o fuera de la partida, también
  const ctl = read('player/controller.js');
  assert.match(ctl, /if \(!this\.active\) \{\n\s*if \(this\.avatar\) this\.avatar\.root\.visible = false;\n\s*this\.suspendAvatarFx\(\);/);
  assert.match(ctl, /if \(!this\.alive\) this\.suspendAvatarFx\(\);\n\s*else this\.avatarSuspended = false;/);
});
