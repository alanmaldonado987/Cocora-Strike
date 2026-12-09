// client/js/player/clipRetarget.js
// Adaptación (retarget) de los clips del soldado a otros cuerpos con el mismo esqueleto de 24 huesos de Meshy pero
// otras proporciones o pose de reposo (variantes del Ejército en pose A, personajes de CocoraStrikeUnity).
// Solo depende de three: lo usan soldierAvatar.js y los tests.

import * as THREE from 'three';

/**
 * Pose de reposo de un cuerpo con piel: orientación de cada hueso respecto a la raíz del modelo y altura de Hips
 * (unidades de la armadura). Se toma al cargar, antes de animar.
 * @param {THREE.Object3D} scene
 * @param {(o: THREE.Object3D) => boolean} [isJoint] qué nodos son huesos (por defecto los THREE.Bone; un archivo solo
 *   de animaciones, sin piel, trae los huesos como nodos sueltos)
 * @returns {{ quats: Map<string, THREE.Quaternion>, parents: Map<string, string|null>, hipsY: number }}
 */
export function readRestPose(scene, isJoint = (o) => o.isBone) {
  scene.updateMatrixWorld(true);
  const rootInv = scene.getWorldQuaternion(new THREE.Quaternion()).invert();
  const quats = new Map();
  const parents = new Map();
  let hipsY = 0;
  scene.traverse((o) => {
    if (!isJoint(o)) return;
    quats.set(o.name, rootInv.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion())));
    parents.set(o.name, o.parent && isJoint(o.parent) ? o.parent.name : null);
    if (o.name === 'Hips') hipsY = o.position.y;
  });
  return { quats, parents, hipsY };
}

const _Y_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Clips del soldado adaptados a otro cuerpo (retarget):
 * - Traslaciones: los clips traen las de los 24 huesos con las longitudes del soldado base; reproducidas tal cual
 *   imponen esos huesos a cualquier otro cuerpo y lo estiran. Fuera de Hips son constantes (iguales al reposo del
 *   soldado, desvío < 1 cm), así que se quitan y cada hueso conserva su longitud. La de Hips sí lleva el movimiento
 *   (agacharse, saltar, caer) y se escala por la altura de cadera del cuerpo.
 * - Rotaciones: son locales al reposo del soldado (pose T). Los cuerpos de Meshy del Ejército vienen en pose A y con
 *   otro giro de reposo en brazos y manos (hasta ~130°), así que las mismas rotaciones locales los torcían. Por hueso
 *   se usa A = reposo_soldado⁻¹ · R · reposo_cuerpo (R alinea la dirección del hueso del cuerpo con la del soldado) y
 *   cada clave pasa a A_padre⁻¹ · q · A: el hueso hace el mismo gesto en el mundo partiendo de su propio reposo.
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
  for (const [bone, qv] of rest.quats) {
    const qs = baseRest.quats.get(bone);
    if (!qs) continue;
    const dirV = _Y_AXIS.clone().applyQuaternion(qv);
    const dirS = _Y_AXIS.clone().applyQuaternion(qs);
    const align = new THREE.Quaternion().setFromUnitVectors(dirV, dirS);
    const a = qs.clone().invert().multiply(align).multiply(qv);
    corr.set(bone, 2 * Math.acos(Math.min(1, Math.abs(a.w))) > 1e-3 ? a : null);
  }
  const out = new Map();
  const q = new THREE.Quaternion();
  for (const [name, clip] of sourceClips) {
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
      if (Math.abs(ratio - 1) < 1e-4) {
        tracks.push(track);
        continue;
      }
      const scaled = track.clone();
      for (let i = 0; i < scaled.values.length; i++) scaled.values[i] *= ratio;
      tracks.push(scaled);
    }
    out.set(name, new THREE.AnimationClip(clip.name, clip.duration, tracks));
  }
  return out;
}
