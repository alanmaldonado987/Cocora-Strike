// shared/reloadPlan.js
// Plan de cada recarga (sección 2.2, punto 4 del prompt de armas), el mismo en el servidor, el cliente y los bots:
// qué recarga es, cuánto dura y en qué momentos entra la munición.
//
// - Cargador ('mag'): recarga TÁCTICA si queda bala en la recámara (mag > 0: cambio de cargador sin tocar la manija,
//   dura `reloadMs`) o EN VACÍO (cambio + soltar el cerrojo o tirar de la manija, dura `emptyMs`, ~25 % más). La
//   munición entra al meter el cargador (`mag_in`), no al final: si la recarga se corta después, se conserva.
// - Revólver: abrir el tambor, expulsar los casquillos, cargador rápido y cerrar; dura `reloadMs` siempre.
// - Escopeta ('shells'): cartucho a cartucho. Preparación, un ciclo por cartucho (cada uno entra a mitad de su ciclo)
//   y al final bombea si estaba vacía. Se interrumpe disparando en cuanto hay un cartucho dentro.
// - El resto (lanzadores, morteros, M2): como antes, la munición entra al terminar.
// @ts-check

import { WEAPONS } from './config.js';

/**
 * Recarga de cada arma de fuego. emptyMs: recarga en vacío; shotgun: preparación, ciclo por cartucho, final sin
 * bombear y final bombeando (ms).
 * @type {Readonly<Record<string, { style: 'mag' | 'revolver' | 'shells', emptyMs?: number, startMs?: number, shellMs?: number, endMs?: number, pumpMs?: number }>>}
 */
export const RELOAD_SPECS = Object.freeze({
  pistol: { style: 'mag', emptyMs: 1350 },
  revolver: { style: 'revolver' },
  shotgun: { style: 'shells', startMs: 380, shellMs: 430, endMs: 280, pumpMs: 520 },
  smg: { style: 'mag', emptyMs: 1700 },
  assault_rifle: { style: 'mag', emptyMs: 2000 },
  rifle: { style: 'mag', emptyMs: 2200 },
  sniper: { style: 'mag', emptyMs: 2850 },
  lmg_m60: { style: 'mag', emptyMs: 5100 },
  // Recortada: se abre, salen las vainas y entran dos cartuchos a la vez (como el cargador rápido del revólver)
  sawed_off: { style: 'revolver' },
  burst_pistol: { style: 'mag', emptyMs: 1450 },
  rapid_pistol: { style: 'mag', emptyMs: 1400 },
  burst_rifle: { style: 'mag', emptyMs: 2100 },
  battle_rifle: { style: 'mag', emptyMs: 2400 },
  drum_shotgun: { style: 'mag', emptyMs: 3200 },
  heavy_sniper: { style: 'mag', emptyMs: 3900 }
});

/**
 * Fases (fracción de la duración) de la coreografía de cargador; magIn = momento en que entra la munición.
 * La táctica no toca la manija; la vacía suelta el cerrojo (`charge`) antes de volver al guardamanos.
 */
export const MAG_RELOAD_PHASES = Object.freeze({
  tactical: Object.freeze({ tiltIn: 0.13, toMag: 0.31, magOut: 0.47, magIn: 0.66, seat: 0.74, charge: 0.74 }),
  empty: Object.freeze({ tiltIn: 0.1, toMag: 0.25, magOut: 0.39, magIn: 0.54, seat: 0.6, charge: 0.84 }),
  // Revólver y armas sin plan propio (las fases de siempre)
  legacy: Object.freeze({ tiltIn: 0.12, toMag: 0.3, magOut: 0.46, magIn: 0.62, seat: 0.68, charge: 0.86 })
});

/**
 * @typedef {{ kind: 'tactical' | 'empty' | 'revolver' | 'shells' | 'legacy', durationMs: number,
 *   inserts: { at: number, rounds: number }[], shells: number, pump: boolean, startFrac: number, endFrac: number }} ReloadPlan
 * inserts: fracción de la duración en que entra cada tanda de munición. shells/startFrac/endFrac: escopeta (número de
 * cartuchos, fin de la preparación y comienzo del final).
 */

/**
 * @param {string} weaponId
 * @param {number} mag balas en el cargador al empezar
 * @param {number} need balas que se van a meter (ya limitadas por la reserva)
 * @returns {ReloadPlan}
 */
export function planReload(weaponId, mag, need) {
  const w = /** @type {any} */ (WEAPONS)[weaponId];
  const spec = RELOAD_SPECS[weaponId];
  const reloadMs = w?.reloadMs || 1500;
  const rounds = Math.max(0, need | 0);
  const base = { inserts: [{ at: 1, rounds }], shells: 0, pump: false, startFrac: 0, endFrac: 1 };
  if (!spec) return { kind: 'legacy', durationMs: reloadMs, ...base };
  if (spec.style === 'revolver') {
    return { kind: 'revolver', durationMs: reloadMs, ...base, inserts: [{ at: MAG_RELOAD_PHASES.legacy.magIn, rounds }] };
  }
  if (spec.style === 'shells') {
    const n = Math.max(1, rounds);
    const pump = mag <= 0;
    const durationMs = (spec.startMs || 0) + n * (spec.shellMs || 400) + (pump ? spec.pumpMs || 0 : spec.endMs || 0);
    const inserts = [];
    for (let i = 0; i < n; i++) inserts.push({ at: ((spec.startMs || 0) + (i + 0.62) * (spec.shellMs || 400)) / durationMs, rounds: i < rounds ? 1 : 0 });
    return {
      kind: 'shells',
      durationMs,
      inserts,
      shells: n,
      pump,
      startFrac: (spec.startMs || 0) / durationMs,
      endFrac: ((spec.startMs || 0) + n * (spec.shellMs || 400)) / durationMs
    };
  }
  const empty = mag <= 0;
  const kind = empty ? 'empty' : 'tactical';
  return { kind, durationMs: empty ? spec.emptyMs || Math.round(reloadMs * 1.25) : reloadMs, ...base, inserts: [{ at: MAG_RELOAD_PHASES[kind].magIn, rounds }] };
}
