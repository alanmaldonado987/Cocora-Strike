// client/js/world/terrain.js
// Terreno orgánico por bloques de 80 m (40 celdas) y cauce del río, más los oclusores de cámara usados por el
// anti-clipping de la cámara en 3ra persona.

import * as THREE from 'three';
import {
  CELL_SIZE,
  GRID_SIZE,
  WORLD_SIZE,
  WORLD_HALF,
  WATER_LEVEL,
  LAGOON_CONFIG,
  SURFACE,
  getWaterChannelAt,
  getWaterProfileAt,
  isScenarioMapId
} from '/shared/mapData.js';
import { FORD_Z_COORDS } from '/shared/map/pois.data.js';
import { getSharedToonGradient } from '../player/avatar.js';
import { usesCheapMaterials } from '../core/textureBudget.js';
import { applyTerrainSplat, createSplatAttributes, setTerrainPlotGlsl } from './terrainSplat.js';
import { applyTerrainPbr, terrainPbrReady } from './terrainPbr.js';
import { getCocoraAndeanGrassPbr } from './cocoraVisuals.js';
import { COFFEE_PLOT_GLSL, coffeePlotAt } from './coffeePlots.js';
import { trailBranchAt } from './trailBranches.js';
import { _occSphere, _tmpVecA } from './common.js';
import { ensureBoundsTree, boundsTreeWorkerAvailable, buildBoundsTreeInWorker } from './raycastAccel.js';
import { injectRealRiver, riverDepthAttribute } from './realWater.js';

// ==================== PRESUPUESTO DE RENDER (sin pérdida de calidad) ====================
// Terreno y vegetación se dividen en bloques para que la cámara y la sombra solar solo
// dibujen lo que cae dentro de su volumen. El resultado en pantalla es idéntico.
const TERRAIN_CHUNK_CELLS = 40; // 40 celdas x 2 m = bloques de 80 m

