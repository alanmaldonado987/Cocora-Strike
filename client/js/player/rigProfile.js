// client/js/player/rigProfile.js
// Perfil del esqueleto de un personaje (.glb) para animarlo: se calcula UNA vez al cargar el cuerpo (soldierAvatar.js,
// buildBodyTemplate) y deja dicho todo lo que la animación necesita saber de él, sin suponer nombres ni pose de reposo:
//  - bones: nombre canónico -> nombre real en este .glb. Acepta los alias habituales (Neck/neck, mixamorig:Hips,
//    Spine1/Spine01, HandMiddle1/HandFingers1...) y deja null lo que el cuerpo no tiene (dedos de La Garra).
//  - hasFingers: si tiene los huesos de los dedos (sin ellos se usa la mano rígida y los guantes de cinco dedos).
//  - hipsRest: posición de la cadera en reposo (unidades de la armadura): clipRetarget.js ancla ahí la x/z de los clips.
//  - poseFamily: 'T' (brazos horizontales) o 'A' (brazos caídos), por el ángulo del brazo en reposo.
//  - missing: huesos obligatorios que faltan (el cuerpo se anima igual: esas pistas se ignoran con un único aviso).
// Para un personaje nuevo basta con añadir su .glb a characterModels.js: el perfil lo adapta solo.
// Módulo puro (solo three): se prueba en Node (test/rigProfile.test.js).

import * as THREE from 'three';
import { rigOverrideFor } from './rigRegistry.js';

/** Huesos canónicos (los del soldado base de Meshy) y sus alias en otros esqueletos. */
export const RIG_BONES = Object.freeze({
  Hips: ['Hips', 'hips', 'Pelvis', 'pelvis', 'Root'],
  Spine02: ['Spine02', 'Spine', 'spine'],
  Spine01: ['Spine01', 'Spine1', 'spine1', 'spine01'],
  Spine: ['Spine', 'Spine2', 'spine2', 'Chest', 'chest'],
  neck: ['neck', 'Neck', 'neck_01'],
  Head: ['Head', 'head'],
  LeftShoulder: ['LeftShoulder', 'shoulder_l', 'L_Shoulder'],
  LeftArm: ['LeftArm', 'upperarm_l', 'L_UpperArm'],
  LeftForeArm: ['LeftForeArm', 'lowerarm_l', 'L_Forearm'],
  LeftHand: ['LeftHand', 'hand_l', 'L_Hand'],
  RightShoulder: ['RightShoulder', 'shoulder_r', 'R_Shoulder'],
  RightArm: ['RightArm', 'upperarm_r', 'R_UpperArm'],
  RightForeArm: ['RightForeArm', 'lowerarm_r', 'R_Forearm'],
  RightHand: ['RightHand', 'hand_r', 'R_Hand'],
  LeftUpLeg: ['LeftUpLeg', 'thigh_l', 'L_Thigh'],
  LeftLeg: ['LeftLeg', 'calf_l', 'L_Calf'],
  LeftFoot: ['LeftFoot', 'foot_l', 'L_Foot'],
  LeftToeBase: ['LeftToeBase', 'ball_l', 'L_Toe'],
  RightUpLeg: ['RightUpLeg', 'thigh_r', 'R_Thigh'],
  RightLeg: ['RightLeg', 'calf_r', 'R_Calf'],
  RightFoot: ['RightFoot', 'foot_r', 'R_Foot'],
  RightToeBase: ['RightToeBase', 'ball_r', 'R_Toe']
});

/** Dedos (opcionales): primera falange del índice/medio y pulgar de cada mano. */
export const RIG_FINGER_BONES = Object.freeze({
  LeftHandFingers1: ['LeftHandFingers1', 'LeftHandMiddle1', 'LeftHandIndex1'],
  LeftHandFingers2: ['LeftHandFingers2', 'LeftHandMiddle2', 'LeftHandIndex2'],
  LeftHandThumb1: ['LeftHandThumb1'],
  RightHandFingers1: ['RightHandFingers1', 'RightHandMiddle1', 'RightHandIndex1'],
  RightHandFingers2: ['RightHandFingers2', 'RightHandMiddle2', 'RightHandIndex2'],
  RightHandThumb1: ['RightHandThumb1']
});

/** Sin estos no se anima bien (cadera, columna, cabeza y extremidades); los demás son opcionales. */
const REQUIRED = Object.freeze(['Hips', 'Spine01', 'neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']);

/**
 * Clips de los paquetes del soldado que el juego no reproduce: no se adaptan a cada cuerpo (cada personaje se ahorra
 * esas copias y sus pistas en memoria).
 */
export const UNUSED_CLIPS = Object.freeze(new Set([
  'Boxing_Guard_Prep_Straight_Punch',
  'Kung_Fu_Punch',
  'Boxing_Guard_Right_Straight_Kick',
  'Simple_Kick',
  'Rifle_Charge_inplace',
  'kneel_reload',
  'carry_heavy'
]));

