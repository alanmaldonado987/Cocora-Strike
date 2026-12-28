// tools/medir_casas.mjs
// Mide por dentro las casas del Cocora (shared/map/casas3d.data.js) con la colisión que usa el juego: espacio libre
// de cada cuarto, altura del techo, puertas y ventanas, y avisa cuáles quedan cortas para la cámara y el personaje.
//
//   node tools/medir_casas.mjs                 todas las casas
//   node tools/medir_casas.mjs --id choza_destructible --plano
//   node tools/medir_casas.mjs --json
//   node tools/medir_casas.mjs --id finca_modular_v2 --piso 4.35 --plano   (un altillo: su altura sobre la base de la casa)
//
// Las medidas mínimas (MINIMOS) están explicadas en docs/CASAS_3D.md, «Que no se sienta pequeña por dentro».
// @ts-check
import { generateMap } from '../shared/map/mapRegistry.js';
import { DH_TYPES, quarterOf } from '../shared/map/destructibleHouses.js';
import { PLAYER_HEIGHT } from '../shared/config.js';

/** Medidas mínimas de una casa en la que se entra (metros). */
export const MINIMOS = Object.freeze({
  /** Lado corto del cuarto de muro a muro (los muebles bajos cuentan como cuarto). */
  cuartoLado: 4.5,
  /** Lado corto del mayor rectángulo sin muebles: el personaje más la cámara, que va 1,85 m detrás. */
  libreLado: 3,
  /** Ancho libre de un corredor con baranda. */
  corredorAncho: 2.5,
  /** Del piso al techo (o a la viga más baja). */
  techo: 3.2,
  /** Ancho de una puerta por la que se pasa corriendo. */
  puertaAncho: 1.4,
  /** Borde bajo de la ventana sobre el piso: por encima de esto no se ve hacia afuera (ojos a 1,64 m). */
  ventanaBorde: 1.1
});

const CELL = 0.125;
/** Un cuarto más pequeño que esto es un rincón o un clóset y no se cuenta. */
const MIN_ROOM_AREA = 3;
/** Pasos entre dos cuartos más angostos que esto los separan aunque no tengan hoja de puerta. */
const SPLIT_GAP = 1.2;
/** Parte del borde de un espacio que da al aire libre para contarlo como corredor y no como cuarto. */
const ABIERTO = 0.2;

/** Caja de mundo -> caja local de la casa [x0, x1, y0, y1, z0, z1]. */
function toLocal(h, c) {
  const q = quarterOf(h.rotY);
  const inv = (wx, wz) => (q === 0 ? [wx, wz] : q === 1 ? [-wz, wx] : q === 2 ? [-wx, -wz] : [wz, -wx]);
  const minX = c.minX ?? c.x - c.r;
  const maxX = c.maxX ?? c.x + c.r;
  const minZ = c.minZ ?? c.z - c.r;
  const maxZ = c.maxZ ?? c.z + c.r;
  const a = inv(minX - h.x, minZ - h.z);
  const b = inv(maxX - h.x, maxZ - h.z);
  return [Math.min(a[0], b[0]), Math.max(a[0], b[0]), c.minY - h.y, c.maxY - h.y, Math.min(a[1], b[1]), Math.max(a[1], b[1])];
}

/** Mayor rectángulo de celdas de `mask` (1 = libre): [ancho, fondo] en celdas. */
function largestRect(mask, nx, nz) {
  const heights = new Int32Array(nx);
  let best = [0, 0];
  let bestScore = 0;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) heights[ix] = mask[iz * nx + ix] ? heights[ix] + 1 : 0;
    const stack = [];
    for (let ix = 0; ix <= nx; ix++) {
      const cur = ix < nx ? heights[ix] : 0;
      let start = ix;
      while (stack.length && stack[stack.length - 1][1] >= cur) {
        const [s, hgt] = /** @type {[number, number]} */ (stack.pop());
        const w = ix - s;
        // Se premia el lado corto: un cuarto se siente del tamaño de su lado menor
        const score = Math.min(w, hgt) * 1000 + w * hgt * 0.001;
        if (score > bestScore) {
          bestScore = score;
          best = [w, hgt];
        }
        start = s;
      }
      stack.push([start, cur]);
    }
  }
  return best;
}

