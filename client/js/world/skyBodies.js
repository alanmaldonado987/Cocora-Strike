// client/js/world/skyBodies.js
// Astros 3D y nubosidad variable para TODOS los mapas (Cocora, Gran Malecón, Pueblo Atómico y Carguero):
// - sol_pintura_3d.glb  -> visible de Día (timeOfDay === 'day'), quieto.
// - luna_pintura_3d.glb -> visible de Noche (timeOfDay === 'night'), quieta.
// - nube_niebla_3d.glb  -> visible SIEMPRE (Día y Noche) mediante 3 InstancedMesh (3 draw calls en total),
//                          ajustando cantidad, escala, altura, opacidad y bruma entre cielos poco nublados ('clear'),
//                          parcialmente nublados ('partly') y muy nublados ('cloudy').

import * as THREE from 'three';
import {
  CLOUDINESS_PRESETS,
  createRNG,
  resolveCloudiness,
  sanitizeCloudiness
} from '/shared/mapData.js';
import { applySoftClouds } from './realMaterials.js';
import { loadCocoraGltf, markSharedCocoraResource } from './cocoraAssets.js';
import { _tmpEuler, _tmpMat4, _tmpQuatA, _tmpScale, _tmpVecA } from './common.js';

const MAX_3D_CLOUDS = CLOUDINESS_PRESETS.cloudy.count; // 56 nubes máx. = ~52k tris en total en 3 draw calls
const SKY_BODY_DIST = 660; // Dentro de camera.far (1150 m) y por detrás de edificios/montañas
const DAY_LIGHT_POS = new THREE.Vector3(68, 118, 52); // <= 146 m: cabe entero en shadow.camera.far (265 m)
const NIGHT_LIGHT_POS = new THREE.Vector3(-66, 116, -54);
const DAY_SUN_DIR = DAY_LIGHT_POS.clone().normalize();
const NIGHT_MOON_DIR = NIGHT_LIGHT_POS.clone().normalize();
const _layerMat4 = new THREE.Matrix4();
/**
 * Calidades bajas (gráficas integradas): tope de nubes y sin la capa exterior, la más grande y tenue. Las capas
 * transparentes cubren casi toda la pantalla y se pintan una encima de otra.
 */
const LOW_DETAIL_CLOUDS = 30;
const LOW_DETAIL_CLOUD_LAYERS = 2;

/**
 * Misma apariencia con luz sencilla (Lambert): los astros y las nubes son mates, y con el material estándar el cielo costaba
 * hasta 3,6 ms por fotograma en una gráfica integrada.
 * @param {any} src
 */
function toSkyLambert(src) {
  const m = new THREE.MeshLambertMaterial({
    color: src.color,
    map: src.map,
    side: src.side,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest
  });
  if (src.emissive) {
    m.emissive.copy(src.emissive);
    m.emissiveMap = src.emissiveMap || null;
    m.emissiveIntensity = src.emissiveIntensity ?? 1;
  }
  m.name = src.name;
  return m;
}

let _envModels = null;
let _envLoadPromise = null;

