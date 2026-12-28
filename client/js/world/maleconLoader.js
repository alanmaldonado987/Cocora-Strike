// client/js/world/maleconLoader.js
// Loader independiente por sector del mapa "Gran Malecón del Río" (Barranquilla) en Three.js (100 % local LAN, 30+ FPS):
// Carga ÚNICAMENTE el GLB del sector seleccionado:
//   - malecon_sur     -> gran-malecon-southern-entrance(.glb / _2.glb) con escala metersPerUnit (2.6)
//   - malecon_central -> gran-malecon-central-sector.glb (Glorieta Calle 72, Skatepark, Estatua de Shakira)
//   - malecon_norte   -> gran-malecon-northern-sector.glb (Zona Gastronómica, Pabellón, Luna del Río, Carrusel, Caimán)
// Garantiza:
// 1. Todos los landmarks destructibles y EXT_mesh_gpu_instancing visibles (frustumCulled = false + computeBoundingSphere).
// 2. Pasto 3D muestreado EXCLUSIVAMENTE sobre los triángulos de la malla de césped del sector (Y ∈ [-0.5 .. 1.5 m]).
// 3. Río Magdalena nivelado a Y = -1.38 m con textura/bump animados hacia el noroeste + horizonte plano Isla Salamanca.
// 4. Atracciones interactivas (Luna del Río + Carrusel Veneciano) y controlador Día/Noche unificado.

import { applyMapAtmosphere } from './mapAtmosphere.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CLOUDINESS_PRESETS,
  PLAYER_STATE,
  damp,
  getFerrisCabinPose,
  ferrisCabinBoardable,
  ferrisDoorInReach,
  ferrisRideDoorOpen,
  FERRIS_LIFT,
  FERRIS_RIDE,
  isMaleconMapId,
  sanitizeTimeOfDay
} from '/shared/mapData.js';
import {
  buildBicolorAdoquinMaterial,
  buildTerracottaCycleTrackMaterial,
  buildBarranquillaBackdrop,
  buildSouthSectorDetails
} from './maleconSouthEnv.js';
import {
  ALETA,
  staggeredTreeFlat,
  aletaDistance,
  calle72Frame,
  isOnCalle72Arm,
  SOUTH_PLAZA,
  corridorToWorldXZ,
  sampleRoadProfileCz,
  southCanalInland,
  southIndustrialBlocked,
  southRoadDistance,
  southPromenadeFurniture
} from '/shared/map/maleconSouthLayout.js';
import { buildSouthGround, updateSouthBascule } from './maleconSouthFeatures.js';
import { loadBasculeGlb } from './maleconBasculeGlb.js';
import { nearBasculeCabin, BASCULE_OPERATE_REACH } from '/shared/map/maleconSouthLayout.js';
import { maleconTreeHidden } from '/shared/map/maleconMap.js';
import { buildShoreField, createRiverWaterMaterial, updateRiverWater } from './riverWater.js';
import { upgradeRoadMaterials } from './asphaltDetail.js';
import { applyRealMalecon } from './realMalecon.js';
import { buildLawnField } from './maleconLawn.js';
import { createFruitTrees } from './fruitTrees.js';
import { NORTH_FLAT_PROFILE, NORTH_WAREHOUSES, UNIFIED_ROAD_LINKS, isNorthModelBuilding, segmentGlobalWindow, UNIFIED_SEGMENTS } from '/shared/map/maleconUnified.js';
import { buildSouthIndustry, drawnCityExits, grainTexture } from './maleconSouthIndustry.js';
import { buildMaleconPanorama, setMaleconPanoramaNight } from './maleconPanorama.js';
import { setVehicleNightLights } from './vehicleModels.js';
import { buildMaleconBoundary } from './maleconBoundary.js';
import { buildRiverWall } from './maleconRiverWall.js';
import { openMaleconEntrances } from './maleconOpenings.js';
import { applyCameraFade, setFoliageFadeTarget } from './foliageFade.js';
import { TreeLodSet, treeMatrices, buildRootBlend } from './treeLod.js';

const MALECON_BASE_URL = '/assets/models/maps/malecon/';
const COW_GLB_FILE = 'props/cow_costena.glb';
/**
 * Árboles del Gran Malecón (carpeta «arboles 3d»): pivote en el centro del suelo, color por vértice. Las 3 variantes de
 * árbol (mangles destructibles, lotes, bosquecitos, monte) son roble morado, mangle de ribera y uva de playa; las
 * palmeras, la palma cocotera; los arbustos, el arbusto ornamental; la taruya del río, la taruya.
 */
const TREE_MODELS = Object.freeze({
  roble: 'trees3d/roble_morado_malecon.glb',
  mangle: 'trees3d/mangle_ribera.glb',
  uva: 'trees3d/uva_playa_malecon.glb',
  palma: 'trees3d/palma_cocotera_malecon.glb',
  arbusto: 'trees3d/arbusto_ornamental_malecon.glb',
  taruya: 'trees3d/taruya_rio_magdalena.glb'
});
const TREE_GLB_FILES = Object.freeze([TREE_MODELS.roble, TREE_MODELS.mangle, TREE_MODELS.uva]);
/**
 * Alto (m, a escala 1) de los árboles de lotes, bosquecitos y monte: esos se plantan a escala ~3-4 (pensada para el
 * modelo anterior); con los nuevos (troncos gruesos) quedan de ~8-11 m en vez de 17-23 m.
 */
const GROVE_TREE_H = 2.6;
/** Skatepark de la plaza del Sur (carpeta «skate_pista»): reemplaza al que traía el GLB del Central. */
const SKATEPARK_GLB = 'skatepark-malecon.glb';
const DOOR_OPEN_RAD = (78 * Math.PI) / 180;
const _overcastSkyTmp = new THREE.Color();
const _overcastFogTmp = new THREE.Color();

/**
 * Alto libre (m) dentro de las cabinas de la Luna del Río. El GLB las traía con 1.3 m entre el piso y el techo: nadie
 * cabía de pie y la cabeza salía por el techo. Se suben el vidrio, las puertas y el techo (el piso y el colgador quedan).
 */
const FERRIS_CABIN_INNER_H = 2.05;
const _ferrisRelM = new THREE.Matrix4();

/** Caja de las mallas de obj en el marco local de root (sin depender de la pose del mundo). */
function boxInRoot(obj, root) {
  const box = new THREE.Box3();
  obj.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const chain = [];
    for (let p = o; p && p !== root; p = p.parent) chain.push(p);
    _ferrisRelM.identity();
    for (let i = chain.length - 1; i >= 0; i--) {
      chain[i].updateMatrix();
      _ferrisRelM.multiply(chain[i].matrix);
    }
    box.union(o.geometry.boundingBox.clone().applyMatrix4(_ferrisRelM));
  });
  return box;
}

const _ferrisOpenGeos = new Map();
/** El vidrio de la cabina sin la cara de la puerta (+z): era una caja cerrada y detrás de las hojas abiertas seguía el vidrio. */
function openFrontGeometry(geo) {
  if (_ferrisOpenGeos.has(geo.uuid)) return _ferrisOpenGeos.get(geo.uuid);
  const out = geo.clone();
  const p = out.attributes.position;
  out.computeBoundingBox();
  const front = out.boundingBox.max.z - 1e-3;
  const n = out.index ? out.index.count : p.count;
  const keep = [];
  for (let i = 0; i + 2 < n; i += 3) {
    const tri = [0, 1, 2].map((k) => (out.index ? out.index.getX(i + k) : i + k));
    if (!tri.every((v) => p.getZ(v) > front)) keep.push(...tri);
  }
  out.setIndex(keep);
  _ferrisOpenGeos.set(geo.uuid, out);
  return out;
}

let _ferrisBenchGeo = null;
/** Banca del fondo de la cabina (el GLB no trae): asiento, espaldar y dos patas en una sola malla compartida. */
function createFerrisBench(floorTop, material) {
  if (!_ferrisBenchGeo) {
    const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const zc = FERRIS_RIDE.seatZ - 0.08;
    _ferrisBenchGeo = mergeGeometries([
      box(1.46, 0.06, 0.38, 0, 0.42, zc),
      box(1.46, 0.34, 0.04, 0, 0.72, -0.555),
      box(0.06, 0.39, 0.32, -0.6, 0.195, zc),
      box(0.06, 0.39, 0.32, 0.6, 0.195, zc)
    ]);
  }
  const bench = new THREE.Mesh(_ferrisBenchGeo, material);
  bench.name = 'ferris_cabin_bench';
  bench.position.y = floorTop;
  return bench;
}

/** Agranda en alto una cabina de la Luna del Río (nodo ferris_cabin_NN) para que quepa cualquier personaje de pie. */
function enlargeFerrisCabin(node) {
  const kids = [...node.children];
  const floor = kids.find((k) => /floor_frame/i.test(k.name));
  const roof = kids.find((k) => /roof_frame/i.test(k.name));
  if (!floor || !roof) return false;
  const floorTop = boxInRoot(floor, node).max.y;
  const roofBox = boxInRoot(roof, node);
  const inner = roofBox.min.y - floorTop;
  if (!(inner > 0.3) || inner >= FERRIS_CABIN_INNER_H) return false;
  const s = FERRIS_CABIN_INNER_H / inner;
  const lift = FERRIS_CABIN_INNER_H - inner;
  // Vidrio, puertas y marcos: se estiran desde el piso; el techo sube entero; el colgador se acorta hasta el techo nuevo
  const walls = new THREE.Group();
  walls.name = 'ferris_cabin_walls_tall';
  walls.position.y = floorTop * (1 - s);
  walls.scale.y = s;
  const glass = kids.find((k) => k.isMesh && /glass_cabin/i.test(k.name));
  if (glass) glass.geometry = openFrontGeometry(glass.geometry);
  node.add(createFerrisBench(floorTop, floor.material));
  const top = new THREE.Group();
  top.name = 'ferris_cabin_roof_tall';
  top.position.y = lift;
  const newRoofTop = roofBox.max.y + lift;
  for (const k of kids) {
    if (k === floor) continue;
    if (k === roof) {
      top.add(k);
    } else if (/hanger|strut/i.test(k.name)) {
      const hb = boxInRoot(k, node);
      const len = hb.max.y - hb.min.y;
      if (newRoofTop >= hb.max.y - 0.04 || !(len > 0.01)) {
        k.visible = false;
      } else if (newRoofTop > hb.min.y) {
        const kk = (hb.max.y - newRoofTop) / len;
        const g = new THREE.Group();
        g.name = 'ferris_cabin_hanger_short';
        g.position.y = hb.max.y * (1 - kk);
        g.scale.y = kk;
        g.add(k);
        node.add(g);
      }
    } else {
      walls.add(k);
    }
  }
  node.add(walls, top);
  return true;
}
/** Con ?debug: cuánto tarda cada etapa de armar el Gran Malecón (consola del navegador). */
const LOAD_TIMING = typeof location !== 'undefined' && /[?&]debug\b/.test(location.search);
let _stageT = 0;
function loadStage(label) {
  if (!LOAD_TIMING) return;
  const now = performance.now();
  if (_stageT) console.info(`[malecón] ${label}: ${Math.round(now - _stageT)} ms`);
  _stageT = now;
}
const WATER_BODY_RE = /river_water_surface|Winding river creek|Cano La Campina channel outlet|Wetland lagoon|Subtle water surface ripples/i;

let _loader = null;
/** Caché de escenas GLTF ya cargadas por nombre de archivo para cambiar de sector al instante. */
const _gltfCache = new Map();

function getLoader() {
  if (!_loader) {
    _loader = new GLTFLoader();
    _loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return _loader;
}

async function loadSectorGltf(file) {
  if (_gltfCache.has(file)) return _gltfCache.get(file);
  if (MeshoptDecoder?.ready) await MeshoptDecoder.ready;
  const p = getLoader().loadAsync(MALECON_BASE_URL + file);
  _gltfCache.set(file, p);
  return p;
}

const _treeVariantCache = new Map();

/**
 * Simplifica una geometría (sin índice, con position/normal/color) juntando los vértices que caen en la misma celda de
 * `cell` m: promedia posición, normal y color y descarta los triángulos que se aplanan. Conserva el color por vértice
 * (la simplificación de three.js lo pierde) y deja ~1/4 de los triángulos en los árboles de «arboles 3d».
 * @param {THREE.BufferGeometry} geo
 * @param {number} cell
 */
function clusterSimplify(geo, cell) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const col = geo.attributes.color;
  const map = new Map();
  const acc = [];
  const ids = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.floor(x / cell)}|${Math.floor(y / cell)}|${Math.floor(z / cell)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = acc.length;
      map.set(key, id);
      acc.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    }
    const a = acc[id];
    a[0] += x;
    a[1] += y;
    a[2] += z;
    a[3] += nrm ? nrm.getX(i) : 0;
    a[4] += nrm ? nrm.getY(i) : 1;
    a[5] += nrm ? nrm.getZ(i) : 0;
    a[6] += col ? col.getX(i) : 1;
    a[7] += col ? col.getY(i) : 1;
    a[8] += col ? col.getZ(i) : 1;
    a[9]++;
    ids[i] = id;
  }
  const P = [];
  const N = [];
  const C = [];
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const a = ids[t];
    const b = ids[t + 1];
    const c = ids[t + 2];
    if (a === b || b === c || a === c) continue;
    for (const id of [a, b, c]) {
      const v = acc[id];
      const n = v[9];
      P.push(v[0] / n, v[1] / n, v[2] / n);
      const l = Math.hypot(v[3], v[4], v[5]) || 1;
      N.push(v[3] / l, v[4] / l, v[5] / l);
      C.push(v[6] / n, v[7] / n, v[8] / n);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return out;
}

/** Color promedio (sRGB→lineal) de la textura de un material (sus píxeles visibles): tiñe la versión liviana. */
function averageTextureColor(mat) {
  const out = new THREE.Color(1, 1, 1);
  const img = mat?.map?.image;
  if (!img || typeof document === 'undefined') return out;
  try {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    let r = 0;
    let gg = 0;
    let bb = 0;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 115) continue;
      r += d[i];
      gg += d[i + 1];
      bb += d[i + 2];
      n++;
    }
    if (n) out.setRGB(r / n / 255, gg / n / 255, bb / n / 255, THREE.SRGBColorSpace);
  } catch {
    /* sin acceso a la imagen: blanco */
  }
  return out;
}

