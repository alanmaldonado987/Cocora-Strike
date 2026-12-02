// client/js/player/soldierAvatar.js
// Avatar de soldado con esqueleto (modelo Meshy del repo CocoraStrike, 24 huesos) que sustituye al antiguo avatar
// de piezas geométricas. Mantiene EXACTAMENTE la API pública que usan el jugador local, la red y los bots:
//   root, parachute, weapons, animate(...), setWeapon, setOpacity, setHealth, triggerDamageFlash,
//   triggerFireEffect, getMuzzleWorldPosition, dispose.
// La animación usa un grafo de Animouse sobre THREE.AnimationMixer (ver soldierAnimGraph.js): blend trees de
// locomoción (idle-caminar-correr) y de agachado mezclados por la velocidad, estados de salto, nado, deslizar y
// muerte con fundidos, golpes superpuestos y una pose de apuntado en la parte superior con arma de fuego.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PLAYER_STATE, MOVE_MODE } from '/shared/mapData.js';
import { loadCocoraGltf, isSharedCocoraResource, createCocoraModel } from '../world/cocoraAssets.js';
import { prepareAvatarMaterialsForFade, applyAvatarOpacity, applyActiveWeaponVisibility, readMuzzleWorldPosition } from './avatarPerf.js';
import { pickSoldierClip, SOLDIER_CLIPS, SOLDIER_NODES } from './soldierClips.js';
import { createSoldierAnimGraph } from './soldierAnimGraph.js';
import { FOOT_IK, createFootIKState, updateFootIK } from './footIK.js';
import { solveTwoBoneIK, rotateBoneWorld } from './boneIK.js';
import { sampleReloadMotion, createReloadSample } from './reloadMotion.js';
import { createAerodynamicFallState, stepAerodynamicFallPose } from './animation.js';

const SOLDIER_HEIGHT_M = 1.78;
/** Giro del modelo para que mire a +Z (frente del avatar en el juego). */
const SOLDIER_YAW = 0;
/** Agarre del arma respecto a la muñeca (hueso RightHand), en metros y en ejes del avatar con la pose de apuntado. */
const GRIP_OFFSET_M = new THREE.Vector3(0, -0.03, 0.07);
/**
 * Banco de tropa de CH-47 y AC-130 (medido en sus constructores, metros desde el punto de anclaje del jugador en
 * el piso): cara superior de la lona a 0.477 m y respaldo 0.329 m por detrás.
 */
export const TROOP_SEAT = Object.freeze({ seatTopY: 0.477, backZ: -0.329 });
/**
 * Calibración del soldado sentado (medida sobre la malla con piel):
 * - GLUTE_DEPTH: de la articulación de la cadera a la cara inferior de glúteo/muslo con el muslo horizontal.
 * - BACK_FROM_HIP: de la articulación de la cadera a la espalda (chaleco) en Z.
 * - BACK_GAP: holgura entre espalda y respaldo; SIT_LEAN: inclinación del tronco hacia el respaldo (rad).
 * - ANKLE_H / TOE_H: altura del tobillo y de la punta del pie sobre el piso con la bota plana.
 */
const GLUTE_DEPTH = 0.084;
const BACK_FROM_HIP = -0.139;
const BACK_GAP = 0.02;
const SIT_LEAN = 0.07;
const ANKLE_H = 0.157;
const TOE_H = 0.05;
/** Pantorrilla algo adelantada respecto a la vertical (rad): rodilla a ~93-97° con este banco. */
const SHIN_FWD = 0.1;
const LEG_SIDES = [
  { sign: 1, upLeg: 'LeftUpLeg', leg: 'LeftLeg', foot: 'LeftFoot', toe: 'LeftToeBase', arm: 'LeftArm', fore: 'LeftForeArm', hand: 'LeftHand' },
  { sign: -1, upLeg: 'RightUpLeg', leg: 'RightLeg', foot: 'RightFoot', toe: 'RightToeBase', arm: 'RightArm', fore: 'RightForeArm', hand: 'RightHand' }
];
/**
 * Dónde va la mano derecha al apuntar, respecto al cuello (metros, ejes del avatar: +Z al frente, -X su derecha).
 * Relativo al cuello para que siga al cuerpo al agacharse, saltar o deslizarse.
 */
const RIFLE_HOLD = { x: -0.13, y: -0.18, z: 0.3 };
const HANDGUN_HOLD = { x: -0.04, y: -0.14, z: 0.48 };
const HANDGUN_IDS = new Set(['pistol', 'revolver']);
/** Pivote de vuelo (altura del vientre): el cuerpo gira a su alrededor para descenso controlado sin invertirse. */
const FLIGHT_PIVOT_Y = 1.0;
/**
 * Poses tácticas de manos respecto al cuello (dentro del alcance real de ~0.46 m del brazo para no estirar la malla):
 * - SKYDIVE_HAND: posición Boxman (codos flexionados ~90° a altura de hombros, antebrazos firmes hacia adelante).
 * - SKYDIVE_DIVE_HAND: pegados firmemente a los costados del torso con manos apuntando atrás/arriba en picada.
 * - CHUTE_HAND: levantadas de forma natural sujetando los elevadores del arnés a altura de cabeza/hombros.
 */
const SKYDIVE_HAND = { x: 0.40, y: 0.18, z: 0.22 };
const SKYDIVE_DIVE_HAND = { x: 0.20, y: -0.44, z: -0.06 };
const RAMP_DIVE_HAND = { x: 0.42, y: 0.20, z: 0.24 };
const CHUTE_HAND = { x: 0.21, y: 0.21, z: 0.14 };
/** Seguimiento firme del rumbo de cámara en el aire (1/s), sin giros rezagados que provoquen volteretas. */
const AIR_YAW_FOLLOW = 11.0;
/** Huesos que toma la pose de apuntado (sin columna ni cabeza: el clip original gira el torso). */
const AIM_BONES = ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'];

const FOOT_SIDES = [
  { up: 'LeftUpLeg', leg: 'LeftLeg', foot: 'LeftFoot' },
  { up: 'RightUpLeg', leg: 'RightLeg', foot: 'RightFoot' }
];
/** Desfase (m) por debajo del cual un pie no se corrige. */
const FOOT_IK_EPS_M = 0.01;
/** (x, z, refY) => cota del suelo (terreno, puentes, escaleras y pisos). La fija main.js al cargar el mapa. */
let _groundSampler = null;
export function setSoldierGroundSampler(fn) {
  _groundSampler = typeof fn === 'function' ? fn : null;
}

let _template = null; // { scene, clips: Map<string, AnimationClip>, aimPose: Map<string, Quaternion>, scale, offsetY }
let _loading = null;
/**
 * Cuerpos alternativos del Ejército (Meshy, mismo esqueleto de 24 huesos que soldier.glb): reutilizan los clips y la
 * pose de apuntado del soldado base; cada jugador recibe uno según su colorIdx. Si ninguno carga, se usa el base.
 */
const SOLDIER_VARIANT_FILES = [
  'characters/soldier_selva.glb',
  'characters/soldier_oficial.glb',
  'characters/soldier_montana.glb',
  // Personajes de CocoraStrikeUnity con el esqueleto del soldado (tools/build_character_variants.mjs)
  'characters/character_paisa.glb',
  'characters/character_guerrillero.glb'
];
/** Personaje del selector de la sala (shared/loadout.js) -> índice en SOLDIER_VARIANT_FILES; 'base' es el soldado base. */
const CHARACTER_VARIANT_INDEX = Object.freeze({ selva: 0, oficial: 1, montana: 2, paisa: 3, guerrillero: 4 });
/** Con 'auto' solo se reparten uniformes del Ejército (como antes de existir el selector). */
const AUTO_VARIANT_COUNT = 3;
/** @type {Array<{ scene: THREE.Object3D, clips: Map<string, THREE.AnimationClip>, aimPose: Map<string, THREE.Quaternion>, scale: number, offsetY: number, mountQuat: THREE.Quaternion, mountPos: THREE.Vector3 }>} */
let _variants = [];

/** Escala, apoyo en el piso y montaje del arma de un cuerpo con piel (plantilla compartida o variante). */
function buildBodyTemplate(scene, clips, aimPose) {
  scene.rotation.y = SOLDIER_YAW;
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  const scale = SOLDIER_HEIGHT_M / Math.max(0.01, box.max.y - box.min.y);
  return { scene, clips, aimPose, scale, offsetY: -box.min.y * scale, ...calibrateHandMount(scene, aimPose, scale) };
}

