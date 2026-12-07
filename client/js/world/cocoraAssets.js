// client/js/world/cocoraAssets.js
// Modelos GLB del repo CocoraStrike (generados con Meshy) ya optimizados por tools/optimize_glb.py y servidos desde
// client/assets/models/. Este módulo los precarga una sola vez (GLTFLoader local, sin CDN), convierte sus
// materiales PBR a MeshToonMaterial (look cel-shaded del juego) y entrega copias normalizadas en metros.
//
// Las geometrías, texturas y materiales de cada plantilla se COMPARTEN entre copias (no se liberan al destruir
// una copia): ver isSharedCocoraResource.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ERA_STRUCTURE_MODELS } from '/shared/map/eraStructures.js';
import { REGALOS } from '/shared/regalos.data.js';

const BASE = '/assets/models/';

/**
 * Catálogo de modelos estáticos. `size`: medida objetivo en metros del lado más largo (o `height` para la
 * altura). `yaw`: giro para que el frente/cañón del modelo quede hacia +Z. `grip`: fracción del largo (desde la
 * culata, 0..1) donde va la mano; el origen del modelo queda en ese punto para montarlo en la mano. `hand`: [y, z]
 * (m, respecto a ese origen) de la parte alta de la empuñadura de pistola, donde se cierra el puño del avatar; medido
 * sobre vistas laterales del modelo (en las armas largas el origen cae en la culata o el cajón).
 */
export const COCORA_MODELS = Object.freeze({
  // Botín
  ammo_box: { url: 'loot/ammo_box.glb', size: 0.42 },
  medkit: { url: 'loot/medkit.glb', size: 0.42 },
  bandage: { url: 'loot/bandage.glb', size: 0.26 },
  // Caja militar (Meshy, tools/import_meshy_prop.mjs): la suelta quien muere y la trae el avión de suministros
  military_crate: { url: 'loot/military_crate.glb', size: 0.95 },
  // Regalos del evento de Navidad (npm run regalos): cerrado y abierto (desarmado), cada uno a su tamaño real
  ...Object.fromEntries(
    Object.entries(REGALOS).flatMap(([key, r]) => [
      [key, { url: r.cerrado.glb, size: Math.max(...r.cerrado.dims) }],
      [`${key}_abierto`, { url: r.abierto.glb, size: Math.max(...r.abierto.dims) }]
    ])
  ),
  // Drones del evento de Navidad (npm run drones, shared/drones.js): el Atlas de punta a punta de las hélices y el
  // Halcón a su envergadura real; las hélices, misiles y bombas vienen como piezas sueltas ("<grupo>__<pieza>")
  dron_atlas: { url: 'vehicles/dron_atlas.glb', size: 1.3 },
  dron_halcon: { url: 'vehicles/dron_halcon.glb', size: 20.2 },
  // Avión de suministros (C-130, la misma célula del AC-130): 40 m de envergadura
  c130: { url: 'vehicles/ac130_transport.glb', size: 40 },
  // Lanzamisiles Javelin (Meshy): la boca en -X del modelo; el agarre a media longitud, bajo la unidad de mira
  javelin: { url: 'weapons/javelin.glb', size: 1.2, yaw: Math.PI / 2, grip: 0.5 },
  // Armas de época (equivalente histórico de cada arma del juego)
  pistol_9mm: { url: 'weapons/pistol_9mm.glb', size: 0.22, yaw: Math.PI / 2, grip: 0.22 },
  revolver_38: { url: 'weapons/revolver_38.glb', size: 0.27, yaw: Math.PI / 2, grip: 0.22 },
  shotgun: { url: 'weapons/shotgun.glb', size: 1.0, yaw: Math.PI / 2, grip: 0.38, hand: [-0.035, -0.056] },
  smg: { url: 'weapons/smg.glb', size: 0.48, yaw: Math.PI / 2, grip: 0.32, hand: [-0.021, -0.003] },
  akm: { url: 'weapons/akm.glb', size: 0.88, yaw: Math.PI / 2, grip: 0.36, hand: [0.037, 0.122] },
  fal: { url: 'weapons/fal.glb', size: 1.08, yaw: Math.PI / 2, grip: 0.36, hand: [-0.022, -0.075] },
  sniper_338: { url: 'weapons/sniper_338.glb', size: 1.18, yaw: Math.PI / 2, grip: 0.34, hand: [-0.024, -0.048] },
  galil: { url: 'weapons/galil.glb', size: 0.95, yaw: Math.PI / 2, grip: 0.36, hand: [-0.033, -0.04] },
  m4_carbine: { url: 'weapons/m4_carbine.glb', size: 0.86, yaw: Math.PI / 2, grip: 0.36, hand: [-0.037, -0.012] },
  combat_knife: { url: 'weapons/combat_knife.glb', size: 0.32, yaw: Math.PI / 2, grip: 0.15 },
  // Armas pesadas (tecla 3, con las de dos manos) y explosivos lanzables (tecla 4)
  m60: { url: 'weapons/m60.glb', size: 1.1, yaw: Math.PI / 2, grip: 0.4, hand: [-0.03, -0.225] },
  m2_50cal: { url: 'weapons/m2_50cal.glb', size: 1.6, yaw: Math.PI / 2, grip: 0.3 },
  mortar_60mm: { url: 'weapons/mortar_60mm.glb', size: 0.9, grip: 0.45 },
  tatuco: { url: 'weapons/tatuco.glb', size: 0.7, grip: 0.4 },
  grenade: { url: 'weapons/grenade.glb', size: 0.12 },
  landmine: { url: 'weapons/landmine.glb', size: 0.3 },
  // Fauna (lado mayor en metros: largo del oso y del chigüiro, envergadura del cóndor)
  fauna_bear: { url: 'wildlife/bear.glb', size: 1.9 },
  fauna_capybara: { url: 'wildlife/capybara.glb', size: 1.25 },
  fauna_condor: { url: 'wildlife/condor.glb', size: 2.6 },
  // Jaguar y danta de páramo (Meshy, 2026-12): frente hacia +Z, de punta a punta con la cola. (wildlife/jaguar.glb
  // del repo es una silueta plana, sin volumen: no se usa)
  fauna_jaguar: { url: 'wildlife/jaguar_meshy.glb', size: 2.1 },
  fauna_tapir: { url: 'wildlife/tapir.glb', size: 1.9 },
  // Edificaciones de época: mismo lado mayor (size) que usa shared/map/eraStructures.js para su colisión
  ...Object.fromEntries(
    Object.entries(ERA_STRUCTURE_MODELS).map(([key, m]) => [`era_${key}`, { url: `structures/${key}.glb`, size: m.size }])
  )
});

