// client/js/player/magazinePart.js
// Cargador de verdad en la recarga de las armas que lo traen como pieza aparte (nodo 'magazine' del GLB: las armas nuevas
// de Meshy, separado al importar con tools/import_cc0_weapon.mjs --split). Lo usan la primera persona (viewmodel.js) y
// el avatar en tercera persona (soldierAvatar.js) con la muestra de reloadMotion.js:
//   toMag..suelta    el cargador sale con la mano (desplazado lo que se aleja la mano del brocal, rs.well)
//   suelta..coge     el viejo cae por gravedad y la mano baja a por el nuevo (sin cargador en el arma)
//   coge..magIn      el nuevo sube con la mano y entra
//   resto            en su sitio
// Las fases de soltar y coger son las mismas que las del cargador de utilería (viewmodel.updateReloadProp).
import * as THREE from 'three';
import { BREAK_HINGE, BREAK_OPEN_RAD } from './reloadMotion.js';

const _v = new THREE.Vector3();
/** arma -> sus piezas (fuera de userData: Object3D.clone copia userData con JSON y el grupo tiene padre) */
const _parts = new WeakMap();

/** Tramos del cargador en la recarga: en su sitio, en la mano o cayendo (el viejo). */
export const MAG_PHASE = Object.freeze({ SEATED: 0, HAND: 1, FALL: 2 });

/** ¿En qué tramo de la recarga va el cargador? (MAG_PHASE). Lógica pura. */
export function magazinePhase(p, ph) {
  if (!ph || p < ph.toMag || p >= ph.magIn) return MAG_PHASE.SEATED;
  const dropAt = ph.magOut - (ph.magOut - ph.toMag) * 0.12;
  const pickAt = ph.magOut + (ph.magIn - ph.magOut) * 0.22;
  if (p < dropAt || p >= pickAt) return MAG_PHASE.HAND;
  return MAG_PHASE.FALL;
}

/**
 * Piezas del cargador de un arma (una vez por modelo): el cargador colgado de un grupo con el origen en el
 * del arma (se mueve en su espacio) y una copia para el viejo que cae. null si el modelo no trae 'magazine'.
 * @param {THREE.Object3D} weapon raíz del arma (espacio de reloadMotion: +Z boca, origen en la empuñadura)
 */
export function magazineParts(weapon) {
  if (_parts.has(weapon)) return _parts.get(weapon);
  const mag = weapon.getObjectByName('magazine');
  if (!mag) {
    _parts.set(weapon, null);
    return null;
  }
  weapon.updateMatrixWorld(true);
  const holder = new THREE.Group();
  holder.name = 'magazineHolder';
  weapon.add(holder);
  holder.updateMatrixWorld(true);
  holder.attach(mag);
  const fall = holder.clone();
  fall.name = 'magazineFall';
  fall.visible = false;
  weapon.add(fall);
  // Se mueven cada fotograma: con su matriz automática aunque el arma esté congelada (core/matrixPolicy.js)
  holder.matrixAutoUpdate = true;
  fall.matrixAutoUpdate = true;
  // Gravedad en unidades del arma (puede ir escalada en la mano)
  weapon.updateWorldMatrix(true, false);
  const gravity = 9.8 / (weapon.getWorldScale(_v).x || 1);
  const parts = { holder, fall, gravity, vel: 0, y: 0 };
  _parts.set(weapon, parts);
  return parts;
}

/**
 * Coloca el cargador según la muestra de la recarga (rs = salida de sampleReloadMotion, con hand, well y phases) en el
 * progreso p; rs null = sin recargar (en su sitio). Sin asignaciones.
 * @param {{ holder: THREE.Object3D, fall: THREE.Object3D, gravity: number, vel: number, y: number }} parts
 */
