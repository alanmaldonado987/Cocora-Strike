// client/js/player/tpVault.js
// Salto de obstáculos a la vista en tercera persona (shared/physics/vault.js), sobre el soldado (soldierAvatar.js):
//  - 'vault' (baranda, obstáculo bajo): la mano izquierda apoyada en el borde, las piernas recogidas pasan de lado.
//  - 'vault_climb' (reja o cerca alta): las dos manos arriba en el borde, una pierna por encima, el cuerpo doblado sobre
//    la reja y bajada del otro lado.
//  - 'vault_hood' (carro): de lado sobre el capó, apoyado en las manos, las piernas juntas deslizándose por encima.
// Solo depende de moveMode (viaja en las instantáneas): el progreso lo cuenta cada avatar desde que empieza el salto,
// así lo ven igual los demás jugadores. Las capas giran huesos en ejes del MUNDO del cuerpo (lateral, adelante, arriba).

import * as THREE from 'three';
import { MOVE_MODE } from '/shared/mapData.js';
import { VAULT_DURATION } from '/shared/physics/vault.js';

/** Duración nominal (s) de cada modo: la misma que la simulación (shared/physics/vault.js). */
const DURATION = {
  [MOVE_MODE.VAULT]: VAULT_DURATION.vault,
  [MOVE_MODE.VAULT_CLIMB]: VAULT_DURATION.climb,
  [MOVE_MODE.VAULT_HOOD]: VAULT_DURATION.hood,
  [MOVE_MODE.VAULT_WINDOW]: VAULT_DURATION.window
};

/** Estado de la pose de salto (uno por avatar). */
export function createVaultPoseState() {
  return { mode: null, t: 0, p: 0, blend: 0 };
}

/**
 * Avanza el progreso del salto: arranca en 0 al entrar en un modo de salto y se desvanece al salir.
 * @param {ReturnType<typeof createVaultPoseState>} s
 * @param {string} moveMode
 * @param {number} dt
 */
export function stepVaultPose(s, moveMode, dt) {
  const dur = DURATION[moveMode];
  if (dur) {
    if (s.mode !== moveMode || s.blend <= 0.01) {
      s.mode = moveMode;
      s.t = 0;
    }
    s.t += dt;
    s.p = Math.min(1, s.t / dur);
    s.blend = Math.min(1, s.blend + dt * 14);
  } else {
    s.p = 1;
    s.blend = Math.max(0, s.blend - dt * 9);
    if (s.blend <= 0) s.mode = null;
  }
  return s;
}

// Fotogramas clave de cada clase (progreso -> valor). Ángulos en rad; distancias en m.
//  drop: baja el cuerpo (piernas recogidas); roll: se ladea (+ = piernas hacia la derecha); pitch: torso adelante
//  thighL/R: muslo (- = rodilla arriba); kneeL/R: rodilla doblada; spreadR: pierna derecha hacia fuera
//  hand: peso de las manos en el borde; up/fwd/side: dónde va la mano (desde el cuello) en ejes del cuerpo
const KEYS = {
  [MOVE_MODE.VAULT]: {
    p: [0, 0.18, 0.5, 0.8, 1],
    drop: [0, 0.16, 0.52, 0.2, 0],
    roll: [0, 0.2, 0.62, 0.25, 0],
    pitch: [0.1, 0.3, 0.32, 0.12, 0],
    thighL: [0, -0.7, -1.35, -0.5, -0.1],
    thighR: [0, -0.9, -1.45, -0.7, -0.1],
    kneeL: [0.2, 1.1, 1.7, 0.8, 0.25],
    kneeR: [0.2, 1.3, 1.9, 0.9, 0.25],
    spreadR: [0, -0.2, -0.35, -0.15, 0],
    handL: [0, 0.9, 1, 0.55, 0],
    handR: [0, 0, 0, 0, 0],
    up: [-0.5, -0.72, -0.92, -0.8, -0.5],
    fwd: [0.4, 0.38, 0.12, -0.12, -0.2],
    side: [0.2, 0.22, 0.26, 0.24, 0.2]
  },
  [MOVE_MODE.VAULT_CLIMB]: {
    p: [0, 0.2, 0.42, 0.62, 0.82, 1],
    drop: [0, 0.05, 0.7, 0.85, 0.3, 0],
    roll: [0, 0, 0.12, 0.2, 0.05, 0],
    pitch: [0, -0.08, 0.45, 0.8, 0.25, 0.05],
    thighL: [0, -0.2, 0.25, 0.55, -0.3, -0.15],
    thighR: [0, -1.25, -1.5, -1.2, -0.6, -0.15],
    kneeL: [0.1, 0.4, 0.8, 1.1, 0.7, 0.35],
    kneeR: [0.1, 1.5, 1.3, 0.7, 0.5, 0.35],
    spreadR: [0, -0.1, -0.45, -0.5, -0.15, 0],
    handL: [0.3, 1, 1, 1, 0.7, 0],
    handR: [0.3, 1, 1, 1, 0.7, 0],
    up: [0.35, 0.42, -0.35, -0.8, -0.2, 0.2],
    fwd: [0.32, 0.3, 0.42, 0.3, 0.05, 0.1],
    side: [0.24, 0.22, 0.2, 0.22, 0.24, 0.24]
  },
  [MOVE_MODE.VAULT_HOOD]: {
    p: [0, 0.2, 0.5, 0.8, 1],
    drop: [0, 0.2, 0.46, 0.2, 0],
    roll: [0, 0.55, 1.05, 0.5, 0],
    pitch: [0.1, 0.25, 0.15, 0.05, 0],
    thighL: [0, -0.7, -0.75, -0.45, -0.1],
    thighR: [0, -0.75, -0.8, -0.5, -0.1],
    kneeL: [0.2, 0.55, 0.35, 0.4, 0.25],
    kneeR: [0.2, 0.6, 0.4, 0.45, 0.25],
    spreadR: [0, 0, 0, 0, 0],
    handL: [0, 0.95, 1, 0.6, 0],
    handR: [0, 0.6, 0.75, 0.3, 0],
    up: [-0.45, -0.62, -0.62, -0.6, -0.5],
    fwd: [0.35, 0.3, 0.05, -0.15, -0.2],
    side: [0.24, 0.3, 0.36, 0.3, 0.24]
  }
};

