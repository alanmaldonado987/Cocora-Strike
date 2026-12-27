// client/js/world/foliage.js
// Vegetación instanciada (palmas de cera, cafetos, rocas, cercas, cantos rodados) por bloques de 160 m con
// límites ampliados por el balanceo del viento. El pasto denso cercano está en ./groundCover.js.

import * as THREE from 'three';
import {
  createExternalWaxPalmPrototypeGeo,
  createExternalCoffeeBushPrototypeGeo,
  createExternalRockPrototypeGeo,
  createRiverCobblePrototypeGeo,
  createExternalFencePrototypeGeo
} from '/Modelos%203D/cocoraModels.js';
import { SURFACE, WATER_LEVEL, WORLD_HALF, createRNG, getRiverCenterWorldX, getWaterProfileAt, isScenarioMapId } from '/shared/mapData.js';
import {
  _tmpVecA,
  _tmpScale,
  _tmpEuler,
  _tmpQuatA,
  _tmpMat4,
  _tmpInstColor
} from './common.js';
import { perturbGeometry, mergeOrganicParts, createTexturedWindFoliageMaterial, createTexturedStaticMaterial } from './materials.js';
import { buildUnityNaturePrototypes, relativeTint } from './unityNature.js';
import { createFernGeo, tintFerns } from './fern.js';
import { farTree } from './treeCrown.js';
import { drapeRoots, groundTexture } from './treeRoots.js';
import {
  buildElementosInstancedPrototypes,
  createElementosFallbackPrototypes
} from './elementosAssets.js';
import { COFFEE_PLOTS, coffeeRowSpots } from './coffeePlots.js';
import { groundBoulders, lieLengthwise } from './slopeFit.js';
import { trailBranchAt } from './trailBranches.js';
import { InstanceCuller } from './instanceCulling.js';
import { buildLampGlow } from './lampGlow.js';
import { createCloudPuffGeometry } from './cloudPuff.js';
import { FOLIAGE_TIERS, FOLIAGE_STREAM_INTERVAL, tileDetailLevel } from './foliageStreaming.js';
import { usesCheapMaterials } from '../core/textureBudget.js';
import { thinGeometry } from '../player/avatarLod.js';

// Tamaño de bloque y radio de visión por tipo de prop: ver foliageStreaming.js (portado de PropStreamer.cs)

const FOLIAGE_BOUNDS_PADDING = 3.0; // margen por el balanceo del viento en GPU