/**
 * Mide una casa colocada en el mapa.
 * @param {any} map mapa generado
 * @param {any} h casa de map.destructibleHouses
 * @param {{ floorY?: number }} [opts] floorY: altura (m sobre la base de la casa) del piso que se mide, para un altillo o
 *   un segundo piso; sin ella, la planta baja (la base de las puertas)
 */
export function measureHouse(map, h, opts = {}) {
  const type = DH_TYPES[h.key];
  const [w, , d] = type.dims;
  const pad = 1.5;
  const x0 = -w / 2 - pad;
  const z0 = -d / 2 - pad;
  const nx = Math.ceil((w + pad * 2) / CELL);
  const nz = Math.ceil((d + pad * 2) / CELL);
  /** @type {Array<Array<[number, number]>>} tramos verticales ocupados por columna */
  const cols = Array.from({ length: nx * nz }, () => []);
  const reach = Math.hypot(w, d) / 2 + pad + 1;
  for (const c of map.colliders.allColliders) {
    // (el arbolito de Navidad es un adorno: no parte un cuarto en dos)
    if (c.enabled === false || c.tag === 'door' || c.tag === 'window' || c.tag === 'house_tree') continue;
    const cx = c.minX !== undefined ? (c.minX + c.maxX) / 2 : c.x;
    const cz = c.minZ !== undefined ? (c.minZ + c.maxZ) / 2 : c.z;
    if (Math.abs(cx - h.x) > reach + 30 || Math.abs(cz - h.z) > reach + 30) continue;
    if (c.minY === undefined) continue;
    const b = toLocal(h, c);
    const ia = Math.max(0, Math.ceil((b[0] - x0) / CELL - 0.5));
    const ib = Math.min(nx - 1, Math.floor((b[1] - x0) / CELL - 0.5));
    const ja = Math.max(0, Math.ceil((b[4] - z0) / CELL - 0.5));
    const jb = Math.min(nz - 1, Math.floor((b[5] - z0) / CELL - 0.5));
    for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) cols[j * nx + i].push([b[2], b[3]]);
  }

  // Estado de cada columna: piso a la altura de las puertas, altura libre encima y hasta dónde tapa la vista
  const upper = Number.isFinite(opts.floorY);
  const floorY = upper ? /** @type {number} */ (opts.floorY) : type.floorY;
  // 0 = vacío (afuera, sin piso de la casa). LOW: algo bajo (baranda, mesa, antepecho). FURN: un mueble alto que no
  // llega al techo (un armario). WALL: muro.
  const FREE = 1, WALL = 2, LOW = 3, FURN = 4;
  const state = new Uint8Array(nx * nz);
  const clear = new Float32Array(nx * nz);
  for (let k = 0; k < cols.length; k++) {
    const list = cols[k];
    if (!list.length) continue;
    list.sort((p, q) => p[0] - q[0]);
    // Tramos unidos
    /** @type {Array<[number, number]>} */
    const runs = [];
    for (const [a, b] of list) {
      const last = runs[runs.length - 1];
      if (last && a <= last[1] + 1e-3) last[1] = Math.max(last[1], b);
      else runs.push([a, b]);
    }
    let floorIdx = -1;
    for (let r = 0; r < runs.length; r++) if (Math.abs(runs[r][1] - floorY) <= 0.35) floorIdx = r;
    if (floorIdx < 0) {
      // Sin piso a esa altura: muro, mueble o nada
      const top = Math.max(...runs.filter((r) => r[0] < floorY + PLAYER_HEIGHT).map((r) => r[1]), -Infinity);
      if (top > floorY + 0.35) state[k] = top < floorY + 1.3 ? LOW : top < floorY + 2.3 ? FURN : WALL;
      continue;
    }
    const next = runs[floorIdx + 1];
    const gap = next ? next[0] - runs[floorIdx][1] : Infinity;
    if (gap >= PLAYER_HEIGHT) {
      state[k] = FREE;
      clear[k] = gap;
    } else {
      // Algo sobre el piso: mueble si no llega al techo
      const top = next[1];
      const above = runs[floorIdx + 2];
      const roofGap = above ? above[0] - top : Infinity;
      state[k] = roofGap < 0.3 || top >= floorY + 2.3 ? WALL : top < floorY + 1.3 ? LOW : FURN;
    }
  }

  // Cuartos: celdas libres con techo, separadas por las hojas de las puertas y por pasos angostos
  const roofed = (k) => state[k] === FREE && Number.isFinite(clear[k]) && clear[k] < 9;
  const blockedByDoor = new Uint8Array(nx * nz);
  const doors = mergeLeaves(type.doors);
  // (las hojas de las puertas separan cuartos solo en la planta baja)
  for (const dr of upper ? [] : doors) {
    const spansX = dr[3] - dr[0] >= dr[5] - dr[2];
    const bx0 = spansX ? dr[0] - 0.06 : (dr[0] + dr[3]) / 2 - 0.3;
    const bx1 = spansX ? dr[3] + 0.06 : (dr[0] + dr[3]) / 2 + 0.3;
    const bz0 = spansX ? (dr[2] + dr[5]) / 2 - 0.3 : dr[2] - 0.06;
    const bz1 = spansX ? (dr[2] + dr[5]) / 2 + 0.3 : dr[5] + 0.06;
    for (let j = 0; j < nz; j++) {
      const z = z0 + (j + 0.5) * CELL;
      if (z < bz0 || z > bz1) continue;
      for (let i = 0; i < nx; i++) {
        const x = x0 + (i + 0.5) * CELL;
        if (x >= bx0 && x <= bx1) blockedByDoor[j * nx + i] = 1;
      }
    }
  }
  const inside = new Uint8Array(nx * nz);
  for (let k = 0; k < inside.length; k++) inside[k] = roofed(k) && !blockedByDoor[k] ? 1 : 0;

  // Distancia (en celdas, tablero de ajedrez) a lo que no es interior: el núcleo de cada cuarto queda lejos del muro
  const dist = new Int32Array(nx * nz);
  const INF = 1 << 20;
  for (let k = 0; k < dist.length; k++) dist[k] = inside[k] ? INF : 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (!dist[k]) continue;
    let m = dist[k];
    if (i > 0) m = Math.min(m, dist[k - 1] + 1);
    if (j > 0) m = Math.min(m, dist[k - nx] + 1);
    if (i > 0 && j > 0) m = Math.min(m, dist[k - nx - 1] + 1);
    if (i < nx - 1 && j > 0) m = Math.min(m, dist[k - nx + 1] + 1);
    dist[k] = i === 0 || j === 0 ? 1 : m;
  }
  for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
    const k = j * nx + i;
    if (!dist[k]) continue;
    let m = dist[k];
    if (i < nx - 1) m = Math.min(m, dist[k + 1] + 1);
    if (j < nz - 1) m = Math.min(m, dist[k + nx] + 1);
    if (i < nx - 1 && j < nz - 1) m = Math.min(m, dist[k + nx + 1] + 1);
    if (i > 0 && j < nz - 1) m = Math.min(m, dist[k + nx - 1] + 1);
    dist[k] = i === nx - 1 || j === nz - 1 ? 1 : m;
  }
  const coreMin = Math.ceil(SPLIT_GAP / 2 / CELL);
  const label = new Int32Array(nx * nz);
  let rooms = 0;
  const queue = new Int32Array(nx * nz);
  // 1) núcleos conectados, 2) cada núcleo crece hasta llenar su cuarto
  for (let k = 0; k < label.length; k++) {
    if (label[k] || dist[k] < coreMin) continue;
    rooms++;
    let head = 0;
    let tail = 0;
    queue[tail++] = k;
    label[k] = rooms;
    while (head < tail) {
      const c = queue[head++];
      const i = c % nx;
      for (const n of [c - 1, c + 1, c - nx, c + nx]) {
        if (n < 0 || n >= label.length || label[n] || dist[n] < coreMin) continue;
        if ((n === c - 1 && i === 0) || (n === c + 1 && i === nx - 1)) continue;
        label[n] = rooms;
        queue[tail++] = n;
      }
    }
  }
  for (let level = coreMin - 1; level >= 1; level--) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let k = 0; k < label.length; k++) {
        if (label[k] || dist[k] !== level) continue;
        for (const n of [k - 1, k + 1, k - nx, k + nx]) {
          if (n >= 0 && n < label.length && label[n] > 0 && dist[n] >= level) {
            label[k] = label[n];
            changed = true;
            break;
          }
        }
      }
    }
  }

  // Antepechos de las ventanas: son bajos como una baranda, pero el cuarto sigue cerrado
  const windowCell = new Uint8Array(nx * nz);
  for (const wn of upper ? [] : type.windows) {
    const spansX = wn[3] - wn[0] >= wn[5] - wn[2];
    const bx0 = spansX ? wn[0] - 0.1 : (wn[0] + wn[3]) / 2 - 0.5;
    const bx1 = spansX ? wn[3] + 0.1 : (wn[0] + wn[3]) / 2 + 0.5;
    const bz0 = spansX ? (wn[2] + wn[5]) / 2 - 0.5 : wn[2] - 0.1;
    const bz1 = spansX ? (wn[2] + wn[5]) / 2 + 0.5 : wn[5] + 0.1;
    for (let j = 0; j < nz; j++) {
      const z = z0 + (j + 0.5) * CELL;
      if (z < bz0 || z > bz1) continue;
      for (let i = 0; i < nx; i++) {
        const x = x0 + (i + 0.5) * CELL;
        if (x >= bx0 && x <= bx1) windowCell[j * nx + i] = 1;
      }
    }
  }
  const openAir = (k) => state[k] === 0 || (state[k] === FREE && !roofed(k));
  const REACH = Math.round(0.75 / CELL);
  /**
   * ¿El borde del espacio r hacia la celda n (paso `step`) da al aire libre? Sí, si es aire libre o si es algo bajo y
   * delgado (una baranda) con aire libre u otro espacio abierto del otro lado.
   */
  const opensTo = (r, n, step) => {
    if (windowCell[n]) return false;
    if (openAir(n)) return true;
    if (state[n] !== LOW) return false;
    let c = n;
    for (let s2 = 0; s2 < REACH; s2++) {
      const prevI = c % nx;
      c += step;
      if (c < 0 || c >= state.length) return true;
      if (Math.abs(step) === 1 && Math.abs((c % nx) - prevI) !== 1) return true;
      if (windowCell[c] || state[c] === WALL) return false;
      if (openAir(c) || (state[c] === FREE && label[c] !== r)) return true;
      if (state[c] === FREE) return false;
    }
    return false;
  };

  /** @type {any[]} */
  const out = [];
  for (let r = 1; r <= rooms; r++) {
    const mask = new Uint8Array(nx * nz);
    const heights = [];
    let cells = 0;
    let openEdges = 0;
    let edges = 0;
    let minI = nx, maxI = 0, minJ = nz, maxJ = 0;
    for (let k = 0; k < label.length; k++) {
      if (label[k] !== r) continue;
      mask[k] = 1;
      cells++;
      heights.push(clear[k]);
      const i = k % nx;
      const j = (k / nx) | 0;
      minI = Math.min(minI, i); maxI = Math.max(maxI, i); minJ = Math.min(minJ, j); maxJ = Math.max(maxJ, j);
      for (const step of [-1, 1, -nx, nx]) {
        const n = k + step;
        if (n < 0 || n >= label.length || label[n] === r) continue;
        if (blockedByDoor[n] || label[n] > 0) continue;
        edges++;
        if (opensTo(r, n, step)) openEdges++;
      }
    }
    const area = cells * CELL * CELL;
    if (area < MIN_ROOM_AREA) continue;
    heights.sort((p, q) => p - q);
    const rect = largestRect(mask, nx, nz).map((v) => v * CELL).sort((p, q) => p - q);
    const withFurniture = mask.slice();
    for (let k = 0; k < withFurniture.length; k++) if ((state[k] === LOW || state[k] === FURN) && !windowCell[k]) withFurniture[k] = 1;
    const walls = largestRect(withFurniture, nx, nz).map((v) => v * CELL).sort((p, q) => p - q);
    out.push({
      area: +area.toFixed(1),
      muros: [+walls[0].toFixed(2), +walls[1].toFixed(2)],
      libre: [+rect[0].toFixed(2), +rect[1].toFixed(2)],
      techo: +heights[(heights.length / 2) | 0].toFixed(2),
      techoBajo: +heights[(heights.length * 0.05) | 0].toFixed(2),
      abierto: edges ? +(openEdges / edges).toFixed(2) : 0,
      centro: [+(x0 + ((minI + maxI + 1) / 2) * CELL).toFixed(1), +(z0 + ((minJ + maxJ + 1) / 2) * CELL).toFixed(1)],
      id: r
    });
  }
  out.sort((p, q) => q.area - p.area);

  return {
    key: h.key,
    dims: type.dims,
    floorY,
    rooms: out,
    doors: doors.map((dr) => ({ ancho: +Math.max(dr[3] - dr[0], dr[5] - dr[2]).toFixed(2), alto: +(dr[4] - dr[1]).toFixed(2) })),
    windows: type.windows.map((wn) => ({
      borde: +(wn[1] - floorY).toFixed(2),
      ancho: +Math.max(wn[3] - wn[0], wn[5] - wn[2]).toFixed(2),
      alto: +(wn[4] - wn[1]).toFixed(2)
    })),
    plano: { nx, nz, state, label, blockedByDoor, roofed }
  };
}