/**
 * Arma del juego -> modelo de época. El cuerpo a cuerpo (fists) conserva el machete cafetero procedural: el
 * "machete" del repo es un hacha con el mango perpendicular y no se ve bien en la mano.
 */
export const ERA_WEAPON_MODEL = Object.freeze({
  pistol: 'pistol_9mm',
  revolver: 'revolver_38',
  shotgun: 'shotgun',
  smg: 'smg',
  assault_rifle: 'm4_carbine',
  rifle: 'akm',
  sniper: 'sniper_338'
});

const _templates = new Map(); // key -> { scene, length, axis }
const _sharedResources = new Set();
let _toonGradient = null;
let _loader = null;

function toonGradient() {
  if (_toonGradient) return _toonGradient;
  // Misma rampa de 3 tonos que el resto de personajes/objetos cel-shaded
  const data = new Uint8Array([86, 86, 86, 255, 168, 168, 168, 255, 255, 255, 255, 255]);
  _toonGradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  _toonGradient.minFilter = THREE.NearestFilter;
  _toonGradient.magFilter = THREE.NearestFilter;
  _toonGradient.generateMipmaps = false;
  _toonGradient.needsUpdate = true;
  return _toonGradient;
}

/** Convierte el material PBR de glTF a toon (comparte la textura de color). */
export function toToonMaterial(src) {
  const mat = new THREE.MeshToonMaterial({
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src.map || null,
    gradientMap: toonGradient(),
    side: src.side ?? THREE.FrontSide,
    transparent: src.transparent,
    alphaTest: src.alphaTest || 0
  });
  if (mat.map) {
    mat.map.colorSpace = THREE.SRGBColorSpace;
    mat.map.anisotropy = 4;
  }
  mat.name = src.name;
  return mat;
}

function loader() {
  // Los GLB van comprimidos con meshopt (glTF-Transform): geometría y animaciones cuantizadas
  _loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return _loader;
}

/**Material PBR equilibrado para edificaciones GLB (`structures/`): conserva mapa difuso nítido, normalMap y rugosidad sin posterizar.*/
function toArchitecturalStructureMaterial(src) {
  const map = src.map || null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
  }
  if (src.normalMap) src.normalMap.anisotropy = 4;
  // Brillo propio (las luces del árbol de Navidad): se conserva si el modelo lo trae de color (no negro ni blanco)
  const ownGlow = src.emissive && src.emissive.getHex() !== 0 && src.emissive.getHex() !== 0xffffff;
  const mat = new THREE.MeshStandardMaterial({
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map,
    normalMap: src.normalMap || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: src.roughnessMap || null,
    roughness: Math.min(0.92, Math.max(0.62, src.roughness ?? 0.82)),
    metalness: Math.min(0.25, src.metalness ?? 0.04),
    emissive: ownGlow ? src.emissive.clone() : new THREE.Color(0x1a130c),
    emissiveMap: ownGlow ? src.emissiveMap || null : null,
    emissiveIntensity: ownGlow ? Math.max(1, src.emissiveIntensity ?? 1) : 0.08,
    side: src.side ?? THREE.FrontSide,
    transparent: src.transparent,
    // Vidrios translúcidos y pintura por vértice de las fincas horneadas (tools/bake_casas_3d.mjs)
    opacity: src.opacity ?? 1,
    vertexColors: Boolean(src.vertexColors),
    alphaTest: src.alphaTest || 0
  });
  mat.name = src.name;
  return mat;
}

