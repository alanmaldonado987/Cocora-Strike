// client/js/player/ironSights.js
// Rieles y miras de hierro de cada arma (sección 2.2 del prompt de armas: "sin óptica, el arma se ve con su riel
// desnudo y sus miras de hierro propias").
//
// - IRON_LINES: la línea de mira (alza -> punto de mira) medida a mano en cada modelo que ya trae sus miras de hierro
//   (espacio del arma normalizada: metros, +Z hacia la boca, origen en la empuñadura). Antes se adivinaba con rayos
//   y en varios fusiles el ojo acababa dentro del cajón o detrás de la culata.
// - Kit de riel: Picatinny real (ranuras de 5.23 mm cada 10 mm) y miras abatibles (BUIS) para los modelos que traían
//   un bloque de mira pegado (la M4 de época, el M4-T y el MP-9 detallados): se quita el bloque y se monta el kit.
//   Con una óptica montada las abatibles se pliegan (viewmodel.js -> setIronSightsFolded).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Telescópica de cazador de fábrica de la AWM (weaponVariants.js la monta con estos valores): altura (m) del lomo del
 * cajón medida con tools/measure_iron_lines.mjs (franja central, entre z 0.08 y 0.30) y z del centro del tubo.
 */
export const AWM_SCOPE = Object.freeze({ railY: 0.161, z: 0.17 });
// Del modelo del cazador (opticModels.js, housing 'hunter'): eje a 4.6 cm sobre la base de los anillos y tubo de 32 cm
const HUNTER_BELOW = 0.046;
const HUNTER_HALF_LEN = 0.16;

/**
 * Línea de mira de los modelos con miras propias: alza (rz, ry), punto de mira (fz, fy) y desvío lateral x del centro
 * de las miras (algunos modelos las tienen corridas unos milímetros), en metros. Opcional: trim (caja de la pieza del
 * modelo que tapa la línea, se recorta), peep / notch (el alza pasa a ser una dioptra fija o una muesca en U, en la
 * línea), rail (tramo plano del lomo donde se monta la óptica: altura `top` y z0..z1, medidos con
 * tools/measure_iron_lines.mjs; viewmodel.js lo usa para colocar la óptica y el ojo en ADS) y hideWithOptic (nodos
 * del modelo —alza y punto de mira de hierro— que se ocultan al montar una óptica para no taparla).
 * @type {Readonly<Record<string, { rz: number, ry: number, fz: number, fy: number, x?: number, trim?: { z0: number, z1: number, y0: number, anyVertex?: boolean }, peep?: boolean, notch?: boolean, rail?: { top: number, z0: number, z1: number }, hideWithOptic?: string[] }>>}
 */
export const IRON_LINES = Object.freeze({
  // Arsenal CC0: medidas con tools/measure_iron_lines.mjs sobre el modelo normalizado (cima del alza y del punto de mira)
  // Riel: corredera plana (z 0.03..0.12, lomo a 0.062)
  'glb:makarov': { rz: 0.007, ry: 0.065, fz: 0.133, fy: 0.0642, rail: { top: 0.062, z0: 0.03, z1: 0.12 } },
  // Riel: costilla del cañón entre el alza y el punto de mira (lomo ~0.086)
  'glb:revolver_357': { rz: 0.034, ry: 0.0951, fz: 0.21, fy: 0.0954, rail: { top: 0.086, z0: 0.08, z1: 0.19 } },
  // Riel: lomo del cajón (~0.105). Alza (ojo) a 0.113, unos mm sobre el lomo: a 0.1087 el cajón tapaba la cuenta
  'glb:shotgun_870': { rz: 0.07, ry: 0.113, fz: 0.71, fy: 0.114, rail: { top: 0.105, z0: 0.12, z1: 0.24 } },
  // Riel: tapa plana del cajón entre el tambor del alza y el guardamanos (0.1278)
  'glb:mp5': { rz: 0.027, ry: 0.139, fz: 0.368, fy: 0.138, rail: { top: 0.1278, z0: 0.06, z1: 0.19 } },
  // Riel: lomo plano del cajón y guardamanos (0.1072); alza y punto de mira (sight, sight_2, front_post) se ocultan con óptica
  'glb:m4a1': { rz: 0.04, ry: 0.1379, fz: 0.445, fy: 0.1433, rail: { top: 0.1072, z0: 0.08, z1: 0.4 }, hideWithOptic: ['sight', 'sight_2', 'front_post'] },
  // Riel: tapa del cajón (~0.112) bajo el alza; alza y punto de mira son nodos propios (rear_sight, front_post, separados
  // al importar con --split) y se ocultan con óptica
  'glb:ak47': { rz: 0.228, ry: 0.1385, fz: 0.613, fy: 0.1426, rail: { top: 0.112, z0: 0.16, z1: 0.3 }, hideWithOptic: ['rear_sight', 'front_post'] },
  // AWM: la línea es el eje óptico de la telescópica de fábrica (del ocular al objetivo), no miras de hierro
  'glb:awm': { rz: AWM_SCOPE.z - HUNTER_HALF_LEN, ry: AWM_SCOPE.railY + HUNTER_BELOW, fz: AWM_SCOPE.z + HUNTER_HALF_LEN, fy: AWM_SCOPE.railY + HUNTER_BELOW },
  // Riel: tapa de alimentación (~0.26) tras el alza; el aro del alza y su base se ocultan con óptica
  'glb:m249': { rz: 0.2297, ry: 0.2909, fz: 0.6402, fy: 0.2909, rail: { top: 0.26, z0: 0.31, z1: 0.43 }, hideWithOptic: ['rear_base', 'rear_ring'] }
});

