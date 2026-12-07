// test/fpGripPoses.test.js
// Brazos del pack sin arma (client/assets/models/fp/arms.glb, tools/import_fp_pack.mjs arms) y poses de dedos por tipo
// de agarre (client/js/player/fpGripPoses.js, medidas con tools/measure_fp_grips.mjs): el GLB trae el esqueleto con los
// dedos completos y packs.json el marco del arma quitada; cada pose medida es la del clip del pack en ese instante (los
// GLB del subfusil y del revólver comparten el esqueleto de arms.glb) y los agarres compuestos cierran la mano.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  FINGER_BONES, FINGER_GROUPS, POSE_SOURCES, SOURCE_POSES, POSE_RECIPES, GRIP_POSES, GAME_GRIPS, composePose, gripPoseName,
  stepPose, slerpAt
} from '../client/js/player/fpGripPoses.js';

const FP_DIR = new URL('../client/assets/models/fp/', import.meta.url);
const packs = JSON.parse(fs.readFileSync(new URL('packs.json', FP_DIR), 'utf8'));
const strip = (n) => n.replace(/_\d+$/, '');

const cache = new Map();
/** GLB de client/assets/models/fp (en Node las imágenes se cambian por texturas vacías). */
function loadGlb(file) {
  if (!cache.has(file)) {
    const buf = fs.readFileSync(new URL(file, FP_DIR));
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(() => ({ name: 'node_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
    cache.set(file, loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), ''));
  }
  return cache.get(file);
}

/** Ángulo (rad) entre el cuaternión i de dos poses (2·atan2(|a−b|, |a+b|): estable cerca de 0 también en float32). */
function angleAt(a, b, i) {
  const o = i * 4;
  const s = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3] < 0 ? -1 : 1;
  let dm = 0, dp = 0;
  for (let k = 0; k < 4; k++) {
    dm += (a[o + k] - s * b[o + k]) ** 2;
    dp += (a[o + k] + s * b[o + k]) ** 2;
  }
  return 2 * Math.atan2(Math.sqrt(dm), Math.sqrt(dp));
}
const flat = (pose) => Float32Array.from(pose.flat());

test('arms.glb: ligero, esqueleto de dos brazos con los dedos completos y sin arma', async () => {
  const meta = packs.arms;
  assert.ok(meta, 'packs.json sin "arms"');
  const bytes = fs.statSync(new URL(meta.file, FP_DIR)).size;
  assert.ok(bytes <= 1024 * 1024, `${meta.file}: ${(bytes / 1048576).toFixed(2)} MB`);
  assert.equal(bytes, meta.bytes, 'bytes de packs.json');
  assert.ok(meta.author && meta.license && meta.url, 'faltan los créditos');
  const gltf = await loadGlb(meta.file);
  for (const p of ['R', 'L']) {
    for (const b of ['arm', 'elbow', 'wrist', ...FINGER_BONES]) assert.ok(gltf.scene.getObjectByName(`${p}_${b}`)?.isBone, `falta el hueso ${p}_${b}`);
  }
  let skinned = 0;
  gltf.scene.traverse((o) => {
    if (o.isSkinnedMesh) {
      skinned++;
      assert.deepEqual(o.skeleton.bones.map((b) => b.name), meta.bones, 'huesos de packs.json');
    } else if (o.isMesh) {
      assert.fail(`malla rígida ${o.name}: el arma del pack debería haberse quitado`);
    }
  });
  assert.equal(skinned, 1, 'una sola malla con piel (los brazos)');
  assert.equal(gltf.animations.length, 0, 'sin clips: los mueve el código');
  // Marco del arma quitada: unitario, +Z del arma hacia -Z de la cámara (la boca lejos), delante y abajo a la derecha
  const q = new THREE.Quaternion().fromArray(meta.weapon.quaternion);
  assert.ok(Math.abs(q.length() - 1) < 1e-4);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  assert.ok(fwd.z < -0.95, `el arma mira a ${fwd.toArray()}`);
  const [x, y, z] = meta.weapon.position;
  assert.ok(x > 0 && y < 0 && z < 0, `arma en ${meta.weapon.position}`);
});

test('arms.glb: el reposo es el quieto del subfusil (las manos cerradas como en smg.glb)', async () => {
  const arms = await loadGlb(packs.arms.file);
  const smg = await loadGlb(packs.slots.smg.file);
  const bones = new Map();
  smg.scene.traverse((o) => o.isBone && bones.set(strip(o.name), o));
  for (const p of ['R', 'L']) {
    for (const b of ['elbow', 'wrist', ...FINGER_BONES]) {
      const a = arms.scene.getObjectByName(`${p}_${b}`).quaternion;
      const s = bones.get(`${p}_${b}`).quaternion;
      assert.ok(a.angleTo(s) < 1e-3, `${p}_${b}: ${a.angleTo(s)} rad`);
    }
  }
});

