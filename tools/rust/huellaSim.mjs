// tools/rust/huellaSim.mjs
// Huella del estado del jugador y de los eventos de un paso de stepPlayer (shared/physics/playerController.js), igual a
// la de rust/cocora-sim (EstadoJugador::valor, Eventos::valor), y la del vehículo (EstadoVehiculo::valor). Fases 1e-1 y
// 1e-2 de la migración (docs/MIGRACION_RUST.md).
//
// Se escriben las claves de una lista fija: una que falte (las que JS crea a medio camino, como
// parachuteToggleCooldown) no aparece, igual que una `undefined` en huellaValle.mjs. Una clave del estado que no está
// en la lista hace fallar la huella: hay que agregarla aquí y en Rust.

import { createPlayerKinematicState, createStepEvents } from '../../shared/physics/playerController.js';
import { createVehicleState } from '../../shared/physics/vehicleController.js';
import { huella, shaLineas } from './huellaValle.mjs';

/** Claves del estado: las de createPlayerKinematicState, las que crea stepPlayer y las que pone el servidor. */
export const CAMPOS_ESTADO = Object.freeze([
  ...Object.keys(createPlayerKinematicState()),
  // creadas por stepPlayer la primera vez que las necesita
  'prevParachuteHeld',
  'parachuteToggleCooldown',
  'swimClimbT',
  // puestas por el servidor (abatido, escudo y la Luna del Río)
  'downed',
  'shield',
  'ridingAttraction'
]);

/**
 * Claves de los eventos: las de createStepEvents (con `vehicle`, los del vehículo que conduce) y las que stepPlayer
 * crea a medio camino. Estas últimas no las borra resetStepEvents: una vez puestas, quedan en true.
 */
export const CAMPOS_EVENTOS = Object.freeze([
  ...Object.keys(createStepEvents()),
  'diveStarted',
  'diveLanded',
  'climbedOutOfWater'
]);
const EVENTOS = new Set(CAMPOS_EVENTOS);

const ESTADO = new Set(CAMPOS_ESTADO);

/**
 * Claves del vehículo: las de createVehicleState y las que pone el servidor y lee vault.js (`id`, `destroyedAt` y
 * `burnt`).
 */
export const CAMPOS_VEHICULO = Object.freeze([...Object.keys(createVehicleState('moto', 0, 0, 0, 0)), 'id', 'destroyedAt', 'burnt']);
const VEHICULO = new Set(CAMPOS_VEHICULO);

/** @param {Record<string, any>} veh */
export function valorVehiculo(veh) {
  for (const k of Object.keys(veh)) {
    if (!VEHICULO.has(k)) throw new Error(`clave nueva del vehículo: ${k} (agrégala en CAMPOS_VEHICULO y en Rust)`);
  }
  /** @type {Record<string, any>} */
  const o = {};
  for (const k of CAMPOS_VEHICULO) o[k] = veh[k];
  return o;
}

/** @param {Record<string, any>} state */
export function valorEstado(state) {
  for (const k of Object.keys(state)) {
    if (!ESTADO.has(k)) throw new Error(`clave nueva del estado: ${k} (agrégala en CAMPOS_ESTADO y en Rust)`);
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

/** Hojas de un paso de stepVehicle: el vehículo bajo `c` y sus eventos bajo `w`. */
export function hojasVehiculo(veh, ev) {
  return [...huella(valorVehiculo(veh), 'c'), ...huella(ev, 'w')];
}

/** Los primeros 16 hex del SHA de un paso. */
export function sha16(state, ev) {
  return shaLineas(hojasPaso(state, ev)).slice(0, 16);
}
