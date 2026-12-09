// client/js/player/boneIK.js
// Utilidades de pose procedural sobre esqueletos (sin asignaciones por fotograma):
// - solveTwoBoneIK: brazo/pierna de dos huesos que lleva el extremo (mano/pie) a un punto del mundo.
// - rotateBoneWorld: gira un hueso alrededor de un eje expresado en el MUNDO (útil para sentarse o inclinarse
//   sin conocer los ejes locales de cada rig).
// - extendReach: adelanta el hombro (fuera de cámara) lo que le falta al brazo estirado para llegar.

import * as THREE from 'three';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _t = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _at = new THREE.Vector3();
const _ba = new THREE.Vector3();
const _bc = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _localAxis = new THREE.Vector3();
const _qUpper = new THREE.Quaternion();
const _qLower = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qRot = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _rA = new THREE.Vector3();
const _rB = new THREE.Vector3();
const _rC = new THREE.Vector3();
const _rS = new THREE.Vector3();

/**
 * Si la mano no llega a `target` con el brazo estirado, el grupo del hombro (`<prefix>Shoulder`, fuera de cámara) se
 * adelanta hacia el objetivo lo que falte, como mucho `maxReach` (m).
 * @param {Map<string, THREE.Object3D>} bones con '<prefix>Shoulder', '<prefix>Arm' y '<prefix>ForeArm'
 * @param {string} prefix 'Left' | 'Right'
 * @param {THREE.Object3D} hand
 * @param {THREE.Vector3} target en el mundo
 * @param {number} maxReach
 */
export function extendReach(bones, prefix, hand, target, maxReach) {
  const shoulder = bones.get(prefix + 'Shoulder');
  const upper = bones.get(prefix + 'Arm');
  const lower = bones.get(prefix + 'ForeArm');
  if (!shoulder?.parent || !upper || !lower) return;
  upper.getWorldPosition(_rA);
  lower.getWorldPosition(_rB);
  hand.getWorldPosition(_rC);
  const reach = (_rA.distanceTo(_rB) + _rB.distanceTo(_rC)) * 0.97;
  const excess = Math.min(maxReach, _rA.distanceTo(target) - reach);
  if (excess <= 0) return;
  shoulder.getWorldPosition(_rS);
  _rS.addScaledVector(_rB.subVectors(target, _rA).normalize(), excess);
  shoulder.parent.worldToLocal(_rS);
  shoulder.position.copy(_rS);
  shoulder.updateMatrixWorld(true);
}

/**
 * Baja el grupo del hombro (`<prefix>Shoulder`) a lo largo del −Y de `view` lo justo para que la articulación del
 * hombro (`<prefix>Arm`), si queda delante de `view`, esté como mucho a `maxY + slope·z` m en su espacio (z < 0: más
 * lejos, más abajo, como el borde inferior de la vista): con el puño alto (molotov por el cuello, mortero) el hombro del
 * rig y la cúpula de su manga entraban delante de la cámara. Con `fade` > 0 la corrección entra poco a poco cuando el
 * hombro está detrás de la cámara (de nada a z = fade a toda en z = 0): sin saltos al cruzar el plano de la cámara.
 * Devuelve lo que bajó.
 * @param {Map<string, THREE.Object3D>} bones con '<prefix>Shoulder' y '<prefix>Arm'
 * @param {string} prefix 'Left' | 'Right'
 * @param {THREE.Object3D} view cámara (sin escala)
 * @param {number} maxY
 * @param {number} [slope] tangente del medio campo vertical de la vista (0: altura fija)
 * @param {number} [fade] m detrás de la cámara en los que entra la corrección (0: de golpe en z = 0)
 */
export function keepShoulderBelow(bones, prefix, view, maxY, slope = 0, fade = 0) {
  const shoulder = bones.get(prefix + 'Shoulder');
  const upper = bones.get(prefix + 'Arm');
  if (!shoulder?.parent || !upper) return 0;
  view.worldToLocal(upper.getWorldPosition(_rA));
  const z = _rA.z;
  if (z >= Math.max(0, fade)) return 0;
  const u = z <= 0 ? 1 : 1 - z / fade;
  const drop = (_rA.y - (maxY + slope * Math.min(z, 0))) * u * u * (3 - 2 * u);
  if (drop <= 0) return 0;
  shoulder.getWorldPosition(_rS);
  _rB.set(0, 1, 0).transformDirection(view.matrixWorld);
  _rS.addScaledVector(_rB, -drop);
  shoulder.parent.worldToLocal(_rS);
  shoulder.position.copy(_rS);
  shoulder.updateMatrixWorld(true);
  return drop;
}

