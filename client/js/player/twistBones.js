// client/js/player/twistBones.js
// Huesos de torsión de los brazos (personaje modular de la plantilla: docs/PLANTILLA_PERSONAJE_BASE.md). Ningún clip los
// mueve: cada fotograma, después de la animación y del IK, toman una parte del giro de su vecino alrededor del eje del
// hueso, para que la piel no se retuerza como un caramelo:
//  - <Lado>ForeArmTwist (hijo de <Lado>ForeArm, a media altura del antebrazo): gira TWIST_SHARE del giro de la mano
//    alrededor del antebrazo (pronación). La piel del antebrazo pasa a él de a poco hacia la muñeca.
//  - <Lado>ArmTwist (hijo de <Lado>Arm, cerca del hombro): deshace TWIST_SHARE del giro del brazo alrededor de su
//    propio eje. La piel junto al hombro pasa a él, así ese giro no arrastra entero la axila y el deltoides.
// Los cuerpos sin esos huesos (los 20 de hoy) no cambian: createTwistRig devuelve null.
// Módulo puro (solo three): lo usan soldierAvatar.js y las herramientas de medida en Node.

import * as THREE from 'three';

/** Parte del giro que toma cada hueso de torsión (0-1). */
export const TWIST_SHARE = 0.5;
export const TWIST_SIDES = Object.freeze(['Left', 'Right']);

const _d = new THREE.Quaternion();
const _t = new THREE.Quaternion();
const _I = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _p = new THREE.Matrix4();

/**
 * Componente de giro de `q` alrededor de `axis` (unitario), descomposición giro-balanceo: q = balanceo · giro.
 * @param {THREE.Quaternion} q
 * @param {THREE.Vector3} axis
 * @param {THREE.Quaternion} out
 */
export function twistAbout(q, axis, out) {
  const p = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  out.set(axis.x * p, axis.y * p, axis.z * p, q.w);
  const len = Math.hypot(out.x, out.y, out.z, out.w);
  if (len < 1e-8) return out.identity();
  out.x /= len; out.y /= len; out.z /= len; out.w /= len;
  // El camino corto: con w negativo slerp daría la vuelta larga
  if (out.w < 0) out.set(-out.x, -out.y, -out.z, -out.w);
  return out;
}

/**
 * Giro local de reposo de cada hueso, sacado de la pose de enlace del esqueleto (no de la pose que tenga ahora).
 * @param {THREE.Skeleton} skeleton
 * @param {THREE.Bone} bone
 */
export function restQuaternion(skeleton, bone) {
  const i = skeleton.bones.indexOf(bone);
  const pi = skeleton.bones.indexOf(/** @type {THREE.Bone} */ (bone.parent));
  if (i < 0 || pi < 0) return bone.quaternion.clone();
  // local = (mundo del padre)⁻¹ · mundo del hueso = inversa del padre · (inversa del hueso)⁻¹
  _m.copy(skeleton.boneInverses[i]).invert();
  const local = _p.copy(skeleton.boneInverses[pi]).multiply(_m);
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  local.decompose(pos, q, s);
  return q;
}

/**
 * Prepara los huesos de torsión de un cuerpo. null si no tiene ninguno.
 * @param {Map<string, THREE.Bone>} bones nombre -> hueso del avatar
 * @param {THREE.Skeleton} skeleton esqueleto de una de sus mallas (para el reposo)
 * @param {number} [share]
 */
export function createTwistRig(bones, skeleton, share = TWIST_SHARE) {
  const entries = [];
  for (const side of TWIST_SIDES) {
    const arm = bones.get(`${side}Arm`);
    const fore = bones.get(`${side}ForeArm`);
    const hand = bones.get(`${side}Hand`);
    const foreTwist = bones.get(`${side}ForeArmTwist`);
    const armTwist = bones.get(`${side}ArmTwist`);
    if (foreTwist && fore && hand && foreTwist.parent === fore) {
      entries.push({
        kind: 'fore', bone: foreTwist, src: hand,
        srcRestInv: restQuaternion(skeleton, hand).invert(),
        // Eje del antebrazo en su propio espacio: hacia la muñeca
        axis: hand.position.clone().normalize(),
        rest: restQuaternion(skeleton, foreTwist)
      });
    }
    if (armTwist && arm && fore && armTwist.parent === arm) {
      entries.push({
        kind: 'arm', bone: armTwist, src: arm,
        srcRestInv: restQuaternion(skeleton, arm).invert(),
        axis: fore.position.clone().normalize(),
        rest: restQuaternion(skeleton, armTwist)
      });
    }
  }
  if (!entries.length) return null;
  return {
    bones: entries.map((e) => e.bone),
    /** Coloca los huesos de torsión según la pose actual (llamar después de animación e IK). */
    apply() {
      for (const e of entries) {
        if (e.kind === 'fore') {
          // Giro de la mano respecto a su reposo, en el espacio del antebrazo
          _d.multiplyQuaternions(e.src.quaternion, e.srcRestInv);
          twistAbout(_d, e.axis, _t);
          e.bone.quaternion.copy(_I.identity().slerp(_t, share)).multiply(e.rest);
        } else {
          // Giro del brazo respecto a su reposo, en su propio espacio (que es el del hijo): el hijo deshace una parte
          _d.multiplyQuaternions(e.srcRestInv, e.src.quaternion);
          twistAbout(_d, e.axis, _t).invert();
          e.bone.quaternion.copy(_I.identity().slerp(_t, share)).multiply(e.rest);
        }
      }
    }
  };
}
