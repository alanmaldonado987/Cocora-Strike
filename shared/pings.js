// shared/pings.js
// Marcas (ping) con la rueda del ratón o L: un punto fijo del mundo que ven tú y tus compañeros.
//   - 'go':    una pulsación: marca azul («aquí»);
//   - 'enemy': dos pulsaciones seguidas (en PING_DOUBLE_MS): marca roja («hay enemigo aquí»). Es un punto fijo: no
//              sigue a nadie (seguir al enemigo daba demasiada ventaja);
//   - 'clear': quitar la marca propia (pulsar con la mira sobre ella).
// Cada jugador tiene UNA marca a la vez: la nueva reemplaza a la anterior, y se va sola en PING_TTL_MS.
// Sin three: lo usan el servidor (validación y reenvío, rust/cocora-sala/src/acciones.rs) y el cliente (ui/pingMarkers.js).

import { stripInvisible } from './text.js';

/** Cuánto dura una marca (ms) si nadie la quita antes. */
export const PING_TTL_MS = 5000;

export const PING_KINDS = Object.freeze({
  go: Object.freeze({ label: 'Aquí', color: '#3b82f6', icon: 'map-pin', ttlMs: PING_TTL_MS }),
  enemy: Object.freeze({ label: 'Enemigo', color: '#ef4444', icon: 'triangle-alert', ttlMs: PING_TTL_MS })
});

/** Quitar la marca propia (no se dibuja: solo viaja). */
export const PING_CLEAR = 'clear';

/** Marcas vivas de un mismo jugador como mucho: la nueva reemplaza a la anterior. */
export const PING_MAX_PER_PLAYER = 1;
/** Segunda pulsación dentro de este margen (ms): la marca azul recién puesta pasa a roja (enemigo). */
export const PING_DOUBLE_MS = 350;
/** Pulsar con la mira a menos de este ángulo (rad, unos 2,5°) de la marca propia la quita. */
export const PING_REMOVE_AIM_RAD = 0.045;
/** Largo máximo del nombre que acompaña la marca (de clientes anteriores; hoy no se usa). */
export const PING_LABEL_MAX = 40;

/**
 * Datos de una marca pedida por el cliente, saneados (null si no valen).
 * @param {any} p
 */
export function sanitizePing(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  if (p.kind === PING_CLEAR) return { kind: PING_CLEAR, x: 0, y: 0, z: 0 };
  if (typeof p.kind !== 'string' || !Object.hasOwn(PING_KINDS, p.kind)) return null;
  const { x, y, z } = p;
  if (![x, y, z].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 10000)) return null;
  const out = { kind: p.kind, x, y, z };
  if (typeof p.label === 'string' && p.label.length > 0) {
    // Sin caracteres de control ni invisibles: con ellos una etiqueta podía verse vacía o dar vuelta el texto que la
    // sigue en el HUD de los demás (shared/text.js)
    out.label = stripInvisible(p.label).slice(0, PING_LABEL_MAX);
  }
  return out;
}

/**
 * Qué hace una pulsación de marcar (lógica pura del cliente, ver main.js onPingRequest):
 *   - 'enemy': la anterior fue hace menos de PING_DOUBLE_MS (la azul recién puesta pasa a roja, en el mismo punto);
 *   - 'clear': la mira está sobre la marca propia;
 *   - 'go':    una marca nueva donde apunta.
 * @param {number} now ms
 * @param {{ t: number, kind: string } | null} last última marca puesta por este jugador (hora y tipo)
 * @param {boolean} aimingAtOwn la mira está sobre la marca propia viva
 * @returns {'go' | 'enemy' | 'clear'}
 */
export function pingPressAction(now, last, aimingAtOwn) {
  if (last && last.kind === 'go' && now - last.t >= 0 && now - last.t <= PING_DOUBLE_MS) return 'enemy';
  if (aimingAtOwn) return 'clear';
  return 'go';
}
