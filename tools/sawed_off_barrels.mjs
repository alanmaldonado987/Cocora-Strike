// tools/sawed_off_barrels.mjs
// Recortada de dos cañones (client/assets/models/weapons/sawed_off.glb): el modelo de Meshy traía los cañones como un
// bloque de ~4 × 4 cm de lomo plano y se leía como UN cañón. Esta herramienta quita la mitad de arriba de ese bloque
// (en las piezas 'barrels' y 'forend', las que se abren al recargar) y pone dos tubos de acero lado a lado con la boca
// y la recámara huecas, una costilla más baja entre los dos (desde arriba se ve la hendidura) y el punto de mira.
// Los tubos nuevos van en la pieza 'barrels', que gira sobre la bisagra con 'forend' (magazinePart.breakActionParts).
//
// Uso: node tools/sawed_off_barrels.mjs <entrada.glb> <salida.glb>
//   (la entrada es la salida de tools/import_cc0_weapon.mjs con --split barrels/forend, ver CAMBIOS.md). Si la entrada
//   ya tiene los tubos (extras.twinBarrels) no hace nada.
// Medidas en el espacio del GLB (eje largo X, boca en -X), con el perfil medido del lomo: plano a y = 0.280, ancho
// z -0.105..0.074, de la boca (x = -0.953) a la recámara (x = 0.115).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import sharp from 'sharp';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Uso: node tools/sawed_off_barrels.mjs <entrada.glb> <salida.glb>');
  process.exit(1);
}

const TOP = 0.28; // lomo del bloque
const Z_MIN = -0.105;
const Z_MAX = 0.074;
const MUZZLE_X = -0.953;
const BREECH_X = 0.115;
const R = (Z_MAX - Z_MIN) / 4; // dos tubos que ocupan el ancho del bloque
const ZC = (Z_MIN + Z_MAX) / 2;
const CY = TOP - R; // eje de los tubos: el lomo de cada tubo, a la altura del bloque
const BORE = R * 0.72; // ánima (calibre 12: ~18.5 mm de 2×R ≈ 22 mm)
const CUT_Y = CY - 0.004; // lo del bloque por encima de esto se quita (los tubos tapan el borde)
const RIB_TOP = CY + R * 0.5; // costilla del valle, más baja que los tubos

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();
const barrelsNode = root.listNodes().find((n) => n.getName() === 'barrels');
const forendNode = root.listNodes().find((n) => n.getName() === 'forend');
if (!barrelsNode || !forendNode) throw new Error('El GLB no trae las piezas barrels y forend');
if (barrelsNode.getExtras()?.twinBarrels) {
  console.log('Ya tiene los dos cañones: nada que hacer');
  process.exit(0);
}

// Punto (mundo del GLB) de un vértice de una pieza: los nodos solo llevan traslación y escala (cuantización)
const toWorld = (node, v) => {
  const t = node.getTranslation();
  const s = node.getScale();
  return [t[0] + s[0] * v[0], t[1] + s[1] * v[1], t[2] + s[2] * v[2]];
};

// --- Color del acero y del ánima: texel del atlas en los UV de los vértices del lomo ---
const prim0 = barrelsNode.getMesh().listPrimitives()[0];
const material = prim0.getMaterial();
const tex = material.getBaseColorTexture();
const { data: px, info } = await sharp(Buffer.from(tex.getImage())).raw().toBuffer({ resolveWithObject: true });
const texel = (u, v) => {
  const x = Math.min(info.width - 1, Math.max(0, Math.round(u * (info.width - 1))));
  const y = Math.min(info.height - 1, Math.max(0, Math.round(v * (info.height - 1))));
  const i = (y * info.width + x) * info.channels;
  return [px[i], px[i + 1], px[i + 2]];
};
const candidates = [];
for (const node of [barrelsNode, forendNode]) {
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const uv = prim.getAttribute('TEXCOORD_0');
    const v = [0, 0, 0];
    const u = [0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      const w = toWorld(node, pos.getElement(i, v));
      if (w[0] > MUZZLE_X + 0.1 && w[0] < BREECH_X - 0.05 && w[1] > TOP - 0.03) {
        uv.getElement(i, u);
        const [r, g, b] = texel(u[0], u[1]);
        const lum = (r + g + b) / 3;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        candidates.push({ u: u[0], v: u[1], lum, sat });
      }
    }
  }
}
// Acero: poco saturado (no madera) y de luminosidad media (no la sombra pintada); ánima: el más oscuro
const steelish = candidates.filter((c) => c.sat < 30).sort((a, b) => a.lum - b.lum);
const steel = steelish[Math.floor(steelish.length * 0.5)] ?? candidates[0];
const dark = steelish[0] ?? candidates[0];
console.log(`acero uv ${steel.u.toFixed(3)},${steel.v.toFixed(3)} (lum ${steel.lum.toFixed(0)}) · ánima uv ${dark.u.toFixed(3)},${dark.v.toFixed(3)} (lum ${dark.lum.toFixed(0)}) · ${candidates.length} candidatos`);

