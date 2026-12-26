// client/js/player/weaponVariants.js
// Fábrica de apariencias de arma (ver shared/weaponVariants.js). Todas las variantes cumplen el MISMO contrato que
// el resto del juego espera de un arma:
//   - grupo con el cañón (o la hoja) hacia +Z y el origen en la empuñadura (donde va la mano derecha);
//   - userData.muzzleTip (boca del cañón / punta de la hoja), userData.muzzleFlash (fogonazo, armas de fuego) y
//     userData.forendGripPos (dónde apoya la mano izquierda);
//   - userData.isNormalizedModel = true (posición en primera persona calculada desde su geometría).
// Los modelos GLB (cocoraAssets.js) comparten geometría y materiales entre copias. Si un GLB no cargó, el arma
// procedural v1 de siempre ("client/js/models/armasV1.js") o el machete cafetero.

import * as THREE from 'three';
import { createArmasV1WeaponMesh } from '../models/armasV1.js';
import { getWeaponVariant, DEFAULT_WEAPON_SKINS, WEAPON_VARIANT_SLOTS } from '/shared/weaponVariants.js';
import { createCocoraModel, markSharedCocoraResource, isSharedCocoraResource, toToonMaterial } from '../world/cocoraAssets.js';
import { createClaymoreModel } from '../world/explosiveModels.js';
import { installMuzzleFlash } from './muzzleFlash.js';
import { createOpticModel } from './opticModels.js';
import { applyIronSights, GRENADE_PIN_NAME, AWM_SCOPE } from './ironSights.js';
import { SIGHTS } from '/shared/sights.js';
import { CLASSIC_FALLBACK } from './weaponTraits.js';
import { MELEE_HANDS } from '/shared/melee.js';

const HANDGUNS = new Set(['pistol', 'revolver']);
const _box = new THREE.Box3();

// ---------------------------------------------------------------------------------------------------------------
// Contrato de arma (boca del cañón, fogonazo realista de ./muzzleFlash.js y agarre)
// ---------------------------------------------------------------------------------------------------------------
function finishWeapon(model, slot) {
  const tip = model.userData.muzzleTip || new THREE.Object3D();
  if (!model.userData.muzzleTip) {
    // Modelos sin boca de cañón (granada, mina, mortero): el frente de su caja
    model.updateMatrixWorld(true);
    _box.setFromObject(model);
    if (!_box.isEmpty()) tip.position.set((_box.min.x + _box.max.x) * 0.5, (_box.min.y + _box.max.y) * 0.5, _box.max.z);
    model.add(tip);
    model.userData.muzzleTip = tip;
  }
  if (slot !== 'fists' && slot !== 'throwable') {
    // Fogonazo realista (estrella + lenguas cortas) en la boca del cañón
    installMuzzleFlash(model, slot);
    // Mano izquierda: guardamanos (~55 % del cañón) en armas largas; bajo la empuñadura en pistolas
    model.userData.forendGripPos = HANDGUNS.has(slot)
      ? new THREE.Vector3(0, tip.position.y - 0.07, tip.position.z * 0.05)
      : new THREE.Vector3(0, tip.position.y - 0.035, tip.position.z * 0.55);
  }
  model.userData.isNormalizedModel = true;
  model.userData.isEraModel = true; // compatibilidad con el código que ya distinguía los GLB
  return model;
}

/**
 * Crea el arma de una ranura con la apariencia elegida (o la de por defecto si no existe o no cargó).
 * @param {string} slot fists | pistol | … | sniper | lmg_m60 | hmg_m2 | rocket_launcher | javelin | throwable
 * @param {string} [variantId]
 * @returns {THREE.Object3D}
 */
export function createWeaponVariantMesh(slot, variantId) {
  if (slot === 'fists' && variantId === MELEE_HANDS) return createBareHands();
  const variant = getWeaponVariant(slot, variantId) || getWeaponVariant(slot, DEFAULT_WEAPON_SKINS[slot]);
  const model = variant ? buildVariant(slot, variant) : null;
  if (model) return model;
  // Respaldo: arma procedural clásica
  return slot === 'fists' ? createCafeteroMachete() : createClassicV1(slot);
}

