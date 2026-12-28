// tools/bake_contenedores.mjs
// Contenedores del escenario «Carguero»: toma los GLB de "Modelos 3D/Contenedores/" (uno por marca) y escribe
//   client/assets/models/scenarios/carguero/carguero.glb   un nodo por modelo: cont_<marca> (cerrado) y, para los que
//                                                          vienen con las puertas abiertas, cont_<marca>_abierto
//   shared/map/scenarios/carguero.data.js                  medidas y cajas de colisión de cada modelo
// Uso: npm run contenedores
//
// Los originales traen unos 11.500 triángulos, las láminas onduladas hechas de tiras sueltas (se ve por las rendijas), los
// letreros de cabeza y trastos sueltos adentro. Todos comparten la misma estructura, así que aquí se arma de nuevo, liviana:
// cada lámina sale de su propio perfil con las tiras unidas, y las cinco texturas de cada marca van en un solo atlas (una
// llamada de dibujo por modelo). El largo queda en Z, con las puertas hacia +Z. Los cerrados van con una sola cara por
// lámina (pintar también la de adentro costaba hasta un 9 % del fotograma en una gráfica integrada); los abiertos, con las dos.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = path.join(ROOT, 'Modelos 3D/Contenedores');
const OUT_GLB = path.join(ROOT, 'client/assets/models/scenarios/carguero/carguero.glb');
const OUT_DATA = path.join(ROOT, 'shared/map/scenarios/carguero.data.js');

// Medidas comunes (m), en el marco del original: X a lo largo (puertas en +X), Z a lo ancho, base en y = 0
export const L = 3.035; // medio largo
export const W = 1.22; // medio ancho
export const H = 2.585;
export const FLOOR_Y = 0.19;
export const ROOF_Y = 2.46;

// Atlas de 1024 × 1024: [x, y, ancho, alto] de cada textura
export const ATLAS = 1024;
export const SLOT = {
  lateral: [0, 0, 512, 256],
  techo: [512, 0, 512, 256],
  puerta: [0, 256, 256, 512],
  testero: [256, 256, 256, 256],
  suelo: [512, 256, 512, 512],
  color: [256, 512, 256, 256]
};
export const FRAME = [34, 38, 42]; // postes y vigas (en sRGB)
export const STEEL = [84, 92, 98]; // barras de cierre

