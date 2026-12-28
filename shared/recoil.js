// shared/recoil.js
// Patrón de retroceso por arma (WEAPONS[id].recoilPattern, ver RECOIL_PATTERNS en config.js): patada vertical, deriva
// lateral con sesgo y aleatoriedad, primer disparo más fuerte, "trepada" en ráfaga, reducción al apuntar, agachado y
// cuerpo a tierra (más con bípode), y más patada moviéndose o en el aire. Con `sustain`, la mira no vuelve al centro entre
// tiros: la ráfaga acumula y hay que corregirla con el ratón; al soltar el gatillo vuelve.
// Sin asignaciones de memoria: escribe sobre el estado de retroceso del jugador (el que mueve stepRecoilSpring).
// @ts-check

/** Segundos sin disparar tras los cuales la ráfaga se considera nueva (el siguiente disparo vuelve a ser el "primero"). */
export const RECOIL_BURST_RESET_SEC = 0.32;
/** Cuerpo a tierra con el arma apoyada (pattern.proneMult; sin él, este): mejor que agachado (crouchMult ~0,8). */
export const RECOIL_PRONE_MULT = 0.52;
/** Moviéndose o en el aire, el arma patea más. */
export const RECOIL_MOVE_MULT = 1.22;
/** A partir de esta velocidad (m/s) cuenta como moverse para el retroceso. */
export const RECOIL_MOVE_SPEED = 1.2;

/**
 * Patada de un disparo.
 * @param {{ vertical: number, horizontalBias: number, horizontalRandom: number, firstShotMult: number, climb: number, climbCap: number, adsMult: number, crouchMult: number, proneMult?: number }} pattern
 * @param {number} shotIndex posición en la ráfaga (0 = primer disparo)
 * @param {boolean} ads apuntando
 * @param {boolean} crouching agachado
 * @param {number} rand número en [-1, 1] para la deriva lateral aleatoria
 * @param {{ pitch: number, yaw: number }} out pitch hacia arriba (+); yaw (+ izquierda, - derecha, como la cámara)
 * @param {boolean} [prone] cuerpo a tierra (en vez de agachado)
 * @param {boolean} [moving] moviéndose o en el aire
 */
export function computeRecoilKick(pattern, shotIndex, ads, crouching, rand, out, prone = false, moving = false) {
  let mult = shotIndex <= 0 ? pattern.firstShotMult : 1 + pattern.climb * Math.min(shotIndex, pattern.climbCap);
  if (ads) mult *= pattern.adsMult;
  if (prone) mult *= pattern.proneMult ?? RECOIL_PRONE_MULT;
  else if (crouching) mult *= pattern.crouchMult;
  if (moving) mult *= RECOIL_MOVE_MULT;
  const pitch = pattern.vertical * mult;
  out.pitch = pitch;
  // horizontalBias > 0 = deriva a la derecha = yaw negativo
  out.yaw = -pitch * (pattern.horizontalBias + rand * pattern.horizontalRandom);
  return out;
}

const _kick = { pitch: 0, yaw: 0 };

/**
 * Aplica un disparo al estado de retroceso: sube el objetivo del resorte, cuenta la ráfaga y fija la velocidad de
 * recuperación del arma. Devuelve la patada vertical aplicada (rad), útil para efectos del arma en pantalla.
 * @param {{ targetPitch: number, targetYaw: number, recover?: number, sinceShot?: number, shots?: number, holdSec?: number, sustain?: number }} recoilState
 * @param {{ maxPitch: number, recovery: number, sustain?: { sec: number, ads: number, hip: number } } & Parameters<typeof computeRecoilKick>[0]} pattern
 * @param {boolean} ads
 * @param {boolean} crouching
 * @param {number} rand número en [-1, 1]
 * @param {boolean} [prone]
 * @param {boolean} [moving]
 */
export function applyRecoilShot(recoilState, pattern, ads, crouching, rand, prone = false, moving = false) {
  if ((recoilState.sinceShot ?? 99) > RECOIL_BURST_RESET_SEC) recoilState.shots = 0;
  const idx = recoilState.shots || 0;
  computeRecoilKick(pattern, idx, ads, crouching, rand, _kick, prone, moving);
  recoilState.targetPitch = Math.min(pattern.maxPitch, recoilState.targetPitch + _kick.pitch);
  const yawCap = pattern.maxPitch * 0.5;
  recoilState.targetYaw = Math.max(-yawCap, Math.min(yawCap, recoilState.targetYaw + _kick.yaw));
  recoilState.recover = pattern.recovery;
  const sustain = pattern.sustain;
  recoilState.holdSec = sustain ? sustain.sec : 0;
  recoilState.sustain = sustain ? (ads ? sustain.ads : sustain.hip) : 1;
  recoilState.shots = idx + 1;
  recoilState.sinceShot = 0;
  return _kick.pitch;
}