/**
 * Modelos que traen un bloque de mira pegado y llevan el kit de riel:
 * - trim: caja (en el espacio del arma) cuyo contenido se recorta del modelo GLB (el bloque de mira);
 * - rail: tramo de riel [z0, z1] a la altura `top` (si no hay, se mide el lomo del cajón);
 * - rear / front: dónde van el alza y el punto de mira abatibles (z); front null = el arma ya trae su poste.
 */
const KITS = {
  'glb:m4_carbine': { trim: { z0: 0.022, z1: 0.185, y0: 0.124 }, rail: { z0: -0.035, z1: 0.205, top: 0.125 }, rear: -0.02, frontPost: { z: 0.445, y: 0.15 } },
  'v2:rifle-m4t': { rail: { z0: -0.03, z1: 0.2 }, rear: -0.015, front: 0.43 },
  'v2:subfusil-mp9': { rail: { z0: -0.04, z1: 0.14 }, rear: -0.03, front: 0.2 }
};

/** Partes de los modelos v2 que son el bloque de mira (se quitan antes de fusionar el modelo). */
export const V2_PARTS_REPLACED_BY_KIT = Object.freeze({ 'rifle-m4t': ['mira'], 'subfusil-mp9': ['mira'] });

// ---------- geometría del kit (una vez, compartida) ----------
const RAIL_W = 0.0212;
const RAIL_BASE_H = 0.0055;
const TOOTH_H = 0.0038;
const PITCH = 0.01;
const SLOT_W = 0.00523;

let _mats = null;
function mats(makeMat) {
  if (!_mats) {
    _mats = {
      metal: makeMat(new THREE.MeshStandardMaterial({ color: '#1f2327', roughness: 0.5, metalness: 0.6 })),
      steel: makeMat(new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.35, metalness: 0.8 }))
    };
  }
  return _mats;
}

const _railGeo = new Map();
/** Alto del riel Picatinny (dientes + base), m. */
export const RAIL_HEIGHT = TOOTH_H + RAIL_BASE_H;

/**
 * Riel Picatinny de `len` m: base en T y dientes con ranuras de 5.23 mm cada 10 mm; la parte de arriba en y = 0.
 * Compartido por largo (no se libera); también lo usan las monturas de las miras (opticMount.js).
 */
