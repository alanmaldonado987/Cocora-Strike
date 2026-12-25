// tools/build_mixamo_loco.mjs
// Locomoción en 8 direcciones del paquete «Rifle 8-Way Locomotion Pack» de Mixamo (caminar, correr y esprintar con fusil)
// -> client/assets/models/characters/soldier_loco8.anim.glb (esqueleto de 24 huesos con los nombres de Meshy, como los
// demás .anim.glb) y client/js/player/loco8.data.js (velocidad, dirección y duración de cada clip).
//
// Cada .fbx trae el esqueleto de Mixamo (mixamorig:Hips...) y un clip con el avance en la cadera. Por cada fotograma se
// toma la orientación en el mundo de cada hueso y se expresa respecto a su padre de Meshy (como tools/build_ual_anims.mjs).
// El avance de la cadera se mide (es la velocidad real del clip) y se quita: en el juego los clips van en el sitio.
// El reposo es el de «X Bot.fbx» (pose T). clipRetarget.js adapta los clips a cada cuerpo a partir de ese reposo.
//
// Uso: node tools/build_mixamo_loco.mjs <carpeta del paquete> [--solo-medir]
//   El paquete se baja de mixamo.com con cuenta de Adobe (FBX Binary, con piel, 30 fps, sin reducción). No va en git.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

/** Hueso de Meshy -> [hueso de Mixamo (sin «mixamorig»), padre en Meshy]. De padres a hijos. */
export const MIXAMO_BONE_MAP = Object.freeze([
  ['Hips', 'Hips', null],
  ['Spine02', 'Spine', 'Hips'],
  ['Spine01', 'Spine1', 'Spine02'],
  ['Spine', 'Spine2', 'Spine01'],
  ['neck', 'Neck', 'Spine'],
  ['Head', 'Head', 'neck'],
  ['LeftShoulder', 'LeftShoulder', 'Spine'],
  ['LeftArm', 'LeftArm', 'LeftShoulder'],
  ['LeftForeArm', 'LeftForeArm', 'LeftArm'],
  ['LeftHand', 'LeftHand', 'LeftForeArm'],
  ['RightShoulder', 'RightShoulder', 'Spine'],
  ['RightArm', 'RightArm', 'RightShoulder'],
  ['RightForeArm', 'RightForeArm', 'RightArm'],
  ['RightHand', 'RightHand', 'RightForeArm'],
  ['LeftUpLeg', 'LeftUpLeg', 'Hips'],
  ['LeftLeg', 'LeftLeg', 'LeftUpLeg'],
  ['LeftFoot', 'LeftFoot', 'LeftLeg'],
  ['LeftToeBase', 'LeftToeBase', 'LeftFoot'],
  ['RightUpLeg', 'RightUpLeg', 'Hips'],
  ['RightLeg', 'RightLeg', 'RightUpLeg'],
  ['RightFoot', 'RightFoot', 'RightLeg'],
  ['RightToeBase', 'RightToeBase', 'RightFoot']
]);

/** Marchas y direcciones: clave en el juego -> palabra en el nombre del archivo. Grados hacia la izquierda desde el frente. */
export const GAITS = Object.freeze(['walk', 'run', 'sprint', 'crouch']);
/** Palabras del nombre del archivo de cada marcha (agachado: «walk crouching forward.fbx»). */
const GAIT_FILE = Object.freeze({ walk: 'walk', run: 'run', sprint: 'sprint', crouch: 'walk crouching' });
/** Reposos sin avance: clave en el juego -> archivo. */
/**
 * Clips de una sola pasada, con el desplazamiento de la cadera tal cual: las muertes según de dónde viene el tiro (de
 * frente cae hacia atrás, por la espalda hacia delante...). La de la izquierda no viene: el juego la saca en espejo de la
 * de la derecha. (El reposo agachado del paquete no se importa: es una rodilla en tierra, 20 cm más bajo que el paso.)
 */
export const ONE_SHOTS = Object.freeze([
  ['mx_death_front', 'death from the front'],
  ['mx_death_back', 'death from the back'],
  ['mx_death_right', 'death from right'],
  ['mx_death_head_front', 'death from front headshot'],
  ['mx_death_head_back', 'death from back headshot'],
  ['mx_death_crouch_head', 'death crouching headshot front']
]);
export const DIRS = Object.freeze([
  ['f', 'forward', 0],
  ['fl', 'forward left', 45],
  ['l', 'left', 90],
  ['bl', 'backward left', 135],
  ['b', 'backward', 180],
  ['br', 'backward right', -135],
  ['r', 'right', -90],
  ['fr', 'forward right', -45]
]);
export const clipName = (gait, dir) => `mx_${gait}_${dir}`;

const SAMPLE_FPS = 30;
const loader = new FBXLoader();