// Prototipos unificados para todos los lotes de InstancedMesh (modelos externos integrados + vegetación + mobiliario + nubes)
export function createAllInstancedPrototypes() {
  // 1. Palma de Cera integrada desde "Modelos 3D/" (WaxPalm: tronco anillado + 18 frondas curvas con foliolos + frutos)
  // Palmas sin las caras que no se ven desde el suelo (laterales de foliolos de 1.4 cm, tapas internas del
  // tronco): de 7 760 a 4 352 triángulos con la misma silueta
  const waxPalmGeo = createExternalWaxPalmPrototypeGeo({ leafletSides: false, openTrunk: true });

  // 2. Árbol Frondoso de Bosque de Niebla
  const treeParts = [
    { geo: new THREE.CylinderGeometry(0.26, 0.42, 4.2, 8), x: 0, y: 2.1, z: 0, color: '#583b26' },
    { geo: new THREE.CylinderGeometry(0.14, 0.22, 2.6, 7), x: 0.68, y: 4.4, z: 0.28, rz: -0.52, color: '#60412b' },
    { geo: new THREE.CylinderGeometry(0.14, 0.22, 2.5, 7), x: -0.65, y: 4.2, z: -0.32, rz: 0.48, color: '#60412b' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(2.35, 1), 0.14, 11), x: 0, y: 6.4, z: 0, sy: 0.82, color: '#1b7a43' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(1.85, 1), 0.15, 23), x: 1.55, y: 5.7, z: 0.65, sy: 0.80, color: '#3f7d20' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(1.80, 1), 0.15, 37), x: -1.45, y: 5.5, z: -0.60, sy: 0.80, color: '#2d6a4f' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(1.65, 1), 0.14, 51), x: 0.15, y: 8.1, z: -0.20, sy: 0.85, color: '#2b9348' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(1.45, 1), 0.14, 67), x: -0.45, y: 6.8, z: 1.35, sy: 0.78, color: '#4d7c0f' }
  ];

  // 3. Arbusto Alto de Sigilo
  const stealthBushParts = [
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.88, 1), 0.16, 5), x: 0, y: 0.78, z: 0, sy: 0.92, color: '#1e6b38' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.68, 1), 0.16, 17), x: 0.48, y: 0.62, z: 0.32, color: '#2b8a3e' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.66, 1), 0.16, 29), x: -0.46, y: 0.60, z: -0.28, color: '#3b7a28' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.58, 1), 0.15, 43), x: 0.08, y: 1.22, z: -0.12, color: '#40916c' }
  ];

  // 4. Cafeto detallado integrado desde "Modelos 3D/" (CoffeeBush: ramas + hojas planas + cerezas rojas y verdes)
  // Cafetos: las 100 hojas eran esferas de 48 triángulos (6 868 por planta, el 58 % de la vegetación a la vista).
  // Cerca, hojas de 4x3 segmentos (misma silueta, 2 504); lejos (LOD del bloque), 3x2 y bayas tetraedro (1 090).
  const coffeeBushGeo = createExternalCoffeeBushPrototypeGeo({ leafW: 4, leafH: 3, berry: 'octa', branchSeg: 4, trunkSeg: 6 });
  const coffeeBushLodGeo = createExternalCoffeeBushPrototypeGeo({ leafW: 3, leafH: 2, berry: 'tetra', branchSeg: 3, trunkSeg: 5 });

  // 5. Helecho gigante: fern.js

  // 6. Hierba Alta
  const grassParts = [];
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const r = (i % 3) * 0.14;
    grassParts.push({
      geo: new THREE.ConeGeometry(0.055, 0.82, 4),
      x: Math.sin(ang) * r,
      y: 0.40,
      z: Math.cos(ang) * r,
      rx: (i % 2 === 0 ? 1 : -1) * 0.12,
      rz: (i % 3 - 1) * 0.1,
      color: i % 2 === 0 ? '#40916c' : '#52b788'
    });
  }
  grassParts.push({ geo: new THREE.DodecahedronGeometry(0.09, 0), x: 0.06, y: 0.82, z: 0.04, color: '#f43f5e' });
  grassParts.push({ geo: new THREE.DodecahedronGeometry(0.08, 0), x: -0.12, y: 0.74, z: -0.08, color: '#facc15' });

  // 7. Peñascos Rocosos con musgo superior integrados desde "Modelos 3D/" (Rock / rockGeometry)
  const rockGeo = createExternalRockPrototypeGeo();

  // 7B. Espuma blanca alrededor de las rocas del río: un plano de 2 triángulos, algo más largo hacia donde corre el agua
  const riverFoamGeo = new THREE.PlaneGeometry(2.9, 3.5).rotateX(-Math.PI / 2).translate(0, 0.04, 0);
  const riverCobbleGeo = createRiverCobblePrototypeGeo();

  // 8. Muro Bajo de Piedra / Adobe
  const stoneWallParts = [
    { geo: new THREE.BoxGeometry(3.4, 0.96, 0.48), x: 0, y: 0.44, z: 0, color: '#8d867e' },
    { geo: new THREE.BoxGeometry(3.52, 0.16, 0.56), x: 0, y: 1.00, z: 0, color: '#6b7280' },
    { geo: perturbGeometry(new THREE.DodecahedronGeometry(0.34, 0), 0.15, 12), x: -1.4, y: 1.08, z: 0, sy: 0.45, color: '#78716c' },
    { geo: perturbGeometry(new THREE.DodecahedronGeometry(0.32, 0), 0.15, 29), x: 1.25, y: 1.06, z: 0, sy: 0.45, color: '#78716c' }
  ];

  // 9. Pila de Sacos de Café
  const coffeeSackParts = [
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.46, 1), 0.08, 7), x: -0.34, y: 0.30, z: 0.18, sx: 1.15, sy: 0.68, sz: 0.85, color: '#c89f6c' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.46, 1), 0.08, 19), x: 0.34, y: 0.30, z: 0.16, sx: 1.15, sy: 0.68, sz: 0.85, color: '#b98f5c' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.45, 1), 0.08, 31), x: 0.0, y: 0.30, z: -0.28, sx: 1.20, sy: 0.68, sz: 0.85, color: '#cfa674' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.44, 1), 0.08, 43), x: -0.04, y: 0.74, z: 0.02, sx: 1.12, sy: 0.66, sz: 0.84, color: '#d4ae7e' }
  ];

  // 10. Barriles de Madera con Aros Metálicos
  const barrelParts = [
    { geo: new THREE.CylinderGeometry(0.39, 0.39, 1.08, 10), x: 0, y: 0.54, z: 0, color: '#85532c' },
    { geo: new THREE.CylinderGeometry(0.405, 0.405, 0.07, 10), x: 0, y: 0.24, z: 0, color: '#334155' },
    { geo: new THREE.CylinderGeometry(0.405, 0.405, 0.07, 10), x: 0, y: 0.84, z: 0, color: '#334155' }
  ];

  // 11. Carreta Tradicional Cafetera
  const cartParts = [
    { geo: new THREE.BoxGeometry(2.2, 0.14, 1.35), x: 0, y: 0.62, z: 0, color: '#8f5b34' },
    { geo: new THREE.BoxGeometry(2.2, 0.48, 0.10), x: 0, y: 0.92, z: 0.64, color: '#a46b3f' },
    { geo: new THREE.BoxGeometry(2.2, 0.48, 0.10), x: 0, y: 0.92, z: -0.64, color: '#a46b3f' },
    { geo: new THREE.BoxGeometry(0.10, 0.48, 1.35), x: -1.06, y: 0.92, z: 0, color: '#784b26' },
    { geo: new THREE.CylinderGeometry(0.05, 0.05, 0.95, 6), x: 1.45, y: 0.56, z: 0.38, rz: Math.PI / 2 - 0.18, color: '#5c3a21' },
    { geo: new THREE.CylinderGeometry(0.05, 0.05, 0.95, 6), x: 1.45, y: 0.56, z: -0.38, rz: Math.PI / 2 - 0.18, color: '#5c3a21' },
    { geo: new THREE.CylinderGeometry(0.52, 0.52, 0.12, 12), x: -0.1, y: 0.52, z: 0.74, rx: Math.PI / 2, color: '#47301e' },
    { geo: new THREE.CylinderGeometry(0.52, 0.52, 0.12, 12), x: -0.1, y: 0.52, z: -0.74, rx: Math.PI / 2, color: '#47301e' }
  ];

  // 12. Cerca Rural con Postes de Madera y Pilares de Piedra Apilada integrada desde "Modelos 3D/" (Fence)
  const fenceGeo = createExternalFencePrototypeGeo();

  // 13. Tronco Partido / Caído con veta interior detallada y musgo
  const fallenLogParts = [
    { geo: new THREE.CylinderGeometry(0.28, 0.31, 3.9, 9), x: 0, y: 0.28, z: 0, rz: Math.PI / 2, color: '#5c3a1e' },
    { geo: new THREE.CylinderGeometry(0.24, 0.26, 3.94, 9), x: 0, y: 0.28, z: 0, rz: Math.PI / 2, color: '#deb887' },
    { geo: new THREE.BoxGeometry(1.6, 0.14, 0.34), x: -0.8, y: 0.44, z: 0.05, ry: 0.12, color: '#e7cba2' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.22, 0), 0.15, 5), x: -0.5, y: 0.52, z: 0.08, sx: 1.8, sy: 0.5, color: '#3f7d20' },
    { geo: perturbGeometry(new THREE.IcosahedronGeometry(0.20, 0), 0.15, 17), x: 0.8, y: 0.50, z: -0.06, sx: 1.6, sy: 0.5, color: '#2b8a3e' }
  ];

  // 14. Elementos 3D: respaldos métricos (Y=0) por si su GLB no carga
  const elementosFallback = createElementosFallbackPrototypes();

  // 16. Modelos simplificados (LOD) para palmas y árboles lejanos: misma silueta y colores, ~2-5 % de triángulos
  const palmLodParts = [
    { geo: new THREE.CylinderGeometry(0.17, 0.31, 16.2, 6), x: 0, y: 8.1, z: 0, color: '#d2d0bf' },
    { geo: new THREE.CylinderGeometry(0.11, 0.18, 1.0, 5), x: 0, y: 16.65, z: 0, color: '#6a933e' }
  ];
  const addPalmLodFronds = (n, len, droop, phase, color) => {
    for (let i = 0; i < n; i++) {
      const frond = new THREE.BoxGeometry(0.75, 0.1, len);
      frond.translate(0, 0, len / 2);
      frond.rotateX(droop);
      frond.rotateY((i / n) * Math.PI * 2 + phase);
      palmLodParts.push({ geo: frond, x: 0, y: 17.1, z: 0, color });
    }
  };
  addPalmLodFronds(5, 2.6, -0.75, 0, '#489d38');
  addPalmLodFronds(7, 3.4, 0.2, 0.7, '#3a892c');
  addPalmLodFronds(4, 2.4, 1.25, 0.4, '#b08e45');

  const treeLodParts = [
    { geo: new THREE.CylinderGeometry(0.26, 0.42, 4.6, 5), x: 0, y: 2.3, z: 0, color: '#583b26' },
    { geo: new THREE.IcosahedronGeometry(2.9, 0), x: 0, y: 6.3, z: 0, sy: 0.82, color: '#1f7a41' },
    { geo: new THREE.IcosahedronGeometry(1.9, 0), x: 0.4, y: 8.0, z: -0.2, sy: 0.85, color: '#2b9348' }
  ];

  // 15. Nube Volumétrica Unitaria para InstancedMesh global de cielo
  // (hay ~530 y se ven casi siempre: 118 000 triángulos por fotograma; en los teléfonos, un tercio)
  const cloudPuffGeo = usesCheapMaterials() ? createCloudPuffGeometry(9, 5) : createCloudPuffGeometry(14, 9);

  return {
    waxPalms: waxPalmGeo,
    waxPalmsLod: mergeOrganicParts(palmLodParts),
    cloudTrees: mergeOrganicParts(treeParts),
    cloudTreesLod: mergeOrganicParts(treeLodParts),
    stealthBushes: mergeOrganicParts(stealthBushParts),
    coffeeBushes: coffeeBushGeo,
    coffeeBushesLod: coffeeBushLodGeo,
    ferns: createFernGeo(),
    fernsLod: createFernGeo({ simple: true }),
    tallGrass: mergeOrganicParts(grassParts),
    boulders: rockGeo,
    riverCobbles: riverCobbleGeo,
    riverFoam: riverFoamGeo,
    stoneWalls: mergeOrganicParts(stoneWallParts),
    coffeeSacks: mergeOrganicParts(coffeeSackParts),
    barrels: mergeOrganicParts(barrelParts),
    woodenCarts: mergeOrganicParts(cartParts),
    fences: fenceGeo,
    fallenLogs: mergeOrganicParts(fallenLogParts),
    ...elementosFallback,
    cloudPuff: cloudPuffGeo
  };
}

