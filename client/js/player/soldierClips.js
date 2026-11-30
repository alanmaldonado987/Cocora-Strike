// client/js/player/soldierClips.js
// Qué clip del soldado reproducir según el estado de juego (módulo puro: se prueba en Node).
// La ruta relativa a shared/ funciona en Node y en el navegador (donde ../../../shared/ se resuelve a /shared/).

import { PLAYER_STATE, MOVE_MODE } from '../../../shared/config.js';

/** Nombres de los clips tal como vienen en los GLB de Meshy. */
export const SOLDIER_CLIPS = Object.freeze({
  idle: 'Idle',
  walk: 'walking_2_inplace',
  run: 'run_fast_3_inplace',
  crouch: 'Cautious_Crouch_Walk_Forward_inplace',
  jump: 'Jump_Run_inplace',
  swim: 'Swim_Idle',
  dead: 'Dead',
  slide: 'slide_light',
  punchLeft: 'Left_Jab_from_Guard',
  punchRight: 'Right_Jab_from_Guard',
  aim: 'Rifle_Aim_Turn_Right'
});

/** Velocidades (m/s) a las que los clips de caminar/correr/agachado se ven a ritmo 1:1. */
const WALK_CLIP_SPEED = 1.6;
const RUN_CLIP_SPEED = 5.6;
const CROUCH_CLIP_SPEED = 1.4;

function set(out, clip, timeScale = 1, loop = true, holdAt = -1, aim = 0) {
  out.sit = false;
  out.skydive = false;
  out.parachute = false;
  out.rampDive = false;
  out.clip = clip;
  out.timeScale = timeScale;
  out.loop = loop;
  out.holdAt = holdAt;
  out.aim = aim;
  return out;
}

const clampRate = (v) => Math.max(0.55, Math.min(1.6, v));

/**
 * Rellena `out` (sin asignar memoria) con { clip, timeScale, loop, holdAt, aim }.
 * - holdAt >= 0: pose congelada en ese segundo del clip (sentado, caída libre, agachado quieto).
 * - aim: 0..1 peso de la pose de apuntado en la parte superior (con arma de fuego).
 * - sit: sentado en la bodega del avión (el avatar dobla las piernas de forma procedural).
 * - skydive / parachute: pose procedural de planeo o de manos en las bandas del paracaídas.
 */
export function pickSoldierClip(out, state, moveMode, { isSliding = false, isCrouching = false, horizSpeed = null, armed = false } = {}) {
  const speed = horizSpeed ?? 0;
  const aim = armed ? 1 : 0;

  if (state === PLAYER_STATE.DEAD) return set(out, SOLDIER_CLIPS.dead, 1, false);
  if (state === PLAYER_STATE.PLANE) {
    if (moveMode === MOVE_MODE.WALK_CABIN) return set(out, SOLDIER_CLIPS.walk, 1.1);
    if (moveMode === MOVE_MODE.RAMP_JUMP) {
      set(out, SOLDIER_CLIPS.jump, 1.2, false);
      out.rampDive = true;
      return out;
    }
    if (moveMode === MOVE_MODE.STAND) return set(out, SOLDIER_CLIPS.idle);
    set(out, SOLDIER_CLIPS.idle); // sentado en la bodega: idle arriba + piernas dobladas por pose procedural
    out.sit = true;
    return out;
  }
  // Caída libre y paracaídas: clip base congelado (cero balanceo flojo del idle) + pose aerodinámica rígida de
  // dos estados (planeo horizontal belly-to-earth <-> picada vertical head-first) o colgado firme del arnés
  if (state === PLAYER_STATE.SKYDIVING) {
    set(out, SOLDIER_CLIPS.idle, 0, true, 0);
    out.skydive = true;
    return out;
  }
  if (state === PLAYER_STATE.PARACHUTING) {
    set(out, SOLDIER_CLIPS.idle, 0, true, 0);
    out.parachute = true;
    return out;
  }
  if (state === PLAYER_STATE.SWIMMING || moveMode === MOVE_MODE.SWIM || moveMode === MOVE_MODE.SWIM_FAST || moveMode === MOVE_MODE.SWIM_IDLE || moveMode === MOVE_MODE.SWIMMING) {
    return set(out, SOLDIER_CLIPS.swim, moveMode === MOVE_MODE.SWIM_FAST ? 1.5 : 1);
  }

  if (isSliding || moveMode === MOVE_MODE.SLIDE) return set(out, SOLDIER_CLIPS.slide, 1, false);
  if (moveMode === MOVE_MODE.JUMP || moveMode === MOVE_MODE.FALL || moveMode === MOVE_MODE.VAULT) return set(out, SOLDIER_CLIPS.jump, 1, false, -1, aim * 0.5);
  if (moveMode === MOVE_MODE.CROUCH_WALK) return set(out, SOLDIER_CLIPS.crouch, clampRate(speed / CROUCH_CLIP_SPEED), true, -1, aim);
  if (moveMode === MOVE_MODE.CROUCH_IDLE || (isCrouching && speed < 0.2)) return set(out, SOLDIER_CLIPS.crouch, 0, true, 0.35, aim);
  if (moveMode === MOVE_MODE.SPRINT) return set(out, SOLDIER_CLIPS.run, clampRate(speed / RUN_CLIP_SPEED));
  if (moveMode === MOVE_MODE.WALK) return set(out, SOLDIER_CLIPS.walk, clampRate(speed / WALK_CLIP_SPEED), true, -1, aim);
  return set(out, SOLDIER_CLIPS.idle, 1, true, -1, aim);
}
