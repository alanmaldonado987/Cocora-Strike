// test/fpPackOptics.test.js
// Miras en los packs de primera persona con el rig de verdad (fpPackRig.FpPackRig construido en Node desde el GLB):
//  - la base de cada mira apoya sobre el arma o su montura (rayos contra la malla del pack en reposo), sin hundirse;
//  - el alza fija del M4 se pliega igual monte la óptica en reposo, a media recarga o disparando, sin astillas y sin
//    tocar el cajón;
//  - apuntando con el hierro y disparando (golpe del clip y retroceso por código), el plano cercano nunca corta el alza.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
// El fogonazo dibuja sus texturas en un canvas: en Node basta un canvas que no pinta nada
const noop = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : k === 'getImageData' || k === 'createImageData' ? (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : noop), set: () => true });
globalThis.document ??= /** @type {any} */ ({ createElement: () => ({ width: 64, height: 64, style: {}, getContext: () => ctx }), body: { appendChild: noop } });

const { FpPackRig } = await import('../client/js/player/fpPackRig.js');
// En Node no hay imágenes: las máscaras de la ropa de los brazos (fpArmsOutfit) "cargan" texturas vacías
const { setOutfitTextureLoader } = await import('../client/js/player/fpArmsOutfit.js');
setOutfitTextureLoader((url, onLoad) => {
  const t = new THREE.Texture();
  queueMicrotask(() => onLoad(t));
  return t;
});
const { OPTIC_SEATS } = await import('../client/js/player/opticMount.js');
const { createOpticModel } = await import('../client/js/player/opticModels.js');
const { adsRecoil, adsNearPlane } = await import('../client/js/player/adsView.js');
const { compatibleSights } = await import('../shared/sights.js');
const { WEAPONS } = await import('../shared/config.js');

const FP_DIR = new URL('../client/assets/models/fp/', import.meta.url);
const packs = JSON.parse(fs.readFileSync(new URL('packs.json', FP_DIR), 'utf8'));
const makeOptic = (spec) => createOpticModel(spec);

/** Rig de primera persona de una ranura, recién construido (pose de reposo = idle). */
async function loadRig(slot) {
  const buf = fs.readFileSync(new URL(packs.slots[slot].file, FP_DIR));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return new FpPackRig(slot, packs.slots[slot], gltf);
}

/** Matrices y huesos al día (las mallas con piel necesitan sus huesos para los rayos y los vértices). */
function refresh(rig) {
  rig.root.updateMatrixWorld(true);
  rig.scene.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.skeleton.update();
      o.computeBoundingSphere();
    }
  });
}

/** Mallas del arma del pack (sin los brazos) y la montura de la mira. */
function weaponTargets(rig) {
  const arms = new Set((rig.view.arms || []).map((a) => `fp_arms_${a}`));
  const out = rig.ownMeshes.filter((m) => !arms.has(m.material.name));
  if (rig.opticMount) out.push(rig.opticMount);
  return out;
}

const FIRE_SLOTS = ['pistol', 'revolver', 'shotgun', 'smg', 'assault_rifle', 'rifle'];

test('asiento medido: la base de cada mira apoya sobre el arma o su montura (toca y no se hunde) en cada pack', async () => {
  const ray = new THREE.Raycaster();
  for (const slot of FIRE_SLOTS) {
    const rig = await loadRig(slot);
    for (const id of compatibleSights(slot)) {
      rig.setSight(id, makeOptic);
      refresh(rig);
      const ob = rig.sightMount.obj;
      const down = new THREE.Vector3(0, -1, 0).transformDirection(ob.matrixWorld);
      const gaps = [];
      for (const x of [-0.008, 0, 0.008]) {
        // Pasos de 6.5 mm (no múltiplo del paso de 10 mm del Picatinny): caen en dientes y en ranuras
        for (const z of [-0.02, -0.0135, -0.007, -0.0005, 0.006, 0.0125, 0.019]) {
          // Mira achicada según el arma (opticMount.OPTIC_SCALE): `below` ya va escalado y el punto local también lo
          // escala la matriz; se sondea 3 cm (del mundo) sobre la base
          const sc = ob.userData.opticScale || 1;
          ray.set(ob.localToWorld(new THREE.Vector3(x, (-ob.userData.below + 0.03) / sc, z)), down);
          ray.far = 0.1;
          const h = ray.intersectObjects(weaponTargets(rig), false)[0];
          if (h) gaps.push(h.distance - 0.03);
        }
      }
      assert.ok(gaps.length >= 9, `${slot}/${id}: nada debajo de la mira`);
      const min = Math.min(...gaps);
      assert.ok(min > -0.0005, `${slot}/${id}: la base se hunde ${(-min * 1000).toFixed(1)} mm`);
      assert.ok(min < 0.0008, `${slot}/${id}: la base flota ${(min * 1000).toFixed(1)} mm`);
    }
  }
});

/** Índice de la malla del alza del M4 tras montar un punto rojo (copia del índice). */
function indexAfterOptic(rig) {
  rig.setSight('red_dot', makeOptic);
  const g = rig.scene.getObjectByName(OPTIC_SEATS.assault_rifle.foldIron.mesh).geometry;
  return Array.from(g.index.array);
}