/** Precarga una sola vez los 3 modelos GLB horneados en client/assets/models/environment/. */
export function preloadEnvironmentSkyModels() {
  if (_envLoadPromise) return _envLoadPromise;
  _envLoadPromise = Promise.all([
    loadCocoraGltf('environment/sol_pintura_3d.glb'),
    loadCocoraGltf('environment/luna_pintura_3d.glb'),
    loadCocoraGltf('environment/nube_niebla_3d.glb')
  ])
    .then(([sunGltf, moonGltf, cloudGltf]) => {
      for (const g of [sunGltf, moonGltf, cloudGltf]) {
        g?.scene?.traverse((o) => {
          if (o.geometry) markSharedCocoraResource(o.geometry);
          if (o.material) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) if (m) markSharedCocoraResource(m);
          }
        });
      }

      // Extraer las 3 capas volumétricas de nube_niebla_3d.glb para instanciarlas en 3 llamadas de dibujo
      const cloudLayers = [];
      const order = ['Nube_Capa_01_Nucleo', 'Nube_Capa_02_Media', 'Nube_Capa_03_Exterior'];
      const baseOpacities = [0.78, 0.48, 0.25];
      cloudGltf?.scene?.updateWorldMatrix(true, true);
      for (let i = 0; i < order.length; i++) {
        let found = null;
        cloudGltf?.scene?.traverse((o) => {
          if (!found && o.isMesh && o.name === order[i]) found = o;
        });
        if (found?.geometry && found?.material) {
          cloudLayers.push({
            name: order[i],
            geometry: found.geometry,
            // No aplicar applyMatrix4 al BufferGeometry: KHR_mesh_quantization usa Int16 normalizado [-1..1] y desbordaría;
            // la escala/traslación de des-cuantización del nodo se compone en la matriz de cada instancia.
            localMatrix: found.matrixWorld.clone(),
            baseMaterial: Array.isArray(found.material) ? found.material[0] : found.material,
            baseOpacity: baseOpacities[i]
          });
        }
      }
      // Respaldo si cambiaron nombres de nodos en el GLB
      if (!cloudLayers.length && cloudGltf?.scene) {
        cloudGltf.scene.traverse((o) => {
          if (o.isMesh && o.geometry && o.material) {
            cloudLayers.push({
              name: o.name || `Nube_Capa_${cloudLayers.length + 1}`,
              geometry: o.geometry,
              localMatrix: o.matrixWorld.clone(),
              baseMaterial: Array.isArray(o.material) ? o.material[0] : o.material,
              baseOpacity: baseOpacities[Math.min(2, cloudLayers.length)]
            });
          }
        });
      }

      _envModels = {
        sunScene: sunGltf?.scene || null,
        moonScene: moonGltf?.scene || null,
        cloudLayers
      };
      return true;
    })
    .catch((err) => {
      // En tests unitarios de Node sin servidor HTTP se mantiene el respaldo procedural sin fallar
      console.warn('[skyBodies] modelos 3D de ambiente no disponibles, usando respaldo:', err?.message || err);
      _envModels = null;
      return false;
    });
  return _envLoadPromise;
}

/** Indica si el sistema de nubes 3D (nube_niebla_3d.glb) ya está cargado en memoria. */
export function has3dEnvironmentClouds() {
  return Boolean(_envModels?.cloudLayers?.length);
}

/** Prepara un astro celeste (Sol o Luna) para verse nítido en el horizonte lejano sin ser borrado por la niebla. */
function prepareCelestialRoot(templateScene, scaleScalar, emissiveBoost) {
  const holder = new THREE.Group();
  const clone = templateScene.clone(true);
  clone.scale.setScalar(scaleScalar);
  clone.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    o.renderOrder = -8; // (con recorte por cámara: son ~23.000 triángulos que casi nunca están a la vista)
    const mats = Array.isArray(o.material) ? o.material.map(toSkyLambert) : [toSkyLambert(o.material)];
    for (const m of mats) {
      m.fog = false;
      m.depthWrite = false;
      if ('emissiveIntensity' in m) m.emissiveIntensity = emissiveBoost;
      markSharedCocoraResource(m);
    }
    o.material = Array.isArray(o.material) ? mats : mats[0];
  });
  holder.add(clone);
  return { holder, clone };
}

