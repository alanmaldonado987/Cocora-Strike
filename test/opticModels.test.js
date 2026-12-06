// test/opticModels.test.js
// Miras por código: cada una se construye, se apoya en el riel a su altura de montaje y tiene una silueta propia.
// Miras y silenciador GLB (CC0): medidas del contrato tomadas del modelo, retícula en el eje y pocas draw calls.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createOpticModel, OPTIC_MODEL_IDS, opticParts } from '../client/js/player/opticModels.js';
import { SIGHTS, ATTACHABLE_SIGHT_IDS, HUNTER_SCOPE_ZOOMS, adsTimeWithSight } from '../shared/sights.js';

const box = (o) => new THREE.Box3().setFromObject(o);

test('miras: todas tienen modelo, apoyan en el riel y miden lo de una mira real', () => {
  for (const id of [...ATTACHABLE_SIGHT_IDS, 'hunter_scope']) assert.ok(OPTIC_MODEL_IDS.includes(id), id);
  for (const id of OPTIC_MODEL_IDS) {
    const s = SIGHTS[id];
    const o = createOpticModel(s);
    assert.ok(o, id);
    const b = box(o);
    // La base toca el riel (y = -below) sin hundirse ni flotar
    assert.ok(Math.abs(b.min.y + o.userData.below) < 0.003, `${id}: base ${b.min.y.toFixed(3)} frente a -${o.userData.below}`);
    // Las de código, a la altura de montaje del catálogo; las GLB, a la medida en su malla (prueba de abajo)
    if (!o.userData.fromGlb) assert.equal(o.userData.below, s.mountHeightM, `${id}: altura de montaje`);
    const len = b.max.z - b.min.z;
    assert.ok(len > 0.035 && len < 0.36, `${id}: largo ${len.toFixed(3)}`);
    assert.ok(b.max.x - b.min.x < 0.09, `${id}: ancho`);
  }
});