export function updateMagazineParts(parts, rs, p, dt) {
  const { holder, fall } = parts;
  const phase = rs?.well ? magazinePhase(p, rs.phases) : MAG_PHASE.SEATED;
  if (phase === MAG_PHASE.SEATED) {
    holder.position.set(0, 0, 0);
    holder.visible = true;
    fall.visible = false;
    return;
  }
  const h = rs.hand;
  const w = rs.well;
  if (phase === MAG_PHASE.HAND) {
    holder.position.set(h.x - w.x, h.y - w.y, h.z - w.z);
    holder.visible = true;
    fall.visible = false;
    return;
  }
  // Cae el viejo desde donde lo soltó la mano (el grupo guarda el último fotograma en la mano)
  if (!fall.visible) {
    fall.position.copy(holder.position);
    parts.vel = 0;
    parts.y = holder.position.y;
    fall.visible = true;
  }
  holder.visible = false;
  parts.vel += parts.gravity * dt;
  parts.y -= parts.vel * dt;
  fall.position.y = parts.y;
}

// ---- Recortada abatible: cañones y guardamanos sobre la bisagra ----

const _breakParts = new WeakMap();

/**
 * Armas cuyo GLB trae piezas que se mueven al recargar (cargador separado o cañones abatibles). Solo estas las dejan
 * sueltas en tercera persona: el AK, la M4, el MP5 o la Makarov también tienen un nodo 'magazine', y dejarlo suelto en
 * cada soldado sumaba una malla por arma (también las colgadas) sin su nivel de detalle de lejos.
 */
export const MOVING_PART_WEAPONS = new Set(['sawed_off', 'burst_pistol', 'rapid_pistol', 'burst_rifle', 'battle_rifle', 'drum_shotgun', 'heavy_sniper']);

/**
 * Las cuatro clásicas (Makarov, MP5, M4, AK): su cargador sí se mueve en tercera persona, pero solo mientras recargan.
 * El resto del tiempo siguen fundidas con el cargador dentro (y colgadas, siempre): tpWeaponMerge.mergeHeldWeapon les
 * arma además una versión sin cargador, y looseMagazine la cambia por la de siempre durante la recarga. La corredera y
 * la manija no se mueven solas con el disparo (eso es de MOVING_PART_WEAPONS).
 */
export const LOOSE_MAG_WEAPONS = new Set(['pistol', 'smg', 'assault_rifle', 'rifle']);

/** Armas cuya mano izquierda recarga con la palma en el cargador de verdad y cerrándose sobre él (soldierAvatar.js). */
export const PALM_RELOAD_WEAPONS = new Set([...LOOSE_MAG_WEAPONS, 'burst_pistol', 'rapid_pistol', 'burst_rifle', 'battle_rifle', 'drum_shotgun', 'heavy_sniper']);

/**
 * Cañones de la recortada (piezas 'barrels' y 'forend' del GLB) colgados de un grupo en la bisagra
 * (reloadMotion.BREAK_HINGE, espacio del arma). null si el modelo no las trae.
 * @param {THREE.Object3D} weapon
 */
export function breakActionParts(weapon) {
  if (_breakParts.has(weapon)) return _breakParts.get(weapon);
  const barrels = weapon.getObjectByName('barrels');
  const forend = weapon.getObjectByName('forend');
  if (!barrels || !forend) {
    _breakParts.set(weapon, null);
    return null;
  }
  weapon.updateMatrixWorld(true);
  const pivot = new THREE.Group();
  pivot.name = 'breakHinge';
  pivot.position.set(0, BREAK_HINGE.y, BREAK_HINGE.z);
  pivot.matrixAutoUpdate = true;
  weapon.add(pivot);
  pivot.updateMatrixWorld(true);
  pivot.attach(barrels);
  pivot.attach(forend);
  const parts = { pivot };
  _breakParts.set(weapon, parts);
  return parts;
}

/** Abre los cañones: open 0 (cerrada) .. 1 (abierta del todo; reloadMotion.BREAK_OPEN_RAD). */
export function updateBreakAction(parts, open) {
  parts.pivot.rotation.x = Math.max(0, Math.min(1, open || 0)) * BREAK_OPEN_RAD;
}