export const terrainMethods = {
  /**
   * Precalcula las esferas envolventes de todas las mallas opacas de terreno y estructuras
   * para el Raycaster de colisión de cámara en 3ra persona (cero allocs por fotograma).
   */
  rebuildCameraOccluders() {
    this.cameraOccluders.length = 0;
    const pendingTrees = new Set();
    this.terrainGroup.updateMatrixWorld(true);
    this.structuresGroup.updateMatrixWorld(true);

    const registerGroup = (group) => {
      group.traverse((obj) => {
        if (!obj.isMesh || obj.isInstancedMesh || obj.userData?.noCameraBlock) return;
        const mat = obj.material;
        if (!mat || Array.isArray(mat) || mat.transparent) return;
        const geo = obj.geometry;
        if (!geo) return;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        if (!geo.boundingBox) geo.computeBoundingBox();
        // Árbol BVH para el rayo de cámara (raycastAccel.js): se arma en tiempo libre (scheduleBoundsTrees);
        // mientras tanto el rayo usa el recorrido normal (más lento, mismo resultado)
        pendingTrees.add(geo);
        _occSphere.copy(geo.boundingSphere).applyMatrix4(obj.matrixWorld);
        this.cameraOccluders.push({
          mesh: obj,
          cx: _occSphere.center.x,
          cz: _occSphere.center.z,
          r: _occSphere.radius
        });
      });
    };

    registerGroup(this.terrainGroup);
    registerGroup(this.structuresGroup);
    this.scheduleBoundsTrees([...pendingTrees]);
  },

  /**
   * Arma los árboles BVH sin parar el juego: en un hilo aparte (raycastAccel.buildBoundsTreeInWorker), una geometría
   * tras otra. Una sola geometría grande no se puede partir y en el hilo principal eran tareas de ~1 s al entrar a la
   * partida. Sin hilo (navegador sin Worker, o el trabajador no cargó), de a poco en ratos libres como antes.
   * @param {THREE.BufferGeometry[]} geometries
   */
  scheduleBoundsTrees(geometries) {
    const queue = (this.boundsTreeQueue = geometries);
    const idle = typeof requestIdleCallback === 'function'
      ? (fn) => requestIdleCallback(fn, { timeout: 200 })
      : (fn) => setTimeout(fn, 16);
    const work = (deadline) => {
      if (this.boundsTreeQueue !== queue) return; // llegó otro mapa
      // Todo el tiempo libre que ofrezca el navegador (al menos 8 ms por tanda)
      const until = performance.now() + Math.max(8, deadline?.timeRemaining ? deadline.timeRemaining() : 0);
      while (queue.length > 0 && performance.now() < until) ensureBoundsTree(queue.pop());
      if (queue.length > 0) idle(work);
    };
    if (queue.length === 0) return;
    if (!boundsTreeWorkerAvailable()) {
      idle(work);
      return;
    }
    // Cada geometría sigue en la cola hasta tener su árbol: flushBoundsTrees arma en el acto las que falten
    const next = () => {
      if (this.boundsTreeQueue !== queue || queue.length === 0) return;
      const geometry = queue[queue.length - 1];
      buildBoundsTreeInWorker(geometry).then((ok) => {
        if (this.boundsTreeQueue !== queue) return;
        if (!ok) {
          if (!boundsTreeWorkerAvailable()) {
            idle(work); // el hilo se cayó: lo que queda, en ratos libres
            return;
          }
          ensureBoundsTree(geometry); // el hilo no sirve para esta (posiciones intercaladas): aquí mismo
        }
        const i = queue.lastIndexOf(geometry);
        if (i >= 0) queue.splice(i, 1);
        next();
      });
    };
    next();
  },

  /** Arma ya todos los árboles pendientes (pruebas y herramientas de medición). */
  flushBoundsTrees() {
    const queue = this.boundsTreeQueue || [];
    while (queue.length > 0) ensureBoundsTree(queue.pop());
  },

  /**
   * Llena outMeshes (sin asignar memoria) con las mallas opacas cercanas al pivote de cámara.
   */
  collectCameraOccludersNear(x, z, searchRadius, outMeshes) {
    outMeshes.length = 0;
    const list = this.cameraOccluders;
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (!entry.mesh.visible || (entry.mesh.parent && !entry.mesh.parent.visible)) continue;
      const dx = entry.cx - x;
      const dz = entry.cz - z;
      const lim = entry.r + searchRadius;
      if (dx * dx + dz * dz <= lim * lim) {
        outMeshes.push(entry.mesh);
      }
    }
    return outMeshes;
  },

  buildOrganicTerrainAndRiver(map) {
    const V = GRID_SIZE + 1;
    // Escenario del modo Resurgimiento (llanura por encima del río global de shared/math.js): ni orillas ni agua
    const riverless = isScenarioMapId(map.mapId);
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, GRID_SIZE, GRID_SIZE);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position;
    const colors = new Float32Array(posAttr.count * 3);
    // Pesos de texturas por vértice (calles, senderos, arena, lecho, roca, tierra, pasto): ver terrainSplat.js
    const splat = createSplatAttributes(posAttr.count);
    const SPLAT_A = { [SURFACE.TOWN_COBBLESTONE]: 0, [SURFACE.DIRT_TRAIL]: 1, [SURFACE.RIVER_SAND]: 2, [SURFACE.RIVER_BED]: 3 };
    const SPLAT_B = { [SURFACE.ROCK_CLIFF]: 0, [SURFACE.RUINS_STONE]: 0, [SURFACE.CAVE_ROCK]: 0, [SURFACE.COFFEE_TERRACE]: 1, [SURFACE.LUMBER_EARTH]: 1, [SURFACE.SCORCHED_EARTH]: 1 };
    const tmpCol = new THREE.Color();
    const rockCol = new THREE.Color('#968f84');
    const mossyRockCol = new THREE.Color('#6f7a50');
    const oliveGrassCol = new THREE.Color('#648d34');
    const wetRedEarthCol = new THREE.Color('#8c4c30');
    const branchCol = new THREE.Color();
    const wetSandCol = new THREE.Color('#b9a67f');

    const palette = {
      [SURFACE.GRASS_VALLEY]: new THREE.Color('#47923c'),
      [SURFACE.GRASS_MOUNTAIN]: new THREE.Color('#2f7238'),
      [SURFACE.COFFEE_TERRACE]: new THREE.Color('#4b3a22'),
      [SURFACE.DIRT_TRAIL]: new THREE.Color('#a85f3c'),
      [SURFACE.ROCK_CLIFF]: new THREE.Color('#948d83'),
      [SURFACE.RIVER_SAND]: new THREE.Color('#d8c79c'),
      [SURFACE.RIVER_BED]: new THREE.Color('#4f8488'),
      [SURFACE.TOWN_COBBLESTONE]: new THREE.Color('#9199a1'),
      [SURFACE.LUMBER_EARTH]: new THREE.Color('#7a5335'),
      [SURFACE.RUINS_STONE]: new THREE.Color('#798288'),
      [SURFACE.CAVE_ROCK]: new THREE.Color('#465058'),
      [SURFACE.SCORCHED_EARTH]: new THREE.Color('#382c25')
    };

    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i);
      const wz = posAttr.getZ(i);
      const vx = Math.max(0, Math.min(GRID_SIZE, Math.round((wx + WORLD_HALF) / CELL_SIZE)));
      const vz = Math.max(0, Math.min(GRID_SIZE, Math.round((wz + WORLD_HALF) / CELL_SIZE)));

      const h = map.heightGrid[vz * V + vx];
      // La terraza de café se dibuja como potrero y, dentro de su parcela, con los surcos del shader (coffeePlots.js)
      const coffee = !riverless && map.surfaceGrid[vz * V + vx] === SURFACE.COFFEE_TERRACE;
      const edgeDist = WORLD_HALF - Math.max(Math.abs(wx), Math.abs(wz));
      // En el borde del valle la ladera es potrero con escarpes sueltos, no una franja de piedra seguida
      const rim = !riverless && edgeDist < 60;
      const scarp = Math.sin(wx * 0.047 + Math.cos(wz * 0.031) * 2.1) + Math.sin(wz * 0.053 - Math.cos(wx * 0.027) * 1.9);
      let surf = coffee ? SURFACE.GRASS_VALLEY : map.surfaceGrid[vz * V + vx];
      if (rim && surf === SURFACE.ROCK_CLIFF) surf = SURFACE.GRASS_MOUNTAIN;
      posAttr.setY(i, h);

      tmpCol.copy(palette[surf] || palette[SURFACE.GRASS_VALLEY]);
      const wp = getWaterProfileAt(wx, wz);
      // Capa principal de la superficie
      const sa = i * 4;
      if (SPLAT_A[surf] !== undefined) splat.a[sa + SPLAT_A[surf]] = 1;
      else if (SPLAT_B[surf] !== undefined) splat.b[sa + SPLAT_B[surf]] = 1;
      else splat.b[sa + 2] = 1; // pasto (valle o montaña)

      // Variación tonal orgánica del pasto andino (esmeralda <-> oliva soleado)
      if (!riverless) {
        if (surf === SURFACE.GRASS_VALLEY || surf === SURFACE.GRASS_MOUNTAIN) {
          const olivePatch = 0.5 + 0.5 * Math.sin(wx * 0.032 - wz * 0.028 + Math.cos(wz * 0.019) * 1.8);
          tmpCol.lerp(oliveGrassCol, olivePatch * 0.42);
          if (coffeePlotAt(wx, wz, 3)) splat.b[sa + 3] = 1;
        } else if (surf === SURFACE.DIRT_TRAIL) {
          // Senderos de tierra rojiza húmeda con variación de piedras
          const wetMud = 0.5 + 0.5 * Math.sin(wx * 0.21 + wz * 0.19);
          tmpCol.lerp(wetRedEarthCol, wetMud * 0.38);
        }
      }

      // Mezcla orgánica gradual en la ribera y bordes húmedos rojizos de los 2 vados (z = -128 y z = 122)
      if (!riverless && wp.active && wp.distFromEdge >= -1.2 && wp.distFromEdge < 10.5 && surf !== SURFACE.TOWN_COBBLESTONE) {
        const nearFord = FORD_Z_COORDS.some((fz) => Math.abs(wz - fz) < 16);
        const wetFactor = Math.max(0, Math.min(1, 1 - (wp.distFromEdge + 1.2) / 5.4));
        if (wetFactor > 0) {
          tmpCol.lerp(nearFord ? wetRedEarthCol : wetSandCol, wetFactor * (nearFord ? 0.46 : 0.5));
          splat.a[sa + (nearFord ? 1 : 3)] = Math.max(splat.a[sa + (nearFord ? 1 : 3)], wetFactor);
        }
        if (wp.distFromEdge > 2.8 && surf === SURFACE.GRASS_VALLEY) {
          const sandBlend = Math.max(0, 1 - (wp.distFromEdge - 2.8) / 5.8);
          tmpCol.lerp(nearFord ? palette[SURFACE.DIRT_TRAIL] : palette[SURFACE.RIVER_SAND], sandBlend * 0.48);
          splat.a[sa + (nearFord ? 1 : 2)] = Math.max(splat.a[sa + (nearFord ? 1 : 2)], sandBlend * 0.82);
        }
      }
      // Roca gris-musgosa en las laderas escarpadas de los 3 cerros (Morrogacho, Peñón del Cóndor, Farallón Cafetero)
      // y en los farallones perimetrales que enmarcan el valle
      const slope = map.getSlopeAt(wx, wz);
      const rockStart = rim ? 1.05 - Math.max(-1, scarp) * 0.5 : 0.38;
      if (slope > rockStart && h > WATER_LEVEL + 1.0 && surf !== SURFACE.CAVE_ROCK && surf !== SURFACE.SCORCHED_EARTH) {
        const rf = Math.min(1, (slope - rockStart) * 1.75);
        const mossPatch = 0.5 + 0.5 * Math.sin(wx * 0.11 - wz * 0.09);
        tmpCol.lerp(mossPatch > 0.46 && slope < 0.76 ? mossyRockCol : rockCol, rf);
        splat.b[sa] = Math.max(splat.b[sa], rf);
      }
      // Ramales de las casas, puentes y vados (trailBranches.js): empedrado en la puerta y luego tierra rojiza
      if (!riverless && surf !== SURFACE.TOWN_COBBLESTONE && surf !== SURFACE.DIRT_TRAIL) {
        const branch = trailBranchAt(map, wx, wz);
        if (branch.weight > 0) {
          const keep = 1 - branch.weight;
          for (let k = 0; k < 4; k++) splat.a[sa + k] *= keep;
          splat.b[sa] *= keep;
          splat.b[sa + 1] *= keep;
          splat.b[sa + 3] *= keep;
          splat.a[sa] += branch.weight * branch.paved;
          splat.a[sa + 1] += branch.weight * (1 - branch.paved);
          branchCol.copy(palette[SURFACE.DIRT_TRAIL]).lerp(wetRedEarthCol, 0.2 + 0.18 * Math.sin(wx * 0.21 + wz * 0.19)).lerp(palette[SURFACE.TOWN_COBBLESTONE], branch.paved);
          tmpCol.lerp(branchCol, branch.weight);
        }
      }
      // El pasto cede su peso a lo que tenga encima (roca, arena, barro): si no, sus hojas se veían también sobre la roca
      if (splat.b[sa + 2] > 0) {
        const over = Math.max(splat.a[sa] + splat.a[sa + 1], splat.a[sa + 2], splat.a[sa + 3], splat.b[sa]);
        splat.b[sa + 2] = Math.max(0, 1 - over);
      }
      const variation = Math.sin(wx * 0.09 + wz * 0.07) * 0.03 + Math.min(0.10, h * 0.0022);
      colors[i * 3] = Math.max(0, Math.min(1, tmpCol.r + variation * 0.6));
      colors[i * 3 + 1] = Math.max(0, Math.min(1, tmpCol.g + variation));
      colors[i * 3 + 2] = Math.max(0, Math.min(1, tmpCol.b + variation * 0.5));
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('splatA', new THREE.BufferAttribute(splat.a, 4));
    geo.setAttribute('splatB', new THREE.BufferAttribute(splat.b, 4));
    geo.computeVertexNormals();

    // Terreno PBR (terrainPbr.js o respaldo procedural CanvasTexture 512x512 con bumpMap/roughnessMap); ?toon usa el toon
    let terrainMat;
    setTerrainPlotGlsl(COFFEE_PLOT_GLSL);
    if (terrainPbrReady()) {
      terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
      applyTerrainPbr(terrainMat);
    } else if (!usesCheapMaterials() && !(globalThis.location?.search ?? '').includes('toon')) {
      const grassPbr = getCocoraAndeanGrassPbr();
      terrainMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        bumpMap: grassPbr.bumpRough,
        bumpScale: 0.14,
        roughnessMap: grassPbr.bumpRough,
        roughness: 0.92,
        metalness: 0.02
      });
      applyTerrainSplat(terrainMat);
    } else {
      terrainMat = new THREE.MeshToonMaterial({
        vertexColors: true,
        gradientMap: getSharedToonGradient()
      });
      applyTerrainSplat(terrainMat);
    }
    // Terreno en bloques de 80 m que comparten los mismos atributos (posición, normal, color):
    // misma malla y mismas normales que antes, pero la cámara y la sombra solar descartan los
    // bloques fuera de su volumen en vez de procesar los ~205k triángulos completos.
    const fullIndex = geo.index.array;
    const posArr = geo.attributes.position.array;
    // Escenario: solo las celdas dentro de su suelo (map.groundHalf); fuera no hay nada que ver
    // y un mapa con drawGround: false (el barco: su cubierta la dibuja shipModel.js y fuera está el mar) no dibuja nada
    const groundHalf = map.drawGround === false ? 0 : map.groundHalf ?? WORLD_HALF;
    const cellIn = (i) => {
      const lo = i * CELL_SIZE - WORLD_HALF;
      return lo + CELL_SIZE > -groundHalf && lo < groundHalf;
    };
    for (let cz0 = 0; cz0 < GRID_SIZE; cz0 += TERRAIN_CHUNK_CELLS) {
      for (let cx0 = 0; cx0 < GRID_SIZE; cx0 += TERRAIN_CHUNK_CELLS) {
        const czEnd = Math.min(GRID_SIZE, cz0 + TERRAIN_CHUNK_CELLS);
        const cxEnd = Math.min(GRID_SIZE, cx0 + TERRAIN_CHUNK_CELLS);
        const chunkIndex = new Uint32Array((czEnd - cz0) * (cxEnd - cx0) * 6);
        const box = new THREE.Box3();
        let k = 0;
        for (let iy = cz0; iy < czEnd; iy++) {
          if (!cellIn(iy)) continue;
          for (let ix = cx0; ix < cxEnd; ix++) {
            if (!cellIn(ix)) continue;
            const base = (iy * GRID_SIZE + ix) * 6; // PlaneGeometry: 6 índices por celda
            for (let n = 0; n < 6; n++) {
              const vi = fullIndex[base + n];
              chunkIndex[k++] = vi;
              _tmpVecA.set(posArr[vi * 3], posArr[vi * 3 + 1], posArr[vi * 3 + 2]);
              box.expandByPoint(_tmpVecA);
            }
          }
        }
        if (k === 0) continue;
        const chunkGeo = new THREE.BufferGeometry();
        for (const name of Object.keys(geo.attributes)) chunkGeo.setAttribute(name, geo.attributes[name]);
        chunkGeo.setIndex(new THREE.BufferAttribute(k === chunkIndex.length ? chunkIndex : chunkIndex.slice(0, k), 1));
        chunkGeo.boundingBox = box;
        chunkGeo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        const chunkMesh = new THREE.Mesh(chunkGeo, terrainMat);
        chunkMesh.castShadow = true;
        chunkMesh.receiveShadow = true;
        chunkMesh.matrixAutoUpdate = false; // en el origen y quieto
        this.terrainGroup.add(chunkMesh);
      }
    }

    // Sin río: escenarios pequeños y el campo de pruebas (mapa plano)
    if (riverless || map.kind === 'flat') return;
    // Malla continua de superficie de agua para el Río Quindío elevado y su Desembocadura / Laguna Andina nadable
    const zSegs = 230;
    const xSegs = 14;
    const zMin = -WORLD_HALF;
    const zMax = Math.min(WORLD_HALF, LAGOON_CONFIG.endZ + 5.5);
    const riverPositions = [];
    const riverUVs = [];
    const riverColors = [];
    const riverRapids = [];
    const shallowCol = new THREE.Color('#8ff0e6');
    const midTurquoiseCol = new THREE.Color('#2fc4cf');
    const deepCol = new THREE.Color('#1391a8');
    const rapidFoamCol = new THREE.Color('#f4fcff');
    const waterCol = new THREE.Color();
    const riverIndices = [];
    const colsPerRow = xSegs + 1;

    for (let s = 0; s <= zSegs; s++) {
      const t = s / zSegs;
      const wz = zMin + t * (zMax - zMin);
      const ch = getWaterChannelAt(wz);
      const asymOffset = ch.lagoonFactor * (4.2 * Math.sin((wz - 210) * 0.045));
      const cx = ch.centerX + asymOffset;
      const halfWidth = ch.active ? ch.halfWidth + 1.45 : 0.0;
      // Franjas de espuma blanca en los 2 vados (z = -128 y z = 122) y rápidos rocosos de estrechamiento
      let rapidBoost = 0;
      for (const fz of FORD_Z_COORDS) {
        const df = Math.abs(wz - fz);
        if (df < 11.5) rapidBoost = Math.max(rapidBoost, (1 - df / 11.5) * 0.72);
      }
      if (ch.lagoonFactor < 0.08) {
        const riffle = Math.sin(wz * 0.085 + 1.4) * Math.cos(wz * 0.052 - 0.6);
        if (riffle > 0.58) rapidBoost = Math.max(rapidBoost, (riffle - 0.58) * 1.15);
      }

      for (let uIdx = 0; uIdx <= xSegs; uIdx++) {
        const u = uIdx / xSegs;
        const wx = cx + (u * 2 - 1) * halfWidth;
        riverPositions.push(wx, WATER_LEVEL + 0.02, wz);
        riverUVs.push(u * (1 + ch.lagoonFactor * 2.4), t * 33);
        // Profundidad aparente: azul-turquesa cristalino con orillas translúcidas y espuma blanca en rápidos/vados
        const edge = Math.abs(u * 2 - 1);
        const depth = Math.min(1, (1 - edge * edge) * (1 + ch.lagoonFactor * 0.6));
        if (depth < 0.52) waterCol.copy(shallowCol).lerp(midTurquoiseCol, depth / 0.52);
        else waterCol.copy(midTurquoiseCol).lerp(deepCol, (depth - 0.52) / 0.48);
        const foam = Math.min(1, rapidBoost * (0.55 + 0.45 * Math.sin(u * Math.PI * 3 + wz * 0.35)) + Math.max(0, edge - 0.82) * 2.1);
        if (foam > 0.02) waterCol.lerp(rapidFoamCol, foam * 0.82);
        riverRapids.push(rapidBoost);
        riverColors.push(waterCol.r, waterCol.g, waterCol.b, Math.min(0.96, 0.46 + depth * 0.44 + foam * 0.32));
      }

      if (s < zSegs) {
        const row0 = s * colsPerRow;
        const row1 = (s + 1) * colsPerRow;
        for (let uIdx = 0; uIdx < xSegs; uIdx++) {
          const a = row0 + uIdx;
          const b = a + 1;
          const c = row1 + uIdx;
          const d = c + 1;
          riverIndices.push(a, c, b, b, c, d);
        }
      }
    }

    const riverGeo = new THREE.BufferGeometry();
    riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(riverPositions, 3));
    riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(riverUVs, 2));
    riverGeo.setAttribute('color', new THREE.Float32BufferAttribute(riverColors, 4));
    riverGeo.setAttribute('aRiver', riverDepthAttribute(riverPositions, riverRapids, (x, z) => map.getTerrainHeightAt(x, z)));
    riverGeo.setIndex(riverIndices);
    riverGeo.computeVertexNormals();

    // Agua andina azul-turquesa cristalina (Y = 12,4 m) con UV scrolling continuo hacia el sur (+Z), bump/roughness 512x512 y espuma
    const riverMat = new THREE.MeshStandardMaterial({
      map: this.riverFlowTexture,
      bumpMap: usesCheapMaterials() ? null : this.riverBumpRoughTexture || null,
      bumpScale: 0.09,
      roughnessMap: usesCheapMaterials() ? null : this.riverBumpRoughTexture || null,
      normalMap: this.waterNormalTexture || null,
      normalScale: new THREE.Vector2(0.58, 0.58),
      color: '#f2ffff',
      vertexColors: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      roughness: 0.14,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    // La textura multiplica el color del agua: sin esto sus bandas de espuma salían turquesa. Más espuma en los rápidos
    riverMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  #ifdef USE_MAP
    float foam = smoothstep(0.62, 0.98, sampledDiffuseColor.r) * mix(0.42, 1.0, smoothstep(0.12, 0.6, vColor.r));
    diffuseColor = mix(diffuseColor, vec4(0.93, 0.98, 1.0, 0.97), foam);
  #endif`
      );
      injectRealRiver(shader, this.windUniform);
    };
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.receiveShadow = true;
    riverMesh.matrixAutoUpdate = false;
    this.terrainGroup.add(riverMesh);
  }
};
