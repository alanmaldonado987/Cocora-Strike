// client/js/player/clipRetarget.js
// Adaptación (retarget) de los clips del soldado a otros cuerpos con el mismo esqueleto de 24 huesos de Meshy pero
// otras proporciones o pose de reposo (variantes del Ejército en pose A, personajes de CocoraStrikeUnity).
// Solo depende de three: lo usan soldierAvatar.js y los tests.

import * as THREE from 'three';
import { warnOnce } from './rigProfile.js';

/**
 * Pose de reposo de un cuerpo con piel: orientación de cada hueso respecto a la raíz del modelo y altura de Hips
 * (unidades de la armadura). Se toma al cargar, antes de animar.
 * @param {THREE.Object3D} scene
 * @param {(o: THREE.Object3D) => boolean} [isJoint] qué nodos son huesos (por defecto los THREE.Bone; un archivo solo
 *   de animaciones, sin piel, trae los huesos como nodos sueltos)
 * @returns {{ quats: Map<string, THREE.Quaternion>, locals: Map<string, THREE.Quaternion>, parents: Map<string, string|null>,
 *   hipsY: number, hipsPos: THREE.Vector3 }}
 */
export function readRestPose(scene, isJoint = (o) => o.isBone) {
  scene.updateMatrixWorld(true);
  const rootInv = scene.getWorldQuaternion(new THREE.Quaternion()).invert();
  const quats = new Map();
  const parents = new Map();
  const locals = new Map();
  let hipsY = 0;
  const hipsPos = new THREE.Vector3();
  scene.traverse((o) => {
    if (!isJoint(o)) return;
    quats.set(o.name, rootInv.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion())));
    locals.set(o.name, o.quaternion.clone());
    parents.set(o.name, o.parent && isJoint(o.parent) ? o.parent.name : null);
    if (o.name === 'Hips') {
      hipsY = o.position.y;
      hipsPos.copy(o.position);
    }
  });
  return { quats, locals, parents, hipsY, hipsPos };
}

const _Y_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Clips del soldado adaptados a otro cuerpo (retarget):
 * - Traslaciones: los clips traen las de los 24 huesos con las longitudes del soldado base; reproducidas tal cual
 *   imponen esos huesos a cualquier otro cuerpo y lo estiran. Fuera de Hips son constantes (iguales al reposo del
 *   soldado, desvío < 1 cm), así que se quitan y cada hueso conserva su longitud. La de Hips sí lleva el movimiento
 *   (agacharse, saltar, caer): la altura se escala por la de la cadera del cuerpo y lo horizontal se ancla al reposo del
 *   propio cuerpo (solo se suma lo que el clip se aparta del reposo de su esqueleto). Si no, los cuerpos con la cadera
 *   adelantada o atrasada en reposo (la novia: 12 cm) corrían corridos y daban un tirón al cambiar de paquete de clips.
 * - Rotaciones: son locales al reposo del soldado (pose T). Los cuerpos de Meshy del Ejército vienen en pose A y con
 *   otro giro de reposo en brazos y manos (hasta ~130°), así que las mismas rotaciones locales los torcían. Por hueso
 *   se usa A = reposo_soldado⁻¹ · R · reposo_cuerpo (R alinea la dirección del hueso del cuerpo con la del soldado) y
 *   cada clave pasa a A_padre⁻¹ · q · A: el hueso hace el mismo gesto en el mundo partiendo de su propio reposo.
 *   R se acumula de padre a hijo (el hijo parte del giro de su padre y solo se dobla lo que le falta): así el giro sobre su
 *   eje (roll) que alinea el hombro baja por el brazo, el antebrazo y la mano en vez de elegirse de nuevo en cada hueso,
 *   que entre cuerpos en pose T y clips en pose A torcía antebrazos y muñecas.
 * - Un clip con una pista rota no tumba los demás: se salta con un único aviso.
 *   Con el mismo reposo que el soldado A es la identidad y la pista se comparte sin copiar.
 * @param {Map<string, THREE.AnimationClip>} sourceClips
 * @param {THREE.Object3D} scene
 * @param {ReturnType<typeof readRestPose>} baseRest reposo del soldado base
 */
