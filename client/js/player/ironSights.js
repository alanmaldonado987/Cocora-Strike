// client/js/player/ironSights.js
// Rieles y miras de hierro de cada arma (sección 2.2 del prompt de armas: "sin óptica, el arma se ve con su riel
// desnudo y sus miras de hierro propias").
//
// - IRON_LINES: la línea de mira (alza -> punto de mira) medida a mano en cada modelo que ya trae sus miras de hierro
//   (espacio del arma normalizada: metros, +Z hacia la boca, origen en la empuñadura). Antes se adivinaba con rayos
//   y en varios fusiles el ojo acababa dentro del cajón o detrás de la culata.
// - Con una óptica montada se ocultan las miras de hierro que la taparían (hideWithOptic; setIronSightsFolded).
// - railGeometry: riel Picatinny real (ranuras de 5.23 mm cada 10 mm) de las monturas de las miras (opticMount.js).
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
 * de las miras (algunos modelos las tienen corridas unos milímetros), en metros. Opcional: rail (tramo plano del lomo
 * donde se monta la óptica: altura `top` y z0..z1, medidos con
 * tools/measure_iron_lines.mjs; viewmodel.js lo usa para colocar la óptica y el ojo en ADS) y hideWithOptic (nodos
 * del modelo —alza y punto de mira de hierro— que se ocultan al montar una óptica para no taparla).
 * @type {Readonly<Record<string, { rz: number, ry: number, fz: number, fy: number, x?: number, rail?: { top: number, z0: number, z1: number }, hideWithOptic?: string[] }>>}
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
  // Armas nuevas (Meshy): alza y punto de mira medidos sobre la vista lateral con rejilla (cm). La recortada: muesca
  // del cajón y punto del lomo; la de ráfagas y la de tambor apuntan por el asa (riel encima); la .50, eje de su
  // telescópica de fábrica
  'glb:sawed_off': { rz: 0.145, ry: 0.0936, fz: 0.445, fy: 0.0996 },
  'glb:burst_pistol': { rz: -0.056, ry: 0.211, fz: 0.218, fy: 0.212 },
  'glb:rapid_pistol': { rz: -0.0195, ry: 0.146, fz: 0.2015, fy: 0.146 },
  // Armas nuevas: el ojo va justo sobre lo más alto del lomo (perfil medido en el navegador con la franja central
  // |x| < 3 cm). Más abajo, el asa del fusil de ráfagas, el alza del de infantería y el cajón de la de tambor tapaban
  // el centro de la pantalla al apuntar
  'glb:burst_rifle': { rz: -0.04, ry: 0.205, fz: 0.2, fy: 0.204, rail: { top: 0.185, z0: -0.04, z1: 0.24 } },
  // Fusil de infantería: el alza (pieza 'rear_sight', separada al importar) es un bloque sobre el riel que tapaba la óptica
  'glb:battle_rifle': { rz: 0.07, ry: 0.138, fz: 0.71, fy: 0.133, rail: { top: 0.1, z0: 0.07, z1: 0.2 }, hideWithOptic: ['rear_sight'] },
  'glb:drum_shotgun': { rz: 0.1, ry: 0.178, fz: 0.575, fy: 0.178, rail: { top: 0.172, z0: 0.11, z1: 0.27 } },
  'glb:heavy_sniper': { rz: -0.045, ry: 0.143, fz: 0.405, fy: 0.145 },
  // Riel: tapa de alimentación (~0.26) tras el alza; el aro del alza y su base se ocultan con óptica
  'glb:m249': { rz: 0.2297, ry: 0.2909, fz: 0.6402, fy: 0.2909, rail: { top: 0.26, z0: 0.31, z1: 0.43 }, hideWithOptic: ['rear_base', 'rear_ring'] }
});

// ---------- riel (una vez por largo, compartido) ----------
const RAIL_W = 0.0212;
const RAIL_BASE_H = 0.0055;
const TOOTH_H = 0.0038;
const PITCH = 0.01;
const SLOT_W = 0.00523;

const _railGeo = new Map();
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

/** Nodos de las miras de hierro del modelo que se ocultan con una óptica (IRON_LINES.hideWithOptic). */
const _hiddenOf = new WeakMap();

/**
 * Fija la línea de mira medida de la variante (si la tiene). Deja en userData: ironLine {rz, ry, fz, fy} y rail
 * {z0, z1, top}; las miras que estorban a una óptica, para setIronSightsFolded.
 * @param {THREE.Object3D} model arma normalizada (metros, +Z boca, origen en la empuñadura)
 * @param {string} variantId
 */
export function applyIronSights(model, variantId) {
  const line = IRON_LINES[variantId];
  if (!line) return;
  model.userData.ironLine = line;
  if (line.rail) model.userData.rail = { z0: line.rail.z0, z1: line.rail.z1, top: line.rail.top };
  if (line.hideWithOptic) {
    const parts = [];
    model.traverse((o) => { if (line.hideWithOptic.includes(o.name)) parts.push(o); });
    if (parts.length) _hiddenOf.set(model, parts);
  }
}

/** Oculta (true) o muestra las miras de hierro que taparían la óptica montada. */
export function setIronSightsFolded(model, folded) {
  if (!model) return;
  for (const part of _hiddenOf.get(model) || []) part.visible = !folded;
}

/** Nombre del grupo del pasador con su anilla dentro del modelo de una granada (viewmodel.js lo quita al cocinar). */
export const GRENADE_PIN_NAME = 'grenadePin';