/**
 * Punto de apoyo al alcance del brazo: si `target` queda a más de `reach` del hombro, lo desliza hacia atrás por `axis`
 * (unitario; el cañón del arma) lo justo para que llegue, como mucho `maxBack` (m); si ningún punto del eje llega, al
 * más cercano al hombro (con el mismo tope). Así la mano se queda sobre el arma en vez de flotar donde el brazo estirado
 * se queda corto. Devuelve el desplazamiento por el eje (≤ 0).
 * @param {THREE.Vector3} target
 * @param {THREE.Vector3} shoulder
 * @param {THREE.Vector3} axis
 * @param {number} reach
 * @param {number} maxBack
 * @param {THREE.Vector3} out
 */
export function slideToReach(target, shoulder, axis, reach, maxBack, out) {
  out.copy(target);
  _rS.subVectors(target, shoulder);
  const d2 = _rS.lengthSq();
  if (d2 <= reach * reach) return 0;
  const b = _rS.dot(axis);
  const disc = b * b - d2 + reach * reach;
  // Raíz mayor (la menos atrás) de |P + axis·t| = reach; sin raíces, el punto más cercano del eje (t = −b)
  let t = disc >= 0 ? -b + Math.sqrt(disc) : -b;
  t = clamp(t, -maxBack, 0);
  out.addScaledVector(axis, t);
  return t;
}

const _pAxis = new THREE.Vector3();
/**
 * Si la mano no llega a `target` con el brazo estirado (`frac` de su largo), gira la clavícula (`<prefix>Shoulder`)
 * sobre su raíz para acercarle la articulación del hombro lo que falte, como mucho `maxAngle` rad: adelantar el hombro
 * de apoyo, como al encarar un arma largo. A diferencia de extendReach (primera persona: el hombro no se ve) no estira
 * nada: la clavícula solo gira. Devuelve el ángulo girado.
 * @param {Map<string, THREE.Object3D>} bones con '<prefix>Shoulder', '<prefix>Arm' y '<prefix>ForeArm'
 * @param {string} prefix 'Left' | 'Right'
 * @param {THREE.Object3D} hand
 * @param {THREE.Vector3} target en el mundo
 * @param {number} maxAngle
 * @param {number} [frac]
 */
