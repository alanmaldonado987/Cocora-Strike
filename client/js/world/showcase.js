// client/js/world/showcase.js
// Vitrinas del campo de pruebas: 12 pedestales (shared/map/flatMap.js) donde se elige qué modelo mostrar — un arma
// con su apariencia, un vehículo, un personaje (con arma y baile), un animal, una edificación de época o un objeto del
// catálogo (botín, explosivos, drones...). Solo visuales y solo en este cliente: sin colisión ni red. La elección se
// guarda en localStorage y se vuelve a poner al entrar otra vez al campo.

import * as THREE from 'three';
import { testFieldLayout } from '/shared/map/flatMap.js';
import { PLAYER_STATE, MOVE_MODE } from '/shared/mapData.js';
import { VEHICLE_TYPES } from '/shared/vehicles.js';
import { WEAPON_VARIANTS } from '/shared/weaponVariants.js';
import { CHARACTER_OPTIONS } from '/shared/loadout.js';
import { EMOTES } from '/shared/emotes.js';
import { ERA_STRUCTURE_MODELS } from '/shared/map/eraStructures.js';
import { createWeaponVariantMesh } from '../player/weaponVariants.js';
import { createVoxelAvatar } from '../player/avatar.js';
import { ensureSoldierCharacter, isSoldierCharacterReady } from '../player/soldierAvatar.js';
import { createVehicleModel } from './vehicleModels.js';
import { createCocoraModel, preloadCocoraModels, COCORA_MODELS } from './cocoraAssets.js';
import { createEraModel } from './eventModels.js';

const STORAGE_KEY = 'cocora.testField.showcase.v1';
export const SHOWCASE_TYPES = Object.freeze(['arma', 'vehiculo', 'personaje', 'fauna', 'estructura', 'objeto']);
const FAUNA = ['bear', 'capybara', 'condor', 'jaguar', 'tapir', 'deer', 'monkey', 'toucan'];

/** Ids válidos de cada tipo (para la ayuda de la consola y el panel). */
export function showcaseCatalog() {
  const objects = Object.keys(COCORA_MODELS).filter((k) => !k.startsWith('fauna_') && !k.startsWith('era_') && !k.startsWith('vehicle_'));
  return {
    arma: Object.keys(WEAPON_VARIANTS),
    vehiculo: Object.keys(VEHICLE_TYPES),
    personaje: CHARACTER_OPTIONS.map((c) => c.id),
    fauna: FAUNA.filter((f) => COCORA_MODELS[`fauna_${f}`]),
    estructura: Object.keys(ERA_STRUCTURE_MODELS),
    objeto: objects
  };
}

/** Variantes de un arma (apariencias) o, para un personaje, las armas que puede llevar. */
export function showcaseVariants(type, id) {
  if (type === 'arma') return (WEAPON_VARIANTS[id] || []).map((v) => v.id);
  if (type === 'personaje') return Object.keys(WEAPON_VARIANTS);
  return [];
}

export const SHOWCASE_EMOTES = EMOTES.map((e) => e.id);

/** Escala por defecto para que se vea bien sobre un pedestal de 9 m. */
const DEFAULT_SCALE = { arma: 4, vehiculo: 1, personaje: 1.6, fauna: 1.5, estructura: 0.6, objeto: 3 };

function readSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * @param {{ scene: THREE.Scene, getMap: () => any }} deps
 */