export function railGeometry(len) {
  const key = Math.round(len * 1000);
  if (_railGeo.has(key)) return _railGeo.get(key);
  const parts = [];
  const base = new THREE.BoxGeometry(RAIL_W * 0.78, RAIL_BASE_H, len);
  base.translate(0, -TOOTH_H - RAIL_BASE_H / 2, 0);
  parts.push(base);
  const n = Math.max(1, Math.floor(len / PITCH));
  const start = -((n - 1) * PITCH) / 2;
  for (let i = 0; i < n; i++) {
    // Diente con los bordes en "V" (el perfil del riel): una caja ancha y dos chaflanes
    const t = new THREE.BoxGeometry(RAIL_W, TOOTH_H, PITCH - SLOT_W);
    t.translate(0, -TOOTH_H / 2, start + i * PITCH);
    parts.push(t);
  }
  // Lomo continuo bajo las ranuras (las ranuras no atraviesan el riel)
  const spine = new THREE.BoxGeometry(RAIL_W * 0.62, TOOTH_H * 0.55, len);
  spine.translate(0, -TOOTH_H * 0.72, 0);
  parts.push(spine);
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()), false);
  _railGeo.set(key, g);
  return g;
}

/** Alza de muesca en U (fusiles de época): placa de 18 mm con la muesca de 2.6 mm arriba; el borde de arriba en y = 0. */
function notchGeometry() {
  const parts = [];
  for (const s of [-1, 1]) {
    const side = new THREE.BoxGeometry(0.0077, 0.0075, 0.004);
    side.translate(s * (0.0013 + 0.0077 / 2), -0.0075 / 2, 0);
    parts.push(side);
  }
  const bottom = new THREE.BoxGeometry(0.0026, 0.0035, 0.004);
  bottom.translate(0, -0.0075 + 0.0035 / 2, 0);
  parts.push(bottom);
  return mergeGeometries(parts.map((p) => p.toNonIndexed()), false);
}

let _buisGeo = null;
/** Geometrías de las miras abatibles: base (abrazadera) y hoja; la hoja gira sobre su borde inferior. */
function buisGeometry() {
  if (_buisGeo) return _buisGeo;
  const base = new THREE.BoxGeometry(0.022, 0.009, 0.03);
  base.translate(0, 0.0045, 0);
  // Alza: hoja con dioptra (aro) arriba, ~24 mm sobre el riel
  const rearParts = [];
  // La placa queda por debajo de la dioptra (el agujero se ve limpio) y un puente entre las orejas sostiene el aro
  const plate = new THREE.BoxGeometry(0.019, 0.012, 0.005);
  plate.translate(0, 0.006, 0);
  rearParts.push(plate);
  const bridge = new THREE.BoxGeometry(0.019, 0.0016, 0.004);
  bridge.translate(0, 0.0128, 0);
  rearParts.push(bridge);
  for (const x of [-0.0075, 0.0075]) {
    const ear = new THREE.BoxGeometry(0.004, 0.0175, 0.005);
    ear.translate(x, 0.0205, 0);
    rearParts.push(ear);
  }
  const ring = new THREE.TorusGeometry(0.0032, 0.0012, 8, 16);
  ring.translate(0, 0.0175, 0);
  rearParts.push(ring);
  // Punto de mira: poste con dos orejas que lo protegen
  const frontParts = [];
  const fplate = new THREE.BoxGeometry(0.017, 0.012, 0.005);
  fplate.translate(0, 0.006, 0);
  frontParts.push(fplate);
  const post = new THREE.BoxGeometry(0.0022, 0.012, 0.0022);
  post.translate(0, 0.0175, 0);
  frontParts.push(post);
  for (const x of [-0.0072, 0.0072]) {
    const ear = new THREE.BoxGeometry(0.0035, 0.017, 0.005);
    ear.translate(x, 0.0145, 0);
    frontParts.push(ear);
  }
  _buisGeo = {
    base,
    rear: mergeGeometries(rearParts.map((p) => (p.index ? p.toNonIndexed() : p)), false),
    front: mergeGeometries(frontParts.map((p) => (p.index ? p.toNonIndexed() : p)), false),
    notch: notchGeometry(),
    // Centro de la dioptra y punta del poste sobre la base de la hoja
    rearEye: 0.0175,
    frontTip: 0.0235
  };
  return _buisGeo;
}

/** Lo más alto del arma (sin el kit) entre z0 y z1 y cerca del eje: el lomo del cajón o del guardamanos. */
function topBetween(model, z0, z1) {
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  let top = -Infinity;
  model.traverse((o) => {
    if (!o.isMesh || o.userData.isKit || o.userData.isOptic) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      if (v.z >= z0 && v.z <= z1 && Math.abs(v.x) < 0.02 && v.y > top) top = v.y;
    }
  });
  return Number.isFinite(top) ? top : null;
}

