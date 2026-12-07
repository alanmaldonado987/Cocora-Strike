// client/js/world/loot.js
// Botín en el suelo (armas, munición, botiquines, vendas) y detección contextual [E] de botín y puertas.

import * as THREE from 'three';
import { createExternalMedkitLootMesh } from '/Modelos%203D/cocoraModels.js';
import { LOOT_TYPES } from '/shared/mapData.js';
import { SIGHTS, sightIdFromLootType } from '/shared/sights.js';
import { createDetailedWeaponMesh } from '../player/weapons.js';
import { createCocoraModel, ERA_WEAPON_MODEL, markSharedCocoraResource } from './cocoraAssets.js';
import { createWeaponVariantMesh, createMountedOptic } from '../player/weaponVariants.js';
import { measureWeapon } from '../player/weaponAnchors.js';
import { withTempBoundsTrees } from './raycastAccel.js';
import { setIronSightsFolded } from '../player/ironSights.js';
import { opticSeat, seatBase, createOpticMount } from '../player/opticMount.js';
import { createSuppressorModel, measureBoreFront } from '../player/suppressorModel.js';
import { DEFAULT_WEAPON_SKINS, getWeaponVariant, WEAPON_VARIANTS } from '/shared/weaponVariants.js';
import { _yAxis } from './common.js';
import { runSliced } from '../core/slicedWork.js';
import { keyHint } from '../core/settings.js';
import { VEHICLE_TYPES } from '/shared/vehicles.js';

// Un objeto de botín de ~0.4 m mide unos 4 px a 90 m con FOV 72 a 1080p: más lejos no se distingue
export const LOOT_VISIBLE_DISTANCE = 90; // metros

/** Fase del brillo pulsante por tipo de botín (todos los objetos del mismo tipo comparten material). */
function lootPhase(type) {
  let h = 0;
  for (let i = 0; i < type.length; i++) h = (h * 31 + type.charCodeAt(i)) % 6283;
  return h / 1000;
}

/** Tipo de botín no-arma -> modelo GLB de client/assets/models/loot. */
const LOOT_MODEL = { medkit: 'medkit', bandage: 'bandage', ammo: 'ammo_box', crate: 'military_crate' };

// Haz de luz vertical sobre las armas pesadas y los explosivos, para encontrarlos de lejos (recursos compartidos)
const SPECIAL_LOOT = new Set(['lmg_m60', 'hmg_m2', 'rocket_launcher', 'javelin', 'mortar_60mm', 'tatuco', 'throwable', 'crate']);
const BEAM_HEIGHT = 9;
let _beamGeo = null;
const _beamMats = new Map();
function createLootBeam(color) {
  if (!_beamGeo) {
    _beamGeo = new THREE.CylinderGeometry(0.05, 0.16, BEAM_HEIGHT, 8, 1, true);
    _beamGeo.translate(0, BEAM_HEIGHT / 2, 0);
    markSharedCocoraResource(_beamGeo);
  }
  let mat = _beamMats.get(color);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    markSharedCocoraResource(mat);
    _beamMats.set(color, mat);
  }
  const beam = new THREE.Mesh(_beamGeo, mat);
  beam.renderOrder = 2;
  beam.raycast = () => {}; // no interfiere con la detección de objetos
  return beam;
}

/** Ranura de arma que representa un botín (las armas blancas se equipan en la ranura de puños). */
const lootSlot = (type) => (type === 'melee' ? 'fists' : type);

/** Escala en el suelo para que se distinga de lejos (los explosivos miden 12-36 cm). */
function lootWeaponScale(type) {
  if (type === 'throwable') return 2.0;
  if (type === 'pistol' || type === 'revolver') return 1.45;
  return 1.1;
}

