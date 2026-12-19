// Registro de excepciones por personaje (rigRegistry.js), escala sin sombrero ni pelo (bodyScale) y centro de palma limpio
// (palmMeasure.js). Los 20 personajes reales: la cabeza (head_end) queda a la misma altura en el juego.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';
import { RIG_OVERRIDES, HEAD_END_GAME_M, rigOverrideFor } from '../client/js/player/rigRegistry.js';
import { palmCenter } from '../client/js/player/palmMeasure.js';
import { CHARACTER_VARIANTS } from '../client/js/player/characterModels.js';

await loadAvatars({ weapons: false });
const { soldierTemplateFor, bodyScale } = await import('../client/js/player/soldierAvatar.js');

test('rigRegistry: La Garra sin dedos; un personaje sin entrada no tiene excepciones', () => {
  assert.equal(rigOverrideFor('characters/character_garra.glb').fingers, false);
  assert.deepEqual(rigOverrideFor('characters/character_maga.glb'), {});
  for (const file of Object.keys(RIG_OVERRIDES)) assert.ok(file.startsWith('characters/'), file);
});

test('bodyScale: head_end manda sobre la caja (un sombrero no encoge el cuerpo) y heightFrom/scaleOverride lo cambian', () => {
  const scene = new THREE.Group();
  const end = new THREE.Object3D();
  end.name = 'head_end';
  end.position.y = 1.5;
  scene.add(end);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 2, 1)); // sombrero: la caja llega a 2 m
  assert.ok(Math.abs(bodyScale(scene, box) - HEAD_END_GAME_M / 1.5) < 1e-9);
  assert.ok(Math.abs(bodyScale(scene, box, { heightFrom: 'box' }) - 1.78 / 2) < 1e-9);
  assert.equal(bodyScale(scene, box, { scaleOverride: 0.5 }), 0.5);
  assert.ok(Math.abs(bodyScale(new THREE.Group(), box) - 1.78 / 2) < 1e-9, 'sin head_end: la caja completa');
});

test('palmCenter: una manga que cuelga de lado no corre el centro de la mano', () => {
  const pts = [];
  for (let i = 0; i < 200; i++) pts.push(((i % 5) - 2) * 0.1, 8 + (i % 7) * 0.5, ((i % 3) - 1) * 0.1); // mano
  for (let i = 0; i < 60; i++) pts.push(6 + (i % 4) * 0.2, 8 + (i % 7) * 0.5, 0); // manga a 6 unidades de lado
  const c = palmCenter(pts);
  assert.ok(Math.abs(c[0]) < 0.5, `x = ${c[0]}`);
  assert.equal(palmCenter([]), null);
});

for (const id of ['base', ...CHARACTER_VARIANTS.map((v) => v.id)]) {
  test(`cabeza: ${id} queda con head_end entre 1,73 y 1,78 m`, () => {
    const t = soldierTemplateFor(0, id);
    assert.ok(t, 'cargó (no cayó al soldado base)');
    t.scene.updateMatrixWorld(true);
    const y = t.scene.getObjectByName('head_end').getWorldPosition(new THREE.Vector3()).y * t.scale + t.offsetY;
    assert.ok(y >= 1.73 && y <= 1.78, `head_end a ${y.toFixed(3)} m`);
    assert.ok(Math.abs(t.mountPos.x) < 4 && t.mountPos.y > 5, `empuñadura ${t.mountPos.toArray().map((v) => v.toFixed(1))}`);
  });
}
