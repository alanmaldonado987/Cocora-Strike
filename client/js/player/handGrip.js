// client/js/player/handGrip.js
// Cierre de las manos sobre el arma. Los cuerpos llevan tres huesos de dedos por mano (tools/lib/handRig.mjs):
// <Lado>HandFingers1 (nudillos), <Lado>HandFingers2 (segunda falange) y <Lado>HandThumb1. Ninguna animación los
// mueve: aquí se doblan cada fotograma según lo que sostiene cada mano. En reposo su +Y va a lo largo del dedo y +Z
// hacia la palma, así que cerrar = girar sobre su +X.
import * as THREE from 'three';

export const FINGER_BONE_SUFFIXES = Object.freeze({ f1: 'HandFingers1', f2: 'HandFingers2', thumb: 'HandThumb1' });

/** Ángulos (rad) de nudillos, segunda falange y pulgar para cada forma de agarre. */
export const GRIP_POSES = Object.freeze({
  relaxed: Object.freeze({ f1: 0.3, f2: 0.4, thumb: 0.15 }),
  // Puño cerrado sobre un mango (cuchillo, machete)
  fist: Object.freeze({ f1: 1.45, f2: 1.55, thumb: 0.95 }),
  // Puño de pelea, sin nada dentro: cierra del todo
  punch: Object.freeze({ f1: 1.6, f2: 1.7, thumb: 1.05 }),
  // Empuñadura de pistola o de fusil, con el índice algo más suelto (index: cuánto cierra el índice, sobre el gatillo)
  handle: Object.freeze({ f1: 1.2, f2: 1.3, thumb: 1.0, index: 0.8 }),
  // Mano de apoyo bajo el guardamanos
  forend: Object.freeze({ f1: 1.0, f2: 1.1, thumb: 0.45 }),
  // Granada o botiquín en la palma
  cup: Object.freeze({ f1: 0.95, f2: 1.05, thumb: 0.8 }),
  // Algo fino entre las yemas del índice y el pulgar (el porro del gesto)
  pinch: Object.freeze({ f1: 0.75, f2: 0.8, thumb: 0.75 }),
  // Puño en el manubrio con el índice estirado hacia la maneta del freno (conduciendo moto o bici)
  lever: Object.freeze({ f1: 1.45, f2: 1.55, thumb: 0.95, index: 0.3 })
});

const _xAxis = new THREE.Vector3(1, 0, 0);
const _q = new THREE.Quaternion();

/**
 * Huesos de los dedos de una mano (null si el cuerpo no los tiene) con su orientación de reposo.
 * @param {Map<string, THREE.Bone>} bones
 * @param {'Left'|'Right'} side
 */
export function createHandRig(bones, side) {
  const f1 = bones.get(`${side}${FINGER_BONE_SUFFIXES.f1}`);
  if (!f1) return null;
  const f2 = bones.get(`${side}${FINGER_BONE_SUFFIXES.f2}`) || null;
  const thumb = bones.get(`${side}${FINGER_BONE_SUFFIXES.thumb}`) || null;
  return {
    f1,
    f2,
    thumb,
    rest: [f1.quaternion.clone(), f2?.quaternion.clone() || null, thumb?.quaternion.clone() || null],
    curl: { f1: GRIP_POSES.relaxed.f1, f2: GRIP_POSES.relaxed.f2, thumb: GRIP_POSES.relaxed.thumb, index: 1 },
    /** Mano de cinco dedos (handModel.js) que sigue a este agarre, si el cuerpo la lleva. */
    five: null
  };
}

/**
 * Lleva la mano hacia el agarre `pose` (suavizado) y dobla los dedos desde su orientación de reposo.
 * @param {ReturnType<typeof createHandRig>} rig
 * @param {{ f1: number, f2: number, thumb: number, index?: number }} pose
 * @param {number} dt
 */