// Ventana sin clip propio (respaldo): como la baranda
KEYS[MOVE_MODE.VAULT_WINDOW] = KEYS[MOVE_MODE.VAULT];

/** Valor del parámetro `name` en el progreso p (interpolación suave entre claves). */
function key(k, name, p) {
  const ps = k.p;
  const vs = k[name];
  if (p <= ps[0]) return vs[0];
  for (let i = 1; i < ps.length; i++) {
    if (p <= ps[i]) {
      const u = (p - ps[i - 1]) / (ps[i] - ps[i - 1]);
      const s = u * u * (3 - 2 * u);
      return vs[i - 1] + (vs[i] - vs[i - 1]) * s;
    }
  }
  return vs[vs.length - 1];
}

/** ¿Hay pose de salto que aplicar? */
export function vaultPoseActive(s) {
  return s.blend > 0.01 && Boolean(KEYS[s.mode]);
}

/** Cuánto baja el cuerpo ahora (m, ya con la mezcla): las piernas van recogidas por encima del obstáculo. */
export function vaultBodyDrop(s) {
  if (!vaultPoseActive(s)) return 0;
  return key(KEYS[s.mode], 'drop', s.p) * s.blend;
}

/**
 * Cuerpo y piernas: ladeo de la cadera, torso hacia delante y piernas recogidas (antes del arma: el arma sigue al torso).
 * @param {Map<string, THREE.Object3D>} bones
 * @param {(bone: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number) => void} rotate rotateBoneWorld
 * @param {{ lateral: THREE.Vector3, forward: THREE.Vector3 }} axes ejes del mundo del cuerpo (lateral = su izquierda)
 * @param {ReturnType<typeof createVaultPoseState>} s
 */
export function applyVaultBody(bones, rotate, axes, s) {
  if (!vaultPoseActive(s)) return;
  const k = KEYS[s.mode];
  const w = s.blend;
  const p = s.p;
  // (rotar sobre `forward` en negativo lleva las piernas a la derecha y el torso a la izquierda, hacia la mano apoyada)
  rotate(bones.get('Hips'), axes.forward, -key(k, 'roll', p) * w);
  const pitch = key(k, 'pitch', p) * w;
  rotate(bones.get('Spine'), axes.lateral, pitch * 0.4);
  rotate(bones.get('Spine01'), axes.lateral, pitch * 0.6);
  // Contra el ladeo, la cabeza mira al frente
  rotate(bones.get('neck'), axes.forward, key(k, 'roll', p) * w * 0.55);
  rotate(bones.get('neck'), axes.lateral, -pitch * 0.5);
  rotate(bones.get('LeftUpLeg'), axes.lateral, key(k, 'thighL', p) * w);
  rotate(bones.get('RightUpLeg'), axes.lateral, key(k, 'thighR', p) * w);
  rotate(bones.get('RightUpLeg'), axes.forward, key(k, 'spreadR', p) * w);
  rotate(bones.get('LeftLeg'), axes.lateral, key(k, 'kneeL', p) * w);
  rotate(bones.get('RightLeg'), axes.lateral, key(k, 'kneeR', p) * w);
}

const _neck = new THREE.Vector3();
const _target = new THREE.Vector3();

/**
 * Manos en el borde del obstáculo (lo último: manda sobre la guardia del arma mientras se apoya).
 * @param {Map<string, THREE.Object3D>} bones
 * @param {(upper: any, lower: any, end: any, target: THREE.Vector3, blend: number) => void} ik solveTwoBoneIK
 * @param {{ lateral: THREE.Vector3, forward: THREE.Vector3, up: THREE.Vector3 }} axes
 * @param {ReturnType<typeof createVaultPoseState>} s
 * @returns {number} peso de la mano izquierda en el borde (0 = libre)
 */
export function applyVaultHands(bones, ik, axes, s) {
  if (!vaultPoseActive(s)) return 0;
  const neck = bones.get('neck');
  if (!neck) return 0;
  const k = KEYS[s.mode];
  const p = s.p;
  neck.getWorldPosition(_neck);
  const up = key(k, 'up', p);
  const fwd = key(k, 'fwd', p);
  const side = key(k, 'side', p);
  const wl = key(k, 'handL', p) * s.blend;
  const wr = key(k, 'handR', p) * s.blend;
  if (wl > 0.01) {
    _target.copy(_neck).addScaledVector(axes.up, up).addScaledVector(axes.forward, fwd).addScaledVector(axes.lateral, side);
    ik(bones.get('LeftArm'), bones.get('LeftForeArm'), bones.get('LeftHand'), _target, wl);
  }
  if (wr > 0.01) {
    _target.copy(_neck).addScaledVector(axes.up, up).addScaledVector(axes.forward, fwd).addScaledVector(axes.lateral, -side);
    ik(bones.get('RightArm'), bones.get('RightForeArm'), bones.get('RightHand'), _target, wr);
  }
  return wl;
}