/**
 * Plantilla de cuerpo para un jugador: el personaje elegido en la sala ('base', 'selva', 'oficial', 'montana') o,
 * con 'auto', una variante fija por colorIdx (mismo índice = mismo uniforme en todos los clientes).
 */
export function soldierTemplateFor(colorIdx, character = 'auto') {
  if (character === 'base') return _template;
  const chosen = CHARACTER_VARIANT_INDEX[character];
  if (chosen !== undefined) return _variants[chosen] || _template;
  const available = _variants.slice(0, AUTO_VARIANT_COUNT).filter(Boolean);
  if (available.length === 0) return _template;
  return available[Math.abs(Math.trunc(Number(colorIdx) || 0)) % available.length];
}

/**
 * Copia del personaje en una pose de reposo (primer tramo del clip de espera) para retratos de la sala: mide
 * SOLDIER_HEIGHT_M, con los pies en y = 0 y mirando a +Z. null si el soldado aún no cargó.
 * @param {string} character id de shared/loadout.js
 */
export function createSoldierPortraitModel(character) {
  const tpl = soldierTemplateFor(0, character);
  if (!tpl) return null;
  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  const idle = tpl.clips.get(SOLDIER_CLIPS.idle);
  if (idle) {
    const mixer = new THREE.AnimationMixer(body);
    mixer.clipAction(idle).play();
    // Sin detener la acción: al detenerla el mezclador devuelve los huesos a la pose de enlace (T)
    mixer.setTime(Math.min(0.6, idle.duration * 0.25));
  }
  const holder = new THREE.Group();
  holder.add(body);
  holder.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  return holder;
}

/** Precarga el soldado y sus clips (una vez). Resuelve a true si quedó listo. */
export function preloadSoldierModel() {
  _loading ??= (async () => {
    try {
      const [base, moves, combat] = await Promise.all([
        loadCocoraGltf('characters/soldier.glb'),
        loadCocoraGltf('characters/soldier_moves.anim.glb'),
        loadCocoraGltf('characters/soldier_combat.anim.glb')
      ]);
      const clips = new Map();
      for (const c of [...base.animations, ...moves.animations, ...combat.animations]) {
        clips.set(c.name, pinRootMotion(c));
      }
      const aimPose = extractPose(clips.get(SOLDIER_CLIPS.aim), AIM_BONES);
      _template = buildBodyTemplate(base.scene, clips, aimPose);
      // Variantes opcionales: una que falle no impide jugar con las demás (o con el soldado base)
      const loaded = await Promise.all(SOLDIER_VARIANT_FILES.map((f) => loadCocoraGltf(f).catch((err) => {
        console.warn(`[soldierAvatar] variante no disponible (${f}):`, err?.message || err);
        return null;
      })));
      // Se conserva la posición de cada archivo (null si no cargó) para que el personaje elegido sea el mismo cuerpo
      _variants = loaded.map((g) => (g ? buildBodyTemplate(g.scene, clips, aimPose) : null));
      return true;
    } catch (err) {
      console.warn('[soldierAvatar] no se pudo cargar el soldado:', err?.message || err);
      return false;
    }
  })();
  return _loading;
}

// Calcula una sola vez cómo montar el arma en la mano: con la pose de apuntado aplicada, el cañón (+Z del arma)
// debe quedar hacia el frente del avatar y horizontal. Así no hay que ajustar ángulos a mano por cada rig.
function calibrateHandMount(scene, aimPose, scale) {
  const bones = new Map();
  scene.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  const hand = bones.get('RightHand');
  if (!hand) return { mountQuat: new THREE.Quaternion(), mountPos: new THREE.Vector3() };
  const saved = new Map();
  for (const [name, q] of aimPose) {
    const b = bones.get(name);
    if (!b) continue;
    saved.set(b, b.quaternion.clone());
    b.quaternion.copy(q);
  }
  scene.updateMatrixWorld(true);
  const handQuat = hand.getWorldQuaternion(new THREE.Quaternion());
  const handScale = hand.getWorldScale(new THREE.Vector3()).x;
  const inv = handQuat.clone().invert();
  const mountQuat = inv.clone(); // handQuat * mountQuat = identidad (ejes del avatar)
  // Desplazamiento del agarre: metros del avatar -> unidades de la plantilla -> espacio local del hueso
  const mountPos = GRIP_OFFSET_M.clone().divideScalar(scale).applyQuaternion(inv).divideScalar(handScale);
  // Orientación de cada mano RESPECTO AL ARMA en la pose de apuntado (el arma calibrada = ejes del avatar): la
  // primera persona la reutiliza para que las palmas envuelvan empuñadura y guardamanos
  const rightHandRel = handQuat.clone();
  const leftHandRel = bones.get('LeftHand') ? bones.get('LeftHand').getWorldQuaternion(new THREE.Quaternion()) : handQuat.clone();
  for (const [b, q] of saved) b.quaternion.copy(q); // la plantilla vuelve a su pose de reposo antes de clonarse
  scene.updateMatrixWorld(true);
  return { mountQuat, mountPos, rightHandRel, leftHandRel };
}

export function isSoldierModelReady() {
  return _template !== null;
}

// Los clips "inplace" aún pueden desplazar la cadera en X/Z: se fija en su posición inicial para que el avatar
// no se separe de su posición de red (la altura sí se conserva: agacharse y caer bajan la cadera).
function pinRootMotion(clip) {
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.position') || !/Hips/i.test(track.name)) continue;
    const v = track.values;
    const x0 = v[0];
    const z0 = v[2];
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
  return clip;
}

// Primer fotograma de un clip como pose estática por hueso (para la postura de apuntado)
function extractPose(clip, bones) {
  const pose = new Map();
  if (!clip) return pose;
  for (const track of clip.tracks) {
    const [node, prop] = track.name.split('.');
    if (prop !== 'quaternion' || !bones.includes(node)) continue;
    pose.set(node, new THREE.Quaternion().fromArray(track.values, 0));
  }
  return pose;
}

const _lateral = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _flightUp = new THREE.Vector3();
const _upVec = new THREE.Vector3();
const _handPose = { x: 0, y: 0, z: 0 };
const _target = new THREE.Vector3();
const _neckLocal = new THREE.Vector3();
const _euler = new THREE.Euler();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _qPitch = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _ankle = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _up = new THREE.Vector3();
const _side = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------------------------
// Poses procedurales compartidas por el jugador y la tripulación de las aeronaves (misma calibración).
// Todas trabajan en el marco `frame` (un Object3D a escala métrica con el origen en el piso y +Z al frente).
// ---------------------------------------------------------------------------------------------------------------

/** Gira `bone` para que su hijo `child` apunte a `target` (mundo); `blend` 0..1. */
function aimBoneAt(bone, child, target, blend = 1) {
  if (!bone || !child || blend <= 0.001) return;
  bone.getWorldPosition(_pA);
  child.getWorldPosition(_pB);
  _vA.subVectors(_pB, _pA);
  _vB.subVectors(target, _pA);
  if (_vA.lengthSq() < 1e-10 || _vB.lengthSq() < 1e-10) return;
  _vA.normalize();
  _vB.normalize();
  const angle = _vA.angleTo(_vB);
  if (angle < 1e-4) return;
  _axis.crossVectors(_vA, _vB);
  if (_axis.lengthSq() < 1e-12) return;
  rotateBoneWorld(bone, _axis.normalize(), angle * blend);
}

/**
 * Rodilla de una pierna de longitudes fijas entre cadera y tobillo (marco local, +Z al frente): queda en el plano
 * vertical que los une, flexionada hacia delante. Si no alcanza, la pierna queda estirada hacia el tobillo.
 */
function solveKnee(hip, ankle, thigh, shin, out) {
  _vA.subVectors(ankle, hip);
  const d = Math.min(_vA.length(), thigh + shin - 1e-4);
  _vA.normalize();
  const a = (thigh * thigh - shin * shin + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, thigh * thigh - a * a));
  // Perpendicular a la pierna hacia el frente (+Z) dentro del plano vertical
  _vB.set(0, 0, 1).addScaledVector(_vA, -_vA.z);
  if (_vB.lengthSq() < 1e-8) _vB.set(0, 0, 1);
  _vB.normalize();
  return out.copy(hip).addScaledVector(_vA, a).addScaledVector(_vB, h);
}

