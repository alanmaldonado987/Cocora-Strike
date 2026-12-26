// client/js/world/townSidewalks.js
// Andén de las fincas de la calle de Salento: una losa de adoquín de arcilla en espina de pescado, con una hilada de
// remate hacia la calzada, igual al andén que traen en su modelo los edificios de pueblo (carpetas pueblo-… de las
// casas 3D). Dónde va y hasta dónde llega cada tramo lo decide el mapa (`map.salentoTown.sidewalks`,
// shared/map/salentoTown.js), que también pone el choque. Todos los andenes son una sola malla con dos materiales.
//
// Las dos texturas repiten el dibujo de `textures.ts` de esos modelos (mismos tonos, misma junta y misma medida:
// adoquín de 20 × 10 cm, repetición de 0,80 m). Si cambia allá, cambia aquí.

import * as THREE from 'three';
import { markSharedCocoraResource } from './cocoraAssets.js';
import { SALENTO_SIDEWALK } from '/shared/map/salentoTown.js';

const TONES = ['#8f3a26', '#a8452c', '#b9573a', '#a8452c', '#9c4029', '#b9573a', '#8f3a26', '#7c3322'];
const GROUT = '#6b5a48';
/** Metros que cubre una repetición de la textura (8 celdas de 10 cm). */
const REPEAT = 0.8;
const SIZE = 512;

/** Azar fijo (el mismo de los modelos, para que el dibujo salga igual). @param {number} seed */
function mulberry32(seed) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.fillStyle = GROUT;
  ctx.fillRect(0, 0, SIZE, SIZE);
  return { canvas, ctx };
}

/** @param {HTMLCanvasElement} canvas */
function toTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Espina de pescado a 90°: rejilla de 8 × 8 celdas de 10 cm; los adoquines que cruzan el borde se pintan de los dos lados. */
function paintHerringbone(seed) {
  const { canvas, ctx } = makeCanvas();
  const rand = mulberry32(seed);
  const cells = 8;
  const c = SIZE / cells;
  const g = 1.3;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const d = (((x - y) % 4) + 4) % 4;
      // d = 0: adoquín acostado que empieza en esta celda; d = 3: adoquín de pie; las demás celdas son su otra mitad
      if (d !== 0 && d !== 3) continue;
      const w = d === 0 ? 2 : 1;
      const h = d === 0 ? 1 : 2;
      const tone = TONES[Math.floor(rand() * TONES.length)];
      const specks = [];
      for (let i = 0; i < 5; i++) specks.push([rand(), rand(), 3 + rand() * 9, 3 + rand() * 7, rand() > 0.55]);
      for (const ox of [0, -SIZE]) {
        for (const oy of [0, -SIZE]) {
          if (ox !== 0 && x + w <= cells) continue;
          if (oy !== 0 && y + h <= cells) continue;
          const px = x * c + g + ox;
          const py = y * c + g + oy;
          const pw = w * c - 2 * g;
          const ph = h * c - 2 * g;
          ctx.fillStyle = tone;
          ctx.fillRect(px, py, pw, ph);
          // Canto gastado y motas de la arcilla (sin desenfoque)
          ctx.fillStyle = 'rgba(255,235,210,0.10)';
          ctx.fillRect(px, py, pw, 2);
          ctx.fillStyle = 'rgba(0,0,0,0.12)';
          ctx.fillRect(px, py + ph - 2, pw, 2);
          for (const [sx, sy, sw, sh, dark] of specks) {
            ctx.fillStyle = dark ? 'rgba(40,18,10,0.14)' : 'rgba(255,220,190,0.09)';
            ctx.fillRect(px + sx * (pw - sw), py + sy * (ph - sh), sw, sh);
          }
        }
      }
    }
  }
  return toTexture(canvas);
}

/** Hilada de remate: filas de 10 cm con adoquines de 20 cm a lo largo. */
function paintBrickCourse(seed) {
  const { canvas, ctx } = makeCanvas();
  const rand = mulberry32(seed);
  const rows = 8;
  const cols = 4;
  const rh = SIZE / rows;
  const cw = SIZE / cols;
  const g = 1.3;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      ctx.fillStyle = TONES[Math.floor(rand() * TONES.length)];
      ctx.fillRect(k * cw + g, r * rh + g, cw - 2 * g, rh - 2 * g);
      ctx.fillStyle = 'rgba(255,235,210,0.10)';
      ctx.fillRect(k * cw + g, r * rh + g, cw - 2 * g, 2);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = rand() > 0.45 ? 'rgba(40,18,10,0.14)' : 'rgba(255,220,190,0.09)';
        ctx.fillRect(k * cw + g + rand() * (cw - 16), r * rh + g + rand() * (rh - 12), 3 + rand() * 9, 3 + rand() * 7);
      }
    }
  }
  return toTexture(canvas);
}

/** @type {THREE.Material[] | null} */
let _materials = null;

