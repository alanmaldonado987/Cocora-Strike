// client/js/player/weaponVariants.js
// Fábrica de apariencias de arma (ver shared/weaponVariants.js). Todas las variantes cumplen el MISMO contrato que
// el resto del juego espera de un arma:
//   - grupo con el cañón (o la hoja) hacia +Z y el origen en la empuñadura (donde va la mano derecha);
//   - userData.muzzleTip (boca del cañón / punta de la hoja), userData.muzzleFlash (fogonazo, armas de fuego) y
//     userData.forendGripPos (dónde apoya la mano izquierda);
//   - userData.isNormalizedModel = true (posición en primera persona calculada desde su geometría).
// Las plantillas se construyen una sola vez por variante y cada copia comparte geometría y materiales.
// Las armas procedurales v2 tienen decenas de piezas: se fusionan por material para no disparar los draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createArmasV1WeaponMesh } from '/Modelos%203D/armasV1.js';
import { getWeaponVariant, DEFAULT_WEAPON_SKINS, WEAPON_VARIANT_SLOTS, WEAPON_VARIANTS } from '/shared/weaponVariants.js';
import { createCocoraModel, markSharedCocoraResource, isSharedCocoraResource, toToonMaterial } from '../world/cocoraAssets.js';
import { installMuzzleFlash } from './muzzleFlash.js';
import { createOpticModel } from './opticModels.js';
import { applyIronSights, V2_PARTS_REPLACED_BY_KIT, addGrenadePin, GRENADE_PIN_NAME, AWM_SCOPE } from './ironSights.js';

/** Piezas de las granadas v2 que son el pasador y su anilla (frag y aturdidora; el ignitor del humo). */
const GRENADE_PIN_PARTS = ['pasador', 'ignitor'];
import { SIGHTS } from '/shared/sights.js';

/** Medida objetivo (m) del lado más largo y fracción del largo (desde la culata) donde va la mano, por ranura. */
const SLOT_FORM = {
  fists: { size: 0.62, grip: 0.1 },
  pistol: { size: 0.22, grip: 0.22 },
  revolver: { size: 0.27, grip: 0.22 },
  shotgun: { size: 1.0, grip: 0.38 },
  smg: { size: 0.48, grip: 0.32 },
  assault_rifle: { size: 0.9, grip: 0.36 },
  rifle: { size: 1.08, grip: 0.36 },
  sniper: { size: 1.18, grip: 0.34 },
  lmg_m60: { size: 1.1, grip: 0.4 },
  hmg_m2: { size: 1.6, grip: 0.3 },
  rocket_launcher: { size: 0.95, grip: 0.42 },
  javelin: { size: 1.2, grip: 0.5 },
  mortar_60mm: { size: 0.9, grip: 0.45 },
  tatuco: { size: 0.7, grip: 0.4 },
  // Explosivos: se sostienen por el centro; su tamaño real va en cada variante (variant.size)
  throwable: { size: 0.14, grip: 0.5 }
};
const HANDGUNS = new Set(['pistol', 'revolver']);
/**
 * Ranuras cuyo modelo v2 trae una pieza 'empunadura' que es solo la empuñadura de pistola (en la pistola es todo el
 * armazón y en el francotirador va dentro del chasis): `userData.gripPos` = parte alta de esa empuñadura, donde el
 * avatar cierra la mano (soldierAvatar.js).
 */
const V2_GRIP_PART_SLOTS = new Set(['smg', 'assault_rifle', 'rifle', 'revolver']);
/**
 * Modelos v2 sin empuñadura de pistola: punto donde cierra la mano (espacio del arma normalizada, m). La escopeta
 * 12G se coge por la garganta de la culata, detrás del gatillo; sin esto la mano quedaba encima del cajón, junto al
 * alza, y al apuntar tapaba la mira (se veía todo torcido).
 */
const V2_GRIP_AT = { 'escopeta-12g': [0, 0.03, -0.035] };

let _v2 = null; // módulo armasV2 (catálogo + materiales)
let _v2Materials = null;
let _melee = null; // módulo armasMelee
const _templates = new Map(); // `${source}:${ref}` -> { root, muzzle: Vector3 }

