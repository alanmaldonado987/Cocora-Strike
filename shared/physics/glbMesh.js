// shared/physics/glbMesh.js
// Lee los triángulos de un modelo .glb (sin THREE ni DOM: corre en el servidor Node y en el navegador) para crear
// colisionadores con la forma REAL de lo que dibuja el cliente. Aplica las transformaciones de los nodos y la misma
// normalización que client/js/world/cocoraAssets.js (normalizeTemplate): escala al lado mayor `size` usando la caja
// envolvente de Box3.setFromObject (caja local de cada malla transformada por su nodo), base en y = 0 y centrada en XZ.
// @ts-check

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** @typedef {{ positions: Float32Array, indices: Uint32Array, min: number[], max: number[] }} TriangleMesh */

/** Matriz 4x4 en columnas (como three.js) a partir de traslación, rotación (cuaternión xyzw) y escala. */
function composeTRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
    (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1
  ];
}

/** a * b (columnas). */
function mul(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function apply(m, x, y, z, out, o) {
  out[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
}

/**
 * @param {any} gltf
 * @param {Uint8Array} bin
 * @param {number} index
 * @returns {{ array: Float32Array | Uint32Array, size: number, count: number }}
 */
/** @type {any} */
let meshoptDecoder = null;

/**
 * Carga el decodificador meshopt (EXT_meshopt_compression, el que trae three): hace falta antes de leer un GLB
 * comprimido con glTF-Transform. 'three/addons/' resuelve igual en Node (exports de three) y en el navegador
 * (importmap).
 */
export async function ensureGlbDecoder() {
  if (!meshoptDecoder) {
    const mod = await import('three/addons/libs/meshopt_decoder.module.js');
    await mod.MeshoptDecoder.ready;
    meshoptDecoder = mod.MeshoptDecoder;
  }
  return meshoptDecoder;
}

/** bufferViews comprimidos con meshopt, ya decodificados: índice -> Uint8Array con el formato sin comprimir. */
function decodeMeshoptViews(gltf, bin) {
  const out = new Map();
  (gltf.bufferViews || []).forEach((view, i) => {
    const ext = view.extensions?.EXT_meshopt_compression;
    if (!ext) return;
    if (!meshoptDecoder) throw new Error('glbMesh: GLB con meshopt; llamar antes a ensureGlbDecoder()');
    const source = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
    const target = new Uint8Array(ext.count * ext.byteStride);
    meshoptDecoder.decodeGltfBuffer(target, ext.count, ext.byteStride, source, ext.mode, ext.filter);
    out.set(i, { bytes: target, byteStride: ext.byteStride });
  });
  return out;
}

const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
/** Divisor de los enteros normalizados (KHR_mesh_quantization): valor = max(entero / divisor, -1). */
const NORMALIZED_DIV = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

function readAccessor(gltf, bin, index, decoded) {
  const acc = gltf.accessors[index];
  const view = gltf.bufferViews[acc.bufferView];
  const size = COMPONENTS[acc.type];
  const dec = decoded?.get(acc.bufferView);
  const bytes = dec ? dec.bytes : bin;
  const base = bytes.byteOffset + (dec ? 0 : view.byteOffset || 0) + (acc.byteOffset || 0);
  const dv = new DataView(bytes.buffer);
  const compBytes = COMPONENT_BYTES[acc.componentType];
  const stride = (dec ? dec.byteStride : view.byteStride) || compBytes * size;
  const norm = acc.normalized ? NORMALIZED_DIV[acc.componentType] : 0;
  const isFloat = acc.componentType === 5126 || norm > 0;
  const array = isFloat ? new Float32Array(acc.count * size) : new Uint32Array(acc.count * size);
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < size; c++) {
      const p = base + i * stride + c * compBytes;
      let v;
      switch (acc.componentType) {
        case 5126: v = dv.getFloat32(p, true); break;
        case 5125: v = dv.getUint32(p, true); break;
        case 5123: v = dv.getUint16(p, true); break;
        case 5122: v = dv.getInt16(p, true); break;
        case 5121: v = dv.getUint8(p); break;
        case 5120: v = dv.getInt8(p); break;
        default: throw new Error(`glbMesh: tipo de componente no soportado ${acc.componentType}`);
      }
      array[i * size + c] = norm > 0 ? Math.max(v / norm, -1) : v;
    }
  }
  return { array, size, count: acc.count };
}