/**
 * Carga un árbol de «arboles 3d» (GLB de pocas piezas con texturas de corteza y hojas recortadas) para InstancedMesh:
 * las piezas fundidas en una geometría con un grupo por material, pivote al pie del tronco y alto `targetH` (m), con
 * sus materiales (copias con el desvanecido de follaje). También arma la versión liviana para la distancia (`lo`): el
 * mismo árbol con los vértices juntados en celdas de 1/5 del alto, un solo material y el color promedio de cada textura.
 * → { geo, mat, lo: { geo, mat } }.
 * @param {string} relFile
 * @param {number} [targetH]
 */
async function loadTreeVariant(relFile, targetH = 5.4) {
  const key = `${relFile}|${targetH}`;
  if (_treeVariantCache.has(key)) return _treeVariantCache.get(key);
  const job = (async () => {
    try {
      const gltf = await loadSectorGltf(relFile);
      const root = gltf?.scene;
      if (!root) return null;
      root.traverse((o) => {
        // three.js usa Object3D.pivot (Vector3): los extras del modelo traen pivot: "ground-center" y daban NaN
        if (o.pivot != null && ![o.pivot.x, o.pivot.y, o.pivot.z].every(Number.isFinite)) o.pivot = null;
        if (![o.position.x, o.position.y, o.position.z].every(Number.isFinite)) o.position.set(0, 0, 0);
        if (![o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w].every(Number.isFinite)) o.quaternion.identity();
        if (![o.scale.x, o.scale.y, o.scale.z].every(Number.isFinite)) o.scale.set(1, 1, 1);
      });
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const sc = targetH / Math.max(0.1, box.max.y - Math.max(0, box.min.y));
      const cx = (box.min.x + box.max.x) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      const norm = new THREE.Matrix4().makeScale(sc, sc, sc).multiply(new THREE.Matrix4().makeTranslation(-cx, 0, -cz));
      // Hundido: las raíces entran en la tierra (sin puntas apoyadas encima del pasto); el mangle tiene raíces aéreas
      // en arco y va más enterrado
      const sink = /mangle/i.test(relFile) ? 0.26 : 0.05;
      norm.premultiply(new THREE.Matrix4().makeTranslation(0, -sink * targetH, 0));
      /** @type {Map<THREE.Material, THREE.BufferGeometry[]>} */
      const byMat = new Map();
      let rootR = 0;
      root.traverse((o) => {
        if (!o.isMesh || !o.geometry?.attributes?.position) return;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        const g = o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(norm, o.matrixWorld));
        const n = g.attributes.position.count;
        // Hasta dónde llegan las raíces (lo que está a ras del suelo): ahí se difumina la tierra
        const gp = g.attributes.position;
        for (let i = 0; i < n; i++) if (gp.getY(i) < 0.05 * targetH) rootR = Math.max(rootR, Math.hypot(gp.getX(i), gp.getZ(i)));
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
        // Mismo tipo de atributos en todas las piezas (mergeGeometries lo exige)
        for (const name of ['normal', 'uv', 'color']) {
          const at = g.attributes[name];
          if (at.array.constructor !== Float32Array || at.normalized) {
            const fa = new Float32Array(at.count * at.itemSize);
            for (let i = 0; i < at.count; i++) for (let k = 0; k < at.itemSize; k++) fa[i * at.itemSize + k] = at.getComponent(i, k);
            g.setAttribute(name, new THREE.BufferAttribute(fa, at.itemSize));
          }
        }
        if (g.attributes.color.itemSize === 4) {
          const c3 = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c3[i * 3 + k] = g.attributes.color.getComponent(i, k);
          g.setAttribute('color', new THREE.BufferAttribute(c3, 3));
        }
        const ng = g.index ? g : (() => {
          const idx = new Uint32Array(n);
          for (let i = 0; i < n; i++) idx[i] = i;
          g.setIndex(new THREE.BufferAttribute(idx, 1));
          return g;
        })();
        if (!byMat.has(m)) byMat.set(m, []);
        byMat.get(m).push(ng);
      });
      if (!byMat.size) return null;
      const parts = [];
      const mats = [];
      const loParts = [];
      const cell = targetH / 5;
      for (const [m, geos] of byMat) {
        const merged = mergeGeometries(geos, false);
        for (const g of geos) g.dispose();
        if (!merged) continue;
        parts.push(merged);
        // Material liviano: la misma textura de color y el mismo recorte de las hojas, sin mapas de relieve ni de
        // rugosidad (por cientos de árboles con hojas recortadas, el material completo hacía muy lento el juego)
        const mm = new THREE.MeshLambertMaterial({
          name: m.name,
          map: m.map || null,
          color: m.color ? m.color.clone() : new THREE.Color(1, 1, 1),
          vertexColors: Boolean(m.vertexColors),
          alphaTest: m.alphaTest || 0,
          side: m.side
        });
        if (mm.map) mm.map.anisotropy = 4;
        mats.push(applyCameraFade(mm));
        // Versión liviana: sin texturas, teñida con el color promedio de la textura del material
        const flat = merged.toNonIndexed();
        const tint = averageTextureColor(m).multiply(m.color || new THREE.Color(1, 1, 1));
        const col = flat.attributes.color;
        for (let i = 0; i < col.count; i++) col.setXYZ(i, (m.vertexColors ? col.getX(i) : 1) * tint.r, (m.vertexColors ? col.getY(i) : 1) * tint.g, (m.vertexColors ? col.getZ(i) : 1) * tint.b);
        const lite = clusterSimplify(flat, cell);
        flat.dispose();
        if (lite.attributes.position.count) loParts.push(lite);
      }
      const geo = mergeGeometries(parts, true);
      for (const g of parts) g.dispose();
      if (!geo) return null;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      let lo = null;
      if (loParts.length) {
        const lg0 = mergeGeometries(loParts, false);
        for (const g of loParts) g.dispose();
        const lg = mergeVertices(lg0, 1e-4);
        if (lg !== lg0) lg0.dispose();
        lg.computeBoundingSphere();
        // Una sola cara: la de adentro de la copa costaba 5–10 % del fotograma y se asomaba como triángulos oscuros. La
        // sombra sigue con las dos
        lo = { geo: lg, mat: applyCameraFade(new THREE.MeshLambertMaterial({ name: `arbol_lejano_${loName(mats)}`, vertexColors: true, side: THREE.FrontSide, shadowSide: THREE.DoubleSide })) };
      }
      return { geo, mat: mats.length === 1 ? mats[0] : mats, lo, rootR: Math.min(rootR, targetH * 0.45) };
    } catch (err) {
      console.warn('[malecon] árbol no cargó', relFile, err);
      return null;
    }
  })();
  _treeVariantCache.set(key, job);
  return job;
}

/** Especie de un árbol para su versión lejana: el comienzo del nombre del material de sus hojas (roble, mangrove, grape…). */
function loName(mats) {
  return mats.find((m) => /_leaf(let)?_mat$/.test(m.name))?.name.split('_')[0] ?? 'roble';
}

/** Copias de materiales (los del sector reciben después sus planos de recorte) con el desvanecido de follaje. */
function cloneTreeMats(mat) {
  const one = (m) => applyCameraFade(m.clone());
  return Array.isArray(mat) ? mat.map(one) : one(mat);
}

/**
 * Cambia un InstancedMesh del GLB (arbustos, taruya) por un modelo nuevo con nivel de detalle: encajado en la caja de la
 * geometría vieja (mismo ancho y fondo, apoyado en el mismo fondo), en las mismas instancias. El original se oculta.
 * @param {THREE.InstancedMesh} inst
 * @param {{ geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], lo?: any } | null} model
 * @param {TreeLodSet[]} lods
 */
function swapInstancedModel(inst, model, lods) {
  if (!model?.geo || !inst?.geometry || !inst.parent) return;
  const old = inst.geometry;
  if (!old.boundingBox) old.computeBoundingBox();
  const ob = old.boundingBox;
  const nb = model.geo.boundingBox || (model.geo.computeBoundingBox(), model.geo.boundingBox);
  const k = Math.min((ob.max.x - ob.min.x) / Math.max(0.01, nb.max.x - nb.min.x), (ob.max.z - ob.min.z) / Math.max(0.01, nb.max.z - nb.min.z));
  const fit = new THREE.Matrix4()
    .makeTranslation((ob.min.x + ob.max.x) / 2, ob.min.y - nb.min.y * k, (ob.min.z + ob.max.z) / 2)
    .multiply(new THREE.Matrix4().makeScale(k, k, k));
  const n = inst.count;
  const mats = new Float32Array(n * 16);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    inst.getMatrixAt(i, m);
    m.multiply(fit).toArray(mats, i * 16);
  }
  // (las matrices van en el marco del padre del original: el TreeLodSet se cuelga del mismo padre)
  inst.updateMatrix();
  for (let i = 0; i < n; i++) {
    m.fromArray(mats, i * 16).premultiply(inst.matrix).toArray(mats, i * 16);
  }
  const set = new TreeLodSet(
    inst.parent,
    // (la taruya flota en el río: sin mancha de tierra)
    { geo: model.geo, mat: cloneTreeMats(model.mat), rootR: /taruya/i.test(inst.name) ? 0 : model.rootR },
    model.lo ? { geo: model.lo.geo, mat: cloneTreeMats(model.lo.mat) } : null,
    mats,
    inst.name || 'GlbPlants'
  );
  set.hi.layers.mask = inst.layers.mask;
  inst.visible = false;
  lods.push(set);
}

/**
 * Asfalto gastado: manchas más claras y más oscuras (~6 m y ~1 m) y grano fino, en coordenadas del mundo (las vías del
 * modelo no traen UV en metros). Sin texturas ni llamadas de dibujo de más.
 * @param {THREE.MeshStandardMaterial} mat
 */