export function protractToReach(bones, prefix, hand, target, maxAngle, frac = 0.97) {
  const clav = bones.get(prefix + 'Shoulder');
  const upper = bones.get(prefix + 'Arm');
  const lower = bones.get(prefix + 'ForeArm');
  if (!clav || !upper || !lower || maxAngle <= 0) return 0;
  upper.getWorldPosition(_rA);
  lower.getWorldPosition(_rB);
  hand.getWorldPosition(_rC);
  const reach = (_rA.distanceTo(_rB) + _rB.distanceTo(_rC)) * frac;
  let total = 0;
  // Pasos de Newton (la distancia baja ~ r·sen(φ) por radián; φ: clavícula vs hombro → objetivo): con 3 basta
  for (let i = 0; i < 3 && total < maxAngle; i++) {
    upper.getWorldPosition(_rA);
    const excess = _rA.distanceTo(target) - reach;
    if (!(excess > 1e-4)) break; // (también con NaN)
    clav.getWorldPosition(_rS);
    _rB.subVectors(_rA, _rS); // clavícula
    _rC.subVectors(target, _rA); // hombro → objetivo
    const r = _rB.length();
    _pAxis.crossVectors(_rB, _rC);
    const cross = _pAxis.length();
    if (r < 1e-4 || cross < 1e-9) break;
    _pAxis.multiplyScalar(1 / cross);
    const sinPhi = cross / (r * _rC.length());
    const angle = Math.min(maxAngle - total, excess / (r * Math.max(0.25, sinPhi)));
    rotateBoneWorld(clav, _pAxis, angle);
    clav.updateMatrixWorld(true);
    total += angle;
  }
  return total;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Gira `bone` un ángulo `angle` alrededor de `worldAxis` (normalizado, en coordenadas del mundo).
 * @param {THREE.Object3D} bone
 * @param {THREE.Vector3} worldAxis
 * @param {number} angle radianes
 */
export function rotateBoneWorld(bone, worldAxis, angle) {
  if (!bone || Math.abs(angle) < 1e-5) return;
  bone.getWorldQuaternion(_qUpper);
  _localAxis.copy(worldAxis).applyQuaternion(_qInv.copy(_qUpper).invert());
  _qRot.setFromAxisAngle(_localAxis, angle);
  bone.quaternion.multiply(_qRot);
}

/**
 * IK analítica de dos huesos (hombro->codo->mano). Primero dobla el codo para que la distancia hombro-mano sea la
 * del objetivo y luego gira el hombro para apuntar la mano al objetivo. `blend` (0..1) mezcla con la pose actual.
 * El plano de flexión sale de la pose actual, así que el codo conserva su orientación natural.
 * @param {THREE.Object3D} upper hueso superior (brazo)
 * @param {THREE.Object3D} lower hueso medio (antebrazo)
 * @param {THREE.Object3D} end extremo (mano)
 * @param {THREE.Vector3} target punto objetivo en el mundo
 * @param {number} [blend]
 */
export function solveTwoBoneIK(upper, lower, end, target, blend = 1) {
  if (!upper || !lower || !end || blend <= 0.001) return;
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  _t.copy(_c).lerp(target, clamp(blend, 0, 1));

  const lab = _b.distanceTo(_a);
  const lcb = _c.distanceTo(_b);
  if (lab < 1e-6 || lcb < 1e-6) return;
  const lat = clamp(_t.distanceTo(_a), Math.abs(lab - lcb) + 1e-4, lab + lcb - 1e-4);

  // 1) Flexión del codo (ángulos actual -> deseado, ley de cosenos)
  _ac.subVectors(_c, _a).normalize();
  _ab.subVectors(_b, _a).normalize();
  _ba.subVectors(_a, _b).normalize();
  _bc.subVectors(_c, _b).normalize();
  const acab0 = Math.acos(clamp(_ac.dot(_ab), -1, 1));
  const babc0 = Math.acos(clamp(_ba.dot(_bc), -1, 1));
  const acab1 = Math.acos(clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1));
  const babc1 = Math.acos(clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1));
  _axis.crossVectors(_ac, _ab);
  if (_axis.lengthSq() < 1e-10) _axis.crossVectors(_ac, _bc.subVectors(_t, _a)); // brazo recto: usar el objetivo
  if (_axis.lengthSq() < 1e-10) return;
  _axis.normalize();

  upper.getWorldQuaternion(_qUpper);
  lower.getWorldQuaternion(_qLower);
  _localAxis.copy(_axis).applyQuaternion(_qInv.copy(_qUpper).invert());
  upper.quaternion.multiply(_qRot.setFromAxisAngle(_localAxis, acab1 - acab0));
  _localAxis.copy(_axis).applyQuaternion(_qInv.copy(_qLower).invert());
  lower.quaternion.multiply(_qRot.setFromAxisAngle(_localAxis, babc1 - babc0));

  // 2) Girar el brazo completo para que la mano mire al objetivo
  end.getWorldPosition(_c);
  upper.getWorldPosition(_a);
  _ac.subVectors(_c, _a).normalize();
  _at.subVectors(_t, _a).normalize();
  _qRot.setFromUnitVectors(_ac, _at); // giro en el mundo
  upper.getWorldQuaternion(_qUpper);
  _qUpper.premultiply(_qRot);
  if (upper.parent) {
    upper.parent.getWorldQuaternion(_qParent).invert();
    _qUpper.premultiply(_qParent);
  }
  upper.quaternion.copy(_qUpper);
}

const _pa = new THREE.Vector3();
const _pp = new THREE.Vector3();
/**
 * Gira el brazo resuelto alrededor de la recta hombro→mano para que el codo apunte hacia `pole` (mundo), sin mover la
 * mano: así los codos quedan abajo y hacia fuera como al sostener un arma de verdad, en vez de salir de la pose de
 * reposo. `blend` 0..1 mezcla el giro.
 */
export function swingElbowToPole(upper, lower, end, pole, blend = 1) {
  if (!upper || !lower || !end || blend <= 0.001) return;
  upper.updateMatrixWorld(true);
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  _axis.subVectors(_c, _a);
  if (_axis.lengthSq() < 1e-8) return;
  _axis.normalize();
  // Codo y polo proyectados al plano perpendicular a hombro→mano
  _pa.subVectors(_b, _a);
  _pa.addScaledVector(_axis, -_pa.dot(_axis));
  _pp.subVectors(pole, _a);
  _pp.addScaledVector(_axis, -_pp.dot(_axis));
  if (_pa.lengthSq() < 1e-10 || _pp.lengthSq() < 1e-10) return;
  _pa.normalize();
  _pp.normalize();
  let ang = Math.acos(clamp(_pa.dot(_pp), -1, 1));
  if (_ab.crossVectors(_pa, _pp).dot(_axis) < 0) ang = -ang;
  _qRot.setFromAxisAngle(_axis, ang * clamp(blend, 0, 1));
  upper.getWorldQuaternion(_qUpper);
  _qUpper.premultiply(_qRot);
  if (upper.parent) {
    upper.parent.getWorldQuaternion(_qParent).invert();
    _qUpper.premultiply(_qParent);
  }
  upper.quaternion.copy(_qUpper);
  upper.updateMatrixWorld(true);
}
