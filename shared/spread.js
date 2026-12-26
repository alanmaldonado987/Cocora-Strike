// shared/spread.js
// Puntería de los jugadores: ancho del cono en el que cae cada bala (rad; la bala se desvía como mucho la mitad a cada lado).
// Quieto, cada arma tiene el suyo (WEAPONS.spread). Moverse, saltar o deslizarse lo abre; agachado y cuerpo a tierra lo
// cierran; apuntar con la mira lo cierra mucho. El fuego sostenido lo va abriendo (bloom) y se recupera al soltar.
// La escopeta reparte sus perdigones en un patrón circular (pelletOffset). Lo usan el cliente (cada disparo y la cruz de la pantalla) y el servidor
// (los perdigones de la escopeta, que los reparte él).
// @ts-check
import { MOVEMENT_CONFIG } from './config.js';
import { dcos, dexp, dsin } from './detMath.js';

/** Lo que se abre (rad) andando a la velocidad normal; corriendo, en proporción. */
const MOVE_ADD = 0.016;
/** Por debajo de esta velocidad (m/s) cuenta como quieto. */
const STILL_SPEED = 0.8;
const AIR_ADD = 0.05;
const SLIDE_ADD = 0.016;
/** Cuánto se nota moverse con cada arma: las cortas y ligeras se manejan bien; las largas y pesadas, no. */
const HANDLING = Object.freeze(/** @type {Record<string, number>} */ ({
  pistol: 0.8, revolver: 1, shotgun: 0.5, smg: 0.55, assault_rifle: 1, rifle: 1.15, sniper: 2.2, lmg_m60: 1.4, hmg_m2: 1.6,
  sawed_off: 0.4, burst_pistol: 0.8, rapid_pistol: 0.7, burst_rifle: 1, battle_rifle: 1.3, drum_shotgun: 0.5, heavy_sniper: 2.6
}));
/** Con la mira puesta, parte del desvío por moverse que queda (el francotirador se bambolea más). */
const ADS_MOVE = 0.25;
const ADS_MOVE_SNIPER = 0.4;
/** De más sin usar la mira (rad): un francotirador de cadera solo sirve a quemarropa. */
// (los fusiles y ametralladoras de cadera tampoco son un láser a 25 m: docs/DISENO_BALISTICA_Y_ARMAS.md 3.1)
const HIP_ADD = Object.freeze(/** @type {Record<string, number>} */ ({ sniper: 0.07, heavy_sniper: 0.085, assault_rifle: 0.018, rifle: 0.022, burst_rifle: 0.018, battle_rifle: 0.022, lmg_m60: 0.032 }));
const CROUCH_MULT = 0.8;
const PRONE_MULT = 0.6;

/**
 * @param {string} weapon
 * @param {{ spread?: number, throwable?: boolean, projectile?: string }} spec
 * @param {{ ads?: boolean, scoped?: boolean, speed?: number, airborne?: boolean, sliding?: boolean, crouching?: boolean, prone?: boolean, bloom?: number }} s
 *   scoped: francotirador con su óptica; speed: m/s en horizontal; bloom: lo abierto por el fuego sostenido (bloomAfterShot)
 * @returns {number} ancho del cono (rad)
 */
export function shotSpread(weapon, spec, s) {
  const bloom = (s.bloom || 0) * (s.ads ? BLOOM_ADS : 1);
  const base = (spec.spread || 0) * (s.ads ? (s.scoped ? 0.08 : 0.35) : 1);
  const hand = HANDLING[weapon];
  if (!hand) return base; // machete, lanzadores y lanzables: van adonde se apunta
  const stance = s.prone ? PRONE_MULT : s.crouching && !s.sliding ? CROUCH_MULT : 1;
  const speed = Math.max(0, (s.speed || 0) - STILL_SPEED) / (MOVEMENT_CONFIG.walkSpeed - STILL_SPEED);
  let add = s.airborne ? AIR_ADD : s.sliding ? SLIDE_ADD : MOVE_ADD * Math.min(1.6, speed);
  add *= hand * (s.ads ? (s.scoped ? ADS_MOVE_SNIPER : ADS_MOVE) : 1);
  if (!s.ads) add += HIP_ADD[weapon] || 0;
  return (base + add + bloom) * stance;
}