/** Nombre del objeto concreto: el de su variante (p. ej. «Granada de humo M18») o el del tipo de botín. */
export function lootItemLabel(item) {
  if (item.type === 'crate') return item.ownerName ? `caja de ${item.ownerName}` : item.airdrop ? 'paquete de suministros' : 'caja militar';
  const variant = item.variant ? getWeaponVariant(lootSlot(item.type), item.variant) : null;
  const base = variant ? variant.label : (LOOT_TYPES[item.type] || LOOT_TYPES.ammo).label;
  // Arma con accesorios montados: "Carabina M4 + Mira 3x + silenciador"
  const onWeapon = Object.hasOwn(WEAPON_VARIANTS, lootSlot(item.type));
  if (!onWeapon) return base;
  const sight = item.sight && SIGHTS[item.sight] ? ` + ${SIGHTS[item.sight].short}` : '';
  return base + sight + (item.suppressor ? ' + silenciador' : '');
}

// Puntos de montaje de mira y boca del cañón por modelo de arma (se miden una vez)
const _lootAnchors = new Map();
const _lootBore = new Map();
const _lootScale = new THREE.Vector3();

/**
 * Accesorios que trae montados un arma del suelo (item.sight / item.suppressor), a tamaño real sobre el modelo aún
 * sin escalar (luego crecen con él). La retícula no se dibuja en el suelo (su vidrio depende del ojo de quien apunta).
 */
export function mountLootAttachments(model, slot, modelKey, item) {
  model.updateWorldMatrix(true, true);
  const k = 1 / (model.getWorldScale(_lootScale).x || 1);
  const spec = item.sight ? SIGHTS[item.sight] : null;
  // El francotirador trae su óptica de fábrica: la nocturna solo se nombra
  if (spec && slot !== 'sniper') {
    // Con árboles de cajas temporales (raycastAccel.js): con rayos contra cada triángulo, las armas con mira del suelo
    // congelaban 3-5 s el principio de la partida en la Iris Xe (medido, tarea 14b)
    if (!_lootAnchors.has(modelKey)) _lootAnchors.set(modelKey, withTempBoundsTrees(model, () => measureWeapon(model, slot)));
    const a = _lootAnchors.get(modelKey);
    const obj = a ? createMountedOptic(spec) : null;
    if (obj) {
      obj.traverse((o) => {
        if (o.userData?.isReticle) o.visible = false;
      });
      obj.scale.setScalar(k);
      // Asiento como en mano (opticMount.js, tarea 7): la M249 sobre el riel de su asa y el AK-47 y la escopeta con su
      // montura, sin hundirse ni flotar sobre el lomo real del arma; el resto, en el riel medido como siempre
      // (los asientos van por variante de nuestro modelo: sin variante, la de la ranura; nunca los de los packs)
      const seatKey = String(modelKey).startsWith('glb:') ? modelKey : DEFAULT_WEAPON_SKINS[slot] || '';
      const seat = opticSeat(seatKey, obj.userData.rear || 0);
      obj.position.set(a.sightX, a.sightTop + (seat.lift + (obj.userData.below || 0)) * k, a.mountZ + seat.along * k);
      model.add(obj);
      const mount = seat.mount ? createOpticMount(seat.mount) : null;
      if (mount) {
        // Geometría y material compartidos por todas las monturas: que no se liberen con el arma del suelo
        markSharedCocoraResource(mount.geometry);
        markSharedCocoraResource(mount.material);
        mount.scale.setScalar(k);
        mount.position.set(a.sightX, a.sightTop + seatBase(seatKey) * k, a.mountZ);
        model.add(mount);
      }
      setIronSightsFolded(model, true);
    }
  }
  if (item.suppressor) {
    if (!_lootBore.has(modelKey)) _lootBore.set(modelKey, measureBoreFront(model));
    const front = _lootBore.get(modelKey);
    if (front) {
      const sup = createSuppressorModel(slot);
      sup.scale.multiplyScalar(k);
      sup.position.set(front.x, front.y, front.z - 0.01 * k);
      model.add(sup);
    }
  }
}

/** Las miras y el silenciador sueltos se ven a este múltiplo de su tamaño real (una mira de 6 cm no se encuentra). */
const LOOT_ATTACHMENT_SCALE = 2.2;

