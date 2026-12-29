// shared/map/salentoTown.js
// El pueblo de Salento: una calle empedrada que sale de la plaza hacia el este, con una fila de casas a cada lado, de
// frente a la calle. Va al este porque es la única franja casi plana junto a la plaza (por el oeste y el norte el
// terreno cae hasta 10 m hacia el río) y porque por ahí ya salía el sendero al Caserío La Quebrada, que ahora arranca
// al final de la calle (terrain.js).
//
// Quién usa esto: buildings.js nivela, empiedra y reserva el terreno del pueblo a la altura de la plaza;
// destructibleHouses.js levanta las casas en sus lotes; terrain.js mueve el arranque del sendero. Las casas solo giran
// por cuartos de vuelta, así que la calle corre a lo largo del eje x del mapa.
// @ts-check
import { CASAS_3D } from './casas3d.data.js';

/**
 * Medidas del pueblo, en metros desde el centro de la plaza (el árbol de Navidad). `north` y `south`: las casas de
 * cada fila, de la plaza hacia afuera (claves de casas3d.data.js; una que no exista se salta; 'callejon' deja un
 * callejón entre dos edificios de pueblo, que si no van pegados).
 */
export const SALENTO_TOWN = Object.freeze({
  /** Eje de la calle (z) y media anchura de la calzada. */
  streetZ: 12,
  streetHalf: 5,
  /** Del borde de la calzada a la fachada. */
  setback: 2,
  /** Donde empieza la primera casa: fuera de las ramas y raíces del árbol (43 m). */
  x0: 47,
  /** Entre casa y casa (un callejón). */
  gap: 4,
  /** Entre dos edificios de pueblo seguidos: pared con pared, como en una cuadra. */
  joint: 0.1,
  /** Terreno nivelado alrededor del pueblo, más allá de las casas. */
  margin: 3,
  north: Object.freeze(['casa_pueblo_terraza', 'bar_pueblo', 'callejon', 'escuela_pueblo', 'finca_destructible_v2']),
  south: Object.freeze(['centro_medico_pueblo', 'casa_pueblo_terraza', 'callejon', 'finca_modular_v1', 'choza_destructible'])
});

/**
 * Edificios de pueblo (carpetas pueblo-… de las casas 3D): traen su propio andén al frente, así que van sin retiro
 * (el andén llega al borde de la calzada) y pegados al vecino si también es de pueblo, salvo que entre los dos haya
 * un 'callejon' en la fila. Las fincas conservan su retiro y su callejón a cada lado.
 */
export const TOWN_BUILDINGS = Object.freeze(new Set(['casa_pueblo_terraza', 'bar_pueblo', 'centro_medico_pueblo', 'escuela_pueblo']));
const ALLEY = 'callejon';

/** @param {string} key @returns {[number, number]} ancho (a lo largo de la calle) y fondo de una casa, o [0, 0] */
function sizeOf(key) {
  const c = /** @type {Record<string, { dims: number[] }>} */ (CASAS_3D)[key];
  return c ? [c.dims[0], c.dims[2]] : [0, 0];
}

/**
 * Lotes del pueblo: dónde va cada casa y hacia dónde mira. El frente de una casa es su +z local: la fila del norte no
 * gira (mira al sur, a la calle) y la del sur va a media vuelta.
 * @param {{ x: number, z: number }} salento centro de la plaza
 * @returns {Array<{ key: string, x: number, z: number, rotY: number, row: 'north' | 'south' }>}
 */
export function salentoTownLots(salento) {
  const T = SALENTO_TOWN;
  const out = [];
  for (const row of /** @type {const} */ (['north', 'south'])) {
    for (const lot of rowLots(row)) {
      const front = T.streetHalf + lot.setback;
      out.push({
        key: lot.key,
        x: salento.x + lot.start + lot.w / 2,
        z: salento.z + T.streetZ + (row === 'north' ? -(front + lot.d / 2) : front + lot.d / 2),
        rotY: row === 'north' ? 0 : Math.PI,
        row
      });
    }
  }
  return out;
}

/**
 * Andén de las fincas de la calle (los edificios de pueblo traen el suyo en el modelo): una losa del borde de la
 * calzada hacia la casa, del ancho del lote y con las medidas del andén de los edificios de pueblo (18 cm de alto y
 * una hilada de remate de 10 cm hacia la calle), para que la línea de andenes siga de un lote al otro.
 *
 * La finca no llega al borde de su lote (el alero sobresale y la base queda más atrás), así que la losa sigue por
 * debajo del alero hasta lo primero firme que encuentra: la base o las gradas de la entrada. Si lo firme queda a más
 * de `maxReach`, lo que hay es un antejardín y la losa se queda en el retiro. Choca en destructibleHouses.js (que es
 * quien conoce las casas) y la dibuja client/js/world/townSidewalks.js.
 */
export const SALENTO_SIDEWALK = Object.freeze({
  height: 0.18,
  curb: 0.1,
  /** Tramos en que se mide hasta dónde llega la losa, a lo ancho del lote. */
  column: 0.5,
  maxReach: 1.25,
  /** Lo que la losa se mete (solo dibujada) en una base más alta que ella, para que no quede rendija. */
  tuck: 0.3
});

/**
 * @typedef {{ x0: number, x1: number, depth: number, tuck: number }} SidewalkPart tramo de losa: de la calzada a
 *   `depth` metros hacia la casa; `tuck` es lo que se dibuja de más por dentro de la base de la casa
 * @typedef {{ key: string, row: 'north' | 'south', x0: number, x1: number, curbZ: number, dir: 1 | -1, parts: SidewalkPart[] }} Sidewalk
 *   `curbZ`: borde que da a la calzada; `dir`: hacia dónde queda la casa en z
 */

