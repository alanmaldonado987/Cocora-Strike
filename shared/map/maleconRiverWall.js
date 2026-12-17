// @ts-check
// shared/map/maleconRiverWall.js
// Orilla del Río Magdalena en el Central y el Norte del Gran Malecón: andén por fuera de la baranda y muro delgado de
// concreto en el borde. Todo sale de una sola línea, a distancia constante de la baranda que se ve (también alrededor de
// los miradores), y la usan el servidor (colisión, borde del agua) y el cliente (dibujo: client/js/world/
// maleconRiverWall.js). Antes el borde del agua era un perfil aproximado que no coincidía con lo dibujado: se corría
// sobre un piso invisible encima del agua y la baranda se metía en él a tramos.
// La Zona Sur tiene sus propios muros de orilla (maleconSouthLayout.js, maleconSouthIndustry.js).

import { MALECON_DATA } from './maleconData.data.js';
import { MALECON_RAILINGS } from './maleconRailings.data.js';
import { resolveSlidingHorizontal } from '../physics/collision.js';
import { sampleRoadProfileCz, southPromenadeBands } from './maleconSouthLayout.js';

/**
 * ledge: de la baranda a la cara interior del muro; thick: grosor del muro; top: su cima (el andén está a 0,24: 0,96 m
 * de alto, menos que la baranda, para que quien nada pueda salir trepando); bottom: bajo el lecho del río.
 */
export const RIVER_WALL = Object.freeze({ ledge: 1.8, thick: 0.25, top: 1.2, bottom: -4.2, postSpacing: 0.3 });

const S = Math.SQRT1_2;
const STEP = 0.25;
/** Marco del Norte → marco del Central (las mismas distancias de UNIFIED_SEGMENTS; una prueba lo comprueba). */
export const NORTH_IN_CENTRAL = Object.freeze({ dcx: 403, dcz: 2.89 });
/** El Central termina en cx 228 (su marco) y el Norte en 578, donde empieza la baranda de la Zona Sur. */
const JOINT_CX = 228;
const END_CX = 578;
const END_BLEND = 5;
/** Baranda de la Zona Sur en la unión (cx 580 de su marco; shift -34 frente a -40.06 del Central). */
const SOUTH_START = Object.freeze({ cx: 580, dcz: 6.06 });

/** @type {{ cx0: number, cz: Float64Array } | null} */
let _line = null;

/** Eje del muro en el marco del Central: cz cada STEP m de cx, para los dos sectores seguidos. */
function wallLine() {
  if (_line) return _line;
  const R = RIVER_WALL.ledge + RIVER_WALL.thick / 2;
  /** @type {Array<[number, number]>} */
  const pts = [];
  const add = (/** @type {readonly number[]} */ flat, dcx, dcz, from, to) => {
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const cx = (flat[i] + flat[i + 1]) * S + dcx;
      if (cx >= from && cx <= to) pts.push([cx, (-flat[i] + flat[i + 1]) * S + dcz]);
    }
  };
  add(MALECON_RAILINGS.central, 0, 0, -Infinity, JOINT_CX);
  add(MALECON_RAILINGS.north, NORTH_IN_CENTRAL.dcx, NORTH_IN_CENTRAL.dcz, JOINT_CX, END_CX);
  const cx0 = Math.floor(Math.min(...pts.map((p) => p[0])));
  const n = Math.round((END_CX - cx0) / STEP) + 1;
  const cz = new Float64Array(n).fill(Infinity);
  // Envolvente de círculos de radio R alrededor de cada barrote, por el lado del río
  for (const [px, pz] of pts) {
    const i0 = Math.max(0, Math.ceil((px - R - cx0) / STEP));
    const i1 = Math.min(n - 1, Math.floor((px + R - cx0) / STEP));
    for (let i = i0; i <= i1; i++) {
      const dx = cx0 + i * STEP - px;
      cz[i] = Math.min(cz[i], pz - Math.sqrt(R * R - dx * dx));
    }
  }
  for (let i = 1; i < n; i++) if (cz[i] === Infinity) cz[i] = cz[i - 1];
  // Empalme con la baranda de la Zona Sur: el andén termina contra ella
  const prof = MALECON_DATA.sectors.south.roadProfile;
  const endCz = sampleRoadProfileCz(prof, SOUTH_START.cx) + southPromenadeBands(SOUTH_START.cx).railCenter + SOUTH_START.dcz;
  for (let i = Math.max(0, n - 1 - Math.round(END_BLEND / STEP)); i < n; i++) {
    const t = 1 - ((n - 1 - i) * STEP) / END_BLEND;
    cz[i] += (endCz - cz[i]) * t * t * (3 - 2 * t);
  }
  _line = { cx0, cz };
  return _line;
}

