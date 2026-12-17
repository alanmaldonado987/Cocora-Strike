// tools/skateparkHeights.mjs
// Genera shared/map/skateparkHeights.data.js: la altura del piso del skatepark (bowl, snake run, rampas, plataformas) en
// una rejilla de 0.5 m, en el marco del modelo (x a lo largo, z a lo ancho; 0 = la losa). La usan el servidor y el
// cliente para que el bowl tenga profundidad de verdad. Uso: node tools/skateparkHeights.mjs
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const SRC = 'client/assets/models/maps/malecon/skatepark-malecon.glb';
const OUT = 'shared/map/skateparkHeights.data.js';
const STEP = 0.5;
/** Piezas que no son piso (torres de luz, pintura): no cuentan. */
const SKIP = /Torre|Torres_Iluminacion|Marcas_Pista|Linea_Seccion/i;

// GLB sin imágenes (Node no las decodifica): solo hace falta la geometría
function stripImages(buf) {
  const len = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + len).toString());
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials || []) {
    const p = m.pbrMetallicRoughness || {};
    delete p.baseColorTexture;
    delete p.metallicRoughnessTexture;
    delete m.normalTexture;
    delete m.occlusionTexture;
    delete m.emissiveTexture;
  }
  json.extensionsUsed = (json.extensionsUsed || []).filter((e) => e !== 'KHR_texture_transform');
  const binStart = 20 + len;
  const binChunk = buf.slice(binStart);
  let js = Buffer.from(JSON.stringify(json));
  const pad = (4 - (js.length % 4)) % 4;
  js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + js.length + binChunk.length, 8);
  header.writeUInt32LE(js.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  const out = Buffer.concat([header, js, binChunk]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

const gltf = await new Promise((res, rej) => new GLTFLoader().parse(stripImages(fs.readFileSync(SRC)), '', res, rej));
const root = gltf.scene;
root.updateMatrixWorld(true);
const targets = [];
root.traverse((o) => {
  if (!o.isMesh) return;
  for (let p = o; p; p = p.parent) if (SKIP.test(p.name || '')) return;
  targets.push(o);
});
const bb = new THREE.Box3();
for (const t of targets) bb.union(new THREE.Box3().setFromObject(t));
const x0 = Math.floor(bb.min.x);
const z0 = Math.floor(bb.min.z);
const nx = Math.ceil((bb.max.x - x0) / STEP) + 1;
const nz = Math.ceil((bb.max.z - z0) / STEP) + 1;
const rc = new THREE.Raycaster();
const down = new THREE.Vector3(0, -1, 0);
const h = new Int16Array(nx * nz);
let hits = 0;
for (let iz = 0; iz < nz; iz++) {
  for (let ix = 0; ix < nx; ix++) {
    rc.set(new THREE.Vector3(x0 + ix * STEP, 30, z0 + iz * STEP), down);
    rc.far = 60;
    const hit = rc.intersectObjects(targets, false)[0];
    h[iz * nx + ix] = hit ? Math.round(hit.point.y * 100) : -32768;
    if (hit) hits++;
  }
}
const b64 = Buffer.from(h.buffer).toString('base64');
fs.writeFileSync(
  OUT,
  `// Generado por tools/skateparkHeights.mjs desde ${SRC}: no editar a mano.
// Altura del piso del skatepark (cm, int16 little-endian en base64; -32768 = sin piso) en una rejilla de ${STEP} m, en el
// marco del modelo: x desde X0, z desde Z0 (0 = la losa principal).
export const SKATEPARK_HEIGHTS = Object.freeze({ x0: ${x0}, z0: ${z0}, step: ${STEP}, nx: ${nx}, nz: ${nz}, b64: '${b64}' });
`
);
console.log(`skatepark: ${nx}x${nz} (${hits} con piso), de ${bb.min.y.toFixed(2)} a ${bb.max.y.toFixed(2)} m → ${OUT}`);
