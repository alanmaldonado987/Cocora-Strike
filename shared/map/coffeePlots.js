// shared/map/coffeePlots.js
// Parcelas de café del Valle del Cocora: un rectángulo con hileras por cada zona de COFFEE_TERRACE_ZONES. El cliente
// dibuja ahí los surcos y las matas (client/js/world/coffeePlots.js) y el reparto de naturaleza no deja nada más
// adentro (shared/map/props.js): un árbol en medio del cultivo se ve mal y corta las hileras.
// @ts-check

import { dcos, dsin } from '../detMath.js';
import { COFFEE_TERRACE_ZONES } from './pois.data.js';

/** Distancia entre hileras (m). */
export const COFFEE_ROW_STEP = 2.92;
/** Media parcela a lo largo de las hileras (m). */
export const COFFEE_HALF_ALONG = 21;
/** Media parcela de lado a lado (m): 5 hileras a cada lado del centro. */
export const COFFEE_HALF_ACROSS = COFFEE_ROW_STEP * 5.5;

export const COFFEE_PLOTS = Object.freeze(COFFEE_TERRACE_ZONES.map((z, i) => {
  const ang = i === 1 ? -0.82 : 0.71;
  // (nx, nz): de una hilera a la otra. A lo largo: (-nz, nx)
  return Object.freeze({ x: z.x, z: z.z, r: z.r, nx: dcos(ang), nz: dsin(ang), halfAlong: COFFEE_HALF_ALONG, halfAcross: COFFEE_HALF_ACROSS });
}));

/**
 * Parcela que contiene el punto (con `margin` metros de más), o null.
 * @param {number} x
 * @param {number} z
 * @param {number} [margin]
 */
export function coffeePlotAt(x, z, margin = 0) {
  for (const p of COFFEE_PLOTS) {
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx * p.nx + dz * p.nz) <= p.halfAcross + margin && Math.abs(-dx * p.nz + dz * p.nx) <= p.halfAlong + margin) return p;
  }
  return null;
}