function loadFbx(file) {
  const b = fs.readFileSync(file);
  const root = loader.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  const bones = new Map();
  root.traverse((o) => {
    const n = o.name.replace(/^mixamorig:?/, '');
    if (o.isBone && !bones.has(n)) bones.set(n, o);
  });
  for (const [, src] of MIXAMO_BONE_MAP) if (!bones.has(src)) throw new Error(`${path.basename(file)}: falta el hueso ${src}`);
  return { root, bones, clip: root.animations[0] || null };
}

/** Matriz de mundo de cada hueso de Mixamo del mapa, con los nombres de Meshy. */
function worldOf(src) {
  src.root.updateMatrixWorld(true);
  const world = new Map();
  for (const [bone, name] of MIXAMO_BONE_MAP) world.set(bone, src.bones.get(name).matrixWorld.clone());
  return world;
}

/** Rotación local de cada hueso respecto a su padre de Meshy y posición de la cadera (unidades del archivo). */
function poseOf(world) {
  const rot = new Map();
  const q = new Map();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  for (const [bone] of MIXAMO_BONE_MAP) {
    const w = new THREE.Quaternion();
    world.get(bone).decompose(p, w, s);
    q.set(bone, w);
  }
  for (const [bone, , parent] of MIXAMO_BONE_MAP) {
    const r = q.get(bone).clone();
    if (parent) r.premultiply(q.get(parent).clone().invert());
    rot.set(bone, r);
  }
  return { rot, hips: new THREE.Vector3().setFromMatrixPosition(world.get('Hips')) };
}

