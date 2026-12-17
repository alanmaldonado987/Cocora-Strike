// client/js/world/maleconSouthFeatures.js
// Zona Sur del Gran Malecón del Río: la Avenida del Río propia (sustituye a la del GLB para poder cortarla), los caños
// que cruzan bajo ella con sus puentes de marco rojo (Caño La Campiña fijo y el puente levadizo / batiente que se
// levanta a ratos, con su caseta de control y plumas), la rotonda de la Aleta del Tiburón con su arco de vidrio y el
// suelo de los lotes recortado por los caños. Todas las medidas salen de shared/map/maleconSouthLayout.js, el mismo
// trazado con el que el servidor pone suelo, agua y colisiones.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  SOUTH_ROAD_JOINT,
  southRoadHalfAt,
  southRoadJointT,
  southRoadShiftAt,
  ALETA,
  SOUTH_BANDS,
  SOUTH_BRIDGE,
  SOUTH_CANALS,
  SOUTH_CANAL_BRANCHES,
  southForkFillet,
  SOUTH_PLAZA,
  SOUTH_PROMENADE_END,
  SOUTH_SHORE,
  southBranchFork,
  SOUTH_CANAL_WEST_END,
  aletaCenter,
  aletaPlazaProps,
  isAletaRoadMouth,
  basculeCabin,
  corridorToWorldXZ,
  sampleRoadProfileCz,
  southBasculeState,
  southCanalCenterCx,
  southCanalHalfWidth,
  southPromenadeBands
} from '/shared/map/maleconSouthLayout.js';
import { buildSouthEnd, buildSouthIndustry, buildSouthPlaza } from './maleconSouthIndustry.js';
import { buildSouthCity } from './maleconSouthCity.js';
import { poseBasculeGlb } from './maleconBasculeGlb.js';

const SQRT1_2 = Math.SQRT1_2;
/** Dirección en mundo del eje transversal del corredor (cz): eje de giro del tablero del batiente. */
const CZ_AXIS = new THREE.Vector3(-SQRT1_2, 0, SQRT1_2);
const BRIDGE_RED = '#e0705e';

/**
 * Cinta continua de ancho variable a lo largo del corredor: en cada cx sus bordes los da `band(cx)` ([a, b],
 * desplazamientos cz desde el eje de la avenida, a >= b). Se muestrea cada `step` m. u crece con el ancho (uPerM).
 * Las caras miran hacia fuera (la de arriba al cielo) y la normal de arriba es vertical. cols: columnas de la cara de
 * arriba a lo ancho (con varias, una textura entera a lo ancho no se tuerce donde cambia el ancho: en un trapecio de dos
 * triángulos cada uno interpola la u por su cuenta y las líneas salían en zigzag).
 */
export function buildBandRibbon(profile, band, topY, thickness, repeatLen = 12, uPerM = 0.34, cxFrom = -280, cxTo = 581, step = 2, cols = 1) {
  const positions = [];
  const uvs = [];
  const indices = [];
  let accDist = 0;
  let prev = null;
  let i = 0;
  // Vértices por corte: abajo-izquierda, arriba (cols + 1) y abajo-derecha
  const per = cols + 3;
  const xs = [];
  for (let cx = cxFrom; cx < cxTo - 1e-6; cx += step) xs.push(cx);
  xs.push(cxTo);
  for (const cx of xs) {
    const rCz = sampleRoadProfileCz(profile, cx);
    const [a, b] = band(cx);
    const [lx, lz] = corridorToWorldXZ(cx, rCz + b);
    const [rx, rz] = corridorToWorldXZ(cx, rCz + a);
    const midX = (lx + rx) * 0.5;
    const midZ = (lz + rz) * 0.5;
    if (prev) accDist += Math.hypot(midX - prev[0], midZ - prev[1]);
    prev = [midX, midZ];
    const v = accDist / repeatLen;
    // (uPerM función: u a la medida, p. ej. 1 = la textura entera a lo ancho, para que las líneas sigan al ancho)
    const u = typeof uPerM === 'function' ? uPerM(cx, a - b) : Math.max(0, a - b) * uPerM;
    positions.push(lx, topY - thickness, lz, lx, topY, lz);
    uvs.push(0, v, 0, v);
    for (let k = 1; k < cols; k++) {
      const f = k / cols;
      positions.push(lx + (rx - lx) * f, topY, lz + (rz - lz) * f);
      uvs.push(u * f, v);
    }
    positions.push(rx, topY, rz, rx, topY - thickness, rz);
    uvs.push(u, v, u, v);
    if (i > 0) {
      const b0 = (i - 1) * per;
      const b1 = i * per;
      for (let j = 0; j < per - 1; j++) indices.push(b0 + j, b1 + j + 1, b1 + j, b0 + j, b0 + j + 1, b1 + j + 1);
    }
    i++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let k = 0; k < i; k++) {
    for (let j = 1; j < per - 1; j++) nrm.setXYZ(k * per + j, 0, 1, 0);
  }
  nrm.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Tramos [desde, hasta] de cx entre -280 y 581 sin los cortes dados (p. ej. el tablero del batiente, que va aparte).
 * @param {Array<[number, number]>} cuts
 */
export function cxSpansWithout(cuts, from = -280, to = 581) {
  const sorted = [...cuts].sort((a, b) => a[0] - b[0]);
  const out = [];
  let cur = from;
  for (const [a, b] of sorted) {
    if (b <= cur || a >= to) continue;
    if (a > cur) out.push([cur, Math.min(a, to)]);
    cur = Math.max(cur, b);
  }
  if (cur < to) out.push([cur, to]);
  return out;
}

/** Puntos del arco del redondeo de la punta, de la orilla del brazo (p2) a la de la Campiña (p1), por el lado de la punta. */
function filletArc(FL, n) {
  const [cx, cy] = FL.center;
  const a2 = Math.atan2(FL.p2[1] - cy, FL.p2[0] - cx);
  let a1 = Math.atan2(FL.p1[1] - cy, FL.p1[0] - cx);
  const aTip = Math.atan2(FL.tip[1] - cy, FL.tip[0] - cx);
  // Recorrido de a2 a a1 que pasa por la dirección de la punta
  const norm = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const ccw = norm(a1 - a2);
  const tipOnCcw = norm(aTip - a2) < ccw;
  if (!tipOnCcw) a1 = a2 - norm(a2 - a1);
  else a1 = a2 + ccw;
  const out = [];
  for (let k = 1; k < n; k++) {
    const a = a2 + ((a1 - a2) * k) / n;
    out.push([cx + Math.cos(a) * FL.r, cy + Math.sin(a) * FL.r]);
  }
  return out;
}

/** Tramo del tablero móvil del batiente (entre los dos extremos del marco rojo). */
export function basculeLeafSpan() {
  const c = SOUTH_CANALS.find((k) => k.bascule);
  return c ? [c.cx - c.deckHalf + c.frame, c.cx + c.deckHalf - c.frame] : null;
}

/** Tramo de la rotonda de la Aleta (por donde no pasan el separador ni el andén oeste). */
export function aletaSpan() {
  return [ALETA.cx - ALETA.walkOuterR - 1, ALETA.cx + ALETA.walkOuterR + 1];
}

/**
 * Cinta a lo largo del cauce de un caño (tierra adentro, siguiendo sus curvas): en cada `off` (desde el eje de la
 * avenida) sus bordes en cx los da `edges(off)` ([cxA, cxB], cxA < cxB). Caja de alto `thickness` bajo `topY`.
 */
function buildCanalCourseRibbon(profile, edges, offFrom, offTo, topY, thickness, uvScale = 1 / 22, step = 2) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const offs = [];
  for (let off = offFrom; off < offTo - 1e-6; off += step) offs.push(off);
  offs.push(offTo);
  offs.forEach((off, i) => {
    const [a, b] = edges(off);
    const [ax, az] = corridorToWorldXZ(a, sampleRoadProfileCz(profile, a) + off);
    const [bx, bz] = corridorToWorldXZ(b, sampleRoadProfileCz(profile, b) + off);
    positions.push(ax, topY - thickness, az, ax, topY, az, bx, topY, bz, bx, topY - thickness, bz);
    uvs.push(ax * uvScale, az * uvScale, ax * uvScale, az * uvScale, bx * uvScale, bz * uvScale, bx * uvScale, bz * uvScale);
    if (i > 0) {
      const b0 = (i - 1) * 4;
      const b1 = i * 4;
      indices.push(
        b0, b1 + 1, b1, b0, b0 + 1, b1 + 1,
        b0 + 1, b1 + 2, b1 + 1, b0 + 1, b0 + 2, b1 + 2,
        b0 + 2, b1 + 3, b1 + 2, b0 + 2, b0 + 3, b1 + 3
      );
    }
  });
  // Las caras hacia fuera: si la de arriba mira hacia abajo, invertir todas
  const p = (k) => new THREE.Vector3(positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]);
  const n = new THREE.Vector3().subVectors(p(2), p(1)).cross(new THREE.Vector3().subVectors(p(5), p(1)));
  if (n.y < 0) for (let k = 0; k < indices.length; k += 3) [indices[k + 1], indices[k + 2]] = [indices[k + 2], indices[k + 1]];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  for (let k = 0; k < offs.length; k++) {
    nrm.setXYZ(k * 4 + 1, 0, 1, 0);
    nrm.setXYZ(k * 4 + 2, 0, 1, 0);
  }
  nrm.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Orilla de tierra de un caño: baja en talud desde el pasto hasta meterse en el agua, con la pendiente desigual (donde el
 * agua le ha sacado tierra es más corta). side: hacia dónde queda la tierra (-1 menor cx, +1 mayor cx).
 */
