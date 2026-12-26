// tools/maleconExtraColliders.mjs
// Genera shared/map/maleconExtraColliders.data.js: la huella real (a la altura del cuerpo) de piezas del GLB del Central y
// el Norte que se ven sólidas y no traían colisión: muros-banca y bancas del malecón (bordes bajos que se pisan), muros
// perimetrales de la urbanización, los arbustos del paseo, los setos de la plaza de Shakira y la cerca de la cancha (estas dos se mudan con su
// pieza a la plaza del Sur en el mapa unido). Cada grupo: celdas de 0.35 m ocupadas → [x, z, minY, maxY] en el marco
// del sector. Uso: node tools/maleconExtraColliders.mjs
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as THREE from 'three';
import { MALECON_DATA } from '../shared/map/maleconData.data.js';
import { SOCCER_GATE } from '../shared/map/maleconOpenings.js';

const OUT = 'shared/map/maleconExtraColliders.data.js';
const CELL = 0.35;
/** Las celdas de los postes que enmarcan un hueco asoman hasta esto (m) hacia adentro: se dejan. */
const GATE_POST = 0.2;
/** Grupos: sector, nombre del nodo (o de un ancestro), si se pisa encima, a qué pieza movida pertenece y su hueco. */
const GROUPS = [
  { id: 'benchWalls', sectors: ['central', 'north'], re: /Long low white concrete bench walls/i, walkable: true },
  { id: 'benches', sectors: ['central', 'north'], re: /Timber seating slats|Bench supports/i, walkable: true },
  { id: 'perimeterWalls', sectors: ['central', 'north'], re: /Concrete perimeter walls/i, walkable: false },
  { id: 'shakiraHedges', sectors: ['central'], re: /Clipped plaza hedges/i, walkable: false, piece: 'shakira' },
  { id: 'soccerFence', sectors: ['central'], re: /Dark perimeter fence posts and rails/i, walkable: false, piece: 'deportes', gate: SOCCER_GATE },
  // Arbustos del paseo y de las jardineras (el cliente los cambia por el arbusto nuevo con la misma caja)
  { id: 'shrubs', sectors: ['central', 'north'], re: /Shrubs on river promenade|Tropical shrubs/i, walkable: false }
];

/** ¿La celda (marco del sector) cae en el hueco `o` (maleconOpenings.js)? */
function inGate(o, x, z) {
  const cx = (x + z) * Math.SQRT1_2;
  const cz = (z - x) * Math.SQRT1_2;
  return cx > o.cx0 + GATE_POST && cx < o.cx1 - GATE_POST && cz > o.cz0 && cz < o.cz1;
}

function nodeLocalMat(n) {
  return new THREE.Matrix4().compose(new THREE.Vector3(...n.getTranslation()), new THREE.Quaternion(...n.getRotation()), new THREE.Vector3(...n.getScale()));
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const out = {};
for (const key of ['central', 'north']) {
  const tf = MALECON_DATA.sectors[key].transform;
  const doc = await io.read(`client/assets/models/maps/malecon/${tf.file}`);
  const rootMat = new THREE.Matrix4().compose(new THREE.Vector3(...tf.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tf.rotY), new THREE.Vector3(tf.scale, tf.scale, tf.scale));
  out[key] = {};
  for (const G of GROUPS.filter((g) => g.sectors.includes(key))) {
    /** @type {Map<string, number[]>} celda → [x, z, minY, maxY] */
    const cells = new Map();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const p = new THREE.Vector3();
    const addTri = (m) => {
      // Puntos sobre el triángulo cada ~0.15 m
      const lab = a.distanceTo(b);
      const lac = a.distanceTo(c);
      const n = Math.max(1, Math.ceil(Math.max(lab, lac) / 0.15));
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n - i; j++) {
          p.set(0, 0, 0).addScaledVector(a, 1 - (i + j) / n).addScaledVector(b, i / n).addScaledVector(c, j / n);
          const k = `${Math.round(p.x / CELL)},${Math.round(p.z / CELL)}`;
          const cell = cells.get(k);
          if (!cell) cells.set(k, [Math.round(p.x / CELL) * CELL, Math.round(p.z / CELL) * CELL, p.y, p.y]);
          else {
            cell[2] = Math.min(cell[2], p.y);
            cell[3] = Math.max(cell[3], p.y);
          }
        }
      }
      void m;
    };
    const meshTris = (mesh, wm) => {
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const idx = prim.getIndices();
        const count = idx ? idx.getCount() : pos.getCount();
        const get = (i, v) => v.set(...pos.getElement(idx ? idx.getScalar(i) : i, [0, 0, 0])).applyMatrix4(wm);
        for (let t = 0; t + 2 < count; t += 3) {
          get(t, a);
          get(t + 1, b);
          get(t + 2, c);
          addTri();
        }
      }
    };
    const visit = (n, pm, inGroup) => {
      const wm = new THREE.Matrix4().multiplyMatrices(pm, nodeLocalMat(n));
      const hit = inGroup || G.re.test(n.getName());
      const mesh = n.getMesh();
      if (hit && mesh) {
        const inst = n.getExtension('EXT_mesh_gpu_instancing');
        if (inst) {
          const T = inst.getAttribute('TRANSLATION');
          const R = inst.getAttribute('ROTATION');
          const S = inst.getAttribute('SCALE');
          for (let i = 0; i < (T ? T.getCount() : 0); i++) {
            const im = new THREE.Matrix4().compose(
              new THREE.Vector3(...T.getElement(i, [0, 0, 0])),
              R ? new THREE.Quaternion(...R.getElement(i, [0, 0, 0, 1])) : new THREE.Quaternion(),
              S ? new THREE.Vector3(...S.getElement(i, [1, 1, 1])) : new THREE.Vector3(1, 1, 1)
            );
            meshTris(mesh, new THREE.Matrix4().multiplyMatrices(wm, im));
          }
        } else meshTris(mesh, wm);
      }
      for (const ch of n.listChildren()) visit(ch, wm, hit);
    };
    for (const s of doc.getRoot().listScenes()) for (const n of s.listChildren()) visit(n, rootMat, false);
    const flat = [];
    for (const [x, z, y0, y1] of cells.values()) {
      if (y1 - y0 < 0.12 && y1 < 0.35) continue; // pintura o losas a ras del piso
      if (G.gate && inGate(G.gate, x, z)) continue;
      flat.push(Math.round(x * 100) / 100, Math.round(z * 100) / 100, Math.round(y0 * 100) / 100, Math.round(y1 * 100) / 100);
    }
    out[key][G.id] = { walkable: G.walkable, piece: G.piece || null, cells: flat };
    console.log(`${key} ${G.id}: ${flat.length / 4} celdas`);
  }
}
const body = Object.entries(out)
  .map(([k, groups]) => `  ${k}: Object.freeze({\n${Object.entries(groups).map(([id, g]) => `    ${id}: Object.freeze({ walkable: ${g.walkable}, piece: ${g.piece ? `'${g.piece}'` : 'null'}, cells: Object.freeze([${g.cells.join(',')}]) })`).join(',\n')}\n  })`)
  .join(',\n');
fs.writeFileSync(
  OUT,
  `// Generado por tools/maleconExtraColliders.mjs desde los GLB de los sectores: no editar a mano.
// Piezas que se ven sólidas y no traían colisión: celdas de ${CELL} m [x, z, minY, maxY, ...] en el marco de cada sector.
// walkable: borde bajo que se pisa; piece: pieza que el mapa unido muda a la plaza del Sur (SOUTH_PLAZA.moved).
export const MALECON_EXTRA_COLLIDERS = Object.freeze({
${body}
});
`
);
