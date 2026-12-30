// client/js/player/tpWeaponMerge.js
// Las armas de los soldados (tercera persona) en una malla por material. Los modelos traen sueltas las piezas que mueve la
// primera persona (cargador, cerrojo, gatillo, miras…): la M4 son 14 y la AWM 23, casi todas con el mismo material, y cada
// una era una llamada de dibujo por soldado. En tercera persona ninguna se mueve sola.
// Lo fundido se comparte entre todos los soldados. Las miras se funden aparte (siguen marcadas isOptic: el apoyo de la mano
// no las mide). El cuchillo, de tres colores lisos, queda en una malla con el color en los vértices.
// No se funden: lo oculto (fogonazo, silenciador: se enciende aparte), el cohete del RPG (sale del tubo) ni las patas de la M2 (se abren al emplazarla).

import * as THREE from 'three';
import { mergeByMaterial, mergeMeshGeometries } from '../world/modelMerge.js';
import { markSharedCocoraResource } from '../world/cocoraAssets.js';
import { MOVING_PART_WEAPONS, LOOSE_MAG_WEAPONS } from './magazinePart.js';

/**
 * Cargador suelto solo para recargar (LOOSE_MAG_WEAPONS): por arma, las mallas fundidas con el cargador (las de siempre),
 * las mismas sin él (ocultas) y el nodo del cargador (oculto: lo muestra looseMagazine).
 * @type {WeakMap<THREE.Object3D, { full: THREE.Mesh[], noMag: THREE.Mesh[], mag: THREE.Object3D, on: boolean }>}
 */
const _loose = new WeakMap();

/**
 * Durante la recarga (on), el arma en la mano se ve sin su cargador fundido y el cargador de verdad queda a la vista para
 * que lo mueva magazinePart.js; fuera de ella, como siempre. null si el arma no tiene esa versión (y entonces su cargador,
 * si lo hay, ya va suelto). Sin asignaciones.
 * @param {THREE.Object3D} weapon
 * @param {boolean} on
 * @returns {boolean | null}
 */
export function looseMagazine(weapon, on) {
  const s = _loose.get(weapon);
  if (!s) return null;
  if (s.on !== on) {
    s.on = on;
    for (const m of s.full) m.visible = !on;
    for (const m of s.noMag) m.visible = on;
  }
  // El nodo queda visible: lo esconde su grupo (magazinePart.magazineParts) cuando no se recarga (soldierAvatar.js)
  s.mag.visible = true;
  return on;
}

/** Piezas fundidas, por arma y las geometrías de las que salen. @type {Map<string, THREE.BufferGeometry>} */
const _merged = new Map();
const _skipSlots = new Set(['hmg_m2']);
/** El cuchillo ya fundido: { geometry, material }. @type {{ geometry: THREE.BufferGeometry, material: THREE.Material } | null} */
let _knife = null;
const attributesOf = (g) => Object.keys(g.attributes).sort().map((n) => `${n}${g.attributes[n].itemSize}`).join();

/** Cuchillo o machete sin texturas: tres piezas de color liso en una. */
function mergeKnife(weapon) {
  const meshes = weapon.children.filter((o) => o.isMesh);
  if (meshes.length < 2 || meshes.some((m) => m.material.map || m.children.length)) return false;
  if (!_knife) {
    mergeByMaterial(weapon, { colorToVertex: true, keep: (o) => !(/** @type {any} */ (o).isMesh) });
    const now = weapon.children.filter((o) => o.isMesh);
    if (now.length !== 1) return true;
    _knife = { geometry: now[0].geometry, material: now[0].material };
    markSharedCocoraResource(_knife.geometry);
    markSharedCocoraResource(_knife.material);
    return true;
  }
  for (const m of meshes) m.removeFromParent();
  const mesh = new THREE.Mesh(_knife.geometry, _knife.material);
  mesh.castShadow = meshes[0].castShadow;
  mesh.receiveShadow = meshes[0].receiveShadow;
  weapon.add(mesh);
  return true;
}

/**
 * @template {THREE.Object3D | null} T
 * @param {T} weapon modelo recién creado para un soldado
 * @param {string} slot ranura del arma
 * @param {string} [variant] apariencia
 * @returns {T} el mismo objeto
 */
/** Piezas que se mueven solas al recargar (magazinePart.js): cargador y cañones abatibles. No se funden en las armas de MOVING_PART_WEAPONS. */
const MOVING_PARTS = new Set(['magazine', 'barrels', 'forend', 'slide', 'bolt', 'charging_handle']);

