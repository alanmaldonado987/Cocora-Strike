// tools/rust/huellaSim.mjs
// Huella del estado del jugador y de los eventos de un paso de stepPlayer (shared/physics/playerController.js), igual a
// la de rust/cocora-sim (EstadoJugador::valor, Eventos::valor). Fase 1e-1 de la migración (docs/MIGRACION_RUST.md).
//
// Se escriben las claves de una lista fija: una que falte (las que JS crea a medio camino, como
// parachuteToggleCooldown) no aparece, igual que una `undefined` en huellaValle.mjs. Una clave del estado que no está
// en la lista hace fallar la huella: hay que agregarla aquí y en Rust.

import { createPlayerKinematicState, createStepEvents } from '../../shared/physics/playerController.js';
import { huella, shaLineas } from './huellaValle.mjs';

/** Claves del estado: las de createPlayerKinematicState, las que crea stepPlayer y las que pone el servidor. */
export const CAMPOS_ESTADO = Object.freeze([
  ...Object.keys(createPlayerKinematicState()),
  // creadas por stepPlayer la primera vez que las necesita
  'prevParachuteHeld',
  'parachuteToggleCooldown',
  'swimClimbT',
  // puestas por el servidor (abatido y escudo)
  'downed',
  'shield'
]);

/**
 * Claves de los eventos, sin `vehicle` (los vehículos son de la fase 1e-2): las de createStepEvents y las que stepPlayer
 * crea a medio camino. Estas últimas no las borra resetStepEvents: una vez puestas, quedan en true.
 */
export const CAMPOS_EVENTOS = Object.freeze([
  ...Object.keys(createStepEvents()).filter((k) => k !== 'vehicle'),
  'diveStarted',
  'diveLanded',
  'climbedOutOfWater'
]);
const EVENTOS = new Set([...CAMPOS_EVENTOS, 'vehicle']);

const ESTADO = new Set(CAMPOS_ESTADO);
/** Claves del estado que la 1e-1 no compara (la rueda es de la 1e-2). */
const SIN_COMPARAR = new Set(['ridingAttraction']);

/** @param {Record<string, any>} state */
export function valorEstado(state) {
  for (const k of Object.keys(state)) {
    if (!ESTADO.has(k) && !SIN_COMPARAR.has(k)) throw new Error(`clave nueva del estado: ${k} (agrégala en CAMPOS_ESTADO y en Rust)`);
  }
  /** @type {Record<string, any>} */
  const o = {};
  for (const k of CAMPOS_ESTADO) o[k] = state[k];
  return o;
}

/** @param {Record<string, any>} ev */
export function valorEventos(ev) {
  for (const k of Object.keys(ev)) {
    if (!EVENTOS.has(k)) throw new Error(`clave nueva de los eventos: ${k} (agrégala en CAMPOS_EVENTOS y en Rust)`);
  }
  /** @type {Record<string, any>} */
  const o = {};
  for (const k of CAMPOS_EVENTOS) o[k] = ev[k];
  return o;
}

/** Hojas de la huella de un paso: el estado bajo `e` y los eventos bajo `v`. */
export function hojasPaso(state, ev) {
  return [...huella(valorEstado(state), 'e'), ...huella(valorEventos(ev), 'v')];
}

/** Los primeros 16 hex del SHA de un paso. */
export function sha16(state, ev) {
  return shaLineas(hojasPaso(state, ev)).slice(0, 16);
}
