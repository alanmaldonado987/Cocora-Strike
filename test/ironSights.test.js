// test/ironSights.test.js
// Rieles y miras de hierro: líneas de mira medidas, riel de cada arma y miras de hierro que se ocultan con una óptica.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { IRON_LINES, applyIronSights, setIronSightsFolded } from '../client/js/player/ironSights.js';
import { WEAPON_VARIANTS, DEFAULT_WEAPON_SKINS, sanitizeWeaponSkins } from '../shared/weaponVariants.js';
import { FIREARM_SLOTS } from '../shared/config.js';
import { compatibleSights } from '../shared/sights.js';

test('miras de hierro: cada línea va del alza al punto de mira, hacia la boca y casi horizontal', () => {
  for (const [id, l] of Object.entries(IRON_LINES)) {
    assert.ok(l.fz - l.rz > 0.1, `${id}: radio de mira ${(l.fz - l.rz).toFixed(3)}`);
    assert.ok(Math.abs(l.ry - l.fy) < 0.008, `${id}: la línea sube o baja ${(l.ry - l.fy).toFixed(4)}`);
    assert.ok(Math.abs(l.x ?? 0) < 0.01, `${id}: desvío lateral`);
  }
  // Las líneas medidas son de variantes que existen
  const ids = new Set(Object.values(WEAPON_VARIANTS).flat().map((v) => v.id));
  for (const id of Object.keys(IRON_LINES)) assert.ok(ids.has(id), `${id} no es una variante`);
});

test('miras de hierro: las 8 armas de fuego del arsenal tienen su línea medida', () => {
  // El AWM mide su línea sobre el eje de la telescópica de fábrica; las demás, miras de hierro medidas en su modelo
  for (const slot of [...FIREARM_SLOTS, 'lmg_m60']) {
    const id = WEAPON_VARIANTS[slot][0].id;
    assert.ok(IRON_LINES[id], `${slot}: falta la línea de mira de ${id}`);
  }
  // Una apariencia retirada vuelve a la predeterminada
  assert.equal(sanitizeWeaponSkins({ rifle: 'v2:fusil-akm' }).rifle, DEFAULT_WEAPON_SKINS.rifle);
});

test('riel: cada arma que acepta ópticas tiene riel medido', () => {
  // El AWM (sniper) y la .50 (heavy_sniper) llevan su telescópica de fábrica y solo admiten visión nocturna: quedan fuera
  for (const slot of [...FIREARM_SLOTS, 'lmg_m60']) {
    if (slot === 'sniper' || slot === 'heavy_sniper' || compatibleSights(slot).length === 0) continue;
    const id = WEAPON_VARIANTS[slot][0].id;
    const m = new THREE.Group();
    applyIronSights(m, id);
    const rail = m.userData.rail;
    assert.ok(rail, `${slot}: sin riel`);
    assert.ok(rail.z1 > rail.z0 && Number.isFinite(rail.top), `${slot}: riel ${JSON.stringify(rail)}`);
    // El riel queda entre el alza y el punto de mira de la línea (la óptica no se sale del arma)
    assert.ok(rail.z0 > -0.1 && rail.z1 < IRON_LINES[id].fz + 0.05, `${slot}: riel fuera del arma`);
  }
});

test('riel: las miras de hierro que estorban a la óptica se ocultan con una montada', () => {
  const m = new THREE.Group();
  const part = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), new THREE.MeshBasicMaterial());
  part.name = 'sight_2';
  m.add(part);
  applyIronSights(m, 'glb:m4a1');
  setIronSightsFolded(m, true);
  assert.equal(part.visible, false);
  setIronSightsFolded(m, false);
  assert.equal(part.visible, true);
});

test('riel: cada nombre de hideWithOptic existe como nodo en el GLB real del arma', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  let comprobados = 0;
  for (const [id, line] of Object.entries(IRON_LINES)) {
    if (!line.hideWithOptic) continue;
    const doc = await io.read(fileURLToPath(new URL(`../client/assets/models/weapons/${id.replace('glb:', '')}.glb`, import.meta.url)));
    const names = new Set(doc.getRoot().listNodes().filter((n) => n.getMesh() || n.listChildren().length).map((n) => n.getName().toLowerCase()));
    for (const name of line.hideWithOptic) {
      assert.ok(names.has(name), `${id}: el GLB no tiene el nodo "${name}"`);
      comprobados++;
    }
  }
  assert.ok(comprobados >= 7, 'se comprobaron los nodos de M4A1, AK-47 y M249');
});
