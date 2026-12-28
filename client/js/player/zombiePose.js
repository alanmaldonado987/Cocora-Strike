// client/js/player/zombiePose.js
// Postura de zombi sobre el avatar ya animado: los zombis usan los clips de los jugadores con el arma `fists` (el
// machete), y de pie o andando quedaban con el brazo en guardia, como si llevaran un arma. Esto se aplica en cada
// fotograma DESPUÉS de animar: el tronco echado hacia delante, la cabeza ladeada, los brazos estirados al frente (uno
// más alto, y los dos meciéndose) y las manos caídas. El zarpazo sube los brazos y los descarga. Las piernas siguen
// con el clip (andar, trotar, correr).
//
// Cada hueso se apunta en coordenadas del mundo (hacia dónde debe ir su hijo), así no depende de cómo venga orientado
// el esqueleto de cada cuerpo.
import * as THREE from 'three';

const NAMES = ['Spine1', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
/** Lo que dura el zarpazo (ms). */
export const ZOMBIE_SWIPE_MS = 480;

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _want = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _left = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _wq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/** Los huesos del avatar, buscados una vez (si el avatar se rehace, el nuevo no los trae guardados). */
function bonesOf(root) {
  let bones = root.userData.zombiePoseBones;
  if (bones) return bones;
  bones = {};
  root.traverse((o) => {
    if (o.isBone && NAMES.includes(o.name) && !bones[o.name]) bones[o.name] = o;
  });
  root.userData.zombiePoseBones = bones;
  return bones;
}

/** Gira el hueso en el mundo con `q` (ya calculado) y deja al día a sus hijos. */
function turn(bone, q) {
  bone.getWorldQuaternion(_wq).premultiply(q);
  bone.parent.getWorldQuaternion(_pq).invert();
  bone.quaternion.copy(_pq.multiply(_wq));
  bone.updateWorldMatrix(false, true);
}

/** Apunta el hueso para que su hijo quede hacia `want` (dirección del mundo). */
function aim(bone, child, want) {
  if (!bone || !child) return;
  bone.getWorldPosition(_from);
  child.getWorldPosition(_to);
  _dir.subVectors(_to, _from);
  if (_dir.lengthSq() < 1e-8) return; // extremidad arrancada: el hijo está encogido sobre el hueso
  turn(bone, _q.setFromUnitVectors(_dir.normalize(), want.normalize()));
}

/**
 * Pone la postura de zombi. Llamar tras `avatar.animate`.
 * @param {THREE.Object3D} root raíz del avatar (su `rotation.y` es hacia dónde mira; 0 = +Z)
 * @param {{ time: number, seed?: number, swipe?: number }} o `time` en segundos; `seed`, un número propio de cada zombi
 *   (para que no se mezan a la vez); `swipe`, avance del zarpazo de 0 a 1, o -1 si no está golpeando
 */
export function applyZombiePose(root, { time, seed = 0, swipe = -1 }) {
  const b = bonesOf(root);
  if (!b.LeftArm && !b.RightArm) return;
  const yaw = root.rotation.y;
  _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
  _left.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const sway = Math.sin(time * 2.1 + seed * 1.7);
  const hit = swipe >= 0 && swipe <= 1;
  // El zarpazo: arriba al empezar, abajo al acabar
  const lift = hit ? Math.cos(swipe * Math.PI) * 0.85 : 0;
  // Tronco hacia delante (más al golpear) y cabeza ladeada
  if (b.Spine1) turn(b.Spine1, _q.setFromAxisAngle(_left, 0.2 + (hit ? 0.18 * Math.sin(swipe * Math.PI) : 0) + sway * 0.03));
  if (b.Head) turn(b.Head, _q.setFromAxisAngle(_fwd, 0.28 * Math.sin(seed * 2.3 + 1) + sway * 0.05));
  const arm = (side, upper, fore, hand, high) => {
    const out = 0.16 * side;
    aim(upper, fore, _want.copy(_fwd).multiplyScalar(0.9).addScaledVector(_left, out).addScaledVector(UP, high + lift + sway * 0.07 * side));
    aim(fore, hand, _want.copy(_fwd).multiplyScalar(0.95).addScaledVector(_left, out * 0.4).addScaledVector(UP, high - 0.22 + lift * 0.8));
    // La mano, caída: su primer hijo (un dedo) marca hacia dónde apunta
    aim(hand, hand?.children.find((c) => c.isBone), _want.copy(_fwd).multiplyScalar(0.6).addScaledVector(UP, -0.75 + lift * 0.4));
  };
  arm(1, b.LeftArm, b.LeftForeArm, b.LeftHand, -0.08);
  arm(-1, b.RightArm, b.RightForeArm, b.RightHand, 0.1);
}
