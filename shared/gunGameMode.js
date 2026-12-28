// shared/gunGameMode.js
// Modo Carrera de armas: todos contra todos en los escenarios de Resurgimiento. Al empezar se baraja una lista con
// todas las armas (salvo el Javelin, que es guiado, y la M2, que solo dispara emplazada); todos empiezan con la
// primera y cada baja sube a la siguiente. El último nivel es el machete (el cuchillo del juego): quien hace una baja
// con él gana. Se reaparece a los RESPAWN_DELAY_MS de morir y, si se acaba el tiempo, gana quien vaya más adelante.
// Configuración que elige el anfitrión, su validación y reglas puras que comparten servidor
// (rust/cocora-sala/src/carrera.rs), cliente y pruebas.
// @ts-check

import { BOT_DIFFICULTIES } from './config.js';
import { TEAM_WEAPON_IDS } from './teamMode.js';
import { RESURGENCE_MAP_IDS } from './resurgenceMode.js';

/** Armas de la carrera (se barajan en cada partida). */
export const GUN_GAME_WEAPON_IDS = Object.freeze(TEAM_WEAPON_IDS.filter((id) => id !== 'javelin' && id !== 'hmg_m2'));
/** Arma del último nivel: el machete (sourceName 'fists' en el daño). */
export const GUN_GAME_FINAL_WEAPON = 'fists';
/** Jugadores en la partida (humanos + bots de relleno). */
export const GUN_GAME_PLAYER_COUNTS = Object.freeze([4, 6, 8, 10, 12]);
/** Duración de la partida (s). */
export const GUN_GAME_DURATIONS = Object.freeze([300, 600, 900]);
/** Los mismos escenarios de Resurgimiento. */
export const GUN_GAME_MAP_IDS = RESURGENCE_MAP_IDS;

export const DEFAULT_GUN_GAME_CONFIG = Object.freeze({
  players: 8,
  durationSec: 600,
  fillBots: true,
  botDifficulty: 'normal',
  mapId: 'pueblo_atomico'
});

const pick = (v, list, d) => (list.includes(v) ? v : d);

/**
 * Configuración válida a partir de lo que mande el cliente (lo desconocido toma el valor anterior o el de fábrica).
 * @param {unknown} raw
 * @param {typeof DEFAULT_GUN_GAME_CONFIG} [base]
 */
export function sanitizeGunGameConfig(raw, base = DEFAULT_GUN_GAME_CONFIG) {
  const r = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  return {
    players: pick(r.players, GUN_GAME_PLAYER_COUNTS, base.players),
    durationSec: pick(r.durationSec, GUN_GAME_DURATIONS, base.durationSec),
    fillBots: typeof r.fillBots === 'boolean' ? r.fillBots : base.fillBots,
    botDifficulty:
      typeof r.botDifficulty === 'string' && Object.hasOwn(BOT_DIFFICULTIES, r.botDifficulty) ? r.botDifficulty : base.botDifficulty,
    mapId: pick(r.mapId, GUN_GAME_MAP_IDS, base.mapId)
  };
}

/**
 * Orden de la partida: las armas barajadas (Fisher-Yates con `rng`) y el machete al final.
 * @param {() => number} rng en [0, 1)
 * @returns {string[]}
 */
export function buildGunGameOrder(rng) {
  const list = GUN_GAME_WEAPON_IDS.slice();
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  list.push(GUN_GAME_FINAL_WEAPON);
  return list;
}

/**
 * Arma de un nivel (0 = la primera); pasado el último, el último.
 * @param {string[]} order
 * @param {number} level
 */
export function gunGameWeaponAt(order, level) {
  return order[Math.max(0, Math.min(order.length - 1, level | 0))];
}

/**
 * ¿Esta baja gana la partida? La hace quien está en el último nivel, con el machete.
 * @param {string[]} order
 * @param {number} level nivel de quien hizo la baja (antes de subir)
 * @param {string} sourceName fuente del daño ('fists' = machete)
 */
export function isGunGameWinningKill(order, level, sourceName) {
  return level >= order.length - 1 && sourceName === GUN_GAME_FINAL_WEAPON;
}

/**
 * Clasificación: más nivel, después más bajas y después menos muertes. El primero gana si se acaba el tiempo.
 * @template {{ level: number, kills: number, deaths: number }} P
 * @param {P[]} players
 * @returns {P[]}
 */
export function gunGameStandings(players) {
  return players.slice().sort((a, b) => b.level - a.level || b.kills - a.kills || a.deaths - b.deaths);
}