/**
 * Extrae todos los triángulos de la escena de un GLB, en coordenadas de la escena (con las transformaciones de los
 * nodos aplicadas). `min`/`max` reproducen Box3.setFromObject(scene) de three (no precisa).
 * @param {ArrayBuffer | Uint8Array} data
 * @param {((name: string, group: string) => boolean) | null} [include] si se da, solo los triángulos de los nodos cuyo
 *   nombre (o el de un ancestro) lo cumple; `group`: el grupo del modelo original (extras.grupo, ver bake_casas_3d.mjs).
 *   `min`/`max` siguen siendo los de la escena entera (para normalizar igual que el modelo)
 * @returns {TriangleMesh}
 */
export function readGlbTriangles(data, include = null) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('glbMesh: no es un archivo GLB');
  let offset = 12;
  let gltf = null;
  let bin = null;
  while (offset < bytes.byteLength) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const chunk = bytes.subarray(offset + 8, offset + 8 + len);
    if (type === CHUNK_JSON) gltf = JSON.parse(new (/** @type {any} */ (globalThis).TextDecoder)().decode(chunk));
    else if (type === CHUNK_BIN) bin = chunk;
    offset += 8 + len;
  }
  if (!gltf || !bin) throw new Error('glbMesh: GLB sin JSON o sin buffer binario');
  const decoded = decodeMeshoptViews(gltf, bin);

  const positions = [];
  const indices = [];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const tmp = [0, 0, 0];

  const visit = (nodeIndex, parent, inherited) => {
    const node = gltf.nodes[nodeIndex];
    const taken = inherited || !include || include(node.name || '', node.extras?.grupo || '');
    const local = node.matrix ? node.matrix.slice() : composeTRS(node.translation, node.rotation, node.scale);
    const world = mul(parent, local);
    if (node.mesh !== undefined) {
      for (const prim of gltf.meshes[node.mesh].primitives) {
        if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) continue;
        const pos = readAccessor(gltf, bin, prim.attributes.POSITION, decoded);
        // Caja local de la geometría -> 8 esquinas transformadas (igual que Box3.expandByObject sin "precise")
        const lmin = [Infinity, Infinity, Infinity];
        const lmax = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < pos.count; i++) {
          for (let c = 0; c < 3; c++) {
            const v = pos.array[i * 3 + c];
            if (v < lmin[c]) lmin[c] = v;
            if (v > lmax[c]) lmax[c] = v;
          }
        }
        for (let k = 0; k < 8; k++) {
          apply(world, k & 1 ? lmax[0] : lmin[0], k & 2 ? lmax[1] : lmin[1], k & 4 ? lmax[2] : lmin[2], tmp, 0);
          for (let c = 0; c < 3; c++) {
            if (tmp[c] < min[c]) min[c] = tmp[c];
            if (tmp[c] > max[c]) max[c] = tmp[c];
          }
        }
        if (!taken) continue;
        const baseVertex = positions.length / 3;
        for (let i = 0; i < pos.count; i++) {
          apply(world, pos.array[i * 3], pos.array[i * 3 + 1], pos.array[i * 3 + 2], tmp, 0);
          positions.push(tmp[0], tmp[1], tmp[2]);
        }
        if (prim.indices !== undefined) {
          const idx = readAccessor(gltf, bin, prim.indices, decoded);
          for (let i = 0; i < idx.count; i++) indices.push(baseVertex + idx.array[i]);
        } else {
          for (let i = 0; i < pos.count; i++) indices.push(baseVertex + i);
        }
      }
    }
    for (const child of node.children || []) visit(child, world, taken);
  };

  const identity = composeTRS();
  const scene = gltf.scenes[gltf.scene ?? 0];
  for (const n of scene.nodes) visit(n, identity, false);
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices), min, max };
}

