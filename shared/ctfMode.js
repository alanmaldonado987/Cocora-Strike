// shared/ctfMode.js
// Modo Captura la bandera: dos escuadras en un escenario pequeño (shared/map/scenarios/), cada una con su bandera en
// su base. Se roba la del rival y se lleva a la base propia; solo cuenta si la bandera propia está en casa. Se
// reaparece como en Resurgimiento. Configuración que elige el anfitrión, su validación y las medidas que comparten el
// servidor (rust/cocora-sala/src/bandera.rs; se hornean con tools/rust/hornearReglas.mjs), el cliente y las pruebas.
// @ts-check

import { BOT_DIFFICULTIES } from './config.js';
import { RESURGENCE_TEAM_SIZES, RESURGENCE_WEAPON_MODES } from './resurgenceMode.js';

export const CTF_TEAM_SIZES = RESURGENCE_TEAM_SIZES;
/** Duración de la partida (s). */
export const CTF_DURATIONS = Object.freeze([300, 600, 900]);
/** Capturas con las que se gana antes de que acabe el tiempo. */
export const CTF_CAPTURES_TO_WIN = Object.freeze([1, 3, 5, 7]);
/** Segundos que una bandera caída espera en el suelo antes de volver sola a su base. */
export const CTF_RETURN_OPTIONS = Object.freeze([10, 20, 30, 60]);
/** Escenarios donde se juega. */
export const CTF_MAP_IDS = Object.freeze(['pueblo_atomico', 'carguero']);
export const CTF_WEAPON_MODES = RESURGENCE_WEAPON_MODES;

/** A esta distancia (m, en planta) de una bandera se la recoge o se la devuelve. */
export const CTF_PICKUP_RADIUS = 1.8;
/** A esta distancia (m, en planta) de la base propia se entrega la bandera robada. */
export const CTF_CAPTURE_RADIUS = 2.6;
/** Diferencia de altura (m) con la que todavía se alcanza una bandera o una base: no se toma desde otro piso. */
export const CTF_REACH_HEIGHT = 2.2;

export const DEFAULT_CTF_CONFIG = Object.freeze({
  teamSize: 4,
  durationSec: 600,
  capturesToWin: 3,
  returnSec: 20,
  weapons: 'assault_rifle',
  fillBots: true,
  botDifficulty: 'normal',
  mapId: 'pueblo_atomico'
});

const pick = (v, list, d) => (list.includes(v) ? v : d);

/**
 * Configuración válida a partir de lo que mande el cliente (lo desconocido toma el valor anterior o el de fábrica).
 * @param {unknown} raw
 * @param {typeof DEFAULT_CTF_CONFIG} [base]
 */
export function sanitizeCtfConfig(raw, base = DEFAULT_CTF_CONFIG) {
  const r = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  return {
    teamSize: pick(r.teamSize, CTF_TEAM_SIZES, base.teamSize),
    durationSec: pick(r.durationSec, CTF_DURATIONS, base.durationSec),
    capturesToWin: pick(r.capturesToWin, CTF_CAPTURES_TO_WIN, base.capturesToWin),
    returnSec: pick(r.returnSec, CTF_RETURN_OPTIONS, base.returnSec),
    weapons: pick(r.weapons, CTF_WEAPON_MODES, base.weapons),
    fillBots: typeof r.fillBots === 'boolean' ? r.fillBots : base.fillBots,
    botDifficulty:
      typeof r.botDifficulty === 'string' && Object.hasOwn(BOT_DIFFICULTIES, r.botDifficulty) ? r.botDifficulty : base.botDifficulty,
    mapId: pick(r.mapId, CTF_MAP_IDS, base.mapId)
  };
}

/**
 * Si desde `who` se alcanza `point` (una bandera o una base): cerca en planta y en el mismo piso.
 * @param {{ x: number, y: number, z: number }} who
 * @param {{ x: number, y: number, z: number }} point
 * @param {number} radius
 */
export function ctfReaches(who, point, radius) {
  const dx = who.x - point.x;
  const dz = who.z - point.z;
  return dx * dx + dz * dz <= radius * radius && Math.abs(who.y - point.y) <= CTF_REACH_HEIGHT;
}