/**
 * Mira o silenciador suelto en el suelo: la misma pieza que se monta en el arma (GLB CC0 si cargó, si no la de código),
 * agrandada para que se vea. La mira sin retícula (su vidrio depende del ojo de quien apunta). null = respaldo procedural.
 * @param {string} type tipo de botín (sight_<id> | suppressor)
 */
export function createLootAttachmentModel(type) {
  const sightId = sightIdFromLootType(type);
  /** @type {THREE.Object3D | null} */
  let obj = null;
  if (sightId && SIGHTS[sightId]) {
    obj = createMountedOptic(SIGHTS[sightId]);
    obj?.traverse((o) => {
      if (o.userData?.isReticle) o.visible = false;
    });
  } else if (type === 'suppressor') {
    obj = createSuppressorModel('assault_rifle');
  }
  if (!obj) return null;
  const holder = new THREE.Group();
  obj.scale.multiplyScalar(LOOT_ATTACHMENT_SCALE);
  holder.add(obj);
  return holder;
}

// Representación procedural anterior (respaldo si un GLB no cargó)
function addProceduralLootShape(type, realShape, highlightMeshes, accentColor, firearmIds) {
  if (firearmIds.has(type)) {
    const wScale = type === 'pistol' || type === 'revolver' ? 1.38 : 1.15;
    const gunModel = createDetailedWeaponMesh(type, wScale);
    gunModel.rotation.z = Math.PI / 2 - 0.12;
    gunModel.rotation.x = 0.04;
    realShape.add(gunModel);

    realShape.traverse((child) => {
      if (child.isMesh && child.material && child.material.isMeshStandardMaterial) {
        const cloned = child.material.clone();
        cloned.emissive = accentColor;
        cloned.emissiveIntensity = 0.24;
        child.material = cloned;
        highlightMeshes.push(cloned);
      }
    });
  } else if (sightIdFromLootType(type)) {
    // Mira (accesorio): tubo con lente y soporte, del color de la mira; los holográficos/punto rojo son más cortos
    const sight = SIGHTS[sightIdFromLootType(type)];
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.45, metalness: 0.7, emissive: accentColor, emissiveIntensity: 0.25 });
    const lensMat = new THREE.MeshStandardMaterial({ color: sight.color, emissive: sight.color, emissiveIntensity: 0.6, roughness: 0.2 });
    const len = sight.scope ? 0.34 : 0.14;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, len, 12), bodyMat);
    tube.rotation.z = Math.PI / 2;
    tube.position.y = 0.09;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 12), lensMat);
    lens.rotation.z = Math.PI / 2;
    lens.position.set(len / 2 + 0.002, 0.09, 0);
    const mount = new THREE.Mesh(new THREE.BoxGeometry(len * 0.6, 0.04, 0.07), bodyMat);
    mount.position.y = 0.03;
    realShape.add(tube, lens, mount);
    highlightMeshes.push(bodyMat, lensMat);
  } else if (type === 'suppressor') {
    // Silenciador: tubo de acero oscuro tumbado, con anillo de rosca y un brillo gris
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#1f2328', roughness: 0.5, metalness: 0.75, emissive: accentColor, emissiveIntensity: 0.22 });
    const ringMat = new THREE.MeshStandardMaterial({ color: '#4b5563', roughness: 0.35, metalness: 0.85, emissive: accentColor, emissiveIntensity: 0.3 });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.38, 16), bodyMat);
    tube.rotation.z = Math.PI / 2;
    tube.position.y = 0.05;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.05, 16), ringMat);
    ring.rotation.z = Math.PI / 2;
    ring.position.set(-0.17, 0.05, 0);
    realShape.add(tube, ring);
    highlightMeshes.push(bodyMat, ringMat);
  } else if (type === 'armor') {
    // Chaleco antibalas tumbado: placa frontal gris acero, hombreras, bolsillos y una franja que brilla
    const vestMat = new THREE.MeshStandardMaterial({ color: '#4b5563', roughness: 0.75, metalness: 0.15, emissive: accentColor, emissiveIntensity: 0.18 });
    const plateMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.4, metalness: 0.6, emissive: accentColor, emissiveIntensity: 0.3 });
    const strapMat = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.85 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.09, 0.5), vestMat);
    body.position.y = 0.05;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.32), plateMat);
    plate.position.set(0, 0.105, 0.02);
    realShape.add(body, plate);
    for (const sx of [-0.14, 0.14]) {
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.14), strapMat);
      shoulder.position.set(sx, 0.08, -0.27);
      realShape.add(shoulder);
    }
    for (const px of [-0.13, 0, 0.13]) {
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.09), strapMat);
      pouch.position.set(px, 0.12, 0.21);
      realShape.add(pouch);
    }
    highlightMeshes.push(vestMat, plateMat);
  } else if (type === 'medkit') {
    const extMed = createExternalMedkitLootMesh();
    realShape.add(extMed.group);
    for (let i = 0; i < extMed.highlightMats.length; i++) {
      highlightMeshes.push(extMed.highlightMats[i]);
    }
  } else if (type === 'bandage') {
    const gauzeMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.7 });
    const bandMat = new THREE.MeshStandardMaterial({
      color: '#2dd4bf',
      emissive: '#0d9488',
      emissiveIntensity: 0.42,
      roughness: 0.4
    });
    const r1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 12), gauzeMat);
    r1.position.set(-0.09, 0.11, 0);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.114, 0.06, 12), bandMat);
    stripe.position.set(-0.09, 0.11, 0);
    const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.20, 12), gauzeMat);
    r2.rotation.z = Math.PI / 2;
    r2.position.set(0.12, 0.10, 0.04);
    realShape.add(r1, stripe, r2);
    highlightMeshes.push(bandMat);
  } else {
    const pouchMat = new THREE.MeshStandardMaterial({
      color: '#4d7c0f',
      emissive: '#3f6212',
      emissiveIntensity: 0.28,
      roughness: 0.55
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#ca8a04',
      emissiveIntensity: 0.34,
      roughness: 0.25,
      metalness: 0.85
    });
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.26), pouchMat);
    for (let b = 0; b < 4; b++) {
      const bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.16, 8), brassMat);
      bullet.rotation.z = Math.PI / 2;
      bullet.position.set(0, 0.11, -0.075 + b * 0.05);
      realShape.add(bullet);
    }
    realShape.add(pack);
    highlightMeshes.push(brassMat, pouchMat);
  }
}

