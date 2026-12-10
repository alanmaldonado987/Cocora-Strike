// M2 .50: el GLB trae el cuerpo y las dos patas del bípode por separado (tools/split_m2_legs.mjs) para plegarlas bajo el
// cañón al llevarla en brazos (player/m2Legs.js, soldierAvatar.js) y abrirlas al emplazarla (deployProps.js deforma las
// patas mirando todas las mallas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const GLB = new URL('../client/assets/models/weapons/m2_50cal.glb', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(`../client/js/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;

async function loadM2Legs() {
  const src = read('player/m2Legs.js').replace("from 'three'", `from '${threeUrl}'`);
  return { ...(await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`)), THREE: await import(threeUrl) };
}

test('GLB de la M2: cuerpo y dos patas con su bisagra y su pie; mismos vértices que el original y pequeño', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(fileURLToPath(GLB));
  const nodes = doc.getRoot().listNodes();
  const names = nodes.map((n) => n.getName()).sort();
  assert.deepEqual(names, ['m2_body', 'm2_leg_zn', 'm2_leg_zp']);
  let verts = 0;
  for (const n of nodes) verts += n.getMesh().listPrimitives()[0].getAttribute('POSITION').getCount();
  assert.equal(verts, 8057, 'los vértices del modelo original, repartidos');
  const body = nodes.find((n) => n.getName() === 'm2_body');
  for (const side of ['zp', 'zn']) {
    const leg = nodes.find((n) => n.getName() === `m2_leg_${side}`);
    assert.deepEqual(leg.getTranslation(), body.getTranslation(), 'mismo transform que el cuerpo');
    assert.deepEqual(leg.getScale(), body.getScale());
    const { m2Leg, hinge, foot } = leg.getExtras();
    assert.equal(m2Leg, 'front');
    assert.ok(hinge[1] > -0.25 && hinge[1] < -0.1, 'bisagra arriba, en la cabeza del bípode');
    assert.ok(foot[1] < -0.5, 'pie en el suelo');
    assert.equal(Math.sign(foot[2]), side === 'zp' ? 1 : -1, 'cada una a su lado');
  }
  assert.ok(fs.statSync(GLB).size < 200 * 1024, 'el modelo sigue siendo pequeño');
});

test('setM2LegFold: gira cada pata alrededor de su bisagra hasta su sitio plegada y vuelve a abrirla igual', async () => {
  const { setM2LegFold, m2LegsOf, M2_LEG_FOLD_FOOT, THREE } = await loadM2Legs();
  const model = new THREE.Group();
  const scale = 0.4788;
  const pos = new THREE.Vector3(0, 0.0017, 0.0002);
  const legs = [];
  for (const z of [1, -1]) {
    const leg = new THREE.Object3D();
    leg.position.copy(pos);
    leg.scale.setScalar(scale);
    leg.userData = { m2Leg: 'front', hinge: [-0.135, -0.175, 0.044 * z], foot: [-0.166, -0.566, 0.38 * z] };
    model.add(leg);
    legs.push(leg);
  }
  const body = new THREE.Object3D();
  body.position.copy(pos);
  body.scale.setScalar(scale);
  model.add(body);
  assert.equal(m2LegsOf(body), null, 'sin patas partidas: nada');
  const world = (leg, p) => {
    leg.updateMatrixWorld(true);
    return new THREE.Vector3().fromArray(p).applyMatrix4(leg.matrixWorld);
  };
  const open = legs.map((leg) => ({ hinge: world(leg, leg.userData.hinge), foot: world(leg, leg.userData.foot) }));
  assert.equal(setM2LegFold(model, 1), 2);
  legs.forEach((leg, i) => {
    const z = i === 0 ? 1 : -1;
    const h = world(leg, leg.userData.hinge);
    const f = world(leg, leg.userData.foot);
    assert.ok(h.distanceTo(open[i].hinge) < 1e-6, 'la bisagra no se mueve');
    assert.ok(Math.abs(f.distanceTo(h) - open[i].foot.distanceTo(open[i].hinge)) < 1e-6, 'la pata no cambia de largo');
    const want = new THREE.Vector3(M2_LEG_FOLD_FOOT.x, M2_LEG_FOLD_FOOT.y, z * M2_LEG_FOLD_FOOT.z).multiplyScalar(scale).add(pos);
    const dirWant = want.sub(h).normalize();
    assert.ok(f.clone().sub(h).normalize().dot(dirWant) > 0.9999, 'el pie, hacia su sitio plegada (bajo el cañón)');
    assert.ok(f.y > open[i].foot.y + 0.2, 'sube del suelo');
  });
  setM2LegFold(model, 0.5);
  setM2LegFold(model, 0);
  legs.forEach((leg, i) => {
    assert.ok(world(leg, leg.userData.foot).distanceTo(open[i].foot) < 1e-6, 'abierta, como venía');
    assert.ok(leg.position.distanceTo(pos) < 1e-9);
  });
});

test('soldierAvatar pliega la M2 llevada y la abre con el montaje; deployProps deforma las patas de todas las mallas', () => {
  const av = read('player/soldierAvatar.js');
  assert.match(av, /if \(m2\) setM2LegFold\(weapon, 1 - Math\.min\(1, st\.deployBlend \/ 0\.5\)\);/);
  const dp = read('player/deployProps.js');
  assert.match(dp, /cached = deformTripodGeometries\(meshes, level, spec\);/);
  assert.match(dp, /for \(const \{ pts \} of sets\) \{/);
  // Un material convertido por material de origen: cuerpo y patas comparten el toon (cocoraAssets.loadCocoraGltf)
  const assets = fs.readFileSync(new URL('../client/js/world/cocoraAssets.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(assets, /const converted = new Map\(\);[\s\S]*?if \(converted\.has\(src\)\) \{\n\s*o\.material = converted\.get\(src\);[\s\S]*?converted\.set\(src, o\.material\);/);
  // En primera persona y en el suelo, como viene (no se pliega al crear el arma)
  assert.doesNotMatch(read('player/weaponVariants.js'), /setM2LegFold/);
});