/** Atlas de un contenedor: sus cinco texturas más dos colores lisos. */
async function buildAtlas(tex) {
  const layers = [];
  for (const key of ['lateral', 'techo', 'puerta', 'testero', 'suelo']) {
    const [left, top, width, height] = SLOT[key];
    layers.push({ input: await sharp(tex[key]).removeAlpha().resize(width, height, { fit: 'fill' }).toBuffer(), left, top });
  }
  const flat = (rgb, left, top) => layers.push({
    input: { create: { width: 128, height: 256, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }, left, top
  });
  flat(FRAME, SLOT.color[0], SLOT.color[1]);
  flat(STEEL, SLOT.color[0] + 128, SLOT.color[1]);
  return sharp({ create: { width: ATLAS, height: ATLAS, channels: 3, background: { r: FRAME[0], g: FRAME[1], b: FRAME[2] } } })
    .composite(layers).webp({ quality: 82 }).toBuffer();
}

/** Acumula triángulos en el marco del original y los entrega girados (largo en Z). */
export class Builder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.idx = [];
  }

  /** Cara de 4 vértices (en orden, vista desde fuera) con sus UV ya en el atlas. */
  quad(p, uv) {
    const [a, b, c] = p;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    n = n.map((k) => k / len);
    const base = this.pos.length / 3;
    p.forEach((q, i) => {
      this.pos.push(-q[2], q[1], q[0]); // giro de -90°: +X (puertas) pasa a +Z
      this.nor.push(-n[2], n[1], n[0]);
      this.uv.push(...uv[i]);
    });
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Caja de color liso; skip: caras que no se ven ('-y', '+x', ...). */
  box(x0, y0, z0, x1, y1, z1, steel = false, skip = []) {
    const uv = new Array(4).fill([(SLOT.color[0] + (steel ? 192 : 64)) / ATLAS, (SLOT.color[1] + 128) / ATLAS]);
    const f = {
      '+x': [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
      '-x': [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
      '+y': [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
      '-y': [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      '+z': [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      '-z': [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]
    };
    for (const [k, p] of Object.entries(f)) if (!skip.includes(k)) this.quad(p, uv);
  }

  /**
   * Lámina ondulada vertical: `profile` = [[s, hondo], ...] a lo largo; `at(s, hondo)` da [x, z]. Las tiras van unidas.
   * @param {string} slot textura del atlas
   * @param {number} length largo de la lámina (para repartir la textura)
   */
  sheet(profile, at, y0, y1, slot, length, flip = false) {
    const [sx, sy, sw, sh] = SLOT[slot];
    const pad = 1.5;
    const U = (s) => (sx + pad + (flip ? 1 - s / length : s / length) * (sw - 2 * pad)) / ATLAS;
    const vTop = (sy + pad) / ATLAS;
    const vBottom = (sy + sh - pad) / ATLAS;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [s0, d0] = profile[i];
      const [s1, d1] = profile[i + 1];
      const [xa, za] = at(s0, d0);
      const [xb, zb] = at(s1, d1);
      this.quad([[xa, y0, za], [xb, y0, zb], [xb, y1, zb], [xa, y1, za]], [[U(s0), vBottom], [U(s1), vBottom], [U(s1), vTop], [U(s0), vTop]]);
    }
  }
}

/** Perfil trapezoidal de la lámina (el de los originales: 5 cm de hondo), con la onda al doble de ancho. */
function corrugated(length, depth = 0.045, pitch = 0.41) {
  const n = Math.max(1, Math.round(length / pitch));
  const p = length / n;
  const out = [];
  for (let i = 0; i < n; i++) out.push([i * p, depth], [i * p + p * 0.32, depth], [i * p + p * 0.5, 0], [i * p + p * 0.82, 0]);
  out.push([length, depth]);
  return out;
}

/** Geometría de un contenedor cerrado o con las puertas abiertas (la misma para todas las marcas). */
export function buildContainer(open) {
  const b = new Builder();
  const post = 0.165;
  // Postes, vigas de abajo y de arriba (sin las caras que tapan los demás)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x0 = sx < 0 ? -L : L - post;
    const z0 = sz < 0 ? -W : W - post;
    b.box(x0, 0, z0, x0 + post, H, z0 + post);
  }
  for (const sz of [-1, 1]) {
    const z0 = sz < 0 ? -W : W - 0.09;
    b.box(-L + post, 0.01, z0, L - post, 0.13, z0 + 0.09, false, ['+x', '-x']);
    b.box(-L + post, ROOF_Y - 0.01, z0, L - post, 2.55, z0 + 0.09, false, ['+x', '-x']);
  }
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -L : L - 0.09;
    b.box(x0, 0.01, -W + post, x0 + 0.09, 0.14, W - post, false, ['+z', '-z']);
    b.box(x0, sx > 0 ? 2.39 : ROOF_Y - 0.01, -W + post, x0 + 0.09, 2.55, W - post, false, ['+z', '-z']);
  }
  // Costados y fondo: la textura se lee de izquierda a derecha mirando cada cara desde fuera
  const side = corrugated(5.74);
  b.sheet(side, (s, d) => [-2.87 + s, W - 0.06 + d], 0.12, 2.47, 'lateral', 5.74);
  b.sheet(side, (s, d) => [2.87 - s, -(W - 0.06 + d)], 0.12, 2.47, 'lateral', 5.74);
  b.sheet(corrugated(2.16), (s, d) => [-(L - 0.05 + d), -1.08 + s], 0.12, 2.47, 'testero', 2.16);
  // Techo
  const [tx, ty, tw, th] = SLOT.techo;
  const t = (u, v) => [(tx + 2 + u * (tw - 4)) / ATLAS, (ty + 2 + v * (th - 4)) / ATLAS];
  b.quad([[-2.96, 2.5, 1.16], [2.96, 2.5, 1.16], [2.96, 2.5, -1.16], [-2.96, 2.5, -1.16]], [t(0, 1), t(1, 1), t(1, 0), t(0, 0)]);
  // Tapas de los cerrados, que no tienen cara de adentro: la de abajo (se ve al caer) y el fondo de la ranura de las puertas
  if (!open) {
    const plain = new Array(4).fill([(SLOT.color[0] + 64) / ATLAS, (SLOT.color[1] + 128) / ATLAS]);
    b.quad([[-2.95, 0.02, -1.13], [2.95, 0.02, -1.13], [2.95, 0.02, 1.13], [-2.95, 0.02, 1.13]], plain);
    b.quad([[L - 0.08, 0.13, 1.13], [L - 0.08, 0.13, -1.13], [L - 0.08, 2.41, -1.13], [L - 0.08, 2.41, 1.13]], plain);
  }
  // Puertas: dos hojas con sus barras de cierre; abiertas, giran hacia fuera unos 110° sobre su bisagra
  for (const s of [-1, 1]) {
    const a = open ? (110 * Math.PI) / 180 : 0;
    const hx = L - 0.01;
    const hz = s * 1.13;
    // Punto de la hoja a `r` m de la bisagra y `d` m por fuera de ella
    const at = (r, d) => [hx + Math.sin(a) * r + Math.cos(a) * d, hz - s * Math.cos(a) * r + s * Math.sin(a) * d];
    const leaf = corrugated(1.12, 0.03, 0.28);
    // Vista desde fuera (+X) la hoja s = +1 queda a la izquierda: su bisagra a la izquierda de la textura
    if (s > 0) b.sheet(leaf, (r, d) => at(r, d), 0.14, 2.4, 'puerta', 1.12);
    else b.sheet(leaf, (r, d) => at(1.12 - r, d), 0.14, 2.4, 'puerta', 1.12);
    for (const r of [0.32, 0.82]) {
      const c = [at(r - 0.02, 0.04), at(r + 0.02, 0.04), at(r + 0.02, 0.08), at(r - 0.02, 0.08)];
      const uv = new Array(4).fill([(SLOT.color[0] + 192) / ATLAS, (SLOT.color[1] + 128) / ATLAS]);
      for (let i = 0; i < 4; i++) {
        const [p, q] = s > 0 ? [c[i], c[(i + 1) % 4]] : [c[(i + 1) % 4], c[i]];
        b.quad([[q[0], 0.2, q[1]], [p[0], 0.2, p[1]], [p[0], 2.34, p[1]], [q[0], 2.34, q[1]]], uv);
      }
    }
  }
  // Adentro (solo se ve con las puertas abiertas): forro liso, para que los letreros no se vean al espejo, y piso de madera
  if (open) {
    const [lx, ly, lw, lh] = SLOT.lateral;
    // Franja de la lámina sin letras, con el color y el sucio de la marca
    const l = (u, v) => [(lx + (0.3 + 0.3 * u) * lw) / ATLAS, (ly + (0.26 + 0.12 * v) * lh) / ATLAS];
    const liner = (a, b2, y0, y1) => b.quad([[a[0], y0, a[1]], [b2[0], y0, b2[1]], [b2[0], y1, b2[1]], [a[0], y1, a[1]]], [l(0, 1), l(1, 1), l(1, 0), l(0, 0)]);
    liner([2.87, W - 0.08], [-2.87, W - 0.08], FLOOR_Y, 2.47);
    liner([-2.87, -(W - 0.08)], [2.87, -(W - 0.08)], FLOOR_Y, 2.47);
    liner([-(L - 0.07), 1.08], [-(L - 0.07), -1.08], FLOOR_Y, 2.47);
    for (const s of [-1, 1]) {
      const a = (110 * Math.PI) / 180;
      const p = (r) => [L - 0.01 + Math.sin(a) * r - Math.cos(a) * 0.015, s * 1.13 - s * Math.cos(a) * r - s * Math.sin(a) * 0.015];
      if (s > 0) liner(p(1.12), p(0), 0.14, 2.4);
      else liner(p(0), p(1.12), 0.14, 2.4);
    }
    const [fx, fy, fw, fh] = SLOT.suelo;
    const f = (u, v) => [(fx + 2 + u * (fw - 4)) / ATLAS, (fy + 2 + v * (fh - 4)) / ATLAS];
    b.quad([[-2.95, FLOOR_Y, 1.16], [3.0, FLOOR_Y, 1.16], [3.0, FLOOR_Y, -1.16], [-2.95, FLOOR_Y, -1.16]], [f(0, 1), f(1, 1), f(1, 0), f(0, 0)]);
  }
  return b;
}

// Cajas de colisión [x0, y0, z0, x1, y1, z1, parte] en el marco final (largo en Z, puertas en +Z)
const T = 0.1;
const CLOSED_BOXES = [[-W, 0, -L, W, H, L, 'cuerpo']];
const OPEN_BOXES = [
  [-W, 0, -L, W, FLOOR_Y, L, 'piso'],
  [-W, 0, -L, -W + T, H, L, 'pared'],
  [W - T, 0, -L, W, H, L, 'pared'],
  [-W, 0, -L, W, H, -L + T, 'pared'],
  [-W, ROOF_Y, -L, W, H, L, 'techo'],
  [-1.53, 0.1, L, -1.15, 2.4, L + 1.05, 'hoja'],
  [1.15, 0.1, L, 1.53, 2.4, L + 1.05, 'hoja']
];

async function main() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const files = (await fs.readdir(SRC)).filter((f) => f.toLowerCase().endsWith('.glb')).sort();
  const out = new Document();
  const buffer = out.createBuffer();
  out.createExtension(EXTTextureWebP).setRequired(true);
  const scene = out.createScene('carguero');
  /** Malla de una geometría con un material (los accesores se comparten entre marcas). */
  const accessors = {};
  for (const [key, open] of [['cerrado', false], ['abierto', true]]) {
    const b = buildContainer(open);
    accessors[key] = {
      tris: b.idx.length / 3,
      POSITION: out.createAccessor().setType('VEC3').setArray(new Float32Array(b.pos)).setBuffer(buffer),
      NORMAL: out.createAccessor().setType('VEC3').setArray(new Float32Array(b.nor)).setBuffer(buffer),
      TEXCOORD_0: out.createAccessor().setType('VEC2').setArray(new Float32Array(b.uv)).setBuffer(buffer),
      indices: out.createAccessor().setType('SCALAR').setArray(new Uint16Array(b.idx)).setBuffer(buffer)
    };
  }
  const models = {};
  for (const f of files) {
    const brand = f.slice(0, 4).toLowerCase();
    const doc = await io.read(path.join(SRC, f));
    const nodes = doc.getRoot().listNodes();
    const image = (name) => {
      const n = nodes.find((k) => k.getName() === name);
      const tex = n?.getMesh()?.listPrimitives()[0]?.getMaterial()?.getBaseColorTexture();
      if (!tex) throw new Error(`${f}: falta la textura de ${name}`);
      return Buffer.from(tex.getImage());
    };
    const atlas = await buildAtlas({
      lateral: image('panel_lateral_der'), techo: image('panel_techo'), puerta: image('puerta_izq'), testero: image('panel_testero'), suelo: image('suelo')
    });
    const tex = out.createTexture(`cont_${brand}`).setImage(new Uint8Array(atlas)).setMimeType('image/webp');
    const material = (open) => out.createMaterial(`cont_${brand}${open ? '_abierto' : ''}`)
      .setBaseColorTexture(tex).setRoughnessFactor(0.7).setMetallicFactor(0.1).setDoubleSided(open);
    // Abierto: solo los que el original trae con las puertas abiertas (su bisagra girada)
    const hinge = nodes.find((n) => n.getName() === 'bisagra_izq');
    const isOpen = Math.abs(hinge?.getRotation()[1] || 0) > 0.5;
    for (const key of isOpen ? ['cerrado', 'abierto'] : ['cerrado']) {
      const a = accessors[key];
      const prim = out.createPrimitive().setMaterial(material(key === 'abierto')).setIndices(a.indices);
      for (const s of ['POSITION', 'NORMAL', 'TEXCOORD_0']) prim.setAttribute(s, a[s]);
      const name = `cont_${brand}${key === 'abierto' ? '_abierto' : ''}`;
      scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(prim)));
      models[name] = { file: 'carguero.glb', node: name, dims: [W * 2, H, L * 2], boxes: key === 'abierto' ? OPEN_BOXES : CLOSED_BOXES };
    }
    console.log(`${f} -> cont_${brand}${isOpen ? ' (cerrado y abierto)' : ''}`);
  }
  await fs.mkdir(path.dirname(OUT_GLB), { recursive: true });
  await io.write(OUT_GLB, out);
  const size = (await fs.stat(OUT_GLB)).size;
  await fs.writeFile(OUT_DATA, `// shared/map/scenarios/carguero.data.js
// GENERADO por tools/bake_contenedores.mjs (npm run contenedores). No editar a mano.
// Contenedores del escenario «carguero» en client/assets/models/scenarios/carguero/carguero.glb (un nodo por clave): dims =
// tamaño en metros (x, y, z; base en y = 0, centrado en XZ, largo en Z y puertas hacia +Z); boxes = cajas de colisión
// [x0, y0, z0, x1, y1, z1, parte] en esas coordenadas.
// @ts-check

/** @type {Readonly<Record<string, { file: string, node: string, dims: number[], boxes: any[][] }>>} */
export const CARGUERO_MODELS = Object.freeze(${JSON.stringify(models, null, 1)});

/** Altura (m) del piso de madera dentro de un contenedor abierto. */
export const CONTAINER_FLOOR_Y = ${FLOOR_Y};
`);
  console.log(`${Object.keys(models).length} modelos, ${accessors.cerrado.tris} triángulos cerrado y ${accessors.abierto.tris} abierto, ${Math.round(size / 1024)} KB`);
}

// La versión HD (tools/bake_contenedores_hd.mjs) toma de aquí las medidas y la geometría liviana
if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) await main();