export const lootMethods = {
  // Geometría y materiales COMPARTIDOS por todos los objetos del mismo tipo: antes cada objeto clonaba sus
  // materiales (sin agrupar estados ni programas) y cada halo tenía su propia geometría.
  _lootShared() {
    if (!this._lootSharedState) {
      const ringGeo = new THREE.RingGeometry(0.28, 0.46, 18);
      this.sharedGeometries.add(ringGeo);
      this._lootSharedState = { ringGeo, rings: new Map(), lit: new Map() };
    }
    return this._lootSharedState;
  },

  _lootRingMaterial(type, color) {
    const st = this._lootShared();
    let entry = st.rings.get(type);
    if (!entry) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      this.sharedMaterials.add(mat);
      entry = { mat, phase: lootPhase(type) };
      st.rings.set(type, entry);
    }
    return entry.mat;
  },

  _lootLitMaterial(modelKey, type, src, accentColor) {
    const st = this._lootShared();
    const key = `${modelKey}|${type}|${src.uuid}`;
    let entry = st.lit.get(key);
    if (!entry) {
      const mat = src.clone();
      mat.emissive = accentColor.clone();
      mat.emissiveIntensity = 0.12;
      this.sharedMaterials.add(mat);
      entry = { mat, phase: lootPhase(type) };
      st.lit.set(key, entry);
    }
    return entry.mat;
  },

  /** Brillo pulsante de los materiales compartidos del botín: una vez por fotograma, no por objeto. */
  updateSharedLootPulse(timeSec) {
    const st = this._lootSharedState;
    if (!st) return;
    for (const e of st.lit.values()) e.mat.emissiveIntensity = 0.20 + Math.sin(timeSec * 3.6 + e.phase) * 0.10;
    for (const e of st.rings.values()) e.mat.opacity = 0.28 + Math.sin(timeSec * 3.6 + e.phase) * 0.16;
  },

  syncLoot(items) {
    this._clearLoot();
    this.addLootItems(items);
  },

  /** Quita todo el botín (y deja a medias una sincronización por tramos en curso). */
  _clearLoot() {
    this._lootSyncToken = (this._lootSyncToken || 0) + 1;
    this._lootPending = null;
    for (const obj of this.lootMeshes.values()) {
      this.lootGroup.remove(obj);
      this.disposeObjectTree(obj);
    }
    this.lootMeshes.clear();
    this.lootItemsData.clear();
  },

  /**
   * Como syncLoot, pero los modelos se crean en tramos de ~16 ms por fotograma (core/slicedWork.js): al empezar la partida
   * crear todo el botín (cientos de modelos, armas con mira montada) en un fotograma congelaba ~0.6 s el clic de práctica en la
   * Iris Xe.
   * Los datos (lootItemsData: recoger, cajas, minimapa) quedan completos ya; solo los modelos llegan en los fotogramas
   * siguientes (main.js no dibuja la escena hasta tenerlos, gpuReady). Lo recogido mientras tanto no se crea
   * (removeLootItem); otra sincronización la deja a medias. Al terminar, el estado es el mismo que con syncLoot.
   * @param {any[]} items
   * @returns {Promise<boolean>} true si se crearon todos (false = la reemplazó otra)
   */
  syncLootSliced(items) {
    this._clearLoot();
    const token = this._lootSyncToken;
    const pending = new Set();
    for (const item of items) {
      this.lootItemsData.set(item.id, item);
      pending.add(item.id);
    }
    this._lootPending = pending;
    const one = [null];
    return runSliced(
      items,
      (item) => {
        pending.delete(item.id);
        one[0] = item;
        this.addLootItems(one);
      },
      { budgetMs: 16, cancelled: () => token !== this._lootSyncToken, skip: (item) => !pending.has(item.id) }
    ).then((ok) => {
      if (ok) this._lootPending = null;
      return ok;
    });
  },

  addLootItems(items) {
    const slopeNorm = new THREE.Vector3();
    const bbox = new THREE.Box3();
    const firearmIds = new Set([
      'pistol',
      'revolver',
      'shotgun',
      'smg',
      'assault_rifle',
      'rifle',
      'sniper'
    ]);

    for (const item of items) {
      if (this.lootMeshes.has(item.id)) continue;
      this.lootItemsData.set(item.id, item);
      const spec = LOOT_TYPES[item.type] || LOOT_TYPES.ammo;
      const accentColor = new THREE.Color(spec.color);

      const root = new THREE.Group();
      root.position.set(item.x, item.y, item.z);

      // Halo brillante suave en el suelo para identificar el objeto claramente (geometría y material compartidos)
      const ringMat = this._lootRingMaterial(item.type, spec.color);
      const glowRing = new THREE.Mesh(this._lootShared().ringGeo, ringMat);
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.03;

      const slopeHolder = new THREE.Group();
      if (!item.onFlatStructure && this.mapData) {
        const n = this.mapData.getTerrainNormalAt(item.x, item.z);
        slopeNorm.set(n.x, n.y, n.z).normalize();
        slopeHolder.quaternion.setFromUnitVectors(_yAxis, slopeNorm);
      }
      slopeHolder.add(glowRing);
      root.add(slopeHolder);
      if (SPECIAL_LOOT.has(item.type)) {
        // Rojo para las armas pesadas, naranja para los explosivos, verde para las cajas militares
        root.add(createLootBeam(item.type === 'throwable' ? '#fb923c' : item.type === 'crate' ? '#a3e635' : '#ef4444'));
      }

      const realShape = new THREE.Group();
      realShape.rotation.y = ((item.x * 13.7 + item.z * 7.3) % 6.28);
      const highlightMeshes = [];

      // Modelos GLB de época (client/assets/models) con un brillo del color del tipo de botín; si alguno no
      // cargó se usa la representación procedural anterior
      const isWeapon = Object.hasOwn(WEAPON_VARIANTS, lootSlot(item.type));
      let eraModel;
      if (isWeapon) {
        // Arma con el modelo exacto que trae este botín (la variante): la que se verá en la mano al recogerla.
        // Sin variante (botín de animales, p. ej.) se usa la de fábrica, con su telescópica montada
        eraModel = createWeaponVariantMesh(lootSlot(item.type), item.variant);
      } else if (sightIdFromLootType(item.type) || item.type === 'suppressor') {
        // Miras y silenciador sueltos: la misma pieza que se monta en el arma
        eraModel = createLootAttachmentModel(item.type);
      } else if (item.type === 'armor') {
        eraModel = null; // el chaleco usa la forma procedural de abajo
      } else {
        eraModel = createCocoraModel(LOOT_MODEL[item.type] || 'ammo_box');
      }
      if (eraModel) {
        if (isWeapon) {
          if (item.sight || item.suppressor) mountLootAttachments(eraModel, lootSlot(item.type), item.variant || item.type, item);
          // Arma tumbada de lado sobre el suelo
          eraModel.scale.multiplyScalar(lootWeaponScale(item.type));
          eraModel.rotation.z = Math.PI / 2 - 0.12;
          if (eraModel.userData.muzzleFlash) eraModel.userData.muzzleFlash.removeFromParent();
        }
        // Material con brillo compartido por modelo y tipo (pulsa en updateSharedLootPulse, una vez por fotograma)
        const litKey = (isWeapon && (item.variant || DEFAULT_WEAPON_SKINS[lootSlot(item.type)])) || ERA_WEAPON_MODEL[item.type] || LOOT_MODEL[item.type] || 'ammo_box';
        eraModel.traverse((child) => {
          if (!child.isMesh || !child.material?.emissive) return;
          child.material = this._lootLitMaterial(litKey, item.type, child.material, accentColor);
        });
        realShape.add(eraModel);
      } else {
        addProceduralLootShape(item.type, realShape, highlightMeshes, accentColor, firearmIds);
      }

      realShape.updateMatrixWorld(true);
      bbox.setFromObject(realShape);
      if (Number.isFinite(bbox.min.y)) {
        realShape.position.y -= bbox.min.y - 0.015;
      }

      slopeHolder.add(realShape);
      // Solo el respaldo procedural tiene materiales propios por objeto; el resto pulsa en updateSharedLootPulse
      root.userData.highlightMats = highlightMeshes;
      root.userData.phase = Math.random() * Math.PI * 2;

      this.lootGroup.add(root);
      this.lootMeshes.set(item.id, root);
    }
  },

  removeLootItem(lootId) {
    this._lootPending?.delete(lootId); // aún sin modelo (syncLootSliced): ya no se crea
    const obj = this.lootMeshes.get(lootId);
    if (obj) {
      this.lootGroup.remove(obj);
      this.disposeObjectTree(obj);
      this.lootMeshes.delete(lootId);
    }
    this.lootItemsData.delete(lootId);
  },

  // Búsqueda sin allocs del mejor objeto o puerta interactiva cercana ([E] RECOGER... / [E] ABRIR PUERTA)
  // Prioriza puertas cerradas frente al jugador para que el botín interior detrás de una puerta cerrada no secuestre [E].
  findBestInteractable(px, py, pz, eyeY, lookDirX, lookDirY, lookDirZ) {
    const out = this._interactResult;
    out.kind = null;
    out.id = null;
    out.promptText = '';

    let bestLootScore = Infinity;
    let bestLootHoriz = Infinity;
    let bestLootItem = null;

    for (const item of this.lootItemsData.values()) {
      const dx = item.x - px;
      const dz = item.z - pz;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 3.45 || Math.abs(item.y - py) > 2.1) continue;

      const vx = item.x - px;
      const vy = (item.y + 0.2) - eyeY;
      const vz = item.z - pz;
      const dist3 = Math.hypot(vx, vy, vz) || 0.001;
      const dot = (vx * lookDirX + vy * lookDirY + vz * lookDirZ) / dist3;
      if (horiz > 1.85 && dot < 0.55) continue;

      const score = horiz - Math.max(0, dot) * 1.65;
      if (score < bestLootScore) {
        bestLootScore = score;
        bestLootHoriz = horiz;
        bestLootItem = item;
      }
    }

    let bestDoorScore = Infinity;
    let bestDoor = null;

    for (const entry of this.doorVisuals.values()) {
      const d = entry.data;
      if (d.destroyed) continue;
      const horiz = Math.hypot(d.x - px, d.z - pz);
      if (horiz > 3.1 || Math.abs(d.y - py) > 2.0) continue;
      const vx = d.x - px;
      const vy = (d.y + 1.1) - eyeY;
      const vz = d.z - pz;
      const dist3 = Math.hypot(vx, vy, vz) || 0.001;
      const dot = (vx * lookDirX + vy * lookDirY + vz * lookDirZ) / dist3;
      if (horiz > 1.7 && dot < 0.45) continue;

      // Bonificación cuando la puerta está cerrada frente a la mirada: permite abrir primero antes de recoger botín interior
      const closedFrontBonus = !d.isOpen && dot >= 0.48 ? 0.65 : 0;
      const score = horiz - Math.max(0, dot) * 1.45 - closedFrontBonus;
      if (score < bestDoorScore) {
        bestDoorScore = score;
        bestDoor = d;
      }
    }

    const interactTag = `[${keyHint('interact').toUpperCase()}]`;

    // Si hay una puerta CERRADA entre el jugador y el botín interior, priorizar abrir la puerta;
    // una vez abierta (isOpen = true), priorizar recoger el botín antes que volver a cerrar la puerta.
    if (
      bestDoor &&
      !bestDoor.isOpen &&
      (!bestLootItem || bestDoorScore <= bestLootScore || Math.hypot(bestDoor.x - px, bestDoor.z - pz) <= bestLootHoriz + 0.45)
    ) {
      out.kind = 'door';
      out.id = bestDoor.id;
      out.promptText = `${interactTag} ABRIR PUERTA`;
      return out;
    }

    if (bestLootItem) {
      out.kind = 'loot';
      out.id = bestLootItem.id;
      out.promptText = `${interactTag} ${bestLootItem.type === 'crate' ? 'ABRIR' : 'RECOGER'} ${lootItemLabel(bestLootItem).toUpperCase()}`;
      return out;
    }

    if (bestDoor) {
      out.kind = 'door';
      out.id = bestDoor.id;
      out.promptText = bestDoor.isOpen ? `${interactTag} CERRAR PUERTA` : `${interactTag} ABRIR PUERTA`;
      return out;
    }

    // Vehículo al lado (client/js/world/vehicles.js): subir o, si está volcado, enderezarlo manteniendo la tecla
    const veh = this.vehicleView?.nearest(px, pz, 2.3);
    if (veh && Math.abs(veh.root.position.y - py) < 2.5) {
      const flipped = (this.vehicleView.latest(veh.id)?.flags ?? 0) & 2;
      out.kind = flipped ? 'vehicle_flip' : 'vehicle';
      out.id = veh.id;
      out.promptText = flipped
        ? `${interactTag} MANTENER PARA ENDEREZAR`
        : `${interactTag} SUBIR ${(VEHICLE_TYPES[veh.type]?.name || 'VEHÍCULO').toUpperCase()}`;
      return out;
    }

    return null;
  }
};
