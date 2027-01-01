// client/js/world/world.js
// Mundo 3D Cel-Shaded / Low-Poly (VoxelWorld): grupos de escena, construcción del mapa desde la semilla compartida,
// liberación de recursos y actualización por fotograma. La lógica está repartida en mixins de client/js/world/:
// materials, foliage, lights, sky, terrain, structures, aircraft, loot, wildlife y effects (agua en water.js).

import * as THREE from 'three';
import { isSharedCocoraResource } from './cocoraAssets.js';
import { syncAvatarLod, soldierPixels } from '../player/avatarLod.js';
import { isSharedArmasV1Geometry, isSharedArmasV1Material } from '../models/armasV1.js';
import { isSharedAircraftGeometry, isSharedAircraftMaterial } from '../models/avionesShared.js';
import { generateMapSteps, mapKey, isScenarioMapId, sanitizeMapId, isMaleconMapId, damp, attachPhysicsWorld, disposePhysicsWorld } from '/shared/mapData.js';
import { buildScenarioPieces } from './scenarioPieces.js';
import { buildPuebloGround } from './puebloTown.js';
import { releasePuebloTextures } from './puebloTextures.js';
import { containersMethods } from './containers.js';
import { buildPerimeterFence } from './perimeterFence.js';
import { buildShipModel, shipMethods } from './shipModel.js';
import { buildSeaPlane } from './seaPlane.js';
import { freezeMatrices, skipMatrixWhileHidden } from '../core/matrixPolicy.js';
import { mixMethods } from '../core/mixin.js';
import { ServerClock } from '../net/interpolation.js';
import { aircraftMethods } from './aircraft.js';
import { _tmpEuler, _tmpQuatB } from './common.js';
import { effectMethods } from './effects.js';
import { destructibleHouseMethods } from './destructibleHouses.js';
import { maleconWorldMethods } from './maleconLoader.js';
import { maleconCullingMethods } from './maleconCulling.js';
import { horizonLandscapeMethods } from './horizonLandscape.js';
import { christmasTreeMethods } from './christmasTree.js';
import { droneMethods } from './drones.js';
import { bridgeMethods } from './bridges.js';
import { foliageMethods } from './foliage.js';
import { lightMethods } from './lights.js';
import { lootMethods } from './loot.js';
import { materialMethods } from './materials.js';
import { skyBodiesMethods } from './skyBodies.js';
import { skyMethods } from './sky.js';
import { structureMethods } from './structures.js';
import { terrainMethods } from './terrain.js';
import { testFieldWorldMethods } from './testField.js';
import { visibilityMethods } from './visibility.js';
import { createSlicer } from '../core/yieldToMain.js';
import { wildlifeMethods } from './wildlife.js';

// Militares caídos junto al helicóptero: hasta dónde se dibujan (m). Miden 1,8 m; de lejos van con menos caras (avatarLod.js)
const FALLEN_SOLDIER_DRAW_M = 260;
const FALLEN_SOLDIER_DRAW_LOW_M = 90;