function wornAsphalt(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vAsphaltXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAsphaltXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vAsphaltXZ;
float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float aNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), u.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float wear = aNoise(vAsphaltXZ * 0.16) * 0.6 + aNoise(vAsphaltXZ * 1.1) * 0.4;
  float grain = aHash(floor(vAsphaltXZ * 18.0));
  diffuseColor.rgb *= 0.82 + wear * 0.32 + (grain - 0.5) * 0.08;`
      );
  };
  mat.customProgramCacheKey = () => 'malecon-asfalto-gastado';
  return mat;
}

/**
 * Material del agua del Río Magdalena y los caños (riverWater.js): ondas con la corriente, color por distancia a la orilla,
 * espuma y reflejo del cielo. Uno solo para todo el agua del mapa.
 */
function buildMagdalenaWaterMaterial() {
  const { mat, uniforms } = createRiverWaterMaterial();
  return { mat, uniforms, diffuseTex: null, bumpTex: null };
}

/** Construye geometría low-poly detallada de palmera cocotera (tronco curvo + 8 frondas arqueadas) para InstancedMesh. */
function buildCoconutPalmParts() {
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.26, 7.6, 7, 5);
  trunkGeo.translate(0, 3.8, 0);
  const pos = trunkGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / 7.6;
    pos.setX(i, pos.getX(i) + Math.sin(t * Math.PI * 0.72) * 0.62);
  }
  trunkGeo.computeVertexNormals();
  const topX = Math.sin(0.72 * Math.PI) * 0.62;

  const fronds = [];
  const frondCount = 8;
  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2;
    const plane = new THREE.PlaneGeometry(0.84, 3.5, 2, 5);
    plane.rotateX(-Math.PI / 2);
    plane.translate(0, 0, 1.75);
    const fp = plane.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const z = fp.getZ(i);
      const t = z / 3.5;
      const taper = Math.sin(Math.min(1, t) * Math.PI * 0.92);
      fp.setX(i, fp.getX(i) * (0.28 + taper * 0.92));
      fp.setY(i, Math.sin(t * Math.PI * 0.85) * 0.78 - t * t * 1.18);
    }
    plane.rotateY(ang);
    plane.translate(topX, 7.52, 0);
    plane.computeVertexNormals();
    fronds.push(plane);
  }
  const crownGeo = mergeGeometries(fronds, false);
  for (const g of fronds) g.dispose();
  return { trunkGeo, crownGeo };
}

/** Construye geometría low-poly frondosa de manglar costero (raíces + copa de 3 lóbulos) para InstancedMesh. */
function buildMangroveParts() {
  const trunkParts = [];
  const mainTrunk = new THREE.CylinderGeometry(0.18, 0.34, 2.2, 6, 1);
  mainTrunk.translate(0, 1.1, 0);
  trunkParts.push(mainTrunk);
  for (let r = 0; r < 3; r++) {
    const a = (r / 3) * Math.PI * 2 + 0.4;
    const root = new THREE.CylinderGeometry(0.06, 0.1, 1.4, 5, 1);
    root.rotateZ(0.42);
    root.rotateY(a);
    root.translate(Math.cos(a) * 0.35, 0.55, Math.sin(a) * 0.35);
    trunkParts.push(root);
  }
  const trunkGeo = mergeGeometries(trunkParts, false);
  for (const g of trunkParts) g.dispose();

  const lobes = [];
  const specs = [
    [0, 2.75, 0, 1.85, 1.25, 1.85],
    [0.95, 2.35, 0.55, 1.35, 0.95, 1.35],
    [-0.85, 2.45, -0.65, 1.4, 1.0, 1.4]
  ];
  for (const [x, y, z, sx, sy, sz] of specs) {
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    lobes.push(g);
  }
  const canopyGeo = mergeGeometries(lobes, false);
  for (const g of lobes) g.dispose();
  return { trunkGeo, canopyGeo };
}

/** Interpola el cz central de la Avenida del Río desde roadProfile. */
function interpRoadProfile(profile, cx) {
  if (!profile?.length) return 0;
  if (cx <= profile[0][0]) return profile[0][1];
  const last = profile[profile.length - 1];
  if (cx >= last[0]) return last[1];
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (cx >= a[0] && cx <= b[0]) {
      const t = (cx - a[0]) / Math.max(1e-4, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return 0;
}

/**
 * Muestrea puntos directamente sobre los triángulos de una malla de césped (en espacio mundial),
 * ponderados por área de triángulo y descartando cualquier punto fuera de Y ∈ [-0.5 .. 0.8 m] o sobre pavimento.
 */
function samplePointsOnGrassMesh(mesh, maxCount, worldHalf, roadProfile = null, isSouth = false, toSector = null, cxWindow = null) {
  const geo = mesh?.geometry;
  const posAttr = geo?.attributes?.position;
  if (!posAttr) return [];

  mesh.updateWorldMatrix(true, true);
  const wm = mesh.matrixWorld;
  const idxAttr = geo.index;
  const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount <= 0) return [];

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  /** @type {Array<{ a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, cumArea: number }>} */
  const tris = [];
  let totalArea = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
    // En el marco del sector (el mapa unido lo corre a su lugar, y el Sur lo refleja)
    va.fromBufferAttribute(posAttr, i0).applyMatrix4(wm);
    vb.fromBufferAttribute(posAttr, i1).applyMatrix4(wm);
    vc.fromBufferAttribute(posAttr, i2).applyMatrix4(wm);
    if (toSector) {
      va.applyMatrix4(toSector);
      vb.applyMatrix4(toSector);
      vc.applyMatrix4(toSector);
    }

    // Descartar cualquier triángulo fuera del plano horizontal de suelo (Y > 0.8 m o Y < -0.5 m)
    if (
      va.y > 0.8 || vb.y > 0.8 || vc.y > 0.8 ||
      va.y < -0.5 || vb.y < -0.5 || vc.y < -0.5
    ) {
      continue;
    }
    ab.subVectors(vb, va);
    ac.subVectors(vc, va);
    cross.crossVectors(ab, ac);
    const area = cross.length() * 0.5;
    if (area < 0.01) continue;
    totalArea += area;
    tris.push({ a: va.clone(), b: vb.clone(), c: vc.clone(), cumArea: totalArea });
  }

  if (!tris.length || totalArea <= 0) return [];

  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const out = [];
  const limit = worldHalf - 6;
  const pt = new THREE.Vector3();
  const attempts = maxCount * 2;
  const c72 = isSouth && roadProfile?.length ? calle72Frame(roadProfile) : null;

  for (let i = 0; i < attempts && out.length < maxCount; i++) {
    const rArea = rand() * totalArea;
    // Búsqueda binaria en tris por cumArea
    let lo = 0;
    let hi = tris.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tris[mid].cumArea < rArea) lo = mid + 1;
      else hi = mid;
    }
    const tri = tris[lo];
    let u = rand();
    let v = rand();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    pt.set(
      tri.a.x * w + tri.b.x * u + tri.c.x * v,
      tri.a.y * w + tri.b.y * u + tri.c.y * v,
      tri.a.z * w + tri.b.z * u + tri.c.z * v
    );
    // Validación estricta en espacio mundial: nunca por encima de 0.8 m ni por debajo de -0.5 m
    if (pt.y > 0.8 || pt.y < -0.5) continue;
    if (Math.abs(pt.x) > limit || Math.abs(pt.z) > limit) continue;
    if (cxWindow) {
      const wcx = (pt.x + pt.z) * Math.SQRT1_2;
      if (wcx < cxWindow[0] || wcx > cxWindow[1]) continue;
    }
      if (isSouth && roadProfile?.length) {
      const cx = (pt.x + pt.z) * Math.SQRT1_2;
      const cz = (-pt.x + pt.z) * Math.SQRT1_2;
      const rCz = interpRoadProfile(roadProfile, cx);
      // En el Sector Sur, sembrar césped SOLO en los potreros al oeste de la cerca (nunca en pavimento, río ni brazo oeste Calle 72)
      if (cz < rCz + 10.8) continue;
      // Ramal girado de la Calle 72 (calzada, andenes y esquinas) con holgura: ni una brizna sobre el pavimento
      if (c72 && isOnCalle72Arm(c72, cx, cz, 2.5)) continue;
      // Ni en los caños, ni en la zona industrial, ni en la rotonda de la Aleta del Tiburón
      if (southCanalInland(cx, cz - rCz, 2) || southIndustrialBlocked(roadProfile, cx, cz - rCz, 1)) continue;
      // (la primera salida de la Aleta se dibuja recta: maleconSouthIndustry.drawnCityExits)
      if (drawnCityExits().some((pts) => { const r = southRoadDistance(pts, cx, cz - rCz); return r.dist <= r.half + 1; })) continue;
      if (aletaDistance(roadProfile, cx, cz) <= ALETA.walkOuterR + 1) continue;
    }
    out.push([pt.x, pt.y, pt.z]);
  }
  return out;
}

export const maleconWorldMethods = {
  /**
   * Carga y ensambla ÚNICAMENTE el sector seleccionado del Gran Malecón del Río
   * ('malecon_sur', 'malecon_central' o 'malecon_norte') dentro de `structuresGroup`.
   */
  async buildMaleconWorld(map, buildToken = undefined) {
    const top = map.maleconData;
    if (!top) return;
    // Un sector, o los 3 del Gran Malecón unido (shared/map/maleconUnified.js): cada uno en su marco, corrido a su
    // lugar y recortado a su ventana de cx
    const segments = top.unified
      ? top.segments
      : [{ key: top.sectorKey, data: top, offset: [0, 0], shift: [0, 0], window: null }];
    if (segments.some((sg) => !sg.data?.transform)) return;

    // 1. Cargar los GLB ANTES de tocar la escena para evitar race conditions si el usuario cambia de mapa en vuelo
    loadStage('inicio');
    const gltfs = await Promise.all(segments.map((sg) => loadSectorGltf(sg.data.transform.file)));
    loadStage('modelos de los sectores');
    if (gltfs.some((g) => !g?.scene)) return;
    if (buildToken !== undefined && this._buildToken !== buildToken) return;

    // 2. Garantizar exclusividad absoluta: limpiar cualquier resto previo antes de montar este único sector
    this.clearGroup(this.terrainGroup);
    this.clearGroup(this.structuresGroup);
    this.clearGroup(this.foliageGroup);
    this.groundCover?.disable?.();
    if (this.horizonLandscape) {
      this.scene.remove(this.horizonLandscape);
      this.horizonLandscape.geometry?.dispose?.();
      this.horizonLandscape.material?.dispose?.();
      this.horizonLandscape = null;
    }

    this.maleconState = {
      ready: false,
      mapId: map.mapId,
      sectorKey: top.sectorKey,
      treeInstancesBySector: {},
      root: new THREE.Group(),
      destructibleNodes: new Map(), // id -> Object3D
      riverMaterials: [], // { map: THREE.Texture, scroll: [u, v] }
      riverWater: null, // uniformes del agua (riverWater.js), compartidos por los sectores
      emissiveTargets: [],
      nightLightAnchors: [],
      treeInstances: { palmTrunks: null, palmCrowns: null, mangroveVariants: [] },
      fallingTrees: [],
      // Árboles con nivel de detalle (treeLod.js): se reparten cerca/lejos en cada updateMalecon
      treeLods: [],
      grazingCows: [],
      ferris: null,
      carousel: null,
      attractionClockSec: 0,
      cabinDoorsOpen: new Array(map.attractions?.ferris?.cabins?.length || 24).fill(false),
      timeOfDay: this.timeOfDay || 'day'
    };
    this.maleconState.root.name = `GranMalecon_${top.sectorKey}`;
    this.structuresGroup.add(this.maleconState.root);

    for (let i = 0; i < segments.length; i++) {
      await this.buildMaleconSector(segments[i], gltfs[i], buildToken, i === 0);
      loadStage(`sector ${segments[i].key}`);
      if (buildToken !== undefined && this._buildToken !== buildToken) return;
    }

    // Mapa unido: el skatepark, la estatua de Shakira, las canchas y los juegos del Central se mudan a la plaza de la
    // Zona Sur (las mismas piezas del GLB, corridas a su lugar sin reflejar: los letreros se leen bien)
    if (top.unified) await this.moveCentralPlazaPieces(segments);
    loadStage('piezas de la plaza');
    if (buildToken !== undefined && this._buildToken !== buildToken) return;

    // Mapa unido: el horizonte a lo largo de todo el malecón (edificios lejanos de tamaño creíble, taruya, nubes) y campo
    // alrededor del mapa (del lado ciudad y en la orilla de enfrente), para que desde el avión no se vea el rectángulo
    if (top.unified) this.buildUnifiedSurroundings(top);
    loadStage('horizonte y alrededores');
    // Mapa unido: el borde (monte tupido, campo afuera, ciudad baja a lo lejos y choques donde se cortan las vías)
    if (top.unified && top.boundary) {
      const meshyTrees = await Promise.all(TREE_GLB_FILES.map((f) => loadTreeVariant(f, GROVE_TREE_H)));
      if (buildToken !== undefined && this._buildToken !== buildToken) return;
      const shrubTree = await loadTreeVariant(TREE_MODELS.arbusto, 2);
      // Suelo duro del modelo (vías, patios, techos, losas): ahí no crece monte
      const hard = [];
      this.maleconState.root.updateMatrixWorld(true);
      this.maleconState.root.traverse((o) => {
        if (o.isMesh && !o.isInstancedMesh && /road|roof|gravel|parking|asphalt|yard|loading|slab|warehouse|building|plaza|paving|paver/i.test(`${o.name} ${o.parent?.name || ''}`)) hard.push(o);
      });
      const rc = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      const from = new THREE.Vector3();
      // (primero la caja de cada malla en el mundo: el rayo solo contra las que cubren el punto)
      const boxes = hard.map((o) => new THREE.Box3().setFromObject(o));
      const cand = [];
      const hardGroundAt = (x, z) => {
        cand.length = 0;
        for (let i = 0; i < hard.length; i++) {
          const b = boxes[i];
          if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) cand.push(hard[i]);
        }
        if (!cand.length) return false;
        rc.set(from.set(x, 40, z), down);
        rc.far = 45;
        return rc.intersectObjects(cand, false).length > 0;
      };
      loadStage('árboles del borde (modelos)');
      // Horizonte en imagen (monte costero y la ciudad, maleconPanorama.js) en lugar del monte y la ciudad en 3D de afuera
      this.maleconState.panorama = buildMaleconPanorama(this.maleconState.root, top.boundary, { waterY: top.waterY });
      await buildMaleconBoundary(this.maleconState.root, top.boundary, { panorama: true, groundMat: this.maleconState.groundMat, meshyTrees, shrubTree, lods: this.maleconState.treeLods, hardGroundAt });
      loadStage('monte del borde');
      if (buildToken !== undefined && this._buildToken !== buildToken) return;
    }

    // Mapa unido: los tramos de vía que faltan entre un sector y el siguiente
    if (top.unified) {
      const linkMat = new THREE.MeshStandardMaterial({ color: '#43464b', roughness: 0.9, metalness: 0.03 });
      linkMat.userData.asphalt = true;
      for (const link of UNIFIED_ROAD_LINKS) {
        const corner = (cx, cz) => [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
        // Cinta a lo largo de la polilínea (corredor del mapa unido)
        const P = link.points;
        const pos = [];
        const idx = [];
        P.forEach((p, i) => {
          const a = P[Math.max(0, i - 1)];
          const b = P[Math.min(P.length - 1, i + 1)];
          const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const nx = -(b[1] - a[1]) / tl;
          const ny = (b[0] - a[0]) / tl;
          for (const sd of [-1, 1]) {
            const [x, z] = corner(p[0] + (nx * sd * link.width) / 2, p[1] + (ny * sd * link.width) / 2);
            pos.push(x, link.y, z);
          }
          if (i > 0) {
            const k = (i - 1) * 2;
            idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
          }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        if (geo.attributes.normal.getY(0) < 0) {
          for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
          geo.setIndex(idx);
        }
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, linkMat);
        mesh.name = 'MaleconRoadLink';
        mesh.receiveShadow = true;
        this.maleconState.root.add(mesh);
      }
    }

    loadStage('vías de unión');
    // Racimos de uva de playa de los árboles con fruta (fruitTrees.js): se comen con la tecla de interactuar
    this.maleconState.fruits?.dispose();
    this.maleconState.fruits = createFruitTrees(this.maleconState.root, this.mapData);
    // Calzadas sin pixelado: filtro anisotrópico máximo y grano fino de asfalto (asphaltDetail.js)
    upgradeRoadMaterials(this.maleconState.root, this.renderer?.capabilities?.getMaxAnisotropy?.() || 16);
    this.maleconState.root.updateMatrixWorld(true);
    // Materiales realistas (realMalecon.js): van apagados hasta que los encienda REAL
    applyRealMalecon([this.maleconState.root, this.foliageGroup], averageTextureColor);
    const lawn = buildLawnField(this.lawnRenderer, this.maleconState.root, top.boundary);
    if (lawn) this.groundCover?.useLawn(this.mapData, map.seed, lawn);
    loadStage('frutas y calzadas');
    // Recorte por instancia de la vegetación y los props instanciados (maleconCulling.js)
    this.setupMaleconCulling?.();
    this.maleconState.ready = true;
    if (!this.skyBodies) this.initSkyBodies?.();
    if (typeof this.applyCloudiness === 'function') {
      this.applyCloudiness(this.cloudiness || 'auto', map.seed);
    } else {
      this.applyTimeOfDay(this.timeOfDay || 'day');
    }
  },

  /** Horizonte y campo alrededor del Gran Malecón unido (marco del mapa unido). */
  buildUnifiedSurroundings(top) {
    const root = this.maleconState.root;
    const rot = top.corridorRotY || -Math.PI / 4;
    buildBarranquillaBackdrop(root, { corridorRotY: rot, waterY: top.waterY, roadProfile: [[-4000, -25], [4000, -25]] }, {
      taruyaSpan: [-680, -120],
      towerSpan: [-760, 900],
      towerCz: 620,
      // el mapa unido es largo: las nubes, más allá de sus extremos (no encima del malecón)
      cloudRadius: 860,
      skipTowers: true
    });
    // El río sigue más allá de los dos extremos (afuera de las paredes invisibles): el agua no se corta en línea recta
    const bd = this.mapData?.maleconData?.boundary;
    if (bd && this.maleconState.riverWater) {
      const { mat: outerWater, uniforms } = createRiverWaterMaterial();
      Object.assign(uniforms, this.maleconState.riverWater);
      for (const [a, b, cz] of [[bd.cx0 - 1400, bd.cx0, bd.riverCz[0]], [bd.cx1, bd.cx1 + 1400, bd.riverCz[1]]]) {
        const g = new THREE.PlaneGeometry(b - a, cz + 465);
        g.rotateX(-Math.PI / 2);
        const mid = [(a + b) / 2, (cz - 465) / 2];
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 4).setPosition((mid[0] - mid[1]) * Math.SQRT1_2, (top.waterY ?? -1.38) - 0.004, (mid[0] + mid[1]) * Math.SQRT1_2));
        const m = new THREE.Mesh(g, outerWater);
        m.name = 'MaleconOuterRiver';
        m.matrixAutoUpdate = false;
        root.add(m);
      }
    }
    // El mismo pasto del suelo del sur (copia sin los planos de recorte del sector)
    let mat;
    if (this.maleconState.groundMat) {
      mat = this.maleconState.groundMat.clone();
      mat.clippingPlanes = null;
    } else {
      mat = new THREE.MeshStandardMaterial({ color: '#5f7d3c', roughness: 0.95 });
    }
    // Rectángulos del corredor (cx de punta a punta, cz desde/hasta, altura) bajo el suelo de los sectores; UV en metros
    // / 6. El del lado ciudad va bajo el nivel del agua: solo asoma donde no hay suelo ni agua de los sectores (los
    // caños tierra adentro siguen viéndose)
    for (const [cz0, cz1, y] of [[130, 2600, (top.waterY ?? -1.38) - 0.6], [-2600, -500, -0.06]]) {
      const L = 6400;
      const D = cz1 - cz0;
      const g = new THREE.PlaneGeometry(L, D, 1, 1);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Matrix4().makeRotationY(rot).setPosition((0 - (cz0 + cz1) / 2) * Math.SQRT1_2, y, (0 + (cz0 + cz1) / 2) * Math.SQRT1_2);
      g.applyMatrix4(m);
      const pos = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 6, pos.getZ(i) / 6);
      const field = new THREE.Mesh(g, mat);
      field.name = 'MaleconCountryside';
      field.receiveShadow = true;
      field.matrixAutoUpdate = false;
      field.updateMatrix();
      root.add(field);
    }
  },

  /** Trae del Sector Central las piezas que se mudaron a la plaza de la Zona Sur (SOUTH_PLAZA.moved). */
  async moveCentralPlazaPieces(segments) {
    const root = this.maleconState.root;
    const central = root.getObjectByName('MaleconSector_central');
    const south = root.getObjectByName('MaleconSector_south');
    const southSeg = segments.find((sg) => sg.key === 'south');
    if (!central || !south || !southSeg) return;
    central.updateMatrixWorld(true);
    south.updateMatrixWorld(true);
    const profile = southSeg.data.roadProfile;
    const cloneMat = (m) => {
      const c = m.clone();
      c.clippingPlanes = null;
      c.needsUpdate = true;
      return c;
    };
    // Skatepark nuevo (carpeta «skate_pista»): si carga, ocupa el lugar del que traía el Central
    let skateGltf = null;
    try {
      skateGltf = await loadSectorGltf(SKATEPARK_GLB);
    } catch {
      skateGltf = null;
    }
    for (const piece of SOUTH_PLAZA.moved) {
      const [fx, fz] = corridorToWorldXZ(piece.from[0], piece.from[1]);
      const src = new THREE.Vector3(fx, 0, fz).applyMatrix4(central.matrixWorld);
      const [tx, tz] = corridorToWorldXZ(piece.to[0], sampleRoadProfileCz(profile, piece.to[0]) + piece.to[1]);
      const dst = new THREE.Vector3(tx, 0, tz).applyMatrix4(south.matrixWorld);
      if (piece.id === 'skatepark' && skateGltf?.scene) {
        for (const name of piece.nodes) {
          const node = central.getObjectByName(name);
          if (node) node.visible = false;
        }
        const park = skateGltf.scene.clone(true);
        park.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = true;
        });
        // Su lado largo (x del modelo) a lo largo del corredor, a ras del adoquín de la plaza
        const holder = new THREE.Group();
        holder.name = 'SkateparkMaleconNuevo';
        holder.position.set(dst.x, 0.31, dst.z);
        holder.rotation.y = -Math.PI / 4;
        holder.add(park);
        root.add(holder);
        continue;
      }
      const move = new THREE.Matrix4().makeTranslation(dst.x - src.x, -0.1, dst.z - src.z);
      for (const name of piece.nodes) {
        const node = central.getObjectByName(name);
        if (!node) continue;
        node.updateWorldMatrix(true, true);
        const copy = node.clone(true);
        copy.traverse((o) => {
          if (o.isMesh && o.material) o.material = Array.isArray(o.material) ? o.material.map(cloneMat) : cloneMat(o.material);
        });
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(node.matrixWorld).premultiply(move);
        copy.visible = true;
        copy.name = `${name}_plaza_sur`;
        root.add(copy);
        node.visible = false;
      }
    }
    // El hueco del skatepark en el paseo del Central se tapa con adoquín
    const sk = SOUTH_PLAZA.moved.find((p) => p.id === 'skatepark');
    if (sk) {
      const fillGeo = new THREE.PlaneGeometry(sk.half[0] * 2, sk.half[1] * 2);
      // Misma escala de adoquín que el paseo (u 0.34 por metro, v cada 3.2 m)
      const fuv = fillGeo.attributes.uv;
      for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getY(i) * sk.half[1] * 2 * 0.34, (fuv.getX(i) * sk.half[0] * 2) / 3.2);
      const fill = new THREE.Mesh(fillGeo, buildBicolorAdoquinMaterial());
      fill.rotation.set(-Math.PI / 2, 0, -Math.PI / 4); // su largo a lo largo del corredor
      const [fx, fz] = corridorToWorldXZ(sk.from[0], sk.from[1]);
      fill.position.set(fx, 0.31, fz);
      fill.receiveShadow = true;
      central.add(fill);
    }
    root.updateMatrixWorld(true);
  },

  /**
   * Arma un sector del Gran Malecón dentro de su grupo (corrido por seg.offset) y, en el mapa unido, lo recorta a su
   * ventana de cx con planos de recorte (los GLB y la avenida propia del Sur pasan de largo de la unión).
   * @param {{ key: string, data: any, offset: number[], shift: number[], window: number[] | null }} seg
   */
  async buildMaleconSector(seg, gltf, buildToken, isFirst) {
    const data = seg.data;
    const tf = data.transform;
    const segRoot = new THREE.Group();
    segRoot.name = `MaleconSector_${data.sectorKey}`;
    this.maleconState.root.add(segRoot);
    const foliageRoot = new THREE.Group();
    foliageRoot.name = `MaleconFoliage_${data.sectorKey}`;
    this.foliageGroup.add(foliageRoot);
    // Corrido a su lugar del mapa unido; el Sur además reflejado a lo largo de la avenida (Three invierte el sentido de
    // las caras solo, por el determinante negativo)
    for (const g of [segRoot, foliageRoot]) {
      if (seg.matrix) {
        g.matrixAutoUpdate = false;
        g.matrix.set(...seg.matrix);
      } else {
        g.position.set(seg.offset[0], 0, seg.offset[1]);
      }
    }
    segRoot.updateMatrixWorld(true);
    foliageRoot.updateMatrixWorld(true);

    const castShadows = !this.qualityPreset?.lowDetail;
    const seenMaterials = new Set();
    const adoquinMat = buildBicolorAdoquinMaterial();
    const terracottaCycleMat = buildTerracottaCycleTrackMaterial();
    const roadAsphaltMat = wornAsphalt(new THREE.MeshStandardMaterial({ color: '#555a60', roughness: 0.88, metalness: 0.04 }));
    const yellowLineMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.5, metalness: 0.08 });
    const whiteLineMat = new THREE.MeshStandardMaterial({ color: '#f4f6f9', roughness: 0.55, metalness: 0.05 });
    const magdalenaWater = buildMagdalenaWaterMaterial();
    if (!this.maleconState.riverWater) {
      this.maleconState.riverWater = magdalenaWater.uniforms;
      // Distancia a la orilla y corriente de cada punto del agua (por partes, después de cargar)
      const md = this.mapData;
      const bd = md?.maleconData?.boundary;
      if (md && bd) {
        const extent = { cx0: bd.cx0, cx1: bd.cx1, cz0: -480, cz1: (bd.czCity ?? 340) + 60 };
        const uniforms = magdalenaWater.uniforms;
        buildShoreField(md, uniforms, extent, () => this.maleconState?.riverWater === uniforms).catch((err) => console.warn('[malecon] orilla del agua:', err));
      }
    } else {
      // Todos los sectores comparten el mismo tiempo y la misma textura de orilla
      Object.assign(magdalenaWater.uniforms, this.maleconState.riverWater);
    }
    if (magdalenaWater.diffuseTex) {
      this.maleconState.riverMaterials.push({ map: magdalenaWater.diffuseTex, scroll: [-0.042, -0.042] });
    }
    if (magdalenaWater.bumpTex) {
      this.maleconState.riverMaterials.push({ map: magdalenaWater.bumpTex, scroll: [-0.056, -0.038] });
    }

    const sectorRoot = gltf.scene.clone(true);
    sectorRoot.name = `malecon_sector_${data.sectorKey}`;
    // Aplicar escala (2.6 en Sur, 1 en Central/Norte) y rotación únicamente al contenedor raíz
    sectorRoot.position.set(tf.pos[0], tf.pos[1], tf.pos[2]);
    sectorRoot.rotation.set(0, tf.rotY, 0);
    sectorRoot.scale.setScalar(tf.scale);
    openMaleconEntrances(sectorRoot, data.sectorKey); // puerta del pabellón y portón de la cancha
    // Mapa unido, Norte: la urbanización del lado ciudad se corre tierra adentro (lo mismo hace el servidor con sus
    // colisiones); junto a la avenida queda una franja de árboles con la malla
    if (seg.urbanShift) {
      sectorRoot.updateMatrixWorld(true);
      const urban = sectorRoot.getObjectByName('West-side_urban_and_industrial_ground_detail');
      if (urban) {
        const wp = urban.getWorldPosition(new THREE.Vector3());
        wp.x += -seg.urbanShift * Math.SQRT1_2;
        wp.z += seg.urbanShift * Math.SQRT1_2;
        urban.position.copy(urban.parent.worldToLocal(wp));
        urban.updateMatrixWorld(true);
      }
    }

    const dynamicNodes = new Set();
    /** @type {THREE.Mesh | null} */
    let grassTargetMesh = null;
    const grassMeshName = data.grassMeshName || '';

    sectorRoot.traverse((obj) => {
      const name = obj.name || '';
      const cleanName = name.replace(/_/g, ' ');
      const parentCleanName = (obj.parent?.name || '').replace(/_/g, ' ');
      const ud = obj.userData || {};

      // 1. Indexar nodos destructibles SIN ocultar ni reemplazar jamás sus mallas visuales
      if (ud.destructible === true) {
        const id = `${data.sectorKey}:${name}`;
        this.maleconState.destructibleNodes.set(id, obj);
        // El puente viejo del GLB sur no cruzaba ningún caño: lo reemplazan los puentes de la Campiña y el batiente
        // y las bodegas viejas junto a la Aleta (ahí ahora pasa el caño del levadizo y hay bosque)
        obj.visible = !(data.sectorKey === 'south' && /bridge_campina|warehouse/i.test(name)) && !(seg?.urbanShift && isNorthModelBuilding(data.sectorKey, name));
      }

      // 2. Cuerpos de agua activos (Río Magdalena, caño La Campiña, arroyo y laguna): material PBR doubleSided animado
      if ((WATER_BODY_RE.test(name) || WATER_BODY_RE.test(cleanName)) && obj.isMesh) {
        obj.material = magdalenaWater.mat;
        obj.receiveShadow = true;
        obj.castShadow = false;
        // UV en metros (una baldosa de agua cada ~6 m) igual en los 3 sectores: las del GLB del Central y el Norte
        // repetían la textura ~10 veces por metro y el río se veía negro al lado del Sur
        const pos = obj.geometry?.attributes?.position;
        if (pos) {
          obj.updateWorldMatrix(true, false);
          const geo = obj.geometry.clone();
          const v = new THREE.Vector3();
          const uv = new Float32Array(pos.count * 2);
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
            uv[i * 2] = v.x / (22 * 6);
            uv[i * 2 + 1] = v.z / (22 * 6);
          }
          geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
          obj.geometry = geo;
        }
      }

      // 2a. Mapa unido: el asfalto de la avenida del Norte sigue la textura del Central (sus UV van en metros del marco de
      // cada sector: u = cx, v = -cz), así la unión Central–Norte (cx unido ≈ -426) no deja una línea cruzando la calzada.
      // Solo corre la fase de la textura; el resto de la avenida se ve igual
      if (obj.isMesh && seg.window && data.sectorKey === 'north' && /^Four-lane avenue asphalt$/i.test(cleanName) && obj.geometry?.attributes?.uv) {
        const central = UNIFIED_SEGMENTS.find((s) => s.key === 'central');
        const du = seg.shift[0] - central.shift[0];
        const dv = seg.shift[1] - central.shift[1];
        const geo = obj.geometry.clone();
        const uvA = geo.attributes.uv;
        for (let i = 0; i < uvA.count; i++) uvA.setXY(i, uvA.getX(i) + du, uvA.getY(i) - dv);
        uvA.needsUpdate = true;
        obj.geometry = geo;
      }

      // 2b. Demarcación nítida de 4 carriles, ciclorruta terracota continua y limpieza de mallas viejas invasoras en Sur
      // Nota crítica: GLTFLoader convierte espacios a guiones bajos ('_'), por lo que evaluamos cleanName y parentCleanName
      let hideLegacySouthMesh = false;
      // Los brillos del agua del GLB Sur son líneas (no mallas) y quedaban sobre el pasto de las orillas nuevas
      if (data.sectorKey === 'south' && /Subtle water surface ripples/i.test(cleanName)) obj.visible = false;
      if (obj.isMesh && data.sectorKey === 'south') {
        if (
          /Southern entrance roundabout/i.test(parentCleanName) ||
          // La avenida del GLB se reemplaza por la propia (maleconSouthFeatures.js): hay que cortarla sobre los caños y
          // bajo el tablero del batiente
          /Avenida del Rio four-lane asphalt|Avenida del Rio shoulders|Double yellow center line|Dashed lane markings|Road edge line/i.test(cleanName) ||
          // El arroyo, la salida del caño y la laguna del GLB quedaban sueltos dentro del río (los caños de verdad ahora
          // cruzan bajo la avenida)
          // Tampoco su lámina del río, que no llegaba a todas partes: la pone completa maleconSouthFeatures.js
          /Winding river creek|Cano La Campina channel outlet|Wetland lagoon|river water surface|Subtle water surface ripples/i.test(cleanName) ||
          // Patio viejo de bodegas (vías, parqueaderos, rayas, grava y muros perimetrales)
          /West-side urban and industrial ground detail|Gravel yards|Secondary access roads|White painted parking bay|Yellow painted loading bay|Concrete perimeter walls|Warehouse walls|Warehouse roof/i.test(cleanName) ||
          /Main paved promenade start|Dedicated terracotta two-way cycle track|Ciclorruta continuous|Ciclorruta two-way|Floating taruya|Low wetland ground cover|Mangrove shoreline|Creek banks|Northern channel banks|Dry coastal ground|Southern terrain|Existing industrial ground|Dark-gray steel|Closely spaced vertical railing|Modular red truss|Y-shaped silver streetlight|Streetlight fixtures|Roundabout outer curb|Roundabout asphalt|Roundabout inner curb|Roundabout planting|Roundabout lane markings|Roundabout shrubs|Roundabout monument/i.test(
            cleanName
          )
        ) {
          // Ocultar mallas sueltas antiguas del GLB Sur y toda la rotonda elevada vieja (reemplazada por la glorieta plana de Barranquilla)
          obj.visible = false;
          hideLegacySouthMesh = true;
        } else if (/Avenida del Rio four-lane asphalt|Avenida del Rio shoulders/i.test(cleanName)) {
          obj.material = roadAsphaltMat;
          obj.receiveShadow = true;
        } else if (/Double yellow center line/i.test(cleanName)) {
          obj.material = yellowLineMat;
        } else if (/Dashed lane markings|Road edge line/i.test(cleanName)) {
          obj.material = whiteLineMat;
        }
        // Recortar las líneas viales longitudinales antiguas SOLO dentro del área de la intersección Calle 72 (cX ∈ [92..170])
        if (/Double yellow center line|Dashed lane markings|Road edge line/i.test(cleanName) && obj.geometry?.attributes?.position) {
          obj.updateWorldMatrix(true, true);
          const lGeo = obj.geometry.clone();
          const invL = obj.matrixWorld.clone().invert();
          const pA = lGeo.attributes.position;
          const vL = new THREE.Vector3();
          for (let vi = 0; vi < pA.count; vi++) {
            vL.fromBufferAttribute(pA, vi).applyMatrix4(obj.matrixWorld);
            const cx = (vL.x + vL.z) * Math.SQRT1_2;
            if (cx >= 93 && cx <= 169) {
              vL.y = -0.6;
              vL.applyMatrix4(invL);
              pA.setXYZ(vi, vL.x, vL.y, vL.z);
            }
          }
          pA.needsUpdate = true;
          obj.geometry = lGeo;
        }
      } else if (obj.isMesh && /Adoquin interlocking|riverwalk/i.test(cleanName)) {
        obj.material = adoquinMat;
        obj.receiveShadow = true;
      } else if (obj.isMesh && /Dedicated two-way terracotta CICLORRUTA/i.test(cleanName)) {
        obj.material = terracottaCycleMat;
        obj.receiveShadow = true;
      }

      // 3. Localizar la malla exacta de césped de este sector para muestrear el pasto directamente sobre sus triángulos
      if (obj.isMesh && grassMeshName && (name === grassMeshName || cleanName === grassMeshName)) {
        grassTargetMesh = obj;
      }

      // 4. Atracción Luna del Río (Sector Norte)
      if (name === 'ferris_wheel_rotating_assembly') {
        dynamicNodes.add(obj);
        const cabins = [];
        for (const child of obj.children) {
          if (/^ferris_cabin_\d+$/i.test(child.name)) {
            dynamicNodes.add(child);
            let doorLeft = null;
            let doorRight = null;
            child.traverse((sub) => {
              // (three numera los nombres repetidos: cabin_door_left_1... con el nombre exacto solo abría la primera cabina)
              if (/^cabin_door_left/i.test(sub.name)) {
                doorLeft = sub;
                dynamicNodes.add(sub);
              } else if (/^cabin_door_right/i.test(sub.name)) {
                doorRight = sub;
                dynamicNodes.add(sub);
              }
            });
            const idx = child.userData?.cabinIndex || Number(child.name.replace(/\D+/g, '')) || cabins.length + 1;
            cabins.push({ index: idx, node: child, doorLeft, doorRight, curDoorRad: 0 });
          }
        }
        cabins.sort((a, b) => a.index - b.index);
        this.maleconState.ferris = { assembly: obj, cabins };
      }

      // 5. Atracción Carrusel Veneciano (Sector Norte)
      if (name === 'carousel_rotating_assembly') {
        dynamicNodes.add(obj);
        this.maleconState.carousel = { assembly: obj };
      }

      // 6. Desactivar luces puntuales incrustadas del GLB (se manejan por el pool addLightAnchor para 30+ FPS)
      if (obj.isLight) {
        obj.intensity = 0;
        obj.visible = false;
      }

      // 7. Configurar sombras, blindar InstancedMesh (EXT_mesh_gpu_instancing) y registrar emisivos de Noche
      if (obj.isMesh) {
        if (hideLegacySouthMesh) return;
        obj.visible = true;
        if (obj.isInstancedMesh) {
          // Crítico para Luna del Río (soportes A, radios), Caimán del Río (columnas, esculturas) y barandas:
          // nunca permitir frustum culling prematuro en mallas instanciadas del GLB
          obj.computeBoundingSphere?.();
          obj.frustumCulled = false;
        }
        const isGroundOrWater = /river_water|terrain|ground|asphalt|paver|subgrade|marking|line|inlay|lawn/i.test(name);
        obj.castShadow = castShadows && !isGroundOrWater && !obj.isInstancedMesh;
        obj.receiveShadow = true;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const isLampNode = /Streetlight fixtures|Streetlight heads|Light heads|Canopy light bulbs|Caiman uplight heads|Emissive RGB LED/i.test(name);
        const isWindowNode = /glass front|window|Pabellon|restaurant/i.test(name);

        for (const m of mats) {
          if (!m || seenMaterials.has(m)) continue;
          seenMaterials.add(m);
          const nightEm = typeof m.userData?.nightEmissiveIntensity === 'number' ? m.userData.nightEmissiveIntensity : 0;
          if (nightEm > 0 || isLampNode) {
            const targetInt = nightEm > 0 ? nightEm : 2.0;
            const emColor = m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b > 0.05)
              ? m.emissive.clone()
              : new THREE.Color('#ffcb77');
            this.maleconState.emissiveTargets.push({
              mat: m,
              nightIntensity: targetInt,
              nightColor: emColor,
              dayIntensity: 0,
              dayColor: new THREE.Color(0x000000)
            });
          } else if (isWindowNode && (m.transparent || (m.opacity !== undefined && m.opacity < 0.85))) {
            this.maleconState.emissiveTargets.push({
              mat: m,
              nightIntensity: 1.15,
              nightColor: new THREE.Color('#ffb86b'),
              dayIntensity: 0,
              dayColor: new THREE.Color(0x000000)
            });
          }
        }
      }
    });

    // Verificar alturas mundiales: nivelar river_water_surface a Y = -1.38 m y asegurar planos de césped a nivel de suelo
    sectorRoot.updateMatrixWorld(true);
    const tmpBox = new THREE.Box3();
    sectorRoot.traverse((obj) => {
      if (!obj.isMesh || obj.isInstancedMesh || !obj.visible) return;
      const name = obj.name || '';
      const cleanName = name.replace(/_/g, ' ');
      tmpBox.setFromObject(obj);
      if (tmpBox.isEmpty()) return;

      if (WATER_BODY_RE.test(name) || WATER_BODY_RE.test(cleanName)) {
        const deltaWaterY = data.waterY - tmpBox.min.y;
        if (Math.abs(deltaWaterY) > 0.01) {
          obj.position.y += deltaWaterY / tf.scale;
          obj.updateWorldMatrix(true, true);
        }
        return;
      }

      if (/Grass and earth terrain|Modular grass terrain|Inland terrain|Southern terrain/i.test(cleanName)) {
        // Garantizar que el plano de césped esté horizontal a nivel de suelo (Y <= 0.15 m), nunca en el cielo
        if (tmpBox.max.y > 0.35 || tmpBox.min.y > 0.35) {
          const targetWorldY = data.sectorKey === 'south' ? 0.04 : 0.1;
          obj.position.y += (targetWorldY - tmpBox.max.y) / tf.scale;
          obj.updateWorldMatrix(true, true);
        }
        return;
      }

      // Ocultar cualquier malla verdosa o de terreno/pasto que haya quedado flotando por encima de Y > 25 m
      const isFerrisPart = /ferris|cabin|wheel|rim|strut/i.test(name);
      if (!isFerrisPart && tmpBox.min.y > 25) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const hasGreenMat = mats.some((m) => m?.color && m.color.g > m.color.r * 1.15 && m.color.g > m.color.b * 1.15);
        if (hasGreenMat || /grass|terrain|pasto|ground|lawn|foliage/i.test(name)) {
          obj.visible = false;
        }
      }
    });

    // En el Sector Sur, recortar/hundir debajo del lecho del río los vértices de Grass and earth terrain que se extendían
    // hacia el lado Este (cz < roadCenterCz - 14.8) y tapaban el agua del Río Magdalena
    if (data.sectorKey === 'south' && grassTargetMesh?.geometry?.attributes?.position) {
      grassTargetMesh.updateWorldMatrix(true, true);
      const gGeo = grassTargetMesh.geometry.clone();
      // Suelo de los lotes recortado por los caños (shared/map/maleconSouthLayout.js)
      if (data.roadProfile?.length) {
        gGeo.dispose();
        grassTargetMesh.visible = false;
        const terrainMat = Array.isArray(grassTargetMesh.material) ? grassTargetMesh.material[0] : grassTargetMesh.material;
        this.maleconState.groundMat = terrainMat;
        const cleanGround = buildSouthGround(data.roadProfile, terrainMat);
        segRoot.add(cleanGround);
        grassTargetMesh = cleanGround;
      } else if (gGeo.attributes.position.count < 64) {
        gGeo.dispose();
        const segPlane = new THREE.PlaneGeometry(760, 760, 76, 76);
        segPlane.rotateX(-Math.PI / 2);
        // Convertir desde mundo de vuelta al espacio local de grassTargetMesh tras construirlo directo en sectorRoot
        grassTargetMesh.visible = false;
        const customTerrainMat = Array.isArray(grassTargetMesh.material)
          ? grassTargetMesh.material[0]
          : grassTargetMesh.material;
        const pAttr = segPlane.attributes.position;
        for (let i = 0; i < pAttr.count; i++) {
          const wx = pAttr.getX(i);
          const wz = pAttr.getZ(i);
          const cx = (wx + wz) * Math.SQRT1_2;
          const cz = (-wx + wz) * Math.SQRT1_2;
          const rCz = interpRoadProfile(data.roadProfile, cx);
          // Lado Este (bajo la calzada, paseo peatonal y Río Magdalena): bajar a -3.6 m para que ningún diente verde asome al agua
          pAttr.setY(i, cz < rCz - 6.0 ? -3.6 : 0.06);
        }
        segPlane.computeVertexNormals();
        const cleanGround = new THREE.Mesh(segPlane, customTerrainMat);
        cleanGround.name = 'SouthCleanPastureTerrain';
        cleanGround.receiveShadow = true;
        cleanGround.matrixAutoUpdate = false;
        cleanGround.updateMatrix();
        segRoot.add(cleanGround);
        grassTargetMesh = cleanGround;
      } else {
        const invMat = grassTargetMesh.matrixWorld.clone().invert();
        const pAttr = gGeo.attributes.position;
        const vW = new THREE.Vector3();
        for (let i = 0; i < pAttr.count; i++) {
          vW.fromBufferAttribute(pAttr, i).applyMatrix4(grassTargetMesh.matrixWorld);
          const cx = (vW.x + vW.z) * Math.SQRT1_2;
          const cz = (-vW.x + vW.z) * Math.SQRT1_2;
          if (cz < interpRoadProfile(data.roadProfile, cx) - 6.0) {
            vW.y = -3.6;
            vW.applyMatrix4(invMat);
            pAttr.setXYZ(i, vW.x, vW.y, vW.z);
          }
        }
        pAttr.needsUpdate = true;
        gGeo.computeVertexNormals();
        grassTargetMesh.geometry = gGeo;
      }
    }

    // Luna del Río: cabinas más altas, para que cualquier personaje quepa de pie (antes de congelar las matrices)
    if (this.maleconState.ferris && !this.maleconState.ferris.tallCabins) {
      this.maleconState.ferris.tallCabins = true;
      for (const c of this.maleconState.ferris.cabins) enlargeFerrisCabin(c.node);
      // Toda la rueda más alta (ferrisRide.js FERRIS_LIFT): abajo, las cabinas pasan por encima de la losa y no a través.
      // Los soportes y el eje se estiran desde el suelo lo mismo
      const wheel = this.maleconState.ferris.assembly;
      const supports = wheel.parent?.children.find((k) => /supports_and_hub/i.test(k.name));
      if (supports) supports.scale.y *= (wheel.position.y + FERRIS_LIFT) / wheel.position.y;
      wheel.position.y += FERRIS_LIFT;
    }

    // Congelar matrices de nodos estáticos para blindar 30+ FPS
    sectorRoot.updateMatrixWorld(true);
    sectorRoot.traverse((obj) => {
      if (!dynamicNodes.has(obj)) {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      }
    });

    segRoot.add(sectorRoot);

    // Horizonte costero plano de Barranquilla: lámina del Magdalena (1 m bajo el agua de verdad:
    // más cerca, desde el avión las dos se turnaban y el río parpadeaba) + lecho subacuático (evita cámara blanca)
    // (una sola vez, con el primer sector)
    if (isFirst) {
    // Discos grandes (no cuadrados): sus bordes caen en la niebla de la distancia
    const horizonWater = new THREE.Mesh(
      new THREE.CircleGeometry(4200, 72),
      new THREE.MeshStandardMaterial({ color: '#5b5b44', roughness: 0.3, metalness: 0.14, side: THREE.DoubleSide })
    );
    horizonWater.rotation.x = -Math.PI / 2;
    horizonWater.position.set(0, data.waterY - 1, 0);
    horizonWater.receiveShadow = true;
    horizonWater.matrixAutoUpdate = false;
    horizonWater.updateMatrix();
    this.maleconState.root.add(horizonWater);

    const riverBed = new THREE.Mesh(
      new THREE.CircleGeometry(4200, 72),
      new THREE.MeshBasicMaterial({ color: '#2b2f21' })
    );
    riverBed.rotation.x = -Math.PI / 2;
    riverBed.position.set(0, data.waterY - 2.9, 0);
    riverBed.matrixAutoUpdate = false;
    riverBed.updateMatrix();
    this.maleconState.root.add(riverBed);

    const SQRT1_2 = Math.SQRT1_2;
    const salamancaStrip = new THREE.Mesh(
      new THREE.BoxGeometry(seg.window ? 6000 : 2200, 2.2, 220),
      new THREE.MeshStandardMaterial({ color: '#2b5e36', roughness: 0.94, metalness: 0.0 })
    );
    salamancaStrip.material.userData.realKind = 'woods';
    const salCz = -390;
    salamancaStrip.position.set(-salCz * SQRT1_2, 0.1, salCz * SQRT1_2);
    salamancaStrip.rotation.y = data.corridorRotY || -Math.PI / 4;
    salamancaStrip.receiveShadow = false;
    salamancaStrip.castShadow = false;
    salamancaStrip.matrixAutoUpdate = false;
    salamancaStrip.updateMatrix();
    this.maleconState.root.add(salamancaStrip);

    // Horizonte completo de Barranquilla: taruya flotando en el Magdalena, cúmulos bajos, monte oeste y skyline urbano
    // (el mapa unido lo arma aparte, a lo largo de todo el malecón)
    if (!seg.window) buildBarranquillaBackdrop(segRoot, data);
    }

    // Detalles exclusivos del Sector Sur: separador vial, vigas rojas del puente Caño La Campiña, cercas y vacas pastando
    if (data.sectorKey === 'south') {
      let cowScene = null;
      try {
        const cowGltf = await loadSectorGltf(COW_GLB_FILE);
        cowScene = cowGltf?.scene || null;
      } catch {
        cowScene = null;
      }
      if (buildToken !== undefined && this._buildToken !== buildToken) return;
      loadStage('  sur: modelo de la vaca');
      this.maleconState.grazingCows = buildSouthSectorDetails(segRoot, data, cowScene, adoquinMat, magdalenaWater.mat);
      loadStage('  sur: avenida, caños, bodegas, plaza y ciudad');
      const sf = segRoot.userData.southFeatures;
      this.maleconState.southBascule = sf?.animated?.bascule || null;
      // Puente levadizo con el modelo GLB (si no carga, queda el hecho con código)
      const bascule = this.maleconState.southBascule;
      if (bascule?.pivot?.parent) {
        try {
          await loadBasculeGlb(bascule.pivot.parent, data, bascule);
        } catch (err) {
          console.warn('[malecon] puente levadizo GLB:', err);
        }
        if (buildToken !== undefined && this._buildToken !== buildToken) return;
      }
      this.maleconState.southRides = sf?.animated?.rides || null;
      // El arco de la Aleta del Tiburón se ilumina en rojo de noche
      for (const t of sf?.animated?.nightMats || []) this.maleconState.emissiveTargets.push(t);
    }

    // Vegetación instanciada: palmeras, 3 variantes de árbol (roble morado, mangle de ribera, uva de playa) y pasto 3D
    loadStage(`  ${data.sectorKey}: hasta la vegetación`);
    const meshyTrees = await Promise.all(TREE_GLB_FILES.map((f) => loadTreeVariant(f, 5.4)));
    const groveTrees = await Promise.all(TREE_GLB_FILES.map((f) => loadTreeVariant(f, GROVE_TREE_H)));
    const [palmModel, shrubModel, taruyaModel] = await Promise.all([
      loadTreeVariant(TREE_MODELS.palma, 6.8),
      loadTreeVariant(TREE_MODELS.arbusto, 2),
      loadTreeVariant(TREE_MODELS.taruya, 1)
    ]);
    if (buildToken !== undefined && this._buildToken !== buildToken) return;
    loadStage(`  ${data.sectorKey}: modelos de árboles`);
    this.buildMaleconFoliageInstanced(data, grassTargetMesh, meshyTrees, foliageRoot, seg, palmModel, groveTrees);
    loadStage(`  ${data.sectorKey}: palmas, manglares, lotes y pasto`);
    // Árboles hechos por código (franja verde del malecón y plaza de la Aleta): el modelo nuevo en las mismas instancias
    const [youngTree, plazaTree] = await Promise.all([loadTreeVariant(TREE_MODELS.uva, 3.4), loadTreeVariant(TREE_MODELS.roble, 3.9)]);
    if (buildToken !== undefined && this._buildToken !== buildToken) return;
    // Arbustos del malecón y taruya del río del GLB: los modelos nuevos, en las mismas instancias
    const swaps = [];
    const blends = [];
    segRoot.traverse((o) => {
      if (!o.isInstancedMesh) return;
      if (/^CodeTreeTrunks_/.test(o.name)) {
        if (youngTree?.geo) o.visible = false;
        return;
      }
      if (/^CodeTreeCanopy_/.test(o.name)) {
        const model = /aleta/.test(o.name) ? plazaTree : youngTree;
        if (!model?.geo) return;
        o.geometry = model.geo;
        o.material = cloneTreeMats(model.mat);
        o.computeBoundingSphere();
        blends.push([o, model.rootR]);
        return;
      }
      const n = `${o.name} ${o.parent?.name || ''}`;
      if (/Shrubs_on_river_promenade|Tropical_shrubs/i.test(n)) swaps.push([o, shrubModel]);
      else if (/taruya/i.test(n) && o.visible) swaps.push([o, taruyaModel]); // la del Sur se ocultó: quedaba sobre el pasto
    });
    for (const [o, model] of swaps) swapInstancedModel(o, model, this.maleconState.treeLods);
    // Raíces de los árboles del malecón y de la plaza fundidas con el suelo
    for (const [o, r] of blends) {
      o.updateMatrix();
      if (o.parent && r) buildRootBlend(o.parent, o, r, `${o.name}_raices`);
    }

    // Norte del mapa unido: suelo de pasto hasta la urbanización corrida y las 7 bodegas de formas distintas
    if (seg?.urbanShift) {
      const from = 110;
      const to = (seg.urbanFromCz || 26) + seg.urbanShift + 240;
      const g = new THREE.PlaneGeometry(data.sectorKey === 'central' ? 560 : 380, to - from);
      g.rotateX(-Math.PI / 2);
      g.rotateY(-Math.PI / 4);
      const mid = (from + to) / 2;
      g.translate(-mid * Math.SQRT1_2, 0.015, mid * Math.SQRT1_2);
      // Mismo material y densidad de textura que el terreno del Norte (sin costura de color)
      const inland = sectorRoot.getObjectByName('Inland_terrain') || sectorRoot.getObjectByName('Modular_grass_terrain_southwest_of_the_avenue');
      let mat;
      if (inland?.isMesh && inland.geometry.attributes.uv) {
        mat = inland.material;
        const ig = inland.geometry;
        ig.computeBoundingBox();
        const iuv = ig.attributes.uv;
        let u0 = Infinity, u1 = -Infinity;
        for (let i = 0; i < iuv.count; i++) {
          u0 = Math.min(u0, iuv.getX(i));
          u1 = Math.max(u1, iuv.getX(i));
        }
        const size = new THREE.Vector3();
        ig.boundingBox.getSize(size);
        const ws = new THREE.Vector3();
        inland.getWorldScale(ws);
        const perM = (u1 - u0) / Math.max(1, Math.max(size.x * ws.x, size.z * ws.z));
        const pos = g.attributes.position;
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) * perM, pos.getZ(i) * perM);
      } else {
        mat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: grainTexture('#6e8a4a', ['#5f7a3e', '#7d9856', '#687f45'], 31), roughness: 1 });
      }
      const ground = new THREE.Mesh(g, mat);
      ground.name = 'NorthBackGround';
      ground.receiveShadow = true;
      ground.matrixAutoUpdate = false;
      ground.updateMatrix();
      segRoot.add(ground);
      if (data.sectorKey === 'north') buildSouthIndustry(segRoot, NORTH_FLAT_PROFILE, { warehouses: NORTH_WAREHOUSES, roads: [], yards: [], piles: [], containers: [] });
    }

    // Malla del lado ciudad del Norte (mapa unido): separa el malecón de la urbanización corrida
    if (seg?.edge?.fence?.length) {
      const panels = [];
      const posts = [];
      for (const fs of seg.edge.fence) {
        const len = Math.hypot(fs.x1 - fs.x0, fs.z1 - fs.z0);
        const yaw = -Math.atan2(fs.z1 - fs.z0, fs.x1 - fs.x0);
        const p = new THREE.BoxGeometry(len, 1.9, 0.03);
        p.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition((fs.x0 + fs.x1) / 2, 1.08, (fs.z0 + fs.z1) / 2));
        panels.push(p);
        const c = new THREE.CylinderGeometry(0.045, 0.05, 2.1, 6);
        c.translate(fs.x0, 1.05, fs.z0);
        posts.push(c);
      }
      const meshMat = new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.6, metalness: 0.5, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
      const postMat = new THREE.MeshStandardMaterial({ color: '#5f666e', roughness: 0.45, metalness: 0.7 });
      const pm = new THREE.Mesh(mergeGeometries(panels, false), meshMat);
      const po = new THREE.Mesh(mergeGeometries(posts, false), postMat);
      for (const g of [...panels, ...posts]) g.dispose();
      for (const m of [pm, po]) {
        m.matrixAutoUpdate = false;
        m.updateMatrix();
        segRoot.add(m);
      }
    }

    // Muro de concreto y andén de la orilla del río (la Zona Sur trae los suyos)
    if (data.sectorKey !== 'south') {
      const [from, to] = seg?.window || (data.sectorKey === 'north' ? [-175, 175] : [-230, 228]);
      buildRiverWall(segRoot, data.sectorKey, from, to, adoquinMat);
    }

    // Luces puntuales nocturnas del sector (Sector Norte: Luna del Río, Carrusel, Caimán uplights)
    for (const nl of data.nightLights || []) {
      const intensity = Math.min(4.2, Math.max(1.4, nl.nightIntensity / 28));
      const dist = /luna_wheel/i.test(nl.name) ? 46 : /carousel/i.test(nl.name) ? 28 : 24;
      if (seg.window) {
        const lcx = (nl.pos[0] + nl.pos[2]) * Math.SQRT1_2;
        if (lcx < seg.window[0] || lcx > seg.window[1]) continue;
      }
      const anchor = this.addLightAnchor(
        segRoot,
        nl.color || '#ffd088',
        0,
        dist,
        1.5,
        nl.pos[0],
        nl.pos[1],
        nl.pos[2]
      );
      this.maleconState.nightLightAnchors.push({ anchor, nightIntensity: intensity });
    }

    // Sector reflejado: los letreros con texto se vuelven a reflejar en su propio plano para que se lean bien
    if (seg.mirror) {
      segRoot.traverse((o) => {
        if (!o.userData?.mirrorText) return;
        o.scale.x *= -1;
        o.updateMatrix();
      });
    }

    // Mapa unido: cada sector solo se ve dentro de su ventana (el resto lo pone el sector vecino)
    if (seg.window) {
      const axis = new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2);
      const [wa, wb] = segmentGlobalWindow(seg);
      const a = wa - 0.05;
      const b = wb + 0.05;
      const planes = [new THREE.Plane(axis.clone(), -a), new THREE.Plane(axis.clone().negate(), b)];
      const seen = new Set();
      segRoot.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m || seen.has(m)) continue;
          seen.add(m);
          m.clippingPlanes = planes;
          m.clipShadows = true;
          m.needsUpdate = true;
        }
      });
    }
    segRoot.updateMatrixWorld(true);
  },

  /** Construye palmeras, 3 variantes Meshy de manglares/árboles y pasto 3D en malla real (30+ FPS). */
  buildMaleconFoliageInstanced(data, grassTargetMesh = null, meshyTrees = [], parent = this.foliageGroup, seg = null, palmModel = null, groveTrees = meshyTrees) {
    const dummy = new THREE.Object3D();
    // Mapa unido: árboles por sector (para derribarlos) y nada fuera de la ventana del sector
    const ti = seg && seg.window ? (this.maleconState.treeInstancesBySector[data.sectorKey] = { palmTrunks: null, palmCrowns: null, mangroveVariants: [] }) : this.maleconState?.treeInstances;
    const outside = (x, z, margin = 0) => {
      if (!seg?.window) return false;
      const lcx = (x + z) * Math.SQRT1_2;
      return lcx < seg.window[0] - margin || lcx > seg.window[1] + margin;
    };
    const addFoliage = (...objs) => parent.add(...objs);

    // 1. Palmeras cocoteras (2 InstancedMesh)
    // Palmas y mangles en zigzag (la misma copia que usa el servidor para sus colisiones)
    const palmsFlat = staggeredTreeFlat(data.palmsFlat);
    const mangrovesFlat = staggeredTreeFlat(data.mangrovesFlat);
    const palmCount = Math.floor(palmsFlat.length / 4);
    const southFrame = data.sectorKey === 'south' && data.roadProfile?.length ? calle72Frame(data.roadProfile) : null;
    if (palmCount > 0) {
      // Palma cocotera nueva (una malla con sus materiales); si no carga, la de siempre (tronco + copa)
      const parts = palmModel?.geo ? null : buildCoconutPalmParts();
      const trunkGeo = palmModel?.geo || parts.trunkGeo;
      const crownGeo = palmModel?.geo ? new THREE.BufferGeometry() : parts.crownGeo;
      const trunkMat = palmModel?.mat || applyCameraFade(new THREE.MeshStandardMaterial({ color: '#7a5c3e', roughness: 0.92, metalness: 0.02 }));
      const crownMat = palmModel?.mat
        ? new THREE.MeshBasicMaterial({ visible: false })
        : applyCameraFade(new THREE.MeshStandardMaterial({ color: '#2f7d32', roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide }));
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);
      const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, palmCount);
      trunkInst.castShadow = false;
      trunkInst.receiveShadow = true;
      crownInst.castShadow = !this.qualityPreset?.lowDetail;
      crownInst.receiveShadow = true;
      for (let i = 0; i < palmCount; i++) {
        const x = palmsFlat[i * 4];
        const y = palmsFlat[i * 4 + 1];
        const z = palmsFlat[i * 4 + 2];
        let s = Math.max(0.75, Math.min(1.45, palmsFlat[i * 4 + 3] || 1));
        // Nunca plantar palmeras cocoteras dentro del cauce del Río Magdalena ni sobre Calle 72 (regla compartida con el
        // servidor, que a esas no les pone colisión)
        if (maleconTreeHidden(data, 'palm', x, z, southFrame)) s = 0;
        if (outside(x, z)) s = 0;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, (i * 2.39996) % (Math.PI * 2), 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        crownInst.setMatrixAt(i, dummy.matrix);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      crownInst.instanceMatrix.needsUpdate = true;
      trunkInst.computeBoundingSphere();
      crownInst.computeBoundingSphere();
      trunkInst.frustumCulled = false;
      crownInst.frustumCulled = false;
      trunkInst.matrixAutoUpdate = false;
      crownInst.matrixAutoUpdate = false;
      addFoliage(trunkInst, crownInst);
      if (palmModel?.rootR) buildRootBlend(parent, trunkInst, palmModel.rootR, 'MaleconPalms_raices');
      if (ti) {
        ti.palmTrunks = trunkInst;
        ti.palmCrowns = crownInst;
        ti.palmTrunkGeo = trunkGeo;
        ti.palmCrownGeo = crownGeo;
        ti.palmTrunkMat = trunkMat;
        ti.palmCrownMat = crownMat;
      }
    }

    // 2. Manglares y árboles del Caribe colombiano (3 variantes Meshy en 3 InstancedMesh = 3 draw calls!)
    const manCount = Math.floor(mangrovesFlat.length / 4);
    if (manCount > 0) {
      const fallbackParts = buildMangroveParts();
      const fallbackTrunkMat = applyCameraFade(new THREE.MeshStandardMaterial({ color: '#5c4632', roughness: 0.94, metalness: 0.02 }));
      const fallbackCanopyMat = applyCameraFade(new THREE.MeshStandardMaterial({ color: '#1f6b3d', roughness: 0.85, metalness: 0.02 }));
      const buckets = [[], [], []];
      for (let i = 0; i < manCount; i++) {
        buckets[i % 3].push(i);
      }
      for (let v = 0; v < 3; v++) {
        const indices = buckets[v];
        if (!indices.length) continue;
        const meshy = meshyTrees[v];
        const indexToSlot = new Map();
        if (meshy?.geo && meshy?.mat) {
          const inst = new THREE.InstancedMesh(meshy.geo, meshy.mat, indices.length);
          inst.castShadow = false;
          inst.receiveShadow = true;
          for (let k = 0; k < indices.length; k++) {
            const i = indices[k];
            indexToSlot.set(i, k);
            const x = mangrovesFlat[i * 4];
            const y = mangrovesFlat[i * 4 + 1];
            const z = mangrovesFlat[i * 4 + 2];
            let s = Math.max(0.75, Math.min(1.55, mangrovesFlat[i * 4 + 3] || 1));
            // Malecón sur: cauce del Magdalena (después del puente), malecón ensanchado y Calle 72 limpios
            if (maleconTreeHidden(data, 'mangrove', x, z, southFrame)) s = 0;
            if (outside(x, z)) s = 0;
            dummy.position.set(x, y, z);
            dummy.rotation.set(0, (i * 1.618) % (Math.PI * 2), 0);
            dummy.scale.set(s, s * (0.88 + ((i % 5) * 0.06)), s);
            dummy.updateMatrix();
            inst.setMatrixAt(k, dummy.matrix);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingSphere();
          inst.frustumCulled = false;
          inst.matrixAutoUpdate = false;
          addFoliage(inst);
          if (meshy.rootR) buildRootBlend(parent, inst, meshy.rootR, `MaleconMangroves_${v}_raices`);
          ti?.mangroveVariants.push({ meshes: [inst], indexToSlot, geo: meshy.geo, mat: meshy.mat });
        } else {
          const tInst = new THREE.InstancedMesh(fallbackParts.trunkGeo, fallbackTrunkMat, indices.length);
          const cInst = new THREE.InstancedMesh(fallbackParts.canopyGeo, fallbackCanopyMat, indices.length);
          tInst.castShadow = false;
          tInst.receiveShadow = true;
          cInst.castShadow = false;
          cInst.receiveShadow = true;
          for (let k = 0; k < indices.length; k++) {
            const i = indices[k];
            indexToSlot.set(i, k);
            const x = mangrovesFlat[i * 4];
            const y = mangrovesFlat[i * 4 + 1];
            const z = mangrovesFlat[i * 4 + 2];
            let s = Math.max(0.7, Math.min(1.6, mangrovesFlat[i * 4 + 3] || 1));
            if (maleconTreeHidden(data, 'mangrove', x, z, southFrame)) s = 0;
            if (outside(x, z)) s = 0;
            dummy.position.set(x, y, z);
            dummy.rotation.set(0, (i * 1.618) % (Math.PI * 2), 0);
            dummy.scale.set(s, s * (0.85 + ((i % 5) * 0.08)), s);
            dummy.updateMatrix();
            tInst.setMatrixAt(k, dummy.matrix);
            cInst.setMatrixAt(k, dummy.matrix);
          }
          tInst.instanceMatrix.needsUpdate = true;
          cInst.instanceMatrix.needsUpdate = true;
          tInst.computeBoundingSphere();
          cInst.computeBoundingSphere();
          tInst.frustumCulled = false;
          cInst.frustumCulled = false;
          tInst.matrixAutoUpdate = false;
          cInst.matrixAutoUpdate = false;
          addFoliage(tInst, cInst);
          ti?.mangroveVariants.push({
            meshes: [tInst, cInst],
            indexToSlot,
            geo: fallbackParts.canopyGeo,
            mat: fallbackCanopyMat
          });
        }
      }
    }

    // 2b. Zona Sur: árboles en los lotes del lado ciudad (La Loma) y en las orillas de los caños, con las variantes de
    // Meshy (mismas posiciones que las colisiones del servidor)
    // (y en el Norte del mapa unido, la franja de árboles y arbustos que quedó junto a la avenida)
    const lotSource = data.sectorKey === 'south' && data.roadProfile?.length ? southPromenadeFurniture(data.roadProfile).lotTrees : seg?.edge?.trees || null;
    if (lotSource) {
      // Mismo margen que las colisiones (maleconUnified.js, inWindow): si no, queda un tronco que choca sin dibujarse
      const lot = lotSource.filter((t) => !outside(t.x, t.z, 0.5));
      for (let v = 0; v < 3; v++) {
        const items = lot.filter((t) => t.kind === v);
        const meshy = groveTrees[v];
        if (!items.length || !meshy?.geo || !meshy?.mat) continue;
        // Por cientos: completo cerca, liviano lejos (treeLod.js)
        const mats = treeMatrices(items.map((t, k) => ({ x: t.x, y: 0.06, z: t.z, rot: (k * 2.41) % (Math.PI * 2), s: t.scale, sy: t.scale * (0.9 + (k % 4) * 0.06) })));
        this.maleconState.treeLods.push(new TreeLodSet(parent, meshy, meshy.lo, mats, `MaleconLotTrees_${data.sectorKey}_${v}`));
      }
    }

    // 3. Pasto 3D de briznas triangulares muestreado EXCLUSIVAMENTE sobre la malla de césped del GLB (Y ∈ [-0.5..1.5 m])
    if (grassTargetMesh) {
      const grassPts = samplePointsOnGrassMesh(
        grassTargetMesh,
        1600,
        data.worldHalf || 290,
        data.roadProfile,
        data.sectorKey === 'south',
        seg?.window ? parent.matrixWorld.clone().invert() : null,
        seg?.window || null
      );
      if (grassPts.length > 0) {
        const grassBlades = [];
        const bladeSpecs = [
          [0, 0, 0.28, 0.12, 0.0],
          [0.09, 0.06, 0.24, 0.26, 1.2],
          [-0.08, 0.05, 0.26, -0.24, 2.4],
          [0.05, -0.09, 0.21, 0.3, 3.8],
          [-0.06, -0.07, 0.23, -0.28, 5.1]
        ];
        for (const [bx, bz, bh, tilt, rotY] of bladeSpecs) {
          const cone = new THREE.ConeGeometry(0.046, bh, 3, 1);
          cone.translate(0, bh * 0.5, 0);
          cone.rotateZ(tilt);
          cone.rotateY(rotY);
          cone.translate(bx, 0, bz);
          grassBlades.push(cone);
        }
        const grassGeo = mergeGeometries(grassBlades, false);
        for (const g of grassBlades) g.dispose();
        const grassMat = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          roughness: 0.88,
          metalness: 0.0
        });
        grassMat.userData.realKind = 'hedge'; // mismo verde que los setos en los materiales realistas
        const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassPts.length);
        grassInst.castShadow = false;
        grassInst.receiveShadow = true;
        const grassPalette = [
          new THREE.Color('#2e7d32'),
          new THREE.Color('#3b8c36'),
          new THREE.Color('#4a9b3d'),
          new THREE.Color('#276a2e')
        ];
        for (let i = 0; i < grassPts.length; i++) {
          const [wx, wy, wz] = grassPts[i];
          const sx = 0.85 + ((i * 37) % 65) / 100;
          const sy = 0.62 + ((i * 53) % 68) / 100;
          dummy.position.set(wx, wy, wz);
          dummy.rotation.set(0, (i * 2.13) % (Math.PI * 2), 0);
          dummy.scale.set(sx, sy, sx);
          dummy.updateMatrix();
          grassInst.setMatrixAt(i, dummy.matrix);
          grassInst.setColorAt(i, grassPalette[i % grassPalette.length]);
        }
        grassInst.instanceMatrix.needsUpdate = true;
        if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
        grassInst.computeBoundingSphere();
        grassInst.frustumCulled = false;
        grassInst.matrixAutoUpdate = false;
        addFoliage(grassInst);
      }
    }
  },

  /** Efecto visual de astillas/hojas al golpear un árbol con machete o bala. */
  applyMaleconTreeHit(payload) {
    if (!payload) return;
    this.spawnDoorBreakFX?.(payload.x, payload.y, payload.z);
  },

  /** Derriba un árbol del Gran Malecón: saca su instancia del InstancedMesh, deja tocón y anima su caída física. */
  applyMaleconTreeFelled(payload) {
    const ms = this.maleconState;
    if (!payload || !ms) return;
    // Derribado: sus racimos se van con él
    ms.fruits?.setCount(payload.treeId, 0);
    const tree = this.mapData?.maleconTrees?.[payload.treeId];
    if (tree) {
      tree.destroyed = true;
      if (tree.collider) tree.collider.enabled = false;
    }

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const ti = (tree?.sector && ms.treeInstancesBySector?.[tree.sector]) || ms.treeInstances;
    let fallMesh = null;

    if (payload.kind === 'palm' && ti?.palmTrunks && ti?.palmCrowns) {
      ti.palmTrunks.setMatrixAt(payload.instIndex, zeroMat);
      ti.palmCrowns.setMatrixAt(payload.instIndex, zeroMat);
      ti.palmTrunks.instanceMatrix.needsUpdate = true;
      ti.palmCrowns.instanceMatrix.needsUpdate = true;
      const g = new THREE.Group();
      g.add(new THREE.Mesh(ti.palmTrunkGeo, ti.palmTrunkMat), new THREE.Mesh(ti.palmCrownGeo, ti.palmCrownMat));
      fallMesh = g;
    } else if (ti?.mangroveVariants?.[payload.variant]) {
      const bucket = ti.mangroveVariants[payload.variant];
      const slot = bucket.indexToSlot.get(payload.instIndex);
      if (slot !== undefined) {
        for (const m of bucket.meshes) {
          m.setMatrixAt(slot, zeroMat);
          m.instanceMatrix.needsUpdate = true;
        }
      }
      fallMesh = new THREE.Mesh(bucket.geo, bucket.mat);
    }

    // Tocón corto en el suelo
    const stump = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.34, 0.45, 7),
      new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.92 })
    );
    stump.position.set(payload.x, payload.y + 0.22, payload.z);
    stump.matrixAutoUpdate = false;
    stump.updateMatrix();
    this.foliageGroup.add(stump);

    // Animación de caída física en la dirección del golpe/explosión
    if (fallMesh) {
      const pivot = new THREE.Group();
      pivot.position.set(payload.x, payload.y + 0.3, payload.z);
      pivot.rotation.y = Math.atan2(payload.dirX || 1, payload.dirZ || 0);
      fallMesh.scale.setScalar(payload.scale || 1);
      pivot.add(fallMesh);
      this.foliageGroup.add(pivot);
      ms.fallingTrees.push({ pivot, angle: 0, vel: 0.35, life: 0, x: payload.x, y: payload.y, z: payload.z });
    }
    this.spawnDoorBreakFX?.(payload.x, payload.y + 1.4, payload.z);
  },

  /** Sincroniza estructuras destructibles ya derribadas al entrar en partida. */
  syncMaleconDestroyed(destroyedIds = []) {
    for (const id of destroyedIds) {
      this.applyMaleconPropDestroyed({ id }, false);
    }
  },

  /** Oculta un nodo destructible del Malecón, apaga sus colisionadores y lanza partículas desde su pivote. */
  applyMaleconPropDestroyed(payload, spawnFX = true) {
    if (!payload?.id) return;
    const item = this.mapData?.maleconDestructibles?.find((d) => d.id === payload.id);
    if (item) {
      item.destroyed = true;
      for (const col of item.colliders) col.enabled = false;
    }
    const node = this.maleconState?.destructibleNodes?.get(payload.id);
    if (node) node.visible = false;
    if (spawnFX) {
      const px = payload.pivot?.[0] ?? item?.pivot?.[0] ?? payload.x ?? 0;
      const py = (payload.pivot?.[1] ?? item?.pivot?.[1] ?? payload.y ?? 0) + 1.5;
      const pz = payload.pivot?.[2] ?? item?.pivot?.[2] ?? payload.z ?? 0;
      this.spawnDoorBreakFX?.(px, py, pz);
    }
  },

  /** Sincroniza el estado de las atracciones (reloj de giro + puertas abiertas de las 24 cabinas). */
  syncMaleconAttractionState(state) {
    if (!state || !this.maleconState) return;
    if (typeof state.elapsedSec === 'number') {
      // Desfase chico: se corrige poco a poco (updateMalecon), sin que la rueda dé un brinco
      const off = state.elapsedSec - this.maleconState.attractionClockSec;
      if (Math.abs(off) < 0.6) this.maleconState.clockFix = off;
      else {
        this.maleconState.clockFix = 0;
        this.maleconState.attractionClockSec = state.elapsedSec;
      }
    }
    if (state.riders) this.maleconState.riders = state.riders;
    // Puente levadizo: el mando que decidió el servidor (fase, desde cuándo y ángulo de partida)
    const south = this.mapData?.southContext;
    if (state.bascule && south?.bascule) {
      const b = state.bascule;
      Object.assign(south.bascule, { phase: String(b.phase || 'closed'), since: Number(b.since) || 0, from: Number(b.from) || 0 });
      this.mapData.updateSouthClock?.(this.maleconState.attractionClockSec);
    }
    if (Array.isArray(state.cabinDoorsOpen)) {
      this.maleconState.cabinDoorsOpen = [...state.cabinDoorsOpen];
      if (this.mapData?.attractions?.ferris) {
        this.mapData.attractions.ferris.cabinDoorsOpen = [...state.cabinDoorsOpen];
      }
    }
  },

  /** Controlador Día/Noche global unificado para el sector activo del Gran Malecón (y compatible con Cocora). */
  applyTimeOfDay(mode) {
    const clean = sanitizeTimeOfDay(mode);
    this.timeOfDay = clean;
    const isNight = clean === 'night';
    setMaleconPanoramaNight(this.maleconState?.panorama, isNight);
    const isMalecon = isMaleconMapId(this.mapData?.mapId);
    if (this.puebloLights) this.puebloLights.visible = isNight; // postes del Pueblo atómico (puebloTown.js)
    if (this.lampGlow) this.lampGlow.visible = isNight; // farolas del Cocora (lampGlow.js)
    if (this.dhNightLights) this.dhNightLights.group.visible = isNight; // casas con la luz prendida (destructibleHouses.js)
    setVehicleNightLights(isNight); // faros de los vehículos (vehicleModels.js)

    // Día fuera del Malecón: los colores del bioma (el valle, el desierto del pueblo o altamar)
    if (!isNight && !isMalecon) applyMapAtmosphere(this, this.mapData?.biome);
    if (isNight) {
      this.clearSkyColor.set('#091326');
      this.clearFogColor.set('#0c1930');
      this.baseHemiSky.set('#1f345e');
      this.baseHemiGround.set('#0b1420');
      this.baseSunColor.set('#8ab4f8');
      this.baseHemiIntensity = 0.45;
      this.baseSunIntensity = 0.42;
      if (this.hemiLight) this.hemiLight.intensity = 0.45;
      if (this.sunLight) this.sunLight.intensity = 0.42;
    } else {
      if (isMalecon) {
        this.clearSkyColor.set('#89c8ea');
        this.clearFogColor.set('#d2e6ef');
        this.baseHemiSky.set('#f5fbff');
        this.baseHemiGround.set('#4d6b4c');
        this.baseSunColor.set('#fff0be');
      }
      if (this.scene?.fog && 'density' in this.scene.fog) {
        this.scene.fog.density = isMalecon ? 0.00105 : 0.00155;
      }
      // (sky.js parte de estas intensidades en cada fotograma: si no, pisaba la noche y la luz del Malecón)
      this.baseHemiIntensity = isMalecon ? 1.06 : 0.98;
      this.baseSunIntensity = isMalecon ? 1.56 : 1.48;
    }

    // Atenuación solar, bruma y tinte grisáceo suave según nubosidad ('clear' | 'partly' | 'cloudy')
    const cloudPreset = CLOUDINESS_PRESETS[this.resolvedCloudiness] || CLOUDINESS_PRESETS.partly;
    this.cloudFogMul = cloudPreset.fogMul;
    if (cloudPreset.overcastMix > 0) {
      _overcastSkyTmp.set(isNight ? '#0e1829' : '#94a7b8');
      _overcastFogTmp.set(isNight ? '#121f33' : '#b2c0cc');
      this.clearSkyColor.lerp(_overcastSkyTmp, cloudPreset.overcastMix);
      this.clearFogColor.lerp(_overcastFogTmp, cloudPreset.overcastMix);
    }
    this.baseSunIntensity *= cloudPreset.sunMul;
    this.baseHemiIntensity *= 1 - cloudPreset.overcastMix * 0.14;
    if (this.hemiLight) this.hemiLight.intensity = this.baseHemiIntensity;
    if (this.sunLight) this.sunLight.intensity = this.baseSunIntensity;
    if (!isNight && this.scene?.fog && 'density' in this.scene.fog) {
      this.scene.fog.density = (isMalecon ? 0.00105 : 0.00155) * this.cloudFogMul;
    }
    if (this.scene?.background?.isColor) this.scene.background.copy(this.clearSkyColor);
    if (this.scene?.fog?.color) this.scene.fog.color.copy(this.clearFogColor);
    if (this.hemiLight) {
      this.hemiLight.color.copy(this.baseHemiSky);
      this.hemiLight.groundColor.copy(this.baseHemiGround);
    }
    if (this.sunLight) this.sunLight.color.copy(this.baseSunColor);

    if (this.maleconState) {
      this.maleconState.timeOfDay = clean;
      for (const entry of this.maleconState.nightLightAnchors) {
        entry.anchor.userData.light.intensity = isNight ? entry.nightIntensity : 0;
      }
      for (const t of this.maleconState.emissiveTargets) {
        if (t.mat.emissive) t.mat.emissive.copy(isNight ? t.nightColor : t.dayColor);
        if ('emissiveIntensity' in t.mat) t.mat.emissiveIntensity = isNight ? t.nightIntensity : t.dayIntensity;
      }
    }

    this.syncSkyBodiesDayNight?.();
  },

  /** Actualiza animación UV del río, giro de la Luna del Río (cabinas niveladas + puertas) y Carrusel Veneciano. */
  updateMalecon(dt, viewer = null) {
    const ms = this.maleconState;
    if (!ms || !isMaleconMapId(this.mapData?.mapId)) return;

    // Árboles: completo cerca del jugador, liviano lejos; y el follaje entre la cámara y el personaje se desvanece
    if (viewer && Number.isFinite(viewer.x)) {
      for (const set of ms.treeLods) set.update(dt, viewer.x, viewer.z, viewer.y);
    }
    // La vista que se dibuja (viewMode: apuntando por la mira en tercera es primera) y hacia dónde mira la cámara
    // (camera.js cameraFocus: el personaje agachado, tumbado o el vehículo), no siempre el pecho de pie
    const thirdPerson = viewer && (viewer.viewMode ?? viewer.cameraMode) === 'third' && viewer.alive !== false && (viewer.state === PLAYER_STATE.GROUND || viewer.state === PLAYER_STATE.VEHICLE);
    setFoliageFadeTarget(thirdPerson ? viewer.cameraFocus ?? { x: viewer.x, y: (viewer.y ?? 0) + 1.3, z: viewer.z } : null);

    ms.attractionClockSec += dt;
    if (ms.clockFix) {
      const k = ms.clockFix * Math.min(1, dt * 4);
      ms.attractionClockSec += k;
      ms.clockFix -= k;
    }

    updateRiverWater(ms.riverWater, dt, this.scene);
    for (let i = 0; i < ms.riverMaterials.length; i++) {
      const r = ms.riverMaterials[i];
      r.map.offset.x = (r.map.offset.x + r.scroll[0] * dt) % 1;
      r.map.offset.y = (r.map.offset.y + r.scroll[1] * dt) % 1;
    }

    const ferrisData = this.mapData.attractions?.ferris;
    if (ms.ferris && ferrisData) {
      const wheelAng = ms.attractionClockSec * ferrisData.angularSpeed;
      ms.ferris.assembly.rotation.z = wheelAng;
      const cabins = ms.ferris.cabins;
      // Cabinas con alguien subiendo o bajando: puerta abierta mientras pasa
      const passing = new Set();
      for (const id in ms.riders) {
        const r = ms.riders[id];
        if (r.type === 'ferris' && r.phase !== 'in' && ferrisRideDoorOpen(r, ms.attractionClockSec)) passing.add(r.cabinIndex);
      }
      for (let i = 0; i < cabins.length; i++) {
        const c = cabins[i];
        c.node.rotation.z = -wheelAng; // keepUpright: true
        const targetDoor = ms.cabinDoorsOpen[c.index - 1] || passing.has(c.index) ? DOOR_OPEN_RAD : 0;
        if (Math.abs(c.curDoorRad - targetDoor) > 0.004) {
          c.curDoorRad = damp(c.curDoorRad, targetDoor, 7, dt);
          // Hacia afuera: adentro no hay sitio para las hojas con alguien de pie
          if (c.doorLeft) c.doorLeft.rotation.y = -c.curDoorRad;
          if (c.doorRight) c.doorRight.rotation.y = c.curDoorRad;
        }
      }
    }

    // Zona Sur: el puente levadizo sube y baja con el reloj de atracciones (el mismo que el servidor); el mapa local
    // abre o cierra su suelo para la predicción del jugador
    if (ms.southBascule) {
      this.mapData.updateSouthClock?.(ms.attractionClockSec);
      updateSouthBascule(ms.southBascule, ms.attractionClockSec, dt, this.mapData.southContext?.basculeState?.());
    }
    // Atracciones del parque de diversiones de la Zona Sur
    ms.southRides?.update(ms.attractionClockSec);

    const carData = this.mapData.attractions?.carousel;
    if (ms.carousel && carData) {
      ms.carousel.assembly.rotation.y = ms.attractionClockSec * carData.angularSpeed;
    }

    // 4. Animación de caída física de árboles derribados (0 -> 86° en ~1.1 s y limpieza posterior)
    if (ms.fallingTrees?.length) {
      for (let i = ms.fallingTrees.length - 1; i >= 0; i--) {
        const ft = ms.fallingTrees[i];
        ft.life += dt;
        if (ft.angle < 1.5) {
          ft.vel += dt * 3.8;
          ft.angle = Math.min(1.5, ft.angle + ft.vel * dt);
          ft.pivot.rotation.x = ft.angle;
          if (ft.angle >= 1.5) {
            this.spawnDoorBreakFX?.(ft.x, ft.y + 0.6, ft.z);
          }
        } else if (ft.life > 3.2) {
          this.foliageGroup.remove(ft.pivot);
          ms.fallingTrees.splice(i, 1);
        }
      }
    }
    // 5. Animación ambiental sutil de las 5 vacas costeñas pastando en los potreros del Sector Sur
    if (ms.grazingCows?.length) {
      const t = ms.attractionClockSec;
      for (let i = 0; i < ms.grazingCows.length; i++) {
        const cow = ms.grazingCows[i];
        const sway = Math.sin(t * 0.85 + cow.phase);
        if (cow.headPivot) {
          cow.headPivot.rotation.x = 0.28 + sway * 0.22;
          cow.headPivot.rotation.y = Math.sin(t * 0.45 + cow.phase) * 0.14;
        } else if (cow.holder) {
          // Modelo GLB completo: leve inclinación al pastar y giro sutil
          cow.holder.rotation.x = 0.04 + sway * 0.045;
          cow.holder.rotation.y = cow.baseYaw + Math.sin(t * 0.35 + cow.phase) * 0.05;
        }
      }
    }
  },
  /** Árbol con fruta al alcance (aviso de la tecla E), o null. */
  findNearbyFruit(px, py, pz) {
    if (!isMaleconMapId(this.mapData?.mapId)) return null;
    return this.maleconState?.fruits?.findNearby(px, py, pz) || null;
  },
  /** Racimos que quedan en un árbol (S2C.FRUIT_STATE). */
  setFruitCount(treeId, fruits) {
    this.maleconState?.fruits?.setCount(treeId, fruits);
  },
  /** Racimos al empezar o entrar a mitad de partida: [treeId, racimos] de los que no están llenos. */
  syncMaleconFruits(list) {
    const trees = this.mapData?.maleconTrees || [];
    const felled = new Set(trees.filter((t) => t.destroyed).map((t) => t.id));
    this.maleconState?.fruits?.sync(list, felled);
  },
  findNearbyMaleconAttraction(px, py, pz, ridingAttraction = null) {
    if (!isMaleconMapId(this.mapData?.mapId)) return null;
    // Caseta del puente levadizo (Zona Sur): subirlo o bajarlo desde la consola
    const cab = this.mapData.basculeCabinWorld;
    const south = this.mapData.southContext;
    if (!ridingAttraction && cab && south?.basculeState && nearBasculeCabin(cab, px, pz, BASCULE_OPERATE_REACH - 0.3)) {
      const st = south.basculeState();
      const up = st.phase === 'warning' || st.phase === 'raising' || st.phase === 'open';
      return {
        kind: 'attraction',
        attraction: 'bascule',
        action: up ? 'lower' : 'raise',
        cabinIndex: 1,
        promptText: st.phase === 'warning' ? '[E] CANCELAR: NO SUBIR EL PUENTE' : up ? '[E] BAJAR EL PUENTE LEVADIZO' : '[E] SUBIR EL PUENTE LEVADIZO'
      };
    }
    if (!this.mapData.attractions) return null;
    const { ferris, carousel } = this.mapData.attractions;
    const elapsed = this.maleconState?.attractionClockSec || 0;

    if (ridingAttraction?.type === 'ferris') {
      // Se baja solo con la cabina abajo, en el andén (el servidor tampoco deja bajarse en lo alto)
      const idx = ridingAttraction.cabinIndex || 1;
      if (ridingAttraction.phase !== 'in') return null;
      const down = ferris && ferrisCabinBoardable(ferris, idx, elapsed);
      const seat = ridingAttraction.seated ? '[ESPACIO] LEVANTARSE' : '[ESPACIO] SENTARSE';
      return {
        kind: 'attraction',
        attraction: 'ferris',
        action: down ? 'exit' : 'none',
        cabinIndex: idx,
        promptText: down ? `[E] BAJAR DE LA LUNA DEL RÍO · ${seat}` : `${seat} · TE BAJAS CUANDO LA CABINA LLEGUE ABAJO`
      };
    }
    if (ridingAttraction?.type === 'carousel') {
      return {
        kind: 'attraction',
        attraction: 'carousel',
        action: 'exit',
        cabinIndex: 1,
        promptText: '[E] BAJAR DEL CARRUSEL'
      };
    }

    if (ferris) {
      let bestCabin = null;
      let bestDist = 4;
      let behind = false;
      for (let i = 1; i <= ferris.cabins.length; i++) {
        // Solo la cabina que está abajo, en el andén
        if (!ferrisCabinBoardable(ferris, i, elapsed)) continue;
        const pose = getFerrisCabinPose(ferris, i, elapsed);
        const d = Math.hypot(pose.x - px, pose.z - pz, pose.floorY - py);
        if (!ferrisDoorInReach(ferris, pose, px, pz)) {
          behind ||= d < 2.2;
          continue;
        }
        if (d < bestDist) {
          bestDist = d;
          bestCabin = i;
        }
      }
      this._ferrisBehind = behind;
      if (bestCabin !== null) {
        let aboard = 0;
        for (const id in this.maleconState?.riders) {
          const r = this.maleconState.riders[id];
          if (r.type === 'ferris' && r.cabinIndex === bestCabin) aboard++;
        }
        const full = aboard >= FERRIS_RIDE.seats;
        return {
          kind: 'attraction',
          attraction: 'ferris',
          // Una sola tecla: el servidor abre la puerta y sube (con dos pasos, el aviso a medio refrescar la volvía a cerrar)
          action: full ? 'none' : 'enter',
          cabinIndex: bestCabin,
          promptText: full ? `CABINA #${bestCabin} LLENA · ESPERA LA SIGUIENTE` : `[E] ABRIR PUERTA Y SUBIR A CABINA #${bestCabin}`
        };
      }
    }

    if (ferris && this._ferrisBehind) {
      return { kind: 'attraction', attraction: 'ferris', action: 'none', cabinIndex: 1, promptText: 'LA PUERTA DE LA CABINA ESTÁ DEL OTRO LADO' };
    }

    if (carousel) {
      const d = Math.hypot(carousel.centerWorld[0] - px, carousel.centerWorld[2] - pz);
      if (d <= carousel.radius + 2.6 && Math.abs(py - carousel.deckY) < 2.2) {
        return {
          kind: 'attraction',
          attraction: 'carousel',
          action: 'enter',
          cabinIndex: 1,
          promptText: '[E] SUBIR AL CARRUSEL VENECIANO'
        };
      }
    }
    return null;
  }
};