/** Lleva una pierna a rodilla/tobillo dados (coordenadas de `frame`) y deja la bota plana sobre el piso. */
function placeLeg(frame, bones, side, kneeLocal, ankleLocal, blend) {
  const upLeg = bones.get(side.upLeg);
  const leg = bones.get(side.leg);
  const foot = bones.get(side.foot);
  const toe = bones.get(side.toe);
  if (!upLeg || !leg || !foot) return;
  aimBoneAt(upLeg, leg, frame.localToWorld(_pC.copy(kneeLocal)), blend);
  aimBoneAt(leg, foot, frame.localToWorld(_pC.copy(ankleLocal)), blend);
  if (toe) {
    // Punta del pie al frente y a la altura de la suela: bota apoyada sin hundirse ni levantarse
    frame.worldToLocal(foot.getWorldPosition(_pC));
    const footLen = foot.getWorldPosition(_pA).distanceTo(toe.getWorldPosition(_pB));
    const dy = _pC.y - TOE_H;
    const horiz = Math.sqrt(Math.max(0.0001, footLen * footLen - dy * dy));
    _toe.set(_pC.x + side.sign * 0.02, TOE_H, _pC.z + horiz);
    aimBoneAt(foot, toe, frame.localToWorld(_toe), blend);
  }
}

/**
 * Sentado (banco de tropa o butaca de cabina): cadera exactamente sobre el cojín, espalda junto al respaldo, muslos
 * casi paralelos al asiento, rodillas a ~95-100°, botas planas en el piso y manos sobre los muslos o los mandos.
 * Sustituye a la antigua rotación fija de cadera/rodilla sobre el clip, que hundía la pelvis en la lona y doblaba
 * la pierna derecha hacia atrás (el idle tiene una pierna adelantada).
 * @param {{ frame: THREE.Object3D, body: THREE.Object3D, bones: Map<string, THREE.Object3D> }} rig
 * @param {number} blend 0..1
 * @param {{ seatTopY: number, backZ: number, hands?: (THREE.Vector3|null)[] | null }} seat
 */
export function applySeatedPose(rig, blend, seat) {
  if (blend <= 0.01) return;
  const { frame, body, bones } = rig;
  const upL = bones.get('LeftUpLeg');
  const upR = bones.get('RightUpLeg');
  if (!upL || !upR) return;

  // 0) Pelvis de frente: el idle la deja girada (una pierna adelantada); se endereza sobre la vertical
  _up.set(0, 1, 0).transformDirection(frame.matrixWorld);
  frame.worldToLocal(upL.getWorldPosition(_pA));
  frame.worldToLocal(upR.getWorldPosition(_pB));
  rotateBoneWorld(bones.get('Hips'), _up, Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x) * blend);

  // 1) Cadera sobre el cojín y espalda a BACK_GAP del respaldo (corrige la altura medida, no la supone)
  frame.worldToLocal(upL.getWorldPosition(_pA));
  frame.worldToLocal(upR.getWorldPosition(_pB));
  _hip.addVectors(_pA, _pB).multiplyScalar(0.5);
  const targetY = seat.seatTopY + GLUTE_DEPTH;
  const targetZ = seat.backZ + BACK_GAP - BACK_FROM_HIP;
  const bodyScale = body.parent ? body.parent.getWorldScale(_pC).y / frame.getWorldScale(_vA).y : 1;
  body.position.y += ((targetY - _hip.y) * blend) / bodyScale;
  body.position.z += ((targetZ - _hip.z) * blend) / bodyScale;

  // 2) Tronco apoyado en el respaldo
  _side.set(1, 0, 0).transformDirection(frame.matrixWorld);
  rotateBoneWorld(bones.get('Spine01'), _side, -SIT_LEAN * blend);

  // 3) Piernas: muslo hasta la rodilla (pendiente justa para que la pantorrilla baje vertical hasta el tobillo)
  for (const side of LEG_SIDES) {
    const up = bones.get(side.upLeg);
    const leg = bones.get(side.leg);
    const foot = bones.get(side.foot);
    if (!up || !leg || !foot) continue;
    const thigh = up.getWorldPosition(_pA).distanceTo(leg.getWorldPosition(_pB)) / frame.getWorldScale(_vA).y;
    const shin = leg.getWorldPosition(_pA).distanceTo(foot.getWorldPosition(_pB)) / frame.getWorldScale(_vA).y;
    frame.worldToLocal(up.getWorldPosition(_hip));
    const drop = _hip.y - ANKLE_H;
    const shinDown = shin * Math.cos(SHIN_FWD);
    const sinT = Math.max(-0.2, Math.min(0.7, (drop - shinDown) / Math.max(0.05, thigh)));
    const cosT = Math.sqrt(1 - sinT * sinT);
    _knee.set(_hip.x + side.sign * 0.03, _hip.y - thigh * sinT, _hip.z + thigh * cosT);
    _ankle.set(_hip.x + side.sign * 0.05, _knee.y - shinDown, _knee.z + shin * Math.sin(SHIN_FWD));
    placeLeg(frame, bones, side, _knee, _ankle, blend);
  }

  // 4) Manos: a los mandos si los hay, si no apoyadas sobre la mitad de cada muslo
  for (let i = 0; i < LEG_SIDES.length; i++) {
    const side = LEG_SIDES[i];
    const hand = bones.get(side.hand);
    if (!hand) continue;
    const ctrl = seat.hands?.[i];
    if (ctrl) {
      _pC.copy(ctrl);
    } else {
      const up = bones.get(side.upLeg);
      const leg = bones.get(side.leg);
      frame.worldToLocal(up.getWorldPosition(_hip));
      frame.worldToLocal(leg.getWorldPosition(_knee));
      _pC.lerpVectors(_hip, _knee, 0.6);
      _pC.x += side.sign * 0.035;
      _pC.y += 0.1;
      frame.localToWorld(_pC);
    }
    solveTwoBoneIK(bones.get(side.arm), bones.get(side.fore), hand, _pC, blend);
  }
}

/**
 * Artillero de pie en el afuste: rodillas algo flexionadas, pie izquierdo adelantado, tronco inclinado hacia el
 * arma y girado con el afuste, manos en las empuñaduras (siguen pan/tilt) y retroceso en hombros al disparar.
 * @param {{ frame: THREE.Object3D, body: THREE.Object3D, bones: Map<string, THREE.Object3D> }} rig
 * @param {{ gripL: THREE.Vector3, gripR: THREE.Vector3, twist: number, recoil: number }} g
 */
export function applyGunnerPose(rig, g) {
  const { frame, body, bones } = rig;
  const scale = frame.getWorldScale(_vA).y;
  body.position.y -= 0.05 / (body.parent ? body.parent.getWorldScale(_pC).y / scale : 1);
  _side.set(1, 0, 0).transformDirection(frame.matrixWorld);
  _up.set(0, 1, 0).transformDirection(frame.matrixWorld);
  // Torso: se inclina hacia el arma y gira con el afuste (la cadera acompaña un poco, el resto la columna)
  rotateBoneWorld(bones.get('Hips'), _up, g.twist * 0.25);
  rotateBoneWorld(bones.get('Spine01'), _up, g.twist * 0.55);
  rotateBoneWorld(bones.get('Spine01'), _side, 0.17 + g.recoil * 0.02);
  // Piernas: base firme, pie izquierdo adelantado y derecho atrás, botas planas. La rodilla se resuelve con las
  // longitudes reales de muslo y pantorrilla (flexionada hacia el frente) para que el tobillo llegue al piso
  for (const side of LEG_SIDES) {
    const up = bones.get(side.upLeg);
    const leg = bones.get(side.leg);
    const foot = bones.get(side.foot);
    if (!up || !leg || !foot) continue;
    const thigh = up.getWorldPosition(_pA).distanceTo(leg.getWorldPosition(_pB)) / scale;
    const shin = leg.getWorldPosition(_pA).distanceTo(foot.getWorldPosition(_pB)) / scale;
    frame.worldToLocal(up.getWorldPosition(_hip));
    _ankle.set(side.sign * 0.15, ANKLE_H, side.sign > 0 ? 0.12 : -0.12);
    solveKnee(_hip, _ankle, thigh, shin, _knee);
    placeLeg(frame, bones, side, _knee, _ankle, 1);
  }
  // Hombros: sacudida corta con cada pulso de retroceso
  if (g.recoil > 0.001) {
    rotateBoneWorld(bones.get('LeftShoulder'), _side, g.recoil * 0.026);
    rotateBoneWorld(bones.get('RightShoulder'), _side, g.recoil * 0.026);
  }
  solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), bones.get('LeftHand'), g.gripL, 1);
  solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), bones.get('RightHand'), g.gripR, 1);
}

/**
 * @param {string} name
 * @param {number} colorIdx
 * @param {boolean} isLocal
 * @param {{ createParachute: () => THREE.Object3D, createOverheadPlate: (name: string, hex: string) => THREE.Sprite, colors: string[] }} deps
 */