// --- Quita la mitad de arriba del bloque de los cañones en las dos piezas ---
let removed = 0;
for (const node of [barrelsNode, forendNode]) {
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const idx = prim.getIndices();
    const keep = [];
    const a = [0, 0, 0];
    for (let i = 0; i < idx.getCount(); i += 3) {
      const tri = [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)];
      let cy = 0;
      let cx = 0;
      for (const k of tri) {
        const w = toWorld(node, pos.getElement(k, a));
        cy += w[1] / 3;
        cx += w[0] / 3;
      }
      if (cy > CUT_Y && cx < BREECH_X) {
        removed++;
        continue;
      }
      keep.push(...tri);
    }
    const Arr = idx.getArray().constructor;
    idx.setArray(new Arr(keep));
  }
}

// --- Tubos nuevos (three: geometría con normales), en el mundo del GLB ---
const len = BREECH_X - MUZZLE_X;
const midX = (MUZZLE_X + BREECH_X) / 2;
const flip = (g) => {
  // Cara de dentro: al revés el orden y la normal
  const i = g.getIndex().array;
  for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2], i[k + 1]];
  const n = g.getAttribute('normal');
  for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  return g;
};
const steelParts = [];
const darkParts = [];
for (const side of [-1, 1]) {
  const z = ZC + side * R;
  const tube = new THREE.CylinderGeometry(R, R, len, 28, 1, true).rotateZ(Math.PI / 2).translate(midX, CY, z);
  steelParts.push(tube);
  // Boca y recámara: corona de acero y ánima oscura, hueca 6 cm hacia dentro
  const muzzle = new THREE.RingGeometry(BORE, R, 28).rotateY(-Math.PI / 2).translate(MUZZLE_X, CY, z);
  const breech = new THREE.RingGeometry(BORE, R, 28).rotateY(Math.PI / 2).translate(BREECH_X, CY, z);
  steelParts.push(muzzle, breech);
  for (const [x0, dir] of [
    [MUZZLE_X, 1],
    [BREECH_X, -1]
  ]) {
    const depth = 0.25;
    const bore = flip(new THREE.CylinderGeometry(BORE, BORE, depth, 20, 1, true).rotateZ(Math.PI / 2)).translate(x0 + (dir * depth) / 2, CY, z);
    const end = new THREE.CircleGeometry(BORE, 20).rotateY(dir > 0 ? -Math.PI / 2 : Math.PI / 2).translate(x0 + dir * depth, CY, z);
    darkParts.push(bore, end);
  }
}
// Costilla del valle (más baja que el lomo de los tubos) y punto de mira en la boca
const ribW = R * 0.7;
steelParts.push(new THREE.BoxGeometry(len, RIB_TOP - CY, ribW).translate(midX, (RIB_TOP + CY) / 2, ZC));
steelParts.push(new THREE.SphereGeometry(0.011, 10, 8).translate(MUZZLE_X + 0.04, RIB_TOP + 0.008, ZC));

const withUv = (geos, uvPick) => {
  const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => {
    x.deleteAttribute('uv');
    return x;
  }));
  const n = g.getAttribute('position').count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    uv[i * 2] = uvPick.u;
    uv[i * 2 + 1] = uvPick.v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
};
const steelGeo = withUv(steelParts, steel);
const darkGeo = withUv(darkParts, dark);
const merged = mergeGeometries([steelGeo, darkGeo]);

// Al espacio local de la pieza 'barrels' (su traslación y escala), en un primitivo nuevo con el mismo material
const t = barrelsNode.getTranslation();
const s = barrelsNode.getScale();
const P = merged.getAttribute('position');
const N = merged.getAttribute('normal');
const U = merged.getAttribute('uv');
const count = P.count;
const pos = new Float32Array(count * 3);
const nor = new Float32Array(count * 3);
for (let i = 0; i < count; i++) {
  pos[i * 3] = (P.getX(i) - t[0]) / s[0];
  pos[i * 3 + 1] = (P.getY(i) - t[1]) / s[1];
  pos[i * 3 + 2] = (P.getZ(i) - t[2]) / s[2];
  nor[i * 3] = N.getX(i);
  nor[i * 3 + 1] = N.getY(i);
  nor[i * 3 + 2] = N.getZ(i);
}
const buffer = root.listBuffers()[0];
const indices = new Uint32Array(count).map((_, i) => i);
const prim = doc
  .createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buffer))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(U.array)).setBuffer(buffer))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer))
  .setMaterial(material);
barrelsNode.getMesh().addPrimitive(prim);
barrelsNode.setExtras({ ...(barrelsNode.getExtras() || {}), twinBarrels: true });

await io.write(output, doc);
console.log(`${output}: ${removed} triángulos del bloque quitados, ${count / 3} de los dos cañones (r ${(R * 100).toFixed(1)} cm del GLB)`);
