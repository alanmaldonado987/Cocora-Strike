// @ts-check
// shared/map/skatepark.js
// Piso del skatepark de la plaza del Sur (skatepark-malecon.glb) para la física: el bowl y el snake run son hundidos de
// verdad (el terreno baja hasta -1.9 m) y las rampas, plataformas y funbox son bloques que se pisan. La rejilla la genera
// tools/skateparkHeights.mjs en el marco del modelo; en el mapa unido el modelo va con su x a lo largo del corredor
// (cx) y su z transversal (cz), así que (lx, lz) = (cx, cz) relativos al centro.
import { SKATEPARK_HEIGHTS } from './skateparkHeights.data.js';

/** Altura de la losa del skatepark sobre el suelo del mundo (el cargador lo pone a ras del adoquín de la plaza). */
export const SKATEPARK_DECK_Y = 0.31;

/** Base64 → bytes (sin Buffer ni atob: igual en el servidor y en el navegador). */
function decodeBase64(str) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const map = new Int16Array(128).fill(-1);
  for (let i = 0; i < A.length; i++) map[A.charCodeAt(i)] = i;
  const clean = str.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buf = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = map[clean.charCodeAt(i)];
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 0xff;
    }
  }
  return out.subarray(0, o).slice();
}

/** @type {Int16Array | null} */
let _h = null;
function heights() {
  if (_h) return _h;
  const S = SKATEPARK_HEIGHTS;
  _h = new Int16Array(decodeBase64(S.b64).buffer);
  return _h;
}

/** Celda (sin interpolar) en cm, o null sin piso. */
function cell(ix, iz) {
  const S = SKATEPARK_HEIGHTS;
  if (ix < 0 || iz < 0 || ix >= S.nx || iz >= S.nz) return null;
  const v = heights()[iz * S.nx + ix];
  return v === -32768 ? null : v;
}

/**
 * Altura del piso del skatepark (m, relativa a la losa) en (lx, lz) del marco del modelo, interpolada; null fuera.
 * @param {number} lx
 * @param {number} lz
 * @returns {number | null}
 */
export function skateparkHeightAt(lx, lz) {
  const S = SKATEPARK_HEIGHTS;
  const fx = (lx - S.x0) / S.step;
  const fz = (lz - S.z0) / S.step;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const a = cell(ix, iz);
  const b = cell(ix + 1, iz);
  const c = cell(ix, iz + 1);
  const d = cell(ix + 1, iz + 1);
  if (a === null || b === null || c === null || d === null) {
    // Huecos sueltos (rejillas, juntas) o el borde: el piso más cercano a menos de 1.5 m
    const cx = Math.round(fx);
    const cz = Math.round(fz);
    for (let r = 0; r <= 3; r++) {
      let best = null;
      let bestD = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const v = cell(cx + dx, cz + dz);
          if (v === null) continue;
          const dd = dx * dx + dz * dz;
          if (dd < bestD) {
            bestD = dd;
            best = v;
          }
        }
      }
      if (best !== null) return best / 100;
    }
    return null;
  }
  const tx = fx - ix;
  const tz = fz - iz;
  return ((a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz) / 100;
}

/**
 * Bloques de los módulos elevados (más de 0.3 m sobre la losa): postes de 0.5 m con la cara de arriba pisable, en el
 * marco del modelo. → [{ lx, lz, top }] (top relativo a la losa).
 */
export function skateparkRaisedCells() {
  const S = SKATEPARK_HEIGHTS;
  const out = [];
  for (let iz = 0; iz < S.nz; iz++) {
    for (let ix = 0; ix < S.nx; ix++) {
      const v = cell(ix, iz);
      if (v === null || v <= 30) continue;
      out.push({ lx: S.x0 + ix * S.step, lz: S.z0 + iz * S.step, top: v / 100 });
    }
  }
  return out;
}
