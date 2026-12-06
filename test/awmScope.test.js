// test/awmScope.test.js
// AWM: el GLB no trae telescópica propia (la de cazador de fábrica se monta en weaponVariants.js).

import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

test('AWM: el GLB no trae mira propia', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(fileURLToPath(new URL('../client/assets/models/weapons/awm.glb', import.meta.url)));
  const names = doc.getRoot().listNodes().map((n) => (n.getName() || '').toLowerCase());
  assert.ok(names.includes('geometry_0'), 'conserva el cuerpo del arma');
  for (const n of names) assert.ok(!/scope|glass/.test(n), `el GLB trae la pieza de mira "${n}"`);
});

test('AWM: la línea de mira es el eje óptico de la telescópica de fábrica', async () => {
  const { IRON_LINES, AWM_SCOPE } = await import('../client/js/player/ironSights.js');
  const { createOpticModel } = await import('../client/js/player/opticModels.js');
  const { SIGHTS } = await import('../shared/sights.js');
  const optic = createOpticModel(SIGHTS.hunter_scope);
  const axisY = AWM_SCOPE.railY + optic.userData.below;
  const l = IRON_LINES['glb:awm'];
  assert.ok(Math.abs(l.ry - axisY) < 1e-6 && Math.abs(l.fy - axisY) < 1e-6, 'a la altura del eje del tubo');
  assert.ok(Math.abs(l.rz - (AWM_SCOPE.z - optic.userData.rear)) < 1e-6, 'empieza en el ocular');
  assert.ok(Math.abs(l.fz - (AWM_SCOPE.z + optic.userData.front)) < 1e-6, 'termina en el objetivo');
});

test('AWM: la variante marca la telescópica de fábrica y el ADS usa los zooms y la retícula del cazador', async () => {
  const { getWeaponVariant } = await import('../shared/weaponVariants.js');
  const { HUNTER_SCOPE_ZOOMS, SNIPER_ZOOMS } = await import('../shared/sights.js').then((m) => ({ HUNTER_SCOPE_ZOOMS: m.HUNTER_SCOPE_ZOOMS, SNIPER_ZOOMS: m.SNIPER_ZOOMS }));
  assert.equal(getWeaponVariant('sniper', 'glb:awm').factoryScope, 'hunter_scope');
  // weapons.js importa rutas absolutas del navegador: se evalúan sus métodos tal cual están escritos
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../client/js/player/weapons.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const body = (name) => {
    const start = src.indexOf(`\n  ${name}() {\n`) + `\n  ${name}() {\n`.length;
    return src.slice(start, src.indexOf('\n  },', start));
  };
  const player = {
    weaponSkins: { sniper: 'glb:awm' },
    hasHunterScope: new Function('getWeaponVariant', `return function () {\n${body('hasHunterScope')}\n};`)(getWeaponVariant),
  };
  player.sniperZoomLevels = new Function('HUNTER_SCOPE_ZOOMS', 'SNIPER_ZOOMS', `return function () {\n${body('sniperZoomLevels')}\n};`)(HUNTER_SCOPE_ZOOMS, SNIPER_ZOOMS);
  assert.equal(player.hasHunterScope(), true);
  assert.equal(player.sniperZoomLevels(), HUNTER_SCOPE_ZOOMS);
  assert.match(src, /info\.reticle = hunter \? 'duplex' : 'sniper'/, 'el ADS del cazador usa la retícula duplex');
  assert.notEqual(HUNTER_SCOPE_ZOOMS, SNIPER_ZOOMS);
});