/** Carga los generadores procedurales v2 y de cuerpo a cuerpo (una vez, al arrancar el cliente). */
export async function preloadWeaponVariantSources() {
  const [v2, catalog, factory] = await Promise.all([
    import('/Modelos%203D/armasV2/index.js').catch((e) => (console.warn('[armas] v2 no disponible:', e?.message), null)),
    import('/Modelos%203D/armasMelee/data/catalog.js').catch((e) => (console.warn('[armas] catálogo cuerpo a cuerpo no disponible:', e?.message), null)),
    import('/Modelos%203D/armasMelee/three/MeleeWeaponFactory.js').catch(() => null)
  ]);
  _v2 = v2;
  if (catalog && factory) _melee = { catalog, factory: factory.weaponFactory };
}

// ---------------------------------------------------------------------------------------------------------------
// Normalización común: escala a metros, orienta hacia +Z y coloca el origen en la empuñadura
// ---------------------------------------------------------------------------------------------------------------
const _box = new THREE.Box3();
const _v = new THREE.Vector3();

function normalize(object, { yaw = 0, pitch = 0, basis = null, size, grip, gripAtOrigin = false }, muzzleLocal = null) {
  const pivot = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(object);
  if (basis) inner.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...basis));
  else inner.rotation.set(pitch, yaw, 0);
  pivot.add(inner);
  pivot.updateMatrixWorld(true);
  _box.setFromObject(inner);
  const dim = _box.getSize(_v);
  const s = size / (Math.max(dim.x, dim.y, dim.z) || 1);
  inner.scale.setScalar(s);
  pivot.updateMatrixWorld(true);
  _box.setFromObject(inner);
  const center = _box.getCenter(new THREE.Vector3());
  if (!gripAtOrigin) {
    const gripZ = _box.min.z + (_box.max.z - _box.min.z) * grip;
    inner.position.set(-center.x, -(_box.min.y + (_box.max.y - _box.min.y) * 0.45), -gripZ);
  }
  pivot.updateMatrixWorld(true);
  _box.setFromObject(inner);
  // Punta: la del modelo si la trae; si no, el centro de la cara delantera de la caja
  const tip = muzzleLocal
    ? object.localToWorld(muzzleLocal.clone())
    : new THREE.Vector3((_box.min.x + _box.max.x) * 0.5, (_box.min.y + _box.max.y) * 0.5 + 0.02, _box.max.z);
  return { root: pivot, tip, box: _box.clone() };
}

// Fusiona las mallas estáticas de un arma por material (una draw call por material en vez de una por pieza)
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const byMat = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    const ng = g.index ? g.toNonIndexed() : g;
    const list = byMat.get(o.material) || [];
    list.push(ng);
    byMat.set(o.material, list);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    markSharedCocoraResource(merged);
    out.add(mesh);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Plantillas por fuente
// ---------------------------------------------------------------------------------------------------------------
function v2Template(slot, variant) {
  const ref = variant.ref;
  if (!_v2) return null;
  const def = _v2.WEAPON_CATALOG.find((d) => d.id === ref);
  if (!def) return null;
  _v2Materials ??= _v2.createWeaponMaterialLibrary();
  const result = def.build(_v2Materials);
  // Bloques de mira pegados (holográfica, réflex): se quitan y el arma lleva su kit de riel y miras abatibles
  for (const partId of V2_PARTS_REPLACED_BY_KIT[ref] || []) result.root.getObjectByName(partId)?.removeFromParent();
  // Empuñadura de pistola (armas largas y revólver): su parte alta es donde se cierra la mano
  let gripPoint = null;
  if (V2_GRIP_PART_SLOTS.has(slot)) {
    const part = result.root.getObjectByName('empunadura');
    if (part) {
      result.root.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(part);
      if (!b.isEmpty()) gripPoint = new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y + (b.max.y - b.min.y) * 0.62, (b.min.z + b.max.z) / 2);
    }
  }
  // Granadas: el pasador con su anilla es una pieza aparte (la mano de apoyo lo quita al quitar el seguro)
  let pin = null;
  if (slot === 'throwable') {
    const part = GRENADE_PIN_PARTS.map((id) => result.root.getObjectByName(id)).find(Boolean);
    if (part) {
      result.root.updateMatrixWorld(true);
      pin = mergeByMaterial(part);
      part.removeFromParent();
    }
  }
  // Los modelos v2 se construyen a lo largo de X. La boca del cañón es el extremo MÁS ESTRECHO (la culata o la
  // empuñadura ocupan más alto): de ahí salen el sentido del arma y el punto exacto de la boca
  const merged = mergeByMaterial(result.root);
  const muzzle = findMuzzleEnd(merged, V2_MUZZLE_AT_WIDE_END.has(ref));
  if (pin) {
    // Después de medir la boca (findMuzzleEnd recorre solo mallas)
    pin.name = GRENADE_PIN_NAME;
    for (const m of pin.children) markSharedCocoraResource(m.material);
    merged.add(pin);
  }
  const yaw = muzzle.x < 0 ? Math.PI / 2 : -Math.PI / 2;
  for (const mat of new Set([...merged.children].map((m) => m.material))) markSharedCocoraResource(mat);
  const form = SLOT_FORM[slot] || { size: 0.6, grip: 0.4 };
  const muzzleAbs = new THREE.Vector3(muzzle.userData.absX, muzzle.y, muzzle.z);
  const tpl = normalize(merged, { yaw, size: variant.size || form.size, grip: form.grip }, muzzleAbs);
  if (gripPoint) {
    const inner = merged.parent;
    inner.updateMatrix();
    tpl.gripPos = gripPoint.applyMatrix4(inner.matrix);
  }
  else if (V2_GRIP_AT[ref]) tpl.gripPos = new THREE.Vector3(...V2_GRIP_AT[ref]);
  return tpl;
}

