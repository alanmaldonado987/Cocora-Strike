// client/js/player/m2Mount.js
// M2 emplazada en primera persona (tarea 18, opción b del usuario). Lógica pura (sin THREE; test/m2Mount.test.js):
//  - cuándo se mira por el alza: con la M2 emplazada en primera persona y el montaje pasado de enterAt (el arma ya baja
//    de la mano al suelo); el mortero y el tatuco siguen en tercera persona con su parábola;
//  - la mezcla de entrada y salida (cámara del ojo a la del alza y vuelta): estados off → entering → mounted → leaving,
//    continua aunque se suelte a medias, se muera o lo derriben;
//  - los topes de elevación de la cuna (la vista no pasa de ellos);
//  - dónde van las manos: en las empuñaduras de pala, o las del plan de la recarga (deployHands.sampleTripodReload).
// La ruta relativa a shared/ funciona en Node y en el navegador.

import { MOVE_MODE } from '../../../shared/config.js';
import { sampleTripodReload } from './deployHands.js';

export const M2_MOUNT = Object.freeze({
  /** Elevación de la cuna (rad, + arriba): la misma que la del avatar (soldierAvatar, rama del trípode). */
  pitchMin: -0.3,
  pitchMax: 0.35,
  /** Fracción del montaje desde la que se pasa a la vista del alza. */
  enterAt: 0.55,
  /** Duración de la entrada y la salida (s). */
  enterSec: 0.35,
  leaveSec: 0.25,
  /** Campo de visión por el alza (grados): las manos en las palas abajo y el guion en el centro. */
  fov: 60,
  /** Sacudida de la cámara por disparo (m) y cómo se apaga (1/s). */
  shakeM: 0.006,
  shakeDecay: 24
});

/** Elevación de la vista acotada a los topes de la cuna. */
export function clampMountPitch(pitch) {
  return Math.max(M2_MOUNT.pitchMin, Math.min(M2_MOUNT.pitchMax, pitch));
}

/**
 * ¿Se quiere la vista por el alza de la M2?
 * @param {{ alive: boolean, cameraMode: string, moveMode: string, deploy?: string, deployTimer: number, setupSec: number }} s
 */
export function mountWanted(s) {
  return Boolean(
    s.alive && s.cameraMode === 'first' && s.moveMode === MOVE_MODE.DEPLOYED && s.deploy === 'tripod' && s.deployTimer >= M2_MOUNT.enterAt * s.setupSec
  );
}

/** @returns {{ phase: 'off' | 'entering' | 'mounted' | 'leaving', blend: number, eased: number }} */
export const createMountState = () => ({ phase: 'off', blend: 0, eased: 0 });

/**
 * Avanza la mezcla (0 = el ojo de siempre, 1 = en el alza). `eased` = la mezcla suavizada para la cámara.
 * @param {ReturnType<typeof createMountState>} st
 * @param {number} dt
 * @param {boolean} wanted
 */
export function stepMount(st, dt, wanted) {
  if (wanted) st.blend = Math.min(1, st.blend + dt / M2_MOUNT.enterSec);
  else st.blend = Math.max(0, st.blend - dt / M2_MOUNT.leaveSec);
  st.phase = wanted ? (st.blend >= 1 ? 'mounted' : 'entering') : st.blend <= 0 ? 'off' : 'leaving';
  const b = st.blend;
  st.eased = b * b * (3 - 2 * b);
  return st;
}

/**
 * Manos en las empuñaduras (marco de la cuna) o, recargando (reloadP >= 0), las del plan de la recarga. Sin asignaciones.
 * @param {{x:number,y:number,z:number}} gripR
 * @param {{x:number,y:number,z:number}} gripL
 * @param {number} reloadP
 * @param {{ right: {x:number,y:number,z:number}, left: {x:number,y:number,z:number}, cover: number, belt: boolean }} out
 */
export function mountHandTargets(gripR, gripL, reloadP, out) {
  if (reloadP >= 0) return sampleTripodReload(reloadP, gripR, gripL, out);
  out.right.x = gripR.x;
  out.right.y = gripR.y;
  out.right.z = gripR.z;
  out.left.x = gripL.x;
  out.left.y = gripL.y;
  out.left.z = gripL.z;
  out.cover = 0;
  out.belt = false;
  return out;
}
