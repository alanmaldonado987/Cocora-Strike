// Pesos de la piel en la muñeca de los 20 personajes (tools/lib/wristWeights.mjs): el peso de la mano empieza en la
// muñeca, en una franja corta. Si sube por el antebrazo, al doblar la mano se dobla medio antebrazo (le pasaba a la
// ejecutiva y al brazo izquierdo del guerrillero). Si falla: node tools/fix_munecas.mjs <id>. Los de WRIST_EXCEPTIONS
// (la novia) no se miden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { measureWrists, bodyFrame, fixWrist, WRIST_LIMITS, WRIST_EXCEPTIONS } from '../tools/lib/wristWeights.mjs';
import { CHARACTER_VARIANTS, characterFile } from '../client/js/player/characterModels.js';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const IDS = ['base', ...CHARACTER_VARIANTS.map((c) => c.id)];

for (const id of IDS) {
  test(`muñecas de ${id}: el peso de la mano no sube por el antebrazo`, { skip: WRIST_EXCEPTIONS[id] }, async () => {
    const m = measureWrists(await io.read(path.resolve('client/assets/models', characterFile(id))));
    for (const [side, x] of Object.entries(m)) {
      const lado = side === 'Left' ? 'izquierda' : 'derecha';
      assert.ok(x.handUp10 <= WRIST_LIMITS.handUp10, `${id}, ${lado}: la mano mueve el 10 % hasta ${x.handUp10} cm antes de la muñeca`);
      assert.ok(x.handUp50 <= WRIST_LIMITS.handUp50, `${id}, ${lado}: la mano mueve el 50 % hasta ${x.handUp50} cm antes de la muñeca`);
    }
    assert.ok(m.Left && m.Right, `${id}: no se encontraron los dos antebrazos`);
  });
}

/** Brazo de prueba: codo en x = 0, muñeca en x = 0,25 m, cabeza a 1,744 m; anillos de vértices con pesos dados. */
function armDoc(weightAt) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const names = ['Hips', 'head_end', 'LeftForeArm', 'LeftHand'];
  const at = [[0, 1, 0], [0, 1.744, 0], [0, 1.4, 0], [0.25, 1.4, 0]];
  const joints = names.map((n, i) => doc.createNode(n).setTranslation(at[i]));
  const ibm = new Float32Array(names.length * 16);
  at.forEach(([x, y, z], i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1], i * 16));
  const skin = doc.createSkin().setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buf));
  for (const j of joints) skin.addJoint(j);
  const pos = [0, 0, 0], J = [0, 0, 0, 0], W = [1, 0, 0, 0];
  for (let x = 0.02; x <= 0.4; x += 0.01) {
    for (let a = 0; a < 6; a++) {
      pos.push(x, 1.4 + 0.03 * Math.cos(a), 0.03 * Math.sin(a));
      const h = weightAt(x);
      J.push(3, 2, 0, 0);
      W.push(h, 1 - h, 0, 0);
    }
  }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(new Uint16Array(J)).setBuffer(buf))
    .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(W)).setBuffer(buf));
  doc.createNode('cuerpo').setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin);
  return doc;
}

test('corrección de la muñeca: la mano que sube por el antebrazo pasa al antebrazo y repetirla no cambia nada', () => {
  // Peso de la mano en rampa desde la mitad del antebrazo (como el guerrillero)
  const doc = armDoc((x) => Math.max(0, Math.min(1, (x - 0.12) / 0.16)));
  const before = measureWrists(doc).Left;
  assert.ok(before.handUp10 > 10, `la rampa debía subir por el antebrazo (${before.handUp10} cm)`);
  assert.ok(fixWrist(bodyFrame(doc), 'Left') > 0);
  const after = measureWrists(doc).Left;
  assert.ok(after.ok, `tras corregir: 10 % a ${after.handUp10} cm, 50 % a ${after.handUp50} cm`);
  // Los pesos siguen sumando 1 y la mano, pasada la muñeca, sigue siendo de la mano
  const W = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('WEIGHTS_0');
  const P = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('POSITION');
  const w = [], p = [];
  for (let v = 0; v < W.getCount(); v++) {
    W.getElement(v, w);
    assert.ok(Math.abs(w[0] + w[1] + w[2] + w[3] - 1) < 1e-5);
    if (P.getElement(v, p)[0] > 0.3) assert.equal(w[0], 1);
  }
  assert.equal(fixWrist(bodyFrame(doc), 'Left'), 0);
});
