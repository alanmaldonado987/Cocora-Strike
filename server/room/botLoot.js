// server/room/botLoot.js
// Lo que persiguen los bots: qué armas pueden cargar y cuándo desistir de un objeto o un carro al que no llegan.
// Módulo puro (el estado va en el `ai` del bot): lo usan updateBot (server/room/bots.js) y botTactics.js.

import { weaponHeldInGroup } from '../../shared/weaponGroups.js';

/** Persiguiendo algo sin acercarse, este tiempo (s) y desiste. Sin malla de navegación, contra una pared. */
export const CHASE_PATIENCE_SEC = 3;
/** Con malla la ruta puede alejarse un rato para rodear un edificio: más paciencia (s). */
export const CHASE_PATIENCE_NAV_SEC = 8;
/** Acercarse al menos esto (m) cuenta como avance. */
const CHASE_PROGRESS_M = 1;
/** Sin perseguirlo este tiempo (ms), la espera se detiene. Más que una esquiva de atasco (1,2 s), que sí cuenta. */
const CHASE_GAP_MS = 2000;
/** Tiempo (ms) sin volver a mirar algo de lo que desistió. */
export const CHASE_SKIP_MS = 25000;

/**
 * ¿Puede recoger el arma `type` al pasar por encima? Solo si no lleva otra del mismo grupo: así no la cambia
 * (applyLootToPlayer en server/room/loot.js) y el bot se quedaba rondándola.
 * @param {any} bot
 * @param {string} type
 */
export function botCanCarryGun(bot, type) {
  return !weaponHeldInGroup(bot, type);
}

/** ¿Desistió hace poco de esto? */
export function hasGivenUp(ai, targetId, now) {
  return now < (ai.chases?.get(targetId)?.skipUntil ?? 0);
}

/**
 * Anota un tick persiguiendo algo a `dist` m. Cada objetivo lleva su cuenta: alternar entre dos inalcanzables no la
 * reinicia.
 * @param {any} ai
 * @param {string} targetId
 * @param {number} dist
 * @param {number} now
 * @param {number} patienceSec
 * @returns {boolean} true en el tick en que desiste
 */
export function noteChase(ai, targetId, dist, now, patienceSec) {
  ai.chases ??= new Map();
  const t = ai.chases.get(targetId);
  if (!t || t.skipUntil > 0) {
    // Primera vez, o ya pasó el tiempo de descanso: empieza de cero
    ai.chases.set(targetId, { best: dist, since: now, last: now, skipUntil: 0 });
    return false;
  }
  if (now - t.last > CHASE_GAP_MS) t.since += now - t.last;
  t.last = now;
  if (dist < t.best - CHASE_PROGRESS_M) {
    t.best = dist;
    t.since = now;
    return false;
  }
  if (now - t.since < patienceSec * 1000) return false;
  t.skipUntil = now + CHASE_SKIP_MS;
  return true;
}