export class VoxelWorld {
  /**
   * @param {THREE.Scene} scene
   * @param {{ deferAircraft?: boolean }} [opts] deferAircraft: los aviones no se arman aquí; quien crea el mundo llama
   *   después a initAircraft() (el arranque del juego cede el hilo entre una cosa y la otra, para no ir de un tirón)
   */
  constructor(scene, { deferAircraft = false } = {}) {
    this.scene = scene;
    this.mapData = null;
    /** Con qué se dibuja desde arriba el césped del Malecón (maleconLawn.js); lo pone main.js. */
    this.lawnRenderer = null;

    this.terrainGroup = new THREE.Group();
    this.structuresGroup = new THREE.Group();
    this.foliageGroup = new THREE.Group();
    this.wildlifeGroup = new THREE.Group();
    this.lootGroup = new THREE.Group();
    this.poolGroup = new THREE.Group();

    this.scene.add(
      this.terrainGroup,
      this.structuresGroup,
      this.foliageGroup,
      this.wildlifeGroup,
      this.lootGroup,
      this.poolGroup
    );
    // Contenedores en el origen que nunca se mueven: lo que cuelga de ellos recalcula su matriz solo si cambia
    for (const g of [this.terrainGroup, this.structuresGroup, this.foliageGroup, this.wildlifeGroup, this.lootGroup, this.poolGroup]) {
      freezeMatrices(g);
    }

    // Cuánto tarda cada parte de crear el mundo (ms): se hace de un tirón al abrir el juego, con la pantalla de carga
    // puesta, y es el tramo más largo del arranque. Se lee en window.__boot.mundo
    /** @type {Record<string, number>} */
    this.initTimings = {};
    const timed = (name, fn) => {
      const t = performance.now();
      const r = fn();
      this.initTimings[name] = Math.round(performance.now() - t);
      return r;
    };

    // Caché de materiales y geometrías compartidas (ver world/materials.js)
    timed('materiales', () => this.initSharedMaterialCache());

    this.lootMeshes = new Map();
    this.lootItemsData = new Map();
    this.wildlifeEntries = new Map();
    this.wildlifeClock = new ServerClock();
    this.doorVisuals = new Map();
    this.windowVisuals = new Map();

    // Estado atmosférico dinámico:
    // - Niebla andina gris-azulada suave -> Niebla púrpura oscura en tormenta
    // - Transición cálida de incendio (ámbar/anaranjado humeante + cenizas/brasas) a < 45m del AH-64D siniestrado
    this.stormAtmosphereFactor = 0;
    this.crashAtmosphereFactor = 0;
    this.clearSkyColor = new THREE.Color('#a6cbe4');
    this.stormSkyColor = new THREE.Color('#261338');
    this.crashSkyColor = new THREE.Color('#582814');
    this.clearFogColor = new THREE.Color('#a6cbe4');
    this.stormFogColor = new THREE.Color('#261338');
    this.crashFogColor = new THREE.Color('#582814');
    this.baseHemiSky = new THREE.Color('#eef8ff');
    this.baseHemiGround = new THREE.Color('#3a5f41');
    this.crashHemiSky = new THREE.Color('#ffb273');
    this.crashHemiGround = new THREE.Color('#4a2615');
    this.baseSunColor = new THREE.Color('#fff2c4');
    this.crashSunColor = new THREE.Color('#ff9d52');
    this.hemiLight = null;
    this.sunLight = null;
    this.stormParticles = null;
    this.crashAshParticles = null;
    this.heliSmokeAccum = 0;
    this.heliAnimState = null;
    this.aircraftRigs = null;
    this.activeAircraftId = 'ac130';
    this.cameraOccluders = [];

    // Buffer reutilizable sin allocs para detección contextual [E]
    this._interactResult = { kind: null, id: null, promptText: '' };

    // InstancedMesh global de Nubes Dispersas (1 único draw call para todo el cielo)
    this.cloudClusters = [];
    this.cloudInstancedMesh = null;

    // Object Pools fijos (Cero new THREE.* por disparo, derrape, curación, humo/fuego, cristales o puertas)
    this.particlePool = [];
    this.particleCursor = 0;
    this.tracerPool = [];
    this.tracerCursor = 0;

    this.planeInitialized = false;
    this.lastPlaneServerRef = null;
    this.planeServerPredPos = new THREE.Vector3();
    this.planeSmoothPos = new THREE.Vector3();
    this.planeVelocity = new THREE.Vector3();
    this.planeSmoothQuat = new THREE.Quaternion();
    this.planeSmoothYaw = 0;

    timed('lucesNubesPools', () => this.initLightingInstancedCloudsAndPools());
    timed('cielo', () => this.initSkyBodies());
    this.planeMesh = null;
    if (!deferAircraft) this.initAircraft();

    this.stormMesh = this.createStormCylinder();
    this.scene.add(this.stormMesh);
  }

