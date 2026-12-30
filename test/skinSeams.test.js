// Costuras de la piel que se abren al animar (tools/lib/skinSeams.mjs): vértices repetidos en el mismo punto con pesos de
// brazo y de tronco, o de un muslo y del otro. Al mover el brazo o la pierna se separan y se ve el fondo por el hueco
// (bajo la axila, en la espalda, en la entrepierna). Se cierran con tools/close_skin_seams.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { findTornSeams, blendSeams, readSkinned, partOfBone } from '../tools/lib/skinSeams.mjs';
import { TWO_SIDED } from '../tools/lib/bodySides.mjs';
import { CHARACTER_VARIANTS, characterFile } from '../client/js/player/characterModels.js';

/**
 * Costuras abiertas que aún tiene cada cuerpo (revisado el 23 de diciembre de 2026). Solo pueden bajar: al cerrar las de
 * uno, ponerlo a 0. Sin entrada: 0.
 */
const PENDING = {
  selva: 10,
  oficial: 4,
  montana: 13,
  paisa: 51,
  guerrillero: 3,
  Abelardo: 4,
  Petro: 19,
  Uribe: 20,
  bollo: 17,
  drifter: 38,
  pibe: 149,
  novia: 108
};

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const file = (id) => new URL(`../client/assets/models/${characterFile(id)}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/%20/g, ' ');

for (const id of ['base', ...CHARACTER_VARIANTS.map((v) => v.id)]) {
  test(`costuras: ${id} no tiene más costuras abiertas en axilas y entrepierna que las pendientes`, async () => {
    const seams = findTornSeams(readSkinned(await io.read(file(id))));
    const limit = PENDING[id] ?? 0;
    assert.ok(seams.length <= limit, `${seams.length} costuras abiertas (pendientes: ${limit}); se cierran con node tools/close_skin_seams.mjs ${id}`);
  });
}

// Con una cara, por estos cuerpos se ve el fondo al animarse (axila que se dobla con el brazo arriba, costuras abiertas,
// prendas abiertas). El 19 de diciembre de 2026 una limpieza de los .glb los pasó a una cara y volvieron los huecos.
test('costuras: los cuerpos que dejan ver el fondo con una cara llevan material de dos caras', async () => {
  for (const id of TWO_SIDED) {
    const mats = (await io.read(file(id))).getRoot().listMaterials();
    assert.ok(mats.length > 0 && mats.every((m) => m.getDoubleSided()), `${id}: material de una cara; se arregla con node tools/ajustes_skins_p2.mjs ${id}`);
  }
});

test('costuras: se encuentran por zona y al mezclar los pesos las copias quedan iguales', () => {
  const names = ['Hips', 'Spine02', 'LeftArm', 'LeftUpLeg', 'RightUpLeg'];
  // 0-1: axila (brazo / tronco); 2-3: entrepierna; 4-5: repetidos con los mismos pesos (costura de UV, no se toca)
  const pos = new Float32Array([0.2, 1.2, 0, 0.2, 1.2, 0, 0, 0.7, 0, 0, 0.7, 0, 0, 1.78, 0, 0, 1.78, 0, 0, 0, 0]);
  const J = new Float32Array([2, 1, 0, 0, 1, 2, 0, 0, 3, 4, 0, 0, 4, 3, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  const W = new Float32Array([0.8, 0.2, 0, 0, 0.9, 0.1, 0, 0, 0.7, 0.3, 0, 0, 0.7, 0.3, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const body = { pos, J, W, names };
  const seams = findTornSeams(body);
  assert.deepEqual(seams.map((s) => s.zone).sort(), ['axilas', 'entrepierna']);
  assert.equal(findTornSeams(body, { zones: ['axilas'] }).length, 1);
  const out = blendSeams(body, seams);
  const w = (v) => {
    const m = {};
    for (let k = 0; k < 4; k++) if (out.W[v * 4 + k] > 0) m[out.J[v * 4 + k]] = +out.W[v * 4 + k].toFixed(4);
    return m;
  };
  assert.deepEqual(w(0), w(1));
  assert.deepEqual(w(0), { 2: 0.45, 1: 0.55 });
  assert.deepEqual(w(2), w(3));
  assert.equal(findTornSeams({ ...body, ...out }).length, 0, 'cerradas');
  assert.equal(W[0], Math.fround(0.8), 'no cambia los de entrada');
  assert.equal(partOfBone('RightForeArm'), 2);
  assert.equal(partOfBone('neck'), 5);
});