/**
 * A puños (shared/melee.js MELEE_HANDS): nada en la mano. Cumple el contrato de un arma blanca (origen en el puño, +Z
 * hacia delante y la «punta» en los nudillos) para que la mano y los golpes se coloquen como con el machete.
 */
function createBareHands() {
  const g = new THREE.Group();
  const tip = new THREE.Object3D();
  tip.position.set(0, 0, 0.1);
  g.add(tip);
  g.userData.muzzleTip = tip;
  g.userData.isNormalizedModel = true;
  g.userData.isEraModel = true;
  g.userData.unarmed = true;
  return g;
}

/** Arma clásica v1 con el fogonazo realista en vez de su cono amarillo. */
function createClassicV1(slot) {
  // Francotirador clásico = el "rifle de cazador": su mira de fábrica se cambia por la telescópica de cazador 3-9x
  const hunter = slot === 'sniper';
  // Armas nuevas: la clásica de su clase (weaponTraits.CLASSIC_FALLBACK); la .50 sin la telescópica de cazador
  const m = createArmasV1WeaponMesh(CLASSIC_FALLBACK[slot] || slot, 1.0, hunter ? { omitParts: ['mira'] } : undefined);
  installMuzzleFlash(m, slot);
  if (hunter) mountHunterScope(m);
  return m;
}

/** Altura (m) del lomo del cajón del francotirador clásico (v1) sin su mira, medida una vez (la AWM pasa la suya). */
let _hunterRailY = null;

/**
 * Modelo de una mira (opticModels.js) con su geometría y materiales marcados como compartidos: al liberar un arma no se
 * borran (las copias los comparten). El vidrio de la retícula es propio de cada copia y sí se libera.
 * @param {object} sight spec de shared/sights.js
 */
export function createMountedOptic(sight) {
  const optic = createOpticModel(sight);
  if (!optic) return null;
  optic.traverse((o) => {
    if (!o.isMesh || o.userData.isReticle) return;
    markSharedCocoraResource(o.geometry);
    markSharedCocoraResource(o.material);
  });
  return optic;
}

/**
 * Telescópica de cazador sobre el cajón, a tamaño real. Sin `railY` mide el lomo del cajón (francotirador clásico v1).
 * @param {THREE.Object3D} m arma
 * @param {number|null} railY altura del lomo donde apoyan los anillos
 * @param {number} z posición del centro del tubo
 */
function mountHunterScope(m, railY = null, z = 0.12) {
  const optic = createMountedOptic(SIGHTS.hunter_scope);
  if (!optic) return;
  if (railY === null && _hunterRailY === null) {
    // Lo más alto del cajón entre la empuñadura y el guardamanos, cerca del eje (sin la mira, que ya no está)
    m.updateMatrixWorld(true);
    let top = -Infinity;
    const v = new THREE.Vector3();
    m.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrix);
        if (v.z > -0.02 && v.z < 0.26 && Math.abs(v.x) < 0.03 && v.y > top) top = v.y;
      }
    });
    _hunterRailY = Number.isFinite(top) ? top : 0.06;
  }
  optic.position.set(0, (railY ?? _hunterRailY) + optic.userData.below, z);
  optic.traverse((o) => (o.userData.isOptic = true));
  m.add(optic);
}

