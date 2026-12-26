// tools/build_jungle_leaves.mjs
// Árboles de selva y de niebla: cambia sus hojas (placas planas de pocos lados) por racimos de hojas recortados por
// transparencia. El tronco, las ramas y las raíces (la pieza más grande de la malla y las que no son verdes) no cambian. La textura pasa a ser un atlas: arriba la
// original, abajo un racimo dibujado aquí. unityNature.js dibuja este modelo con alphaTest.
// Uso: node tools/build_jungle_leaves.mjs <carpeta con jungle_tree.glb y cloud_tree.glb originales> [carpeta de salida]
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [src, dst = 'client/assets/models/nature'] = process.argv.slice(2);
if (!src) throw new Error('uso: build_jungle_leaves.mjs <originales> [salida]');
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Racimo de hojas ovaladas en punta, con nervadura, sobre fondo transparente (SVG de 1024x1024). */
function cluster() {
  const tonos = ['#3f7a2a', '#4f9133', '#62a63c', '#376b25', '#74b545'];
  let body = '';
  const leaf = (x, y, ang, len, tono) => {
    const w = len * 0.27;
    body += `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${ang.toFixed(0)})">` +
      `<path d="M0 0 C ${len * 0.25} ${-w * 1.3}, ${len * 0.72} ${-w}, ${len} 0 C ${len * 0.72} ${w}, ${len * 0.25} ${w * 1.3}, 0 0 Z" fill="${tono}"/>` +
      `<path d="M0 0 L ${len * 0.9} 0" stroke="#a9cf6a" stroke-width="${Math.max(3, len * 0.02)}" fill="none"/></g>`;
  };
  // de fuera hacia dentro: la punta de cada hoja queda en el borde y el centro tupido
  for (const [n, r, len] of [[18, 250, 250], [15, 150, 250], [11, 60, 230], [7, 0, 200]]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 360 + rnd() * 22;
      const rad = (a * Math.PI) / 180;
      const d = r * (0.8 + rnd() * 0.3);
      leaf(512 + Math.cos(rad) * d, 512 + Math.sin(rad) * d, a + (rnd() - 0.5) * 50, len * (0.85 + rnd() * 0.25), tonos[Math.floor(rnd() * tonos.length)]);
    }
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${body}</svg>`);
}

const sprite = await sharp(cluster()).png().toBuffer();

// (la versión lejana la arma el cliente, client/js/world/treeCrown.js: cuenta con tarjetas de 12 índices en la mitad de abajo del atlas)
// green: parte mínima de triángulos verdes para ser hoja · maxR: radio máximo de un racimo (unidades del modelo; una
// placa grande se rellena con varios) · brillo: del racimo (el árbol de niebla se aclara mucho al dibujarlo)
const MODELS = { jungle_tree: { green: 0, maxR: 10, brillo: 1 }, cloud_tree: { green: 0.7, maxR: 0.2, brillo: 0.62 } };
for (const [name, cfg] of Object.entries(MODELS)) {
  const doc = await io.read(path.join(src, `${name}.glb`));
  const root = doc.getRoot();
  const prim = root.listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute('POSITION');
  const N = prim.getAttribute('NORMAL');
  const U = prim.getAttribute('TEXCOORD_0');
  const idx = prim.getIndices().getArray();
  const n = P.getCount();
  // piezas sueltas (vértices soldados por posición): la mayor es el tronco, las demás las hojas
  const first = new Map();
  const rep = Array.from({ length: n }, (_, i) => {
    const k = P.getElement(i, []).map((x) => x.toFixed(3)).join();
    if (!first.has(k)) first.set(k, i);
    return first.get(k);
  });
  const par = Array.from({ length: n }, (_, i) => i);
  const find = (a) => {
    while (par[a] !== a) a = par[a] = par[par[a]];
    return a;
  };
  for (let t = 0; t < idx.length; t += 3) for (let e = 1; e < 3; e++) par[find(rep[idx[t]])] = find(rep[idx[t + e]]);
  const comps = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(rep[idx[t]]);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(t);
  }
  const trunk = [...comps.values()].sort((a, b) => b.length - a.length)[0];
  const img = await sharp(root.listTextures()[0].getImage()).raw().toBuffer({ resolveWithObject: true });
  const texel = (u, v) => {
    const { width: w, height: h, channels } = img.info;
    const k = (Math.min(h - 1, Math.floor((((v % 1) + 1) % 1) * h)) * w + Math.min(w - 1, Math.floor((((u % 1) + 1) % 1) * w))) * channels;
    return [img.data[k], img.data[k + 1], img.data[k + 2]];
  };
  const esHoja = (tris) => tris !== trunk && tris.filter((t) => {
    const uvs = [0, 1, 2].map((e) => U.getElement(idx[t + e], []));
    const [r, g, b] = texel((uvs[0][0] + uvs[1][0] + uvs[2][0]) / 3, (uvs[0][1] + uvs[1][1] + uvs[2][1]) / 3);
    return g > r + 6 && g > b + 6;
  }).length >= tris.length * cfg.green;
  // los racimos no salen de la caja original: cambiaría la escala y el centrado del árbol (fitToPrototype)
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) P.getElement(i, []).forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); });
  const pos = [];
  const nor = [];
  const uv = [];
  const out = [];
  const push = (p, nn, t) => {
    pos.push(...p);
    nor.push(...nn);
    uv.push(...t);
    return pos.length / 3 - 1;
  };
  const made = new Map();
  for (const t of [...comps.values()].filter((c) => !esHoja(c)).flat()) {
    for (let e = 0; e < 3; e++) {
      const i = idx[t + e];
      if (!made.has(i)) {
        const [u, v] = U.getElement(i, []);
        made.set(i, push(P.getElement(i, []), N.getElement(i, []), [u, Math.min(1, Math.max(0, v)) * 0.5]));
      }
      out.push(made.get(i));
    }
  }
  let blobs = 0;
  for (const tris of comps.values()) {
    if (!esHoja(tris)) continue;
    const mn = [1e9, 1e9, 1e9];
    const mx = [-1e9, -1e9, -1e9];
    for (const t of tris) for (let e = 0; e < 3; e++) P.getElement(idx[t + e], []).forEach((v, k) => { mn[k] = Math.min(mn[k], v); mx[k] = Math.max(mx[k], v); });
    const size = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
    if (size < 0.09 || tris.length < 5) continue; // restos sueltos
    const c = mn.map((v, k) => (v + mx[k]) / 2);
    const r = Math.min(size * 0.66, cfg.maxR);
    // una placa grande: varios racimos repartidos dentro de su volumen
    const media = mn.map((v, k) => (mx[k] - v) / 2);
    const cuantos = size * 0.66 > cfg.maxR ? Math.min(7, Math.max(2, Math.round((media[0] * media[2] * 3) / (cfg.maxR * cfg.maxR)))) : 1;
    const centros = Array.from({ length: cuantos }, (_, i) => (cuantos === 1 ? c : c.map((v, k) => v + Math.max(0, media[k] - r * 0.6) * (k === 1 ? rnd() * 1.6 - 0.8 : (k === 0 ? Math.cos : Math.sin)(i * 2.4) * Math.sqrt((i + 0.5) / cuantos)))));
    // tres tarjetas cruzadas: una tumbada y dos casi verticales (dos si son varios racimos)
    for (const centro of centros) {
    const yaw = rnd() * Math.PI;
    for (let k = 0; k < (cuantos > 1 ? 2 : 3); k++) {
      const a = yaw + (k === 2 ? Math.PI / 2 : 0);
      const tilt = k === 0 ? 0.3 * (rnd() - 0.5) : 1.15 + 0.3 * rnd();
      const ax = [Math.cos(a), 0, Math.sin(a)];
      const ay = [-Math.sin(a) * Math.cos(tilt), Math.sin(tilt), Math.cos(a) * Math.cos(tilt)];
      const corner = (s, q) => centro.map((v, d) => Math.min(hi[d], Math.max(lo[d], v + (ax[d] * s + ay[d] * q) * r)));
      // normal hacia arriba y hacia fuera del árbol: luz suave por las dos caras
      const l = Math.hypot(centro[0], centro[2]) || 1;
      const raw = [(centro[0] / l) * 0.45, 0.9, (centro[2] / l) * 0.45];
      const len = Math.hypot(...raw);
      const nn = raw.map((v) => v / len);
      const base = [[-1, -1, 0, 1], [1, -1, 1, 1], [1, 1, 1, 0], [-1, 1, 0, 0]].map(([s, q, u, v]) => push(corner(s, q), nn, [u * 0.996 + 0.002, 0.5 + v * 0.496 + 0.002]));
      out.push(base[0], base[1], base[2], base[0], base[2], base[3]);
      out.push(base[0], base[2], base[1], base[0], base[3], base[2]); // cara de atrás
    }
    }
    blobs++;
  }
  const buffer = root.listBuffers()[0];
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const viejos = [P, N, U, prim.getIndices()];
  const COLOR = prim.getAttribute('COLOR_0');
  if (COLOR) prim.setAttribute('COLOR_0', null);
  prim.setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor)))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv))).setIndices(acc('SCALAR', new Uint16Array(out)));
  for (const a of viejos) a.dispose();
  {
    const tex = root.listTextures()[0];
    const original = await sharp(tex.getImage()).resize(1024, 1024).ensureAlpha().png().toBuffer();
    // lo transparente va en verde (no negro) para que de lejos, al reducirse la textura, los bordes no se oscurezcan
    const atlas = await sharp({ create: { width: 1024, height: 2048, channels: 4, background: { r: 70, g: 125, b: 45, alpha: 0 } } })
      .composite([{ input: original, left: 0, top: 0 }, { input: await sharp(sprite).modulate({ brightness: cfg.brillo }).png().toBuffer(), left: 0, top: 1024 }]).webp({ quality: 88, alphaQuality: 90, exact: true }).toBuffer();
    tex.setImage(new Uint8Array(atlas)).setMimeType('image/webp');
    doc.createExtension(EXTTextureWebP).setRequired(true);
    prim.getMaterial().setAlphaMode('MASK').setAlphaCutoff(0.45);
  }
  await io.write(path.join(dst, `${name}.glb`), doc);
  console.log(name, 'racimos', blobs, 'triángulos', idx.length / 3, '->', out.length / 3, '(tronco', trunk.length, ')');
}
