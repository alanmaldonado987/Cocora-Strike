// shared/map/scenarios/cargueroStacks.js
// Distribución de los contenedores del Carguero: cuatro bahías por banda (las pintadas en la cubierta del barco), cada una
// un bloque de tres filas pegadas, mezclando contenedores a lo largo y de través. Entre bloques quedan el pasillo del
// centro, los de los costados y los de través, donde están las grúas y las escotillas.
//
// Cada pila de 3 tiene pegada una de 2, y esa una de 1 que da a un pasillo: se sube de piso en piso (test/contenedores.test.js).
// @ts-check

import { dsin } from '../../detMath.js';

/** Separación (m) entre contenedores pegados. */
const GAP = 0.05;
const W = 2.44;
const L = 6.07;
/** Orilla del bloque junto al pasillo del centro (m desde el eje del barco). */
const INNER_X = 2.18;
const COL = (/** @type {number} */ c) => INNER_X + W / 2 + c * (W + GAP);

/**
 * Filas de cada bloque, de proa a popa. La letra dice cómo van; después, la altura de cada pila de dentro hacia fuera:
 * L cuatro a lo largo; I uno a lo largo junto al centro y dos de través por fuera; O dos de través junto al centro y uno a
 * lo largo por fuera. 1, 2 y 3 son pilas cerradas; a, b y c, de 1, 2 y 3 con el de abajo abierto; 0, un hueco.
 */
export const CARGO_BAYS = Object.freeze([
  { z: -27, port: ['I33a', 'O2c1', 'L2123'], stbd: ['L2312', 'L1233', 'O2c1'] },
  { z: -5, port: ['L32a0', 'L1323', 'I21c'], stbd: ['O1b3', 'L3232', 'I213'] },
  { z: 17, port: ['Oa23', 'L3231', 'L0c21'], stbd: ['L3232', 'I2a3', 'O321'] },
  { z: 39, port: ['L3b31', 'O1c2', 'I312'], stbd: ['Ib23', 'L1331', 'L3212'] }
]);

/** @typedef {{ x: number, z: number, yaw: number, height: number, open: boolean, edge: boolean }} StackSpot */

/** Las pilas con su sitio. @returns {StackSpot[]} */
export function cargoStacks() {
  /** @type {StackSpot[]} */
  const out = [];
  for (const bay of CARGO_BAYS) {
    for (const [rows, side] of /** @type {[readonly string[], number][]} */ ([[bay.port, -1], [bay.stbd, 1]])) {
      const depth = rows.length * L + (rows.length - 1) * GAP;
      rows.forEach((row, r) => {
        const z = bay.z - depth / 2 + L / 2 + r * (L + GAP);
        const first = r === 0;
        const last = r === rows.length - 1;
        const add = (/** @type {number} */ i, /** @type {number} */ x, /** @type {number} */ pz, /** @type {number} */ yaw, /** @type {boolean} */ edge) => {
          const ch = row[i + 1];
          const open = ch >= 'a';
          const height = open ? ch.charCodeAt(0) - 96 : Number(ch);
          if (height) out.push({ x: side * x, z: pz, yaw, height, open, edge });
        };
        // A lo largo: las puertas dan al pasillo de través de su lado
        const along = first ? Math.PI : 0;
        const ends = first || last;
        // De través: dos filas arrimadas a la fila de al lado (en las puntas del bloque, la entrada que sobra da al pasillo)
        const z1 = first ? z + L / 2 - W / 2 : z - L / 2 + W / 2;
        const z2 = first ? z1 - W - GAP : z1 + W + GAP;
        if (row[0] === 'L') for (let c = 0; c < 4; c++) add(c, COL(c), z, along, ends || c === 0 || c === 3);
        else if (row[0] === 'I') {
          add(0, COL(0), z, along, true);
          const x = INNER_X + W + GAP + L / 2;
          add(1, x, z1, (side * Math.PI) / 2, true);
          add(2, x, z2, (side * Math.PI) / 2, true);
        } else {
          const x = COL(3) - W / 2 - GAP - L / 2;
          add(0, x, z1, (-side * Math.PI) / 2, true);
          add(1, x, z2, (-side * Math.PI) / 2, true);
          add(2, COL(3), z, along, true);
        }
      });
    }
  }
  return out;
}

/** Media huella de una pila (m) en X y en Z. @param {{ yaw: number }} s */
export const stackHalf = (s) => (Math.abs(dsin(s.yaw)) > 0.5 ? [L / 2, W / 2] : [W / 2, L / 2]);

/** ¿Están pegadas, con al menos 1 m de cara en común? @param {StackSpot} a @param {StackSpot} b */
export function stacksTouch(a, b) {
  const [ax, az] = stackHalf(a);
  const [bx, bz] = stackHalf(b);
  const gx = Math.abs(a.x - b.x) - ax - bx;
  const gz = Math.abs(a.z - b.z) - az - bz;
  return (gx < 0.12 && gz < -1) || (gz < 0.12 && gx < -1);
}