const _trimmed = new WeakSet();
/** Hojas abatibles de cada arma (fuera de userData: Object3D.clone copia userData con JSON). */
const _buisOf = new WeakMap();
/** Nodos de las miras de hierro del modelo que se ocultan con una óptica (IRON_LINES.hideWithOptic). */
const _hiddenOf = new WeakMap();
/**
 * Quita del modelo (geometría compartida, una vez) los triángulos cuyo centro cae en la caja `trim` (con anyVertex,
 * basta con que un vértice suba de y0: no quedan astillas de la pieza recortada). x1 opcional: solo a la izquierda de x1.
 */
function trimRegion(model, trim) {
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isMesh || o.userData.isKit || _trimmed.has(o.geometry)) return;
    const g = o.geometry;
    _trimmed.add(g);
    m.multiplyMatrices(inv, o.matrixWorld);
    const pos = g.attributes.position;
    const idx = g.index;
    const triCount = (idx ? idx.count : pos.count) / 3;
    const keep = [];
    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(m);
      b.fromBufferAttribute(pos, i1).applyMatrix4(m);
      c.fromBufferAttribute(pos, i2).applyMatrix4(m);
      const cy = trim.anyVertex ? Math.max(a.y, b.y, c.y) : (a.y + b.y + c.y) / 3;
      const cz = (a.z + b.z + c.z) / 3;
      if (cz > trim.z0 && cz < trim.z1 && cy > trim.y0 && (trim.x1 === undefined || (a.x + b.x + c.x) / 3 < trim.x1)) continue;
      keep.push(i0, i1, i2);
    }
    g.setIndex(keep);
    g.computeBoundingSphere();
    g.computeBoundingBox();
  });
}

/**
 * Monta el kit de riel y miras de hierro (si la variante lo lleva) o fija su línea de mira medida.
 * Deja en userData: ironLine {rz, ry, fz, fy} y rail {z0, z1, top}; las hojas abatibles, para setIronSightsFolded.
 * @param {THREE.Object3D} model arma normalizada (metros, +Z boca, origen en la empuñadura)
 * @param {string} variantId
 * @param {(m: THREE.Material) => THREE.Material} makeMat convierte el material al estilo del juego (toon)
 * @param {(r: object) => void} markShared marca geometría/material como compartidos
 */
export function applyIronSights(model, variantId, makeMat, markShared) {
  const line = IRON_LINES[variantId];
  if (line) {
    if (line.trim) trimRegion(model, line.trim);
    if (line.peep || line.notch) {
      const g = buisGeometry();
      const M = mats(makeMat);
      const geo = line.peep ? g.rear : g.notch;
      const mat = line.peep ? M.steel : M.metal;
      markShared(geo);
      markShared(mat);
      const rear = new THREE.Mesh(geo, mat);
      rear.position.set(line.x ?? 0, line.peep ? line.ry - g.rearEye : line.ry, line.rz);
      rear.userData.isKit = true;
      model.add(rear);
    }
    model.userData.ironLine = line;
    if (line.rail) model.userData.rail = { z0: line.rail.z0, z1: line.rail.z1, top: line.rail.top };
    if (line.hideWithOptic) {
      const parts = [];
      model.traverse((o) => { if (line.hideWithOptic.includes(o.name)) parts.push(o); });
      if (parts.length) _hiddenOf.set(model, parts);
    }
    return;
  }
  const kit = KITS[variantId];
  if (!kit) return;
  if (kit.trim) trimRegion(model, kit.trim);
  const M = mats(makeMat);
  const g = buisGeometry();
  const top = kit.rail.top ?? topBetween(model, kit.rail.z0, kit.rail.z1) ?? 0.08;
  const len = kit.rail.z1 - kit.rail.z0;
  const railGeo = railGeometry(len);
  for (const r of [railGeo, g.base, g.rear, g.front, M.metal, M.steel]) markShared(r);
  const rail = new THREE.Mesh(railGeo, M.metal);
  rail.position.set(0, top, (kit.rail.z0 + kit.rail.z1) / 2);
  rail.userData.isKit = true;
  model.add(rail);
  const buis = [];
  const addBuis = (geo, z, baseY, fold) => {
    const base = new THREE.Mesh(g.base, M.metal);
    base.position.set(0, baseY, z);
    base.userData.isKit = true;
    model.add(base);
    const leaf = new THREE.Mesh(geo, M.steel);
    leaf.position.set(0, baseY + 0.009, z);
    leaf.userData.isKit = true;
    leaf.userData.foldAngle = fold;
    model.add(leaf);
    buis.push(leaf);
  };
  // Alza abatible al fondo del riel: la dioptra queda a rearEye sobre la hoja
  addBuis(g.rear, kit.rear, top, Math.PI / 2);
  const eyeY = top + 0.009 + g.rearEye;
  let front;
  if (kit.frontPost) {
    // La M4 de época ya trae su poste delantero fijo (en el bloque de gases)
    front = { fz: kit.frontPost.z, fy: kit.frontPost.y };
  } else {
    // Punto de mira abatible sobre el guardamanos, a la altura justa para que su punta quede en la línea de la dioptra
    const hgTop = topBetween(model, kit.front - 0.03, kit.front + 0.03) ?? top;
    const baseY = Math.min(eyeY - 0.009 - g.frontTip, Math.max(hgTop, top - 0.02));
    const riser = eyeY - 0.009 - g.frontTip - baseY;
    if (riser > 0.002) {
      // Alza la base con un taco si el guardamanos es más bajo que el riel
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.02, riser, 0.026), M.metal);
      block.position.set(0, baseY + riser / 2, kit.front);
      block.userData.isKit = true;
      model.add(block);
    }
    addBuis(g.front, kit.front, baseY + Math.max(0, riser), -Math.PI / 2);
    front = { fz: kit.front, fy: eyeY };
  }
  model.userData.ironLine = { rz: kit.rear, ry: eyeY, fz: front.fz, fy: front.fy };
  model.userData.rail = { z0: kit.rail.z0, z1: kit.rail.z1, top };
  _buisOf.set(model, buis);
}