function meleeTemplate(ref) {
  if (!_melee) return null;
  const config = _melee.catalog.WEAPONS.find((w) => w.id === ref);
  if (!config) return null;
  const rig = _melee.factory.build(config);
  rig.gizmos.visible = false;
  // Hoja a lo largo de +Y con la empuñadura en el origen: se gira para que la hoja apunte a +Z
  const visual = rig.gripPivot;
  visual.removeFromParent();
  visual.traverse((o) => {
    if (o.isMesh) {
      markSharedCocoraResource(o.geometry);
      markSharedCocoraResource(o.material);
    }
  });
  const size = config.kind === 'knife' ? 0.34 : 0.66;
  // Base: X (ancho de la hoja) -> +Y, Y (largo) -> +Z, Z (grosor) -> +X: la hoja queda vertical, filo abajo/arriba
  const basis = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)];
  return normalize(visual, { basis, size, gripAtOrigin: true }, rig.tipLocal.clone());
}

// Extremo estrecho a lo largo de X (boca del cañón) en el espacio del grupo fusionado. Devuelve un punto con
// x = extremo (con signo relativo al centro: negativo si la boca está en -X), y/z = centro de esa sección.
// Excepciones: armas cuyo extremo del cañón es más alto que la empuñadura (el revólver lleva el tambor delante)
const V2_MUZZLE_AT_WIDE_END = new Set(['revolver-357']);

function findMuzzleEnd(group, wideEnd = false) {
  _box.setFromObject(group);
  const minX = _box.min.x, maxX = _box.max.x, cx = (minX + maxX) * 0.5;
  const band = (maxX - minX) * 0.08;
  const ends = [{ lo: Infinity, hi: -Infinity, sy: 0, sz: 0, n: 0 }, { lo: Infinity, hi: -Infinity, sy: 0, sz: 0, n: 0 }];
  for (const mesh of group.children) {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const e = x < minX + band ? ends[0] : x > maxX - band ? ends[1] : null;
      if (!e) continue;
      const y = pos.getY(i);
      if (y < e.lo) e.lo = y;
      if (y > e.hi) e.hi = y;
      e.sy += y;
      e.sz += pos.getZ(i);
      e.n++;
    }
  }
  const h0 = ends[0].hi - ends[0].lo, h1 = ends[1].hi - ends[1].lo;
  const muzzleAtMax = wideEnd ? h1 > h0 : h1 <= h0;
  const e = muzzleAtMax ? ends[1] : ends[0];
  // Punto devuelto relativo al centro en X para conocer el sentido; normalize() recibe el punto absoluto
  const p = new THREE.Vector3(muzzleAtMax ? maxX : minX, e.n ? e.sy / e.n : 0, e.n ? e.sz / e.n : 0);
  p.x -= cx;
  p.userData = { absX: muzzleAtMax ? maxX : minX };
  return p;
}

function getTemplate(slot, variant) {
  const key = `${slot}|${variant.id}`;
  if (_templates.has(key)) return _templates.get(key);
  let tpl = null;
  try {
    if (variant.source === 'v2') tpl = v2Template(slot, variant);
    else if (variant.source === 'melee') tpl = meleeTemplate(variant.ref);
  } catch (err) {
    console.warn(`[armas] no se pudo construir ${variant.id}:`, err?.message || err);
  }
  _templates.set(key, tpl);
  return tpl;
}