test('poses medidas: 16 cuaterniones unitarios por mano, de cada fuente', () => {
  assert.deepEqual(Object.keys(SOURCE_POSES).sort(), Object.keys(POSE_SOURCES).sort());
  for (const [name, sides] of Object.entries(SOURCE_POSES)) {
    for (const side of ['R', 'L']) {
      const pose = sides[side];
      assert.equal(pose.length, FINGER_BONES.length, `${name}/${side}`);
      for (const q of pose) assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-3, `${name}/${side}: ${q}`);
    }
  }
});

test('poses medidas: coinciden con el clip del pack en su instante (y la mano estirada con la piel de arms.glb)', async () => {
  for (const [name, src] of Object.entries(POSE_SOURCES)) {
    const gltf = await loadGlb(src.file);
    const bones = new Map();
    gltf.scene.traverse((o) => o.isBone && bones.set(strip(o.name), o));
    if (src.clip) {
      const clip = gltf.animations.find((c) => c.name === src.clip);
      assert.ok(clip, `${src.file} sin clip ${src.clip}`);
      assert.ok(src.t >= 0 && src.t <= clip.duration, `${name}: instante fuera del clip`);
      const mixer = new THREE.AnimationMixer(gltf.scene);
      const a = mixer.clipAction(clip);
      a.play();
      mixer.setTime(src.t);
      for (const side of ['R', 'L']) {
        FINGER_BONES.forEach((b, i) => {
          const got = bones.get(`${side}_${b}`).quaternion;
          const want = new THREE.Quaternion().fromArray(SOURCE_POSES[name][side][i]);
          // Pistas comprimidas (meshopt, 16 bits): ~0.1° de diferencia
          const err = angleAt(got.toArray(), want.toArray(), 0);
          assert.ok(err < 5e-3, `${name} ${side}_${b}: ${err} rad`);
        });
      }
      mixer.stopAllAction();
      mixer.uncacheRoot(gltf.scene);
    } else {
      // Pose de unión: giro local de cada hueso de la piel (matrices inversas)
      let skel = null;
      gltf.scene.traverse((o) => { if (o.isSkinnedMesh) skel = o.skeleton; });
      const bind = new Map(skel.bones.map((b, i) => [b, skel.boneInverses[i].clone().invert()]));
      for (const side of ['R', 'L']) {
        FINGER_BONES.forEach((b, i) => {
          const bone = bones.get(`${side}_${b}`);
          const local = bind.get(bone.parent).clone().invert().multiply(bind.get(bone));
          const q = new THREE.Quaternion();
          local.decompose(new THREE.Vector3(), q, new THREE.Vector3());
          const want = new THREE.Quaternion().fromArray(SOURCE_POSES[name][side][i]);
          // La matriz inversa en float32 deja ~0.3° de diferencia con la medida en doble precisión
          const err = angleAt(q.toArray(), want.toArray(), 0);
          assert.ok(err < 0.01, `${name} ${side}_${b}: ${err} rad`);
        });
      }
    }
  }
});

test('agarres: todas las recetas se componen y los nombres del juego llevan a un agarre que existe', () => {
  for (const name of Object.keys(POSE_RECIPES)) {
    for (const side of ['R', 'L']) {
      const q = GRIP_POSES[name][side];
      assert.equal(q.length, FINGER_BONES.length * 4);
      for (let i = 0; i < FINGER_BONES.length; i++) assert.ok(Math.abs(Math.hypot(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]) - 1) < 1e-4);
    }
  }
  for (const side of ['R', 'L']) {
    for (const [game, own] of Object.entries(GAME_GRIPS[side])) {
      assert.ok(GRIP_POSES[own], `${game} -> ${own}`);
      assert.equal(gripPoseName(game, side), own);
    }
    assert.equal(gripPoseName('lighter', side), 'lighter');
    assert.equal(gripPoseName('no-existe', side), 'relaxed');
  }
});

test('agarres: la empuñadura cierra los dedos respecto a la mano estirada y la suelta queda en medio', () => {
  const flatR = GRIP_POSES.open.R;
  const rifle = GRIP_POSES.rifle.R;
  const relaxed = GRIP_POSES.relaxed.R;
  // Cierre de un dedo: la suma de los giros de sus falanges
  const curl = (a, b, f) => FINGER_GROUPS[f].reduce((sum, i) => sum + angleAt(a, b, i), 0);
  for (const f of ['middle', 'ring', 'pink']) {
    const closed = curl(flatR, rifle, f);
    assert.ok(closed > 0.5, `${f}: empuñadura a ${closed.toFixed(2)} rad de la mano abierta`);
    const mid = curl(flatR, relaxed, f);
    assert.ok(mid > 0.1 * closed && mid < 0.9 * closed, `${f}: suelta ${mid.toFixed(2)} de ${closed.toFixed(2)}`);
  }
});