export const skyBodiesMethods = {
  /** Monta Sol 3D, Luna 3D y las 3 capas instanciadas de Nube 3D en la escena global (persiste entre mapas). */
  initSkyBodies() {
    this.cloudiness = this.cloudiness || 'auto';
    this.resolvedCloudiness = resolveCloudiness(this.cloudiness, 20260405);
    this.cloudFogMul = CLOUDINESS_PRESETS[this.resolvedCloudiness].fogMul;
    this.skyBodies = null;

    if (!_envModels) return false;

    const skyGroup = new THREE.Group();
    skyGroup.name = 'EnvironmentSkyBodies3D';
    skyGroup.frustumCulled = false;
    this.scene.add(skyGroup);

    let sunRoot = null;
    const sunMats = [];
    if (_envModels.sunScene) {
      const built = prepareCelestialRoot(_envModels.sunScene, 12.5, 1.3);
      sunRoot = built.holder;
      sunRoot.name = 'Sol_Pintura_3D';
      built.clone.traverse((o) => {
        if (o.isMesh) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          sunMats.push(...ms);
        }
      });
      skyGroup.add(sunRoot);
    }

    let moonRoot = null;
    if (_envModels.moonScene) {
      const built = prepareCelestialRoot(_envModels.moonScene, 12.0, 1.25);
      moonRoot = built.holder;
      moonRoot.name = 'Luna_Pintura_3D';
      moonRoot.visible = false;
      skyGroup.add(moonRoot);
    }

    const cloudMeshes = [];
    const cloudMats = [];
    const layerLocalMatrices = [];
    for (let i = 0; i < _envModels.cloudLayers.length; i++) {
      const layer = _envModels.cloudLayers[i];
      const mat = toSkyLambert(layer.baseMaterial);
      mat.transparent = true;
      mat.depthWrite = false;
      mat.side = THREE.DoubleSide;
      mat.forceSinglePass = true;
      mat.opacity = layer.baseOpacity;
      applySoftClouds(mat);
      this.sharedMaterials.add(mat);

      const inst = new THREE.InstancedMesh(layer.geometry, mat, MAX_3D_CLOUDS);
      inst.name = `Nube_Niebla_Inst_${i + 1}`;
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.frustumCulled = false;
      inst.renderOrder = -5 + i;
      skyGroup.add(inst);
      cloudMeshes.push(inst);
      cloudMats.push({ mat, baseOpacity: layer.baseOpacity });
      layerLocalMatrices.push(layer.localMatrix);
    }

    // Desactivar las nubes procedurales antiguas de icosaedros cuando nube_niebla_3d.glb está activa
    if (cloudMeshes.length > 0 && this.cloudInstancedMesh) {
      this.cloudInstancedMesh.visible = false;
    }

    this.skyBodies = {
      group: skyGroup,
      sunRoot,
      sunMats,
      moonRoot,
      cloudMeshes,
      cloudMats,
      layerLocalMatrices,
      clouds: [],
      spanHalf: 520,
      activeCount: 0,
      placed: false
    };

    this.applyCloudiness(this.cloudiness, this.mapData?.seed ?? this.builtSeed ?? 20260405);
    return true;
  },

  /**
   * Configura el nivel de nubosidad ('auto' | 'clear' | 'partly' | 'cloudy') para la semilla actual,
   * redistribuyendo las instancias 3D de nube_niebla_3d.glb y sincronizando la atmósfera Día/Noche.
   */
  applyCloudiness(mode = this.cloudiness, seed = undefined) {
    this.cloudiness = sanitizeCloudiness(mode);
    const effSeed = Number.isInteger(seed) ? seed : (this.mapData?.seed ?? this.builtSeed ?? 20260405);
    this.resolvedCloudiness = resolveCloudiness(this.cloudiness, effSeed);
    const preset = CLOUDINESS_PRESETS[this.resolvedCloudiness] || CLOUDINESS_PRESETS.partly;
    this.cloudFogMul = preset.fogMul;

    const sb = this.skyBodies;
    if (sb && sb.cloudMeshes.length > 0) {
      const worldHalf = this.mapData?.worldHalf || 320;
      const spanHalf = Math.max(500, worldHalf + 180);
      sb.spanHalf = spanHalf;
      sb.activeCount = Math.min(this.qualityPreset?.lowDetail ? LOW_DETAIL_CLOUDS : MAX_3D_CLOUDS, preset.count);

      const rng = createRNG((effSeed ^ 0x5f3759df) >>> 0);
      const cols = Math.ceil(Math.sqrt(sb.activeCount * 1.25));
      const rows = Math.max(1, Math.ceil(sb.activeCount / cols));
      const cellW = (spanHalf * 2) / cols;
      const cellD = (spanHalf * 2) / rows;

      sb.clouds.length = 0;
      for (let i = 0; i < sb.activeCount; i++) {
        const cx = i % cols;
        const cz = Math.floor(i / cols) % rows;
        const x = -spanHalf + (cx + 0.18 + rng() * 0.64) * cellW;
        const z = -spanHalf + (cz + 0.18 + rng() * 0.64) * cellD;
        const y = preset.altMin + rng() * (preset.altMax - preset.altMin);
        const baseScale = preset.scaleMin + rng() * (preset.scaleMax - preset.scaleMin);
        sb.clouds.push({
          x,
          y,
          z,
          prevX: x,
          prevZ: z,
          sx: baseScale * (0.9 + rng() * 0.45),
          sy: baseScale * (0.72 + rng() * 0.34),
          sz: baseScale * (0.88 + rng() * 0.42),
          yaw: rng() * Math.PI * 2,
          tiltX: (rng() - 0.5) * 0.08,
          tiltZ: (rng() - 0.5) * 0.08,
          speedX: 1.8 + rng() * 2.6,
          speedZ: (rng() - 0.5) * 0.9
        });
      }

      for (let m = 0; m < sb.cloudMeshes.length; m++) {
        const inst = sb.cloudMeshes[m];
        inst.count = sb.activeCount;
        inst.visible = sb.activeCount > 0 && !this.isUnderwater && this.skyCloudLayerShown(m);
      }
      for (const entry of sb.cloudMats) {
        entry.mat.opacity = Math.min(0.95, entry.baseOpacity * preset.opacityMul);
      }
      sb.placed = false;
      this.writeSkyCloudMatrices();
    } else if (this.cloudInstancedMesh && this.cloudClusters?.length) {
      // Respaldo procedural (tests en Node o sin GLB): escalar el conteo visible de bocanadas según nubosidad
      const ratio = preset.count / CLOUDINESS_PRESETS.cloudy.count;
      let puffs = 0;
      const activeClusters = Math.max(6, Math.round(this.cloudClusters.length * ratio));
      for (let i = 0; i < activeClusters; i++) puffs += this.cloudClusters[i].puffs.length;
      this.cloudInstancedMesh.count = puffs;
    }

    // Reaplicar iluminación Día/Noche para reflejar el tinte y atenuación solar del cielo nublado/despejado
    if (typeof this.applyTimeOfDay === 'function') {
      this.applyTimeOfDay(this.timeOfDay || 'day');
    }
  },

  /** ¿Se dibuja esa capa de nube en la calidad de ahora? (`skyCloudsOff`: apagadas en el campo de pruebas) */
  skyCloudLayerShown(i) {
    if (this.skyCloudsOff) return false;
    return !this.qualityPreset?.lowDetail || i < LOW_DETAIL_CLOUD_LAYERS;
  },

  /** Vuelca las matrices de instancia de las 3 capas de nube_niebla_3d.glb (0 allocs en caliente). */
  writeSkyCloudMatrices() {
    const sb = this.skyBodies;
    if (!sb || !sb.cloudMeshes.length) return;
    const n = sb.activeCount;
    if (sb.placed) {
      for (let i = 0; i < n; i++) {
        const c = sb.clouds[i];
        const dx = c.x - c.prevX;
        const dz = c.z - c.prevZ;
        c.prevX = c.x;
        c.prevZ = c.z;
        for (let m = 0; m < sb.cloudMeshes.length; m++) {
          const arr = sb.cloudMeshes[m].instanceMatrix.array;
          arr[i * 16 + 12] += dx;
          arr[i * 16 + 14] += dz;
        }
      }
      for (let m = 0; m < sb.cloudMeshes.length; m++) {
        sb.cloudMeshes[m].instanceMatrix.needsUpdate = true;
      }
      return;
    }
    for (let i = 0; i < n; i++) {
      const c = sb.clouds[i];
      c.prevX = c.x;
      c.prevZ = c.z;
      _tmpVecA.set(c.x, c.y, c.z);
      _tmpEuler.set(c.tiltX, c.yaw, c.tiltZ);
      _tmpQuatA.setFromEuler(_tmpEuler);
      _tmpScale.set(c.sx, c.sy, c.sz);
      _tmpMat4.compose(_tmpVecA, _tmpQuatA, _tmpScale);
      for (let m = 0; m < sb.cloudMeshes.length; m++) {
        _layerMat4.multiplyMatrices(_tmpMat4, sb.layerLocalMatrices[m]);
        sb.cloudMeshes[m].setMatrixAt(i, _layerMat4);
      }
    }
    for (let m = 0; m < sb.cloudMeshes.length; m++) {
      sb.cloudMeshes[m].instanceMatrix.needsUpdate = true;
    }
    sb.placed = true;
  },

  /** Sincroniza visibilidad de Sol (Día) vs Luna (Noche) y el sombreado diurno/nocturno de las Nubes 3D. */
  syncSkyBodiesDayNight() {
    const isNight = this.timeOfDay === 'night';
    const preset = CLOUDINESS_PRESETS[this.resolvedCloudiness] || CLOUDINESS_PRESETS.partly;

    // Alinear dirección de la luz principal (sombras solares de día, sombras lunares de noche)
    if (this.sunLight) {
      const lp = isNight ? NIGHT_LIGHT_POS : DAY_LIGHT_POS;
      if (!this._sunTargetAnchor) this.sunLight.position.copy(lp);
      this._celestialLightOffset = lp;
    }

    const sb = this.skyBodies;
    if (!sb) return;

    const hideUnder = Boolean(this.isUnderwater);
    if (sb.sunRoot) sb.sunRoot.visible = !isNight && !hideUnder;
    if (sb.moonRoot) sb.moonRoot.visible = isNight && !hideUnder;

    // Atenuar sutilmente el brillo del Sol cuando el cielo está muy nublado ('cloudy')
    const sunEmissive = 1.32 * (1 - preset.overcastMix * 0.35);
    for (const m of sb.sunMats) {
      if ('emissiveIntensity' in m) m.emissiveIntensity = sunEmissive;
    }

    // Nubes visibles TANTO de Día como de Noche: blancas/grisáceas de día, plateadas azuladas a la luz de la luna
    for (const entry of sb.cloudMats) {
      const m = entry.mat;
      if (isNight) {
        m.color?.set(this.resolvedCloudiness === 'cloudy' ? '#4b5f7d' : '#6882a8');
        if (m.emissive) m.emissive.set('#1a2c47');
        if ('emissiveIntensity' in m) m.emissiveIntensity = 0.42;
      } else {
        m.color?.set(this.resolvedCloudiness === 'cloudy' ? '#dde5ed' : '#ffffff');
        if (m.emissive) m.emissive.set(this.resolvedCloudiness === 'cloudy' ? '#8e9eab' : '#c8d9eb');
        if ('emissiveIntensity' in m) m.emissiveIntensity = 0.46;
      }
      m.opacity = Math.min(0.95, entry.baseOpacity * preset.opacityMul);
    }
    sb.cloudMeshes.forEach((inst, i) => {
      inst.visible = sb.activeCount > 0 && !hideUnder && this.skyCloudLayerShown(i);
    });
  },

  /** Anima por fotograma posición infinita del Sol/Luna respecto al observador y deriva de nubes 3D. */
  updateSkyBodies(dt, timeSec, viewerPos = null, planeState = null) {
    const sb = this.skyBodies;
    if (!sb) return;

    const isNight = this.timeOfDay === 'night';
    const hideUnder = Boolean(this.isUnderwater);
    const vx = Number.isFinite(viewerPos?.x) ? viewerPos.x : 0;
    const vy = Number.isFinite(viewerPos?.y) ? viewerPos.y : 20;
    const vz = Number.isFinite(viewerPos?.z) ? viewerPos.z : 0;

    if (sb.sunRoot) {
      sb.sunRoot.visible = !isNight && !hideUnder;
      if (sb.sunRoot.visible) {
        sb.sunRoot.position.set(
          vx + DAY_SUN_DIR.x * SKY_BODY_DIST,
          Math.max(260, vy * 0.25 + DAY_SUN_DIR.y * SKY_BODY_DIST),
          vz + DAY_SUN_DIR.z * SKY_BODY_DIST
        );
        sb.sunRoot.lookAt(vx, vy + 18, vz);
      }
    }

    if (sb.moonRoot) {
      sb.moonRoot.visible = isNight && !hideUnder;
      if (sb.moonRoot.visible) {
        sb.moonRoot.position.set(
          vx + NIGHT_MOON_DIR.x * SKY_BODY_DIST,
          Math.max(255, vy * 0.25 + NIGHT_MOON_DIR.y * SKY_BODY_DIST),
          vz + NIGHT_MOON_DIR.z * SKY_BODY_DIST
        );
        sb.moonRoot.lookAt(vx, vy + 18, vz);
      }
    }

    if (sb.cloudMeshes.length > 0 && sb.activeCount > 0) {
      for (let i = 0; i < sb.cloudMeshes.length; i++) sb.cloudMeshes[i].visible = !hideUnder && this.skyCloudLayerShown(i);
      this._skyCloudDt = (this._skyCloudDt ?? 0) + dt;
      this._skyCloudFrame = ((this._skyCloudFrame ?? 0) + 1) % 3;
      if (this._skyCloudFrame === 0 || planeState?.active) {
        const cdt = this._skyCloudDt;
        this._skyCloudDt = 0;
        const limit = sb.spanHalf;
        for (let i = 0; i < sb.activeCount; i++) {
          const c = sb.clouds[i];
          c.x += cdt * c.speedX;
          c.z += cdt * c.speedZ;
          if (c.x > limit) c.x = -limit;
          else if (c.x < -limit) c.x = limit;
          if (c.z > limit) c.z = -limit;
          else if (c.z < -limit) c.z = limit;
        }
        this.writeSkyCloudMatrices();
      }
    }
  }
};