/** Carga un GLB y adapta sus materiales (PBR nítido en edificaciones `structures/`, toon estilizado en el resto). */
export async function loadCocoraGltf(url) {
  const gltf = await loader().loadAsync(BASE + url);
  const isStructure = url.startsWith('structures/') || url.startsWith('destructible/');
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.material = isStructure ? toArchitecturalStructureMaterial(o.material) : toToonMaterial(o.material);
    _sharedResources.add(o.geometry);
    _sharedResources.add(o.material);
    if (o.material.map) _sharedResources.add(o.material.map);
    if (o.material.normalMap) _sharedResources.add(o.material.normalMap);
    if (o.material.roughnessMap) _sharedResources.add(o.material.roughnessMap);
  });
  return gltf;
}

/** Precarga los modelos estáticos del catálogo (en paralelo). Los que fallen se registran y se omiten. */
export async function preloadCocoraModels(keys = Object.keys(COCORA_MODELS)) {
  await Promise.all(
    keys.map(async (key) => {
      if (_templates.has(key)) return;
      const spec = COCORA_MODELS[key];
      try {
        const gltf = await loadCocoraGltf(spec.url);
        _templates.set(key, normalizeTemplate(gltf.scene, spec));
      } catch (err) {
        console.warn(`[cocoraAssets] no se pudo cargar ${spec.url}:`, err?.message || err);
      }
    })
  );
}

// Escala el modelo a su medida en metros, lo orienta hacia +Z y coloca el origen en el agarre (armas) o en la
// base centrada (botín). Se hace una sola vez por plantilla.
function normalizeTemplate(scene, spec) {
  const pivot = new THREE.Group();
  pivot.add(scene);
  scene.rotation.set(spec.pitch || 0, spec.yaw || 0, 0); // orden XYZ: primero el giro (yaw), luego la inclinación (pitch)
  pivot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const dim = box.getSize(new THREE.Vector3());
  const longest = Math.max(dim.x, dim.y, dim.z) || 1;
  const s = (spec.size || 1) / longest;
  scene.scale.setScalar(s);
  pivot.updateMatrixWorld(true);
  box.setFromObject(scene);
  const center = box.getCenter(new THREE.Vector3());
  if (spec.grip !== undefined) {
    // Arma: el cañón apunta a +Z; la culata está en box.min.z. La mano va a `grip` del largo y algo por debajo
    // del eje para que el arma quede "empuñada" y no atravesada por la mano.
    const gripZ = box.min.z + (box.max.z - box.min.z) * spec.grip;
    scene.position.set(-center.x, -(box.min.y + (box.max.y - box.min.y) * 0.45), -gripZ);
  } else {
    // Botín: apoyado en el suelo (y = 0) y centrado
    scene.position.set(-center.x, -box.min.y, -center.z);
  }
  pivot.updateMatrixWorld(true);
  box.setFromObject(scene);
  return { pivot, box: box.clone() };
}

export function hasCocoraModel(key) {
  return _templates.has(key);
}

/**
 * Copia lista para añadir a la escena (comparte geometría y material con la plantilla).
 * En armas añade `userData.muzzleTip` en la boca del cañón (+Z), como las armas procedurales.
 * @returns {THREE.Group | null}
 */
export function createCocoraModel(key) {
  const tpl = _templates.get(key);
  if (!tpl) return null;
  const root = tpl.pivot.clone(true);
  root.name = `cocora_${key}`;
  if (COCORA_MODELS[key].grip !== undefined) {
    const tip = new THREE.Object3D();
    tip.position.set(0, (tpl.box.min.y + tpl.box.max.y) * 0.5 + 0.02, tpl.box.max.z);
    root.add(tip);
    root.userData.muzzleTip = tip;
    const hand = COCORA_MODELS[key].hand;
    if (hand) root.userData.gripPos = new THREE.Vector3(0, hand[0], hand[1]);
  }
  return root;
}

/** Marca recursos creados una sola vez y compartidos entre copias (p. ej. el fogonazo de las armas GLB). */
export function markSharedCocoraResource(resource) {
  if (resource) _sharedResources.add(resource);
  return resource;
}

/** Geometría/material/textura compartidos por las plantillas Cocora: nunca liberarlos desde una copia. */
export function isSharedCocoraResource(resource) {
  return _sharedResources.has(resource);
}