/** Pliega (true) o levanta las miras abatibles de un arma (con óptica se pliegan para no taparla). */
export function setIronSightsFolded(model, folded) {
  if (!model) return;
  for (const part of _hiddenOf.get(model) || []) part.visible = !folded;
  for (const leaf of _buisOf.get(model) || []) leaf.rotation.x = folded ? leaf.userData.foldAngle : 0;
}

// ---------- pasador de las granadas ----------
/** Nombre del grupo del pasador con su anilla dentro del modelo de una granada (viewmodel.js lo quita al cocinar). */
export const GRENADE_PIN_NAME = 'grenadePin';

/**
 * Granadas GLB con la anilla fundida en la malla: se recorta y se cambia por un pasador propio que se puede quitar.
 * ring: centro de la anilla (normal de su plano por +Z), radio y grosor; trim: caja de la anilla original.
 */
const GLB_GRENADE_PINS = {};

let _pinMat = null;
/**
 * Pasador de las granadas GLB (las v2 traen el suyo como pieza aparte; weaponVariants.js).
 * @param {THREE.Object3D} model
 * @param {string} variantId
 * @param {(m: THREE.Material) => THREE.Material} makeMat
 * @param {(r: object) => void} markShared
 */
export function addGrenadePin(model, variantId, makeMat, markShared) {
  const spec = GLB_GRENADE_PINS[variantId];
  if (!spec) return;
  trimRegion(model, spec.trim);
  _pinMat ??= makeMat(new THREE.MeshStandardMaterial({ color: '#b9bcc0', roughness: 0.3, metalness: 0.85 }));
  const { ring, pinTo } = spec;
  const torus = new THREE.TorusGeometry(ring.r, ring.t, 6, 18);
  const len = Math.abs(pinTo.x - (ring.x + ring.r));
  const bar = new THREE.CylinderGeometry(ring.t * 0.9, ring.t * 0.9, len, 6);
  bar.rotateZ(Math.PI / 2);
  bar.translate(ring.r + len / 2, 0, 0);
  const geo = mergeGeometries([torus.toNonIndexed(), bar.toNonIndexed()], false);
  markShared(geo);
  markShared(_pinMat);
  const g = new THREE.Group();
  g.name = GRENADE_PIN_NAME;
  const mesh = new THREE.Mesh(geo, _pinMat);
  mesh.position.set(ring.x, ring.y, ring.z);
  g.add(mesh);
  model.add(g);
}