/** Junta las dos hojas de una puerta doble [x0, y0, z0, x1, y1, z1]. */
function mergeLeaves(list) {
  /** @type {number[][]} */
  const out = [];
  for (const d of list) {
    const m = out.find(
      (o) =>
        Math.abs(o[1] - d[1]) < 0.05 &&
        Math.abs(o[4] - d[4]) < 0.05 &&
        ((Math.abs(o[2] - d[2]) < 0.06 && Math.abs(o[5] - d[5]) < 0.06 && Math.min(Math.abs(o[3] - d[0]), Math.abs(d[3] - o[0])) < 0.05) ||
          (Math.abs(o[0] - d[0]) < 0.06 && Math.abs(o[3] - d[3]) < 0.06 && Math.min(Math.abs(o[5] - d[2]), Math.abs(d[5] - o[2])) < 0.05))
    );
    if (m) {
      for (let i = 0; i < 3; i++) m[i] = Math.min(m[i], d[i]);
      for (let i = 3; i < 6; i++) m[i] = Math.max(m[i], d[i]);
    } else out.push([...d]);
  }
  return out;
}

/** Lo que queda corto en una casa medida, en frases. */
export function shortfalls(m) {
  const out = [];
  const closed = m.rooms.filter((r) => r.abierto < ABIERTO);
  if (!closed.length) out.push('no tiene ningún cuarto cerrado con techo');
  const small = closed.filter((r) => r.muros[0] < MINIMOS.cuartoLado);
  if (small.length) out.push(`${small.length} de ${closed.length} cuartos de menos de ${MINIMOS.cuartoLado} m de muro a muro`);
  const crowded = closed.filter((r) => r.libre[0] < MINIMOS.libreLado);
  if (crowded.length) out.push(`${crowded.length} de ${closed.length} cuartos con menos de ${MINIMOS.libreLado} m libres entre muebles`);
  const halls = m.rooms.filter((r) => r.abierto >= ABIERTO && r.area >= 10);
  const thin = halls.filter((r) => r.libre[0] < MINIMOS.corredorAncho);
  if (thin.length) out.push(`${thin.length} de ${halls.length} corredores de menos de ${MINIMOS.corredorAncho} m de ancho libre`);
  const low = closed.filter((r) => r.techo < MINIMOS.techo);
  if (low.length) out.push(`${low.length} de ${closed.length} cuartos con el techo a menos de ${MINIMOS.techo} m`);
  const narrow = m.doors.filter((dr) => dr.ancho < MINIMOS.puertaAncho);
  if (narrow.length) out.push(`${narrow.length} de ${m.doors.length} puertas de menos de ${MINIMOS.puertaAncho} m de ancho`);
  const high = m.windows.filter((wn) => wn.borde > MINIMOS.ventanaBorde);
  if (high.length) out.push(`${high.length} de ${m.windows.length} ventanas empiezan a más de ${MINIMOS.ventanaBorde} m del piso`);
  return out;
}