/** Materiales del andén: [adoquín en espina, hilada de remate]. Se hacen una vez y viven entre mapas. */
function sidewalkMaterials() {
  if (_materials) return _materials;
  _materials = [paintHerringbone(711), paintBrickCourse(717)].map((map) => {
    markSharedCocoraResource(map);
    return markSharedCocoraResource(new THREE.MeshStandardMaterial({ map, roughness: 0.94, metalness: 0 }));
  });
  return _materials;
}

/**
 * Malla de los andenes de las fincas del pueblo, o null si el mapa no trae.
 * @param {any} map
 * @returns {THREE.Mesh | null}
 */
export function createTownSidewalks(map) {
  const town = map?.salentoTown;
  if (!town?.sidewalks?.length) return null;
  const top = town.y + SALENTO_SIDEWALK.height;
  // Los costados bajan un poco más que la calle, por si el empedrado queda unos milímetros por debajo
  const foot = town.y - 0.06;
  const pos = [];
  const nrm = [];
  const uv = [];
  /** Índices por material. @type {[number[], number[]]} */
  const idx = [[], []];

  /**
   * Un rectángulo: cuatro esquinas (en orden contrario a las agujas visto desde donde apunta la normal) con su uv.
   * @param {0 | 1} mat @param {number[]} n @param {number[][]} corners [x, y, z, u, v] × 4
   */
  const quad = (mat, n, corners) => {
    const base = pos.length / 3;
    for (const [x, y, z, u, v] of corners) {
      pos.push(x, y, z);
      nrm.push(n[0], n[1], n[2]);
      uv.push(u, v);
    }
    idx[mat].push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  /** Cara de arriba entre dos z, mirando al cielo. */
  const topFace = (mat, x0, x1, za, zb, u, v) => {
    const z0 = Math.min(za, zb);
    const z1 = Math.max(za, zb);
    quad(mat, [0, 1, 0], [
      [x0, top, z1, u(x0), v(z1)],
      [x1, top, z1, u(x1), v(z1)],
      [x1, top, z0, u(x1), v(z0)],
      [x0, top, z0, u(x0), v(z0)]
    ]);
  };
  /** Costado a lo largo de x, en z fijo, mirando hacia `nz` (±1). La hilada de arriba empieza en el canto. */
  const sideX = (x0, x1, z, nz, uOf) => {
    const [a, b] = nz > 0 ? [x0, x1] : [x1, x0];
    const v0 = 0;
    const v1 = (top - foot) / REPEAT;
    quad(1, [0, 0, nz], [
      [a, foot, z, uOf(a), v1],
      [b, foot, z, uOf(b), v1],
      [b, top, z, uOf(b), v0],
      [a, top, z, uOf(a), v0]
    ]);
  };
  /** Costado a lo largo de z, en x fijo, mirando hacia `nx` (±1). */
  const sideZ = (x, za, zb, nx) => {
    const z0 = Math.min(za, zb);
    const z1 = Math.max(za, zb);
    const [a, b] = nx > 0 ? [z1, z0] : [z0, z1];
    const v1 = (top - foot) / REPEAT;
    quad(1, [nx, 0, 0], [
      [x, foot, a, a / REPEAT, v1],
      [x, foot, b, b / REPEAT, v1],
      [x, top, b, b / REPEAT, 0],
      [x, top, a, a / REPEAT, 0]
    ]);
  };

  for (const s of town.sidewalks) {
    const { curbZ, dir, parts } = s;
    const uOf = (/** @type {number} */ x) => (x - s.x0) / REPEAT;
    const inner = curbZ + dir * SALENTO_SIDEWALK.curb;
    // Hilada de remate (una fila de la textura) y su canto hacia la calzada
    topFace(1, s.x0, s.x1, curbZ, inner, uOf, (z) => (Math.abs(z - curbZ) / REPEAT));
    sideX(s.x0, s.x1, curbZ, -dir, uOf);
    parts.forEach((/** @type {any} */ p, /** @type {number} */ i) => {
      const back = curbZ + dir * p.depth;
      // Adoquín en espina, de la hilada hasta el fondo (y un poco por dentro de la base de la casa si es más alta)
      topFace(0, p.x0, p.x1, inner, back + dir * p.tuck, uOf, (z) => (z - curbZ) / REPEAT);
      // Canto de atrás, donde no queda metido en la casa
      if (!p.tuck) sideX(p.x0, p.x1, back, dir, uOf);
      // Costados: los dos extremos del andén y los quiebres entre tramos de distinto fondo
      const prev = parts[i - 1];
      const next = parts[i + 1];
      if (!prev) sideZ(p.x0, curbZ, back, -1);
      else if (prev.depth < p.depth) sideZ(p.x0, curbZ + dir * prev.depth, back, -1);
      if (!next) sideZ(p.x1, curbZ, back, 1);
      else if (next.depth < p.depth) sideZ(p.x1, curbZ + dir * next.depth, back, 1);
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex([...idx[0], ...idx[1]]);
  geo.addGroup(0, idx[0].length, 0);
  geo.addGroup(idx[0].length, idx[1].length, 1);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(geo, sidewalkMaterials());
  mesh.name = 'townSidewalks';
  mesh.receiveShadow = true;
  mesh.userData.keepSeparate = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}
