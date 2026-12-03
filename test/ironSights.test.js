// test/ironSights.test.js
// Rieles y miras de hierro: líneas de mira medidas, kit de riel con miras abatibles que se pliegan con óptica y
// recorte de las piezas del modelo que tapaban la línea.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { IRON_LINES, applyIronSights, setIronSightsFolded } from '../client/js/player/ironSights.js';
import { WEAPON_VARIANTS } from '../shared/weaponVariants.js';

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

test('recorte: quita la pieza que tapa la línea (también sus astillas) y deja el resto', () => {
  // Cajón con una "corredera" encima en z 0.32..0.335 (como la del AKM)
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.02, 0.012, 0.015).toNonIndexed();
  geo.translate(0, 0.137, 0.3275);
  const base = new THREE.BoxGeometry(0.02, 0.02, 0.3).toNonIndexed();
  base.translate(0, 0.12, 0.4);
  const both = new THREE.BufferGeometry();
  const pos = new Float32Array([...geo.attributes.position.array, ...base.attributes.position.array]);
  both.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  root.add(new THREE.Mesh(both, new THREE.MeshBasicMaterial()));
  applyIronSights(root, 'glb:akm', same, noop);
  const mesh = root.children[0];
  const kept = mesh.geometry.index.count / 3;
  assert.equal(kept, 12, `queda solo el cajón (${kept} triángulos)`);
  // Y monta el alza de muesca en la línea
  const rear = kitMeshes(root)[0];
  assert.ok(rear, 'alza de muesca');
  const b = new THREE.Box3().setFromObject(rear);
  assert.ok(Math.abs(b.max.y - IRON_LINES['glb:akm'].ry) < 1e-4, 'el borde de la muesca está en la línea');
});

test('granada GLB: la anilla fundida se recorta y se cambia por un pasador propio que se puede quitar', async () => {
  const { addGrenadePin, GRENADE_PIN_NAME } = await import('../client/js/player/ironSights.js');
  // Cuerpo de la granada y una "anilla" fundida a la izquierda de la espoleta (x < -0.02, y > 0.09)
  const body = new THREE.BoxGeometry(0.06, 0.08, 0.06).toNonIndexed();
  body.translate(0, 0.04, 0);
  const ring = new THREE.BoxGeometry(0.01, 0.02, 0.004).toNonIndexed();
  ring.translate(-0.03, 0.1, 0.012);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...body.attributes.position.array, ...ring.attributes.position.array]), 3));
  const root = new THREE.Group();
  root.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
  addGrenadePin(root, 'glb:grenade', same, noop);
  assert.equal(root.children[0].geometry.index.count / 3, 12, 'queda el cuerpo sin la anilla');
  const pin = root.getObjectByName(GRENADE_PIN_NAME);
  assert.ok(pin, 'pasador propio');
  const b = new THREE.Box3().setFromObject(pin);
  assert.ok(b.min.x < -0.035 && b.max.y > 0.11, 'la anilla nueva está donde estaba la original');
  // Otras granadas (v2) traen su pasador como pieza; las bombas de mecha no tienen
  const other = new THREE.Group();
  addGrenadePin(other, 'v2:bomba-tubo', same, noop);
  assert.equal(other.children.length, 0);
});
