// client/js/world/miniTree.js
// Arbolito de Navidad de las casas: una versión de sala del árbol gigante del Cocora, con un regalo al pie. El sitio lo
// decide el mapa (`h.tree` en shared/map/destructibleHouses.js) y el regalo lo pone el servidor (server/room/loot.js).
// Está hecho por código y no con el modelo del árbol grande, que tiene 60 000 triángulos en 235 piezas: aquí son unos
// 400 triángulos por árbol y todos los del mapa se dibujan con dos llamadas (el árbol, y las luces y la estrella, que
// brillan también de noche).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { markSharedCocoraResource } from './cocoraAssets.js';
// (alto del arbolito, de la base de la matera a la punta de la estrella: cabe en los 1,8 m libres de su sitio)
import { MINI_TREE_HEIGHT } from '/shared/map/destructibleHouses.js';

const GREENS = ['#1f5b33', '#27703d', '#1c5230', '#2c7a44'];
const LIGHTS = ['#ff3b30', '#ffd34d', '#4fc3f7', '#ffffff', '#ff8a00'];
/** Pisos de follaje: [radio, alto, altura de su base]. */
const TIERS = [
  [0.5, 0.55, 0.36],
  [0.41, 0.5, 0.66],
  [0.31, 0.45, 0.93],
  [0.21, 0.4, 1.17]
];

/** Geometría sin índice, sin UV y de un solo color (por vértice), para fundirla con las demás. */
function part(geo, hex, x = 0, y = 0, z = 0, rotY = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function merge(parts) {
  const out = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

let _assets = null;

/** Geometrías y materiales del arbolito (se arman una vez y viven entre mapas). */
export function miniTreeAssets() {
  if (_assets) return _assets;
  const tree = [
    part(new THREE.CylinderGeometry(0.17, 0.13, 0.18, 8), '#a5532e', 0, 0.09, 0),
    part(new THREE.CylinderGeometry(0.05, 0.06, 0.3, 6), '#5a3a22', 0, 0.3, 0)
  ];
  const lights = [];
  TIERS.forEach(([r, h, base], i) => {
    tree.push(part(new THREE.ConeGeometry(r, h, 9), GREENS[i], 0, base + h / 2, 0, i * 0.37));
    // Bolas de colores sobre la falda de cada piso (menos arriba, donde el piso es más angosto)
    const count = 5 - i;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + i * 1.1;
      const up = 0.22;
      const rr = r * (1 - up) + 0.015;
      lights.push(part(new THREE.IcosahedronGeometry(0.036, 0), LIGHTS[(k + i * 2) % LIGHTS.length], Math.cos(a) * rr, base + h * up, Math.sin(a) * rr));
    }
  });
  const star = new THREE.OctahedronGeometry(0.075, 0);
  star.scale(1, 1.35, 0.55);
  lights.push(part(star, '#ffd34d', 0, MINI_TREE_HEIGHT - 0.1, 0));

  const treeGeo = merge(tree);
  const lightGeo = merge(lights);
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true });
  // Sin luz propia del escenario: las bolas y la estrella se ven encendidas también en el modo noche
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (const r of [treeGeo, lightGeo, treeMat, lightMat]) markSharedCocoraResource(r);
  _assets = { treeGeo, lightGeo, treeMat, lightMat };
  return _assets;
}

/**
 * Los arbolitos de un mapa, en un grupo con dos InstancedMesh.
 * @param {Array<{ x: number, y: number, z: number }>} list base de cada arbolito (sobre el piso de su casa)
 * @param {{ castShadow?: boolean }} [opts]
 */
export function createMiniTrees(list, { castShadow = true } = {}) {
  const { treeGeo, lightGeo, treeMat, lightMat } = miniTreeAssets();
  const group = new THREE.Group();
  group.name = 'houseMiniTrees';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  for (const [geo, mat, name] of /** @type {const} */ ([[treeGeo, treeMat, 'miniTree'], [lightGeo, lightMat, 'miniTreeLights']])) {
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    inst.name = name;
    inst.userData.keepSeparate = true;
    list.forEach((t, i) => {
      // Cada uno girado distinto (fijo por su sitio: igual para todos los jugadores)
      q.setFromAxisAngle(up, ((Math.abs(t.x * 7.3 + t.z * 3.1) % 1) + i * 0.618) * Math.PI * 2);
      inst.setMatrixAt(i, m.compose(p.set(t.x, t.y, t.z), q, one));
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = castShadow && mat === treeMat;
    inst.receiveShadow = mat === treeMat;
    group.add(inst);
  }
  return group;
}