/**
 * Normaliza la malla como lo hace el cliente con los modelos sin agarre (botín y edificaciones): lado mayor = size,
 * apoyada en y = 0 y centrada en XZ. Devuelve una malla nueva.
 * @param {TriangleMesh} mesh
 * @param {number} size
 * @returns {TriangleMesh}
 */
export function normalizeLikeCocoraTemplate(mesh, size) {
  const dx = mesh.max[0] - mesh.min[0];
  const dy = mesh.max[1] - mesh.min[1];
  const dz = mesh.max[2] - mesh.min[2];
  const s = size / (Math.max(dx, dy, dz) || 1);
  const ox = -s * (mesh.min[0] + mesh.max[0]) * 0.5;
  const oy = -s * mesh.min[1];
  const oz = -s * (mesh.min[2] + mesh.max[2]) * 0.5;
  const out = new Float32Array(mesh.positions.length);
  for (let i = 0; i < out.length; i += 3) {
    out[i] = mesh.positions[i] * s + ox;
    out[i + 1] = mesh.positions[i + 1] * s + oy;
    out[i + 2] = mesh.positions[i + 2] * s + oz;
  }
  return {
    positions: out,
    indices: mesh.indices,
    min: [mesh.min[0] * s + ox, 0, mesh.min[2] * s + oz],
    max: [mesh.max[0] * s + ox, dy * s, mesh.max[2] * s + oz]
  };
}

/**
 * Simplifica una malla para colisión fundiendo los vértices que caen en la misma celda de una rejilla de `cell`
 * metros y descartando los triángulos que quedan degenerados o repetidos. Conserva la silueta con un error máximo
 * de media celda en cada eje: suficiente para balas, línea de visión y movimiento, y mucho más barato de construir.
 * @param {TriangleMesh} mesh
 * @param {number} cell metros
 * @returns {TriangleMesh}
 */
export function simplifyForCollision(mesh, cell) {
  const inv = 1 / cell;
  const remap = new Uint32Array(mesh.positions.length / 3);
  /** @type {Map<string, number>} */
  const cells = new Map();
  /** @type {number[]} */
  const sums = [];
  /** @type {number[]} */
  const counts = [];
  for (let i = 0; i < remap.length; i++) {
    const x = mesh.positions[i * 3];
    const y = mesh.positions[i * 3 + 1];
    const z = mesh.positions[i * 3 + 2];
    const key = Math.floor(x * inv) + ',' + Math.floor(y * inv) + ',' + Math.floor(z * inv);
    let id = cells.get(key);
    if (id === undefined) {
      id = counts.length;
      cells.set(key, id);
      sums.push(0, 0, 0);
      counts.push(0);
    }
    sums[id * 3] += x;
    sums[id * 3 + 1] += y;
    sums[id * 3 + 2] += z;
    counts[id]++;
    remap[i] = id;
  }
  const positions = new Float32Array(counts.length * 3);
  for (let id = 0; id < counts.length; id++) {
    positions[id * 3] = sums[id * 3] / counts[id];
    positions[id * 3 + 1] = sums[id * 3 + 1] / counts[id];
    positions[id * 3 + 2] = sums[id * 3 + 2] / counts[id];
  }
  const out = [];
  const seen = new Set();
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]];
    const b = remap[mesh.indices[t + 1]];
    const c = remap[mesh.indices[t + 2]];
    if (a === b || b === c || a === c) continue;
    // Clave sin orientación: dos caras del mismo triángulo cuentan como una
    const s = [a, b, c].sort((p, q) => p - q).join(',');
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(a, b, c);
  }
  return { positions, indices: new Uint32Array(out), min: mesh.min, max: mesh.max };
}