export function retargetClipsToBody(sourceClips, scene, baseRest) {
  const rest = readRestPose(scene);
  const ratio = baseRest.hipsY > 1e-6 && rest.hipsY > 1e-6 ? rest.hipsY / baseRest.hipsY : 1;
  // Corrección por hueso (null = identidad)
  const corr = new Map();
  const align = new Map();
  const alignOf = (bone) => {
    if (align.has(bone)) return align.get(bone);
    const qv = rest.quats.get(bone);
    const qs = baseRest.quats.get(bone);
    const parent = rest.parents.get(bone);
    const inherited = parent ? alignOf(parent) : null;
    let r = null;
    if (qv && qs) {
      const dirV = _Y_AXIS.clone().applyQuaternion(qv);
      if (inherited) dirV.applyQuaternion(inherited);
      const dirS = _Y_AXIS.clone().applyQuaternion(qs);
      r = new THREE.Quaternion().setFromUnitVectors(dirV, dirS);
      if (inherited) r.multiply(inherited);
    }
    align.set(bone, r ?? inherited);
    return align.get(bone);
  };
  for (const [bone, qv] of rest.quats) {
    const qs = baseRest.quats.get(bone);
    if (!qs) continue;
    const a = qs.clone().invert().multiply(alignOf(bone)).multiply(qv);
    corr.set(bone, 2 * Math.acos(Math.min(1, Math.abs(a.w))) > 1e-3 ? a : null);
  }
  // Cadera: altura por la proporción; lo horizontal, desde el reposo de este cuerpo
  const srcHips = baseRest.hipsPos ?? new THREE.Vector3(0, baseRest.hipsY, 0);
  const bodyHips = rest.hipsPos;
  const sameHips = Math.abs(ratio - 1) < 1e-4 && Math.abs(srcHips.x - bodyHips.x) < 1e-4 && Math.abs(srcHips.z - bodyHips.z) < 1e-4;
  const out = new Map();
  const q = new THREE.Quaternion();
  for (const [name, clip] of sourceClips) {
    try {
    const tracks = [];
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf('.');
      const node = track.name.slice(0, dot);
      const prop = track.name.slice(dot + 1);
      if (prop === 'quaternion') {
        const post = corr.get(node) || null;
        const parent = rest.parents.get(node);
        const pre = parent ? corr.get(parent) || null : null;
        if (!post && !pre) {
          tracks.push(track);
          continue;
        }
        const preInv = pre ? pre.clone().invert() : null;
        const fixed = track.clone();
        const v = fixed.values;
        for (let i = 0; i < v.length; i += 4) {
          q.fromArray(v, i);
          if (preInv) q.premultiply(preInv);
          if (post) q.multiply(post);
          q.toArray(v, i);
        }
        tracks.push(fixed);
        continue;
      }
      if (prop !== 'position') {
        tracks.push(track);
        continue;
      }
      if (node !== 'Hips') continue;
      if (sameHips) {
        tracks.push(track);
        continue;
      }
      const scaled = track.clone();
      const v = scaled.values;
      for (let i = 0; i + 2 < v.length; i += 3) {
        v[i] = bodyHips.x + (v[i] - srcHips.x) * ratio;
        v[i + 1] *= ratio;
        v[i + 2] = bodyHips.z + (v[i + 2] - srcHips.z) * ratio;
      }
      tracks.push(scaled);
    }
    out.set(name, new THREE.AnimationClip(clip.name, clip.duration, tracks));
    } catch (err) {
      warnOnce(`[clipRetarget] se omite el clip ${name}: ${err?.message || err}`);
    }
  }
  return out;
}

/**
 * Pose de reposo común a todos los cuerpos: la del esqueleto de origen (el soldado base, en pose T) adaptada a este
 * cuerpo. Se usa donde antes se partía de la pose de enlace de cada .glb (caída libre y paracaídas), que cambia de un
 * personaje a otro (16 vienen en pose A y 4 en pose T).
 * @param {ReturnType<typeof readRestPose>} baseRest
 * @param {THREE.Object3D} scene cuerpo
 * @returns {Map<string, THREE.Quaternion>} giro local de cada hueso
 */
export function neutralPoseFor(baseRest, scene) {
  const tracks = [];
  for (const [bone, q] of baseRest.locals) tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0], q.toArray()));
  const clip = retargetClipsToBody(new Map([['neutral', new THREE.AnimationClip('neutral', 0, tracks)]]), scene, baseRest).get('neutral');
  const out = new Map();
  for (const t of clip?.tracks || []) out.set(t.name.slice(0, t.name.lastIndexOf('.')), new THREE.Quaternion().fromArray(t.values, 0));
  return out;
}