// ---------------------------------------------------------------------------------------------------------------
// Contrato de arma (boca del cañón, fogonazo realista de ./muzzleFlash.js y agarre)
// ---------------------------------------------------------------------------------------------------------------
function finishWeapon(model, slot, tipPos) {
  const tip = model.userData.muzzleTip || new THREE.Object3D();
  if (!model.userData.muzzleTip) {
    if (tipPos) tip.position.copy(tipPos);
    else {
      // Modelos sin boca de cañón (granada, mina, mortero): el frente de su caja
      model.updateMatrixWorld(true);
      _box.setFromObject(model);
      if (!_box.isEmpty()) tip.position.set((_box.min.x + _box.max.x) * 0.5, (_box.min.y + _box.max.y) * 0.5, _box.max.z);
    }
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
 * @param {string} slot fists | pistol | … | sniper | lmg_m60 | hmg_m2 | rocket_launcher | mortar_60mm | tatuco | throwable
 * @param {string} [variantId]
 * @returns {THREE.Object3D}
 */
export function createWeaponVariantMesh(slot, variantId) {
  const variant = getWeaponVariant(slot, variantId) || getWeaponVariant(slot, DEFAULT_WEAPON_SKINS[slot]);
  const model = variant ? buildVariant(slot, variant) : null;
  if (model) return model;
  // Respaldo: arma procedural clásica
  return slot === 'fists' ? createCafeteroMachete() : createClassicV1(slot);
}

/** Arma clásica v1 con el fogonazo realista en vez de su cono amarillo. */
function createClassicV1(slot) {
  // Francotirador clásico = el "rifle de cazador": su mira de fábrica se cambia por la telescópica de cazador 3-9x
  const hunter = slot === 'sniper';
  const m = createArmasV1WeaponMesh(slot, 1.0, hunter ? { omitParts: ['mira'] } : undefined);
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
  if (variant.source === 'v1') return createClassicV1(slot);
  if (variant.source === 'glb') {
    const m = createCocoraModel(variant.ref);
    // Granadas del arsenal CC0: la anilla ya viene como pieza aparte ('pin'); viewmodel.js la quita al prepararla
    const pin = m && slot === 'throwable' ? m.getObjectByName('pin') : null;
    if (pin) pin.name = GRENADE_PIN_NAME;
    if (!m) return null;
    const model = withIronSights(finishWeapon(m, slot, null), variant.id);
    // La AWM trae su telescópica de cazador de fábrica (el GLB ya no tiene la suya)
    if (variant.factoryScope === 'hunter_scope') mountHunterScope(model, AWM_SCOPE.railY, AWM_SCOPE.z);
    return model;
  }
  const tpl = getTemplate(slot, variant);
  if (!tpl) return null;
  const copy = tpl.root.clone(true);
  if (tpl.gripPos) copy.userData.gripPos = tpl.gripPos.clone();
  return withIronSights(finishWeapon(copy, slot, tpl.tip), variant.id);
}

/** Riel y miras de hierro propias de la variante (ironSights.js). */
function withIronSights(model, variantId) {
  applyIronSights(model, variantId, toToonMaterial, markSharedCocoraResource);
  addGrenadePin(model, variantId, toToonMaterial, markSharedCocoraResource);
  return model;
}

/**
 * Construye en segundo plano las plantillas procedurales (v2 y armas blancas): cada una cuesta 0.2-0.7 s de CPU y,
 * hecha bajo demanda en plena partida (p. ej. al aparecer un bot con otra apariencia), produciría tirones. Se hace
 * una por hueco libre del navegador mientras el jugador está en el menú o el lobby.
 * @param {string[]} [priority] ids de variante a construir primero (las del propio jugador)
 */
export function warmWeaponVariantTemplates(priority = []) {
  const queue = [];
  for (const [slot, list] of Object.entries(WEAPON_VARIANTS)) {
    for (const v of list) if (v.source === 'v2' || v.source === 'melee') queue.push([slot, v]);
  }
  queue.sort((a, b) => (priority.includes(b[1].id) ? 1 : 0) - (priority.includes(a[1].id) ? 1 : 0));
  const idle = globalThis.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 0 }), 30));
  const step = () => {
    const next = queue.shift();
    if (!next) return;
    getTemplate(next[0], next[1]);
    idle(step);
  };
  idle(step);
}

/** Vista previa de cualquier modelo del catálogo (incluido el arsenal sin mecánica). */
export function createArsenalPreviewMesh(variant) {
  if (variant.source === 'glb') return createCocoraModel(variant.ref);
  const tpl = getTemplate('preview', variant);
  return tpl ? tpl.root.clone(true) : null;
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