/** Cantos del río: su gris oscuro, sobre la textura, quedaba casi negro. */
function lighterCobble(hex = '#808080') {
  return `#${_tmpInstColor.set(hex).lerp(COBBLE_LIGHT, 0.72).getHexString()}`;
}
const COBBLE_LIGHT = new THREE.Color('#ddd6c8');

export const foliageMethods = {
  /**
   * Prototipos de CocoraStrikeUnity (unityNature.js) creados una sola vez y compartidos entre mapas: no se liberan
   * al reconstruir. Vacío si los modelos no cargaron (quedan los procedurales).
   */
  getUnityFoliage() {
    if (!this._unityFoliage) {
      this._unityFoliage = buildUnityNaturePrototypes(
        this.prototypes,
        // (leaf: los árboles con viento por vértice, treeSway.js: cuánto tiembla una hoja, en metros)
        (map, wind, leaf = false) => createTexturedWindFoliageMaterial(this.windUniform, wind === 'tall' ? 0.032 : 0.065, map, true, leaf ? (wind === 'tall' ? 0.11 : 0.07) : 0),
        (map, kind) => createTexturedStaticMaterial(map, kind)
      );
      for (const { geo, mat, lod } of Object.values(this._unityFoliage)) {
        this.sharedGeometries.add(geo);
        if (lod) this.sharedGeometries.add(lod);
        this.sharedMaterials.add(mat);
      }
    }
    return this._unityFoliage;
  },

  /**
   * Prototipos GLB de "Elementos 3D/" (bancos, senderos, escalinatas y farolas) cargados desde /assets/models/.
   * Sus geometrías y materiales quedan protegidos en sharedGeometries/sharedMaterials para evitar fugas en dispose().
   */
  getElementosFoliage() {
    if (!this._elementosFoliage) {
      this._elementosFoliage = buildElementosInstancedPrototypes((map, kind) =>
        createTexturedStaticMaterial(map, kind)
      );
      for (const { geo, mat } of Object.values(this._elementosFoliage)) {
        this.sharedGeometries.add(geo);
        this.sharedMaterials.add(mat);
      }
    }
    return this._elementosFoliage;
  },

  // Agrupación 100% en THREE.InstancedMesh para vegetación, rocas, espuma, cercas, coberturas y mobiliario interior
  buildInstancedEnvironment(map) {
    // Bloques registrados para el streaming por distancia (updateFoliageStreaming)
    this.foliageTiles = [];
    this.foliageStreamTimer = 0;

    const fillInstances = (inst, tile, yOffset) => {
      let usedInstColor = false;
      for (let i = 0; i < tile.length; i++) {
        const p = tile[i];
        _tmpVecA.set(p.x, p.y + yOffset, p.z);
        _tmpEuler.set(p.rotX || 0, p.rotY || 0, p.rotZ || 0);
        _tmpQuatA.setFromEuler(_tmpEuler);
        if (p.tilt) _tmpQuatA.premultiply(p.tilt); // inclinación del suelo (slopeFit.js)
        const s = p.scale || 1;
        _tmpScale.set(p.sx ?? s, p.sy ?? s, p.sz ?? s);
        _tmpMat4.compose(_tmpVecA, _tmpQuatA, _tmpScale);
        inst.setMatrixAt(i, _tmpMat4);
        if (p.colorHex) {
          _tmpInstColor.set(p.colorHex);
          if (inst.material.userData.relativeInstanceTint) relativeTint(_tmpInstColor);
          inst.setColorAt(i, _tmpInstColor);
          usedInstColor = true;
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (usedInstColor && inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.boundingSphere.radius += FOLIAGE_BOUNDS_PADDING;
      // Recorte por instancia (visibility.js): guarda las matrices originales de este bloque
      inst.userData.culler = new InstanceCuller(inst);
    };

    const addBatch = (list, geo, mat, castShadow = false, receiveShadow = false, yOffset = -0.03, tierName = 'cover', lodGeo = null) => {
      if (!list || list.length === 0) return;
      const tier = FOLIAGE_TIERS[tierName];
      const size = tier.tileSize;

      // Repartir las instancias en bloques del tamaño de su nivel, cada uno con su volumen envolvente,
      // para que la cámara, la sombra solar y el streaming por distancia descarten los bloques que no hacen falta.
      const tiles = new Map();
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const ix = Math.floor((p.x + WORLD_HALF) / size);
        const iz = Math.floor((p.z + WORLD_HALF) / size);
        const key = ix * 1000 + iz;
        let entry = tiles.get(key);
        if (!entry) {
          entry = { ix, iz, items: [] };
          tiles.set(key, entry);
        }
        entry.items.push(p);
      }

      for (const { ix, iz, items: tile } of tiles.values()) {
        const inst = new THREE.InstancedMesh(geo, mat, tile.length);
        inst.castShadow = castShadow;
        inst.receiveShadow = receiveShadow;
        inst.matrixAutoUpdate = false;
        inst.updateMatrix();
        fillInstances(inst, tile, yOffset);
        this.foliageGroup.add(inst);

        let lo = null;
        if (lodGeo) {
          lo = new THREE.InstancedMesh(lodGeo, mat, tile.length);
          lo.castShadow = castShadow;
          lo.receiveShadow = receiveShadow;
          lo.matrixAutoUpdate = false;
          lo.updateMatrix();
          fillInstances(lo, tile, yOffset);
          lo.visible = false;
          this.foliageGroup.add(lo);
        }

        this.foliageTiles.push({
          hi: inst,
          lo,
          tier,
          cx: ix * size + size / 2 - WORLD_HALF,
          cz: iz * size + size / 2 - WORLD_HALF,
          level: 1
        });
      }
    };

    const allCoffeeSacks = map.props.coffeeSacks || [];

    const allLogs = [...(map.props.fallenLogs || [])];
    for (const lp of map.logPiles || []) {
      const cosR = Math.cos(lp.rotY || 0);
      const sinR = Math.sin(lp.rotY || 0);
      const rows = [[-0.85, -0.28, 0.28, 0.85], [-0.56, 0, 0.56], [-0.28, 0.28]];
      rows.forEach((zList, rowIdx) => {
        for (const zOff of zList) {
          allLogs.push({
            x: lp.x + sinR * zOff,
            y: lp.y + rowIdx * 0.48,
            z: lp.z + cosR * zOff,
            scale: 1.08,
            rotY: lp.rotY || 0
          });
        }
      });
    }

    // Sombras reales activadas en palmas de cera, árboles, rocas, cercas y coberturas
    const P = this.prototypes;
    // Modelos de CocoraStrikeUnity (con textura) donde estén cargados; si no, los procedurales de siempre.
    // Tienen pocos triángulos (palma 1 014 contra 4 352), así que no necesitan modelo LOD.
    const U = this.getUnityFoliage();
    const use = (key, mat, lod = null) => (U[key] ? { geo: U[key].geo, mat: U[key].mat, lod: null } : { geo: P[key], mat, lod });
    const palm = use('waxPalms', this.windMatTall, P.waxPalmsLod);
    const tree = use('cloudTrees', this.windMatTall, P.cloudTreesLod);
    const bush = use('stealthBushes', this.windMatLow);
    const coffee = use('coffeeBushes', this.windMatLow, P.coffeeBushesLod);
    const grass = use('tallGrass', this.windMatLow);
    // Teléfonos: versión lejana de las que no la traen (palma, árbol de niebla, arbusto); la vegetación era la mitad de los
    // triángulos de la vista
    const phone = usesCheapMaterials();
    if (phone) for (const [b, ratio] of /** @type {[any, number][]} */ ([[palm, 0.4], [tree, 0.4], [bush, 0.55]])) {
      b.lod = (b === tree ? farTree(b.geo, { wood: 0.4, every: 3 }) : null) ?? thinGeometry(b.geo, ratio) ?? b.lod;
    }

    // Franja delgada de transición (1–2 filas de árboles 3D justo en el borde interior de 640x640 m, 0 colisionadores extra
    // y 0 mutación de map.props) para fundir sin corte el terreno real con los impostors exteriores y el anillo panorámico
    const isCocora = !isScenarioMapId(map.mapId);
    let waxPalmList = map.props.waxPalms;
    let cloudTreeList = map.props.cloudTrees;
    if (isCocora && map.getTerrainHeightAt) {
      const rimRng = createRNG(((map.seed ?? 2026) ^ 0x2c1b3c6d) >>> 0);
      const rimPalms = [];
      const rimTrees = [];
      // Sin árboles en el farallón ni encima de otras cosas: se prueba hasta 5 veces, cada una más hacia el valle
      const tryRim = (bx, bz, idx) => {
        for (let k = 0; k < 5; k++) if (plantRim(bx * (1 - k * 0.028), bz * (1 - k * 0.028), idx)) return;
      };
      const plantRim = (rx, rz, idx) => {
        if (Math.abs(rx - getRiverCenterWorldX(rz)) < 38) return false;
        if (getWaterProfileAt(rx, rz).distFromEdge < 8) return false;
        if (map.getSlopeAt(rx, rz) > 0.58 || !map.exclusion.canPlace(rx, rz, 1.4)) return false;
        const surf = map.getSurfaceAt ? map.getSurfaceAt(rx, rz) : SURFACE.GRASS_MOUNTAIN;
        if (surf === SURFACE.DIRT_TRAIL || surf === SURFACE.CAVE_ROCK || surf === SURFACE.TOWN_COBBLESTONE) return false;
        const ry = map.getTerrainHeightAt(rx, rz) - 0.35;
        if (ry < WATER_LEVEL + 1.0) return false;
        const item = { x: rx, y: ry, z: rz, scale: 0.88 + rimRng() * 0.46, rotY: rimRng() * Math.PI * 2 };
        if (idx % 3 === 0) rimPalms.push(item);
        else rimTrees.push(item);
        return true;
      };
      let idx = 0;
      for (let t = -WORLD_HALF + 18; t <= WORLD_HALF - 18; t += 26) {
        const rowOff = (idx % 2) * 6.5;
        tryRim(t + (rimRng() - 0.5) * 6, -WORLD_HALF + 7.5 + rowOff, idx++);
        tryRim(t + (rimRng() - 0.5) * 6, WORLD_HALF - 7.5 - rowOff, idx++);
        tryRim(-WORLD_HALF + 7.5 + rowOff, t + (rimRng() - 0.5) * 6, idx++);
        tryRim(WORLD_HALF - 7.5 - rowOff, t + (rimRng() - 0.5) * 6, idx++);
      }
      waxPalmList = [...(map.props.waxPalms || []), ...rimPalms];
      cloudTreeList = [...(map.props.cloudTrees || []), ...rimTrees];
    }

    addBatch(waxPalmList, palm.geo, palm.mat, true, true, -0.03, 'tall', palm.lod);
    addBatch(cloudTreeList, tree.geo, tree.mat, true, true, -0.03, 'tall', tree.lod);
    // Especies que solo existen como modelo de Unity (sin procedural de respaldo): selva, palma, guadua y plátano
    const unityOnly = [
      ['jungleTrees', 'forest', true],
      ['junglePalms', 'forest', true],
      ['guadua', 'forest', true],
      ['plantains', 'shrub', false]
    ];
    // El árbol de selva saca la suya de treeCrown.js (con su copa). Las del repositorio (*_lod.glb) perdieron las cañas
    // (guadua) o el color (palma, entera de corteza). En los teléfonos, donde se ven desde 20-40 m, se sacan del modelo entero; en el escritorio, solo la palma
    const FAR = { junglePalms: [0.3, true], guadua: [0.4, true], plantains: [0.3, true] };
    const farOf = (key) => {
      if (key === 'jungleTrees') return farTree(U[key].geo, { wood: 0.4, every: 2 });
      const [ratio, seams] = /** @type {[number, any]} */ (FAR[key]);
      return (phone || key === 'junglePalms' ? thinGeometry(U[key].geo, ratio, seams) : null) ?? U[key].lod;
    };
    // Las raíces del árbol de selva siguen el terreno (treeRoots.js); -0.05 es el yOffset de su lote
    if (U.jungleTrees && map.getTerrainHeightAt) {
      const roots = drapeRoots(U.jungleTrees.mat, -0.05);
      roots.uGroundTex.value?.dispose();
      roots.uGroundHalf.value = Math.ceil(map.worldHalf ?? WORLD_HALF);
      roots.uGroundTex.value = groundTexture(map.getTerrainHeightAt, roots.uGroundHalf.value, map.props.jungleTrees || []);
    }
    for (const [key, tier, cast] of unityOnly) {
      if (U[key]) addBatch(map.props[key], U[key].geo, U[key].mat, cast, true, -0.05, tier, farOf(key));
    }
    addBatch(map.props.stealthBushes, bush.geo, bush.mat, false, true, -0.03, 'cover', bush.lod);

    // Las 255 matas de café, en las hileras de su parcela (coffeePlots.js; los surcos los pinta el suelo). Sin colisión
    let coffeeList = map.props.coffeeBushes;
    if (isCocora && coffeeList?.length) {
      // Todo lo que ocupa sitio en el mapa salvo las propias matas
      const own = new Set(coffeeList.map((c) => `${c.x},${c.z}`));
      const taken = [...map.exclusion.large, ...[...map.exclusion.buckets.values()].flat()].filter((o) => !own.has(`${o.x},${o.z}`));
      const near = (plot) => taken.filter((o) => Math.hypot(o.x - plot.x, o.z - plot.z) < 34 + o.r);
      coffeeList = COFFEE_PLOTS.flatMap((plot) => {
        const bushes = map.props.coffeeBushes.filter((c) => Math.hypot(c.x - plot.x, c.z - plot.z) <= plot.r + 4);
        const blockers = near(plot);
        const spots = coffeeRowSpots(plot, bushes.length, (x, z) =>
          map.getSurfaceAt(x, z) !== SURFACE.DIRT_TRAIL && trailBranchAt(map, x, z).weight < 0.1 && getWaterProfileAt(x, z).distFromEdge > 6.5 && map.getSlopeAt(x, z) <= 0.78 &&
          blockers.every((o) => (x - o.x) ** 2 + (z - o.z) ** 2 > (o.r + 0.5) ** 2));
        return bushes.map((c, i) => (spots[i] ? { ...c, ...spots[i], y: map.getTerrainHeightAt(spots[i].x, spots[i].z) } : c));
      });
    }

    addBatch(coffeeList, coffee.geo, coffee.mat, false, true, -0.03, 'shrub', coffee.lod);
    addBatch(tintFerns(map.props.ferns), P.ferns, this.windMatLeaf, false, true, -0.03, 'shrub', P.fernsLod);
    addBatch(map.props.tallGrass, grass.geo, grass.mat, false, false, -0.03, 'ground');
    // Rocas angulosas de montaña (165) y cantos rodados de río/laguna con textura 512x512 de erosión/musgo y hundimiento -0.2m en Y
    const rock = use('boulders', this.rockInstancedMat);
    addBatch(isCocora ? groundBoulders(map.props.boulders, rock.geo, map, 0.2) : map.props.boulders, rock.geo, rock.mat, true, true, -0.2, 'cover');
    addBatch((map.props.riverCobbles || []).map((c) => ({ ...c, colorHex: lighterCobble(c.colorHex) })), P.riverCobbles, this.rockInstancedMat, false, true, -0.2, 'ground');
    addBatch(map.props.riverFoam, P.riverFoam, this.foamInstancedMat, false, false, 0.0, 'ground');
    // Después del agua (también transparente), o el río la taparía
    for (const o of this.foliageGroup.children) if (/** @type {any} */ (o).material === this.foamInstancedMat) o.renderOrder = 1;

    // Obstáculos tácticos con texturas PBR 512x512 rugosas/musgosas (48 muros, 72 cercas, 52 barriles, 46 troncos, sacos y carretas)
    const propShadows = !this.qualityPreset?.lowDetail;
    const along = (list, geo) => (isCocora ? lieLengthwise(list, geo, map) : list);
    addBatch(along(map.props.stoneWalls, this.prototypes.stoneWalls), this.prototypes.stoneWalls, this.stoneWallInstancedMat, propShadows, true);
    addBatch(allCoffeeSacks, this.prototypes.coffeeSacks, this.mossyWoodInstancedMat, propShadows, true);
    addBatch(map.props.barrels, this.prototypes.barrels, this.mossyWoodInstancedMat, propShadows, true);
    addBatch(map.props.woodenCarts, this.prototypes.woodenCarts, this.mossyWoodInstancedMat, propShadows, true);
    addBatch(along(map.props.fences, this.prototypes.fences), this.prototypes.fences, this.mossyWoodInstancedMat, propShadows, true);
    const log = use('fallenLogs', this.mossyWoodInstancedMat);
    addBatch([...along(map.props.fallenLogs || [], log.geo), ...allLogs.slice((map.props.fallenLogs || []).length)], log.geo, log.mat, propShadows, true);

    // Modelos de "Elementos 3D/" instanciados por bloques (bancos, caminos, escalinatas y farolas con anclas de luz)
    const E = this.getElementosFoliage();
    const useElem = (key, fallbackMat = this.sharedInstancedMat) =>
      E[key] ? { geo: E[key].geo, mat: E[key].mat } : { geo: P[key], mat: fallbackMat };

    const benchRustic = useElem('parkBenchesRustic');
    const benchModern = useElem('parkBenchesModern');
    const lampMtn = useElem('streetlightsMountain');
    const lampTwin = useElem('streetlightsTwin');
    const lampLantern = useElem('streetlightsLantern');

    addBatch(map.props.parkBenchesRustic, benchRustic.geo, benchRustic.mat, propShadows, true, 0.0, 'cover');
    addBatch(map.props.parkBenchesModern, benchModern.geo, benchModern.mat, propShadows, true, 0.0, 'cover');
    // (equestrianTrails y mossyPaths no se dibujan: los caminos van pintados en el suelo, terrain.js y trailBranches.js)
    addBatch(map.props.stoneSteps, P.stoneSteps, this.stoneWallInstancedMat, propShadows, true, 0.0, 'shrub');
    addBatch(map.props.streetlightsMountain, lampMtn.geo, lampMtn.mat, propShadows, true, 0.0, 'cover');
    addBatch(map.props.streetlightsTwin, lampTwin.geo, lampTwin.mat, propShadows, true, 0.0, 'cover');
    addBatch(map.props.streetlightsLantern, lampLantern.geo, lampLantern.mat, propShadows, true, 0.0, 'cover');

    // Anclas de iluminación cálida en farolas urbanas (administradas por el pool fijo MAX_ACTIVE_POINT_LIGHTS de lights.js)
    const allStreetlights = [
      ...(map.props.streetlightsTwin || []),
      ...(map.props.streetlightsLantern || []),
      ...(map.props.streetlightsMountain || [])
    ];
    for (const sl of allStreetlights) {
      if (sl.emitLight && this.addLightAnchor) {
        this.addLightAnchor(this.foliageGroup, '#ffd27a', 1.05, 15.0, 1.7, sl.x, sl.y + 4.15, sl.z);
      }
    }

    // Resplandor de noche en la cabeza de cada farola (lampGlow.js); lo prende applyTimeOfDay
    this.lampGlow = buildLampGlow(map.props);
    if (this.lampGlow) {
      this.lampGlow.visible = this.timeOfDay === 'night';
      this.foliageGroup.add(this.lampGlow);
    }
  },

  // Enciende/apaga bloques por distancia y alterna el LOD de los árboles (cada FOLIAGE_STREAM_INTERVAL s).
  // force = true aplica el cambio ya (p. ej. al saltar del avión o al reconstruir el mapa).
  updateFoliageStreaming(viewer, dt, force = false) {
    if (!viewer || !this.foliageTiles || this.foliageTiles.length === 0) return;
    this.foliageStreamTimer -= dt;
    if (!force && this.foliageStreamTimer > 0) return;
    this.foliageStreamTimer = FOLIAGE_STREAM_INTERVAL;

    let ground = 0;
    if (this.mapData) {
      ground = this.mapData.getTerrainHeightAt
        ? this.mapData.getTerrainHeightAt(viewer.x, viewer.z)
        : this.mapData.getGroundHeightAt(viewer.x, viewer.z);
    }
    const agl = Number.isFinite(ground) ? viewer.y - ground : 0;

    // Preset de calidad y detalle dinámico (core/detailScaler.js): la vegetación pequeña se dibuja menos lejos
    const qScale = (this.qualityPreset?.foliageScale ?? 1) * (this.detailScale ?? 1);
    const farTrees = this.qualityPreset?.farTreeRadius ?? 310;
    let visibleTiles = 0;
    for (let i = 0; i < this.foliageTiles.length; i++) {
      const t = this.foliageTiles[i];
      const level = tileDetailLevel(t.tier, t.cx, t.cz, viewer.x, viewer.z, agl, qScale, farTrees, this.qualityPreset?.treeLod ?? 0);
      if (level !== 0) visibleTiles++;
      if (level === t.level) continue;
      t.level = level;
      this.applyFoliageTileVisibility(t);
    }
    this.foliageVisibleTiles = visibleTiles;
  },

  /** Visibilidad final de un bloque: nivel por distancia (streaming/LOD) y oclusión por relieve (visibility.js). */
  applyFoliageTileVisibility(t) {
    this.markInstanceCullingDirty?.();
    const shown = t.occluded !== true;
    if (t.lo) {
      t.hi.visible = shown && t.level === 1;
      // Teléfonos (treeLod): en un bloque cercano cada árbol según su distancia; los de más allá, con el modelo sencillo
      const lod = this.qualityPreset?.treeLod ?? 0;
      t.split = lod > 0 && t.level === 1 ? (t.tier.lodDistance ?? t.tier.phoneLodDistance ?? 0) * lod : 0;
      t.lo.visible = shown && (t.level === 2 || t.split > 0);
    } else {
      t.hi.visible = shown && t.level !== 0;
    }
  }
};
