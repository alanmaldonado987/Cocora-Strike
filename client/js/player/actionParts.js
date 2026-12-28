// client/js/player/actionParts.js
// Corredera, cerrojo o manija de carga que retrocede y vuelve con cada disparo, en las armas nuevas que la traen como
// pieza aparte (nodos 'slide', 'bolt' o 'charging_handle' del GLB, separados al importar con
// tools/import_cc0_weapon.mjs --split). Mismo patrón que magazinePart.js: la pieza cuelga de un grupo con el origen en
// el del arma y solo ese grupo se mueve. Lo usan la primera persona (viewmodel.triggerFire / update) y el avatar en
// tercera persona (soldierAvatar.triggerFireEffect / update).
import * as THREE from 'three';

/** Nombre de la pieza móvil -> cuánto retrocede, en fracción de su propio largo (eje Z del arma). */
export const ACTION_PART_TRAVEL = Object.freeze({
  slide: 0.3, // corredera de pistola: unos 5 cm en una de 18 cm
  bolt: 0.45, // tapa del cerrojo de la pistola ametralladora
  charging_handle: 0.7 // manija lateral del fusil: recorre su ranura
});
/** Cerrojo a mano (la .50): no salta con el disparo, lo mueve la mano en el ciclo de cerrojo (viewmodel FP_CYCLE). */
export const HAND_CYCLED = new Set(['heavy_sniper']);
/** Tiempos del ciclo en segundos: atrás y vuelta (≤ 80 ms, como un arma real a la vista). */
export const ACTION_BACK_S = 0.025;
export const ACTION_RETURN_S = 0.045;

const _box = new THREE.Box3();
const _inv = new THREE.Matrix4();
const _parts = new WeakMap();

/**
 * Cuánto va atrás la pieza (0 = en batería, 1 = atrás del todo) a `t` segundos del disparo. Lógica pura.
 * @param {number} t segundos desde el disparo (negativo o NaN = sin disparo)
 */
export function actionOffset(t) {
  if (!(t >= 0)) return 0;
  if (t < ACTION_BACK_S) return t / ACTION_BACK_S;
  const r = (t - ACTION_BACK_S) / ACTION_RETURN_S;
  if (r >= 1) return 0;
  // Vuelve con el muelle: rápido al principio y frena al entrar en batería
  return (1 - r) * (1 - r);
}

/**
 * La pieza móvil de un arma (una vez por modelo), colgada de un grupo en el origen del arma. null si no la trae.
 * @param {THREE.Object3D} weapon raíz del arma (+Z boca)
 */
export function actionParts(weapon) {
  if (_parts.has(weapon)) return _parts.get(weapon);
  let part = null;
  let travel = 0;
  for (const name of Object.keys(ACTION_PART_TRAVEL)) {
    part = weapon.getObjectByName(name);
    if (part) {
      travel = ACTION_PART_TRAVEL[name];
      break;
    }
  }
  if (!part) {
    _parts.set(weapon, null);
    return null;
  }
  weapon.updateMatrixWorld(true);
  // Largo de la pieza en el espacio del arma
  _box.setFromObject(part).applyMatrix4(_inv.copy(weapon.matrixWorld).invert());
  const length = Math.max(0, _box.max.z - _box.min.z);
  const holder = new THREE.Group();
  holder.name = 'actionHolder';
  weapon.add(holder);
  holder.updateMatrixWorld(true);
  holder.attach(part);
  // Se mueve cada fotograma: con su matriz automática aunque el arma esté congelada (core/matrixPolicy.js)
  holder.matrixAutoUpdate = true;
  const parts = { holder, distance: length * travel, firedAt: -1 };
  _parts.set(weapon, parts);
  return parts;
}

/** Arranca el ciclo con el disparo (mismo fotograma que el retroceso). */
export function kickAction(parts, now) {
  if (parts) parts.firedAt = now;
}

/**
 * Coloca la pieza: atrás y de vuelta tras cada disparo; con el cargador vacío se queda atrás hasta recargar.
 * Sin asignaciones.
 * @param {{ holder: THREE.Object3D, distance: number, firedAt: number }} parts
 * @param {number} now segundos (performance.now() / 1000)
 * @param {boolean} [empty] cargador vacío
 */
export function updateActionParts(parts, now, empty = false) {
  const t = parts.firedAt < 0 ? -1 : now - parts.firedAt;
  // Vacío: se queda atrás una vez acabada la ida del último disparo
  const k = empty && t >= ACTION_BACK_S ? 1 : actionOffset(t);
  parts.holder.position.z = k > 0 ? -parts.distance * k : 0;
}