function buildEarthBank(profile, edge, side, offFrom, offTo) {
  const positions = [];
  const colors = [];
  const indices = [];
  const offs = [];
  for (let off = offFrom; off < offTo - 1e-6; off += 2) offs.push(off);
  offs.push(offTo);
  const tones = [new THREE.Color('#6d7a45'), new THREE.Color('#7b6645'), new THREE.Color('#5f4a31'), new THREE.Color('#43351f')];
  offs.forEach((off, i) => {
    const e = edge(off);
    const n = Math.sin(off / 3.1) * 0.6 + Math.sin(off / 1.37 + 2) * 0.4;
    // [metros hacia la tierra, altura]: pasto, borde, media pendiente, bajo el agua
    const cut = [[1, 0.085], [-0.1, 0.125 + 0.03 * n], [-0.45 - 0.2 * n, -0.7], [-1.15 - 0.45 * n, -1.75]];
    cut.forEach(([d, y], k) => {
      const cx = e + side * d;
      const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
      positions.push(x, y, z);
      const c = tones[k];
      const v = 1 + 0.12 * n;
      colors.push(c.r * v, c.g * v, c.b * v);
    });
    if (i > 0) {
      for (let k = 0; k < 3; k++) {
        const a = (i - 1) * 4 + k;
        const b = i * 4 + k;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if (geo.attributes.normal.getY(0) < 0) {
    for (let k = 0; k < indices.length; k += 3) [indices[k + 1], indices[k + 2]] = [indices[k + 2], indices[k + 1]];
    geo.setIndex(indices);
    geo.computeVertexNormals();
  }
  return geo;
}

/**
 * Lámina de agua del río en toda la Zona Sur (una sola, bajo la tierra de las orillas): la del GLB solo cubría una parte y
 * en el resto se veía el fondo liso del horizonte. Con un hueco bajo el skatepark (sus bowls bajan más que el agua).
 */
function buildSouthRiver(profile, waterY) {
  const shape = new THREE.Shape();
  const P = (cx, off) => {
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    return [x, -z];
  };
  const far = -430;
  shape.moveTo(...P(-345, far));
  for (let cx = -345; cx <= 581; cx += 6) shape.lineTo(...P(cx, southPromenadeBands(cx).railCenter + 1.5));
  shape.lineTo(...P(581, southPromenadeBands(581).railCenter + 1.5));
  shape.lineTo(...P(581, far));
  shape.closePath();
  const sk = SOUTH_PLAZA.moved.find((m) => m.id === 'skatepark');
  if (sk) {
    const [c, o] = sk.to;
    const [hc, ho] = [sk.half[0] + 1, sk.half[1] + 1];
    const top = Math.min(o + ho, southPromenadeBands(c).railCenter + 0.5);
    const hole = new THREE.Path();
    hole.moveTo(...P(c - hc, top));
    for (const [a, b] of [[c + hc, top], [c + hc, o - ho], [c - hc, o - ho]]) hole.lineTo(...P(a, b));
    hole.closePath();
    shape.holes.push(hole);
  }
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, waterY - 0.004, 0);
  return geo;
}

function staticMesh(parent, geo, mat, { cast = false } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.castShadow = cast;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  parent.add(m);
  return m;
}

/** Asfalto de la Avenida del Río: 4 carriles, bordes blancos, discontinuas blancas y doble línea amarilla. */
function makeRoadTexture() {
  if (typeof document === 'undefined') return null;
  // 1024 px a lo ancho de la calzada (~72 px/m): grano al azar (sin el patrón de cuadritos) y líneas con borde suave
  const W = 1024;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#45494f';
  g.fillRect(0, 0, W, H);
  let seed = 0x726f6164;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 14000; i++) {
    const l = rnd() < 0.5 ? 40 + rnd() * 25 : 95 + rnd() * 40;
    const r = 0.7 + rnd() * 1.6;
    g.fillStyle = `rgba(${l | 0},${l | 0},${(l + 4) | 0},${0.22 + rnd() * 0.3})`;
    g.fillRect(rnd() * W - r, rnd() * H - r, r * 2, r * 2);
  }
  const u = (m) => ((m + 7.1) / 14.2) * W; // m desde el eje (-7.1 .. 7.1)
  const line = (x, y, w, h) => {
    g.fillRect(x, y, w, h);
  };
  g.filter = 'blur(0.8px)';
  g.fillStyle = '#eef2f6';
  line(u(-6.85) - 6, 0, 12, H);
  line(u(6.85) - 6, 0, 12, H);
  for (const m of [-3.55, 3.55]) for (let y = 0; y < H; y += 256) line(u(m) - 6, y + 16, 12, 88);
  g.fillStyle = '#f5c518';
  line(u(-0.16) - 6, 0, 12, H);
  line(u(0.16) - 6, 0, 12, H);
  g.filter = 'none';
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

/** Fachada de vidrio en retícula del arco de la Aleta del Tiburón. */
function makeGlassGridTexture() {
  if (typeof document === 'undefined') return null;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, '#cfe3f2');
  grad.addColorStop(0.5, '#9fb9cf');
  grad.addColorStop(1, '#dbe9f4');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(70,90,110,0.55)';
  g.lineWidth = 3;
  for (let k = 0; k <= s; k += 32) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k, s);
    g.stroke();
    g.beginPath();
    g.moveTo(0, k);
    g.lineTo(s, k);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Piso radial de la plaza de la Aleta (Foto 1 real): 12 pétalos exteriores rojo terracota / blanco marfil y anillos concéntricos verdes y crema. */
function makeAletaPlazaTexture() {
  if (typeof document === 'undefined') return null;
  const s = 1024;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;
  const h = s / 2;
  const R = (f) => f * h;
  g.fillStyle = '#e7e1d5';
  g.fillRect(0, 0, s, s);
  // Corona exterior de 12 pétalos trapezoidales alternados rojo terracota y blanco marfil (como Foto 1)
  const PETALS = 12;
  for (let i = 0; i < PETALS; i++) {
    const a0 = (i / PETALS) * Math.PI * 2;
    const a1 = ((i + 1) / PETALS) * Math.PI * 2;
    g.fillStyle = i % 2 === 0 ? '#cf6a5a' : '#f5f3ed';
    g.beginPath();
    g.arc(h, h, R(0.975), a0 + 0.012, a1 - 0.012);
    g.arc(h, h, R(0.755), a1 - 0.012, a0 + 0.012, true);
    g.closePath();
    g.fill();
    // Junta radial gris claro entre pétalos
    g.strokeStyle = '#9ca3af';
    g.lineWidth = 3;
    g.stroke();
  }
  // Bordillo circular interior de la corona de pétalos y anillo verde perimetral
  g.strokeStyle = '#8b9197';
  g.lineWidth = R(0.018);
  g.beginPath();
  g.arc(h, h, R(0.745), 0, Math.PI * 2);
  g.stroke();

  // Anillos concéntricos uniformes de césped y senderos crema alrededor del medallón central del monumento (Foto 1)
  for (const [r, w, col] of [
    [0.685, 0.095, '#649a47'],
    [0.595, 0.055, '#e5dfd2'],
    [0.525, 0.068, '#5f9443'],
    [0.455, 0.052, '#dfd8c8'],
    [0.390, 0.058, '#649a47']
  ]) {
    g.strokeStyle = col;
    g.lineWidth = R(w);
    g.beginPath();
    g.arc(h, h, R(r), 0, Math.PI * 2);
    g.stroke();
  }
  // Medallón central circular en piedra clara con junta perimetral oscura
  g.fillStyle = '#ece7db';
  g.beginPath();
  g.arc(h, h, R(0.35), 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#7b8086';
  g.lineWidth = 4;
  g.stroke();

  // Retícula sutil radial/circular de losas (sin líneas rectas cartesianas que rompan la forma circular)
  g.strokeStyle = 'rgba(110,104,94,0.16)';
  g.lineWidth = 1.5;
  for (const r of [0.14, 0.24, 0.35, 0.455, 0.595, 0.745, 0.975]) {
    g.beginPath();
    g.arc(h, h, R(r), 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath();
    g.moveTo(h + Math.cos(a) * R(0.14), h + Math.sin(a) * R(0.14));
    g.lineTo(h + Math.cos(a) * R(0.745), h + Math.sin(a) * R(0.745));
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Anillo vial de la rotonda: asfalto continuo, línea blanca interior, línea discontinua central, dos cebras reales y
 * línea blanca exterior ABIERTA exactamente en las 4 bocas viales para no cortar ni comerse las líneas de las calles.
 * Nota de mapeo UV de CircleGeometry (tras rotateX(-π/2)): en el grupo local (+Z = +cx norte, +X = -cz río), un ángulo
 * de lienzo `aCanvas` corresponde al ángulo de corredor `angCorr = -(aCanvas + π/2)`.
 */
function makeRingRoadTexture() {
  if (typeof document === 'undefined') return null;
  const s = 1024;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (!g) return null;
  const h = s / 2;
  const R = (m) => (m / ALETA.ringOuterR) * h;
  g.fillStyle = '#43474d';
  g.fillRect(0, 0, s, s);
  // Grano fino de asfalto uniforme con las vías de empalme
  let seed = 0x616c6574;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 9000; i++) {
    const l = rnd() < 0.5 ? 42 + rnd() * 20 : 88 + rnd() * 32;
    g.fillStyle = `rgba(${l | 0},${l | 0},${(l + 3) | 0},0.22)`;
    g.fillRect(rnd() * s, rnd() * s, 2.2, 2.2);
  }

  g.strokeStyle = '#f1f5f9';
  g.lineWidth = 5;
  // Línea blanca interior (junto al bordillo de la plaza central)
  g.beginPath();
  g.arc(h, h, R(ALETA.plazaR + 0.4), 0, Math.PI * 2);
  g.stroke();

  // Línea blanca exterior dibujada SOLO en los tramos de andén (interrumpida limpiamente en las 4 bocas viales)
  const rOut = R(ALETA.ringOuterR - 0.35);
  const STEPS = 360;
  let drawing = false;
  g.beginPath();
  for (let i = 0; i <= STEPS; i++) {
    const aCanvas = (i / STEPS) * Math.PI * 2;
    const angCorr = aCanvas - Math.PI * 0.5;
    const open = isAletaRoadMouth(angCorr, 0.02);
    const px = h + Math.cos(aCanvas) * rOut;
    const py = h + Math.sin(aCanvas) * rOut;
    if (!open) {
      if (!drawing) {
        g.moveTo(px, py);
        drawing = true;
      } else {
        g.lineTo(px, py);
      }
    } else {
      drawing = false;
    }
  }
  g.stroke();

  // Línea blanca discontinua divisoria de los 2 carriles del anillo
  g.setLineDash([22, 24]);
  g.beginPath();
  g.arc(h, h, R((ALETA.plazaR + ALETA.ringOuterR) / 2), 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);

  // Cebras peatonales en las ubicaciones reales de la Foto 1 y Foto 2 (noreste hacia la plazoleta y sureste junto al parqueadero)
  g.fillStyle = '#f8fafc';
  for (const angCorr of [-0.88, -2.36]) {
    const aCanvas = angCorr + Math.PI * 0.5;
    g.save();
    g.translate(h, h);
    g.rotate(aCanvas);
    for (let k = -3; k <= 3; k++) {
      g.fillRect(R(ALETA.plazaR + 0.9), k * 13 - 4.5, R(ALETA.ringOuterR - 0.9) - R(ALETA.plazaR + 0.9), 8.5);
    }
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Suelo de los lotes del lado ciudad, recortado por los caños: piezas entre caño y caño desde el borde de la avenida
 * (lado río) hasta tierra adentro.
 */
export function buildSouthGround(profile, material) {
  /** Polígono (cx, off) del corredor → forma en el plano del suelo. */
  const shapeFrom = (pts) => {
    const shape = new THREE.Shape();
    pts.forEach(([cx, off], i) => {
      const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    return shape;
  };
  const cuts = SOUTH_CANALS.map((c) => [c.cx - c.halfWater, c.cx + c.halfWater]);
  const pieces = [];
  const END = SOUTH_CANAL_WEST_END;
  // Orilla de un caño que limita la pieza, siguiendo su cauce (side -1: orilla de menor cx, +1: de mayor cx)
  const bankOf = (cxAtRoad, side) => SOUTH_CANALS.find((c) => Math.abs(c.cx + side * c.halfWater - cxAtRoad) < 1e-6);
  const bank = (c, side, off) => southCanalCenterCx(c, off) + side * southCanalHalfWidth(c, off);
  const pieceSpans = cxSpansWithout(cuts, -390, 600);
  for (const [a, b] of pieceSpans) {
    const shape = new THREE.Shape();
    const pts = [];
    for (let cx = a; cx < b; cx += 4) pts.push([cx, -6]);
    const right = bankOf(b, -1);
    const left = bankOf(a, 1);
    // Borde de mayor cx: hacia tierra adentro por la orilla del caño (o recto en el extremo)
    for (let off = -6; off < END; off += 2) pts.push([right ? bank(right, -1, off) : b, off]);
    pts.push([right ? bank(right, -1, END) : b, END]);
    // Lado de menor cx; si de esa orilla sale el brazo del caño, primero por la orilla del brazo hasta donde se separa
    const branch = left ? SOUTH_CANAL_BRANCHES.find((br) => left.id === 'campina' && br.id.startsWith('campina')) : null;
    if (branch) {
      const fork = southBranchFork(branch);
      const bHi = (off) => southCanalCenterCx(branch, off) + southCanalHalfWidth(branch, off);
      for (let off = END; off > fork.off1; off -= 2) pts.push([bHi(off), off]);
      for (let off = fork.off1; off > -6; off -= 2) pts.push([bank(left, 1, off), off]);
      // Cuña entre el caño y su brazo
      const bLo = (off) => southCanalCenterCx(branch, off) - southCanalHalfWidth(branch, off);
      // Cuña: orilla de la Campiña tierra adentro desde donde la toca el arco (p1), el fondo, y la orilla del brazo de
      // vuelta hasta donde la toca el arco (p2); la punta la cierra el arco del redondeo (la tierra no tiene punta)
      const FL = southForkFillet();
      const wedge = [];
      for (let off = Math.ceil(FL.p1[1]); off < END; off += 2) wedge.push([bank(left, 1, off), off]);
      wedge.push([bank(left, 1, END), END], [bLo(END), END]);
      for (let off = END - 2; off > FL.p2[1]; off -= 2) wedge.push([bLo(off), off]);
      const kept = wedge;
      const arc = filletArc(FL, 12);
      pieces.push(shapeFrom([FL.p1, ...kept, FL.p2, ...arc]));
    } else {
      pts.push([left ? bank(left, 1, END) : a, END]);
      for (let off = END - 2; off > -6; off -= 2) pts.push([left ? bank(left, 1, off) : a, off]);
    }
    pts.forEach(([cx, off], i) => {
      const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    pieces.push(shape);
  }
  // Tierra del lado río con las orillas reales: el césped entre los puentes, la franja al sur del levadizo y el parche
  // del fondo rodeado de río
  const S = SOUTH_SHORE;
  pieces.push(shapeFrom(S.mid));
  {
    const southInland = [];
    for (let cx = S.south[0][0]; cx > S.south[S.south.length - 1][0]; cx -= 4) southInland.push([cx, -4.8]);
    southInland.push([S.south[S.south.length - 1][0], -4.8]);
    pieces.push(shapeFrom([...southInland, ...[...S.south].reverse()]));
  }
  pieces.push(shapeFrom(S.patch));
  // Plaza entre la Campiña y la Calle 72, con un hueco bajo el skatepark (sus bowls bajan del suelo)
  const plaza = shapeFrom(S.plaza);
  const sk = SOUTH_PLAZA.moved.find((m) => m.id === 'skatepark');
  if (sk) {
    const [c, o] = sk.to;
    const [hc, ho] = sk.half;
    const hole = shapeFrom([[c - hc, o + ho], [c + hc, o + ho], [c + hc, o - ho], [c - hc, o - ho]]);
    plaza.holes.push(new THREE.Path(hole.getPoints()));
  }
  pieces.push(plaza);
  // Donde los caños se pierden, tierra de lado a lado
  {
    const shape = new THREE.Shape();
    [[-390, END - 0.5], [600, END - 0.5], [600, END + 4], [-390, END + 4]].forEach(([cx, off], i) => {
      const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    pieces.push(shape);
  }
  for (let k = 0; k < pieces.length; k++) {
    const geo = new THREE.ShapeGeometry(pieces[k]);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0.06, 0);
    // UV en metros / 6 para que la textura del pasto no se estire
    const pos = geo.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / 6;
      uv[i * 2 + 1] = pos.getZ(i) / 6;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    pieces[k] = geo;
  }
  const merged = mergeGeometries(pieces, false);
  for (const g of pieces) g.dispose();
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = 'SouthCleanPastureTerrain';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

/**
 * Construye la avenida propia, los caños, los puentes, el batiente y la Aleta. Devuelve lo que se anima.
 * @param {THREE.Group} parent
 * @param {any} data maleconData del sector sur
 * @param {{ waterMat: THREE.Material, paverMat: THREE.Material, curbMat: THREE.Material, cycleMat: THREE.Material, lawnMat: THREE.Material }} mats
 */
export function buildSouthFeatures(parent, data, mats) {
  const profile = data.roadProfile;
  const bands = (cx) => southPromenadeBands(cx);
  const leaf = basculeLeafSpan();
  const aleta = aletaSpan();
  const roadMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: makeRoadTexture(), roughness: 0.9, metalness: 0.03 });
  roadMat.userData.asphalt = true;
  const redMat = new THREE.MeshStandardMaterial({ color: BRIDGE_RED, roughness: 0.62, metalness: 0.08 });
  // De las dos caras: desde el agua, bajo el puente, se ve el tablero por debajo (no el cielo a través)
  const concreteMat = new THREE.MeshStandardMaterial({ color: '#9a9d9f', roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide });
  const bankMat = new THREE.MeshStandardMaterial({ color: '#7c7468', roughness: 0.95, metalness: 0 });
  const railMat = new THREE.MeshStandardMaterial({ color: '#5f666e', roughness: 0.45, metalness: 0.72 });
  const earthMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });

  // 1. Avenida del Río propia: llega hasta la orilla norte del Puente Levadizo; al sur del puente (-170.5) arranca
  // directamente la bifurcación curva de 4 carriles con isleta amarilla hacia la rotonda de la Aleta (maleconSouthIndustry.js)
  const southStraightStart = leaf ? leaf[1] : SOUTH_PROMENADE_END;
  for (const [a, b] of cxSpansWithout(leaf ? [leaf] : [], southStraightStart, 581)) {
    // (con su ancho: se angosta y se corre al llegar a la unión con el Norte, hasta su calzada; la textura entera a lo
    // ancho, las líneas se acomodan y caen en las del Norte. 12 columnas y cortes cada metro: sin zigzag en el angostamiento)
    const band = (cx) => [southRoadShiftAt(cx) + southRoadHalfAt(cx), southRoadShiftAt(cx) - southRoadHalfAt(cx)];
    staticMesh(parent, buildBandRibbon(profile, band, 0.27, 0.3, 12, () => 1, a, b, 1, 12), roadMat);
  }
  // Donde la calzada se angosta, los bordillos la siguen (y se ensanchan hasta el del Norte, 1.05 m) y el andén llena
  // hasta ellos (no queda un hueco). Antes del angostamiento son el bordillo oeste y el separador de siempre.
  {
    const J = SOUTH_ROAD_JOINT;
    const sepOuter = SOUTH_BANDS.separatorCenter - SOUTH_BANDS.separatorWidth * 0.5;
    const sepInner = SOUTH_BANDS.separatorCenter + SOUTH_BANDS.separatorWidth * 0.5;
    const edgeHi = (cx) => southRoadShiftAt(cx) + southRoadHalfAt(cx);
    const edgeLo = (cx) => southRoadShiftAt(cx) - southRoadHalfAt(cx);
    staticMesh(parent, buildBandRibbon(profile, (cx) => [7.33, Math.min(7.1, edgeHi(cx))], 0.31, 0.22, 3.2, 0.34, J.from, 581, 1), mats.paverMat);
    staticMesh(parent, buildBandRibbon(profile, (cx) => [Math.max(-7.1, edgeLo(cx)), sepOuter], 0.31, 0.22, 3.2, 0.34, J.from, 581, 1), mats.paverMat);
    const westCurb = (cx) => {
      const t = southRoadJointT(cx);
      const inner = edgeHi(cx) - (SOUTH_BANDS.roadHalf - 6.97) * (1 - t);
      return [inner + 0.36 + (J.curb - 0.36) * t, inner];
    };
    const riverCurb = (cx) => {
      const t = southRoadJointT(cx);
      const inner = edgeLo(cx) + (sepInner + SOUTH_BANDS.roadHalf) * (1 - t);
      return [inner, inner - SOUTH_BANDS.separatorWidth - (J.curb - SOUTH_BANDS.separatorWidth) * t];
    };
    staticMesh(parent, buildBandRibbon(profile, westCurb, 0.36, 0.2, 8, 1, J.from, 581, 1), mats.curbMat);
    staticMesh(parent, buildBandRibbon(profile, riverCurb, 0.39, 0.22, 8, 1, J.from, 581, 1), mats.curbMat);
  }

  // 2. Caños: agua (la del Magdalena, misma textura animada), orillas de concreto y la parte de abajo del tablero
  /** @type {{ bascule: any, nightMats: any[], rides?: { update: (t: number) => void } }} */
  const animated = { bascule: null, nightMats: [] };
  const canalWaterMat = mats.waterMat;
  for (const c of SOUTH_CANALS) {
    const rail = (cx) => bands(cx).railCenter;
    // Agua del caño, desde el río hasta tierra adentro, siguiendo su cauce (serpentea como el real)
    const center = (off) => southCanalCenterCx(c, off);
    const half = (off) => southCanalHalfWidth(c, off);
    staticMesh(
      parent,
      buildCanalCourseRibbon(profile, (off) => [center(off) - half(off), center(off) + half(off)], rail(c.cx) - 0.5, SOUTH_CANAL_WEST_END, data.waterY ?? -1.38, 0.01),
      canalWaterMat
    );
    // Orillas: muros de contención a ambos lados del agua, desde la boca en el río (donde se corta el malecón) hasta
    // tierra adentro; la del lado del brazo se abre donde este se separa
    const branch = SOUTH_CANAL_BRANCHES.find((b) => c.id === 'campina' && b.id.startsWith('campina'));
    const fork = branch ? southBranchFork(branch) : null;
    const FL = branch ? southForkFillet() : null;
    for (const side of [-1, 1]) {
      const edge = (off) => center(off) + side * half(off);
      const spans = side > 0 && fork ? [[rail(c.cx) - 0.5, fork.off1], [FL.p1[1], SOUTH_CANAL_WEST_END]] : [[rail(c.cx) - 0.5, SOUTH_CANAL_WEST_END]];
      // Muro de obra en la boca y bajo el puente; tierra adentro, orilla de tierra
      const works = SOUTH_BANDS.westWalkOuter + 8;
      for (const [o0, o1] of spans) {
        if (o0 < works) staticMesh(parent, buildCanalCourseRibbon(profile, (off) => [edge(off) - 0.3, edge(off) + 0.3], o0, works, 0.34, 3.1, 0.1, 1.5), bankMat);
        staticMesh(parent, buildEarthBank(profile, edge, side, Math.max(o0, works), o1), earthMat);
      }
    }
    if (branch && fork) {
      const bc = (off) => southCanalCenterCx(branch, off);
      const bh = (off) => southCanalHalfWidth(branch, off);
      staticMesh(parent, buildCanalCourseRibbon(profile, (off) => [bc(off) - bh(off), bc(off) + bh(off)], branch.from, SOUTH_CANAL_WEST_END, (data.waterY ?? -1.38) + 0.002, 0.01), canalWaterMat);
      staticMesh(parent, buildEarthBank(profile, (off) => bc(off) + bh(off), 1, fork.off1, SOUTH_CANAL_WEST_END), earthMat);
      const lo = (off) => bc(off) - bh(off);
      // (arranca donde termina el arco de la punta y en 2 m llega a su orilla: no queda una muesca entre los dos)
      const loFromTip = (off) => {
        const t = Math.min(1, Math.max(0, (off - FL.p2[1]) / 2));
        return FL.p2[0] + (lo(off) - FL.p2[0]) * t;
      };
      staticMesh(parent, buildEarthBank(profile, loFromTip, -1, FL.p2[1], SOUTH_CANAL_WEST_END), earthMat);
      // Redondeo de la punta: agua en el hueco (punta → arco) y muro curvo de orilla a lo largo del arco
      const arcPts = filletArc(FL, 16);
      const W = (p) => corridorToWorldXZ(p[0], sampleRoadProfileCz(profile, p[0]) + p[1]);
      // El agua va bajo el suelo: un disco sobre la punta solo se ve en el hueco (la tierra tapa el resto)
      const reach = Math.hypot(FL.center[0] - FL.tip[0], FL.center[1] - FL.tip[1]) + FL.r;
      const [tx, tz] = W(FL.tip);
      const wg = new THREE.CircleGeometry(reach, 40);
      wg.rotateX(-Math.PI / 2);
      wg.translate(tx, (data.waterY ?? -1.38) + 0.001, tz);
      staticMesh(parent, wg, canalWaterMat);
      const arcPieces = [];
      const ring = [FL.p2, ...arcPts, FL.p1];
      for (let n = 0; n < ring.length - 1; n++) {
        const [x0, z0] = W(ring[n]);
        const [x1, z1] = W(ring[n + 1]);
        const len = Math.hypot(x1 - x0, z1 - z0);
        const g = new THREE.BoxGeometry(len + 0.2, 3.1, 0.6);
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0)).setPosition((x0 + x1) / 2, 0.1 - 1.55, (z0 + z1) / 2));
        arcPieces.push(g);
      }
      if (arcPieces.length) staticMesh(parent, mergeGeometries(arcPieces, false), new THREE.MeshStandardMaterial({ color: '#66502f', roughness: 1, metalness: 0 }));
    }
    // Losa inferior del tablero (concreto) y extremos del marco rojo a ras de la vía: solo el puente (la avenida y sus
    // andenes), el malecón no pasa por encima
    const deckBand = () => [SOUTH_BANDS.westWalkOuter + 0.9, SOUTH_BRIDGE.parapetOuter - 0.3];
    // Piezas del batiente hechas con código: se esconden si carga el modelo del puente levadizo (maleconBasculeGlb.js)
    /** @type {THREE.Object3D[]} */
    const codeParts = [];
    const part = (m) => {
      if (c.bascule) codeParts.push(m);
      return m;
    };
    const fixedSpans = c.bascule
      ? [[c.cx - c.deckHalf, c.cx - c.deckHalf + c.frame], [c.cx + c.deckHalf - c.frame, c.cx + c.deckHalf]]
      : [[c.cx - c.deckHalf, c.cx + c.deckHalf]];
    for (const [a, b] of fixedSpans) part(staticMesh(parent, buildBandRibbon(profile, deckBand, 0.12, 1.25, 10, 0.1, a, b, 1), concreteMat));
    for (const [a, b] of [[c.cx - c.deckHalf, c.cx - c.deckHalf + c.frame], [c.cx + c.deckHalf - c.frame, c.cx + c.deckHalf]]) {
      part(staticMesh(parent, buildBandRibbon(profile, deckBand, 0.285, 0.2, 10, 0.1, a, b, 0.5), redMat));
    }
    // Lados largos del marco rojo (pretiles): lado ciudad y lado río, de estribo a estribo
    for (const band of [
      () => [SOUTH_BANDS.westWalkOuter + 0.9, SOUTH_BANDS.westWalkOuter],
      () => [SOUTH_BRIDGE.walkEdge, SOUTH_BRIDGE.parapetOuter]
    ]) {
      const spans = c.bascule
        ? [[c.cx - c.deckHalf, c.cx - c.deckHalf + c.frame], [c.cx + c.deckHalf - c.frame, c.cx + c.deckHalf]]
        : [[c.cx - c.deckHalf, c.cx + c.deckHalf]];
      for (const [a, b] of spans) part(staticMesh(parent, buildBandRibbon(profile, band, 1.35, 2.6, 10, 0.1, a, b, 1), redMat, { cast: true }));
    }
    // Andén del puente del lado río (donde el malecón se corta, sobre el agua)
    if (!c.bascule) {
      const sepOuter = SOUTH_BANDS.separatorCenter - SOUTH_BANDS.separatorWidth * 0.5;
      staticMesh(parent, buildBandRibbon(profile, () => [sepOuter, SOUTH_BRIDGE.walkEdge], 0.32, 0.22, 3.2, 0.34, c.cx - c.halfWater - 0.1, c.cx + c.halfWater + 0.1, 1), mats.paverMat);
    }
    if (c.bascule) {
      animated.bascule = buildBascule(parent, data, c, { roadMat, redMat, concreteMat, railMat, ...mats });
      animated.bascule.codeParts.push(...codeParts);
    }
  }

  // 3. Rotonda de la Aleta del Tiburón
  animated.nightMats.push(...buildAleta(parent, profile, mats));

  // 3b. Río de toda la zona: una sola lámina con la misma agua animada del Magdalena
  staticMesh(parent, buildSouthRiver(profile, data.waterY ?? -1.38), canalWaterMat);

  // 4. Zona de bodegas (se puede entrar), vías internas, patios, planta y montañas de arena
  buildSouthIndustry(parent, profile);
  // 5. Al sur de la Aleta y boca del caño: bifurcación curva, plazoleta con 2 pérgolas, parqueadero diagonal y sendero
  buildSouthEnd(parent, profile, { bankMat, paverMat: mats.paverMat, curbMat: mats.curbMat, lawnMat: mats.lawnMat });
  // 6. Plaza entre la Campiña y la Calle 72: los 4 locales con mesas afuera (lo del Central lo trae el cargador)
  buildSouthPlaza(parent, profile);
  // 7. Lado ciudad entre la Calle 69 y la 72: construcción, contenedores y parque de diversiones (con sus atracciones)
  animated.rides = buildSouthCity(parent, profile);
  return { animated, cuts: { leaf, aleta } };
}

/** Tablero móvil del batiente (gira sobre su extremo norte), caseta roja de control y plumas de las dos entradas. */
function buildBascule(parent, data, c, mats) {
  const profile = data.roadProfile;
  const [a, b] = basculeLeafSpan();
  const hingeCx = b;
  const [hx, hz] = corridorToWorldXZ(hingeCx, sampleRoadProfileCz(profile, hingeCx));
  const hinge = new THREE.Vector3(hx, 0.3, hz);
  const pivot = new THREE.Group();
  pivot.name = 'BatienteTablero';
  pivot.position.copy(hinge);
  parent.add(pivot);
  const leafMesh = (geo, mat) => {
    geo.translate(-hinge.x, -hinge.y, -hinge.z);
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    m.castShadow = true;
    pivot.add(m);
    return m;
  };
  const bands = (cx) => southPromenadeBands(cx);
  leafMesh(buildBandRibbon(profile, () => [SOUTH_BANDS.roadHalf, -SOUTH_BANDS.roadHalf], 0.27, 0.3, 12, 1 / 14.2, a, b, 1), mats.roadMat);
  // Solo el puente: calzada, separador, andenes y pretiles rojos (el malecón no pasa por encima)
  const sepOuter = SOUTH_BANDS.separatorCenter - SOUTH_BANDS.separatorWidth * 0.5;
  leafMesh(buildBandRibbon(profile, (cx) => bands(cx).separator, 0.39, 0.22, 8, 1, a, b, 1), mats.curbMat);
  leafMesh(buildBandRibbon(profile, () => [sepOuter, SOUTH_BRIDGE.walkEdge], 0.32, 0.22, 3.2, 0.34, a, b, 1), mats.paverMat);
  leafMesh(buildBandRibbon(profile, () => [7.33, 6.97], 0.36, 0.2, 8, 1, a, b, 1), mats.curbMat);
  leafMesh(buildBandRibbon(profile, () => [SOUTH_BANDS.westWalkOuter, 7.33], 0.31, 0.22, 3.2, 0.34, a, b, 1), mats.paverMat);
  // Losa del tablero y pretiles rojos que suben con él
  const deckEdge = SOUTH_BRIDGE.parapetOuter - 0.3;
  leafMesh(buildBandRibbon(profile, () => [SOUTH_BANDS.westWalkOuter + 0.9, deckEdge], 0.1, 0.9, 10, 0.1, a, b, 1), mats.concreteMat);
  for (const band of [() => [SOUTH_BANDS.westWalkOuter + 0.9, SOUTH_BANDS.westWalkOuter], () => [SOUTH_BRIDGE.walkEdge, SOUTH_BRIDGE.parapetOuter]]) {
    leafMesh(buildBandRibbon(profile, band, 1.35, 1.05, 10, 0.1, a, b, 1), mats.redMat);
  }
  // Junta roja en el extremo libre (se ve al levantarse)
  leafMesh(buildBandRibbon(profile, () => [SOUTH_BANDS.westWalkOuter + 0.9, deckEdge], 0.3, 1.1, 10, 0.1, a, a + 0.6, 0.6), mats.redMat);

  // Caseta roja de control (foto): bloque rojo, frente de vidrio oscuro y puerta de lamas
  const cab = basculeCabin(profile);
  const cabin = new THREE.Group();
  cabin.position.set(cab.x, 0.08, cab.z);
  const yaw = Math.atan2(...corridorDirXZ(profile, cab.cx));
  cabin.rotation.y = yaw;
  const body = new THREE.Mesh(new THREE.BoxGeometry(cab.hz * 2, cab.h, cab.hx * 2), mats.redMat);
  body.position.y = cab.h / 2;
  body.castShadow = true;
  cabin.add(body);
  const glassMat = new THREE.MeshStandardMaterial({ color: '#1f2b38', roughness: 0.15, metalness: 0.6 });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.06, cab.h * 0.62, cab.hx * 1.1), glassMat);
  // Frente de vidrio y puerta hacia la avenida (+x local mira hacia la vía)
  glass.position.set(cab.hz + 0.02, cab.h * 0.42, -cab.hx * 0.35);
  cabin.add(glass);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.06, cab.h * 0.6, 0.9), new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: 0.5, metalness: 0.5 }));
  door.position.set(cab.hz + 0.02, cab.h * 0.3, cab.hx * 0.55);
  cabin.add(door);
  parent.add(cabin);
  const codeParts = [pivot, cabin];

  // Plumas (barreras) en las dos entradas, una por calzada, y semáforos de aviso intermitentes
  const barriers = [];
  const lightMat = new THREE.MeshStandardMaterial({ color: '#7f1d1d', emissive: '#ff2a2a', emissiveIntensity: 0, roughness: 0.4 });
  const armGeo = new THREE.BoxGeometry(0.12, 0.12, 6.6);
  armGeo.translate(0, 0, 3.3);
  const stripeTex = (() => {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = 16;
    cv.height = 128;
    const g = cv.getContext('2d');
    if (!g) return null;
    for (let y = 0; y < 128; y += 32) {
      g.fillStyle = '#f8fafc';
      g.fillRect(0, y, 16, 16);
      g.fillStyle = '#dc2626';
      g.fillRect(0, y + 16, 16, 16);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const armMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: stripeTex, roughness: 0.5 });
  const postMat = new THREE.MeshStandardMaterial({ color: '#4b5158', roughness: 0.45, metalness: 0.6 });
  for (const [cx, side] of [
    // Se maneja por la derecha: quien llega por el norte va por el lado río y quien llega por el sur por el lado ciudad
    [c.cx + c.deckHalf + 3.5, -1],
    [c.cx - c.deckHalf - 3.5, 1]
  ]) {
    // La pluma sale del borde de la calzada de llegada hacia el eje
    const off = side > 0 ? 7.3 : -7.3;
    const [px, pz] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
    const holder = new THREE.Group();
    holder.position.set(px, 0.3, pz);
    // Apunta hacia el eje de la avenida (dirección -cz o +cz en mundo)
    holder.rotation.y = Math.atan2(-side * CZ_AXIS.x, -side * CZ_AXIS.z);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.1, 0.35), postMat);
    post.position.y = 0.55;
    holder.add(post);
    const armPivot = new THREE.Group();
    armPivot.position.y = 1.0;
    const arm = new THREE.Mesh(armGeo, armMat);
    armPivot.add(arm);
    holder.add(armPivot);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), lightMat);
    lamp.position.set(0, 1.35, 0);
    holder.add(lamp);
    parent.add(holder);
    barriers.push({ armPivot, cur: -Math.PI / 2 });
    armPivot.rotation.x = -Math.PI / 2;
  }
  return { pivot, axis: CZ_AXIS.clone(), barriers, lightMat, curAngle: 0, codeParts, glb: null };
}