/** Brazo más de esto (rad) por debajo de la horizontal en reposo: pose A. */
const A_POSE_MIN_DROP = 0.35;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * Busca cada hueso canónico por sus alias (en ese orden). Un alias solo vale una vez (Spine es el nombre de Spine02 en
 * esqueletos de tres vértebras pero el de la tercera en el de Meshy: se prueba primero el nombre exacto).
 * @param {Set<string>} names
 * @param {Record<string, readonly string[]>} table
 */
function resolveNames(names, table) {
  const out = {};
  const used = new Set();
  // Primero los nombres exactos (canónicos), luego los alias
  for (const key of Object.keys(table)) if (names.has(key)) { out[key] = key; used.add(key); }
  for (const [key, aliases] of Object.entries(table)) {
    if (out[key]) continue;
    out[key] = null;
    for (const alias of aliases) {
      const found = [...names].find((n) => !used.has(n) && (n === alias || n.endsWith(`:${alias}`) || n.endsWith(`_${alias}`)));
      if (found) {
        out[key] = found;
        used.add(found);
        break;
      }
    }
  }
  return out;
}

/**
 * Perfil del esqueleto de un cuerpo con piel (o de un archivo solo de animaciones, con `isJoint`).
 * @param {THREE.Object3D} scene
 * @param {(o: THREE.Object3D) => boolean} [isJoint]
 */
export function buildRigProfile(scene, isJoint = (o) => o.isBone, override = null) {
  scene.updateMatrixWorld(true);
  const nodes = new Map();
  scene.traverse((o) => {
    if (isJoint(o)) nodes.set(o.name, o);
  });
  const names = new Set(nodes.keys());
  const bones = resolveNames(names, RIG_BONES);
  const fingers = resolveNames(names, RIG_FINGER_BONES);
  const hasFingers = override?.fingers === false ? false : Object.values(fingers).every(Boolean);
  const hips = bones.Hips ? nodes.get(bones.Hips) : null;
  const hipsRest = override?.hipsRest ? new THREE.Vector3(...override.hipsRest) : hips ? hips.position.clone() : new THREE.Vector3();
  // Familia de pose: caída del brazo izquierdo respecto a la horizontal, en el espacio del modelo
  let poseFamily = 'A';
  const arm = bones.LeftArm && nodes.get(bones.LeftArm);
  const fore = bones.LeftForeArm && nodes.get(bones.LeftForeArm);
  if (arm && fore) {
    arm.getWorldPosition(_a);
    fore.getWorldPosition(_b);
    _b.sub(_a).applyQuaternion(scene.getWorldQuaternion(new THREE.Quaternion()).invert());
    const drop = Math.atan2(-_b.y, Math.hypot(_b.x, _b.z));
    poseFamily = drop > A_POSE_MIN_DROP ? 'A' : 'T';
  }
  if (override?.family) poseFamily = override.family;
  return {
    bones: { ...bones, ...(hasFingers ? fingers : Object.fromEntries(Object.keys(fingers).map((k) => [k, null]))) },
    hasFingers,
    hipsRest,
    poseFamily,
    missing: REQUIRED.filter((k) => !bones[k])
  };
}

/**
 * Nombre real de un hueso canónico en este cuerpo (o el canónico si no hay perfil). Para buscar en el mapa de huesos del
 * avatar: `bones.get(rigBone(profile, 'neck'))`.
 * @param {ReturnType<typeof buildRigProfile> | null | undefined} profile
 * @param {string} key
 */
export function rigBone(profile, key) {
  return profile?.bones?.[key] ?? key;
}

const _warned = new Set();
/** Un solo aviso por mensaje (un hueso o un clip que falta no debe llenar la consola en cada cuerpo). */
export function warnOnce(msg) {
  if (_warned.has(msg)) return;
  _warned.add(msg);
  console.warn(msg);
}

/**
 * Lo que hace falta para animar un cuerpo nuevo, en un paso: perfil del esqueleto y nombres de pistas de los clips
 * renombradas a sus huesos (si usa alias). Devuelve el perfil; avisa una vez de lo que falta.
 * @param {THREE.Object3D} scene
 * @param {string} [label] nombre del archivo, para el aviso
 */
export function normalizeBodyForAnim(scene, label = 'personaje') {
  const override = rigOverrideFor(label);
  const profile = buildRigProfile(scene, undefined, override);
  profile.override = override;
  // Huesos con alias: se renombran al canónico, así los clips (con nombres canónicos) los encuentran
  for (const [key, real] of Object.entries(profile.bones)) {
    if (!real || real === key) continue;
    const node = scene.getObjectByName(real);
    if (node && !scene.getObjectByName(key)) node.name = key;
    profile.bones[key] = key;
  }
  if (profile.missing.length) warnOnce(`[rigProfile] ${label}: sin ${profile.missing.join(', ')} (esas pistas se ignoran)`);
  return profile;
}