test('alza del M4: se pliega igual con la óptica montada en reposo, a media recarga o disparando, sin astillas ni tocar el cajón', async () => {
  const spec = OPTIC_SEATS.assault_rifle.foldIron;
  const rest = await loadRig('assault_rifle');
  const full = rest.scene.getObjectByName(spec.mesh).geometry;
  // Posiciones en el espacio del rig en reposo (antes de mover nada)
  rest.scene.updateMatrixWorld(true);
  const mesh = rest.scene.getObjectByName(spec.mesh);
  const toRig = mesh.matrixWorld.clone();
  const pos = full.attributes.position;
  const P = (i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toRig);
  const atRest = indexAfterOptic(rest);

  // Mirando a media recarga y disparando (el arma del pack se mueve con el clip)
  const dt = 1 / 60;
  const reloading = await loadRig('assault_rifle');
  reloading.equip();
  for (let i = 0; i < 40; i++) reloading.update(dt, true, i / 80, { kind: 'empty', durationMs: 3000 });
  refresh(reloading);
  assert.ok(reloading.weaponNode.matrixWorld.equals(rest.weaponNode.matrixWorld) === false, 'el arma se movió con la recarga');
  assert.deepEqual(indexAfterOptic(reloading), atRest, 'a media recarga');
  const firing = await loadRig('assault_rifle');
  firing.equip();
  for (let i = 0; i < 40; i++) firing.update(dt, false, 0, null);
  firing.fire();
  for (let i = 0; i < 4; i++) firing.update(dt, false, 0, null);
  refresh(firing);
  assert.deepEqual(indexAfterOptic(firing), atRest, 'disparando');

  // Sin astillas: ningún triángulo que se queda tiene un vértice dentro de la caja del alza (por encima del lomo)
  const b = spec.box;
  const inBox = (v, m = 0) => v.x > b[0] - m && v.y > b[1] - m && v.z > b[2] - m && v.x < b[3] + m && v.y < b[4] + m && v.z < b[5] + m;
  const kept = new Set();
  for (let t = 0; t < atRest.length; t += 3) kept.add(`${atRest[t]},${atRest[t + 1]},${atRest[t + 2]}`);
  let removed = 0;
  for (let t = 0; t < full.index.count; t += 3) {
    const tri = [full.index.getX(t), full.index.getX(t + 1), full.index.getX(t + 2)];
    const vs = tri.map(P);
    if (kept.has(tri.join(','))) {
      assert.ok(!vs.some((v) => inBox(v)), `astilla del alza en ${vs[0].toArray().map((x) => x.toFixed(3))}`);
    } else {
      removed++;
      // El cajón entero: lo que se quita cabe en la caja del alza ampliada su margen
      assert.ok(vs.every((v) => inBox(v, spec.margin)), `se quitó un triángulo del cajón en ${vs[0].toArray().map((x) => x.toFixed(3))}`);
    }
  }
  assert.ok(removed > 200, `alza quitada (${removed} triángulos)`);
});

/** Vértices del arma del pack cerca del alza (espacio del rig en reposo) para seguirlos fotograma a fotograma. */
function rearSightVertices(rig) {
  refresh(rig);
  const r = rig.rear;
  const out = [];
  const v = new THREE.Vector3();
  for (const m of weaponTargets(rig)) {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      m.getVertexPosition(i, v);
      v.applyMatrix4(m.matrixWorld);
      if (Math.abs(v.x - r.x) < 0.012 && v.y > r.y - 0.012 && v.y < r.y + 0.025 && Math.abs(v.z - r.z) < 0.02) out.push([m, i]);
    }
  }
  return out;
}

test('apuntando con el hierro y disparando (M4 y AKM): el plano cercano nunca corta el alza (antes sí, en el AKM)', async () => {
  // Retroceso por código de viewmodel.triggerFire (fusil de asalto 0.042, AKM 0.05 por tiro, × PACK_VIEW.recoil)
  const SCALE = { assault_rifle: 0.042, rifle: 0.05 };
  const dt = 1 / 60;
  const v = new THREE.Vector3();
  const kick = [0, 0];
  let oldCut = 0;
  for (const slot of ['assault_rifle', 'rifle']) {
    const rig = await loadRig(slot);
    const sight = rearSightVertices(rig);
    assert.ok(sight.length > 10, `${slot}: alza`);
    const pivot = new THREE.Group();
    pivot.add(rig.root);
    rig.root.visible = true;
    rig.equip();
    const gap = Math.max(1, Math.round((WEAPONS[slot].fireRateMs / 1000) * 60));
    const k = SCALE[slot] * rig.view.recoil;
    let z = 0;
    let pitch = 0;
    let worst = Infinity;
    for (let f = 0; f < 120; f++) {
      if (f >= 30 && f < 90 && (f - 30) % gap === 0) {
        rig.fire();
        z = Math.min(0.12, z + k);
        pitch = Math.min(0.22, pitch + k * 1.1);
      }
      z *= Math.exp(-16 * dt);
      pitch *= Math.exp(-14 * dt);
      rig.update(dt, false, 0, null);
      for (const old of [false, true]) {
        // Pivote como viewmodel.update apuntando: pose de apuntado + retroceso (el de antes: entero)
        if (old) {
          kick[0] = z;
          kick[1] = pitch;
        } else adsRecoil(z, pitch, 1, kick);
        pivot.position.copy(rig.adsPos);
        pivot.position.z += kick[0];
        pivot.rotation.set(kick[1], 0, 0);
        rig.pose(1);
        pivot.updateMatrixWorld(true);
        refresh(rig);
        rig.sightRef.getWorldPosition(v);
        const near = old ? rig.adsNear : adsNearPlane(0.01, rig.adsNear, 1, rig.adsRelief, -v.z);
        let minDepth = Infinity;
        for (const [m, i] of sight) minDepth = Math.min(minDepth, -m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).z);
        if (old) {
          if (minDepth < near) oldCut++;
        } else worst = Math.min(worst, minDepth - near);
      }
    }
    assert.ok(worst > 0, `${slot}: el plano cercano corta el alza (${(worst * 1000).toFixed(1)} mm)`);
  }
  assert.ok(oldCut > 0, 'con el plano fijo y el retroceso entero de antes se cortaba');
});