/** Dirección en mundo (dx, dz) de la avenida en cx. */
function corridorDirXZ(profile, cx) {
  const [x0, z0] = corridorToWorldXZ(cx - 1, sampleRoadProfileCz(profile, cx - 1));
  const [x1, z1] = corridorToWorldXZ(cx + 1, sampleRoadProfileCz(profile, cx + 1));
  return [x1 - x0, z1 - z0];
}

/**
 * Anima el batiente: plumas, luces intermitentes y el tablero. `state` es el del mando que decide el servidor
 * (southContext.basculeState()); sin él, el ciclo por reloj de antes.
 */
export function updateSouthBascule(bascule, clockSec, dt, state = null) {
  if (!bascule) return;
  const st = state || southBasculeState(clockSec);
  if (Math.abs(st.angle - bascule.curAngle) > 1e-4) {
    bascule.curAngle = st.angle;
    // El extremo libre (sur) sube: giro alrededor del eje transversal en la bisagra
    bascule.pivot.quaternion.setFromAxisAngle(bascule.axis, -st.angle);
  }
  if (bascule.glb) poseBasculeGlb(bascule.glb, st.angle);
  const target = st.barriersDown ? 0 : -Math.PI / 2;
  for (const b of bascule.barriers) {
    if (Math.abs(b.cur - target) > 1e-3) {
      b.cur += (target - b.cur) * Math.min(1, dt * 3);
      b.armPivot.rotation.x = b.cur;
    }
  }
  const blink = st.barriersDown && Math.floor(clockSec * 2.5) % 2 === 0;
  bascule.lightMat.emissiveIntensity = blink ? 2.2 : 0;
}

