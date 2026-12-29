// shared/resurgenceMode.js
// Modo Resurgimiento (docs/superpowers/specs/2026-12-15-resurgimiento-design.md): dos escuadras en un escenario
// pequeño (shared/map/scenarios/), se reaparece a los RESPAWN_DELAY_MS de morir y, al acabar el tiempo, gana la
// escuadra con más bajas (empate: la de menos muertes; si sigue igual, empate). Configuración que elige el anfitrión,
// su validación y reglas puras que comparten servidor (rust/cocora-sala/src/resurgimiento.rs), cliente y pruebas.
// @ts-check

import { BOT_DIFFICULTIES } from './config.js';
import { TEAM_WEAPON_MODES } from './teamMode.js';

export const RESURGENCE_TEAM_SIZES = Object.freeze([2, 3, 4]);
/** Duración de la partida (s). */
export const RESURGENCE_DURATIONS = Object.freeze([300, 600, 900]);
/** Espera entre morir y reaparecer (ms). */
export const RESPAWN_DELAY_MS = 5000;
/** A esta distancia (m) del borde del escenario, el HUD avisa «Vuelve al pueblo» (los puntos de reaparición quedan a 7 m). */
export const BOUNDS_WARN_M = 5;
/** Escenarios donde se juega (el valle no: allí está el battle royale). */
export const RESURGENCE_MAP_IDS = Object.freeze(['pueblo_atomico', 'carguero', 'castillo_san_felipe']);
/** Arma inicial: las opciones de Equipos salvo «las del mapa» (siempre se empieza con un arma, más el machete). */
export const RESURGENCE_WEAPON_MODES = Object.freeze(TEAM_WEAPON_MODES.filter((m) => m !== 'loot'));

export const DEFAULT_RESURGENCE_CONFIG = Object.freeze({
  teamSize: 4,
  durationSec: 600,
  weapons: 'assault_rifle',
  fillBots: true,
  botDifficulty: 'normal',
  mapId: 'pueblo_atomico'
});

const pick = (v, list, d) => (list.includes(v) ? v : d);

/**
 * Configuración válida a partir de lo que mande el cliente (lo desconocido toma el valor anterior o el de fábrica).
 * @param {unknown} raw
 * @param {typeof DEFAULT_RESURGENCE_CONFIG} [base]
 */
export function sanitizeResurgenceConfig(raw, base = DEFAULT_RESURGENCE_CONFIG) {
  const r = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  return {
    teamSize: pick(r.teamSize, RESURGENCE_TEAM_SIZES, base.teamSize),
    durationSec: pick(r.durationSec, RESURGENCE_DURATIONS, base.durationSec),
    weapons: pick(r.weapons, RESURGENCE_WEAPON_MODES, base.weapons),
    fillBots: typeof r.fillBots === 'boolean' ? r.fillBots : base.fillBots,
    botDifficulty:
      typeof r.botDifficulty === 'string' && Object.hasOwn(BOT_DIFFICULTIES, r.botDifficulty) ? r.botDifficulty : base.botDifficulty,
    mapId: pick(r.mapId, RESURGENCE_MAP_IDS, base.mapId)
  };
}

/**
 * Escuadra ganadora: más bajas; si empatan, la de menos muertes; si también, null (empate).
 * @param {{ A: number, B: number }} score bajas
 * @param {{ A: number, B: number }} deaths muertes
 * @returns {'A'|'B'|null}
 */
export function resurgenceWinner(score, deaths) {
  if (score.A !== score.B) return score.A > score.B ? 'A' : 'B';
  if (deaths.A !== deaths.B) return deaths.A < deaths.B ? 'A' : 'B';
  return null;
}

/**
 * Punto de reaparición: entre los que ningún enemigo vivo ve (si hay alguno), el más lejano del enemigo más cercano.
 * Sin enemigos, el más cercano a un aliado vivo (para reagruparse); sin nadie, el primero.
 * @template {{ x: number, z: number }} P
 * @param {P[]} points
 * @param {{ x: number, z: number }[]} enemies
 * @param {{ x: number, z: number }[]} allies
 * @param {(point: P, enemy: { x: number, z: number }) => boolean} [hasLos] si el enemigo ve ese punto
 * @returns {P}
 */
export function pickRespawnPoint(points, enemies, allies, hasLos = null) {
  const d2 = (a, b) => (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z);
  if (!enemies.length) {
    if (!allies.length) return points[0];
    let best = points[0];
    let bestD = Infinity;
    for (const p of points) {
      const d = Math.min(...allies.map((a) => d2(p, a)));
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }
  const hidden = hasLos ? points.filter((p) => !enemies.some((e) => hasLos(p, e))) : points;
  const pool = hidden.length ? hidden : points;
  let best = pool[0];
  let bestD = -1;
  for (const p of pool) {
    const d = Math.min(...enemies.map((e) => d2(p, e)));
    if (d > bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}