  /**
   * Arma los dos aviones con su tripulación (~0,5 s en una gráfica integrada). Va dentro del constructor salvo que se
   * pida aparte (deferAircraft): el arranque del juego lo llama tras ceder el hilo. Antes de esto no hay planeMesh.
   */
  initAircraft() {
    if (this.planeMesh) return;
    const t = performance.now();
    this.planeMesh = this.createPlaneModel();
    this.initTimings.aviones = Math.round(performance.now() - t);
    this.planeMesh.visible = false;
    // ~580 piezas (los dos aviones con su tripulación): fuera de la fase de avión está oculto y nadie lo lee
    skipMatrixWhileHidden(this.planeMesh);
    this.scene.add(this.planeMesh);
    // Mismo orden en la escena que siempre: los aviones antes que el cilindro de la zona
    if (this.stormMesh) {
      this.scene.remove(this.stormMesh);
      this.scene.add(this.stormMesh);
    }
  }

  disposeObjectTree(obj) {
    if (!obj) return;
    obj.traverse((child) => {
      // Esqueleto propio (animales con huesos automáticos, quadrupedRig.js): su textura de huesos
      if (child.isSkinnedMesh) child.skeleton?.dispose();
      if (
        child.geometry &&
        !this.sharedGeometries.has(child.geometry) &&
        !isSharedArmasV1Geometry(child.geometry) &&
        !isSharedAircraftGeometry(child.geometry) &&
        !isSharedCocoraResource(child.geometry)
      ) {
        child.geometry.dispose();
      }
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (
            !m ||
            this.sharedMaterials.has(m) ||
            isSharedArmasV1Material(m) ||
            isSharedAircraftMaterial(m) ||
            isSharedCocoraResource(m)
          ) {
            continue;
          }
          if (m.map && m.map !== this.waterTexture && m.map.isCanvasTexture && child.isSprite) {
            m.map.dispose();
          }
          m.dispose();
        }
      }
    });
  }

  clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children.pop();
      this.disposeObjectTree(child);
    }
  }

  /**
   * Construye el mundo del mapa `seed` de una vez (al iniciar o volver al lobby).
   * @returns {any} mapData
   */
  buildFromSeed(seed, mapId = 'cocora') {
    const cleanMapId = sanitizeMapId(mapId);
    const token = (this._buildToken = (this._buildToken || 0) + 1); // cancela una construcción por pasos en curso
    for (const phase of this.buildPhases(seed, cleanMapId)) phase.run();
    if (isMaleconMapId(cleanMapId)) {
      this._maleconReadyPromise = this.buildMaleconWorld(this.mapData, token)
        .then(() => {
          if (this._buildToken !== token) return;
          this.rebuildCameraOccluders();
          this.builtSeed = seed;
          this.builtMapKey = mapKey(seed, cleanMapId);
        })
        .catch((err) => {
          console.warn('[maleconLoader] error ensamblando Gran Malecón:', err);
        });
    }
    return this.mapData;
  }

  /**
   * Igual que buildFromSeed, pero cede el hilo principal entre fases (al cargar la página): la página se
   * pinta y responde en vez de quedar congelada ~4 s seguidos.
   * @param {number} seed
   * @param {string} [mapId] el valle ('cocora'), el Gran Malecón o un escenario del modo Resurgimiento
   * @param {(fraction: number) => void} [onProgress] fracción 0..1 de fases terminadas (pantalla de carga)
   * @returns {Promise<any>} mapData
   */
  async buildFromSeedAsync(seed, mapId = 'cocora', onProgress = null) {
    const cleanMapId = sanitizeMapId(mapId);
    const token = (this._buildToken = (this._buildToken || 0) + 1);
    const phases = [...this.buildPhases(seed, cleanMapId)];
    let donePhases = 0;
    // Tramos de 12 ms con una cesión que deja pintar (yieldToMain.js createSlicer): con scheduler.yield() en cada paso
    // la pantalla de carga se actualizaba una vez por segundo
    const slicer = createSlicer(12);
    for (const phase of phases) {
      // Las fases que son generadores (mapa, estructuras) ceden también entre sus pasos
      const steps = phase.steps();
      while (!steps.next().done) {
        if ((await slicer.tick()) && this._buildToken !== token) return null; // otra construcción la reemplazó
      }
      await slicer.tick();
      if (this._buildToken !== token) return null;
      onProgress?.(++donePhases / (phases.length + (isMaleconMapId(cleanMapId) ? 1 : 0)));
    }
    if (isMaleconMapId(cleanMapId)) {
      await this.buildMaleconWorld(this.mapData, token);
      if (this._buildToken !== token) return null;
      this.rebuildCameraOccluders();
      this.builtSeed = seed;
      this.builtMapKey = mapKey(seed, cleanMapId);
      onProgress?.(1);
    }
    // Escenario: con la pantalla de carga puesta se espera a sus casas o contenedores (si no, aparecían ya jugando)
    if (isScenarioMapId(cleanMapId)) {
      await this._scenarioReady;
      if (this._buildToken !== token) return null;
    }
    return this.mapData;
  }

  /**
   * Piezas del escenario (scenarioPieces.js): cargan aparte; si mientras tanto se arma otro mapa, no se agregan.
   * @param {any} map
   */
  startScenarioPieces(map) {
    // Reja del borde (en el acto; las piezas del GLB y, en el carguero, el barco llegan después)
    const fence = buildPerimeterFence(map);
    if (fence) this.structuresGroup.add(fence);
    const token = this._buildToken;
    const group = new THREE.Group();
    group.name = 'escenario';
    const isCurrent = () => this._buildToken === token && this.mapData === map;
    this._scenarioReady = Promise.all([buildScenarioPieces(group, map, { world: this }), buildShipModel(this, group, map, isCurrent)])
      .then(([, ship]) => {
        if (this._buildToken !== token || this.mapData !== map) {
          this.disposeObjectTree(group);
          return;
        }
        this.containersView = group.userData.containersView ?? null;
        this.shipView = ship;
        this.structuresGroup.add(group);
        this.rebuildCameraOccluders();
      })
      .catch((err) => console.error('[world] no se pudo dibujar el escenario:', err));
  }

  /** ¿Ya está armado (del todo) el mundo de esa semilla y ese mapa? */
  isBuilt(seed, mapId = 'cocora') {
    if (this.builtMapKey !== mapKey(seed, mapId)) return false;
    // El Gran Malecón cuenta cuando ya tiene sus modelos
    const id = sanitizeMapId(mapId);
    return !isMaleconMapId(id) || Boolean(this.maleconState?.ready && this.maleconState?.mapId === id);
  }

  /** Fases de construcción; los tiempos (ms) quedan en this.buildTimings. */
  buildPhases(seed, mapId = 'cocora') {
    const cleanMapId = sanitizeMapId(mapId);
    const scenario = isScenarioMapId(cleanMapId);
    const timings = (this.buildTimings = {});
    // Una fase es una función o un generador (cede entre pasos); el tiempo medido es el de trabajo, sin esperas
    const phase = (name, fn) => ({
      *steps() {
        let t = performance.now();
        const r = fn();
        let spent = performance.now() - t;
        if (r && typeof r.next === 'function') {
          for (;;) {
            t = performance.now();
            const s = r.next();
            spent += performance.now() - t;
            if (s.done) break;
            yield;
          }
        }
        timings[name] = Math.round(spent);
      },
      run() {
        const steps = this.steps();
        while (!steps.next().done);
      }
    });
    const basePhases = [
      phase('limpiar', () => {
        this.builtSeed = null;
        this.builtMapKey = null;
        this.containersView = null;
        this.shipView = null;
        this.sea?.userData.disposeTextures?.();
        this.sea = null;
        this.clearContainerSheets();
        releasePuebloTextures();
        this.puebloLights = null;
        this.lampGlow = null;
        this.dhNightLights = null;
        this.maleconState = null;
        this.horizonCuller = null;
        this.horizonEntries = [];
        this.foliageTiles = [];
        this.clearGroup(this.terrainGroup);
        this.clearGroup(this.structuresGroup);
        this.clearGroup(this.foliageGroup);
        // Retirar también el anillo de montañas/panorama de Cocora (vive directo en this.scene)
        this.disposeHorizonLandscape?.();
        this.doorVisuals.clear();
        this.windowVisuals.clear();
        // Lo que el mapa anterior dejó fuera de los grupos o en referencias (si no, al pasar del Cocora al Malecón
        // seguían a la vista los militares caídos y se animaban o recortaban cosas ya liberadas): los caídos viven en la
        // escena y comparten geometría con los avatares (se quitan sin liberar)
        for (const s of this.fallenSoldiers || []) s.removeFromParent();
        this.fallenSoldiers = null;
        this.christmasTreeAnim = null;
        this.heliAnimState = null;
        this.doorBatcher = null;
        this.windowBatcher = null;
        this.dhHouses = [];
        this.dhPieces = [];
        this.resetMapLightAnchors();
        this.planeInitialized = false;
        this.lastPlaneServerRef = null;
        for (let i = 0; i < this.particlePool.length; i++) {
          this.particlePool[i].active = false;
        }
        this.syncParticleBatches();
        for (let i = 0; i < this.tracerPool.length; i++) {
          this.clearTracer(this.tracerPool[i]);
        }
        this.tracerLines.visible = false;
        // Mundo de colisión Rapier del mapa (raycasts exactos); se libera el del mapa anterior
        if (this.mapData) disposePhysicsWorld(this.mapData);
      }),
      phase('mapa', function* () {
        this.mapData = yield* generateMapSteps(seed, cleanMapId);
      }.bind(this)),
      phase('fisica', () => attachPhysicsWorld(this.mapData))
    ];
    if (isMaleconMapId(cleanMapId)) {
      basePhases.push(
        phase('pasto', () => {
          this.groundCover?.disable?.();
        })
      );
      return basePhases;
    }
    return [
      ...basePhases,
      // Cielo, niebla, nubosidad 3D y luz del bioma del mapa (valle, desierto o altamar) y la hora del día elegida en la sala
      phase('atmosfera', () => {
        if (!this.skyBodies) this.initSkyBodies();
        this.applyCloudiness(this.cloudiness || 'auto', seed);
      }),
      phase('pasto', () => {
        this.groundCover.reset(this.mapData, seed);
        this.grassBlades?.reset(seed);
      }),
      phase('terreno', () => this.buildOrganicTerrainAndRiver(this.mapData)),
      // Paisaje de fondo de cada mapa (horizonLandscape.js: arranca donde se acaba el suelo; en el desierto, cerros).
      // Escenario (pueblo): sin las edificaciones del valle; sus piezas llegan del GLB horneado y, al estar, se vuelven
      // a medir los oclusores de la cámara en 3.ª persona
      phase('paisaje', () => {
        this.buildHorizonLandscape(this.mapData);
        // Altamar (el carguero): el mar con las texturas animadas del río
        this.sea = buildSeaPlane(this.mapData, this);
        if (this.sea) this.terrainGroup.add(this.sea);
        const town = buildPuebloGround(this, this.mapData);
        if (town) this.terrainGroup.add(town);
      }),
      phase('estructuras', scenario
        ? () => this.startScenarioPieces(this.mapData)
        : function* () {
          yield* this.buildRealisticStructuresAndPOIsSteps(this.mapData);
          this.buildTestFieldVisuals(this.mapData); // campo de pruebas (mapa plano); en otro mapa no hace nada
        }.bind(this)),
      // (un escenario solo siembra si trae plantas en map.props: el castillo; map.plantProps)
      phase('vegetacion', () => (scenario && !this.mapData.plantProps ? null : this.buildInstancedEnvironment(this.mapData))),
      phase('oclusoresCamara', () => this.rebuildCameraOccluders()),
      phase('horizonte', () => {
        this.buildHorizonCulling(this.mapData);
        this.builtSeed = seed; // al final: un mapa a medio construir nunca cuenta como listo
        this.builtMapKey = mapKey(seed, cleanMapId);
      })
    ];
  }

  /**
   * @param {object} [atmosphereViewer] desde dónde se mira la niebla de la tormenta y del helicóptero (por defecto
   *   viewerPos): muerto y espectando, el jugador que se sigue o la cámara libre, no el cuerpo propio
   */
  update(dt, timeSec, planeState, stormState, viewerPos = null, atmosphereViewer = viewerPos) {
    this.windUniform.value = timeSec;
    this.waterTexture.offset.y -= dt * 0.44;
    // Río: bandas de espuma a ~1,6 m/s (12 m por vuelta de textura)
    this.riverFlowTexture.offset.y = (this.riverFlowTexture.offset.y - dt * 0.13) % 1;
    this.riverBumpRoughTexture.offset.y = this.riverFlowTexture.offset.y;
    // Ondas: avanzan con la corriente algo más lentas que las vetas de espuma y derivan un poco de lado
    if (this.waterNormalTexture) {
      this.waterNormalTexture.offset.y -= dt * 0.3;
      this.waterNormalTexture.offset.x += dt * 0.02;
    }

    // El sol (frustum de sombras) y las luces puntuales se actualizan en updateRenderBudget(),
    // que main.js llama justo antes de renderizar, ya con la cámara del fotograma.

    this.updateChristmasTree(dt, timeSec, viewerPos);
    this.updateDrones(dt);

    // Humo denso ascendente, llamas vivas, chispas recicladas por Object Pool y rotor del AH-64D Apache siniestrado
    if (this.mapData && this.mapData.helicopterWreck) {
      const hw = this.mapData.helicopterWreck;
      // Los militares caídos junto al fuselaje: en cuanto el modelo del soldado esté cargado
      if (!this.fallenSoldiers && hw.fallen?.length) this.placeFallenSoldiers(hw);
      if (this.heliAnimState?.update) {
        this.heliAnimState.update(dt, timeSec);
      }
      if (this.fallenSoldiers && viewerPos) {
        for (const s of this.fallenSoldiers) {
          const d = Math.hypot(viewerPos.x - s.position.x, viewerPos.y - s.position.y, viewerPos.z - s.position.z);
          s.visible = d < (this.qualityPreset?.lowDetail ? FALLEN_SOLDIER_DRAW_LOW_M : FALLEN_SOLDIER_DRAW_M);
          if (s.visible) syncAvatarLod(s.userData.lodAvatar, soldierPixels(d, 72, this.viewHeightPx || 1080));
        }
      }
      const nearHeli = !viewerPos || Math.hypot(viewerPos.x - hw.x, viewerPos.z - hw.z) < 250;
      if (nearHeli) {
        this.heliSmokeAccum += dt;
        if (this.heliSmokeAccum >= 0.075) {
          this.heliSmokeAccum = 0;
          const emitters = this.heliAnimState?.emitterPoints;
          const em =
            emitters && emitters.length > 0
              ? emitters[Math.floor(Math.random() * emitters.length)]
              : { x: hw.x, y: hw.y + 1.6, z: hw.z - 0.4, scale: 1.0 };

          this._acquireParticle(
            em.x + (Math.random() - 0.5) * 0.95,
            em.y + 0.55,
            em.z + (Math.random() - 0.5) * 0.95,
            0.35 + (Math.random() - 0.5) * 0.75,
            2.7 + Math.random() * 1.35,
            (Math.random() - 0.5) * 0.75,
            this.poolMats.darkSmoke,
            2.15,
            -0.35,
            2.35 * (em.scale || 1),
            2.85
          );
          this._acquireParticle(
            em.x + (Math.random() - 0.5) * 0.75,
            em.y + 0.15,
            em.z + (Math.random() - 0.5) * 0.75,
            (Math.random() - 0.5) * 1.35,
            2.1 + Math.random() * 1.9,
            (Math.random() - 0.5) * 1.35,
            Math.random() > 0.34 ? this.poolMats.fireOrange : this.poolMats.sparkGold,
            0.52,
            Math.random() > 0.5 ? -0.8 : 6.5,
            1.55 * (em.scale || 1),
            -1.3
          );
        }
      }
    }

    // Escombros de las casas destructibles y animación del Gran Malecón del Río (río UV + atracciones)
    this.updateDestructibleHouses(dt);
    this.updateContainers(dt, viewerPos);
    this.updateShip(dt, atmosphereViewer || viewerPos);
    this.sea?.userData.sail?.(dt, timeSec);
    this.updateMalecon(dt, viewerPos);

    // Animar giro suave de puertas interactivas abiertas/cerradas de forma continua
    for (const dEntry of this.doorVisuals.values()) {
      if (Math.abs(dEntry.curAngle - dEntry.targetAngle) > 0.005) {
        dEntry.curAngle = damp(dEntry.curAngle, dEntry.targetAngle, 12, dt);
        dEntry.pivot.rotation.y = dEntry.curAngle;
        this.doorBatcher?.update(dEntry.batchIndex);
      }
    }

    // Astros 3D (Sol de día, Luna de noche) y deriva de Nubes 3D (nube_niebla_3d.glb). Si los GLB no cargaron (p. ej.
    // tests en Node), cae de forma transparente al InstancedMesh procedural de bocanadas.
    if (this.skyBodies?.cloudMeshes?.length) {
      this.updateSkyBodies(dt, timeSec, atmosphereViewer || viewerPos, planeState);
    } else {
      this.updateSkyBodies(dt, timeSec, atmosphereViewer || viewerPos, planeState);
      this._cloudDt = (this._cloudDt ?? 0) + dt;
      this._cloudFrame = ((this._cloudFrame ?? 0) + 1) % 3;
      if (this._cloudFrame === 0 || planeState?.active) {
        const cdt = this._cloudDt;
        this._cloudDt = 0;
        for (let i = 0; i < this.cloudClusters.length; i++) {
          const c = this.cloudClusters[i];
          c.x += cdt * c.speedX;
          c.z += cdt * c.speedZ;
          if (c.x > 380) c.x = -380;
          if (c.z > 380) c.z = -380;
          if (c.z < -380) c.z = 380;
        }
        this.updateCloudInstancedMatrices();
      }
    }

    if (this.aircraftExternalControl) {
      // Cinemática de extracción: controla posición, visibilidad y rig del CH-47F directamente
    } else if (planeState && planeState.active) {
      this.planeMesh.visible = true;
      if (planeState.aircraftType && planeState.aircraftType !== this.activeAircraftId) {
        this.setActiveAircraft(planeState.aircraftType);
      }

      const turbPitch = Math.cos(timeSec * 1.15) * 0.012;
      const turbRoll = Math.sin(timeSec * 1.5) * 0.022;

      if (!this.planeInitialized) {
        this.resetPlaneTracking(planeState);
      } else {
        if (this.lastPlaneServerRef !== planeState) {
          this.lastPlaneServerRef = planeState;
          this.planeServerPredPos.set(planeState.x, planeState.y, planeState.z);
          this.planeVelocity.set(planeState.vx || 0, 0, planeState.vz || 0);
        } else {
          this.planeServerPredPos.addScaledVector(this.planeVelocity, dt);
        }

        this.planeSmoothPos.addScaledVector(this.planeVelocity, dt);
        const corr = 1 - Math.exp(-8 * dt);
        this.planeSmoothPos.lerp(this.planeServerPredPos, corr);

        this.planeSmoothYaw = planeState.yaw || 0;
        _tmpEuler.set(turbPitch, this.planeSmoothYaw, turbRoll, 'YXZ');
        _tmpQuatB.setFromEuler(_tmpEuler);
        this.planeSmoothQuat.slerp(_tmpQuatB, corr);

        this.planeMesh.position.copy(this.planeSmoothPos);
        this.planeMesh.quaternion.copy(this.planeSmoothQuat);
        // Solo la del avión: dentro van hasta 25 soldados con sus huesos; lo demás, en el recorrido del dibujo
        this.planeMesh.updateWorldMatrix(true, false);
      }

      const activeRig = this.getActiveAircraftRig();
      this.driveActiveAircraft(planeState, viewerPos);
      activeRig?.update(dt, { pitch: turbPitch, roll: turbRoll });
      this.aircraftCrews?.[this.activeAircraftId]?.update(dt, viewerPos);
    } else {
      this.planeMesh.visible = false;
      this.planeInitialized = false;
    }

    if (stormState) {
      this.stormMesh.visible = stormState.radius > 0.2;
      const r = Math.max(0.5, stormState.radius);
      this.stormMesh.position.x = stormState.centerX;
      this.stormMesh.position.z = stormState.centerZ;
      this.stormMesh.scale.set(r, 1, r);
      this.stormMesh.material.opacity = 0.22 + Math.sin(timeSec * 3.5) * 0.04;
    }

    this.updateStormAtmosphere(dt, timeSec, stormState, atmosphereViewer);

    // Botín: más allá de LOOT_VISIBLE_DISTANCE mide pocos píxeles, así que no se dibuja
    // (antes el botín de todo el mapa sumaba ~2000 llamadas de dibujo).
    this.updateSharedLootPulse(timeSec);
    this.updateLootVisibility(dt, viewerPos);
    for (const obj of this.lootMeshes.values()) {
      if (!obj.visible) continue;
      const mats = obj.userData.highlightMats;
      const pulse = 0.20 + Math.sin(timeSec * 3.6 + obj.userData.phase) * 0.10;
      if (mats && mats.length > 0) {
        for (let i = 0; i < mats.length; i++) {
          mats[i].emissiveIntensity = pulse;
        }
      }
      if (obj.userData.glowRingMat) {
        obj.userData.glowRingMat.opacity = 0.28 + Math.sin(timeSec * 3.6 + obj.userData.phase) * 0.16;
      }
    }

    this.updateWildlifeVisuals(dt, timeSec, viewerPos);

    // Trazadoras (un solo LineSegments): las viajeras avanzan y disparan su impacto al llegar (effects.js)
    this.updateTracers(dt);

    // Actualizar partículas del Object Pool
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.ttl -= dt;
      if (p.ttl <= 0) {
        p.active = false;
      } else {
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.growRate !== 0) {
          p.scale = Math.max(0.15, p.scale + p.growRate * dt);
        }
      }
    }
    this.syncParticleBatches();
  }
}

mixMethods(
  VoxelWorld,
  materialMethods,
  foliageMethods,
  lightMethods,
  skyMethods,
  skyBodiesMethods,
  shipMethods,
  terrainMethods,
  structureMethods,
  aircraftMethods,
  lootMethods,
  wildlifeMethods,
  effectMethods,
  containersMethods,
  destructibleHouseMethods,
  maleconWorldMethods,
  maleconCullingMethods,
  horizonLandscapeMethods,
  testFieldWorldMethods,
  christmasTreeMethods,
  droneMethods,
  bridgeMethods,
  visibilityMethods
);