/** Rotonda de la Aleta del Tiburón: plaza elevada, anillo vial, andén, arco de vidrio, árboles y bancas. */
function buildAleta(parent, profile, mats) {
  const [acx, acz] = aletaCenter(profile);
  const [wx, wz] = corridorToWorldXZ(acx, acz);
  const [dx, dz] = corridorDirXZ(profile, acx);
  const yaw = Math.atan2(dx, dz);
  const root = new THREE.Group();
  root.name = 'AletaDelTiburon';
  root.position.set(wx, 0, wz);
  root.rotation.y = yaw;
  parent.add(root);

  // Anillo vial continuo a cota unificada (ALETA.ringTop = 0.30 m)
  const ringGeo = new THREE.CircleGeometry(ALETA.ringOuterR, 112);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: makeRingRoadTexture(), roughness: 0.9 });
  ringMat.userData.asphalt = true;
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = ALETA.ringTop;
  ring.receiveShadow = true;
  root.add(ring);

  // Andén exterior y bordillo SOLO en los 4 arcos entre bocas viales (nunca atraviesa las calles ni se come sus líneas)
  {
    const SEG = 180;
    const arcs = [];
    let startIdx = null;
    for (let i = 0; i <= SEG; i++) {
      const ang = -Math.PI + (i / SEG) * Math.PI * 2;
      const open = i < SEG && isAletaRoadMouth(ang, 0.015);
      if (!open && startIdx === null) startIdx = i;
      else if ((open || i === SEG) && startIdx !== null) {
        const a0 = -Math.PI + (startIdx / SEG) * Math.PI * 2;
        const a1 = -Math.PI + (i / SEG) * Math.PI * 2;
        if (a1 - a0 > 0.06) arcs.push([a0, a1]);
        startIdx = null;
      }
    }
    const rIn = ALETA.ringOuterR;
    const rOut = ALETA.walkOuterR;
    const walkTop = ALETA.walkTop;
    const walkBot = 0.05;
    for (const [a0, a1] of arcs) {
      // Construir el arco con extremos redondeados en el marco local de root (+Z = +cx, -X = +cz)
      const shape = new THREE.Shape();
      const n = Math.max(8, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 96));
      const pt = (r, a) => [-Math.sin(a) * r, -Math.cos(a) * r]; // Shape (x, y) -> tras rotateX(-π/2) queda (x, 0, -y) = (-sin·r, 0, cos·r)
      const midR = (rIn + rOut) * 0.5;
      const capR = (rOut - rIn) * 0.5;
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        const [sx, sy] = pt(rOut, a);
        if (i === 0) shape.moveTo(sx, sy);
        else shape.lineTo(sx, sy);
      }
      // Punta redondeada en a1
      const [c1x, c1y] = pt(midR, a1);
      const baseAng1 = Math.atan2(pt(rOut, a1)[1] - c1y, pt(rOut, a1)[0] - c1x);
      for (let k = 1; k < 6; k++) {
        const ca = baseAng1 - (Math.PI * k) / 6;
        shape.lineTo(c1x + Math.cos(ca) * capR, c1y + Math.sin(ca) * capR);
      }
      for (let i = n; i >= 0; i--) {
        const a = a0 + ((a1 - a0) * i) / n;
        const [sx, sy] = pt(rIn, a);
        shape.lineTo(sx, sy);
      }
      // Punta redondeada en a0
      const [c0x, c0y] = pt(midR, a0);
      const baseAng0 = Math.atan2(pt(rIn, a0)[1] - c0y, pt(rIn, a0)[0] - c0x);
      for (let k = 1; k < 6; k++) {
        const ca = baseAng0 - (Math.PI * k) / 6;
        shape.lineTo(c0x + Math.cos(ca) * capR, c0y + Math.sin(ca) * capR);
      }
      shape.closePath();

      const walkArcGeo = new THREE.ExtrudeGeometry(shape, { depth: walkTop - walkBot, bevelEnabled: false, curveSegments: 12 });
      walkArcGeo.rotateX(-Math.PI / 2);
      walkArcGeo.translate(0, walkBot, 0);
      const wp = walkArcGeo.attributes.position;
      const wuv = walkArcGeo.attributes.uv;
      for (let i = 0; i < wp.count; i++) wuv.setXY(i, wp.getX(i) * 0.34, wp.getZ(i) / 3.2);
      wuv.needsUpdate = true;
      const walkMesh = new THREE.Mesh(walkArcGeo, mats.paverMat);
      walkMesh.receiveShadow = true;
      root.add(walkMesh);

      // Bordillo gris claro a lo largo del borde interior del arco de andén
      const curbShape = new THREE.Shape();
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        const [sx, sy] = pt(rIn + 0.28, a);
        if (i === 0) curbShape.moveTo(sx, sy);
        else curbShape.lineTo(sx, sy);
      }
      for (let i = n; i >= 0; i--) {
        const a = a0 + ((a1 - a0) * i) / n;
        const [sx, sy] = pt(rIn - 0.04, a);
        curbShape.lineTo(sx, sy);
      }
      curbShape.closePath();
      const curbGeo = new THREE.ExtrudeGeometry(curbShape, { depth: walkTop + 0.015 - (ALETA.ringTop - 0.02), bevelEnabled: false });
      curbGeo.rotateX(-Math.PI / 2);
      curbGeo.translate(0, ALETA.ringTop - 0.02, 0);
      root.add(new THREE.Mesh(curbGeo, mats.curbMat));
    }
  }

  // Plaza elevada con su bordillo
  const plazaSide = new THREE.Mesh(new THREE.CylinderGeometry(ALETA.plazaR, ALETA.plazaR + 0.05, 0.4, 96, 1, true), mats.curbMat);
  plazaSide.position.y = ALETA.plazaTop - 0.2;
  root.add(plazaSide);
  const plazaGeo = new THREE.CircleGeometry(ALETA.plazaR, 96);
  plazaGeo.rotateX(-Math.PI / 2);
  const plaza = new THREE.Mesh(plazaGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', map: makeAletaPlazaTexture(), roughness: 0.85 }));
  plaza.position.y = ALETA.plazaTop + 0.005;
  plaza.receiveShadow = true;
  root.add(plaza);

  // Arco de vidrio: pata izquierda alta (~40 m), borde superior inclinado, pata derecha (~31 m) y curva interior en aleta
  const shape = new THREE.Shape();
  shape.moveTo(-14.5, 0);
  shape.lineTo(-12.4, 40);
  shape.lineTo(12.9, 31.2);
  shape.lineTo(12.3, 0);
  shape.lineTo(8.2, 0);
  shape.lineTo(8.7, 27.2);
  shape.bezierCurveTo(1.5, 24.0, -6.5, 12.5, -8.4, 0);
  shape.closePath();
  const archGeo = new THREE.ExtrudeGeometry(shape, { depth: 3.2, bevelEnabled: false, curveSegments: 24 });
  archGeo.translate(0, 0, -1.6);
  // UV en metros para la retícula de vidrio (paneles de ~1.6 m)
  const ap = archGeo.attributes.position;
  const an = archGeo.attributes.normal;
  const auv = archGeo.attributes.uv;
  for (let i = 0; i < ap.count; i++) {
    const side = Math.abs(an.getZ(i)) > 0.5;
    auv.setXY(i, (side ? ap.getX(i) : ap.getZ(i) + ap.getX(i)) / 12.8, ap.getY(i) / 12.8);
  }
  auv.needsUpdate = true;
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#eef5fb',
    map: makeGlassGridTexture(),
    roughness: 0.3,
    metalness: 0.12,
    emissive: '#000000',
    emissiveIntensity: 0
  });
  const arch = new THREE.Mesh(archGeo, glassMat);
  arch.position.y = ALETA.plazaTop;
  // La silueta se dibuja en X local, que es transversal a la avenida: el arco muestra su cara a quien llega por ella
  // (pata alta del lado ciudad, la otra del lado río, como las colisiones de ALETA.legs)
  arch.castShadow = true;
  arch.receiveShadow = true;
  root.add(arch);

  // Árboles y bancas de la plaza (posiciones compartidas con las colisiones del servidor)
  const props = aletaPlazaProps(profile);
  const dummy = new THREE.Object3D();
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.2, 2.2, 7);
  trunkGeo.translate(0, 1.1, 0);
  const crown = [
    [0, 3.0, 0, 1.7, 1.15, 1.7],
    [0.7, 2.6, 0.3, 1.1, 0.8, 1.1],
    [-0.6, 2.7, -0.4, 1.15, 0.8, 1.15]
  ].map(([x, y, z, sx, sy, sz]) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return g;
  });
  const crownGeo = mergeGeometries(crown, false);
  for (const g of crown) g.dispose();
  const trunkInst = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#6b4f35', roughness: 0.9 }), props.trees.length);
  const crownInst = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#4c9a3f', roughness: 0.82, flatShading: true }), props.trees.length);
  props.trees.forEach((t, i) => {
    dummy.position.set(t.x, ALETA.plazaTop, t.z);
    dummy.rotation.set(0, i * 1.3, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    crownInst.setMatrixAt(i, dummy.matrix);
  });
  trunkInst.name = 'CodeTreeTrunks_aleta';
  crownInst.name = 'CodeTreeCanopy_aleta';
  for (const inst of [trunkInst, crownInst]) {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.frustumCulled = false;
    inst.castShadow = inst === crownInst;
    inst.receiveShadow = true;
    parent.add(inst);
  }
  const benchParts = [
    (() => {
      const g = new THREE.BoxGeometry(0.55, 0.14, 2.0);
      g.translate(0, 0.44, 0);
      return g;
    })(),
    (() => {
      const g = new THREE.BoxGeometry(0.5, 0.38, 1.7);
      g.translate(0, 0.19, 0);
      return g;
    })()
  ];
  const benchGeo = mergeGeometries(benchParts, false);
  for (const g of benchParts) g.dispose();
  const benchInst = new THREE.InstancedMesh(benchGeo, new THREE.MeshStandardMaterial({ color: '#8b8f93', roughness: 0.9 }), props.benches.length);
  props.benches.forEach((b, i) => {
    dummy.position.set(b.x, ALETA.plazaTop, b.z);
    dummy.rotation.set(0, b.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    benchInst.setMatrixAt(i, dummy.matrix);
  });
  benchInst.instanceMatrix.needsUpdate = true;
  benchInst.computeBoundingSphere();
  benchInst.frustumCulled = false;
  parent.add(benchInst);

  // Busto sobre pedestal junto al arco (como en la foto)
  const bust = new THREE.Group();
  const ped = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.3, 0.7), new THREE.MeshStandardMaterial({ color: '#5b4636', roughness: 0.6, metalness: 0.3 }));
  ped.position.y = 0.65;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), new THREE.MeshStandardMaterial({ color: '#6b5440', roughness: 0.5, metalness: 0.4 }));
  head.position.y = 1.62;
  bust.add(ped, head);
  bust.position.set(0, ALETA.plazaTop, 7.5);
  root.add(bust);

  root.updateMatrixWorld(true);
  root.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  // De noche el arco se ilumina en rojo (foto nocturna)
  return [{ mat: glassMat, nightIntensity: 1.25, nightColor: new THREE.Color('#ff2433'), dayIntensity: 0, dayColor: new THREE.Color(0x000000) }];
}