export function applyHandGrip(rig, pose, dt) {
  if (!rig) return;
  const k = dt > 0 ? 1 - Math.exp(-dt * 16) : 1;
  const c = rig.curl;
  c.f1 += (pose.f1 - c.f1) * k;
  c.f2 += (pose.f2 - c.f2) * k;
  c.thumb += (pose.thumb - c.thumb) * k;
  c.index += ((pose.index ?? 1) - c.index) * k;
  if (rig.five) poseFingerHand(rig.five, c);
  rig.f1.quaternion.copy(rig.rest[0]).multiply(_q.setFromAxisAngle(_xAxis, c.f1));
  if (rig.f2) rig.f2.quaternion.copy(rig.rest[1]).multiply(_q.setFromAxisAngle(_xAxis, c.f2));
  if (rig.thumb) rig.thumb.quaternion.copy(rig.rest[2]).multiply(_q.setFromAxisAngle(_xAxis, c.thumb));
}

/**
 * Agarre de cada mano según el arma y lo que está haciendo el personaje.
 * @param {{ weapon: string, weaponVisible: boolean, armed: boolean, leftOnForend: boolean, healing: boolean, deployed: string | null, holdingRound: boolean }} s
 * @returns {{ right: keyof GRIP_POSES, left: keyof GRIP_POSES }}
 */
export function pickGripPoses(s) {
  if (s.deployed === 'tripod') return { right: 'handle', left: 'forend' };
  if (s.deployed === 'mortar') return { right: s.holdingRound ? 'cup' : 'relaxed', left: s.holdingRound ? 'cup' : 'relaxed' };
  const left = s.healing ? 'cup' : s.leftOnForend ? 'forend' : 'relaxed';
  if (!s.weaponVisible) return { right: 'relaxed', left };
  if (s.weapon === 'fists') return { right: 'fist', left };
  if (s.weapon === 'throwable') return { right: 'cup', left };
  return { right: 'handle', left };
}

/**
 * Punto y orientación (espacio local del hueso de la mano) del mango dentro del puño cerrado, medidos en la pose de
 * reposo: el mango cruza el puño a lo largo del eje de giro de los dedos, saliendo por el lado del pulgar, un poco
 * hacia la palma desde los nudillos. null si el cuerpo no tiene dedos.
 * @param {THREE.Bone} hand
 * @param {Map<string, THREE.Bone>} bones
 * @param {'Left'|'Right'} side
 */
export function measureFistGrip(hand, bones, side) {
  const f1 = bones.get(`${side}${FINGER_BONE_SUFFIXES.f1}`);
  if (!hand || !f1) return null;
  const thumb = bones.get(`${side}${FINGER_BONE_SUFFIXES.thumb}`);
  const along = new THREE.Vector3(0, 1, 0).applyQuaternion(f1.quaternion); // hacia las puntas
  const palm = new THREE.Vector3(0, 0, 1).applyQuaternion(f1.quaternion);
  const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(f1.quaternion); // eje del puño
  if (thumb && thumb.position.clone().sub(f1.position).dot(axis) < 0) axis.negate();
  const knuckle = f1.position.length();
  const pos = f1.position.clone().addScaledVector(palm, knuckle * 0.3).addScaledVector(along, -knuckle * 0.08);
  // Marco del arma: +Z (hoja / cañón) por el eje del puño hacia el pulgar, +Y hacia las puntas de los dedos
  const z = axis.clone().normalize();
  const y = along.clone().addScaledVector(z, -along.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return { pos, quat };
}

/**
 * Cierra los cinco dedos con los ángulos del agarre (los mismos de la manopla: nudillos, segunda falange, pulgar) y
 * el índice aparte (en la empuñadura queda más suelto, sobre el gatillo).
 * @param {import('./handModel.js').FingerHand} hand
 * @param {{ f1: number, f2: number, thumb: number, index: number }} c ángulos actuales (rad); index = factor del índice
 */
export function poseFingerHand(hand, c) {
  for (const f of hand.fingers) {
    const k = f.k * (f.index ? c.index : 1);
    f.bones[0].quaternion.copy(f.rest).multiply(_q.setFromAxisAngle(_xAxis, c.f1 * k));
    f.bones[1].quaternion.setFromAxisAngle(_xAxis, c.f2 * k);
    f.bones[2].quaternion.setFromAxisAngle(_xAxis, c.f2 * 0.7 * k);
  }
  if (hand.thumb) {
    hand.thumb.bones[0].quaternion.copy(hand.thumb.rest).multiply(_q.setFromAxisAngle(_xAxis, c.thumb));
    hand.thumb.bones[1].quaternion.setFromAxisAngle(_xAxis, c.thumb * 0.8);
  }
}
