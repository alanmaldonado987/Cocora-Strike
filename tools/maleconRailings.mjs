// tools/maleconRailings.mjs
// Genera shared/map/maleconRailings.data.js: por dónde pasan de verdad las barandas de barrotes del Central y el Norte
// (las del modelo GLB de cada sector), como puntos cada ~0.35 m en el marco del sector. El servidor pone ahí sus postes
// de colisión: las cajas de baranda que traía el importador envolvían tramos en diagonal y se comían 2 m del andén.
// Uso: node tools/maleconRailings.mjs
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as THREE from 'three';
import { MALECON_DATA } from '../shared/map/maleconData.data.js';

const OUT = 'shared/map/maleconRailings.data.js';
const SECTORS = ['central', 'north'];
/** Barrotes y postes de las barandas de barrotes (no los pasamanos: son mallas largas). */
const RAIL_RE = /railing.*(bars|posts)|(bars|posts).*railing/i;
const SPACING = 0.35;

function nodeLocalMat(n) {
  return new THREE.Matrix4().compose(new THREE.Vector3(...n.getTranslation()), new THREE.Quaternion(...n.getRotation()), new THREE.Vector3(...n.getScale()));
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const out = {};
for (const key of SECTORS) {
  const sd = MALECON_DATA.sectors[key];
  const tf = sd.transform;
  const doc = await io.read(`client/assets/models/maps/malecon/${tf.file}`);
  const rootMat = new THREE.Matrix4().compose(new THREE.Vector3(...tf.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tf.rotY), new THREE.Vector3(tf.scale, tf.scale, tf.scale));
  const pts = [];
  const visit = (n, pm, path) => {
    const wm = new THREE.Matrix4().multiplyMatrices(pm, nodeLocalMat(n));
    const name = `${path} / ${n.getName()}`;
    const inst = n.getExtension('EXT_mesh_gpu_instancing');
    if (inst && RAIL_RE.test(n.getName())) {
      const t = inst.getAttribute('TRANSLATION');
      for (let i = 0; i < (t ? t.getCount() : 0); i++) {
        const p = new THREE.Vector3(...t.getElement(i, [0, 0, 0])).applyMatrix4(wm);
        pts.push([p.x, p.z, name]);
      }
    }
    for (const c of n.listChildren()) visit(c, wm, n.getName());
  };
  for (const s of doc.getRoot().listScenes()) for (const n of s.listChildren()) visit(n, rootMat, '');
  // Menos puntos: uno cada SPACING m (rejilla), en orden
  const seen = new Set();
  const kept = [];
  for (const [x, z] of pts) {
    const k = `${Math.round(x / SPACING)},${Math.round(z / SPACING)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    kept.push(Math.round(x * 100) / 100, Math.round(z * 100) / 100);
  }
  const groups = [...new Set(pts.map((p) => p[2]))];
  console.log(`${key}: ${pts.length} barrotes/postes → ${kept.length / 2} puntos (${groups.length} grupos)`);
  for (const g of groups) console.log('   ', g);
  out[key] = kept;
}
fs.writeFileSync(
  OUT,
  `// Generado por tools/maleconRailings.mjs desde los GLB de los sectores: no editar a mano.
// Barandas de barrotes del Central y el Norte: puntos [x0, z0, x1, z1, ...] cada ~${SPACING} m en el marco de cada sector.
export const MALECON_RAILINGS = Object.freeze({
${SECTORS.map((k) => `  ${k}: Object.freeze([${out[k].join(',')}])`).join(',\n')}
});
`
);