/** Muestrea el clip de un .fbx a SAMPLE_FPS: rotaciones de Meshy y cadera en metros (con su avance). */
function sampleClip(src, unit) {
  const duration = src.clip.duration;
  const mixer = new THREE.AnimationMixer(src.root);
  mixer.clipAction(src.clip).play();
  const n = Math.max(2, Math.round(duration * SAMPLE_FPS) + 1);
  const T = new Float32Array(n);
  const rotV = new Map(MIXAMO_BONE_MAP.map(([b]) => [b, new Float32Array(n * 4)]));
  const hipsV = new Float32Array(n * 3);
  const prev = new Map();
  for (let i = 0; i < n; i++) {
    // (el último fotograma un pelo antes del final: en `duration` exacto el mixer vuelve al principio)
    const t = Math.min((duration * i) / (n - 1), duration - 1e-4);
    T[i] = (duration * i) / (n - 1);
    mixer.setTime(t);
    const pose = poseOf(worldOf(src));
    for (const [bone, q] of pose.rot) {
      const p = prev.get(bone);
      if (p && p.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      prev.set(bone, q);
      q.toArray(rotV.get(bone), i * 4);
    }
    pose.hips.multiplyScalar(unit).toArray(hipsV, i * 3);
  }
  return { duration, n, T, rotV, hipsV };
}

async function main() {
  const args = process.argv.slice(2);
  const onlyMeasure = args.includes('--solo-medir');
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) {
    console.error('Uso: node tools/build_mixamo_loco.mjs <carpeta del paquete> [--solo-medir]');
    process.exit(1);
  }
  const file = (name) => {
    const f = path.join(dir, `${name}.fbx`);
    if (!fs.existsSync(f)) throw new Error(`falta ${name}.fbx en el paquete`);
    return f;
  };

  // Reposo: el personaje en pose T. Los .fbx de Mixamo van en centímetros: todo se pasa a metros
  const rest = loadFbx(file('X Bot'));
  const restWorld = worldOf(rest);
  const restPose = poseOf(restWorld);
  const unit = restPose.hips.y > 10 ? 0.01 : 1;
  const hipsRestY = restPose.hips.y * unit;
  console.log(`reposo: cadera a ${hipsRestY.toFixed(3)} m`);

  const clips = [];
  const data = {};
  for (const gait of GAITS) {
    data[gait] = {};
    for (const [key, word, deg] of DIRS) {
      const src = loadFbx(file(`${GAIT_FILE[gait]} ${word}`));
      if (!src.clip) throw new Error(`${GAIT_FILE[gait]} ${word}.fbx no trae animación`);
      const { duration, n, T, rotV, hipsV } = sampleClip(src, unit);

      // Avance real del clip (m/s, con la talla del personaje de Mixamo) y hacia dónde: +x izquierda, +z al frente
      const k = (n - 1) * 3;
      const vx = (hipsV[k] - hipsV[0]) / duration;
      const vz = (hipsV[k + 2] - hipsV[2]) / duration;
      const speed = Math.hypot(vx, vz);
      const got = (Math.atan2(vx, vz) * 180) / Math.PI;
      const off = Math.abs(((got - deg + 540) % 360) - 180);
      if (off > 12) console.warn(`  ⚠ ${gait} ${word}: avanza a ${got.toFixed(0)}°, se esperaba ${deg}°`);
      // En el sitio: se quita el avance (lineal), queda el vaivén de la cadera
      for (let i = 1; i < n; i++) {
        hipsV[i * 3] -= vx * T[i];
        hipsV[i * 3 + 2] -= vz * T[i];
      }
      // El ciclo debe cerrar: el último fotograma es la misma pose que el primero (si no, al repetirse da un salto)
      let gap = 0;
      const qa = new THREE.Quaternion();
      const qb = new THREE.Quaternion();
      for (const [bone] of MIXAMO_BONE_MAP) gap = Math.max(gap, qa.fromArray(rotV.get(bone), 0).angleTo(qb.fromArray(rotV.get(bone), (n - 1) * 4)));
      if (gap > 0.12) console.warn(`  ⚠ ${gait} ${word}: el ciclo no cierra (${((gap * 180) / Math.PI).toFixed(0)}° entre el último fotograma y el primero)`);
      data[gait][key] = { speed: +speed.toFixed(3), deg: +got.toFixed(1), cycle: +duration.toFixed(3) };
      clips.push({ name: clipName(gait, key), T, rotV, hipsV });
      console.log(`${clipName(gait, key).padEnd(14)} ${duration.toFixed(2)} s  ${speed.toFixed(2)} m/s  hacia ${got.toFixed(0)}°`);
    }
  }
  // Clips de una pasada (muertes): la cadera se deja como viene, con su caída
  for (const [name, fileName] of ONE_SHOTS) {
    const src = loadFbx(file(fileName));
    if (!src.clip) throw new Error(`${fileName}.fbx no trae animación`);
    const c = sampleClip(src, unit);
    const k = (c.n - 1) * 3;
    clips.push({ name, T: c.T, rotV: c.rotV, hipsV: c.hipsV });
    console.log(`${name.padEnd(20)} ${c.duration.toFixed(2)} s  la cadera acaba a ${c.hipsV[k + 1].toFixed(2)} m de alto, ${(c.hipsV[k] - c.hipsV[0]).toFixed(2)} m a la izquierda y ${(c.hipsV[k + 2] - c.hipsV[2]).toFixed(2)} m al frente`);
  }
  if (onlyMeasure) return;

  // ---- GLB: esqueleto en el reposo del paquete (nodos sin piel) y los clips ----
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  const out = new Document();
  const buffer = out.createBuffer();
  const armature = out.createNode('Armature');
  out.createScene('Scene').addChild(armature);
  const nodes = new Map();
  for (const [bone, , parent] of MIXAMO_BONE_MAP) {
    const pos = new THREE.Vector3().setFromMatrixPosition(restWorld.get(bone));
    if (parent) pos.applyMatrix4(restWorld.get(parent).clone().invert());
    // (las matrices de mundo llevan la escala del archivo: la distancia al padre se pasa a metros)
    const scale = parent ? new THREE.Vector3().setFromMatrixScale(restWorld.get(parent)).x * unit : unit;
    const node = out.createNode(bone).setTranslation(pos.multiplyScalar(scale).toArray()).setRotation(restPose.rot.get(bone).toArray());
    (parent ? nodes.get(parent) : armature).addChild(node);
    nodes.set(bone, node);
  }
  for (const c of clips) {
    const dst = out.createAnimation(c.name);
    const input = out.createAccessor().setType('SCALAR').setArray(c.T).setBuffer(buffer);
    const add = (node, pathName, type, arr) => {
      const s = out.createAnimationSampler().setInput(input).setOutput(out.createAccessor().setType(type).setArray(arr).setBuffer(buffer)).setInterpolation('LINEAR');
      dst.addSampler(s).addChannel(out.createAnimationChannel().setTargetNode(node).setTargetPath(pathName).setSampler(s));
    };
    for (const [bone] of MIXAMO_BONE_MAP) add(nodes.get(bone), 'rotation', 'VEC4', c.rotV.get(bone));
    add(nodes.get('Hips'), 'translation', 'VEC3', c.hipsV);
  }
  await out.transform(dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const glb = path.resolve('client/assets/models/characters/soldier_loco8.anim.glb');
  await io.write(glb, out);
  console.log('->', glb, `${(fs.statSync(glb).size / 1024).toFixed(0)} KB`);

  const js = path.resolve('client/js/player/loco8.data.js');
  fs.writeFileSync(
    js,
    [
      '// client/js/player/loco8.data.js',
      '// GENERADO por tools/build_mixamo_loco.mjs. No editar a mano.',
      '// Clips de locomoción en 8 direcciones de soldier_loco8.anim.glb (paquete «Rifle 8-Way Locomotion Pack» de Mixamo):',
      '// por marcha y dirección, velocidad real del clip (m/s, con la talla del personaje del paquete), hacia dónde avanza',
      '// (grados hacia la izquierda desde el frente) y duración del ciclo (s). hipsRestY: altura de la cadera del paquete (m).',
      '',
      `export const LOCO8_HIPS_REST_Y = ${hipsRestY.toFixed(4)};`,
      '',
      `export const LOCO8_CLIPS = Object.freeze(${JSON.stringify(data, null, 2)});`,
      ''
    ].join('\n')
  );
  console.log('->', js);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('build_mixamo_loco.mjs')) await main();