export function createSoldierAvatar(name, colorIdx, isLocal, deps, weaponSkins = null, character = 'auto') {
  const tpl = soldierTemplateFor(colorIdx, character);
  const accentHex = deps.colors[colorIdx % deps.colors.length];
  const root = new THREE.Group();
  root.name = `avatar_${name}`;

  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  // root -> flight (pivote a la altura del vientre: planeo, alabeo y giro con retraso) -> body
  const flight = new THREE.Group();
  flight.rotation.order = 'YXZ';
  flight.position.y = FLIGHT_PIVOT_Y;
  const bodyBaseY = tpl.offsetY - FLIGHT_PIVOT_Y;
  body.position.y = bodyBaseY;
  flight.add(body);
  root.add(flight);

  // Material propio por avatar (opacidad de cámara cercana y destello de daño) con la textura compartida y un
  // tinte leve del color del jugador para distinguir a cada uno
  const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(accentHex), 0.22);
  const mats = [];
  const bones = new Map();
  const bindPose = [];
  body.traverse((o) => {
    if (o.isBone) {
      bones.set(o.name, o);
      bindPose.push([o, o.quaternion.clone(), o.position.clone()]);
    }
    if (o.isMesh) {
      o.material = o.material.clone();
      o.material.color.copy(tint);
      o.material.emissive = new THREE.Color(0x000000);
      o.frustumCulled = false; // la caja de la malla con piel no sigue la animación
      mats.push(o.material);
    }
  });
  prepareAvatarMaterialsForFade(mats, isLocal);

  // Armas de época en la mano derecha (mismo contrato que las procedurales: cañón +Z y muzzleTip)
  const rightHand = bones.get('RightHand');
  const leftHand = bones.get('LeftHand');
  const weaponMount = new THREE.Group();
  weaponMount.name = 'weaponMount';
  // Los huesos de Meshy heredan la escala de la armadura (p. ej. ×0.01): se compensa con la escala real del
  // hueso para que el arma y el botiquín midan sus metros reales
  root.updateMatrixWorld(true);
  const handScale = rightHand ? rightHand.getWorldScale(new THREE.Vector3()).x : 1;
  const leftScale = leftHand ? leftHand.getWorldScale(new THREE.Vector3()).x : 1;
  weaponMount.scale.setScalar(1 / handScale);
  weaponMount.quaternion.copy(tpl.mountQuat);
  weaponMount.position.copy(tpl.mountPos);
  (rightHand || root).add(weaponMount);
  // Armas con la apariencia elegida por el jugador (sincronizada por red); se pueden cambiar en caliente
  const weapons = deps.createWeapons(weaponSkins);
  const weaponKeys = Object.keys(weapons);
  let currentSkins = { ...(weaponSkins || {}) };
  for (const k of weaponKeys) {
    weapons[k].visible = k === 'fists';
    weaponMount.add(weapons[k]);
  }

  // Botiquín en la mano izquierda mientras se cura
  const healProp = createCocoraModel('medkit') || new THREE.Group();
  healProp.scale.multiplyScalar(0.7 / leftScale);
  healProp.visible = false;
  (leftHand || root).add(healProp);

  const parachute = deps.createParachute(colorIdx);
  root.add(parachute);
  let overheadPlate = null;
  if (!isLocal) {
    overheadPlate = deps.createOverheadPlate(name, accentHex);
    root.add(overheadPlate);
  }

  // ---------- Animación ----------
  const mixer = new THREE.AnimationMixer(body);
  const actions = new Map();
  for (const [clipName, clip] of tpl.clips) actions.set(clipName, mixer.clipAction(clip));
  const graph = createSoldierAnimGraph(mixer, tpl.clips);
  const st = {
    oneShot: null,
    oneShotLeft: 0,
    punchFlip: false,
    aimBlend: 0,
    damageFlash: 0,
    lastAlpha: 1,
    hideWeaponInAds: false,
    activeWeapon: 'fists',
    state: PLAYER_STATE.GROUND,
    pitch: 0,
    lookYawOffset: 0,
    lookYawSmooth: 0,
    sitBlend: 0,
    rampBlend: 0,
    flyBlend: 0,
    chuteBlend: 0,
    yawLag: 0,
    yawRate: 0,
    turnTwist: 0,
    lowerYaw: 0,
    walkDir: 1,
    lastParent: null,
    lastYaw: null,
    lastX: null,
    lastY: null,
    lastZ: null,
    velFwd: 0,
    velSide: 0,
    velVert: 0,
    airVy: 0,
    airInputFwd: 0,
    airInputSide: 0,
    hasAirControl: false,
    aero: createAerodynamicFallState(),
    aeroInput: { state: PLAYER_STATE.GROUND, pitch: 0, vy: 0, moveFwd: 0, moveSide: 0, yawRate: 0 },
    clock: Math.random() * 10,
    reloadP: -1,
    // Nivel de detalle de la animación (ver animLod.js): se actualiza cada animStride llamadas con el dt acumulado;
    // animTick arranca desfasado para que los soldados lejanos no se actualicen todos en el mismo fotograma
    animStride: 1,
    animTick: Math.floor(Math.random() * 8),
    animDt: 0,
    choice: { clip: SOLDIER_CLIPS.idle, timeScale: 1, loop: true, holdAt: -1, aim: 0, sit: false, skydive: false, parachute: false, rampDive: false }
  };
  const reloadSample = createReloadSample();
  const seatRig = { frame: root, body, bones };
  const footSt = createFootIKState();
  const footPos = [new THREE.Vector3(), new THREE.Vector3()];
  const footTarget = new THREE.Vector3();

  // Pies en el terreno (ver footIK.js): solo cerca de la cámara, en suelo y en locomoción
  function applyFootIK(dt) {
    const sampler = _groundSampler;
    if (!sampler) return;
    const node = st.choice.node;
    const p = root.position;
    const enabled =
      root.parent?.isScene === true &&
      st.state === PLAYER_STATE.GROUND &&
      st.animStride === 1 &&
      st.sitBlend < 0.01 &&
      st.flyBlend < 0.01 &&
      st.chuteBlend < 0.01 &&
      (node === SOLDIER_NODES.loco || node === SOLDIER_NODES.crouch);
    if (!enabled && footSt.w < 0.01) return;
    for (let i = 0; i < 2; i++) bones.get(FOOT_SIDES[i].foot)?.getWorldPosition(footPos[i]);
    let rootGround = NaN;
    let gL = NaN;
    let gR = NaN;
    if (enabled) {
      const refY = p.y + FOOT_IK.probeUpM;
      rootGround = sampler(p.x, p.z, refY);
      gL = sampler(footPos[0].x, footPos[0].z, refY);
      gR = sampler(footPos[1].x, footPos[1].z, refY);
    }
    const w = updateFootIK(footSt, dt, enabled, p.y, rootGround, gL, gR);
    if (w < 0.01) return;
    // Suelo plano (la mayor parte del mapa): nada que corregir, no se resuelve el IK (~55 µs por soldado)
    const drop = footSt.drop * w;
    if (drop < -FOOT_IK_EPS_M) body.position.y += drop;
    for (let i = 0; i < 2; i++) {
      if (Math.abs(footSt.off[i] * w) < FOOT_IK_EPS_M && drop >= -FOOT_IK_EPS_M) continue;
      const s = FOOT_SIDES[i];
      footTarget.copy(footPos[i]);
      footTarget.y += footSt.off[i] * w;
      solveTwoBoneIK(bones.get(s.up), bones.get(s.leg), bones.get(s.foot), footTarget, 1);
    }
  }

  function playOneShot(clipName, seconds) {
    const action = actions.get(clipName);
    if (!action) return;
    if (st.oneShot && st.oneShot !== action) st.oneShot.fadeOut(0.08);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = false;
    action.setEffectiveWeight(1.6); // domina sobre la locomoción mientras dura el golpe
    action.timeScale = action.getClip().duration / seconds;
    action.fadeIn(0.06).play();
    st.oneShot = action;
    st.oneShotLeft = seconds;
  }

  // Pose procedural sobre la animación: sentarse, caída aerodinámica rígida (2 poses), mirada libre y apuntado IK
  function applyProceduralPose(dt) {
    const k = Math.min(1, dt * 10);
    st.clock += dt;
    st.aimBlend += (st.choice.aim - st.aimBlend) * k;
    st.sitBlend += ((st.choice.sit ? 1 : 0) - st.sitBlend) * k;
    st.rampBlend += ((st.choice.rampDive ? 1 : 0) - st.rampBlend) * Math.min(1, dt * 12);
    st.lookYawSmooth += (st.lookYawOffset - st.lookYawSmooth) * Math.min(1, dt * 12);

    applyFlight(dt);
    const aero = st.aero;
    st.flyBlend = aero.skydiveWeight;
    st.chuteBlend = aero.chuteWeight;
    const airborneBlend = st.state === PLAYER_STATE.PARACHUTING ? 1 : Math.max(st.flyBlend, st.chuteBlend);

    // Posición vertical limpia (cero oscilación sinusoidal en el tronco durante el descenso)
    body.position.y = bodyBaseY;
    body.position.z = 0;
    body.rotation.y = st.lowerYaw;
    root.updateWorldMatrix(true, true);

    flight.getWorldQuaternion(_qa);
    _lateral.set(1, 0, 0).applyQuaternion(_qa);
    _flightUp.set(0, 1, 0).applyQuaternion(_qa);
    _forward.set(0, 0, 1).applyQuaternion(_qa);
    _upVec.set(0, 1, 0).applyQuaternion(root.getWorldQuaternion(_qb));

    // 1) Sentado en el banco de la bodega: cadera sobre la lona, espalda al respaldo, botas en el piso
    applySeatedPose(seatRig, st.sitBlend, TROOP_SEAT);

    // 1a-pre) Enderezar pelvis y hombros en el aire: el clip Idle deja la cadera girada ~45° de lado, lo que al
    //         inclinarse en caída libre provocaba alabeo permanente y volteretas laterales (boca arriba).
    if (airborneBlend > 0.01) {
      const align = Math.min(1, airborneBlend * 1.15);
      const upL = bones.get('LeftUpLeg');
      const upR = bones.get('RightUpLeg');
      if (upL && upR) {
        flight.worldToLocal(upL.getWorldPosition(_pA));
        flight.worldToLocal(upR.getWorldPosition(_pB));
        const hipYawErr = Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x);
        const hipRollErr = Math.atan2(_pA.y - _pB.y, _pA.x - _pB.x);
        rotateBoneWorld(bones.get('Hips'), _flightUp, hipYawErr * align);
        rotateBoneWorld(bones.get('Hips'), _forward, -hipRollErr * align);
      }
      const shL = bones.get('LeftArm');
      const shR = bones.get('RightArm');
      if (shL && shR) {
        flight.worldToLocal(shL.getWorldPosition(_pA));
        flight.worldToLocal(shR.getWorldPosition(_pB));
        const shYawErr = Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x);
        rotateBoneWorld(bones.get('Spine01'), _flightUp, shYawErr * 0.55 * align);
        rotateBoneWorld(bones.get('Spine'), _flightUp, shYawErr * 0.45 * align);
      }
    }

    // 1a) Impulso controlado en el borde de la rampa del avión antes de entrar en planeo
    if (st.rampBlend > 0.01 && st.flyBlend < 0.85) {
      const rb = st.rampBlend * (1 - st.flyBlend);
      rotateBoneWorld(bones.get('Spine01'), _lateral, 0.22 * rb);
      rotateBoneWorld(bones.get('neck'), _lateral, -0.45 * rb);
      rotateBoneWorld(bones.get('LeftUpLeg'), _lateral, 0.32 * rb);
      rotateBoneWorld(bones.get('RightUpLeg'), _lateral, -0.20 * rb);
      rotateBoneWorld(bones.get('LeftLeg'), _lateral, 0.48 * rb);
      rotateBoneWorld(bones.get('RightLeg'), _lateral, 0.56 * rb);
      placeHandsRelativeToNeck(RAMP_DIVE_HAND, rb, 0, 0);
    }

    // 1b) Sistema aerodinámico rígido de dos poses:
    //     - Pose 1 (dive=0): planeo belly-to-earth arqueado, brazos semiflexionados, piernas firmes y vista al horizonte.
    //     - Pose 2 (dive=1): picada head-first vertical, torso recto, brazos pegados a los costados y piernas estiradas.
    if (st.flyBlend > 0.01 && st.state === PLAYER_STATE.SKYDIVING) {
      const dive = aero.diveBlend;
      const micro = Math.sin(aero.windPhase) * 0.008 * (1 - dive * 0.5);

      const arch = -0.22 * (1 - dive) * st.flyBlend;
      rotateBoneWorld(bones.get('Spine02'), _lateral, arch * 0.30);
      rotateBoneWorld(bones.get('Spine01'), _lateral, arch * 0.40);
      rotateBoneWorld(bones.get('Spine'), _lateral, arch * 0.30);

      // Piernas: al ancho de hombros y semiflexionadas hacia arriba (~35° = 0.62 rad) en Modo 2 <-> juntas y rectas en Modo 1
      const thighBack = (0.22 * (1 - dive) + 0.02 * dive) * st.flyBlend;
      const kneeBend = (0.62 * (1 - dive) + 0.04 * dive) * st.flyBlend;
      const legSpread = (0.17 * (1 - dive) + 0.02 * dive) * st.flyBlend;
      const footPoint = (0.32 * (1 - dive) + 0.46 * dive) * st.flyBlend;
      for (let i = 0; i < LEG_SIDES.length; i++) {
        const side = LEG_SIDES[i];
        const tremor = (i === 0 ? micro : -micro) * st.flyBlend;
        rotateBoneWorld(bones.get(side.upLeg), _lateral, thighBack);
        rotateBoneWorld(bones.get(side.upLeg), _forward, side.sign * legSpread);
        rotateBoneWorld(bones.get(side.leg), _lateral, kneeBend + tremor);
        rotateBoneWorld(bones.get(side.foot), _lateral, footPoint);
      }

      // Cabeza firme hacia el horizonte en Modo 2 y hacia el objetivo en tierra en Modo 1
      const neckLift = -aero.headLookUp * 0.56 * st.flyBlend;
      const headLift = -aero.headLookUp * 0.44 * st.flyBlend;
      const airLookTurn = Math.max(-0.26, Math.min(0.26, -aero.asymArm * 0.20)) * st.flyBlend;
      rotateBoneWorld(bones.get('neck'), _lateral, neckLift);
      rotateBoneWorld(bones.get('Head'), _lateral, headLift);
      rotateBoneWorld(bones.get('neck'), _upVec, airLookTurn * 0.45);
      rotateBoneWorld(bones.get('Head'), _upVec, airLookTurn * 0.55);

      _handPose.x = SKYDIVE_HAND.x + (SKYDIVE_DIVE_HAND.x - SKYDIVE_HAND.x) * dive;
      _handPose.y = SKYDIVE_HAND.y + (SKYDIVE_DIVE_HAND.y - SKYDIVE_HAND.y) * dive;
      _handPose.z = SKYDIVE_HAND.z + (SKYDIVE_DIVE_HAND.z - SKYDIVE_HAND.z) * dive;
      placeHandsRelativeToNeck(_handPose, st.flyBlend, micro * 0.5, aero.asymArm * (1 - dive * 0.5));
    }

    // 1c) Paracaídas abierto: postura vertical estricta colgado del arnés, piernas juntas abajo con leve flexión
    //     de rodilla lista para aterrizar y brazos levantados con naturalidad a los elevadores (sin estirar huesos).
    if (st.chuteBlend > 0.01) {
      const cb = st.state === PLAYER_STATE.PARACHUTING ? Math.max(0.75, st.chuteBlend) : st.chuteBlend;
      for (let i = 0; i < LEG_SIDES.length; i++) {
        const side = LEG_SIDES[i];
        rotateBoneWorld(bones.get(side.upLeg), _lateral, -0.10 * cb);
        rotateBoneWorld(bones.get(side.upLeg), _forward, -side.sign * 0.025 * cb);
        rotateBoneWorld(bones.get(side.leg), _lateral, 0.24 * cb);
        rotateBoneWorld(bones.get(side.foot), _lateral, 0.16 * cb);
      }
      placeHandsRelativeToNeck(CHUTE_HAND, cb, 0, aero.asymArm * 0.35);
    }
    // 1d) Pies apoyados en escalones, rampas y laderas
    applyFootIK(dt);

    // 2) Libre movimiento de torso, cuello y cabeza con la mirada (arriba/abajo y giro horizontal)
    const isDead = st.choice.clip === SOLDIER_CLIPS.dead;
    const lookWeight = isDead ? 0 : Math.max(0, 1 - st.flyBlend);
    if (lookWeight > 0.01) {
      const clampedPitch = Math.max(-1.35, Math.min(1.25, st.pitch));
      // Con o sin arma: toda la columna superior y la cabeza acompañan cuando miras hacia arriba o hacia abajo
      const torsoPitch = -clampedPitch * (0.46 + 0.06 * st.aimBlend) * lookWeight * (1 - st.sitBlend * 0.45);
      const headPitch = -clampedPitch * (0.48 - 0.08 * st.aimBlend) * lookWeight;
      if (Math.abs(torsoPitch) > 1e-4) {
        rotateBoneWorld(bones.get('Spine02'), _lateral, torsoPitch * 0.24);
        rotateBoneWorld(bones.get('Spine01'), _lateral, torsoPitch * 0.38);
        rotateBoneWorld(bones.get('Spine'), _lateral, torsoPitch * 0.38);
      }
      if (Math.abs(headPitch) > 1e-4) {
        rotateBoneWorld(bones.get('neck'), _lateral, headPitch * 0.45);
        rotateBoneWorld(bones.get('Head'), _lateral, headPitch * 0.55);
      }

      // Contrarrotación del tronco respecto a las piernas (diagonales/giro en sitio) + mirada libre sentado en cabina
      const airborne = Math.max(st.flyBlend, st.chuteBlend);
      const footCounterYaw = -st.lowerYaw * (1 - airborne) * (1 - st.sitBlend);
      const cabinLookYaw = Math.max(-1.15, Math.min(1.15, st.lookYawSmooth)) * st.sitBlend;
      const totalUpperYaw = (footCounterYaw + cabinLookYaw) * lookWeight;
      if (Math.abs(totalUpperYaw) > 1e-4) {
        rotateBoneWorld(bones.get('Spine02'), _upVec, totalUpperYaw * 0.24);
        rotateBoneWorld(bones.get('Spine01'), _upVec, totalUpperYaw * 0.30);
        rotateBoneWorld(bones.get('Spine'), _upVec, totalUpperYaw * 0.24);
        rotateBoneWorld(bones.get('neck'), _upVec, totalUpperYaw * 0.11);
        rotateBoneWorld(bones.get('Head'), _upVec, totalUpperYaw * 0.11);
      }
    }

    // 2b) Brazos en guardia de apuntado (pose del clip de rifle)
    if (st.aimBlend > 0.01) {
      for (const [boneName, q] of tpl.aimPose) {
        const bone = bones.get(boneName);
        if (bone) bone.quaternion.slerp(q, st.aimBlend * 0.85);
      }
    }

    const weapon = weapons[st.activeWeapon];
    const armed = st.aimBlend > 0.01 && st.activeWeapon !== 'fists' && st.flyBlend < 0.2 && st.chuteBlend < 0.2;
    if (armed) {
      // 3) Mano derecha al hombro (armas largas) o con los brazos extendidos (pistolas), girando con el pitch
      const hold = HANDGUN_IDS.has(st.activeWeapon) ? HANDGUN_HOLD : RIFLE_HOLD;
      const p = st.pitch;
      const neck = bones.get('neck');
      if (neck) root.worldToLocal(neck.getWorldPosition(_neckLocal));
      else _neckLocal.set(0, 1.5, 0);
      // Giro del punto de agarre alrededor del cuello con el pitch (mirar arriba sube el arma)
      _target.set(
        _neckLocal.x + hold.x,
        _neckLocal.y + hold.y * Math.cos(p) + hold.z * Math.sin(p),
        _neckLocal.z - hold.y * Math.sin(p) + hold.z * Math.cos(p)
      );
      root.localToWorld(_target);
      solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, _target, st.aimBlend);
    }

    // 4) Cañón (+Z del arma) hacia el frente del avatar con la inclinación de la cámara; sin apuntar, el arma
    //    sigue a la mano con el montaje calibrado
    if (rightHand && armed) {
      rightHand.getWorldQuaternion(_qb).invert();
      root.getWorldQuaternion(_qa);
      _qPitch.setFromAxisAngle(_xAxis, -st.pitch);
      _qa.multiply(_qPitch);
      _qb.multiply(_qa);
      weaponMount.quaternion.copy(tpl.mountQuat).slerp(_qb, Math.min(1, st.aimBlend));
    } else {
      weaponMount.quaternion.copy(tpl.mountQuat);
    }

    // 4b) Recarga: el arma se inclina y la mano izquierda va al cargador, lo cambia y acciona el cerrojo
    const fg = weapon?.userData?.forendGripPos;
    const reloading = armed && fg && st.reloadP >= 0;
    if (reloading) {
      sampleReloadMotion(st.activeWeapon, st.reloadP, fg, weapon.userData.muzzleTip?.position, reloadSample);
      _qPitch.setFromEuler(_euler.set(reloadSample.tiltX, 0, reloadSample.tiltZ));
      weaponMount.quaternion.multiply(_qPitch);
    }

    // 5) Mano izquierda en el guardamanos (o sujetando la empuñadura en pistolas)
    if (armed && fg && leftHand) {
      weapon.updateWorldMatrix(true, false);
      _target.copy(reloading ? reloadSample.hand : fg);
      weapon.localToWorld(_target);
      solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), leftHand, _target, st.aimBlend);
    }
  }

  // Manos respecto al cuello en ejes del cuerpo, con ajuste asimétrico al alabear (A/D) y micro-tensión de viento
  function placeHandsRelativeToNeck(hand, blend, flutter, asym = 0) {
    const neck = bones.get('neck');
    if (!neck) return;
    flight.worldToLocal(neck.getWorldPosition(_neckLocal));
    for (const sign of [1, -1]) {
      // Al alabear a la derecha (asym > 0): brazo izquierdo (sign=+1) abre y sube un poco; derecho (sign=-1) se recoge
      const asymX = asym * 0.075;
      const asymY = sign * asym * 0.065;
      const asymZ = -sign * asym * 0.045;
      _target.set(
        _neckLocal.x + sign * hand.x + asymX,
        _neckLocal.y + hand.y + asymY + flutter * sign,
        _neckLocal.z + hand.z + asymZ
      );
      flight.localToWorld(_target);
      const L = sign > 0;
      solveTwoBoneIK(bones.get(L ? 'LeftArm' : 'RightArm'), bones.get(L ? 'LeftForeArm' : 'RightForeArm'), L ? leftHand : rightHand, _target, blend);
    }
  }

  // Controlador aerodinámico de vuelo + orientación direccional de piernas en tierra
  function applyFlight(dt) {
    if (st.lastParent !== root.parent) {
      st.lastParent = root.parent;
      st.lastX = null;
      st.lastY = null;
      st.lastZ = null;
      st.lastYaw = null;
      st.yawRate = 0;
    }

    const yaw = root.rotation.y;
    let yawDelta = 0;
    if (st.lastYaw !== null && dt > 1e-5) {
      yawDelta = Math.atan2(Math.sin(yaw - st.lastYaw), Math.cos(yaw - st.lastYaw));
      st.yawLag -= yawDelta;
      const instRate = Math.max(-8, Math.min(8, yawDelta / dt));
      st.yawRate += (instRate - st.yawRate) * Math.min(1, dt * 10);
    } else {
      st.yawRate *= Math.exp(-10 * dt);
    }
    st.lastYaw = yaw;

    // Velocidad 3D en ejes del avatar (respaldo automático para remotos/bots y locomoción en suelo)
    const x = root.position.x;
    const y = root.position.y;
    const z = root.position.z;
    if (st.lastX !== null && dt > 1e-5) {
      const vx = (x - st.lastX) / dt;
      const vy = (y - st.lastY) / dt;
      const vz = (z - st.lastZ) / dt;
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      const fwd = vx * s + vz * c;
      const side = vx * c - vz * s; // +side = izquierda (+X), -side = derecha (-X)
      const vLerp = Math.min(1, dt * 8);
      st.velFwd += (fwd - st.velFwd) * vLerp;
      st.velSide += (side - st.velSide) * vLerp;
      st.velVert += (vy - st.velVert) * vLerp;
    } else {
      st.velFwd *= 0.85;
      st.velSide *= 0.85;
      st.velVert *= 0.85;
    }
    st.lastX = x;
    st.lastY = y;
    st.lastZ = z;

    // Actualizar el estado aerodinámico unificado (planeo <-> picada <-> transición al paracaídas)
    const ai = st.aeroInput;
    ai.state = st.state;
    ai.pitch = st.pitch;
    ai.vy = st.hasAirControl ? st.airVy : st.velVert;
    ai.moveFwd = st.hasAirControl ? st.airInputFwd : Math.max(-1, Math.min(1, (st.velFwd - 7.0) / 14.0));
    ai.moveSide = st.hasAirControl ? st.airInputSide : Math.max(-1, Math.min(1, -st.velSide / 14.0));
    ai.yawRate = st.yawRate;
    const aero = stepAerodynamicFallPose(st.aero, ai, dt);

    const airborne = st.state === PLAYER_STATE.PARACHUTING ? 1 : Math.max(aero.skydiveWeight, aero.chuteWeight);
    st.yawLag *= st.state === PLAYER_STATE.SKYDIVING ? Math.exp(-AIR_YAW_FOLLOW * dt) : 0;
    st.yawLag = Math.max(-0.14, Math.min(0.14, st.yawLag));

    const ramp = st.rampBlend * (1 - airborne);
    flight.rotation.x = aero.bodyPitch * airborne + ramp * 0.50;
    flight.rotation.z = aero.bankRoll * airborne;
    // En paracaídas yaw=0 estricto; en caída libre acotado a ±8° para evitar acople Euler YXZ -> roll
    flight.rotation.y = st.state === PLAYER_STATE.SKYDIVING ? st.yawLag * aero.skydiveWeight : 0;

    if (parachute.visible) {
      parachute.scale.setScalar(aero.canopyInflate);
      parachute.rotation.z = -aero.bankRoll * 0.8;
      parachute.rotation.x = Math.max(-0.14, Math.min(0.14, aero.bodyPitch * 0.5));
    }

    // En tierra: las piernas se orientan hacia el vector de avance (diagonales/lateral/atrás) y acompañan giros en sitio
    const isSlidingOrDead = st.choice.clip === SOLDIER_CLIPS.slide || st.choice.clip === SOLDIER_CLIPS.dead;
    if (airborne < 0.05 && st.sitBlend < 0.05 && !isSlidingOrDead && st.rampBlend < 0.05) {
      const hSpeed = Math.hypot(st.velFwd, st.velSide);
      let targetLowerYaw = 0;
      if (hSpeed > 0.45) {
        st.turnTwist *= Math.exp(-10 * dt);
        if (st.velFwd < -0.35) {
          st.walkDir = -1;
          targetLowerYaw = Math.max(-0.78, Math.min(0.78, Math.atan2(-st.velSide, -st.velFwd)));
        } else {
          st.walkDir = 1;
          targetLowerYaw = Math.max(-0.78, Math.min(0.78, Math.atan2(st.velSide, Math.max(0.45, st.velFwd))));
        }
      } else {
        st.walkDir = 1;
        st.turnTwist = Math.max(-0.52, Math.min(0.52, (st.turnTwist - yawDelta) * Math.exp(-5.5 * dt)));
        targetLowerYaw = st.turnTwist;
      }
      st.lowerYaw += (targetLowerYaw - st.lowerYaw) * Math.min(1, dt * 12);
    } else {
      st.walkDir = 1;
      st.turnTwist = 0;
      st.lowerYaw *= Math.exp(-12 * dt);
    }
  }

  const tmpWorldVec = new THREE.Vector3();
  const muzzleWorldOut = new THREE.Vector3();

  return {
    root,
    parachute,
    weapons,
    isSoldier: true,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      deps.disposeParachute?.(parachute);
      parachute.removeFromParent();
      root.traverse((child) => {
        if (child.isSprite && child.material?.map) {
          child.material.map.dispose();
          child.material.dispose();
          return;
        }
        if (child.geometry && !isSharedCocoraResource(child.geometry) && !deps.isSharedWeaponGeometry?.(child.geometry)) {
          child.geometry.dispose();
        }
      });
      for (const m of mats) m.dispose();
    },
    setOpacity(alpha = 1.0, hideWeapon = false) {
      applyAvatarOpacity(st, mats, weaponMount, healProp.visible, alpha, hideWeapon);
    },
    setWeapon(weaponId) {
      st.activeWeapon = applyActiveWeaponVisibility(weapons, weaponKeys, st.activeWeapon, weaponId);
    },
    /** Desfase horizontal de mirada (rad) respecto al rumbo base del avatar (usado sentado en la bodega del avión). */
    setLookYawOffset(offsetRad = 0) {
      st.lookYawOffset = Number.isFinite(offsetRad) ? offsetRad : 0;
    },
    /** Cambia la apariencia de las armas (solo reconstruye las ranuras que cambiaron). */
    setWeaponSkins(skins) {
      if (!skins) return;
      for (const k of weaponKeys) {
        if (currentSkins[k] === skins[k] && weapons[k]) continue;
        if (weapons[k]) deps.disposeWeapon?.(weapons[k]);
        weapons[k] = deps.createWeapon ? deps.createWeapon(k, skins[k]) : deps.createWeapons(skins)[k];
        weapons[k].visible = k === st.activeWeapon;
        weaponMount.add(weapons[k]);
      }
      currentSkins = { ...skins };
    },
    setHealth(hp, maxHp = 100) {
      overheadPlate?.userData.renderPlate(hp, maxHp);
    },
    triggerDamageFlash() {
      st.damageFlash = 0.14;
    },
    triggerFireEffect() {
      const fl = weapons[st.activeWeapon]?.userData?.muzzleFlash;
      if (fl && st.activeWeapon !== 'fists') {
        fl.userData.baseScale ??= fl.scale.x;
        fl.scale.setScalar(fl.userData.baseScale * (0.8 + Math.random() * 0.45));
        fl.rotation.z = Math.random() * Math.PI * 2;
        fl.visible = true;
        st.flashUntil = performance.now() + 45;
        st.flashMesh = fl;
      }
      if (st.activeWeapon === 'fists') {
        // Golpe/tajo cuerpo a cuerpo alternando brazos
        st.punchFlip = !st.punchFlip;
        playOneShot(st.punchFlip ? SOLDIER_CLIPS.punchRight : SOLDIER_CLIPS.punchLeft, 0.42);
      }
    },
    /** Gesto de lanzar una granada (brazo derecho por encima del hombro). */
    triggerThrow() {
      playOneShot(SOLDIER_CLIPS.punchRight, 0.5);
    },
    /** Cada cuántas llamadas a animate() se recalcula el esqueleto (1 = siempre; ver animLod.js). */
    setAnimationStride(stride) {
      st.animStride = Math.max(1, stride | 0);
    },
    /** Estado de los pies en el terreno (depuración): peso, descenso de cadera y desfase de cada pie. */
    footIK: footSt,
    /** Grafo de animación (depuración y pruebas): nodo actual, estados y máquina de Animouse. */
    animGraph: graph,
    getMuzzleWorldPosition(fallbackOut, targetOut = muzzleWorldOut) {
      return readMuzzleWorldPosition(root, weapons, st.activeWeapon, tmpWorldVec, targetOut, fallbackOut);
    },
    /** Misma firma que el animador procedural (ver ./animation.js), incluyendo airControl opcional sin asignar memoria. */
    animate(walkPhase, state, equipped, pitch = 0, moveMode = MOVE_MODE.IDLE, dt = 0.016, isSliding = false, isCrouching = false, isHealing = false, horizSpeed = null, reloadProgress = -1, airControl = null) {
      st.reloadP = reloadProgress;
      if (st.flashMesh && performance.now() >= st.flashUntil) {
        st.flashMesh.visible = false;
        st.flashMesh = null;
      }
      st.state = state;
      if (airControl) {
        st.hasAirControl = true;
        st.airVy = airControl.vy ?? 0;
        st.airInputFwd = airControl.moveFwd ?? 0;
        st.airInputSide = airControl.moveSide ?? 0;
      } else {
        st.hasAirControl = false;
      }
      parachute.visible = state === PLAYER_STATE.PARACHUTING;
      const healing = Boolean(isHealing && state === PLAYER_STATE.GROUND && !isSliding);
      const inFreefallOrChute = state === PLAYER_STATE.SKYDIVING || state === PLAYER_STATE.PARACHUTING;
      healProp.visible = healing;
      weaponMount.visible = !healing && !inFreefallOrChute && !st.hideWeaponInAds && st.lastAlpha > 0.25;
      st.pitch = pitch || 0;
      if (state !== PLAYER_STATE.PLANE) st.lookYawOffset = 0;

      pickSoldierClip(st.choice, state, moveMode, { isSliding, isCrouching, horizSpeed, armed: equipped && equipped !== 'fists' });
      graph.apply(st.choice, st.walkDir);

      st.animDt += dt;
      if (++st.animTick >= st.animStride) {
        const stepDt = st.animDt;
        st.animTick = 0;
        st.animDt = 0;
        if (st.oneShot) {
          st.oneShotLeft -= stepDt;
          if (st.oneShotLeft <= 0) {
            st.oneShot.fadeOut(0.12);
            st.oneShot = null;
          }
        }
        graph.update(stepDt);
        if (inFreefallOrChute) {
          // Partir cada fotograma aéreo de la pose base simétrica (A-pose): impide acumulación de rotaciones y elimina
          // el giro lateral de 45° en la cadera del clip Idle.
          for (let i = 0; i < bindPose.length; i++) {
            const entry = bindPose[i];
            entry[0].quaternion.copy(entry[1]);
            entry[0].position.copy(entry[2]);
          }
        }
        applyProceduralPose(stepDt);
      }

      if (st.damageFlash > 0) {
        st.damageFlash -= dt;
        const k = Math.max(0, st.damageFlash / 0.14);
        for (const m of mats) m.emissive.setRGB(0.9 * k, 0.1 * k, 0.08 * k);
      }
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Tripulación de las aeronaves (pilotos y artilleros) con el MISMO soldado jugable: sin armas, nombre ni
// paracaídas, sin mezclador por fotograma (la pose base es el primer fotograma del idle) y con un material
// compartido por rol: una malla con piel = una draw call por tripulante.
// ---------------------------------------------------------------------------------------------------------------
/** Tinte del uniforme por rol (multiplica la textura del camuflado): pilotos con el traje de vuelo más oscuro. */
const CREW_TINTS = Object.freeze({ pilot: 0x8f998c, gunner: 0xffffff });
const _crewMaterials = new Map();

function crewMaterial(role, source) {
  const key = `${role}:${source.uuid}`;
  if (!_crewMaterials.has(key)) {
    const m = source.clone();
    m.color.set(CREW_TINTS[role] ?? 0xffffff);
    _crewMaterials.set(key, m);
  }
  return _crewMaterials.get(key);
}

/**
 * @param {'pilot'|'gunner'} role
 * @returns {null | { root: THREE.Group, role: string, poseSeated: (seat: object) => void, poseGunner: (g: object) => void }}
 */
export function createCrewSoldier(role = 'gunner') {
  const tpl = _template;
  if (!tpl) return null;
  const root = new THREE.Group();
  root.name = `crew_${role}`;
  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  root.add(body);
  const bones = new Map();
  body.traverse((o) => {
    if (o.isBone) bones.set(o.name, o);
    if (o.isMesh) {
      o.material = crewMaterial(role, o.material);
      o.frustumCulled = false; // la caja de la malla con piel no sigue la pose
    }
  });

  // Pose base: primer fotograma del idle (brazos relajados), muestreada una vez
  const idle = tpl.clips.get(SOLDIER_CLIPS.idle);
  if (idle) {
    const mixer = new THREE.AnimationMixer(body);
    const action = mixer.clipAction(idle);
    action.play();
    mixer.update(0);
    action.stop();
    mixer.uncacheRoot(body);
  }
  const base = [];
  for (const b of bones.values()) base.push([b, b.quaternion.clone(), b.position.clone()]);
  const baseY = body.position.y;
  const rig = { frame: root, body, bones };

  function reset() {
    for (const [b, q, p] of base) {
      b.quaternion.copy(q);
      b.position.copy(p);
    }
    body.position.set(0, baseY, 0);
    root.updateWorldMatrix(true, true);
  }

  return {
    root,
    role,
    /** @param {{ seatTopY: number, backZ: number, hands?: (THREE.Vector3|null)[] }} seat */
    poseSeated(seat) {
      reset();
      applySeatedPose(rig, 1, seat);
    },
    /** @param {{ gripL: THREE.Vector3, gripR: THREE.Vector3, twist: number, recoil: number }} g */
    poseGunner(g) {
      reset();
      applyGunnerPose(rig, g);
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Brazos de primera persona sacados del PROPIO soldado: mismos guantes y mangas de camuflado que ven los demás.
// De la malla con piel se conservan solo los triángulos que mueven los huesos de brazo, antebrazo y mano (el resto
// del cuerpo no se dibuja) y las manos se colocan sobre el arma con IK cada fotograma.
// ---------------------------------------------------------------------------------------------------------------
const FP_ARM_BONES = new Set(['LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand']);
const _armsGeoCache = new Map();

function armsOnlyGeometry(mesh) {
  const key = mesh.geometry.uuid;
  if (_armsGeoCache.has(key)) return _armsGeoCache.get(key);
  const g = mesh.geometry;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const boneNames = mesh.skeleton.bones.map((b) => b.name);
  const isArm = new Uint8Array(si.count);
  for (let v = 0; v < si.count; v++) {
    let best = 0;
    let bestW = -1;
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(v, c);
      if (w > bestW) {
        bestW = w;
        best = si.getComponent(v, c);
      }
    }
    isArm[v] = FP_ARM_BONES.has(boneNames[best]) ? 1 : 0;
  }
  const src = g.index ? g.index.array : null;
  const triCount = src ? src.length / 3 : si.count / 3;
  const out = [];
  for (let t = 0; t < triCount; t++) {
    const a = src ? src[t * 3] : t * 3;
    const b = src ? src[t * 3 + 1] : t * 3 + 1;
    const c = src ? src[t * 3 + 2] : t * 3 + 2;
    if (isArm[a] && isArm[b] && isArm[c]) out.push(a, b, c);
  }
  const armsGeo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) armsGeo.setAttribute(name, attr);
  armsGeo.setIndex(out);
  armsGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  _armsGeoCache.set(key, armsGeo);
  return armsGeo;
}

/**
 * Brazos del soldado para la escena de primera persona. Devuelve null si el modelo no cargó.
 * El grupo `root` se cuelga de la cámara del viewmodel: el cuello queda justo detrás y debajo de la cámara.
 */
const FP_ARMS_SCALE = 1.3;
const FP_NECK_Y = -0.26;
const FP_NECK_Z = -0.06;

export function createFirstPersonArms(opts = {}) {
  const tpl = _template;
  if (!tpl) return null;
  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  const bones = new Map();
  const mats = [];
  body.traverse((o) => {
    if (o.isBone) bones.set(o.name, o);
    if (o.isSkinnedMesh) {
      o.geometry = armsOnlyGeometry(o);
      o.material = o.material.clone();
      o.frustumCulled = false;
      o.castShadow = false;
      mats.push(o.material);
    } else if (o.isMesh) {
      o.visible = false;
    }
  });
  const root = new THREE.Group();
  root.name = 'fpArms';
  root.add(body);
  root.rotation.y = Math.PI; // el soldado mira a +Z; la cámara mira a -Z
  // Brazos de primera persona más largos que los reales (truco habitual de los FPS): el arma se ve a ~0.5-0.9 m
  // de la cámara y un brazo real no llega; solo se ven en la escena de primera persona
  root.scale.setScalar(opts.scale ?? FP_ARMS_SCALE);
  root.updateMatrixWorld(true);
  const neck = bones.get('neck');
  const neckWorld = neck ? neck.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 1.5, 0);
  // El cuello va justo debajo de la cámara y un poco por delante: los hombros quedan fuera del encuadre
  root.position.set(0, (opts.neckY ?? FP_NECK_Y) - neckWorld.y, (opts.neckZ ?? FP_NECK_Z) - neckWorld.z);
  // Pose base de brazos (guardia de apuntado) que se restaura antes de cada IK para que no se acumule
  const base = [];
  for (const [name, q] of tpl.aimPose) {
    const b = bones.get(name);
    if (b) base.push([b, q.clone()]);
  }
  return {
    root,
    bones,
    leftHand: bones.get('LeftHand'),
    rightHand: bones.get('RightHand'),
    resetPose() {
      for (const [b, q] of base) b.quaternion.copy(q);
    },
    /**
     * Orienta las manos como en la pose de apuntado respecto al arma (palmas en empuñadura y guardamanos).
     * @param {THREE.Quaternion} weaponWorldQuat
     * @param {boolean} [leftToo]
     */
    alignHands(weaponWorldQuat, leftToo = true) {
      for (const [hand, rel] of [[bones.get('RightHand'), tpl.rightHandRel], [leftToo ? bones.get('LeftHand') : null, tpl.leftHandRel]]) {
        if (!hand || !rel || !hand.parent) continue;
        hand.parent.getWorldQuaternion(_qa).invert();
        _qb.copy(weaponWorldQuat).multiply(rel);
        hand.quaternion.copy(_qa.multiply(_qb));
      }
    },
    setTint(hex) {
      const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(hex), 0.22);
      for (const m of mats) m.color.copy(tint);
    }
  };
}