export function createShowcase({ scene, getMap }) {
  const group = new THREE.Group();
  group.name = 'TestFieldShowcase';
  scene.add(group);
  const pedestals = testFieldLayout().pedestals;
  /** @type {Array<any>} especificación de cada vitrina */
  const specs = pedestals.map((_, i) => readSaved()[i] || null);
  /** @type {Array<{ root: THREE.Object3D, avatar?: any, spin: boolean, weapon?: string } | null>} */
  const shown = pedestals.map(() => null);
  let token = 0; // invalida cargas asíncronas viejas

  const active = () => getMap()?.kind === 'flat';

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(specs)); } catch { /* sin almacenamiento */ }
  }

  function removeShown(i) {
    const s = shown[i];
    if (!s) return;
    s.root.removeFromParent();
    s.avatar?.dispose?.();
    shown[i] = null;
  }

  /** Ajusta el modelo al pedestal: apoyado encima, centrado y a la escala pedida. */
  function place(i, obj, scale) {
    const p = pedestals[i];
    const holder = new THREE.Group();
    holder.add(obj);
    holder.scale.setScalar(scale);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    if (Number.isFinite(box.min.y)) {
      obj.position.y -= box.min.y / scale;
      obj.position.x -= ((box.min.x + box.max.x) / 2) / scale;
      obj.position.z -= ((box.min.z + box.max.z) / 2) / scale;
    }
    holder.position.set(p.x, p.y, p.z);
    holder.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(holder);
    return holder;
  }

  /** Construye el modelo de una especificación; null si no existe (o sigue cargando: se reintenta al cargar). */
  function buildModel(spec, retry) {
    switch (spec.type) {
      case 'arma':
        if (!WEAPON_VARIANTS[spec.id]) return null;
        return { obj: createWeaponVariantMesh(spec.id, spec.variant || undefined) };
      case 'vehiculo':
        if (!VEHICLE_TYPES[spec.id]) return null;
        return { obj: createVehicleModel(spec.id) };
      case 'personaje': {
        if (!CHARACTER_OPTIONS.some((c) => c.id === spec.id)) return null;
        if (!isSoldierCharacterReady(spec.id)) ensureSoldierCharacter(spec.id).then(retry, () => {});
        const avatar = createVoxelAvatar('', 0, true, null, spec.id);
        const weapon = spec.variant && WEAPON_VARIANTS[spec.variant] ? spec.variant : 'fists';
        avatar.setWeapon(weapon);
        for (let k = 0; k < 40; k++) avatar.animate(0, PLAYER_STATE.GROUND, weapon, -0.05, MOVE_MODE.IDLE, 0.05, false, false, false, 0, -1);
        if (spec.emote) avatar.setEmote?.(spec.emote);
        return { obj: avatar.root, avatar, weapon };
      }
      case 'fauna':
      case 'objeto': {
        const key = spec.type === 'fauna' ? `fauna_${spec.id}` : spec.id;
        if (!COCORA_MODELS[key]) return null;
        const m = createCocoraModel(key);
        if (!m) { preloadCocoraModels([key]).then(retry, () => {}); return { pending: true }; }
        return { obj: m };
      }
      case 'estructura': {
        if (!ERA_STRUCTURE_MODELS[spec.id]) return null;
        const m = createEraModel(spec.id);
        if (!m) { preloadCocoraModels([`era_${spec.id}`]).then(retry, () => {}); return { pending: true }; }
        return { obj: m };
      }
      default:
        return null;
    }
  }

  function show(i) {
    removeShown(i);
    const spec = specs[i];
    if (!spec || !active()) return true;
    const myToken = token;
    const retry = () => { if (myToken === token && specs[i] === spec) show(i); };
    const built = buildModel(spec, retry);
    if (!built) return false;
    if (built.pending) return true;
    const scale = spec.scale > 0 ? spec.scale : DEFAULT_SCALE[spec.type] || 1;
    const root = place(i, built.obj, scale);
    root.rotation.y = spec.yaw || 0;
    shown[i] = { root, avatar: built.avatar, spin: spec.spin !== false, weapon: built.weapon };
    return true;
  }

  return {
    /** Vuelve a poner todas las vitrinas (al entrar al campo) o las quita (fuera de él). */
    rebuild() {
      token++;
      for (let i = 0; i < pedestals.length; i++) {
        if (active()) show(i);
        else removeShown(i);
      }
    },
    /**
     * @param {number} i índice 0..11
     * @param {{ type: string, id: string, variant?: string, emote?: string, spin?: boolean, scale?: number }} spec
     * @returns {boolean} false si el tipo o el id no existen
     */
    set(i, spec) {
      if (i < 0 || i >= pedestals.length) return false;
      const prev = specs[i];
      specs[i] = { ...spec };
      if (!show(i)) {
        specs[i] = prev;
        show(i);
        return false;
      }
      save();
      return true;
    },
    /** Cambia solo algunos campos (giro, escala, baile...). */
    patch(i, fields) {
      if (!specs[i]) return false;
      return this.set(i, { ...specs[i], ...fields });
    },
    clear(i) {
      if (i == null) {
        specs.fill(null);
        for (let k = 0; k < pedestals.length; k++) removeShown(k);
      } else {
        specs[i] = null;
        removeShown(i);
      }
      save();
    },
    list() {
      return specs.map((s) => (s ? { ...s } : null));
    },
    get count() { return pedestals.length; },
    get position() { return pedestals; },
    update(dt) {
      if (!group.children.length) return;
      for (const s of shown) {
        if (!s) continue;
        if (s.spin) s.root.rotation.y += dt * 0.5;
        s.avatar?.animate(0, PLAYER_STATE.GROUND, s.weapon || 'fists', -0.05, MOVE_MODE.IDLE, dt, false, false, false, 0, -1);
      }
    }
  };
}
