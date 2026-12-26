// shared/map/scenarios/ship.js
// El barco del escenario «Carguero» para la física: los choques, las puertas y los vidrios del modelo horneado
// (barco.data.js, npm run barco) puestos a la altura del mar del mapa. Tiene tres alturas donde se camina: la cubierta, los
// cuatro pisos de la torre y dos pisos bajo cubierta. Nada de esto se mueve: la marcha del barco es solo dibujo.
//
// El terreno del mapa queda por debajo del piso más bajo, así que la cubierta es una caja como las demás. Quien pregunte la
// altura del suelo sin decir desde dónde recibe la cubierta (getGroundHeightAt, en shipGround).
// @ts-check

import { SHIP_BOXES, SHIP_CYLINDERS, SHIP_DECK, SHIP_DOORS, SHIP_HATCHES, SHIP_PROFILE, SHIP_STAIRS, SHIP_WINDOWS } from './barco.data.js';

/** Estilos de las hojas y de los vidrios (se dibujan en client/js/world/shipModel.js). */
export const SHIP_DOOR_STYLES = Object.freeze({ casco: 'barco_casco', torre: 'barco_torre' });
export const SHIP_GLASS_STYLE = 'barco_vidrio';
/** Pasamanos y peldaños: para la malla de los bots, cada escalera es una rampa (shipNavRamps); a 40 cm por celda la cortaban. */
const NO_NAV = Object.freeze({ noNav: true });
/** Vida de una puerta de acero (una de madera tiene 90). */
const SHIP_DOOR_HP = 140;
/** Grueso (m) de la losa de la cubierta. */
const DECK_THICK = 0.2;
/** Largo (m) de las franjas con que se arma la cubierta donde el casco se afila. */
const STRIP = 1;

const bowZ = SHIP_PROFILE[0][0];
const sternZ = SHIP_PROFILE[SHIP_PROFILE.length - 1][0];

/** Medio ancho de la cubierta a la altura z (0 fuera de la eslora). @param {number} z */
export function shipHalfWidthAt(z) {
  if (z < bowZ || z > sternZ) return 0;
  for (let i = 1; i < SHIP_PROFILE.length; i++) {
    const [z1, w1] = SHIP_PROFILE[i];
    if (z > z1) continue;
    const [z0, w0] = SHIP_PROFILE[i - 1];
    return w0 + ((w1 - w0) * (z - z0)) / (z1 - z0 || 1);
  }
  return 0;
}

/** ¿(x, z) cae en el hueco de una escotilla? */
export const inHatch = (/** @type {number} */ x, /** @type {number} */ z) => SHIP_HATCHES.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);

/**
 * Altura del suelo. Sin decir desde dónde (reaparecer, botín, bases), la cubierta. Con refY, el terreno de abajo: la cubierta
 * y los pisos son cajas (getFloorBelowY), como en las casas del valle; si aquí saliera la cubierta, su corte en las escotillas
 * frenaría a quien sube por ellas.
 * @param {(x: number, z: number) => number} terrainAt
 * @param {number} seaY
 */
export const shipGround = (terrainAt, seaY) =>
  (/** @type {number} */ x, /** @type {number} */ z, /** @type {number | undefined} */ refY) =>
    (refY === undefined && Math.abs(x) <= shipHalfWidthAt(z) + 1e-6 ? seaY + SHIP_DECK : terrainAt(x, z));

/** Losa de la cubierta: entera de costado a costado, partida alrededor de las escotillas y en franjas en la proa. */
function addDeck(/** @type {any} */ colliders, /** @type {number} */ deckY) {
  const slab = (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ z0, /** @type {number} */ z1) =>
    colliders.addBox(x0, x1, deckY - DECK_THICK, deckY, z0, z1, true, 'ship_floor', null);
  // Donde la manga ya es la completa; antes, franjas
  const fullFrom = -38;
  for (let z = bowZ; z < fullFrom; z += STRIP) {
    const w = Math.max(shipHalfWidthAt(z), shipHalfWidthAt(Math.min(fullFrom, z + STRIP)));
    const hole = SHIP_HATCHES.find((h) => z < h[3] && z + STRIP > h[1]);
    if (!hole) slab(-w, w, z, z + STRIP);
    else {
      slab(-w, hole[0], z, z + STRIP);
      slab(hole[2], w, z, z + STRIP);
      if (z < hole[1]) slab(hole[0], hole[2], z, hole[1]);
    }
  }
  const w = shipHalfWidthAt(0);
  let z = fullFrom;
  for (const [x0, z0, x1, z1] of SHIP_HATCHES) {
    if (z1 <= fullFrom) continue;
    if (z0 > z) slab(-w, w, z, z0);
    const from = Math.max(z, z0);
    slab(-w, x0, from, z1);
    slab(x1, w, from, z1);
    z = z1;
  }
  slab(-w, w, z, sternZ);
}