test('miras: cada silueta es distinta (largo, ancho y alto)', () => {
  const dims = OPTIC_MODEL_IDS.map((id) => {
    const b = box(createOpticModel(SIGHTS[id]));
    return [id, b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
  });
  for (let i = 0; i < dims.length; i++) {
    for (let j = i + 1; j < dims.length; j++) {
      const d = Math.abs(dims[i][1] - dims[j][1]) + Math.abs(dims[i][2] - dims[j][2]) + Math.abs(dims[i][3] - dims[j][3]);
      assert.ok(d > 0.006, `${dims[i][0]} y ${dims[j][0]} casi iguales`);
    }
  }
  // Largos de referencia del prompt: punto rojo ~62 mm, holo ~95 mm, 4x ~150 mm, cazador ~320 mm
  const L = Object.fromEntries(dims.map(([id, , , l]) => [id, l]));
  assert.ok(L.red_dot < L.holo && L.holo < L.x4 && L.x4 < L.hunter_scope);
});

test('nocturna: a escala real (compacta, ~15 cm) y el ocular de goma se ve entero desde atrás (sin hueco ni recorte)', () => {
  const o = createOpticModel(SIGHTS.night);
  const b = box(o);
  const len = b.max.z - b.min.z;
  // Antes 20 cm con el ocular acampanado 3 cm detrás: en cadera tapaba media pantalla del M4 y se veía cortado
  assert.ok(len > 0.13 && len < 0.165, `largo ${len.toFixed(3)}`);
  assert.ok(b.max.y - b.min.y < 0.075, `alto ${(b.max.y - b.min.y).toFixed(3)}`);
  assert.ok(o.userData.rear < 0.09, `sobresale ${o.userData.rear.toFixed(3)} hacia atrás`);
  // Ocular: goma a dos caras (por dentro también) que no se abre más que el tubo, y una lente al fondo
  const meshes = [];
  o.traverse((m) => m.isMesh && meshes.push(m));
  const rearMeshes = meshes.filter((m) => new THREE.Box3().setFromObject(m).min.z < -o.userData.rear + 0.005);
  assert.ok(rearMeshes.length, 'ocular');
  for (const m of rearMeshes) {
    assert.equal(m.material.side, THREE.DoubleSide, `ocular a dos caras (${m.material.name || m.material.type})`);
    const mb = new THREE.Box3().setFromObject(m);
    assert.ok(mb.max.y - mb.min.y < 0.045, 'el ocular no se acampana más que el tubo');
  }
  const lens = meshes.find((m) => m.geometry.type === 'CircleGeometry' && m.position.z < 0);
  assert.ok(lens && lens.position.z > -o.userData.rear, 'lente del ocular dentro de la goma');
});

test('miras: retícula al infinito en las de 1x y en las abiertas; las abiertas ocultan el cuerpo al apuntar', () => {
  for (const id of ['red_dot', 'reflex', 'holo', 'x1_5', 'x2']) assert.ok(opticParts(createOpticModel(SIGHTS[id]))?.glass, id);
  for (const id of ['x2_5', 'x3', 'x4', 'night', 'hunter_scope']) assert.equal(opticParts(createOpticModel(SIGHTS[id]))?.glass, null, id);
  for (const id of ['x1_5', 'x2']) {
    assert.ok(SIGHTS[id].scope && !SIGHTS[id].open, `${id}: con la vista por la mira a pantalla completa`);
    const hide = opticParts(createOpticModel(SIGHTS[id])).adsHide;
    assert.ok(hide.length > 3, `${id}: oculta el cuerpo`);
  }
});

test('miras: tiempos de apuntado y zoom de la telescópica de cazador', () => {
  assert.equal(adsTimeWithSight(250, 'iron'), 250);
  assert.ok(adsTimeWithSight(250, 'x4') > adsTimeWithSight(250, 'x2') && adsTimeWithSight(250, 'x2') > adsTimeWithSight(250, 'red_dot'));
  assert.deepEqual(HUNTER_SCOPE_ZOOMS.map((z) => z.label), ['3X', '6X', '9X']);
  assert.ok(HUNTER_SCOPE_ZOOMS[0].fov > HUNTER_SCOPE_ZOOMS[2].fov);
  assert.ok(!ATTACHABLE_SIGHT_IDS.includes('hunter_scope'), 'la de cazador es de fábrica: no se recoge');
});

// ---------- miras y silenciador GLB ----------

/** Escena de un GLB de client/assets/models/attachments con GLTFLoader (en Node las texturas se cambian por una vacía). */
async function loadAttachment(file) {
  const buf = fs.readFileSync(new URL(`../client/assets/models/attachments/${file}.glb`, import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return gltf.scene;
}

/** Mira → GLB (plan 2026-12-05: x2_5 y x3 comparten la prismática; la 4x es la telescópica 6x). */
const GLB_SIGHTS = { red_dot: 'red_dot', holo: 'holo', x2_5: 'prism_3x', x3: 'prism_3x', x4: 'scope_6x' };

test('miras GLB: medidas del contrato tomadas del modelo, retícula en el eje y pocas draw calls', async () => {
  const optics = await import('../client/js/player/opticModels.js');
  assert.equal(typeof optics.registerOpticGltf, 'function', 'opticModels.js registra los GLB de las miras');
  for (const file of new Set(Object.values(GLB_SIGHTS))) optics.registerOpticGltf(file, await loadAttachment(file));
  const dims = {};
  for (const id of Object.keys(GLB_SIGHTS)) {
    const o = optics.createOpticModel(SIGHTS[id]);
    assert.ok(o?.userData.fromGlb, `${id}: usa el GLB`);
    const { below, rear, front } = o.userData;
    assert.ok(below > 0.02 && below < 0.06, `${id}: below ${below}`);
    assert.ok(rear > 0.02 && front > 0.02, `${id}: rear ${rear} front ${front}`);
    const b = box(o);
    assert.ok(Math.abs(b.min.y + below) < 1e-4, `${id}: la base toca el riel`);
    assert.ok(Math.abs(b.min.z + rear) < 1e-4 && Math.abs(b.max.z - front) < 1e-4, `${id}: rear/front = extremos del modelo`);
    assert.ok(b.max.x - b.min.x < 0.07, `${id}: ancho`);
    dims[id] = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
    // El vidrio del modelo está centrado en el eje óptico (origen del grupo)
    const lens = o.children.find((m) => m.isMesh && !m.userData.isReticle && (m.material.transparent || m.material.name === 'lens' || m.material.metalness >= 0.9));
    assert.ok(lens, `${id}: tiene vidrio`);
    const lb = new THREE.Box3().setFromObject(lens);
    const c = lb.getCenter(new THREE.Vector3());
    assert.ok(Math.abs(c.x) < 1e-4 && Math.abs(c.y) < 1e-4, `${id}: vidrio en el eje (${c.x.toFixed(4)}, ${c.y.toFixed(4)})`);
    // Pocas draw calls: las ~40 piezas del GLB fundidas por acabado (cuerpo, acero, goma), el vidrio y la retícula
    const meshes = [];
    o.traverse((m) => m.isMesh && meshes.push(m));
    assert.ok(meshes.length <= (id === 'x4' ? 10 : 4), `${id}: ${meshes.length} mallas`);
    const parts = optics.opticParts(o);
    if (id === 'red_dot' || id === 'holo') {
      // Retícula del juego en el vidrio, centrada en el eje y dentro del cuerpo
      const g = parts.glass;
      assert.ok(g?.userData.isReticle, `${id}: vidrio con retícula`);
      assert.ok(Math.abs(g.position.x) < 1e-6 && Math.abs(g.position.y) < 1e-6, `${id}: retícula en el eje`);
      assert.ok(g.position.z > -rear && g.position.z < front, `${id}: retícula entre -rear y front (${g.position.z.toFixed(4)})`);
      assert.ok(g.position.z < c.z, `${id}: retícula detrás del vidrio (lado del ojo)`);
    } else {
      assert.equal(parts.glass, null, `${id}: cerrada (se ve con la máscara)`);
    }
    if (id === 'x4') {
      // 4x de combate (tipo ACOG, ~15 cm): la telescópica 6x de 278 mm acortada a 16-18 cm, sin alejar el ojo
      assert.ok(b.max.z - b.min.z > 0.16 && b.max.z - b.min.z < 0.18, `x4: largo ${(b.max.z - b.min.z).toFixed(3)}`);
      assert.ok(rear < 0.09, `x4: rear ${rear.toFixed(3)} (la de código: 0.081)`);
      // Mira doble: micro punto rojo encima con su retícula
      assert.ok(o.userData.piggyY > 0.02 && o.userData.piggyY < 0.06, `x4: piggyY ${o.userData.piggyY}`);
      assert.ok(parts.glass2?.userData.isReticle, 'x4: retícula del micro punto rojo');
      assert.ok(Math.abs(parts.glass2.position.y - o.userData.piggyY) < 1e-6, 'x4: retícula del micro punto rojo en su eje');
      assert.ok(Math.abs(parts.glass2.position.z) < front, 'x4: micro punto rojo sobre el cuerpo');
    }
  }
  // Siluetas distintas y en el orden de tamaño de siempre
  const ids = Object.keys(dims);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const d = dims[ids[i]].reduce((a, v, k) => a + Math.abs(v - dims[ids[j]][k]), 0);
      assert.ok(d > 0.006, `${ids[i]} y ${ids[j]} casi iguales`);
    }
  }
  const hunter = box(optics.createOpticModel(SIGHTS.hunter_scope));
  assert.ok(dims.red_dot[2] < dims.holo[2] && dims.holo[2] < dims.x4[2] && dims.x4[2] < hunter.max.z - hunter.min.z);
  // Las demás siguen con su modelo por código
  for (const id of ['reflex', 'x1_5', 'x2', 'night', 'hunter_scope']) assert.ok(!optics.createOpticModel(SIGHTS[id]).userData.fromGlb, id);
});

test('miras GLB: el micro punto rojo de la 4x se coloca sobre el tubo con cualquier escala (o no hay plantilla GLB)', async () => {
  const optics = await import('../client/js/player/opticModels.js');
  const scope = await loadAttachment('scope_6x');
  for (const scale of [1, [0.9, 0.9, 0.62], [0.8, 0.8, 0.5], [1.1, 1.1, 0.75]]) {
    const t = optics.buildGlbOpticTemplate('x4', scope, { ...optics.OPTIC_GLB.x4, scale });
    assert.ok(t, `escala ${scale}`);
    const { piggy, rear, front } = t.info;
    const [w, h, y, z] = piggy.glass;
    for (const v of [piggy.y, w, h, y, z]) assert.ok(Number.isFinite(v), `escala ${scale}: posición del micro punto rojo finita`);
    // Sobre el tubo (por encima del eje y dentro del largo), entre el ocular y la torreta
    assert.ok(piggy.y > 0.015 && piggy.y < 0.07, `escala ${scale}: piggyY ${piggy.y}`);
    assert.ok(z > -rear && z < front * 0.3, `escala ${scale}: z ${z.toFixed(3)} entre -${rear.toFixed(3)} y la torreta`);
  }
  // Un GLB sin tubo donde apoyarlo no da plantilla (queda la de código, con su micro punto rojo)
  const t = optics.buildGlbOpticTemplate('x4', await loadAttachment('red_dot'), { ...optics.OPTIC_GLB.x4, glass: 'glassViolet' });
  assert.ok(t === null || [t.info.piggy.y, ...t.info.piggy.glass].every(Number.isFinite), 'sin NaN');
});

test('accesorios GLB: relieve del pack, piezas de acero aparte y ligeros (≤ 150 KB)', async () => {
  for (const file of ['red_dot', 'holo', 'prism_3x', 'scope_6x', 'suppressor']) {
    const kb = fs.statSync(new URL(`../client/assets/models/attachments/${file}.glb`, import.meta.url)).size / 1024;
    assert.ok(kb <= 150, `${file}: ${kb.toFixed(0)} KB`);
    const mats = new Map();
    (await loadAttachment(file)).traverse((o) => o.isMesh && mats.set(o.material.name, o.material));
    const body = [...mats.values()].find((m) => m.map && !['steel', 'rubber', 'bore'].includes(m.name));
    assert.ok(body?.normalMap, `${file}: cuerpo con relieve`);
    assert.ok(mats.get('steel')?.normalMap, `${file}: tornillos/tapas/collar de acero como material propio`);
  }
});

test('silenciador GLB: hacia +Z desde el collar, tapa en userData.capZ y una malla por acabado', async () => {
  // suppressorModel.js importa rutas absolutas del cliente ('/shared/...'): se resuelven contra la raíz del repo
  register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
  const sup = await import('../client/js/player/suppressorModel.js');
  assert.equal(typeof sup.registerSuppressorGltf, 'function', 'suppressorModel.js registra el GLB');
  const before = sup.createSuppressorModel('assault_rifle');
  assert.ok(Math.abs(before.userData.capZ - sup.PROCEDURAL_SUPPRESSOR_CAP_Z) < 1e-9, 'por código hasta que carga');
  assert.ok(sup.registerSuppressorGltf(await loadAttachment('suppressor')));
  for (const w of ['pistol', 'smg', 'assault_rifle']) {
    const g = sup.createSuppressorModel(w);
    g.updateMatrixWorld(true);
    const b = box(g);
    const meshes = g.children.filter((m) => m.isMesh);
    assert.ok(meshes.length <= 3, `${w}: ${meshes.length} mallas (cuerpo, collar de acero y ánima)`);
    // La tapa frontal (capZ, escalada por el largo del arma) es el extremo delantero; el collar arranca en el origen
    assert.ok(Math.abs(b.max.z - g.userData.capZ * g.scale.z) < 1e-4, `${w}: tapa en capZ`);
    assert.ok(b.min.z > -0.006 && b.min.z < 0.002, `${w}: arranca en el collar (${b.min.z.toFixed(4)})`);
    assert.ok(Math.abs(b.max.x + b.min.x) < 1e-3 && Math.abs(b.max.y + b.min.y) < 1e-3, `${w}: centrado en el ánima`);
  }
  const rifle = sup.createSuppressorModel('assault_rifle');
  assert.ok(rifle.userData.capZ > 0.14 && rifle.userData.capZ < 0.2, `largo de fusil ${rifle.userData.capZ}`);
});