// ==================== BLOOM (fuego sostenido) ====================

/** Lo que abre cada disparo (rad), hasta BLOOM_MAX. Las de tiro a tiro casi no lo notan; las automáticas, sí. */
const BLOOM_PER_SHOT = Object.freeze(/** @type {Record<string, number>} */ ({
  pistol: 0.003, revolver: 0.006, smg: 0.0035, assault_rifle: 0.0055, rifle: 0.0065, lmg_m60: 0.005, hmg_m2: 0.0018
}));
/** Tope del bloom (rad) por arma; sin entrada, 0,025. */
const BLOOM_MAX = Object.freeze(/** @type {Record<string, number>} */ ({ smg: 0.022, assault_rifle: 0.026, rifle: 0.032, lmg_m60: 0.038, hmg_m2: 0.02 }));
/** Constante de tiempo de la recuperación (s): al soltar el gatillo vuelve a ~5 % en tres veces esto. */
export const BLOOM_DECAY_S = 0.28;
/** Apuntando con la mira, la parte del bloom que queda. */
const BLOOM_ADS = 0.4;

/**
 * Bloom que queda `dt` s después (recuperación exponencial).
 * @param {number} bloom
 * @param {number} dt
 */
export function decayBloom(bloom, dt) {
  if (!(bloom > 1e-6)) return 0;
  return bloom * dexp(-Math.max(0, dt) / BLOOM_DECAY_S);
}

/**
 * Bloom tras un disparo, `sinceShot` s después del anterior.
 * @param {string} weapon
 * @param {number} bloom el de antes
 * @param {number} sinceShot
 */
export function bloomAfterShot(weapon, bloom, sinceShot) {
  const per = BLOOM_PER_SHOT[weapon] || 0;
  if (!per) return 0;
  return Math.min(BLOOM_MAX[weapon] ?? 0.025, decayBloom(bloom, sinceShot) + per);
}

// ==================== PERDIGONES ====================

/** Patrón de la escopeta: perdigones en el anillo interior (el resto, en el exterior). */
export const PELLET_INNER = 2;
/** Radio de cada anillo como fracción del cono. */
const PELLET_INNER_R = 0.2;
const PELLET_OUTER_R = 0.6;

/**
 * Desvío del perdigón `i` de `count` en un patrón circular: PELLET_INNER en un anillo interior y el resto repartidos
 * en uno exterior, girados `rot` rad y con un poco de juego (jA, jR en [-1, 1]). Así no quedan huecos en el centro como
 * con el reparto en cuadrado. Escribe en `out` el desvío (rad) en los ejes derecha (u) y arriba (v) del disparo.
 * @param {number} i
 * @param {number} count
 * @param {number} cone ancho del cono (shotSpread)
 * @param {number} rot
 * @param {number} jA
 * @param {number} jR
 * @param {{ u: number, v: number }} out
 */
export function pelletOffset(i, count, cone, rot, jA, jR, out) {
  const inner = count > PELLET_INNER + 1 ? PELLET_INNER : 0;
  const inRing = i < inner;
  const n = inRing ? inner : count - inner;
  const k = inRing ? i : i - inner;
  const a = rot + (inRing ? Math.PI / 2 : 0) + ((k + 0.25 * jA) / n) * Math.PI * 2;
  const r = cone * (inRing ? PELLET_INNER_R : PELLET_OUTER_R) * (1 + 0.15 * jR);
  out.u = dcos(a) * r;
  out.v = dsin(a) * r;
  return out;
}