test('composePose: una capa de un dedo solo cambia ese dedo; stepPose llega al objetivo', () => {
  const base = composePose([['mag']], 'L');
  const lighter = composePose([['mag'], ['pinch', 1, 'thumb']], 'L');
  const pinch = flat(SOURCE_POSES.pinch.L);
  for (let i = 0; i < FINGER_BONES.length; i++) {
    if (FINGER_GROUPS.thumb.includes(i)) assert.ok(angleAt(lighter, pinch, i) < 1e-4, `pulgar ${i}`);
    else assert.ok(angleAt(lighter, base, i) < 1e-6, `dedo ${i} cambió`);
  }
  const cur = Float32Array.from(GRIP_POSES.open.R);
  const target = GRIP_POSES.rifle.R;
  const before = angleAt(cur, target, 7);
  stepPose(cur, target, 0.5);
  const half = angleAt(cur, target, 7);
  assert.ok(Math.abs(half - before / 2) < 0.01, `mitad: ${half} de ${before}`);
  stepPose(cur, target, 1);
  for (let i = 0; i < FINGER_BONES.length; i++) assert.ok(angleAt(cur, target, i) < 1e-4);
  // slerpAt por el camino corto aunque el cuaternión venga con el signo cambiado
  const a = Float32Array.from([0, 0, 0, 1]);
  const b = Float32Array.from([0, 0, -Math.SQRT1_2, -Math.SQRT1_2]); // 90° en Z, con signo cambiado
  slerpAt(a, a, b, 0, 0.5);
  assert.ok(Math.abs(2 * Math.acos(Math.abs(a[3])) - Math.PI / 4) < 1e-6);
});

test('agarres: la mano que suelta el explosivo (release) queda más abierta que la abierta de siempre', () => {
  // Distancia angular total de los dedos a la empuñadura cerrada (rifle): más lejos = más abierta
  const far = (q) => {
    const r = GRIP_POSES.rifle.R;
    let sum = 0;
    for (let i = 0; i < FINGER_BONES.length; i++) {
      const d = Math.abs(q[i * 4] * r[i * 4] + q[i * 4 + 1] * r[i * 4 + 1] + q[i * 4 + 2] * r[i * 4 + 2] + q[i * 4 + 3] * r[i * 4 + 3]);
      sum += 2 * Math.acos(Math.min(1, d));
    }
    return sum;
  };
  assert.ok(GRIP_POSES.release, 'existe');
  assert.ok(far(GRIP_POSES.release.R) > far(GRIP_POSES.open.R) * 1.25, `${far(GRIP_POSES.release.R)} vs ${far(GRIP_POSES.open.R)}`);
});

// ---- Tarea 16: puños de los vehículos (volante, manubrio, palancas) ----
test('espejo: la mano derecha reflejada (x, −y, −z, w) es la izquierda (pose de unión, mismo giro salvo signo)', () => {
  const m = composePose([['flat@R']], 'L');
  const l = composePose([['flat']], 'L');
  for (let i = 0; i < FINGER_BONES.length; i++) {
    const d = Math.abs(m[i * 4] * l[i * 4] + m[i * 4 + 1] * l[i * 4 + 1] + m[i * 4 + 2] * l[i * 4 + 2] + m[i * 4 + 3] * l[i * 4 + 3]);
    assert.ok(d > 0.9999, `${FINGER_BONES[i]}: ${d}`);
  }
  assert.throws(() => composePose([['flat@X']], 'L'), /espejo/);
});

test('agarres de los vehículos: puño igual en las dos manos (espejo) y la maneta con índice y medio abiertos', () => {
  for (const name of ['grip', 'lever']) assert.ok(GRIP_POSES[name], name);
  // El puño de la izquierda es el de la derecha reflejado: mismos ángulos de cierre en cada falange
  const ang = (q, i) => 2 * Math.acos(Math.min(1, Math.abs(q[i * 4 + 3])));
  for (let i = 0; i < FINGER_BONES.length; i++) {
    assert.ok(Math.abs(ang(GRIP_POSES.grip.R, i) - ang(GRIP_POSES.grip.L, i)) < 1e-4, FINGER_BONES[i]);
  }
  // Maneta: índice y medio más abiertos que en el puño (hacia la mano estirada); anular y meñique igual de cerrados
  const flat = composePose([['flat']], 'R');
  const toFlat = (pose, i) => {
    const o = i * 4;
    return Math.abs(pose[o] * flat[o] + pose[o + 1] * flat[o + 1] + pose[o + 2] * flat[o + 2] + pose[o + 3] * flat[o + 3]);
  };
  for (const f of ['point', 'middle']) {
    for (const i of FINGER_GROUPS[f]) assert.ok(toFlat(GRIP_POSES.lever.R, i) > toFlat(GRIP_POSES.grip.R, i) + 1e-3, `${f} ${i}`);
  }
  for (const i of [...FINGER_GROUPS.ring, ...FINGER_GROUPS.pink]) assert.deepEqual([...GRIP_POSES.lever.R.subarray(i * 4, i * 4 + 4)], [...GRIP_POSES.grip.R.subarray(i * 4, i * 4 + 4)]);
});