export function mergeHeldWeapon(weapon, slot, variant = '') {
  if (!weapon || _skipSlots.has(slot)) return weapon;
  if (slot === 'fists' && mergeKnife(weapon)) return weapon;
  // Los nodos a los que apunta el arma (boca, fogonazo…) siguen siendo los suyos
  const referenced = new Set(Object.values(weapon.userData).filter((v) => /** @type {any} */ (v)?.isObject3D));
  const keepMoving = MOVING_PART_WEAPONS.has(slot);
  // Las cuatro clásicas: el cargador se funde como siempre, pero además se arma la versión sin él para la recarga
  const looseMag = LOOSE_MAG_WEAPONS.has(slot) ? weapon.getObjectByName('magazine') : null;
  const inMag = (o) => {
    for (let p = o; p && p !== weapon; p = p.parent) if (p === looseMag) return true;
    return false;
  };
  const loose = looseMag ? { full: [], noMag: [], mag: looseMag, on: false } : null;
  /** @type {Map<string, THREE.Mesh[]>} */
  const groups = new Map();
  const visit = (o) => {
    if (o !== weapon && (!o.visible || referenced.has(o) || (keepMoving && MOVING_PARTS.has(o.name)) || /^rocketbullet/i.test(o.name))) return;
    if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material) && !o.children.length) {
      const key = `${o.material.uuid}|${attributesOf(o.geometry)}|${o.castShadow}|${o.receiveShadow}|${o.renderOrder}|${o.userData.isOptic ? 1 : 0}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    }
    for (const c of o.children) visit(c);
  };
  visit(weapon);
  if (![...groups.values()].some((l) => l.length > 1)) return weapon;
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    // (todas las copias de una variante tienen las piezas en el mismo sitio)
    const key = `${slot}|${variant}|${meshes.map((m) => m.geometry.id).join()}`;
    let geometry = _merged.get(key);
    if (!geometry) {
      weapon.updateMatrixWorld(true);
      geometry = mergeMeshGeometries(meshes, new THREE.Matrix4().copy(weapon.matrixWorld).invert());
      markSharedCocoraResource(geometry);
      _merged.set(key, geometry);
    }
    const [first] = meshes;
    const withMag = loose ? meshes.filter(inMag) : [];
    const mesh = new THREE.Mesh(geometry, first.material);
    // (con el nombre de una pieza que no sea el cargador: magazinePart busca 'magazine' por nombre)
    mesh.name = withMag.includes(first) ? meshes.find((m) => !withMag.includes(m))?.name || 'cuerpo' : first.name;
    if (first.userData.isOptic) mesh.userData.isOptic = true;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    if (withMag.length) {
      // La misma pieza sin el cargador, oculta hasta la recarga (compartida como la otra)
      const rest = meshes.filter((m) => !withMag.includes(m));
      if (rest.length) {
        const keyNoMag = `${key}|sin-cargador`;
        let g2 = _merged.get(keyNoMag);
        if (!g2) {
          g2 = mergeMeshGeometries(rest, new THREE.Matrix4().copy(weapon.matrixWorld).invert());
          markSharedCocoraResource(g2);
          _merged.set(keyNoMag, g2);
        }
        const noMag = new THREE.Mesh(g2, first.material);
        noMag.name = `${mesh.name}_sinCargador`;
        noMag.castShadow = mesh.castShadow;
        noMag.receiveShadow = mesh.receiveShadow;
        noMag.renderOrder = mesh.renderOrder;
        noMag.visible = false;
        weapon.add(noMag);
        loose.noMag.push(noMag);
      }
      loose.full.push(mesh);
    }
    for (const m of meshes) {
      // El cargador se queda en su nodo (oculto): es el que se mueve en la recarga
      if (withMag.includes(m)) continue;
      // Los grupos que se quedan vacíos tampoco hacen falta
      let p = m.parent;
      m.removeFromParent();
      while (p && p !== weapon && !p.children.length && !referenced.has(p) && !(/** @type {any} */ (p).isMesh)) {
        const up = p.parent;
        p.removeFromParent();
        p = up;
      }
    }
    weapon.add(mesh);
  }
  if (loose?.full.length) {
    loose.mag.visible = false;
    _loose.set(weapon, loose);
  }
  return weapon;
}
