// client/js/player/coverPose.js
// Cobertura táctica a la vista (shared/physics/cover.js): lo que hace el cuerpo en tercera persona (soldierAvatar.js) y
// cuánto se mueven los ojos en primera persona (camera.js / weapons.js).
//  - Cobertura baja: más agachado y echado hacia el obstáculo; al apuntar se levanta por encima o se inclina hacia la
//    esquina.
//  - Pared: el hombro apoyado (leve inclinación hacia la pared); en la esquina, al apuntar, se inclina hacia fuera.
// Todo en dirección del MUNDO (la normal del obstáculo), así sirve igual mire adonde mire la cámara.

import * as THREE from 'three';
import { COVER_MODE, COVER_PEEK, coverPeekPart, coverEyeHeight, unpackCover } from '../../../shared/physics/cover.js';

/** Estado suavizado de la pose de cobertura (uno por avatar o por jugador local). */
export function createCoverPoseState() {
  return { mode: 0, peek: 0, side: 0, nx: 0, nz: 1, leanX: 0, leanZ: 0, drop: 0, shiftX: 0, shiftZ: 0 };
}

/** Objetivos de la pose: hacia dónde se inclina (vector del mundo, su largo = ángulo en rad), bajada y desplazamiento. */
export function coverPoseGoal(c, out = { leanX: 0, leanZ: 0, drop: 0, shiftX: 0, shiftZ: 0 }) {
  out.leanX = out.leanZ = out.drop = out.shiftX = out.shiftZ = 0;
  if (!(c.mode > 0)) return out;
  // Derecha mirando hacia el obstáculo (adelante = -n)
  const tx = c.nz * (c.side || 0);
  const tz = -c.nx * (c.side || 0);
  if (c.mode === COVER_MODE.LOW) {
    if (c.peek === COVER_PEEK.OVER) {
      out.drop = 0.14; // se levanta del agachado lo justo para ver por encima
      out.leanX = -c.nx * 0.1;
      out.leanZ = -c.nz * 0.1;
    } else if (c.peek === COVER_PEEK.SIDE) {
      out.leanX = tx * 0.5;
      out.leanZ = tz * 0.5;
      out.shiftX = tx * 0.12;
      out.shiftZ = tz * 0.12;
    } else {
      out.drop = -0.12; // pegado detrás, la cabeza a ras del obstáculo
      out.leanX = -c.nx * 0.28;
      out.leanZ = -c.nz * 0.28;
    }
  } else if (c.peek === COVER_PEEK.SIDE) {
    out.leanX = tx * 0.42;
    out.leanZ = tz * 0.42;
    out.shiftX = tx * 0.1;
    out.shiftZ = tz * 0.1;
  } else {
    // Hombro contra la pared
    out.leanX = -c.nx * 0.08;
    out.leanZ = -c.nz * 0.08;
    out.shiftX = -c.nx * 0.04;
    out.shiftZ = -c.nz * 0.04;
  }
  return out;
}

const _goal = { leanX: 0, leanZ: 0, drop: 0, shiftX: 0, shiftZ: 0 };

/**
 * Avanza la pose hacia la del valor empaquetado `packed` (snapshot) o del estado `src` (jugador local).
 * @param {ReturnType<typeof createCoverPoseState>} s
 * @param {number} dt
 */
export function stepCoverPose(s, dt) {
  coverPoseGoal(s, _goal);
  const k = 1 - Math.exp(-dt * 11);
  s.leanX += (_goal.leanX - s.leanX) * k;
  s.leanZ += (_goal.leanZ - s.leanZ) * k;
  s.drop += (_goal.drop - s.drop) * k;
  s.shiftX += (_goal.shiftX - s.shiftX) * k;
  s.shiftZ += (_goal.shiftZ - s.shiftZ) * k;
}

/** Copia en `s` la cobertura del valor empaquetado del snapshot. */
export function setCoverFromPacked(s, packed) {
  unpackCover(packed || 0, s);
}

