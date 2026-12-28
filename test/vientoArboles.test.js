// Viento de los árboles del Valle por vértice (client/js/world/treeSway.js): la base del tronco no se mueve, el tronco
// de los árboles gruesos se queda quieto y solo cede arriba, las palmas y la guadua cimbrean desde el pie, y las hojas
// tiemblan por su cuenta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../tools/lib/avatarNode.mjs';

const { TREE_SWAY, swayWeights, bakeSwayWeights } = await import('../client/js/world/treeSway.js');
const { UNITY_NATURE, preloadUnityNature, buildUnityNaturePrototypes } = await import('../client/js/world/unityNature.js');
const THREE = await import('three');

const w = (key, x, y, z, v, H = 10) => swayWeights(TREE_SWAY[key], x, y, z, v, H, [0, 0]);

test('la base de todos los árboles queda quieta', () => {
  for (const key of Object.keys(TREE_SWAY)) {
    assert.ok(UNITY_NATURE[key]?.wind, `${key} no es una especie con viento`);
    const [leaf, bend] = w(key, 0, 0, 0, 0);
    assert.equal(leaf, 0, `${key}: hoja en la base`);
    assert.equal(bend, 0, `${key}: la base se mueve`);
  }
});

test('árbol grueso: tronco quieto, hojas del atlas temblando y la copa cediendo poco', () => {
  for (const key of ['cloudTrees', 'jungleTrees']) {
    // Madera (mitad de arriba del atlas) a media altura: ni tiembla ni se dobla
    assert.deepEqual(w(key, 0.3, 3, 0, 0.2), [0, 0]);
    // Una hoja (mitad de abajo del atlas) a la misma altura: tiembla, sin doblarse
    assert.deepEqual(w(key, 2, 3, 1, 0.8), [1, 0]);
    // En la punta cede, pero mucho menos que el vaivén de antes (toda la altura)
    const top = w(key, 0, 10, 0, 0.2)[1];
    assert.ok(top > 1 && top < 3, `${key}: ${top}`);
  }
});

test('palma: el tronco cimbrea desde el pie y el penacho tiembla', () => {
  // Tronco a media altura, en el eje: sin temblor, algo doblado
  const [leafMid, bendMid] = w('waxPalms', 0, 5, 0, 0);
  assert.equal(leafMid, 0);
  assert.ok(bendMid > 0 && bendMid < 2);
  // Punta de una hoja del penacho, lejos del eje
  const [leafTip, bendTip] = w('waxPalms', 1.6, 9, 0.4, 0);
  assert.equal(leafTip, 1);
  assert.ok(bendTip > bendMid);
  // El eje del penacho (el cogollo) no tiembla: es tronco
  assert.equal(w('waxPalms', 0, 9, 0, 0)[0], 0);
  // Dobla con el cuadrado de la altura: a media altura, la cuarta parte que en la punta
  assert.ok(Math.abs(bendMid / w('waxPalms', 0, 10, 0, 0)[1] - 0.25) < 1e-9);
});

test('la guadua se dobla entera y sus hojas tiemblan menos que las de un árbol', () => {
  const [leaf, bend] = w('guadua', 0.5, 8, 0.2, 0);
  assert.ok(leaf > 0.4 && leaf < 1);
  assert.ok(bend > w('cloudTrees', 0.5, 8, 0.2, 0)[1]);
});

test('los pesos van por vértice, dos por cada uno', () => {
  const position = new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 5, 0, 2, 9, 0]), 3);
  const uv = new THREE.BufferAttribute(new Float32Array([0, 0.2, 0, 0.2, 0, 0.8]), 2);
  const out = bakeSwayWeights(position, uv, TREE_SWAY.jungleTrees, 10);
  assert.equal(out.length, 6);
  assert.deepEqual([out[0], out[1]], [0, 0]);
  assert.equal(out[4], 1);
  assert.ok(out[5] > 0);
  // Sin UV (un modelo sin textura): nada es hoja del atlas
  assert.equal(bakeSwayWeights(position, null, TREE_SWAY.jungleTrees, 10)[4], 0);
});

test('en los modelos de verdad: tronco sin temblor abajo y hojas arriba, también en la versión lejana', async () => {
  await preloadUnityNature();
  const made = [];
  const protos = buildUnityNaturePrototypes(
    {},
    (map, wind, leaf) => {
      const m = new THREE.MeshBasicMaterial();
      made.push({ wind, leaf });
      return m;
    },
    () => new THREE.MeshBasicMaterial()
  );
  // (sin prototipos procedurales para medir, solo salen las especies con altura propia)
  for (const key of ['jungleTrees', 'junglePalms', 'guadua', 'plantains']) {
    const p = protos[key];
    assert.ok(p, `${key} no cargó`);
    for (const g of [p.geo, p.lod].filter(Boolean)) {
      const a = g.attributes.aSway;
      assert.ok(a && a.itemSize === 2 && a.count === g.attributes.position.count, `${key}: sin aSway`);
      const H = p.geo.boundingBox.max.y;
      let low = 0;
      let lowLeaf = 0;
      let leaves = 0;
      let maxBend = 0;
      for (let i = 0; i < a.count; i++) {
        const y = g.attributes.position.getY(i);
        if (a.getX(i) > 0.5) leaves++;
        maxBend = Math.max(maxBend, a.getY(i));
        if (y < H * 0.05 && Math.hypot(g.attributes.position.getX(i), g.attributes.position.getZ(i)) < H * 0.04) {
          low++;
          if (a.getX(i) > 0.05 || a.getY(i) > H * 0.01) lowLeaf++;
        }
      }
      assert.ok(leaves > a.count * 0.03, `${key}: ${leaves} hojas de ${a.count} vértices`);
      assert.equal(lowLeaf, 0, `${key}: ${lowLeaf} de ${low} vértices del pie se mueven`);
      // La punta se dobla menos que con el vaivén de antes (toda la altura)
      assert.ok(maxBend > 0 && maxBend < H, `${key}: flexión ${maxBend.toFixed(2)} de ${H.toFixed(2)} m`);
    }
  }
  assert.ok(made.length > 0 && made.every((m) => m.leaf === true), 'los árboles piden el material de viento por vértice');
});