/** @param {string} sectorKey */
const frameOf = (sectorKey) => (sectorKey === 'north' ? NORTH_IN_CENTRAL : sectorKey === 'central' ? { dcx: 0, dcz: 0 } : null);

/**
 * cz del eje del muro en `cx` (marco del sector), o null en la Zona Sur.
 * @param {string} sectorKey
 * @param {number} cx
 */
export function riverWallCz(sectorKey, cx) {
  const f = frameOf(sectorKey);
  if (!f) return null;
  const { cx0, cz } = wallLine();
  const u = Math.max(0, Math.min(cz.length - 1.001, (cx + f.dcx - cx0) / STEP));
  const i = Math.floor(u);
  return cz[i] + (cz[i + 1] - cz[i]) * (u - i) - f.dcz;
}

/**
 * Eje del muro como polilínea [cx, cz] (marco del sector) entre dos cx, sin los puntos que no cambian la forma.
 * @param {string} sectorKey
 * @param {number} from
 * @param {number} to
 * @returns {Array<[number, number]>}
 */
export function riverWallPolyline(sectorKey, from, to) {
  /** @type {Array<[number, number]>} */
  const raw = [];
  const n = Math.max(1, Math.round((to - from) / STEP));
  for (let i = 0; i <= n; i++) {
    const cx = from + ((to - from) * i) / n;
    raw.push([cx, /** @type {number} */ (riverWallCz(sectorKey, cx))]);
  }
  // Douglas-Peucker con 3 cm
  const keep = new Uint8Array(raw.length);
  keep[0] = keep[raw.length - 1] = 1;
  const stack = [[0, raw.length - 1]];
  while (stack.length) {
    const [a, b] = /** @type {number[]} */ (stack.pop());
    const dx = raw[b][0] - raw[a][0];
    const dz = raw[b][1] - raw[a][1];
    const len = Math.hypot(dx, dz) || 1;
    let worst = 0.03;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((raw[i][0] - raw[a][0]) * dz - (raw[i][1] - raw[a][1]) * dx) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return raw.filter((_, i) => keep[i]);
}

/**
 * Postes de colisión del muro (marco del sector, x/z): cilindros encadenados (las cajas no giran y la orilla va en
 * diagonal: en escalera frenarían a quien corre pegado al muro).
 * @param {string} sectorKey
 * @param {number} from
 * @param {number} to
 * @returns {Array<{ x: number, z: number, r: number }>}
 */
export function riverWallPosts(sectorKey, from, to) {
  const line = riverWallPolyline(sectorKey, from, to);
  const r = RIVER_WALL.thick / 2;
  const out = [];
  for (let k = 0; k + 1 < line.length; k++) {
    const [ax, az] = line[k];
    const [bx, bz] = line[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / RIVER_WALL.postSpacing));
    for (let i = k ? 1 : 0; i <= n; i++) {
      const cx = ax + ((bx - ax) * i) / n;
      const cz = az + ((bz - az) * i) / n;
      out.push({ x: (cx - cz) * S, z: (cx + cz) * S, r });
    }
  }
  return out;
}

/**
 * Si (x, z) está en el andén entre el muro y la baranda: el punto del paseo, justo al otro lado de la baranda; si no,
 * null. Lo usan los bots, que no saltan barandas: salen del río directo al paseo.
 * @param {any} map
 * @param {number} x
 * @param {number} z
 * @returns {{ x: number, z: number } | null}
 */
export function riverLedgeExit(map, x, z) {
  if (!map.getRiverEdgeCz || !map.colliders?.queryNear) return null;
  const cx = (x + z) * S;
  const cz = (-x + z) * S;
  const d = cz - map.getRiverEdgeCz(cx);
  if (d < 0 || d > 8) return null;
  // Andén: el muro a menos de su ancho y la baranda del otro lado
  let wall = Infinity;
  let rail = null;
  let railD = Infinity;
  for (const c of map.colliders.queryNear(x, z, 3)) {
    if (c.enabled === false) continue;
    const px = c.type === 'cylinder' ? c.x : (c.minX + c.maxX) / 2;
    const pz = c.type === 'cylinder' ? c.z : (c.minZ + c.maxZ) / 2;
    const dist = Math.hypot(px - x, pz - z);
    if (c.meta?.riverWall) wall = Math.min(wall, dist);
    else if (c.tag === 'railing' && dist < railD) {
      railD = dist;
      rail = [px, pz];
    }
  }
  if (!rail || wall > RIVER_WALL.ledge - 0.25 || railD > RIVER_WALL.ledge + 0.2) return null;
  const ux = (rail[0] - x) / (railD || 1);
  const uz = (rail[1] - z) / (railD || 1);
  return resolveSlidingHorizontal(map, rail[0] + ux * 0.8, 0.24, rail[1] + uz * 0.8);
}
