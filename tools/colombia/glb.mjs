// Ayudas comunes: texturas hechas por código (sharp) y escritura de GLB con gltf-transform.
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ruido de valor que se repite sin costura en un cuadro de `period` celdas.
export function makeNoise(seed, period) {
  const r = rng(seed);
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (a, b) => g[(((b % period) + period) % period) * period + (((a % period) + period) % period)];
    const top = at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx;
    const bot = at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx;
    return top * (1 - sy) + bot * sy;
  };
}

export function fbm(seed, octaves = 5, base = 4) {
  const layers = [];
  for (let o = 0; o < octaves; o++) layers.push(makeNoise(seed + o * 101, base << o));
  return (u, v) => {
    let sum = 0, amp = 0.5, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += layers[o](u * (base << o), v * (base << o)) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

// fn(u, v) -> { color: [r,g,b] 0..1, height: 0..1, rough: 0..1, metal: 0..1 }
// Devuelve PNG de color, de normales y de oclusión/rugosidad/metal.
export async function bakeTextures(size, fn, normalStrength = 2) {
  const col = Buffer.alloc(size * size * 3);
  const orm = Buffer.alloc(size * size * 3);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = fn(x / size, y / size);
      const i = y * size + x;
      col[i * 3] = Math.max(0, Math.min(255, s.color[0] * 255));
      col[i * 3 + 1] = Math.max(0, Math.min(255, s.color[1] * 255));
      col[i * 3 + 2] = Math.max(0, Math.min(255, s.color[2] * 255));
      h[i] = s.height ?? 0.5;
      // Rojo: la altura (1 arriba, 0 en lo más hondo). El juego no usa ese canal como oclusión y el relieve con
      // paralaje del castillo la lee de ahí (client/js/world/castilloSurface.js)
      orm[i * 3] = Math.max(0, Math.min(255, h[i] * 255));
      orm[i * 3 + 1] = Math.max(0, Math.min(255, (s.rough ?? 0.8) * 255));
      orm[i * 3 + 2] = Math.max(0, Math.min(255, (s.metal ?? 0) * 255));
    }
  }
  const nrm = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x + size - 1) % size)], r = h[y * size + ((x + 1) % size)];
      const u = h[((y + size - 1) % size) * size + x], d = h[((y + 1) % size) * size + x];
      let nx = (l - r) * normalStrength * 3, ny = (u - d) * normalStrength * 3, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 3;
      nrm[i] = (nx * 0.5 + 0.5) * 255;
      nrm[i + 1] = (-ny * 0.5 + 0.5) * 255;
      nrm[i + 2] = (nz * 0.5 + 0.5) * 255;
    }
  }
  // WebP: un tercio de lo que pesan en PNG (el juego ya las lee así en el barco)
  const img = (buf, quality) => sharp(buf, { raw: { width: size, height: size, channels: 3 } }).webp({ quality, effort: 5 }).toBuffer();
  return { color: await img(col, 86), normal: await img(nrm, 92), orm: await img(orm, 80) };
}

// parts: [{ name, geometry (BufferGeometry de three), material: { name, color, roughness, metalness, textures?, doubleSided? } }]
export async function writeGlb(file, parts, { compress = false, extras = null, group = '' } = {}) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('escena');
  // con `group`, todas las mallas cuelgan de un nodo con ese nombre (el juego busca las piezas por nombre de nodo)
  const holder = group ? doc.createNode(group) : null;
  if (holder) scene.addChild(holder);
  if (extras) doc.getRoot().getAsset().copyright = extras;
  const mats = new Map();
  const texs = new Map();
  let usesWebp = false;
  /** Un nodo por grupo (part.group): el juego busca las piezas de un escenario por nombre de nodo. */
  const holders = new Map();
  const holderOf = (name) => {
    if (!holders.has(name)) { const h = doc.createNode(name); scene.addChild(h); holders.set(name, h); }
    return holders.get(name);
  };
  const tex = (png, name) => {
    if (!texs.has(png)) {
      const webp = png.subarray(8, 12).toString('latin1') === 'WEBP';
      if (webp) usesWebp = true;
      texs.set(png, doc.createTexture(name).setImage(png).setMimeType(webp ? 'image/webp' : 'image/png'));
    }
    return texs.get(png);
  };
  for (const part of parts) {
    const m = part.material;
    if (!mats.has(m)) {
      const mat = doc.createMaterial(m.name || 'material')
        .setBaseColorFactor([...(m.color || [1, 1, 1]), 1])
        .setRoughnessFactor(m.roughness ?? 0.9)
        .setMetallicFactor(m.metalness ?? 0)
        .setDoubleSided(!!m.doubleSided);
      if (m.textures) {
        mat.setBaseColorTexture(tex(m.textures.color, `${m.name}_color`));
        mat.setNormalTexture(tex(m.textures.normal, `${m.name}_normal`));
        mat.setMetallicRoughnessTexture(tex(m.textures.orm, `${m.name}_orm`));
        mat.setRoughnessFactor(1).setMetallicFactor(1);
      }
      if (m.colorMap) mat.setBaseColorTexture(tex(m.colorMap, `${m.name}_color`));
      mats.set(m, mat);
    }
    const g = part.geometry;
    const prim = doc.createPrimitive().setMaterial(mats.get(m));
    const attr = (name, type, src) => prim.setAttribute(name, doc.createAccessor().setType(type).setArray(src).setBuffer(buffer));
    attr('POSITION', 'VEC3', g.attributes.position.array);
    if (g.attributes.normal) attr('NORMAL', 'VEC3', g.attributes.normal.array);
    if (g.attributes.uv) attr('TEXCOORD_0', 'VEC2', g.attributes.uv.array);
    if (g.attributes.color) {
      // los colores se escriben en sRGB al modelar; glTF los quiere lineales
      const c = g.attributes.color.array, lin = new Uint8Array(c.length);
      for (let i = 0; i < c.length; i++) lin[i] = Math.round(Math.pow(c[i] / 255, 2.2) * 255);
      prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setNormalized(true).setArray(lin).setBuffer(buffer));
    }
    if (g.index) {
      const n = g.attributes.position.count;
      const idx = n > 65535 ? new Uint32Array(g.index.array) : new Uint16Array(g.index.array);
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer));
    }
    const mesh = doc.createMesh(part.name).addPrimitive(prim);
    const node = doc.createNode(part.name).setMesh(mesh);
    if (part.extras) node.setExtras(part.extras);
    if (part.translation) node.setTranslation(part.translation);
    (part.group ? holderOf(part.group) : holder || scene).addChild(node);
  }
  const io = new NodeIO();
  if (usesWebp) { io.registerExtensions([EXTTextureWebP]); doc.createExtension(EXTTextureWebP).setRequired(true); }
  if (compress) {
    await MeshoptEncoder.ready;
    io.registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
    // sin @gltf-transform/functions: su copia de sharp no carga en este equipo
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  }
  await io.write(file, doc);
}