function buildVariant(slot, variant) {
  if (variant.source === 'cafetero') return createCafeteroMachete();
  // Claymore por código (patas que se abren al plantarla: world/explosiveModels.js; el GLB las trae fundidas)
  if (variant.ref === 'claymore') return finishWeapon(createClaymoreModel(), slot);
  if (variant.source !== 'glb') return null;
  const m = createCocoraModel(variant.ref);
  // Granadas del arsenal CC0: la anilla ya viene como pieza aparte ('pin'); viewmodel.js la quita al prepararla
  const pin = m && slot === 'throwable' ? m.getObjectByName('pin') : null;
  if (pin) pin.name = GRENADE_PIN_NAME;
  if (!m) return null;
  const model = finishWeapon(m, slot);
  // Línea de mira y riel medidos de la variante (ironSights.js)
  applyIronSights(model, variant.id);
  // La AWM trae su telescópica de cazador de fábrica (el GLB ya no tiene la suya)
  if (variant.factoryScope === 'hunter_scope') mountHunterScope(model, AWM_SCOPE.railY, AWM_SCOPE.z);
  return model;
}

/** Vista previa de cualquier modelo del catálogo (incluido el arsenal sin mecánica). */
export function createArsenalPreviewMesh(variant) {
  if (variant.ref === 'claymore') return createClaymoreModel();
  return variant.source === 'glb' ? createCocoraModel(variant.ref) : null;
}

/** Crea todas las armas de un avatar (una por ranura) según su elección. */
export function createWeaponSet(skins = DEFAULT_WEAPON_SKINS) {
  return Object.fromEntries(WEAPON_VARIANT_SLOTS.map((slot) => [slot, createWeaponVariantMesh(slot, skins?.[slot])]));
}

/** Libera solo lo que no es compartido (las plantillas y los materiales del catálogo se reutilizan). */
export function disposeWeaponMesh(mesh, isSharedGeometry = () => false) {
  mesh.removeFromParent();
  mesh.traverse((o) => {
    if (o.geometry && !isSharedCocoraResource(o.geometry) && !isSharedGeometry(o.geometry)) o.geometry.dispose();
  });
}

// Machete cafetero procedural (~0.52 m), el arma blanca original del juego. El metal y la rugosidad de la hoja y la
// guarda solo los usa el material de primera persona (fpWeaponMaterial.js: acero y latón con el reflejo del entorno en
// la mano); en tercera persona, en el suelo y en la armería el toon solo toma el color
let _cafetero = null;
function createCafeteroMachete() {
  if (!_cafetero) {
    const walnut = toToonMaterial(new THREE.MeshStandardMaterial({ color: '#5b3a1e' }));
    const brass = toToonMaterial(new THREE.MeshStandardMaterial({ color: '#c9a227', metalness: 0.85, roughness: 0.4 }));
    const steel = toToonMaterial(new THREE.MeshStandardMaterial({ color: '#cfd6dc', metalness: 0.75, roughness: 0.32 }));
    const parts = [];
    const grip = new THREE.CylinderGeometry(0.018, 0.022, 0.14, 10);
    grip.rotateX(Math.PI / 2);
    grip.translate(0, -0.01, 0.02);
    parts.push([grip, walnut]);
    const guard = new THREE.CapsuleGeometry(0.012, 0.06, 3, 8);
    guard.translate(0, 0, 0.095);
    parts.push([guard, brass]);
    // Hoja con perfil curvo (forma de machete, no una caja)
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.022);
    shape.quadraticCurveTo(0.24, -0.03, 0.42, -0.018);
    shape.quadraticCurveTo(0.47, 0.0, 0.43, 0.03);
    shape.quadraticCurveTo(0.22, 0.028, 0, 0.022);
    shape.closePath();
    const blade = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1, curveSegments: 10 });
    blade.translate(0, 0, -0.003);
    blade.rotateY(-Math.PI / 2);
    blade.translate(0, 0.004, 0.1);
    parts.push([blade, steel]);
    for (const [g, m] of parts) {
      markSharedCocoraResource(g);
      markSharedCocoraResource(m);
    }
    _cafetero = parts;
  }
  const root = new THREE.Group();
  for (const [g, m] of _cafetero) {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    root.add(mesh);
  }
  const tip = new THREE.Object3D();
  tip.position.set(0, 0, 0.54);
  root.add(tip);
  root.userData.muzzleTip = tip;
  root.userData.isNormalizedModel = true;
  return root;
}
