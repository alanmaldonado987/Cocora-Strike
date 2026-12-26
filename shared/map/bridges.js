// shared/map/bridges.js
// Puentes sobre el río Quindío: los modelos de "Modelos 3D/Elementos 3D/Puentes" (npm run puentes ->
// shared/map/puentes3d.data.js) en los cruces de BRIDGE_CROSSINGS. Cada cruce tiene un modo:
// - 'terraplen': el río conserva su ancho y desde cada orilla se levanta un terraplén de tierra hasta el nivel del
//   tablero; el puente cruza el hueco que queda.
// - 'angosto': el cauce (agua y lecho) se estrecha en ese tramo para que el puente calce justo de orilla a orilla.
// En los dos, la tierra donde empieza el tablero queda a la misma altura que él (sin escalón ni rampa).
// Sin dependencias del resto del mapa: shared/math.js lo usa para angostar el cauce.
// @ts-check

import { PUENTES_3D } from './puentes3d.data.js';

/** Cruces del río con puente (z) y cómo se apoya el puente en cada uno. */
export const BRIDGE_CROSSINGS = Object.freeze([
  Object.freeze({ z: -64, mode: 'terraplen' }),
  Object.freeze({ z: 56, mode: 'angosto' })
]);

/** Claves de los puentes horneados, en orden fijo: se reparten en rueda entre los cruces. */
const KEYS = Object.keys(PUENTES_3D).sort();

/**
 * Puente que va en el cruce i (o null si no hay puentes horneados).
 * @param {number} i
 * @returns {{ key: string, spec: { dims: number[], deck: { half: number, endY: number, width: number, step: number, profile: number[] } } } | null}
 */
export function bridgeForCrossing(i) {
  if (!KEYS.length) return null;
  const key = KEYS[i % KEYS.length];
  return { key, spec: /** @type {any} */ (PUENTES_3D)[key] };
}

/** Margen (m) que el tablero se apoya sobre tierra en cada extremo. */
export const BRIDGE_LAND_OVERLAP = 1.2;

/** Tramos donde el río se angosta: { z, halfWidth (semiancho del agua), reach (m a cada lado de z) }. */
export const RIVER_PINCHES = Object.freeze(
  BRIDGE_CROSSINGS.map((c, i) => ({ c, b: bridgeForCrossing(i) }))
    .filter(({ c, b }) => c.mode === 'angosto' && b)
    .map(({ c, b }) => Object.freeze({ z: c.z, halfWidth: Math.max(2.5, /** @type {any} */ (b).spec.deck.half - BRIDGE_LAND_OVERLAP), reach: 24 }))
);

/**
 * Semiancho del agua en z con los angostamientos de los puentes aplicados (transición suave en `reach` m).
 * @param {number} wz
 * @param {number} halfWidth semiancho natural
 */
export function pinchRiverHalfWidth(wz, halfWidth) {
  let hw = halfWidth;
  for (const p of RIVER_PINCHES) {
    const d = Math.abs(wz - p.z);
    if (d >= p.reach || p.halfWidth >= hw) continue;
    // Plano en los 5 m del cruce y suave hasta `reach`
    const t = Math.max(0, Math.min(1, (d - 5) / (p.reach - 5)));
    const w = 1 - t * t * (3 - 2 * t);
    hw = hw + (p.halfWidth - hw) * w;
  }
  return hw;
}

/** Tramos en que se divide cada puente a lo largo (X) para destruirlo por partes (rust/cocora-sala/src/puentes.rs). */
export const BRIDGE_SECTIONS = 4;
/** Vida de cada tramo: unos 3 cohetes o granadas; la BT-500 del Halcón tumba el puente entero. */
export const BRIDGE_SECTION_HP = 320;

/**
 * Tramo (0..BRIDGE_SECTIONS-1) de un puente centrado en `cx` y de largo `len` (a lo largo de X) que contiene `x`.
 * @param {number} cx @param {number} len @param {number} x
 */
export function bridgeSectionOfX(cx, len, x) {
  const k = Math.floor(((x - (cx - len / 2)) / len) * BRIDGE_SECTIONS);
  return Math.max(0, Math.min(BRIDGE_SECTIONS - 1, k));
}

/** Bordes en X de los tramos: BRIDGE_SECTIONS + 1 valores. */
export function bridgeSectionCuts(cx, len) {
  const out = [];
  for (let k = 0; k <= BRIDGE_SECTIONS; k++) out.push(cx - len / 2 + (len * k) / BRIDGE_SECTIONS);
  return out;
}

/**
 * Tira (broken = true) o repone un tramo de un puente del mapa: sus cajas de colisión, su parte de la malla de las
 * balas (map.bridgeRapier) y su piso (evaluateBridgeHeight mira br.broken). Lo usan el servidor y el cliente.
 * @param {any} map @param {number} bi índice en map.bridges @param {number} k tramo @param {boolean} broken
 */
export function setBridgeSectionBroken(map, bi, k, broken) {
  const br = map.bridges?.[bi];
  if (!br) return;
  br.broken ??= new Array(BRIDGE_SECTIONS).fill(false);
  br.broken[k] = broken;
  for (const c of map.colliders.allColliders) {
    if (c.meta?.bridge === bi && c.meta.section === k) c.enabled = !broken;
  }
  const rapier = map.bridgeRapier?.get(bi);
  if (rapier?.[k]) rapier[k].enabled = !broken;
}

/** Todos los puentes enteros otra vez (al empezar una partida). */
export function resetBridgeDamage(map) {
  for (let bi = 0; bi < (map.bridges?.length || 0); bi++) {
    for (let k = 0; k < BRIDGE_SECTIONS; k++) setBridgeSectionBroken(map, bi, k, false);
  }
}
