// test/ironSights.test.js
// Rieles y miras de hierro: líneas de mira medidas, kit de riel con miras abatibles que se pliegan con óptica y
// recorte de las piezas del modelo que tapaban la línea.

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

const same = (m) => m;
const noop = () => {};

/** Arma de prueba: un cajón de 4 cm de alto (lomo en y = 0.08) entre z -0.1 y 0.5. */
function fakeWeapon() {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.6), new THREE.MeshBasicMaterial());
  body.position.set(0, 0.06, 0.2);
  root.add(body);
  return root;
}

const kitMeshes = (m) => m.children.filter((c) => c.userData.isKit);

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

test('kit de riel: riel sobre el cajón, alza y punto de mira abatibles en la línea, y se pliegan con óptica', () => {
  const m = fakeWeapon();
  applyIronSights(m, 'v2:rifle-m4t', same, noop);
  const { ironLine, rail } = m.userData;
  assert.ok(ironLine && rail, 'deja la línea y el riel');
  assert.ok(Math.abs(rail.top - 0.08) < 0.002, `riel sobre el lomo (${rail.top})`);
  // La dioptra queda unos 2.6 cm sobre el riel, como un alza abatible real
  const h = ironLine.ry - rail.top;
  assert.ok(h > 0.02 && h < 0.035, `altura de la línea ${h.toFixed(3)}`);
  assert.equal(ironLine.ry, ironLine.fy, 'alza y punto de mira a la misma altura');
  const leaves = kitMeshes(m).filter((c) => c.userData.foldAngle !== undefined);
  assert.equal(leaves.length, 2, 'alza y punto de mira abatibles');
  const top = () => new THREE.Box3().setFromObject(m).max.y;
  const up = top();
  setIronSightsFolded(m, true);
  for (const l of leaves) assert.ok(Math.abs(l.rotation.x) > 1.5, 'plegada');
  assert.ok(top() < up - 0.01, 'plegadas no asoman por encima del riel');
  setIronSightsFolded(m, false);
  for (const l of leaves) assert.equal(l.rotation.x, 0);
  // Un clon (otra copia del arma) no pliega las hojas del original
  setIronSightsFolded(m.clone(true), true);
  for (const l of leaves) assert.equal(l.rotation.x, 0);
});

// Ninguna línea medida del arsenal nuevo pide recorte; el que usa el kit de la carabina (KITS['glb:m4_carbine'], caja
// z 0.022..0.185 por encima de y 0.124) comparte el mismo trimRegion que las líneas con `trim`.
test('recorte: quita la pieza que tapa la línea (también sus astillas) y deja el resto', () => {
  // Cajón (lomo en y = 0.115) con una pieza encima en z 0.09..0.11, como un bloque de mira pegado
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.02, 0.012, 0.02).toNonIndexed();
  geo.translate(0, 0.137, 0.1);
  const base = new THREE.BoxGeometry(0.02, 0.02, 0.3).toNonIndexed();
  base.translate(0, 0.105, 0.3);
  const both = new THREE.BufferGeometry();
  const pos = new Float32Array([...geo.attributes.position.array, ...base.attributes.position.array]);
  both.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  root.add(new THREE.Mesh(both, new THREE.MeshBasicMaterial()));
  applyIronSights(root, 'glb:m4_carbine', same, noop);
  const mesh = root.children[0];
  const kept = mesh.geometry.index.count / 3;
  assert.equal(kept, 12, `queda solo el cajón (${kept} triángulos)`);
  // Y monta el kit de riel con su línea de mira
  assert.ok(kitMeshes(root).length > 0, 'riel y miras del kit');
  assert.ok(root.userData.ironLine, 'línea de mira');
});

test('granada: addGrenadePin no toca las granadas que ya traen su anilla como pieza aparte', async () => {
  const { addGrenadePin } = await import('../client/js/player/ironSights.js');
  // Las granadas del arsenal CC0 traen la anilla como nodo 'pin' (weaponVariants.js la renombra); aquí no se añade nada
  for (const id of ['v2:granada-fragmentacion', 'v2:bomba-tubo']) {
    const other = new THREE.Group();
    addGrenadePin(other, id, same, noop);
    assert.equal(other.children.length, 0, id);
  }
});

test('riel: cada arma que acepta ópticas tiene riel medido', () => {
  // El AWM (sniper) lleva su telescópica de fábrica y solo admite visión nocturna: queda fuera
  for (const slot of [...FIREARM_SLOTS, 'lmg_m60']) {
    if (slot === 'sniper' || compatibleSights(slot).length === 0) continue;
    const id = WEAPON_VARIANTS[slot][0].id;
    const m = new THREE.Group();
    applyIronSights(m, id, same, noop);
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
  applyIronSights(m, 'glb:m4a1', same, noop);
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