/**
 * Pone el barco en el índice de choques.
 * @param {{ colliders: any }} idx
 * @param {number} seaY
 * @returns {{ doors: any[], windows: any[] }} para map.doors y map.windows
 */
export function addShip({ colliders }, seaY) {
  const deckY = seaY + SHIP_DECK;
  addDeck(colliders, deckY);
  for (const [x0, y0, z0, x1, y1, z1, kind] of SHIP_BOXES) {
    const floor = kind === 0;
    const wall = kind === 1;
    const rail = kind === 2;
    // Un mueble angosto (una pata, un tubo) no se pisa; uno ancho, sí
    const top = floor || (!wall && !rail && Math.min(x1 - x0, z1 - z0) >= 0.3);
    // En el minimapa, las paredes de la torre al nivel de la cubierta
    const minimap = wall && y0 < SHIP_DECK + 0.1 && y1 > SHIP_DECK + 1;
    colliders.addBox(
      x0, x1, y0 + seaY, y1 + seaY, z0, z1, top, floor ? 'ship_floor' : wall ? 'ship_wall' : rail ? 'railing' : 'ship_prop', minimap ? { minimap } : (rail && y1 - y0 > 0.15) || (floor && y1 - y0 < 0.06 && Math.min(x1 - x0, z1 - z0) < 0.45) ? NO_NAV : null, !floor
    );
  }
  for (const [x, z, r, y0, y1] of SHIP_CYLINDERS) colliders.addCylinder(x, z, r, y0 + seaY, y1 + seaY, 'ship_prop');

  const doors = SHIP_DOORS.map(([x, y, z, axis, dir, width, height, type], i) => {
    const id = `door_${i + 1}`;
    const cx = axis === 'z' ? x + (dir * width) / 2 : x;
    const cz = axis === 'x' ? z + (dir * width) / 2 : z;
    const span = width / 2 - 0.02;
    const thin = 0.06;
    const [hx, hz] = axis === 'z' ? [span, thin] : [thin, span];
    const py = y + seaY;
    const collider = colliders.addBox(cx - hx, cx + hx, py, py + height, cz - hz, cz + hz, false, 'door', { doorId: id });
    // Abre alejándose del eje del barco (a los cuartos) o, en las de través, hacia popa
    const out = axis === 'x' ? Math.sign(x) || 1 : 1;
    return {
      id, x: cx, y: py, z: cz, axis, width, height, depth: 0.22,
      outwardSign: out,
      hingeMax: dir < 0,
      swingSign: axis === 'x' ? dir * out : -dir * out,
      // El pivote y el tamaño de la hoja son los del modelo: sin voltearla según la cara de afuera
      exactHinge: true,
      style: SHIP_DOOR_STYLES[/** @type {'casco' | 'torre'} */ (type)],
      isBalcony: false, isOpen: false, hp: SHIP_DOOR_HP, maxHp: SHIP_DOOR_HP, destroyed: false, collider
    };
  });

  const windows = SHIP_WINDOWS.map(([x0, y0, z0, x1, y1, z1], i) => {
    const id = `win_${i + 1}`;
    const axis = x1 - x0 > z1 - z0 ? 'z' : 'x';
    const t = 0.03;
    const collider = colliders.addBox(
      x0 - (axis === 'x' ? t : 0), x1 + (axis === 'x' ? t : 0), y0 + seaY, y1 + seaY, z0 - (axis === 'z' ? t : 0), z1 + (axis === 'z' ? t : 0), false, 'window', { windowId: id }
    );
    return {
      id, x: (x0 + x1) / 2, y: y0 + seaY, z: (z0 + z1) / 2, axis, width: Math.max(x1 - x0, z1 - z0), height: y1 - y0, depth: 0.04,
      style: SHIP_GLASS_STYLE, broken: false, collider
    };
  });
  return { doors, windows };
}

/**
 * Escaleras como rampas, solo para la malla de los bots (rust/cocora-bots/src/geometria.rs): cada una, sus cuatro esquinas.
 * @param {number} seaY
 * @returns {number[][][]}
 */
export function shipNavRamps(seaY) {
  return SHIP_STAIRS.map(([x0, z0, y0, x1, z1, y1, half]) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    const rise = (y1 - y0) / len;
    // Un peldaño más por cada punta: del piso de abajo al de arriba
    const ext = 0.35;
    const w = half + 0.12;
    const end = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ y, /** @type {number} */ s) =>
      [-1, 1].map((k) => [x + ux * ext * s - uz * w * k, seaY + y + rise * ext * s * (s < 0 ? 1 : 0), z + uz * ext * s + ux * w * k]);
    const [a, b] = end(x0, z0, y0, -1);
    const [c, d] = end(x1, z1, y1, 1);
    return [a, b, d, c];
  });
}
