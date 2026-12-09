// client/js/player/packCasing.js
// Vainas sincronizadas con los packs animados de primera persona (lógica pura, sin THREE): en qué momento del disparo o
// de la recarga sale la vaina según el clip del pack que suena, para que caiga cuando el arma la expulsa en pantalla.
// Los instantes se midieron en los GLB (client/assets/models/fp/) moviendo el clip y siguiendo la corredera, el cerrojo,
// la vaina o el extractor en el espacio del arma (tools/fp_harness.html, evalShot).

import { packFireSpeed } from './fpPackState.js';

export { packFireSpeed };

/**
 * Instante (s del clip, a velocidad 1) en que sale la vaina, por ranura:
 *  - shotgun: el guardamanos llega atrás (se mueve entre 0.433 y 0.499 s del clip `fire`).
 *  - sniper: el cerrojo llega atrás (entre 1.0 y 1.1 s del clip `fire`).
 *  - pistol: el clip `fire` ya anima su propia vaina (sale por la ventana entre 0.13 y 0.23 s y desaparece); la del
 *    mundo sale al acabar esa, como su continuación, en lugar de dos vainas a la vez.
 *  - revolver: el extractor empuja los casquillos entre 0.54 y 0.75 s del clip `reload_open` (cae a mitad de recorrido).
 */
export const PACK_EJECT = Object.freeze({
  shotgun: Object.freeze({ clip: 'fire', at: 0.49 }),
  sniper: Object.freeze({ clip: 'fire', at: 1.08 }),
  pistol: Object.freeze({ clip: 'fire', at: 0.23 }),
  revolver: Object.freeze({ clip: 'reload_open', at: 0.62 })
});

/** Demora especial: el pack no reprodujo el disparo (aún sacando el arma), así que no expulsa vaina. */
export const PACK_NO_CASING = -1;

/**
 * Demora (s) de la vaina de un disparo con el pack de la ranura, o null si no hay instante medido (la de siempre).
 * @param {string} slot
 * @param {Record<string, number> | null | undefined} clips duraciones (s) de los clips del pack
 * @param {number} cycleSec el clip `fire` trae el cerrojo o el bombeo y acaba en este tiempo (0 si no: velocidad 1)
 * @param {boolean} [played] el clip `fire` arrancó con este disparo (fpPackState.packFire); si no, PACK_NO_CASING
 * @returns {number | null}
 */
export function packCasingDelay(slot, clips, cycleSec, played = true) {
  const e = PACK_EJECT[slot];
  if (!e || e.clip !== 'fire' || !clips || !((clips.fire || 0) > 0)) return null;
  if (!played) return PACK_NO_CASING;
  return Math.min(e.at, clips.fire) / packFireSpeed(clips, cycleSec);
}

/**
 * Progreso de la recarga (0..1) en que caen los casquillos (revólver): el instante del extractor dentro de la fase del
 * clip que los expulsa; null si la recarga no va por fases o la ranura no tiene ese instante.
 * @param {string} slot
 * @param {{ clip: string, from: number, to: number, t0?: number, t1?: number }[] | null | undefined} phases fases de la
 *   recarga (fpPackState; [t0, t1] = tramo del clip que suena en la fase, por defecto el clip entero)
 * @param {Record<string, number> | null | undefined} clips
 * @returns {number | null}
 */
export function packCasingDropProgress(slot, phases, clips) {
  const e = PACK_EJECT[slot];
  if (!e || e.clip === 'fire' || !phases || !clips) return null;
  const dur = clips[e.clip] || 0;
  // El tramo del clip que contiene el instante del extractor (el clip puede sonar en varios tramos, sin sus esperas)
  const ph = phases.find((p) => p.clip === e.clip && e.at >= (p.t0 ?? 0) && e.at <= (p.t1 ?? dur)) || phases.find((p) => p.clip === e.clip);
  if (!ph || !(dur > 0)) return null;
  const t0 = ph.t0 ?? 0;
  const t1 = ph.t1 ?? dur;
  return ph.from + (ph.to - ph.from) * Math.min(1, Math.max(0, (e.at - t0) / Math.max(1e-6, t1 - t0)));
}