/**
 * Andenes de las fincas de la calle, uno por finca.
 * @param {{ x: number, z: number }} salento centro de la plaza
 * @param {(x: number, z: number) => number} [solidTopAt] alto sobre la calle de lo firme que hay en (x, z), o 0;
 *   sin él la losa ocupa solo el retiro
 * @returns {Sidewalk[]}
 */
export function salentoTownSidewalks(salento, solidTopAt) {
  const T = SALENTO_TOWN;
  const K = SALENTO_SIDEWALK;
  const r3 = (/** @type {number} */ v) => Number(v.toFixed(3));
  /** @type {Sidewalk[]} */
  const out = [];
  for (const row of /** @type {const} */ (['north', 'south'])) {
    for (const lot of rowLots(row)) {
      if (lot.setback <= 0) continue;
      const dir = row === 'north' ? -1 : 1;
      const curbZ = salento.z + T.streetZ + dir * T.streetHalf;
      const x0 = salento.x + lot.start;
      const n = Math.max(1, Math.round(lot.w / K.column));
      const step = lot.w / n;
      // Por tramo: cuánto más allá del retiro está lo primero firme (-1: nada cerca) y si es más alto que la losa
      const reach = new Array(n).fill(-1);
      const tall = new Array(n).fill(false);
      if (solidTopAt) {
        for (let i = 0; i < n; i++) {
          for (let d = 0; d <= K.maxReach + 1e-6 && reach[i] < 0; d += 0.05) {
            const z = curbZ + dir * (lot.setback + d + 0.025);
            // Tres puntos a lo ancho del tramo: basta que uno toque
            let top = 0;
            for (const f of [0.15, 0.5, 0.85]) top = Math.max(top, solidTopAt(x0 + (i + f) * step, z));
            if (top > 0.05) {
              reach[i] = d;
              tall[i] = top >= K.height + 0.07;
            }
          }
        }
      }
      // Donde no hay nada firme cerca (las esquinas, bajo el alero): como el tramo vecino más próximo que sí tocó,
      // para que el borde de atrás siga derecho; si ninguno tocó, la losa se queda en el retiro
      const hits = reach.map((v, i) => (v >= 0 ? i : -1)).filter((i) => i >= 0);
      /** @type {SidewalkPart[]} */
      const parts = [];
      for (let i = 0; i < n; i++) {
        let d = 0;
        let tuck = 0;
        if (reach[i] >= 0) {
          d = reach[i];
          tuck = tall[i] ? K.tuck : 0;
        } else if (hits.length) {
          d = reach[hits.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a))];
        }
        const depth = r3(lot.setback + d);
        const last = parts[parts.length - 1];
        if (last && last.depth === depth && last.tuck === tuck) last.x1 = r3(x0 + (i + 1) * step);
        else parts.push({ x0: r3(x0 + i * step), x1: r3(x0 + (i + 1) * step), depth, tuck });
      }
      out.push({ key: lot.key, row, x0: r3(x0), x1: r3(x0 + lot.w), curbZ, dir, parts });
    }
  }
  return out;
}

/**
 * Una fila, de la plaza hacia afuera: dónde empieza cada casa (m desde el centro de la plaza), su ancho, su fondo y
 * su retiro.
 * @param {'north' | 'south'} row
 * @returns {Array<{ key: string, start: number, w: number, d: number, setback: number }>}
 */
function rowLots(row) {
  const T = SALENTO_TOWN;
  const out = [];
  let cursor = T.x0;
  let prev = '';
  let alley = false;
  for (const key of T[row]) {
    if (key === ALLEY) {
      alley = true;
      continue;
    }
    const [w, d] = sizeOf(key);
    if (!w) continue;
    const town = TOWN_BUILDINGS.has(key);
    if (prev) cursor += !alley && town && TOWN_BUILDINGS.has(prev) ? T.joint : T.gap;
    out.push({ key, start: cursor, w, d, setback: town ? 0 : T.setback });
    cursor += w;
    prev = key;
    alley = false;
  }
  return out;
}

/**
 * Rectángulo del pueblo (calle y lotes, con su margen), para nivelarlo y reservarlo: de la plaza al final de la fila
 * más larga.
 * @param {{ x: number, z: number }} salento
 * @returns {{ x0: number, x1: number, z0: number, z1: number, cx: number, cz: number, halfX: number, halfZ: number }}
 */
export function salentoTownRect(salento) {
  const T = SALENTO_TOWN;
  /** @type {number} */
  let x1 = T.x0;
  // Hasta dónde llega cada fila desde el borde de la calzada (retiro más fondo de su casa más honda)
  let north = 0;
  let south = 0;
  for (const row of /** @type {const} */ (['north', 'south'])) {
    for (const lot of rowLots(row)) {
      x1 = Math.max(x1, lot.start + lot.w);
      if (row === 'north') north = Math.max(north, lot.setback + lot.d);
      else south = Math.max(south, lot.setback + lot.d);
    }
  }
  const rx0 = salento.x + 40;
  const rx1 = salento.x + x1 + T.margin;
  const rz0 = salento.z + T.streetZ - T.streetHalf - north - T.margin;
  const rz1 = salento.z + T.streetZ + T.streetHalf + south + T.margin;
  return { x0: rx0, x1: rx1, z0: rz0, z1: rz1, cx: (rx0 + rx1) / 2, cz: (rz0 + rz1) / 2, halfX: (rx1 - rx0) / 2, halfZ: (rz1 - rz0) / 2 };
}