function printPlan(m) {
  const { nx, nz, state, label, blockedByDoor, roofed } = m.plano;
  const names = new Map(m.rooms.map((r, i) => [r.id, String.fromCharCode(65 + i)]));
  // Una letra por cada 2 × 2 celdas (25 cm)
  for (let j = nz - 2; j >= 0; j -= 2) {
    let line = '';
    for (let i = 0; i < nx - 1; i += 2) {
      const k = j * nx + i;
      if (blockedByDoor[k] && state[k] === 1) line += '=';
      else if (label[k] && names.has(label[k])) line += names.get(label[k]);
      else if (state[k] === 2) line += '#';
      else if (state[k] === 3) line += '+';
      else if (state[k] === 4) line += 'm';
      else if (state[k] === 1) line += roofed(k) ? ',' : '.';
      else line += ' ';
    }
    console.log(line.replace(/\s+$/, ''));
  }
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const only = opt('--id');
  const piso = opt('--piso');
  const map = generateMap(12345, 'cocora');
  const seen = new Set();
  const results = [];
  for (const h of map.destructibleHouses) {
    if (seen.has(h.key) || (only && h.key !== only)) continue;
    seen.add(h.key);
    results.push(measureHouse(map, h, piso ? { floorY: Number(piso) } : {}));
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(results.map((m) => ({ ...m, plano: undefined, falta: shortfalls(m) })), null, 1));
    return;
  }
  for (const m of results) {
    console.log(`\n== ${m.key}  (${m.dims.map((v) => v.toFixed(1)).join(' × ')} m, piso a ${m.floorY.toFixed(2)} m)`);
    m.rooms.forEach((r, i) => {
      const kind = r.abierto >= ABIERTO ? 'corredor abierto' : 'cuarto';
      console.log(
        `  ${String.fromCharCode(65 + i)} ${kind.padEnd(16)} ${String(r.area).padStart(5)} m²  de muro a muro ${r.muros[0].toFixed(1)} × ${r.muros[1].toFixed(1)} m  libre ${r.libre[0].toFixed(1)} × ${r.libre[1].toFixed(1)} m  techo ${r.techo.toFixed(2)} m (más bajo ${r.techoBajo.toFixed(2)})`
      );
    });
    console.log(`  puertas: ${m.doors.map((dr) => `${dr.ancho.toFixed(2)} × ${dr.alto.toFixed(2)}`).join(', ')}`);
    console.log(`  ventanas (borde sobre el piso): ${m.windows.map((wn) => wn.borde.toFixed(2)).join(', ')}`);
    const falta = shortfalls(m);
    console.log(falta.length ? `  QUEDA CORTA: ${falta.join('; ')}` : '  Cumple las medidas mínimas');
    if (args.includes('--plano')) printPlan(m);
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() ?? '')) main();