/** Copia en `s` la cobertura del estado cinemático del jugador local. */
export function setCoverFromState(s, p) {
  s.mode = p.coverMode || 0;
  s.peek = p.coverPeek || 0;
  s.side = p.coverSide || 0;
  s.nx = p.coverNx || 0;
  s.nz = p.coverNz || 0;
}

const _axis = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Inclina el tronco hacia (leanX, leanZ) del mundo: gira la columna sobre el eje up × dirección (la parte de arriba va
 * hacia esa dirección). Reparte el giro entre la cintura y el pecho.
 * @param {Map<string, THREE.Bone>} bones
 * @param {(bone: any, axis: THREE.Vector3, angle: number) => void} rotateBoneWorld
 * @param {ReturnType<typeof createCoverPoseState>} s
 * @param {number} [scale] parte de la inclinación que se aplica (1; menos si el clip ya inclina el cuerpo)
 */
export function applyCoverPose(bones, rotateBoneWorld, s, scale = 1) {
  const ang = Math.hypot(s.leanX, s.leanZ) * scale;
  if (ang < 0.003) return;
  _axis.set(s.leanX, 0, s.leanZ).normalize();
  _axis.crossVectors(_up, _axis).normalize();
  const waist = bones.get('Spine02') || bones.get('Spine01');
  const chest = bones.get('Spine01') || bones.get('Spine');
  if (waist) rotateBoneWorld(waist, _axis, ang * 0.55);
  if (chest && chest !== waist) rotateBoneWorld(chest, _axis, ang * 0.45);
}

/**
 * Ojos del jugador local con cobertura: alto (null = el de siempre) y desplazamiento lateral al asomarse por una
 * esquina (el mismo que valida el servidor: shared/physics/cover.js coverPeekPart).
 * @param {Record<string, any>} p
 * @param {{ eye: number | null, dx: number, dz: number }} out
 */
export function coverEyeFor(p, out) {
  out.eye = p.coverMode > 0 ? coverEyeHeight(p) : null;
  const part = coverPeekPart(p, _part);
  out.dx = part ? part.dx : 0;
  out.dz = part ? part.dz : 0;
  return out;
}
const _part = { dx: 0, dz: 0, minY: 0, maxY: 0, r: 0 };

/**
 * Aviso del HUD: la tecla cuando hay cobertura al alcance y, ya cubierto, cómo asomarse y salir. '' = sin aviso.
 * @param {Record<string, any>} p jugador local (coverMode, coverSide...)
 * @param {number} nearMode cobertura al alcance (detectCover) si no está cubierto
 * @param {string} key nombre de la tecla ("ALT")
 */
export function coverPromptText(p, nearMode, key) {
  if (p.coverMode === COVER_MODE.LOW) {
    return `CUBIERTO · CLIC DER. ASOMARSE ${p.coverSide ? 'POR LA ESQUINA' : 'POR ENCIMA'} · [${key}] SALIR`;
  }
  if (p.coverMode === COVER_MODE.WALL) {
    return p.coverSide ? `EN LA PARED · CLIC DER. ASOMARSE POR LA ESQUINA · [${key}] SALIR` : `EN LA PARED · [${key}] SALIR`;
  }
  if (nearMode === COVER_MODE.LOW) return `[${key}] CUBRIRSE`;
  if (nearMode === COVER_MODE.WALL) return `[${key}] APOYARSE EN LA PARED`;
  return '';
}

/**
 * Cámara en primera persona del jugador local: alto de los ojos con cobertura (null = el de siempre) y el desplazamiento
 * lateral suavizado al asomarse por una esquina (se guarda en p._coverCam).
 * @param {Record<string, any>} p
 * @param {number} dt
 */
export function coverCameraOffset(p, dt) {
  const c = (p._coverCam ??= { eye: null, dx: 0, dz: 0, goal: { eye: null, dx: 0, dz: 0 } });
  coverEyeFor(p, c.goal);
  c.eye = c.goal.eye;
  const k = 1 - Math.exp(-(dt || 0) * 12);
  c.dx += (c.goal.dx - c.dx) * k;
  c.dz += (c.goal.dz - c.dz) * k;
  return c;
}