/**
 * Rendijas de los muros de una casa: tiras de menos de `maxWidth` m por las que un rayo horizontal sale de la casa
 * sin tocar nada (bloques o tablas del modelo que no llegan a tocarse). Se barre el modelo horneado en cortes: a
 * cuatro alturas (rendijas verticales) y en cinco líneas verticales por muro (rendijas horizontales).
 * (Las de menos de minWidth m, 2 mm, no se cuentan: son el redondeo de la compresión del modelo.)
 * @param {string} key tipo de casa
 * @param {{ positions: ArrayLike<number>, indices: ArrayLike<number> }} mesh malla del .glb en metros, base en y = 0
 *   y centrada (readGlbTriangles + normalizeLikeCocoraTemplate con el lado mayor del tipo)
 * @returns {Array<{ muro: string, vertical: boolean, en: number, ancho: number }>}
 */
export function wallSlits(key, mesh, maxWidth = 0.08, minWidth = 0.002) {
  const type = DH_TYPES[key];
  const P = mesh.positions;
  const I = mesh.indices;
  const [w, , d] = type.dims;
  const openings = [...type.doors, ...type.windows];
  const out = [];
  for (const [ax, sign, muro] of /** @type {Array<[number, number, string]>} */ ([[2, 1, 'frente'], [2, -1, 'fondo'], [0, 1, 'derecha'], [0, -1, 'izquierda']])) {
    const other = ax === 0 ? 2 : 0;
    const span = (other === 0 ? w : d) / 2 - 0.6;
    for (const vertical of [true, false]) {
      // Coordenada que se deja fija en cada corte (la altura, o la posición a lo largo del muro) y la que se barre
      const fi = vertical ? 1 : other;
      const si = vertical ? other : 1;
      const fixedList = vertical ? [0.35, 0.9, 1.5, 2.1].map((v) => type.floorY + v) : [-span * 0.7, -span * 0.35, 0.13, span * 0.35, span * 0.7];
      const from = vertical ? -span : type.floorY + 0.25;
      const to = vertical ? span : type.floorY + 2.35;
      for (const fixed of fixedList) {
        /** @type {Array<[number, number]>} tramos tapados sobre la línea de barrido */
        const cover = [];
        for (let t = 0; t < I.length; t += 3) {
          const tri = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
          if (Math.max(...tri.map((p) => P[p + ax])) * sign < 0.3) continue;
          const pts = [];
          for (let e = 0; e < 3; e++) {
            const p = tri[e];
            const q = tri[(e + 1) % 3];
            const f0 = P[p + fi];
            const f1 = P[q + fi];
            if ((f0 - fixed) * (f1 - fixed) <= 0 && f0 !== f1) pts.push(P[p + si] + (P[q + si] - P[p + si]) * ((fixed - f0) / (f1 - f0)));
          }
          if (pts.length >= 2) cover.push([Math.min(...pts), Math.max(...pts)]);
        }
        // Puertas y ventanas: por ahí sí se ve hacia afuera
        for (const o of openings) {
          const lo = [o[0], o[1], o[2]];
          const hi = [o[3], o[4], o[5]];
          if (fixed < lo[fi] - 0.15 || fixed > hi[fi] + 0.15 || ((lo[ax] + hi[ax]) / 2) * sign < 0.3) continue;
          cover.push([lo[si] - 0.15, hi[si] + 0.15]);
        }
        cover.sort((p, q) => p[0] - q[0]);
        let at = from;
        for (const [a, b] of cover) {
          if (a > to) break;
          if (a - at > minWidth && a - at < maxWidth) out.push({ muro, vertical, en: +((at + a) / 2).toFixed(2), ancho: +(a - at).toFixed(3) });
          at = Math.max(at, b);
        }
      }
    }
  }
  return out;
}
