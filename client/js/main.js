// client/js/main.js
// Punto de entrada principal del Battle Royale Cel-Shaded 3D en escala métrica (1.80m):
// - Mapa de 640x640m con Monumento COCORA + Cóndor, Helicóptero Estrellado, Cráter, Puertas/Ventanas dinámicas,
// - Parkour Vaulting (W+Espacio), Looteo automático + contextual [E] y HUD exacto de referencia a 60 FPS.

import * as THREE from 'three';
import './core/singlePassTransparent.js'; // antes de crear materiales
import { installAvatarMatrixPass } from './player/avatarMatrices.js';
import { muzzleBeforeImpact, tracerVisualStart, toViewLocal } from './player/muzzleProject.js';
import {
  DEFAULT_MAP_SEED,
  DEFAULT_MAP_ID,
  sanitizeMapId,
  isMaleconMapId,
  sanitizeTimeOfDay,
  sanitizeCloudiness,
  ferrisRiderWorld,
  ferrisFacingYaw,
  ferrisGestureAt,
  ferrisLocalToWorld,
  getFerrisCabinPose,
  stepCarouselRider,
  SWIM_CONFIG,
  CLIENT_PERF_CONFIG,
  AUDIO_CONFIG,
  PLAYER_STATE,
  WATER_LEVEL,
  MOVE_MODE,
  isProneMoveMode,
  GAME_PHASE,
  WEAPONS,
  healDurationMs,
  initPhysicsEngine,
  raycastVoxels
} from '/shared/mapData.js';
import { createWeaponInventory, applyUnlockedWeapons } from '/shared/weapons.js';
import { HALCON_GUN } from '/shared/drones.js';
import { drinkOf, carriedDrinks } from '/shared/drinks.js';
import { setDrinkAura, clearDrinkAura, clearAllDrinkAuras } from './world/drinkAura.js';
import { getWaterProfileAt } from '/shared/math.js';
import { RESPAWN_DELAY_MS } from '/shared/resurgenceMode.js';
import { SoundEngine } from './audio/audio.js';
import { ChristmasMusic } from './audio/christmasMusic.js';
import { droneDownType, impactMaterial, isSubsonicWeapon } from './audio/sfxRegistry.js';
import { getWaterDepthAt } from '/shared/physics/collision.js';
import { bulletTimeOfFlight } from '/shared/ballistics.js';
import { createOwnShotLedger } from './audio/ownShotLedger.js';
import { HIT_STOP_MS, lowHealthAmount, heartbeatBpm, TP_AIM_MODES } from './player/gameFeel.js';
import { VoxelWorld } from './world/world.js';
import { LocalPlayerController } from './player/controller.js';
import { requestRawPointerLock } from './core/input.js';
import { installSimulatedPointerLock } from './core/simulatedPointerLock.js';
import { createRenderer, createGpuWarmUp, readQualityPreset, readQualityChoice, rememberAutoDowngrade, QUALITY_PRESETS, budgetedPreset, liveCanvasSettings, applyAnisotropyCap, resolveQualityId, clearAutoDowngrade, qualityChoices } from './core/quality.js';
import { createPerfGuard, readStartGpuLevel, rememberGpuLevel, rememberMobileTier, withinMobileCeiling, mobileTierForCost, MOBILE_ORDER } from './core/autoQuality.js';
import { installCheapLighting } from './core/cheapLighting.js';
import { setTextureLimits } from './core/textureBudget.js';
import { installMatrixPolicy, skipMatrixWhileHidden } from './core/matrixPolicy.js';
import { reliefSettings, PERF_RELIEF_MAX, shadowRedrawDue } from './core/perfRelief.js';
import { DETAIL_LEVELS, msaaSamplesFor } from './core/detailScaler.js';
import { createFrameGovernor, gpuLeversFor, gpuLevelCount } from './core/frameGovernor.js';
import { createFramePacer, createCappedClock } from './core/framePacer.js';
import { SceneUpscaler, readScaleOverride } from './core/upscaler.js';
import { applyNearPlane, nearPlaneFor } from './core/nearPlane.js';
import { pickRenderViewer } from './core/renderViewer.js';
import { createPostFx, postFxConfig } from './core/postFx.js';
import { cineLut } from './core/cineLook.js';
import { syncRealMaterials } from './world/realMaterials.js';
import { yieldForPaint } from './core/yieldToMain.js';
import { createFrameLoop, MAX_SIM_FRAME_DT } from './core/loop.js';
import { NetworkManager } from './net/network.js';
import { reviveTargetIdOf, syncReviveTarget } from './player/reviveTarget.js';
import {
  createHudCache,
  resetHudCache,
  createHudSensorState,
  invalidateHudSensors
} from './ui/hudUpdater.js';
import { queryUiElements } from './ui/elements.js';
import { createHud } from './ui/hud.js';
import { createDamageIndicator } from './ui/damageIndicator.js';
import { createDamageLog, createDeathInfo } from './ui/deathSummary.js';
import { createDeathScreen } from './ui/deathScreen.js';
import { createMinimap } from './ui/minimap.js';
import { mapDisplayName, mapFullName } from './ui/resurgenceText.js';
import { createKillfeed } from './ui/killfeed.js';
import { createLobby } from './ui/lobby.js';
import { createArmory, loadSavedWeaponSkins, saveWeaponSkins } from './ui/armory.js';
import { createLoadoutPicker, loadSavedLoadout, saveLoadout } from './ui/loadoutPicker.js';
import { createMainMenu } from './ui/mainMenu.js';
import { createNewsModal } from './ui/novedades.js';
import { createRoomsPanel } from './ui/roomsPanel.js';
import { roomFromSearch } from './net/roomChoice.js';
import { createAccountPanel } from './ui/accountPanel.js';
import { createGameMenu } from './ui/gameMenu.js';
import { createScoreboard } from './ui/scoreboard.js';
import { createPracticeArsenal } from './ui/practiceArsenal.js';
import { createDevConsole } from './ui/devConsole.js';
import { createEmoteWheel } from './ui/emoteWheel.js';
import { updateJavelinHud } from './ui/javelinHud.js';
import { createCratePanel } from './ui/cratePanel.js';
import { createBackpackPanel } from './ui/backpackPanel.js';
import { buildWheel, wheelFootnote } from './ui/backpackModel.js';
import { createAirdropFx } from './world/airdrops.js';
import { createVehicleView } from './world/vehicles.js';
import { createVehicleProxies } from './world/vehicleProxies.js';
import { prepareSimplifier } from './player/avatarLod.js';
import { configureVehicleModels, createVehicleModel, preloadCivilVehicleModels } from './world/vehicleModels.js';
import { VEHICLE_TYPES } from '/shared/vehicles.js';
import { createTeamLobby } from './ui/teamLobby.js';
import { createLobbyChat } from './ui/lobbyChat.js';
import { createTeamHud } from './ui/teamHud.js';
import { createZombieHud } from './ui/zombieHud.js';
import { createZombieWorld, wallWeaponLabel } from './world/zombieWorld.js';
import { createCtfFlags } from './world/ctfFlags.js';
import { ZOMBIE_CONFIG, zombieLayoutFor, ZOMBIE_PERKS, ZOMBIE_POWERUPS, ZOMBIE_LIMBS, ZOMBIE_BOSSES, ZOMBIE_BOSS_SUFFIX, ZOMBIE_BEASTS, zombiePerkCost, isZombieId, isZombieBeast } from '/shared/zombieMode.js';
import { applyZombiePose, zombieHandsPosition, ZOMBIE_SWIPE_MS } from './player/zombiePose.js';
import { updateZombieBeast } from './player/zombieBeast.js';
import { createZombieThrows } from './world/zombieThrows.js';
import { createSettingsMenu } from './ui/settingsMenu.js';
import { onSettingsChange, renderKeyHints, keyHint, getSettings, updateSettings, mapKey, fovDegrees, FOV_FIRST_MIN, FOV_FIRST_MAX } from './core/settings.js';
import { createConsoleCommands, runCommandLine } from './ui/consoleCommands.js';
import { createTestFieldPanel } from './ui/testFieldPanel.js';
import { createVehiclePreview } from './ui/vehiclePreview.js';
import { createTestEnvironment, TIME_PRESETS, FOG_PRESETS } from './world/testEnvironment.js';
import { createShowcase, showcaseCatalog, SHOWCASE_EMOTES } from './world/showcase.js';
import { createLobbyShowcase } from './ui/lobbyShowcase.js';
import { createMapLoading } from './ui/mapLoading.js';
import { recordMatch, isNewMatchEnd, loadNickname, saveNickname, loadStats, saveStats, levelOf, xpForMatch } from './ui/playerStats.js';
import { renderCharacterPortraits, renderWeaponPortraits, renderParachutePortraits } from './ui/loadoutPortraits.js';
import { CHARACTER_OPTIONS, STARTING_WEAPON_OPTIONS, PARACHUTE_OPTIONS } from '/shared/loadout.js';
import { SIGHTS, compatibleSights } from '/shared/sights.js';
import { canSuppress } from '/shared/suppressor.js';
import { isPlaneOccupied } from './world/aircraftDirector.js';
import { createFpsMeter } from './ui/fpsMeter.js';
import { createPingMeter } from './net/pingMeter.js';
import { protoWasmModeFromUrl, simWasmModeFromUrl } from './net/prediction.js';
import { createPerfOverlay } from './ui/perfOverlay.js';
import { preloadExternalModelAssets } from './models/cocoraModels.js';
import { preloadCocoraModels, toToonMaterial, markSharedCocoraResource, restoreReleasedCocoraTextures, cocoraTextureReleaseStats, fetchCocoraModelBytes, releaseSharedCocoraModelBytes } from './world/cocoraAssets.js';
import { preloadEventLods } from './world/eventModels.js';
import { preloadAttachmentModels } from './player/attachmentModels.js';
import { preloadUnityNature } from './world/unityNature.js';
import { preloadElementosAssets } from './world/elementosAssets.js';
import { preloadOpeningsAssets } from './world/openingsAssets.js';
import { preloadEnvironmentSkyModels } from './world/skyBodies.js';
import { preloadParachuteModels } from './player/parachuteModel.js';
import { preloadTerrainTextures } from './world/terrainSplat.js';
import { preloadTerrainPbr, restoreTerrainPbr } from './world/terrainPbr.js';
import { preloadGroundCoverTextures, setGrassCards } from './world/groundCover.js';
import { lootItemLabel } from './world/loot.js';
import { createExplosivesFx, createExplosivesWarmGroup, createProjectileMesh } from './world/explosivesFx.js';
import { createQuarksExplosions } from './world/quarksExplosions.js';
import { DroneControl } from './player/droneControl.js';
import { createDecals } from './world/decals.js';
import { createRemoteFootprints } from './world/remoteFootprints.js';
import { createGunFx } from './world/gunFx.js';
import { installBrowserShortcutGuard } from './core/browserShortcuts.js';
import { preloadSoldierModel, setSoldierGroundSampler, setSoldierLedgeFinder, ensureSoldierCharacter, isSoldierCharacterReady, releaseSoldierCharacter } from './player/soldierAvatar.js';
import { findVaultLedge } from '/shared/physics/vault.js';
import { createAvatarWarmGroup, addWarmAvatar, avatarWarmSpecs, runWhenIdle } from './player/avatarWarmUp.js';
import { createAvatarWarmWorker } from './player/avatarWarmPlan.js';
import { nextFrame } from './core/slicedWork.js';
import { doorGrip, interactSendAt } from './player/interactTimeline.js';
import { requestDrop } from './player/dropRequest.js';
import { captureFpWarnings, installFpDiag } from './ui/fpDiag.js';
import { createReplayRecorder } from './player/replayRecorder.js';
import { createKillcam } from './player/killcam.js';
import { createCinematicOverlay } from './ui/cinematicOverlay.js';
import { createPlaneIntroCinematic } from './player/planeIntroCinematic.js';
import { createVictoryCinematic, resolveWinners, canStartVictoryCinematic } from './player/victoryCinematic.js';
import { respawnOnFoot } from './player/respawn.js';
import { createKillcamViewmodel } from './player/killcamViewmodel.js';
import { createPingMarkers } from './ui/pingMarkers.js';
import { pickPingHit } from './ui/pingAim.js';
import { PING_TTL_MS, PING_REMOVE_AIM_RAD, pingPressAction } from '/shared/pings.js';
import { updateOutlineScale } from './player/avatarOutline.js';
import { createVoxelAvatar } from './player/avatar.js';
import { disposeWeaponMesh, createWeaponVariantMesh } from './player/weaponVariants.js';
import { isSharedArmasV1Geometry } from './models/armasV1.js';
import { createThrownBlades } from './world/thrownBlades.js';
import { installPageLifecycle } from './net/pageLifecycle.js';
import { installMobileShell, isMobileMode } from './core/mobile.js';
import { createTouchControls } from './core/touchControls.js';
import { hydrateIcons, setIconText } from './ui/icons.js';

const container = document.getElementById('game-container');
// En las pruebas automáticas el mouse se captura de mentira: el Chrome invisible encerraba el cursor del equipo
installSimulatedPointerLock();
// Móvil o tableta (core/mobile.js): HUD compacto, apaisado a pantalla completa y controles táctiles; en el escritorio nada
installMobileShell();
// Tiempos de arranque (ms desde que se abrió la página): window.__boot.marks
const urlParams = new URLSearchParams(window.location.search);
const boot = (window.__boot = { marks: {} });
const bootMark = (name) => { boot.marks[name] = Math.round(performance.now()); };
bootMark('modulos');
// Últimos avisos de la primera persona para el diagnóstico (?diag o F9, ui/fpDiag.js)
captureFpWarnings();
// Pantalla de carga (client/index.html): avanza con cada fase real del arranque
const loadingUi = window.__loading || { set() {}, get: () => 100, done() {} };
loadingUi.set(14, 'Preparando el motor 3D…');
// ?shaderfrio: cambia el texto de todos los shaders para medir la compilación como en una primera visita
// (el navegador guarda en disco los programas ya compilados)
if (urlParams.has('shaderfrio')) THREE.ShaderChunk.common += `\n// shaderfrio ${Date.now()}`;

const scene = new THREE.Scene();
installAvatarMatrixPass(scene); // atajos de las matrices de los soldados (avatarMatrices.js)
installMatrixPolicy(scene); // la escena no fuerza a recalcular todas las matrices en cada fotograma (matrixPolicy.js)
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.06, 1150);

let quality = readQualityPreset();
// Calidad «movil»: tamaño máximo de las texturas al cargarlas (antes de cualquier descarga; core/textureBudget.js)
setTextureLimits(quality);
if (quality.cheapMaterials) installCheapLighting();
setGrassCards(quality.grass?.cards);
let renderer;
try {
  renderer = await createRenderer(container, quality);
} catch (err) {
  // three r187 solo dibuja con WebGL 2: un navegador sin él (Safari anterior a iOS 15, WebGL desactivado) se quedaba en
  // la pantalla de carga sin decir nada
  loadingUi.set(14, 'Este navegador no puede dibujar el juego (necesita WebGL 2). Prueba con Chrome, Edge o Safari actualizados.');
  throw err;
}
// Gran Malecón unido: cada sector se recorta a su tramo con planos de recorte por material
renderer.localClippingEnabled = true;
// Comprobar errores de shader obliga a esperar cada compilación en el primer dibujo: solo con ?debug
if (renderer.debug && !urlParams.has('debug')) renderer.debug.checkShaderErrors = false;
// Las texturas del mundo sueltan su imagen decodificada tras subirla (cocoraAssets.js): si el contexto se pierde y
// vuelve, se releen de los GLB (three ya vuelve a subir todo lo demás)
// (las del terreno se piden ya al perderlo: cuando vuelva y three las suba, tienen que tener sus datos)
renderer.domElement.addEventListener('webglcontextlost', () => {
  window.__errorLog?.report('grafica', 'Se perdió el contexto WebGL (la tarjeta gráfica se reinició o se quedó sin memoria)');
  restoreTerrainPbr().catch((err) => console.warn('[main] terreno sin recuperar tras perder el contexto:', err));
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  Promise.all([restoreReleasedCocoraTextures(), restoreTerrainPbr()]).catch((err) => console.warn('[main] texturas sin recuperar tras perder el contexto:', err));
});
bootMark('renderer');
loadingUi.set(18, 'Cargando modelos, sonidos y texturas…');
// Resolución interna reducida + reescalado con nitidez (solo WebGLRenderer). ?escala=1 dibuja a resolución nativa.
const scaleOverride = readScaleOverride();
/** Preset con la resolución interna acotada a su presupuesto de píxeles para el tamaño actual de la ventana. */
const fitToScreen = (q) => budgetedPreset(q, window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
const upscaler = renderer.isWebGLRenderer
  ? new SceneUpscaler(renderer, {
      scale: scaleOverride ?? fitToScreen(quality).renderScaleMax,
      samples: quality.msaaSamples,
      filter: quality.upscaleFilter,
      // La escala puede bajar de 1 en plena partida (gobernador): si la escena pasara entonces del lienzo a la textura,
      // cada programa pediría su otra variante y la GPU las compilaría de golpe (congelado de varios segundos)
      alwaysTarget: scaleOverride === null && fitToScreen(quality).renderScaleMin < 0.999
    })
  : null;
// Postproceso de pmndrs (core/postFx.js: nitidez, brillo, color y viñeta) en calidad media y alta según Ajustes; al
// cambiar la combinación se crea un compositor nuevo (los efectos de un EffectPass se compilan juntos)
let postFx = null;
let postFxKey = '';
// El gobernador lo salta en su último escalón de GPU (applyGovernorLevels): el pase final va al tamaño del lienzo y no baja
// con la escala interna. Saltarlo no recompila: se conserva, y el pase de reescalado de siempre ya está compilado
let postFxBypassed = false;
/** Baile propio en la sala según el servidor ("id#n" o ''): con uno en curso, el menú de gestos ofrece pararlo. */
let lobbySelfEmote = '';
function applyPostFx() {
  const cfg = upscaler ? postFxConfig(quality.id, getSettings()) : null;
  const key = cfg ? `${cfg.bloom}|${cfg.look}` : '';
  if (key === postFxKey) return;
  postFxKey = key;
  upscaler?.setPostFx(null);
  postFx?.dispose();
  postFx = cfg ? createPostFx(renderer, cfg) : null;
  upscaler?.setPostFx(postFxBypassed ? null : postFx, Boolean(postFx));
  cineOn = cfg?.look === 'cine';
  cineMap = null;
}
/** Filtro de cine encendido, y para qué mapa y momento del día está puesta su paleta (null: hay que ponerla). */
let cineOn = false;
let cineMap = null;
/** Pone la paleta del mapa que se ve (core/cineLook.js). Se llama en cada fotograma: solo hace algo si cambió. */
function syncCineLook() {
  const night = world.timeOfDay === 'night';
  const key = cineOn ? `${world.mapData?.mapId}|${night}` : '';
  if (key === cineMap) return;
  cineMap = key;
  const lut = cineOn ? cineLut(world.mapData?.mapId, night) : null;
  postFx?.setLut(lut);
  upscaler?.setLut(lut);
}
applyPostFx();
onSettingsChange(applyPostFx);

const audio = new SoundEngine(AUDIO_CONFIG);
/** Disparos propios que ya sonaron en el cliente y cuyo eco del servidor no debe repetirlos */
const ownShotLedger = createOwnShotLedger();
// Villancicos alrededor del árbol de Navidad gigante de la Plaza de Salento (map.christmasTree)
const christmasMusic = new ChristmasMusic(audio);
// La música del lobby se intenta encender ya al cargar (y el tema se descarga mientras tanto). Si el navegador lo
// permite (p. ej. Chrome en una dirección donde ya se jugó a menudo, o con la reproducción automática permitida)
// suena enseguida; si no, el audio queda en pausa y arranca con el primer clic, toque o tecla en CUALQUIER parte.
audio.init();
{
  const unlockAudio = () => {
    audio.init();
    for (const type of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(type, unlockAudio, true);
  };
  for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, unlockAudio, true);
}
// Modelos GLB de época (soldado animado, botín y armas): se cargan ANTES de crear jugadores para que ningún
// avatar use el modelo procedural antiguo
// Rapier (colisión exacta): mismas mallas que el servidor. ?fisica=legacy usa los raycasts anteriores.
const physicsReady = new URLSearchParams(window.location.search).get('fisica') === 'legacy'
  ? Promise.resolve()
  : initPhysicsEngine({
    // La misma descarga que el dibujo de las edificaciones (cocoraAssets: una sola vez para los dos)
    loadAsset: (rel) => fetchCocoraModelBytes(rel)
  }).catch((err) => console.warn('[physics] Rapier no disponible, se usan los raycasts anteriores:', err));
// (la sala de este navegador, ?sala=N: su próxima partida puede ser en otro mapa que la de la sala 1)
const currentRoom = roomFromSearch(window.location.search);
const nextSeedPromise = fetch(currentRoom > 1 ? `/api/next-seed?sala=${currentRoom}` : '/api/next-seed')
  .then((r) => (r.ok ? r.json() : null))
  .then((j) => ({
    seed: Number.isInteger(j?.seed) ? j.seed : DEFAULT_MAP_SEED,
    mapId: sanitizeMapId(j?.mapId),
    timeOfDay: sanitizeTimeOfDay(j?.timeOfDay),
    cloudiness: sanitizeCloudiness(j?.cloudiness)
  }))
  .catch(() => ({ seed: DEFAULT_MAP_SEED, mapId: DEFAULT_MAP_ID, timeOfDay: 'day', cloudiness: 'auto' }));
const preloadJobs = [
  nextSeedPromise,
  preloadExternalModelAssets(),
  preloadCocoraModels(),
  preloadEnvironmentSkyModels(),
  // Versiones lejanas del evento de Navidad (árbol de la plaza): sin texturas, usan las del modelo completo
  preloadEventLods(),
  // Miras y silenciador GLB: antes del primer arma en mano, del botín del suelo y de la armería
  preloadAttachmentModels(),
  preloadUnityNature(),
  preloadElementosAssets(),
  preloadOpeningsAssets(),
  preloadParachuteModels(),
  preloadCivilVehicleModels(),
  // Los uniformes de 'auto' y el personaje propio; los de los demás, al verlos en la sala (needCharacter)
  preloadSoldierModel([loadSavedLoadout().character]),
  preloadTerrainTextures(),
  // Terreno realista (salvo ?toon o calidad mínima, y salvo en los teléfonos: varias lecturas por capa y píxel); el renderer dice si van comprimidas
  quality.terrainPbr === false && urlParams.get('pbr') !== '1' ? null : preloadTerrainPbr(renderer, quality.id),
  preloadGroundCoverTextures(),
  prepareSimplifier(), // versiones lejanas de la vegetación (foliage.js)
  physicsReady
];
let preloadDone = 0;
for (const job of preloadJobs) {
  Promise.resolve(job).finally(() => loadingUi.set(18 + (++preloadDone / preloadJobs.length) * 37));
}
await Promise.all(preloadJobs);
releaseSharedCocoraModelBytes();
bootMark('recursos');
loadingUi.set(56, 'Preparando el mundo…');
// Desde aquí el arranque iba en una sola tarea hasta el final del archivo (2,4 s sin pintar en una gráfica integrada:
// la barra de carga quieta y el aviso de «congelado»). Se cede el hilo entre sus partes grandes; aún no hay red ni
// bucle de juego, así que nada más corre en esos huecos
await yieldForPaint();
const world = new VoxelWorld(scene, { deferAircraft: true });
boot.mundo = world.initTimings; // ms de cada parte de crear el mundo
await yieldForPaint();
world.initAircraft();
await yieldForPaint();
world.applyQualityPreset(quality);
world.applyPointLightBudget(quality.pointLights ?? 6);
world.groundCover.setCoverage(Boolean(quality.foliageCoverage)); // antes de compilar nada; no se toca en caliente
world.lawnRenderer = renderer;
// Ningún mapa se arma al abrir el juego ni en la sala: se arma al pulsar JUGAR (o al recibir el inicio de la partida)
// con su pantalla de carga (buildMatchMap, ui/mapLoading.js). Solo la vista cenital de depuración arma uno aquí
const debugCenital72 = urlParams.get('debug_cam') === 'calle72_cenital';
const initialMapCfg = await nextSeedPromise;
if (debugCenital72) {
  initialMapCfg.mapId = 'malecon_rio';
  initialMapCfg.timeOfDay = 'day';
}
world.timeOfDay = initialMapCfg.timeOfDay;
world.applyCloudiness(initialMapCfg.cloudiness, initialMapCfg.seed);
let currentMap = debugCenital72
  ? await world.buildFromSeedAsync(initialMapCfg.seed, initialMapCfg.mapId, (k) => loadingUi.set(56 + k * 22))
  : null;
/** Semilla y mapa de la próxima partida que anuncia la sala (LOBBY_STATE): el anfitrión los arma al pulsar JUGAR. */
let lobbyNextMap = { seed: initialMapCfg.seed, mapId: initialMapCfg.mapId };
bootMark('mundo');
await yieldForPaint();
// Pies de los soldados sobre el suelo real (escaleras, puentes, laderas); lee siempre el mapa vigente
setSoldierGroundSampler((x, z, refY) => currentMap?.getGroundHeightAt?.(x, z, refY) ?? NaN);
// Borde del obstáculo que salta o trepa un soldado: ahí van sus manos (tpVault.js)
setSoldierLedgeFinder((x, y, z, yaw) => findVaultLedge(currentMap, x, y, z, yaw));

const localPlayer = new LocalPlayerController(scene, camera, renderer.domElement, audio);
// Arma en mano en calidad baja: sin mapa de entorno (lo más caro de su shader en gráfica integrada)
localPlayer.fpRig.setLowDetail(Boolean(quality.lowDetail));
// Teléfono: el vigilante de los packs de primera persona espera más antes de dar una construcción por atascada. Con la
// CPU de un teléfono (medido con la CPU ×4) las fases de interpretar y texturas pasaban de 20 s sin estar atascadas: se
// abandonaban, se veía el arma de siempre y el reintento volvía a empezar de cero, una y otra vez
if (quality.mobile) {
  localPlayer.fpRig.buildPhaseMaxMs *= 2.5;
  localPlayer.fpRig.buildTotalMaxMs *= 2;
}
// El botín consulta qué armas lleva el jugador (para el aviso «CAMBIAR … POR …»)
world.lootHolder = localPlayer;

/**
 * Grupos ocultos que solo están para precalentar la GPU (core/quality.js warmGroups): materiales de las explosiones y un
 * vehículo de cada tipo (en la escena antes del primer warmUpGpu, que los compila; la cola de calentamiento los dibuja
 * una vez con la pantalla de carga). Los avatares de muestra van aparte (startAvatarWarm), fuera de la escena.
 */
const warmGroupList = [];
const gpuWarmUp = createGpuWarmUp({
  renderer,
  scene,
  camera,
  localPlayer,
  world,
  // Con el reescalado la escena se dibuja en una textura (otra variante de cada shader que en el canvas)
  getSceneTarget: () => upscaler?.sceneTarget() ?? null,
  extraScenes: () => (upscaler ? [{ scene: upscaler.quadScene, camera: upscaler.quadCamera }, ...(postFx?.warmScenes() ?? [])] : []),
  warmGroups: () => warmGroupList
});

// Modo depuración (?debug en la URL): expone objetos internos para medir rendimiento desde la consola.
if (new URLSearchParams(window.location.search).has('debug')) {
  window.__cocoro = { THREE, renderer, scene, camera, world, localPlayer };
}

// Preparar la GPU con el mapa del lobby (los materiales y variantes de shader se reutilizan en la partida).
// Los shaders se compilan en paralelo (KHR_parallel_shader_compile) y la escena 3D no se dibuja hasta que
// estén listos: dibujar con un programa a medio compilar congelaba la página varios segundos. El menú (HTML)
// responde mientras tanto.
let gpuReady = false;
loadingUi.set(80, 'Compilando shaders…');
// Materiales de las explosiones y un vehículo de cada tipo (vidrio toon transparente, rotores...), ocultos: en la escena
// ya para este primer precalentado (su lista de trabajo sale de scene.children al llamarlo)
{
  const explosivesWarm = createExplosivesWarmGroup();
  scene.add(explosivesWarm);
  warmGroupList.push(explosivesWarm);
  configureVehicleModels({
    makeMat: toToonMaterial, markShared: markSharedCocoraResource
  });
  const vehicleWarm = new THREE.Group();
  vehicleWarm.name = 'vehicleWarmUp';
  vehicleWarm.visible = false;
  vehicleWarm.matrixWorldAutoUpdate = false;
  vehicleWarm.position.set(0, -4000, 0);
  vehicleWarm.scale.setScalar(1e-3);
  for (const type of Object.keys(VEHICLE_TYPES)) vehicleWarm.add(createVehicleModel(type));
  vehicleWarm.updateMatrixWorld(true);
  skipMatrixWhileHidden(vehicleWarm); // ~535 piezas ocultas toda la partida: el recorrido de la escena no entra
  scene.add(vehicleWarm);
  warmGroupList.push(vehicleWarm);
}

/**
 * El servidor dice quién va en la Luna del Río o el carrusel (ATTRACTION_STATE.riders): el jugador propio se pega a su
 * cabina o se suelta según eso (nada de adivinarlo en el cliente si el servidor no lo dejó subir o bajar).
 */
function syncOwnRide(state) {
  if (!state?.riders || !net.selfId) return;
  const r = state.riders[net.selfId];
  if (!r) {
    localPlayer.ridingAttraction = null;
    return;
  }
  const attrs = currentMap?.attractions;
  const cur = localPlayer.ridingAttraction;
  if (r.type === 'ferris') {
    // El mismo viaje: dentro de la cabina manda la predicción (la corrige reconcileWithServer); solo cambia al bajar
    if (cur?.type === 'ferris' && cur.cabinIndex === r.cabinIndex && cur.since === r.since && (cur.phase === r.phase || cur.phase === 'in')) return;
    localPlayer.ridingAttraction = { ...r, destructibleId: attrs?.ferris?.parentDestructibleId };
    return;
  }
  localPlayer.ridingAttraction = {
    type: r.type,
    cabinIndex: r.cabinIndex || 1,
    destructibleId: r.type === 'ferris' ? attrs?.ferris?.parentDestructibleId : attrs?.carousel?.parentDestructibleId
  };
}

const ferrisGesturesDone = new Map();
/** Mano a la puerta de la cabina al subir y al bajar: la propia (1ª y 3ª persona) y la de los demás. */
function updateFerrisGestures(clock) {
  const riders = world.maleconState?.riders;
  if (!riders) return;
  for (const id in riders) {
    const r = riders[id];
    if (r.type !== 'ferris' || r.phase === 'in' || ferrisGesturesDone.get(id) === r.since) continue;
    const late = clock - ferrisGestureAt(r);
    if (late < 0) continue;
    ferrisGesturesDone.set(id, r.since);
    if (late > 0.6) continue; // llegó a mitad del viaje
    const ferris = currentMap.attractions.ferris;
    const pose = getFerrisCabinPose(ferris, r.cabinIndex, clock);
    const at = { ...ferrisLocalToWorld(ferris, pose, 0.1, 0.62), y: pose.riderY + 1.05 };
    if (id === net.selfId) playGesture('door', gestureAt(at, 0));
    else remoteGesture(id, 'door', at);
    audio.playDoorToggle?.(true, Math.hypot(at.x - localPlayer.x, at.z - localPlayer.z), at);
  }
}

/**
 * Estado del mundo de una partida (GAME_STARTED y JOINED_MIDGAME; serializeWorldState del servidor): el mapa de la
 * semilla (ya armado en la sala si coincide), botín por tramos, puertas, ventanas, daños, fauna, avión y tormenta.
 * @returns {Promise<boolean>} el botín (syncLootSliced) para el precalentado de la partida
 */
function applyMatchWorld(data) {
  const matchMapId = sanitizeMapId(data.mapId);
  localPlayer.ridingAttraction = null;
  if (!world.isBuilt(data.seed, matchMapId)) {
    currentMap = world.buildFromSeed(data.seed, matchMapId);
    minimap.bake(currentMap);
    if (simWasmMode) prepareWasmSim(currentMap); // (sin pantalla de carga: este camino ya arma el mapa de golpe)
    // El Gran Malecón termina de cargar sus modelos después: su estado se aplica cuando esté
    if (isMaleconMapId(matchMapId) && world._maleconReadyPromise) {
      const destroyedSnap = data.maleconDestroyed || [];
      const attrSnap = data.attractionState;
      const todSnap = data.timeOfDay || 'day';
      const cloudSnap = data.cloudiness || 'auto';
      const seedSnap = data.seed;
      const fruitSnap = data.maleconFruits || [];
      world._maleconReadyPromise.then(() => {
        world.timeOfDay = todSnap;
        world.applyCloudiness(cloudSnap, seedSnap);
        world.syncMaleconDestroyed(destroyedSnap);
        world.syncMaleconAttractionState(attrSnap);
        world.syncMaleconFruits?.(fruitSnap);
      });
    }
  }
  if (ui.minimapLabel) ui.minimapLabel.textContent = mapDisplayName(matchMapId);
  world.timeOfDay = data.timeOfDay || 'day';
  world.applyCloudiness(data.cloudiness || 'auto', data.seed);
  // Botín por tramos (los datos ya; los modelos en los fotogramas siguientes, antes de dibujar la escena)
  const lootSync = world.syncLootSliced(data.loot || []);
  world.syncDoors(data.doors || []);
  world.syncBrokenWindows(data.brokenWindows || []);
  world.syncHouseDamage(data.houseDamage || []);
  world.syncBridgeDamage(data.bridgeDamage || []);
  world.syncContainers(data.containers || []);
  world.syncMaleconDestroyed(data.maleconDestroyed || []);
  world.syncMaleconAttractionState(data.attractionState);
  world.syncMaleconFruits?.(data.maleconFruits || []);
  world.syncWildlife(data.wildlife || []);
  planeState = data.plane;
  stormState = data.storm;
  world.resetPlaneTracking(planeState);
  return lootSync;
}

const mapLoading = createMapLoading();
let mapBuildToken = 0;
/** Se avisó al servidor que esta página arma la partida (C2S.MAP_LOADING) y falta su MAP_READY. */
let mapLoadingSent = false;

/** ¿Está armado (y, en el Gran Malecón, con sus modelos) el mapa de esa semilla? */
function mapIsBuilt(seed, mapId) {
  return world.isBuilt(seed, mapId);
}

/**
 * Arma el mapa de la partida con la pantalla de carga puesta, por pasos (la página no se congela). Ningún mapa se arma
 * al abrir el juego ni en la sala: esto corre al pulsar JUGAR o al recibir el inicio de la partida.
 * @param {string | null} [theme] pantalla de carga propia del modo ('zombies'), o la del mapa
 * @returns {Promise<boolean>} false si otra construcción la reemplazó o falló
 */
async function buildMatchMap(seed, mapId, theme = null) {
  if (mapIsBuilt(seed, mapId)) return true;
  const token = ++mapBuildToken;
  const usesPlane = !theme && (sanitizeMapId(mapId) === 'cocora' || isMaleconMapId(mapId));
  await mapLoading.show(mapFullName(mapId), mapId, theme, { video: cinematicsEnabled(), usesPlane }); // la foto del mapa tiene que verse antes de ocupar el hilo
  if (token !== mapBuildToken) return false;
  let built = null;
  try {
    built = await world.buildFromSeedAsync(seed, mapId, (k) => mapLoading.set(4 + k * 80, k < 0.5 ? 'Generando el terreno…' : 'Colocando edificios, árboles y agua…'));
  } catch (err) {
    console.warn('[main] no se pudo armar el mapa:', err);
  }
  if (token !== mapBuildToken) return false;
  if (!built) {
    mapLoading.hide();
    return false;
  }
  currentMap = built;
  minimap.bake(currentMap);
  if (ui.minimapLabel) ui.minimapLabel.textContent = mapDisplayName(mapId);
  ui.lobbyScreen.classList.remove('no-world');
  if (simWasmMode) {
    mapLoading.set(85, 'Preparando la simulación…');
    await nextFrame(); // (que se vea el texto: armar el mapa de Rust detiene la página un momento)
    await prepareWasmSim(built);
    if (token !== mapBuildToken) return false;
  }
  mapLoading.set(86, 'Subiendo el mapa a la tarjeta gráfica…');
  return true;
}

/** Con qué predice el jugador local (?simwasm o ?simwasm=sombra; net/prediction.js). Sin el parámetro, null. */
const simWasmMode = simWasmModeFromUrl(urlParams);
/** Con qué se leen las tablas del world_tick (?protowasm o ?protowasm=sombra), aunque el WASM no cargue. Sin él, null. */
const protoWasmMode = protoWasmModeFromUrl(urlParams);
/** La carga del WASM (una por página) y lo que tardó en armarse el simulador del último mapa, en ms (?debug). */
let wasmSimLoad = null;
let wasmSimBuildMs = null;

/**
 * Con ?simwasm o ?protowasm, el informe de cada partida (net/wasmReport.js): al acabar o salir manda una línea MEDIDA.
 * Sin ellos es null y no se mide ni se manda nada.
 */
let wasmReport = null;
/** De qué partida es el informe: el id del servidor sube en cada ronda de Equipos, así que se le restan las rondas. */
let reportMatch = 0;
if (simWasmMode || urlParams.has('protowasm')) {
  // Cerrar o recargar a mitad de partida (el envío usa keepalive). Se registra ya, antes que el de net/pageLifecycle.js: ese
  // corta la conexión y con ella el canal UDP, y el informe diría que se jugó por WebSocket
  window.addEventListener('pagehide', finishReport);
  import('./net/wasmReport.js')
    .then(({ createWasmReport }) => {
      wasmReport = createWasmReport({ send: (fields) => window.__errorLog?.report('medida', 'Informe de partida', { ctx: fields }) });
      // Con la pestaña oculta no hay fotogramas: ese rato no es tiempo jugado
      document.addEventListener('visibilitychange', syncReportPlaying);
    })
    .catch((err) => console.warn('[informe] no se cargó net/wasmReport.js:', err));
}

/** Las cuentas de ahora. Sin simulador o sin decodificador, las suyas quedan sin valor (no en 0). */
function reportTotals() {
  const sim = localPlayer.wasmSim;
  const proto = protoWasmUnpack?.stats;
  return {
    sim,
    steps: sim?.stats.steps,
    fallbacks: sim?.stats.fallbacks,
    failures: sim?.stats.failures,
    mismatches: sim?.stats.mismatches,
    corrections: localPlayer.predStats.corrections,
    protoTables: proto?.tables,
    protoMismatches: proto?.mismatches,
    protoFallbacks: proto?.fallbacks,
    channelSwitches: net.channel.switches
  };
}

/** El tiempo jugado cuenta solo vivo, en la partida y con la pestaña a la vista. */
function syncReportPlaying() {
  wasmReport?.playing(inGameView() && localPlayer.alive && !document.hidden, localPlayer.predStats.corrections);
}

function reportInfo() {
  return {
    modo: simWasmMode ?? 'js',
    proto: protoWasmMode ?? 'js',
    mapa: currentMap?.mapId ?? '',
    calidad: quality.id,
    jugador: net.lastJoinName || '',
    transporte: net.transport
  };
}

/** Fin de la partida o salida. */
function finishReport() {
  wasmReport?.finish(reportTotals(), reportInfo());
}

/**
 * Llegan los datos de una partida, antes de tocar el mapa: si el informe abierto es de otra, se cierra con lo de ahora.
 * @param {{ matchId: number, teams?: { round?: number } | null }} data
 */
function noteReportMatch(data) {
  reportMatch = data.matchId - (data.teams?.round ?? 1);
  wasmReport?.closeIfOther(reportMatch, reportTotals(), reportInfo());
}

/** Suelta el simulador del mapa anterior: su mapa de Rust y el `updateSouthClock` que envolvía (net/wasmSim.js). */
function dropWasmSim() {
  localPlayer.wasmSim?.free();
  localPlayer.wasmSim = null;
}

/** El módulo de net/wasmSim.js y el WASM, que se carga una vez por página: lo comparten ?simwasm y ?protowasm. */
async function loadWasmModule() {
  const { loadWasmSim, createWasmSim } = await import('./net/wasmSim.js');
  return { createWasmSim, wasm: await (wasmSimLoad ??= loadWasmSim()) };
}

/**
 * Con ?simwasm, el simulador de Rust de `map` en `localPlayer.wasmSim`; el de otro mapa se suelta. Se crea en cuanto el
 * mapa está armado: envuelve su reloj de atracciones (map.updateSouthClock). Salir a la sala no lo suelta: el mapa
 * sigue armado y la próxima partida en la misma semilla lo reutiliza. No lanza: sin WASM se predice en JS.
 * @param {any} map
 */
async function prepareWasmSim(map) {
  if (!map || localPlayer.wasmSim?.map === map) return;
  dropWasmSim();
  try {
    const { createWasmSim, wasm } = await loadWasmModule();
    // Otro mapa lo reemplazó mientras cargaba, u otra llamada ya lo creó
    if (currentMap !== map || localPlayer.wasmSim) return;
    const t0 = performance.now();
    localPlayer.wasmSim = createWasmSim(wasm, map, { shadow: simWasmMode === 'sombra' });
    wasmSimBuildMs = Math.round(performance.now() - t0);
  } catch (err) {
    console.warn('[simwasm] no se preparó la simulación; la predicción sigue en JS:', err);
  }
}

// ?debug: con qué se predice, las cuentas del simulador y las correcciones de la reconciliación (fase 1f-1)
if (window.__cocoro) {
  window.__cocoro.simWasm = () => ({
    mode: simWasmMode ?? 'js',
    stats: localPlayer.wasmSim ? { ...localPlayer.wasmSim.stats } : null,
    corrections: localPlayer.predStats.corrections,
    buildMs: wasmSimBuildMs
  });
}

/** La partida ya se puede dibujar: fuera la pantalla de carga y aviso al servidor (el avión espera a todos). */
function matchDrawable() {
  gpuReady = true;
  mapLoading.hide();
  if (mapLoadingSent) net.mapReady();
  mapLoadingSent = false;
  planeIntro.tryStart({
    enabled: cinematicsEnabled(),
    planeState,
    localPlayer,
    mapName: currentMap ? mapFullName(currentMap.mapId) : '',
    modeLabel: teamMatch ? teamMatch.kind : 'Battle Royale',
    timeLabel: world.timeOfDay === 'night' ? 'Noche' : 'Día',
    practiceMatch,
    testFieldMatch
  });
  // (el precalentado puede acabar cuando ya se salió a la sala o ya terminó la partida: ahí no empieza informe)
  if (wasmReport && inGameView()) {
    wasmReport.begin(reportTotals(), reportMatch);
    syncReportPlaying();
  }
}

/**
 * Al empezar (o entrar a mitad de) una partida: con el botín ya creado (syncLootSliced, por tramos), precalentar la GPU
 * con la escena completa y dibujarla. Una partida nueva antes de acabar deja a medias el botín de la anterior.
 * @param {Promise<boolean>} lootSync
 */
function startMatchWarmUp(lootSync) {
  mapLoading.set(90, 'Preparando la partida…');
  const match = ++matchWarmToken;
  // Un error al crear el botín o al calentar no puede dejar la partida sin dibujar: se avisa y se dibuja igual
  const warn = (err) => console.warn('[main] precalentado de la partida incompleto:', err);
  const drawAnyway = (err) => {
    warn(err);
    if (match === matchWarmToken) matchDrawable();
  };
  lootSync.catch(warn).then(async () => {
    if (match !== matchWarmToken) return; // otra partida empezó (si el botín quedó a medias por otra razón, se sigue: nunca sin dibujar)
    // Avatares de muestra que no dio tiempo a calentar en la sala: ahora, con la escena aún sin dibujar. Si se pulsó
    // Jugar antes de que acabara la precarga de packs, el calentador aún no existe: se crea aquí y se termina igual
    // (y los personajes de esta partida que aún se estén bajando: unos segundos como mucho)
    await Promise.race([
      Promise.all([...net.remotePlayers.values()].map((e) => needCharacter(e.avatarInfo.character))),
      new Promise((r) => setTimeout(r, 4000))
    ]);
    if (match !== matchWarmToken) return;
    if (!avatarWarmer) startAvatarWarm();
    if (avatarWarmer && !avatarWarmer.done()) await Promise.resolve(avatarWarmer.finish(nextFrame)).catch(warn);
    if (match !== matchWarmToken) return;
    gpuWarmUp.warmUpGpu().catch(warn).then(async () => {
      if (match !== matchWarmToken) return;
      // ?previsualizar: antes del primer fotograma visible, la vista de verdad (la cámara ya en el avión) en un trocito del
      // destino, para pagar ahí las subidas y el mapa de sombras del primer dibujo del mundo. Medido (tarea 14b, fix 2):
      // sin beneficio claro frente al ruido del portátil, así que va apagado
      if (urlParams.has('previsualizar')) {
        await nextFrame();
        if (match !== matchWarmToken) return;
        prerenderView();
        await nextFrame();
      }
      if (match === matchWarmToken) matchDrawable();
    }).catch(drawAnyway);
    gpuWarmUp.queueMapWarmUp();
  }).catch(drawAnyway);
}

const _prerenderViewport = new THREE.Vector4();
/**
 * Dibuja la escena desde la cámara de ahora en 64×36 píxeles de su destino (la textura del reescalado; con el lienzo a
 * escala 1 no se hace: se vería un instante) con el mapa de sombras: sube lo que vaya a verse en el primer fotograma.
 * Solo con ?previsualizar (experimento: sin beneficio claro medido).
 */
function prerenderView() {
  const target = upscaler?.sceneTarget() ?? null;
  if (!target || !renderer.isWebGLRenderer) return;
  const prev = renderer.getRenderTarget();
  renderer.getViewport(_prerenderViewport);
  const scissorTest = renderer.getScissorTest();
  try {
    renderer.setRenderTarget(target);
    renderer.setViewport(0, 0, 64, 36);
    renderer.setScissor(0, 0, 64, 36);
    renderer.setScissorTest(true);
    if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  } catch (err) {
    console.warn('[gpu] vista previa:', err?.message || err);
  } finally {
    renderer.setScissorTest(scissorTest);
    renderer.setViewport(_prerenderViewport);
    renderer.setRenderTarget(prev);
  }
}
let matchWarmToken = 0;

/**
 * Avatares de muestra (player/avatarWarmUp.js + avatarWarmPlan.js): en la sala, tras la precarga de packs, un paso por
 * momento libre y sin entrada del jugador (crear un avatar, subir una textura o dibujar una pieza con un programa nuevo
 * en una escena mínima). Sus programas quedan enlazados y sus texturas en la GPU antes de la partida (al subir al avión
 * y al aterrizar eran tirones de 0.5-1.7 s) sin alargar la pantalla de carga ni trabar el menú. Si la partida empieza
 * antes de acabar, startMatchWarmUp hace lo que falte en la transición (la escena aún no se dibuja).
 * ?warmsincompilar: sin compileAsync previo de cada pieza (para comparar).
 */
const avatarWarmGroup = createAvatarWarmGroup(); // fuera de la escena: no lo recorren ni warmUpGpu ni la cola
const avatarWarmStats = (boot.avatarWarm = { maxStepMs: 0, steps: 0, maxKind: '', ms: 0 });
let avatarWarmer = null;
/** Personajes que calienta avatarWarmer: se le añaden los que llegan después (needCharacter). */
let avatarWarmSpecList = [];
let avatarWarmRunning = false;
function runAvatarWarm() {
  avatarWarmRunning = true;
  return runWhenIdle(avatarWarmer, { canRun: () => !ui.lobbyScreen.classList.contains('hidden'), stats: avatarWarmStats }).then(() => {
    avatarWarmRunning = false;
  });
}

/**
 * Hace falta este personaje (alguien de la sala lo lleva): se carga si aún no está y se calienta (texturas a la GPU) en los
 * momentos libres, como los del arranque. Sin avatar a medias: la sala y la partida rehacen el suyo al estar listo.
 * @param {string} id
 */
async function needCharacter(id) {
  if (isSoldierCharacterReady(id)) return;
  await ensureSoldierCharacter(id);
  if (!avatarWarmer || avatarWarmSpecList.some(([c]) => c === id)) return;
  avatarWarmSpecList.push([id, false]);
  if (!avatarWarmRunning) runAvatarWarm();
}
function startAvatarWarm() {
  if (avatarWarmer || !renderer.isWebGLRenderer) return;
  const t0 = performance.now();
  const lights = gpuWarmUp.sceneLights();
  const withCompile = !urlParams.has('warmsincompilar');
  avatarWarmSpecList = avatarWarmSpecs(isSoldierCharacterReady);
  avatarWarmer = createAvatarWarmWorker({
    specs: avatarWarmSpecList,
    createAvatar: (id, local) => addWarmAvatar(avatarWarmGroup, id, local),
    compilePart: withCompile ? (part) => gpuWarmUp.compileIsolated(part, lights).catch(() => {}) : null,
    drawPart: (part) => gpuWarmUp.drawIsolated(part, lights),
    uploadTexture: (tex) => renderer.initTexture(tex)
  });
  runAvatarWarm().then(() => {
    avatarWarmStats.ms = Math.round(performance.now() - t0);
    bootMark('avatares');
    startDeferredAudio();
  });
}

/**
 * Sonidos raros (sampleBank.js DEFERRED_SAMPLE): tras los avatares, en la sala, un archivo por momento libre y sin
 * entrada del jugador (como los avatares). Si la partida empieza antes, onGameStarted termina lo que falte.
 */
const audioDeferredStats = (boot.audioDeferred = { maxStepMs: 0, steps: 0, maxKind: '', ms: 0 });
function startDeferredAudio() {
  const t0 = performance.now();
  audio.loadSampleBank().then(() => {
    if (!audio.deferredSamplesWorker) return;
    runWhenIdle(audio.deferredSamplesWorker(), { canRun: () => !ui.lobbyScreen.classList.contains('hidden'), stats: audioDeferredStats }).then(() => {
      audioDeferredStats.ms = Math.round(performance.now() - t0);
      bootMark('sonidos');
    });
  });
}

gpuWarmUp.warmUpGpu().then(() => {
  gpuReady = true;
  bootMark('shaders');
  loadingUi.set(88, 'Preparando los gráficos…');
  boot.programsAtShaders = renderer.info.programs?.map((p) => p.name || p.type || '?') ?? [];
  gpuWarmUp.queueMapWarmUp();
  // Primera persona: brazos del pack y arma blanca listos, y los bytes de los demás packs, en segundo plano antes de la
  // primera partida (así nunca asoma el viewmodel de siempre mientras carga uno; viewmodel.preloadPacks)
  localPlayer.fpRig.preloadPacks(renderer).then((bytes) => {
    boot.fpPackBytes = bytes;
    bootMark('packs');
    startAvatarWarm();
  });
});

// Tamaño del lienzo: con la ventana y también con el contenedor (si la página arrancó oculta o minimizada, el
// navegador puede dar 0 × 0 y no volver a emitir 'resize' al mostrarse: el lienzo quedaba en 0 × 0 y todo negro)
function applyViewportSize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (!(w > 0 && h > 0)) return; // oculta: se conserva el tamaño anterior
  // La cámara del arma siempre (nace con el tamaño de la ventana al crear el jugador, segundos después que el renderer:
  // minimizada en la carga salía con aspecto NaN y, de vuelta al mismo tamaño, nada la arreglaba)
  localPlayer.onResize(w / h);
  const size = renderer.getSize(_viewportSize);
  if (size.x === w && size.y === h) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  onViewportResized?.();
}
/** Se asigna al crear la resolución dinámica: rehace sus límites con el presupuesto de píxeles de la nueva ventana. */
let onViewportResized = null;
const _viewportSize = new THREE.Vector2();
window.addEventListener('resize', applyViewportSize);
if (typeof ResizeObserver === 'function') new ResizeObserver(applyViewportSize).observe(container);

const ui = queryUiElements();
// Nombre del mapa de la partida en el minimapa (antes se usaba `ui` antes de crearlo: la carga se quedaba en 78 %)
if (ui.minimapLabel) ui.minimapLabel.textContent = mapDisplayName(initialMapCfg.mapId);

let planeState = null;
let stormState = null;
let myNickname = '';
// Personaje y arma inicial del selector de la sala (se reemplaza por el picker cuando existe el DOM)
let loadout = loadSavedLoadout();
const hudCache = createHudCache();

// Repetición al morir: se graba lo dibujado de cada jugador y los disparos (replayRecorder.js); al morir a manos de
// alguien se repiten los últimos 10 s desde sus ojos (killcam.js)
const replayRecorder = createReplayRecorder();
const killcamViewmodel = createKillcamViewmodel(localPlayer);
const killcam = createKillcam({
  scene,
  camera,
  recorder: replayRecorder,
  makeAvatar: (info) => createVoxelAvatar(info.name, info.colorIdx, false, info.weaponSkins, info.character, info.parachute),
  viewmodel: killcamViewmodel,
  realVehicleRoot: (id) => {
    const e = vehicleView.get(id);
    if (e) vehicleProxies.release(e);
    return e?.root ?? null;
  },
  deathCrate: (pos) => {
    for (const [id, item] of world.lootItemsData) {
      if (item.type === 'crate' && item.ownerName === myNickname && Math.hypot(item.x - pos.x, item.z - pos.z) < 3) {
        return world.lootMeshes.get(id) ?? null;
      }
    }
    return null;
  },
  makeProjectile: (type) => createProjectileMesh(type),
  disposeProjectile: (mesh) => disposeWeaponMesh(mesh),
  explode: (data) => {
    explosivesFx.explode(data);
    const d = Math.hypot(data.x - camera.position.x, data.y - camera.position.y, data.z - camera.position.z);
    if (data.kind === 'dud') audio.playGrenadeBounce?.(d, data);
    else if (data.kind === 'smoke') audio.playSmokeGrenade?.(d, data);
    else if (data.kind === 'fire') audio.playMolotov?.(d, data);
    else audio.playExplosion(d, data);
  },
  emitShot: (shot, muzzle, firstPerson) => {
    const from = shot.droneId ? shot.origin : muzzle || shot.origin; // (la torreta del dron no sale de sus manos)
    if (!from || !shot.endPoint) return;
    if (shot.weapon !== 'fists') {
      world.spawnShotFX(from, shot.endPoint, shot.hitPlayer, shot.extraEnds, null);
      gunFx.emitImpact(shot.endPoint, shot.origin, Boolean(shot.hitPlayer));
      _replayFwd.set(shot.endPoint.x - from.x, shot.endPoint.y - from.y, shot.endPoint.z - from.z);
      // En sus manos el fogonazo ya lo pone el arma en pantalla (el del mundo taparía la vista)
      if (!firstPerson && _replayFwd.lengthSq() > 1e-4) gunFx.emitShot({ weapon: shot.weapon, muzzle: from, forward: _replayFwd.normalize() });
    }
    const d = Math.hypot(from.x - camera.position.x, from.y - camera.position.y, from.z - camera.position.z);
    audio.playShot(shot.weapon, d, from, Boolean(shot.suppressed));
  }
});
const _replayFwd = new THREE.Vector3();

/** ¿Las cinemáticas están activas? Respeta el ajuste del jugador y ?sincinematicas en la URL (pruebas/E2E). */
const cinematicsDisabledByUrl = urlParams.has('sincinematicas');
const cinematicsEnabled = () => !cinematicsDisabledByUrl && getSettings().cinematics !== false;
/** Apariencia conocida de cada jugador de la partida actual (para la extracción 3D sin ampliar `game_over`). */
const matchRoster = new Map();
const cinematicOverlay = createCinematicOverlay();
const planeIntro = createPlaneIntroCinematic({ camera, overlay: cinematicOverlay });
const victoryCinematic = createVictoryCinematic({
  scene,
  camera,
  world,
  overlay: cinematicOverlay,
  makeAvatar: (info) => createVoxelAvatar(info.name, info.colorIdx ?? 0, false, info.weaponSkins || null, info.character || 'auto', 'auto'),
  hideRealAvatars: () => {
    const saved = [];
    if (localPlayer.avatar?.root) {
      saved.push({ root: localPlayer.avatar.root, visible: localPlayer.avatar.root.visible });
      localPlayer.avatar.root.visible = false;
    }
    for (const { avatar } of net.remotePlayers.values()) {
      if (avatar?.root) {
        saved.push({ root: avatar.root, visible: avatar.root.visible });
        avatar.root.visible = false;
      }
    }
    return saved;
  }
});
// Marcas (shared/pings.js): rueda del ratón o L. Una pulsación pone una marca azul fija donde apunta la mira; otra
// dentro de PING_DOUBLE_MS la vuelve roja (enemigo) en el mismo punto; pulsar con la mira sobre la tuya la quita.
// Las ven tus compañeros. No sigue a nadie: es solo un punto
const pingMarkers = createPingMarkers({
  camera,
  getSelfId: () => net.selfId,
  getSelfPos: () => (localPlayer.alive ? localPlayer : camera.position),
  onAdd: (ping) => audio.playPing?.(ping.kind)
});
const _pingDir = new THREE.Vector3();
const _pingTo = new THREE.Vector3();
/** Última pulsación de marcar (hora y lo que hizo) y la marca propia viva según lo que se mandó. */
let lastPing = null;
let myPing = null;
localPlayer.onPingRequest = () => {
  const now = performance.now();
  if ((lastPing && now - lastPing.t < 60) || !currentMap || !localPlayer.alive) return;
  if (myPing && now > myPing.until) myPing = null;
  const cam = camera.position;
  camera.getWorldDirection(_pingDir);
  let aimingAtOwn = false;
  if (myPing) {
    _pingTo.set(myPing.x, myPing.y, myPing.z).sub(cam);
    const along = _pingTo.dot(_pingDir);
    if (along > 0) {
      const perp = _pingTo.addScaledVector(_pingDir, -along).length();
      aimingAtOwn = perp < Math.max(0.5, along * Math.tan(PING_REMOVE_AIM_RAD));
    }
  }
  const action = pingPressAction(now, lastPing, aimingAtOwn);
  if (action === 'enemy') {
    // La azul recién puesta pasa a roja en el mismo punto
    net.sendPing({ kind: 'enemy', x: lastPing.x, y: lastPing.y, z: lastPing.z });
    lastPing = { ...lastPing, t: now, kind: 'enemy' };
    myPing = { ...lastPing, until: now + PING_TTL_MS };
    return;
  }
  if (action === 'clear') {
    net.sendPing({ kind: 'clear', x: 0, y: 0, z: 0 });
    lastPing = { t: now, kind: 'clear' };
    myPing = null;
    return;
  }
  // Primer choque entre el mundo y lo que hay encima (soldados, bots, muñecos, vehículos, objetos): la marca cae justo
  // sobre lo que se apunta (ui/pingAim.js), fija en ese punto
  const wall = raycastVoxels(currentMap, cam, _pingDir, 500);
  const bodies = [];
  for (const e of net.remotePlayers.values()) {
    if (!e.alive || !e.avatar || e.avatarShown === false || e.state === PLAYER_STATE.PLANE || e.state === PLAYER_STATE.LOBBY) continue;
    const p = e.avatar.root.position;
    const low = isProneMoveMode(e.moveMode) ? 0.6 : e.moveMode === MOVE_MODE.CROUCH_IDLE || e.moveMode === MOVE_MODE.CROUCH_WALK ? 1.25 : undefined;
    bodies.push({ x: p.x, y: p.y, z: p.z, height: low });
  }
  const loot = [];
  for (const it of world.lootItemsData?.values() || []) loot.push({ x: it.x, y: it.y ?? 0, z: it.z });
  const hit = pickPingHit(cam, _pingDir, wall.hit ? wall.dist : Infinity, { bodies, vehicles: vehicleView.pingBoxes(), loot }, 500);
  if (!hit) return; // al cielo: nada que marcar
  // En el mundo, un poco por encima del suelo; sobre un soldado o un vehículo, en el punto mismo
  const lift = hit.what === 'world' ? 0.25 : 0;
  const x = cam.x + _pingDir.x * hit.dist;
  const y = cam.y + _pingDir.y * hit.dist + lift;
  const z = cam.z + _pingDir.z * hit.dist;
  net.sendPing({ kind: 'go', x, y, z });
  lastPing = { t: now, kind: 'go', x, y, z };
  myPing = { ...lastPing, until: now + PING_TTL_MS };
};

/** Retraso con que se dibuja a los demás (ms): un evento que llega ahora se ve dentro de esto. */
const drawDelayMs = () => net.serverClock?.delay ?? 100;

// La grabadora copia los campos: un solo objeto para todos (a 165 Hz con 26 jugadores eran miles por segundo). Cada tipo de
// entidad escribe todos los suyos; los que no lleva vuelven a su valor por defecto
const _rec = {};
function replayFields(x, y, z, yaw, pitch) {
  _rec.x = x;
  _rec.y = y;
  _rec.z = z;
  _rec.yaw = yaw;
  _rec.pitch = pitch;
  _rec.look = _rec.phase = _rec.speed = _rec.state = _rec.mode = _rec.equipped = undefined;
  _rec.sliding = _rec.crouch = _rec.healing = _rec.ads = _rec.shield = _rec.roll = _rec.steer = _rec.rotor = _rec.veh = _rec.seat = undefined;
  return _rec;
}
/** Datos del propio jugador para su doble: el mismo objeto mientras no cambien. */
let _ownReplayInfo = null;
function ownReplayInfo(lp) {
  if (!lp.avatarInfo) return null;
  if (_ownReplayInfo?.from !== lp.avatarInfo || _ownReplayInfo.weaponSkins !== lp.weaponSkins) {
    _ownReplayInfo = { ...lp.avatarInfo, weaponSkins: lp.weaponSkins, from: lp.avatarInfo };
  }
  return _ownReplayInfo;
}

/** Guarda lo dibujado este fotograma (el propio vivo y los demás visibles) para la repetición. */
function recordReplayFrame() {
  const now = performance.now();
  const lp = localPlayer;
  if (lp.active && lp.alive && lp.avatar && net.selfId && lp.state !== PLAYER_STATE.PLANE && lp.state !== PLAYER_STATE.LOBBY) {
    const p = lp.avatar.root.position;
    const f = replayFields(p.x, p.y, p.z, lp.avatar.root.rotation.y, lp.pitch);
    f.look = lp.yaw;
    f.phase = lp.renderWalkPhase ?? lp.walkPhase;
    f.speed = Math.hypot(lp.vx || 0, lp.vz || 0);
    f.state = lp.state;
    f.mode = lp.drawnMode ?? lp.moveMode;
    f.equipped = lp.equipped;
    f.sliding = lp.isSliding;
    f.crouch = lp.isCrouching;
    f.healing = lp.isHealing;
    f.ads = lp.aimingZoom && lp.state === PLAYER_STATE.GROUND;
    f.shield = lp.shield;
    f.veh = lp.state === PLAYER_STATE.VEHICLE ? lp.vehicleId : null;
    f.seat = lp.seat;
    replayRecorder.record(net.selfId, now, f, ownReplayInfo(lp));
  }
  for (const e of net.remotePlayers.values()) {
    if (!e.alive || e.drawnFrame !== net.drawFrame) continue; // solo si se animó en este fotograma
    if (e.state === PLAYER_STATE.PLANE || e.state === PLAYER_STATE.LOBBY) continue;
    const p = e.avatar.root.position;
    const f = replayFields(p.x, p.y, p.z, e.avatar.root.rotation.y, e.pitch || 0);
    f.look = e.yaw;
    f.phase = e.drawnPhase;
    f.speed = e.drawnSpeed;
    f.state = e.state;
    f.mode = e.drawnMode;
    f.equipped = e.equipped;
    f.sliding = e.isSliding;
    f.crouch = e.isCrouching;
    f.healing = e.isHealing;
    f.ads = e.ads;
    f.shield = e.shield;
    f.veh = e.state === PLAYER_STATE.VEHICLE ? e.vehicleId : null;
    f.seat = e.seat;
    replayRecorder.record(e.id, now, f, e.avatarInfo);
  }
  // Drones (la pose dibujada, con la inclinación del cuerpo)
  if (world.dronesById?.size) {
    for (const d of world.dronesById.values()) {
      const p = d.root.position;
      replayRecorder.record(
        `drn:${d.id}`,
        now,
        { x: p.x, y: p.y, z: p.z, yaw: d.yaw, pitch: d.holder.rotation.x, roll: d.holder.rotation.z },
        { type: d.type, owner: d.state?.owner ?? null, fired: d.state?.fired ? [...d.state.fired] : null }
      );
    }
  }
  // Pistas que ya acabaron (proyectiles que estallaron, drones que se fueron), cada pocos segundos
  if (now - (recordReplayFrame.prunedAt || 0) > 3000) {
    recordReplayFrame.prunedAt = now;
    replayRecorder.prune(now);
  }
  // Vehículos (los destruidos no: su carcasa no se mueve)
  vehicleView.forEach((v) => {
    if (v.burnt || !v.states.length) return;
    const r = v.root;
    const f = replayFields(r.position.x, r.position.y, r.position.z, r.rotation.y, -r.rotation.x);
    f.roll = r.rotation.z;
    f.speed = v.drawnSpeed || 0;
    f.steer = v.drawnSteer || 0;
    f.rotor = v.drawnRotor || 0;
    v.replayInfo ??= { vehicleType: v.type, vehicleId: v.id };
    v.replayKey ??= `veh:${v.id}`;
    replayRecorder.record(v.replayKey, now, f, v.replayInfo);
  });
}
const hudSensorState = createHudSensorState(CLIENT_PERF_CONFIG.hudSensorIntervalSec);
const getMap = () => currentMap;
const getPlaneState = () => planeState;
const getStormState = () => stormState;
/** Oculta óptica, retícula, visión nocturna y filtro verde (muerte, fin de partida, volver a la sala) y sincroniza la caché del HUD. */
function hideOpticsUi() {
  ui.sniperScopeOverlay?.classList.add('hidden');
  ui.reflexReticle?.classList.add('hidden');
  ui.nvOverlay?.classList.add('hidden');
  ui.gameContainer?.classList.remove('nv-active');
  hudCache.scopeHidden = true;
  hudCache.reflexHidden = true;
  hudCache.nvHidden = true;
  hudCache.nvActive = false;
  hudCache.scopeKey = 'none';
}
const hud = createHud({ ui, localPlayer, camera, world, hudCache, hudSensorState, getMap, getPlaneState, getStormState });
// Arcos rojos alrededor de la mira que señalan de dónde viene cada golpe recibido
const damageIndicator = createDamageIndicator();
// Al morir: pantalla de eliminado (deathScreen.js), la repetición, y abajo la información (deathSummary.js)
const damageLog = createDamageLog();
const deathScreen = createDeathScreen();
const deathInfo = createDeathInfo();
let lifeStartedAt = performance.now(); // para el «tiempo vivo»
let roundCutAt = 0; // cuándo se corta la repetición: la siguiente ronda (Equipos) o la reaparición (Resurgimiento)
function hideDeathUi() {
  deathScreen.hide();
  deathInfo.hide();
}
function resetDeathSummary() {
  damageLog.clear();
  hideDeathUi();
  lifeStartedAt = performance.now();
  roundCutAt = 0;
}
const minimap = createMinimap({
  canvas: ui.minimapCanvas,
  world,
  localPlayer,
  getStormState,
  getPlaneState,
  getAirdrops: () => airdropFx,
  getPings: () => pingMarkers.list()
});
if (currentMap) minimap.bake(currentMap);
else ui.lobbyScreen.classList.add('no-world'); // sin mapa detrás: la portada de fondo (style.css)
const killfeed = createKillfeed(ui.killfeed);
const lobby = createLobby({
  ui,
  getSelfId: () => net.selfId,
  onKick: (id) => net.kickPlayer(id),
  onTransferHost: (id) => net.transferHost(id)
});
// Granadas, cohetes y minas en vuelo, explosiones, humo y fuego
// Huecos de bala y quemados de explosiones que quedan en paredes y suelo
const decals = createDecals(scene, () => currentMap, () => localPlayer, () => world);
// Huellas en la arena de los otros jugadores y bots (con sus posiciones interpoladas)
const remoteFootprints = createRemoteFootprints(decals);
// Vainas que caen y humo del cañón al disparar
const gunFx = createGunFx(scene, () => currentMap, () => localPlayer, { addLightAnchor: world.addLightAnchor.bind(world) });
// Armas blancas lanzadas: el modelo que vuela y se clava (world/thrownBlades.js)
const thrownBlades = createThrownBlades(scene, {
  createMesh: (variant) => createWeaponVariantMesh('fists', variant),
  disposeMesh: (mesh) => disposeWeaponMesh(mesh, isSharedArmasV1Geometry)
});
world.impactFxExternal = true; // sin los cuadritos amarillos de impacto: polvo, astillas y chispas de gunFx
const _splash = { x: 0, y: 0, z: 0 };

/** ¿La bala de `from` a `to` entra al agua? Deja en _splash dónde cruza la superficie. */
function bulletWaterSplash(from, to) {
  const map = currentMap;
  const wl = map?.waterLevel ?? WATER_LEVEL;
  if (!map || to.y > wl + 0.05 || from.y <= wl) return false;
  const k = (from.y - wl) / (from.y - to.y || 1);
  _splash.x = from.x + (to.x - from.x) * k;
  _splash.y = wl;
  _splash.z = from.z + (to.z - from.z) * k;
  return getWaterDepthAt(map, _splash.x, _splash.z) > 0.05;
}

const _pierce = { entry: { x: 0, y: 0, z: 0 }, exit: { x: 0, y: 0, z: 0 } };

/**
 * Impacto de una bala en `point` (viene de `from`): sangre si dio en alguien; si no, salpicadura en el agua, o hueco
 * (decals.js) y el polvo, astillas o chispas de su material (gunFx.js), con su sonido. Lo llama la trazadora al llegar la
 * punta (effects.js onTracerArrive) y la corrección BULLET_IMPACT.
 */
function bulletImpactAt(weapon, from, point, flesh) {
  if (!point || !from) return;
  if (weapon === 'fists') {
    if (flesh) audio.playBulletImpact?.(weapon, point, { flesh: true });
    return;
  }
  // Atravesó una cerca por el camino: hueco y astillas hacia el tirador en la entrada, y hacia adelante en la salida
  if (decals.addPierceMarks(from, point, _pierce)) {
    gunFx.emitImpact(_pierce.entry, from, false, 'wood');
    gunFx.emitImpact(_pierce.exit, point, false, 'wood');
    audio.playBulletImpact?.(weapon, _pierce.entry, { tag: 'fence' });
  }
  if (flesh) {
    gunFx.emitImpact(point, from, true);
    audio.playBulletImpact?.(weapon, point, { flesh: true });
    return;
  }
  if (bulletWaterSplash(from, point)) {
    gunFx.emitImpact(_splash, from, false, 'water');
    audio.playBulletImpact?.(weapon, _splash, { water: true });
    return;
  }
  const hole = decals.addBulletHole(from, point);
  gunFx.emitImpact(point, from, false, hole ? impactMaterial(hole) : 'stone');
  if (hole) audio.playBulletImpact?.(weapon, point, hole);
}

// La punta de una trazadora llegó: su impacto (el principal, o el perdigón endIdx)
world.onTracerArrive = (shot, endIdx) => {
  const end = endIdx < 0 ? shot.endPoint : shot.extraEnds?.[endIdx];
  bulletImpactAt(shot.weapon, shot.origin, end, endIdx < 0 && Boolean(shot.hitPlayer));
};
const _remoteMuzzle = new THREE.Vector3();
const _selfMuzzle = new THREE.Vector3();
const _selfFwd = new THREE.Vector3();
const _selfUp = new THREE.Vector3();
const _selfQuat = new THREE.Quaternion();
const _selfPin = new THREE.Vector3();
const _selfEye = new THREE.Vector3();
const _liveMuzzle = new THREE.Vector3();
const _liveEye = new THREE.Vector3();
const _liveFwd = new THREE.Vector3();
const _liveUp = new THREE.Vector3();

/**
 * Trazadoras propias en primera persona: su inicio sigue a la cámara y al arma de ESTE fotograma (tras mover la cámara,
 * antes de dibujar), así no se ladean al correr de lado ni se separan de la boca con el clip de disparo.
 */
function refreshOwnTracers() {
  if (localPlayer.viewMode !== 'first' || !world.anyPinnedTracer()) return;
  const cam = localPlayer.camera;
  const live = localPlayer.getFirstPersonMuzzle(_liveMuzzle) ? _liveMuzzle : null; // también pone al día matrixWorld
  cam.getWorldPosition(_liveEye);
  cam.getWorldDirection(_liveFwd);
  _liveUp.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(_selfQuat));
  world.refreshPinnedTracers(_liveEye, _liveFwd, _liveUp, live, localPlayer.fpRig.adsBlend || 0);
}
const _remoteFwd = new THREE.Vector3();
const _blastPos = new THREE.Vector3();
const _blastDir = new THREE.Vector3();

/**
 * Rebufo, gases y fogonazo al disparar un arma pesada (world/explosivesFx.launchBlast; tarea 18), para el propio y los
 * demás: el RPG-7 y el Javelin desde la cola del tubo al hombro (la dirección de su mirada).
 */
function emitHeavyLaunchFx(data) {
  const wSpec = WEAPONS[data.weapon];
  if (!wSpec?.projectile) return;
  const self = data.shooterId === net.selfId;
  const entry = self ? null : net.remotePlayers.get(data.shooterId);
  const avatar = self ? localPlayer.avatar : entry?.avatar;
  if (wSpec.projectile !== 'rocket' && wSpec.projectile !== 'javelin') return;
  const yaw = self ? localPlayer.yaw : entry?.yaw || 0;
  const pitch = self ? localPlayer.pitch : entry?.pitch || 0;
  if (self) localPlayer.camera.getWorldDirection(_blastDir);
  else _blastDir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  // Cola del tubo: al hombro derecho, medio metro por detrás; a la altura del origen del disparo (los ojos o la boca del
  // tubo al hombro, validado por el servidor): vale de pie, agachado o cuerpo a tierra
  const px = self ? localPlayer.x : avatar?.root.position.x ?? data.origin.x;
  const pz = self ? localPlayer.z : avatar?.root.position.z ?? data.origin.z;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  _blastPos.set(px - cy * 0.18, data.origin.y - 0.05, pz + sy * 0.18).addScaledVector(_blastDir, -0.45);
  explosivesFx.launchBlast(wSpec.projectile, _blastPos, _blastDir, blastDistance(_blastPos));
}

/** El hueco de una bala del dron se busca desde cerca: desde arriba lo taparía el techo invisible de los escenarios. */
function nearImpactOrigin(from, point) {
  const len = Math.hypot(point.x - from.x, point.y - from.y, point.z - from.z) || 1;
  const k = Math.min(1, 8 / len);
  return { x: point.x - (point.x - from.x) * k, y: point.y - (point.y - from.y) * k, z: point.z - (point.z - from.z) * k };
}

const _droneMuzzle = new THREE.Vector3();
/** Torreta del Halcón (SHOT_FIRED con droneId): trazadora, fogonazo en el dron y sonido. */
function droneGunShot(data) {
  const self = data.shooterId === net.selfId;
  replayRecorder.recordShot(performance.now() + (self ? 0 : drawDelayMs()), {
    shooterId: data.shooterId, droneId: data.droneId, origin: data.origin, endPoint: data.endPoint, extraEnds: [],
    weapon: data.weapon, hitPlayer: data.hitPlayer
  });
  let from = data.origin;
  // Mirando desde la torreta, la boca es la cámara: la trazadora sale por debajo para que se vea
  if (self && droneControl.viewOnDrone()) from = _droneMuzzle.set(0, -2.5, -9).applyMatrix4(camera.matrixWorld);
  const ballistic = HALCON_GUN;
  world.spawnShotFX(from, data.endPoint, data.hitPlayer, [], null, ballistic, false, { ...data, origin: nearImpactOrigin(data.origin, data.endPoint) });
  const heard = self ? 0 : Math.hypot(data.origin.x - localPlayer.x, data.origin.y - localPlayer.y, data.origin.z - localPlayer.z);
  audio.playShot(data.weapon, heard, self ? null : data.origin, false, false);
  if (self) return;
  const len = Math.hypot(data.endPoint.x - data.origin.x, data.endPoint.y - data.origin.y, data.endPoint.z - data.origin.z);
  audio.playBulletFlyby?.(data.weapon, data.origin, data.endPoint, bulletTimeOfFlight(ballistic, len));
  _remoteFwd.set(data.endPoint.x - data.origin.x, data.endPoint.y - data.origin.y, data.endPoint.z - data.origin.z);
  if (_remoteFwd.lengthSq() > 1e-4) {
    _droneMuzzle.set(data.origin.x, data.origin.y, data.origin.z);
    gunFx.emitShot({ weapon: data.weapon, muzzle: _droneMuzzle, forward: _remoteFwd.normalize() });
  }
}

/** Distancia de la cámara a un efecto (lejos, launchBlast lo simplifica o no lo dibuja). */
function blastDistance(p) {
  const c = localPlayer.camera.position;
  return Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z);
}
/** Carga C4 (shared/config.js EXPLOSIVES): su detonador sale con cargas propias puestas. */
const C4_TYPE = 'v2:bomba-mochila';
const explosivesFx = createExplosivesFx(scene, () => currentMap, {
  // Calidad «movil»: humo de granada con menos bolas, más grandes (cubre lo mismo con menos capas transparentes)
  smokePuffs: quality.smokePuffs,
  addLightAnchor: world.addLightAnchor.bind(world),
  onScorch: (x, y, z, r) => decals.addScorch(x, y, z, r),
  // C4 pegado a un vehículo: cuelga de su modelo dibujado (tarea 17)
  getVehicleRoot: (id) => vehicleView.get(id)?.root || null,
  // Explosiones con partículas de three.quarks: solo con el renderizador WebGL (en WebGPU, los efectos de siempre)
  // (particleScale: «movil» con un 35 %; sin él, la mitad con lowDetail)
  quarks: renderer.isWebGLRenderer ? createQuarksExplosions(scene, { lowDetail: Boolean(quality.lowDetail), particleScale: quality.particleScale }) : null,
  onBounce(x, y, z) {
    audio.playGrenadeBounce?.(Math.hypot(x - localPlayer.x, y - localPlayer.y, z - localPlayer.z), { x, y, z });
  },
  // Granada de mortero que cae: silbido cerca de donde va a caer (tarea 18)
  onIncoming(x, y, z, eta) {
    audio.playIncomingShell?.(Math.hypot(x - localPlayer.x, y - localPlayer.y, z - localPlayer.z), { x, y, z }, eta);
  }
});
// Paquete de suministros: C-130 y caja en paracaídas; al tocar suelo, humo verde que se ve desde lejos
let airdropSmokeId = 0;
// Vehículos de tierra (modelos por código con los materiales del juego; configureVehicleModels va arriba, antes del
// primer precalentado, con un vehículo de cada tipo oculto)
// ==================== CAMPO DE PRUEBAS (solo en este cliente) ====================
// Entorno (hora, niebla, nubes) y vitrinas configurables; se activan en el mapa plano y se deshacen al salir.
const testEnvironment = createTestEnvironment(world);
const showcase = createShowcase({ scene, getMap: () => (testFieldMatch ? currentMap : null) });
/** Al entrar o salir del campo de pruebas: vitrinas puestas o quitadas, entorno como en el juego. */
function syncTestFieldScene() {
  testEnvironment.reset();
  // reset() deja el cielo y las luces como al abrir el juego (de día) y borra la intensidad base: sin esto, una partida
  // de noche empezaba con el sol y el cielo del día
  world.applyTimeOfDay(world.timeOfDay || 'day');
  showcase.rebuild();
  if (!testFieldMatch) testFieldPanel?.close();
}
const _tfDir = new THREE.Vector3();
/** Punto fijo que pone la consola de un piso mientras ejecuta un botón (frente a la consola solo está el muro). */
let testFieldAimOverride = null;
/** Punto del mundo al que apunta la cámara (hasta 200 m), o null si mira al cielo. */
function testFieldAimPoint() {
  if (testFieldAimOverride) return testFieldAimOverride;
  if (!currentMap) return null;
  camera.getWorldDirection(_tfDir);
  const hit = raycastVoxels(currentMap, camera.position, _tfDir, 200);
  if (!hit.hit) return null;
  const d = Math.max(0, hit.dist - 0.05);
  return { x: camera.position.x + _tfDir.x * d, y: camera.position.y + _tfDir.y * d, z: camera.position.z + _tfDir.z * d };
}
let localFxId = 0;
/** Efecto visual sin daño (fx de la consola) donde se apunta o 8 m delante. */
function playLocalFx(kind) {
  let at = testFieldAimPoint();
  if (!at) {
    at = { x: localPlayer.x + Math.sin(localPlayer.yaw) * -8, y: localPlayer.y, z: localPlayer.z + Math.cos(localPlayer.yaw) * -8 };
    at.y = currentMap ? currentMap.getGroundHeightAt(at.x, at.z, at.y + 2) : at.y;
  }
  const id = `local_fx_${++localFxId}`;
  switch (kind) {
    case 'explosion': explosivesFx.explode({ id, x: at.x, y: at.y, z: at.z, r: 6 }); break;
    case 'aturdidora': explosivesFx.explode({ id, kind: 'stun', x: at.x, y: at.y, z: at.z, r: 6 }); break;
    case 'humo': explosivesFx.addArea({ id, kind: 'smoke', x: at.x, y: at.y, z: at.z, r: 5, durationMs: 15000 }); break;
    case 'fuego': explosivesFx.addArea({ id, kind: 'fire', x: at.x, y: at.y, z: at.z, r: 3.5, durationMs: 10000 }); break;
    case 'chispas': explosivesFx.explode({ id, kind: 'fire', x: at.x, y: at.y, z: at.z, r: 2 }); break;
    case 'impactos': {
      const origin = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
      for (let i = 0; i < 6; i++) {
        const end = { x: at.x + (Math.random() - 0.5) * 1.5, y: at.y + Math.random() * 1.2, z: at.z + (Math.random() - 0.5) * 1.5 };
        gunFx.emitImpact(end, origin, false);
        decals.addBulletHole(origin, end);
      }
      break;
    }
    default: return false;
  }
  return true;
}
const vehicleView = createVehicleView(scene, {
  onHitSparks(x, y, z) {
    for (let i = 0; i < 6; i++) {
      world._acquireParticle(
        x + (Math.random() - 0.5) * 0.4,
        y + (Math.random() - 0.5) * 0.3,
        z + (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 5.2,
        1.6 + Math.random() * 2.8,
        (Math.random() - 0.5) * 5.2,
        world.poolMats.sparkGold,
        0.28,
        9.5,
        0.38,
        -0.9
      );
    }
  },
  onEngineSmoke(x, y, z, burnt) {
    world._acquireParticle(
      x + (Math.random() - 0.5) * 0.35,
      y,
      z + (Math.random() - 0.5) * 0.35,
      (Math.random() - 0.5) * 0.65,
      1.7 + Math.random() * 1.1,
      (Math.random() - 0.5) * 0.65,
      world.poolMats.darkSmoke,
      1.35,
      -0.35,
      burnt ? 1.45 : 1.05,
      1.8
    );
    if (burnt && Math.random() < 0.45) {
      world._acquireParticle(
        x + (Math.random() - 0.5) * 0.3,
        y - 0.1,
        z + (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 0.8,
        1.4 + Math.random() * 1.2,
        (Math.random() - 0.5) * 0.8,
        world.poolMats.fireOrange,
        0.45,
        -0.5,
        0.95,
        -1.1
      );
    }
  }
});
const vehicleProxies = createVehicleProxies(scene); // los aparcados, en pocas llamadas de dibujo
world.vehicleView = vehicleView;
localPlayer.vehicleView = vehicleView;
const airdropFx = createAirdropFx(scene, {
  onLanded: ({ x, y, z }) => {
    explosivesFx.addArea({ id: `airdrop_smoke_${++airdropSmokeId}`, kind: 'smoke', x, y, z, r: 2.4, durationMs: 30000, color: '#4ade80' });
  }
});
// En partida la apariencia de cada ranura la decide el servidor (el botín recogido trae su propio modelo)
let lastServerSkins = null;
function applyServerSkins(skins) {
  // Arma blanca lanzada: se pasó a puños sin esperar al servidor; si no lo confirmó (lanzamiento rechazado), manda él
  if (skins && skins === lastServerSkins && localPlayer.meleeLocalAt && performance.now() - localPlayer.meleeLocalAt > 1200) {
    localPlayer.meleeLocalAt = 0;
    if (localPlayer.weaponSkins?.fists !== skins.fists) localPlayer.setWeaponSkins(skins);
  }
  if (skins === lastServerSkins) return;
  lastServerSkins = skins;
  localPlayer.setWeaponSkins(skins);
}
const audioLookDir = new THREE.Vector3();

/** El jugador propio queda abatido (modo Equipos): suelta todo y se queda en el suelo. */
function goDown(seconds) {
  localPlayer.downed = seconds;
  cratePanel.close();
  practiceArsenal.close();
  releaseRevive();
  audio.cancelReload?.();
  localPlayer.reloading = false;
  localPlayer.cancelClientHeal?.(false);
  localPlayer.fpRig?.clearBandage?.();
  localPlayer.fpRig?.resetInteract?.();
  localPlayer.interruptEmote?.();
  localPlayer.grenadeCookStart = null;
  localPlayer.mouseDownLeft = false;
  localPlayer.pendingShotPress = false;
  localPlayer.aimingZoom = false;
  localPlayer.endSlide();
  localPlayer.isCrouching = false;
  localPlayer.isProne = true;
  localPlayer.equipped = 'fists';
  localPlayer.setEquippedWeaponVisual('fists', true);
}

/** Lo levantaron: de pie y con el arma que llevaba. */
function standUpRevived(at) {
  localPlayer.downed = 0;
  localPlayer.isProne = false;
  localPlayer.hp = at.hp;
  localPlayer.maxHp = at.maxHp ?? localPlayer.maxHp;
  localPlayer.equipped = at.equipped || 'fists';
  localPlayer.setEquippedWeaponVisual(localPlayer.equipped, true);
}

/** Mensajes del chat en plena partida (aviso corto): los del equipo en todos los equipos; los demás, en el móvil. */
let matchChatToast = null;
/** Último estado de la sala (fase, anfitrión, jugadores) para la consola (F2); antes de la red, que lo rellena. */
let lastLobbyState = null;
/** La partida en curso es el campo de pruebas (mapa plano; rust/cocora-sala/src/campo.rs). */
let testFieldMatch = false;
const net = new NetworkManager(scene, {
  onNetworkInfo(info) {
    lobby.showNetworkInfo(info);
    // El servidor se reinició con otro código: recargar para no jugar con la simulación vieja (los choques y el
    // movimiento se calculan también aquí; con versiones distintas había tirones y objetos que se atravesaban)
    if (info.buildId) {
      if (!pageBuildId) pageBuildId = info.buildId;
      else if (info.buildId !== pageBuildId) reloadForNewBuild();
    }
    // El código compartido cambió en el disco y el servidor sigue con el de antes: lo que manda ya no se lee bien
    if (info.staleCode) hud.showToast?.('El servidor quedó con código viejo: hay que reiniciarlo', 'alert-triangle');
  },

  onLobbyJoined(data) {
    // La partida acabó mientras se reconectaba: a la sala (si no, se quedaba la vista de una partida que ya no existe)
    // También si ya había salido a ella: los botones de empezar seguían bloqueados por la partida de los demás
    if (data?.phase === GAME_PHASE.LOBBY && (localPlayer.active || leftMatch)) this.onReturnedToLobby();
    lobby.showWaitingRoom();
    // Ya se conoce el id propio: reevaluar si este jugador es el anfitrión (por si el estado llegó antes)
    lobby.refreshHostControls();
    // El servidor necesita la apariencia de armas para repartirla a los demás jugadores
    if (localPlayer.weaponSkins) net.sendWeaponSkins(localPlayer.weaponSkins);
    sendLoadout();
  },

  /**
   * Cuenta en el servidor (rust/cocora-server/src/cuentas.rs). La primera vez pide lo guardado en este navegador; después manda él: sus
   * estadísticas pisan la copia de aquí (al entrar y al terminar cada partida).
   */
  onAccount({ needsImport, data, recovered }) {
    accountPanel.enable();
    if (recovered) {
      // Cuenta traída con su código: sus datos pasan a ser los de este navegador y la página vuelve a cargar con ellos
      saveStats(data.stats);
      if (data.nombre) saveNickname(data.nombre);
      if (data.loadout) saveLoadout(data.loadout);
      if (data.skins) saveWeaponSkins(data.skins);
      newsModal.setSeen(data.novedades);
      accountPanel.recovered();
      setTimeout(() => location.reload(), 600);
      return;
    }
    if (needsImport) {
      net.sendAccountImport({ stats: loadStats(), loadout, skins: localPlayer.weaponSkins, novedades: newsModal.seen() });
      return;
    }
    const before = levelOf(loadStats()).level;
    saveStats(data.stats);
    mainMenu.refreshStats();
    if (levelOf(loadStats()).level !== before && net.selfId) sendLoadout(); // el nivel que ven los demás en la sala
    // Novedades vistas: vale la más avanzada de las dos (la ventana pudo cerrarse antes de entrar a la sala)
    if (newsModal.seen() > data.novedades) net.sendNewsSeen(newsModal.seen());
    else newsModal.setSeen(data.novedades);
  },

  /** Código de recuperación nuevo, o por qué no valió el que se escribió (ui/accountPanel.js). */
  onAccountRecovery(res) {
    accountPanel.onRecovery(res);
  },

  /** El anfitrión nos expulsó: aviso a pantalla completa (el servidor ya cerró la conexión). */
  onConnectionChange({ connected }) {
    if (connected) hud.showToast('Conexión recuperada', 'wifi');
    else hud.showToast('Conexión perdida con el servidor… reconectando', 'wifi-off');
  },
  onKicked({ by, reason, max } = {}) {
    finishReport();
    // También la sala llena y la misma partida abierta en otra pestaña (rust/cocora-server/src/red.rs)
    const [title, note] = reason === 'full'
      ? ['La sala está llena', max ? `Ya hay ${max} jugadores. Vuelve a intentarlo cuando salga alguien.` : 'Vuelve a intentarlo en un momento.']
      : reason === 'replaced'
      ? ['Sigues jugando en otra pestaña', 'Esta partida se abrió en otro lugar con tu mismo jugador.']
      : ['Te expulsaron de la sala', `${by || 'El anfitrión'} te sacó de la sala.`];
    document.exitPointerLock?.();
    const el = document.createElement('div');
    el.className = 'spec-menu kicked-overlay';
    el.setAttribute('role', 'alertdialog');
    el.innerHTML = `<div class="spec-menu-box">
        <div class="spec-menu-kicker">Sala</div>
        <h2></h2>
        <p class="spec-menu-note"></p>
        <button type="button" class="spec-btn spec-btn-primary">↻ Volver a entrar</button>
      </div>`;
    el.querySelector('h2').textContent = title;
    el.querySelector('.spec-menu-note').textContent = note;
    el.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(el);
  },

  onLobbyChat(msg) {
    if (msg?.scope !== 'team') lobbyChat.add(msg);
    matchChatToast?.(msg);
  },
  onLobbyChatHistory(data) {
    lobbyChat.setHistory(data.messages);
  },

  onLobbyState(data) {
    lastLobbyState = data; // la consola (F2) mira quién es el anfitrión, la fase y los jugadores
    // También llega con la partida en curso (alguien se conecta): ahí no se corta la repetición ni se borran las marcas
    if (data.phase === GAME_PHASE.LOBBY) {
      killcam.stop();
      pingMarkers.clear();
    }
    lobby.renderLobbyState(data);
    teamLobby.render(data);
    resurgenceLobby.render(data);
    gunGameLobby.render(data);
    ctfLobby.render(data);
    lobbyCharacters = new Set((data.players || []).map((p) => p.character));
    // En plena partida solo llegan espectadores, que no se ven: su personaje se carga al volver a la sala
    if (!localPlayer.active) for (const id of lobbyCharacters) needCharacter(id);
    // Los demás jugadores reales (no bots) se ven en la sala junto al propio
    lobbyShowcase.setMates(
      (data.players || []).filter((p) => !p.isBot && p.id !== net.selfId).map((p) => ({
        id: p.id,
        name: p.name,
        level: p.level,
        character: p.character,
        weaponSkins: p.weaponSkins,
        colorIdx: p.colorIdx,
        host: p.id === data.hostId,
        emote: p.emote || ''
      }))
    );
    const me = (data.players || []).find((p) => p.id === net.selfId);
    lobbySelfEmote = me?.emote || '';
    lobbyShowcase.setSelfEmote(lobbySelfEmote);
    if (me) lobbyShowcase.setSelf({ name: me.name, level: levelOf(loadStats()).level, host: me.id === data.hostId });
    // Modo cámara cenital de auditoría (?debug_cam=calle72_cenital): preservar malecon_sur sin que la sala lo reemplace
    if (debugCenital72) {
      ui.lobbyScreen.classList.add('hidden');
      ui.hudScreen.classList.add('hidden');
      return;
    }
    // La sala solo anuncia el mapa y la semilla de la próxima partida: se arma al pulsar JUGAR (buildMatchMap), no aquí
    if (data.timeOfDay) world.timeOfDay = sanitizeTimeOfDay(data.timeOfDay);
    // Tras el Modo Zombie (de noche), la sala vuelve a la hora que tenía elegida
    if (zombieNight && data.phase === GAME_PHASE.LOBBY) {
      zombieNight = false;
      world.applyTimeOfDay(world.timeOfDay || 'day');
    }
    if (data.cloudiness || data.timeOfDay) {
      world.applyCloudiness(data.cloudiness || world.cloudiness || 'auto', data.nextSeed);
    }
    if (data.phase === GAME_PHASE.LOBBY && Number.isInteger(data.nextSeed)) {
      lobbyNextMap = { seed: data.nextSeed, mapId: sanitizeMapId(data.mapId), scenarioId: data.resurgenceConfig?.mapId, gunGameScenarioId: data.gunGameConfig?.mapId, ctfScenarioId: data.ctfConfig?.mapId };
    }
    if (data.phase === GAME_PHASE.LOBBY) mapLoadingSent = false; // la partida que cargaba ya no sigue
  },

  onGameStarted(data) {
    // Modo Equipos: cada ronda nueva llega como GAME_STARTED; quien salió a la sala abandonó esa partida y no vuelve a sus
    // rondas siguientes (una partida nueva empieza en la ronda 1 y en esa sí entra)
    if (leftMatch && data.teams?.round > 1) return;
    noteReportMatch(data);
    // Partida nueva (no otra ronda de Equipos): el avión espera a que esta página la pueda dibujar (matchDrawable)
    if (!(data.teams?.round > 1) && !mapLoadingSent) {
      mapLoadingSent = true;
      net.mapLoading();
    }
    // Sin el mapa de la partida armado (quien no es el anfitrión, o la semilla cambió): se arma ahora con la pantalla de
    // carga y la partida sigue al terminar (el avión espera ese aviso: rust/cocora-sala/src/vestibulo.rs)
    if (!mapIsBuilt(data.seed, sanitizeMapId(data.mapId))) {
      buildMatchMap(data.seed, sanitizeMapId(data.mapId), data.zombies ? 'zombies' : null).then((ok) => {
        if (ok && net.matchId === data.matchId) this.onGameStarted(data);
      });
      return;
    }
    leftMatch = false; // quien había salido a la sala entra en esta (en Equipos, en la siguiente partida, no en otra ronda)
    planeIntro.stop();
    victoryCinematic.stop({ showSummary: false });
    killcam.stop();
    matchRoster.clear();
    if (data.players && typeof data.players === 'object') {
      for (const [pid, p] of Object.entries(data.players)) {
        if (!p) continue;
        matchRoster.set(pid, {
          name: p.name || 'Cafetero',
          character: p.character || 'auto',
          weapon: p.equipped && p.equipped !== 'fists' ? p.equipped : 'rifle',
          weaponSkins: p.weaponSkins || null,
          colorIdx: p.colorIdx ?? 0,
          team: p.team || null
        });
      }
    }
    pingMarkers.clear();
    replayRecorder.clear();
    // Los ids de los bots cambian en cada partida: sin esto los dos mapas crecían de una partida a otra
    lastShoveAt.clear();
    lastCrateBy.clear();
    resetDeathSummary();
    droneControl.reset();
    world.syncDrones([]);
    audio.setMusicEnabled(false); // en partida solo ambiente, armas y avión
    lobbyShowcase.suspend(); // su contexto WebGL no hace falta hasta volver a la sala
    lobbySelfEmote = '';
    lobbyShowcase.clearEmotes(); // el servidor quita los bailes de la sala al empezar
    armory.close(); // vive en <body>, no en la sala: abierta quedaría encima del juego dibujando con su propio contexto
    practiceMatch = Boolean(data.practice);
    hud.setPracticeMode(practiceMatch);
    localPlayer.resetSights();
    if (practiceMatch) localPlayer.grantAllSights(); // práctica: todas las miras para probarlas
    // Accesorios que el servidor ya da al empezar (Equipos con «Arsenal completo», práctica)
    localPlayer.syncAttachments(data.players?.[net.selfId]?.attachments);
    testFieldMatch = Boolean(data.testField);
    if (testFieldMatch) {
      hud.showToast(`Campo de pruebas · ${keyHint('console')}: consola («ayuda») · «panel» para el menú de pruebas`, 'crosshair');
    } else if (data.practice) {
      hud.showToast('Práctica: todas las armas, munición infinita y muñecos de tiro delante al aterrizar · B (o Esc) para elegir arma o traer los muñecos');
    }
    // El mapa de esta partida ya se armó en la sala (nextSeed/mapId): solo se reconstruye si no coincide
    const lootSync = applyMatchWorld(data);
    syncTestFieldScene(); // vitrinas y entorno del campo de pruebas (o fuera, si no lo es)

    const me = data.players?.[net.selfId];
    // Modo Equipos: cada ronda empieza en tierra, en la base del bando (sin avión)
    teamMatch = data.teams || null;
    // Modo Zombie: su marcador de ronda y puntos (ui/zombieHud.js)
    if (data.zombies) {
      zombieHud.start(data.zombies);
      preloadCocoraModels(Object.keys(ZOMBIE_BEASTS)); // los zombis de cuatro patas no se cargan al arrancar (cocoraAssets.js)
      zombiePerks = new Set();
      zombieUpgraded = new Set();
      zombieLimbs.clear();
      zombieWorld.sync(currentMap, data.zombies); // barreras y armas de pared (world/zombieWorld.js)
      // Siempre de noche (shared/zombieMode.js); la hora de la sala vuelve al salir (onLobbyState)
      zombieNight = true;
      world.applyTimeOfDay(data.timeOfDay || 'night');
    } else {
      zombieHud.hide();
      zombieWorld.clear();
      zombieThrows.clear();
    }
    // Práctica y «Arsenal completo»: todas las armas a la vez (sin la regla de un arma por grupo)
    localPlayer.fullArsenal = practiceMatch || teamMatch?.config.weapons === 'all';
    releaseRevive();
    if (teamMatch?.kind === 'ctf') ctfFlags.sync(teamMatch.flags);
    else ctfFlags.clear();
    if (teamMatch) {
      teamHud.start(teamMatch);
      hud.setTeamMode(teamHudMode(teamMatch));
    } else {
      teamHud.hide();
      hud.setTeamMode(null);
    }
    net.showDownedBodies = Boolean(teamMatch?.config.revive);
    localPlayer.equipped = 'fists';
    localPlayer.isSliding = false;
    localPlayer.isVaulting = false;
    localPlayer.isCrouching = false;
    localPlayer.isProne = false;
    localPlayer.vx = 0;
    localPlayer.vz = 0;
    localPlayer.vy = 0;
    localPlayer.resetPredictionBuffers?.();
    localPlayer.planeViewMode = 'cabin_third';
    localPlayer.resetSpectator?.();
    localPlayer.cameraMode = 'first'; // cada partida empieza en primera persona
    const myCharacter = me?.character || loadout.character;
    const spawnOwnAvatar = () => localPlayer.spawnAvatar(
      myNickname || 'Cafetero',
      me ? me.colorIdx : 0,
      me ? me.seatIndex : 0,
      myCharacter,
      me?.parachute || loadout.parachute
    );
    spawnOwnAvatar();
    localPlayer.setEquippedWeaponVisual('fists', true);
    // Elegido un instante antes de empezar: sale con el soldado base y se cambia en cuanto llega el suyo
    if (!isSoldierCharacterReady(myCharacter)) {
      const match = data.matchId;
      ensureSoldierCharacter(myCharacter).then(() => {
        if (localPlayer.active && net.matchId === match && localPlayer.state === PLAYER_STATE.PLANE) spawnOwnAvatar();
      });
    }
    localPlayer.active = true;
    localPlayer.alive = true;
    localPlayer.downed = 0;
    localPlayer.state = PLAYER_STATE.PLANE;
    // Partida nueva: fuera la vista por el alza de la M2 si quedaba de la anterior (m2Mount.js)
    localPlayer.resetM2Mount?.();
    localPlayer.hp = me?.hp ?? 100;
    localPlayer.maxHp = me?.maxHp ?? 100;
    localPlayer.breath = SWIM_CONFIG.maxBreath;
    localPlayer.isSwimming = false;
    localPlayer.lastDrownHp = 100;
    localPlayer.kills = 0;
    localPlayer.weapons = createWeaponInventory();
    localPlayer.reserveAmmo = me ? me.reserveAmmo : 24;
    // Armas que el servidor ya desbloqueó al aparecer (todos empiezan con el machete; p. ej. práctica)
    if (me?.unlockedWeapons) applyUnlockedWeapons(localPlayer.weapons, me.unlockedWeapons);
    // Práctica: el servidor manda el inventario completo (si no, las armas llegaban con el cargador vacío)
    const practiceLoadout = data.practiceLoadouts?.[net.selfId];
    if (practiceLoadout?.weapons) {
      for (const [id, w] of Object.entries(practiceLoadout.weapons)) {
        if (localPlayer.weapons[id]) Object.assign(localPlayer.weapons[id], w);
      }
      localPlayer.reserveAmmo = practiceLoadout.reserveAmmo ?? localPlayer.reserveAmmo;
    }
    if (me?.equipped && me.equipped !== 'fists' && localPlayer.weapons[me.equipped]) {
      localPlayer.weapons[me.equipped].mag = me.mag ?? localPlayer.weapons[me.equipped].mag;
      localPlayer.equipped = me.equipped;
      localPlayer.setEquippedWeaponVisual(me.equipped, true);
    }
    localPlayer.throwables = {};
    lastServerSkins = null;
    explosivesFx.reset();
    airdropFx.reset();
    vehicleView.clear();
    decals.clear();
    remoteFootprints.clear();
    gunFx.clear();
    localPlayer.medkits = me ? me.medkits : 0;
    localPlayer.bandages = me ? me.bandages : 1;
    localPlayer.drinks = carriedDrinks(me?.drinks);
    localPlayer.drinkSel = '';
    localPlayer.drinkEffect = '';
    localPlayer.drinkEffectEnd = 0;
    clearAllDrinkAuras();
    localPlayer.grenadeCookStart = null;
    localPlayer.grenadeReturnWeapon = null;
    localPlayer.isHealing = false;
    // Partida nueva: sin la venda de la anterior (primera y tercera persona) ni un gesto de las manos a medias (el mando
    // y el Atlas se quedan: ya se compilaron en la precarga)
    localPlayer.fpRig?.clearBandage?.();
    localPlayer.fpRig?.resetInteract?.();
    localPlayer.avatar?.clearBandage?.();
    localPlayer.reloading = false;
    audio.stopPendingSfx?.(); // explosiones, ecos, curación y recarga de la partida anterior
    audio.loadDeferredSamples?.(); // respaldo: lo que la sala no alcanzó a decodificar en sus ratos libres
    if (planeState) {
      localPlayer.x = planeState.x;
      localPlayer.y = planeState.y;
      localPlayer.z = planeState.z;
      localPlayer.yaw = planeState.yaw + Math.PI;
      localPlayer.pitch = -0.08;
    } else if (me) {
      // Sin avión: Equipos en su base, Resurgimiento, un escenario pequeño en cualquier modo o el campo de pruebas
      localPlayer.ensureAvatarInWorldScene();
      localPlayer.state = PLAYER_STATE.GROUND;
      localPlayer.onGround = true;
      localPlayer.moveMode = MOVE_MODE.IDLE;
      localPlayer.x = me.x;
      localPlayer.y = me.y;
      localPlayer.z = me.z;
      // La cámara mira hacia donde mira el soldado (de frente al otro bando)
      localPlayer.yaw = me.yaw || 0;
      localPlayer.pitch = -0.05;
      localPlayer.cameraInitializedOnFoot = false;
      localPlayer.resetM2Mount?.();
    }

    resetHudCache(hudCache);
    invalidateHudSensors(hudSensorState);
    ui.lobbyScreen.classList.add('hidden');
    ui.gameoverScreen.classList.add('hidden');
    hideOpticsUi();
    ui.targetHud?.classList.add('hidden');
    ui.hudScreen.classList.remove('hidden');
    ui.killfeed.innerHTML = '';
    requestRawPointerLock(renderer.domElement);
    gpuReady = false;
    startMatchWarmUp(lootSync);
  },

  onJoinedMidgame(data) {
    noteReportMatch(data);
    if (!mapIsBuilt(data.seed, sanitizeMapId(data.mapId))) {
      buildMatchMap(data.seed, sanitizeMapId(data.mapId), data.zombies ? 'zombies' : null).then((ok) => {
        if (ok && net.matchId === data.matchId) this.onJoinedMidgame(data);
      });
      return;
    }
    leftMatch = false;
    resetDeathSummary();
    audio.setMusicEnabled(false);
    lobbyShowcase.suspend();
    armory.close();
    const lootSync = applyMatchWorld(data);

    teamMatch = data.teams || null;
    // Práctica y «Arsenal completo»: todas las armas a la vez (sin la regla de un arma por grupo)
    localPlayer.fullArsenal = practiceMatch || teamMatch?.config.weapons === 'all';
    if (teamMatch?.kind === 'ctf') ctfFlags.sync(teamMatch.flags);
    if (teamMatch) {
      teamHud.start(teamMatch);
      hud.setTeamMode(teamHudMode(teamMatch));
    }
    net.showDownedBodies = Boolean(teamMatch?.config.revive);
    localPlayer.active = true;
    localPlayer.alive = false;
    localPlayer.state = PLAYER_STATE.SPECTATING;
    localPlayer.x = 40;
    localPlayer.y = 52;
    localPlayer.z = 0;

    ui.lobbyScreen.classList.add('hidden');
    ui.hudScreen.classList.remove('hidden');
    hud.showToast(
      teamMatch
        ? 'Partida por equipos en curso: entras en la siguiente ronda'
        : 'Partida en curso: modo espectador hasta la siguiente ronda'
    );
    gpuReady = false;
    startMatchWarmUp(lootSync);
  },

  /**
   * De vuelta tras un corte de red con el mismo jugador (rust/cocora-server/src/red.rs). La página siguió abierta en la misma
   * partida: solo se pone al día el mundo, sin rehacerlo. Si empezó otra ronda o la página se recargó: como al empezar,
   * y el primer snapshot coloca al jugador donde está.
   */
  onResumed(data, sameMatch) {
    if (sameMatch && leftMatch) return; // ya había salido a la sala
    if (!sameMatch || !localPlayer.active || !world.isBuilt(data.seed, data.mapId)) {
      if (data.alive) this.onGameStarted(data);
      else this.onJoinedMidgame(data);
      return;
    }
    world.resyncLoot(data.loot || []);
    world.syncDoors(data.doors || []);
    world.syncBrokenWindows(data.brokenWindows || []);
    world.syncHouseDamage(data.houseDamage || []);
    world.syncBridgeDamage(data.bridgeDamage || []);
    world.syncContainers(data.containers || []);
    world.syncWildlife(data.wildlife || []);
    planeState = data.plane;
    stormState = data.storm;
    invalidateHudSensors(hudSensorState);
    if (!data.alive) {
      // Lo eliminaron mientras no estaba: el aviso se perdió con la conexión
      if (localPlayer.alive) this.onPlayerEliminated({ victimId: net.selfId, victimName: myNickname, killerId: null, killerName: 'Sin conexión', reason: 'disconnect' });
      return;
    }
    const me = data.players?.[net.selfId];
    // Resurgimiento: reapareció durante el corte y el aviso se perdió
    if (me && !localPlayer.alive) this.onResurgenceRespawn({ ...me, playerId: net.selfId, loadout: data.practiceLoadouts?.[net.selfId] });
    localPlayer.resetPredictionBuffers?.();
    localPlayer.cancelClientHeal?.(false);
    audio.cancelReload?.();
    localPlayer.reloading = false;
    localPlayer.grenadeCookStart = null;
    localPlayer.syncAttachments(me?.attachments);
    for (const [id, w] of Object.entries(data.practiceLoadouts?.[net.selfId]?.weapons || {})) {
      if (localPlayer.weapons[id]) Object.assign(localPlayer.weapons[id], w);
    }
    if (me?.equipped && me.equipped !== localPlayer.equipped) {
      localPlayer.equipped = me.equipped;
      localPlayer.setEquippedWeaponVisual(me.equipped, true);
    }
  },

  onWorldTick(snapshot) {
    planeState = snapshot.plane;
    if (planeState?.active) world.setPlaneOccupied(isPlaneOccupied(snapshot.players, PLAYER_STATE.PLANE));
    stormState = snapshot.storm;
    if (snapshot.wildlife) {
      world.syncWildlife(snapshot.wildlife, snapshot.t);
    }
    if (snapshot.vehicles) vehicleView.applySnapshot(snapshot.vehicles, snapshot.t);
    // Solo si cambió: cada escritura del DOM (20 por segundo) invalidaba el estilo del HUD aunque fuera el mismo número
    const alive = String(snapshot.aliveCount ?? 0);
    if (ui.aliveCount.textContent !== alive) ui.aliveCount.textContent = alive;
    lastSnapshotPlayers = snapshot.players || lastSnapshotPlayers;
    if (scoreboard.isOpen()) scoreboard.update(lastSnapshotPlayers, net.selfId, teamMatch);
    explosivesFx.syncProjectiles(snapshot.projectiles, snapshot.t);
    // Para la repetición: granadas, cohetes y morteros en vuelo (se dibujan con el retraso de interpolación)
    if (snapshot.projectiles?.length) {
      const tp = performance.now() + drawDelayMs();
      for (const [id, type, x, y, z] of snapshot.projectiles) replayRecorder.record(`prj:${id}`, tp, { x, y, z }, { type });
    }
    // Claymores y C4 colocados (tarea 17); con cargas propias puestas, el C4 en mano ofrece el detonador
    explosivesFx.syncPlaced(snapshot.placed);
    localPlayer.plantedCharges = explosivesFx.countPlaced(C4_TYPE, net.selfId);

    const me = snapshot.players?.[net.selfId];
    if (me) {
      if (me.hp !== undefined) localPlayer.hp = me.hp; // (llega aparte, en NEAR_STATE)
      localPlayer.armor = me.armor || 0;
      localPlayer.shield = me.shield || 0;
      localPlayer.kills = me.kills;
      localPlayer.medkits = me.medkits;
      localPlayer.bandages = me.bandages ?? localPlayer.bandages;
      if (Array.isArray(me.drinks)) localPlayer.drinks = carriedDrinks(me.drinks);
      localPlayer.reserveAmmo = me.reserveAmmo;
      // Aliento autoritativo del servidor; sonido de burbujas mientras se ahoga
      if (typeof me.breath === 'number') {
        if (me.breath <= 0 && me.hp < localPlayer.lastDrownHp) audio.playDrowning?.();
        localPlayer.lastDrownHp = me.hp;
        localPlayer.breath = me.breath;
      }
      if (me.unlockedWeapons) {
        applyUnlockedWeapons(localPlayer.weapons, me.unlockedWeapons);
        // Packs animados de primera persona: se descarga el del arma recogida (antes de equiparla) y se libera el de
        // la que ya no se tiene
        localPlayer.fpRig?.syncPacks?.(me.unlockedWeapons);
      }
      // Armas principales por tecla (3 y 4), en el orden de recogida que lleva el servidor
      if (Array.isArray(me.primaries)) localPlayer.primaries = me.primaries;
      if (me.throwables) localPlayer.throwables = me.throwables;
      // Abatido: también por aquí, por si el aviso se perdió en un corte
      if (me.downed && !localPlayer.downed) goDown(me.downed);
      else if (!me.downed && localPlayer.downed && me.alive) standUpRevived(me);
      localPlayer.downed = me.downed || 0;
      localPlayer.isReviving = Boolean(me.reviving);
      localPlayer.reviveTargetId = reviveTargetIdOf(me.reviving);
      // Gesto (baile): si el servidor no lo empezó o lo cortó, el local también se corta (player/emotes.js)
      localPlayer.syncEmoteFromServer?.(me.emote, me.lastSeq);
      if (me.weaponSkins) applyServerSkins(me.weaponSkins);
      const noThrowablesLeft = !Object.values(localPlayer.throwables || {}).some((n) => n > 0);
      if (localPlayer.equipped === 'throwable' && noThrowablesLeft && me.equipped !== 'throwable') {
        // Sin explosivos el servidor guarda la ranura de lanzables y pone la mejor arma
        localPlayer.equipped = me.equipped;
        localPlayer.setEquippedWeaponVisual(me.equipped);
      }

      if (localPlayer.state === PLAYER_STATE.PLANE && me.state !== PLAYER_STATE.PLANE) {
        localPlayer.resetPredictionBuffers?.();
        localPlayer.forceSyncExitFromServer(me);
      } else if (localPlayer.state !== PLAYER_STATE.PLANE && me.state !== PLAYER_STATE.PLANE) {
        // Conduciendo: la fila de su vehículo en este mismo tick (re-simula vehículo y cuerpo juntos)
        const myVehRow = me.vehicleId ? snapshot.vehicles?.find((v) => v.id === me.vehicleId) ?? null : null;
        localPlayer.reconcileWithServer?.(me, currentMap, myVehRow);
      }
    }
  },

  onPlayerSlid(data) {
    if (data.playerId !== net.selfId) {
      const dist = Math.hypot(data.x - localPlayer.x, data.z - localPlayer.z);
      audio.playSlide(dist, data);
    }
  },

  onDoorStateChanged(data) {
    world.applyDoorState(data, true);
    // Otro jugador la movió (el servidor dice quién): su mano en la puerta y el golpe o el pestillo
    // (la manija donde está ahora la hoja, antes de girar: ahí va su mano)
    const doorView = world.doorVisuals?.get(data.doorId);
    const opener = net.remotePlayers.get(data.playerId)?.avatar?.root.position;
    remoteGesture(data.playerId, 'door', doorView && opener ? doorGrip(doorView.data, doorView.curAngle, opener.x, opener.z, gestureTarget) : null);
    invalidateHudSensors(hudSensorState);
    const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
    if (data.destroyed) {
      audio.playDoorBreak(dist, data);
    } else {
      audio.playDoorToggle(data.isOpen, dist, data);
    }
  },

  /** Cayeron tramos de un puente: se esconden, sus tablones caen al río y se oye el derrumbe. */
  onBridgeDamaged(data) {
    world.applyBridgeDamage(data, true);
    const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
    audio.playDoorBreak(dist, data);
  },

  onHouseChunksDestroyed(data) {
    world.applyHouseChunks(data, true);
    const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
    audio.playDoorBreak(dist, data);
  },

  /** Carguero: contenedores destruidos; los de arriba caen y el botín que tenían cambia de sitio. */
  onContainersDestroyed(data) {
    world.applyContainersDestroyed(data, true);
    const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
    audio.playVehicleCrash(14, dist, data);
    if (data.loot) {
      for (const item of data.loot) world.removeLootItem(item.id);
      world.addLootItems(data.loot);
      invalidateHudSensors(hudSensorState);
    }
  },

  onMaleconPropDestroyed(data) {
    world.applyMaleconPropDestroyed(data, true);
    if (localPlayer.ridingAttraction?.destructibleId === data?.id) {
      localPlayer.ridingAttraction = null;
    }
    const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
    audio.playDoorBreak(dist, data);
  },

  onMaleconTreeHit(data) {
    world.applyMaleconTreeHit?.(data);
    if (data?.weaponKind === 'melee') {
      const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
      audio.playDoorBreak?.(dist, data);
    }
  },
  onFruitState(data) {
    world.setFruitCount?.(data.treeId, data.fruits);
  },
  onMaleconTreeFelled(data) {
    world.applyMaleconTreeFelled?.(data);
    const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
    audio.playDoorBreak?.(dist, data);
  },

  onAttractionState(data) {
    world.syncMaleconAttractionState(data);
    syncOwnRide(data);
    invalidateHudSensors(hudSensorState);
  },

  onTimeOfDayChanged(data) {
    world.applyTimeOfDay(data?.timeOfDay || 'day');
    hud.showToast(data?.timeOfDay === 'night' ? '🌙 Modo Noche activado' : '☀️ Modo Día activado');
  },

  onWindowBroken(data) {
    world.applyWindowBroken(data, true);
    const dist = Math.hypot((data.x || 0) - localPlayer.x, (data.z || 0) - localPlayer.z);
    audio.playGlassBreak(dist, data);
  },

  onLootPicked(data) {
    const pickedItem = world.lootItemsData.get(data.lootId);
    world.removeLootItem(data.lootId);
    // Otro jugador lo cogió con E (no al pasar por encima): su mano izquierda se estira hacia el objeto (tpInteract.js)
    if (data.manual) remoteGesture(data.playerId, 'loot', pickedItem ? gestureAt(pickedItem, 0.08) : null);
    invalidateHudSensors(hudSensorState);
    if (data.playerId === net.selfId) {
      applyLootedInventory(data);
      // Mira: va al inventario de accesorios y se monta sola en el arma compatible (el servidor ya la registró)
      if (data.sight) localPlayer.grantSight(data.sight);
      if (data.suppressor) localPlayer.grantSuppressor();
      if (!data.silent) hud.showToast(`+ Recogido: ${lootItemLabel(data)}`);
    }
  },

  // Alguien tomó algo de una caja militar: contenido nuevo (o la caja desaparece si quedó vacía)
  onCrateTaken(data) {
    // Otro jugador saca algo de la caja: sus manos y la tapa, solo al empezar a saquearla (no con cada objeto)
    if (data.playerId && data.playerId !== net.selfId) {
      const last = lastCrateBy.get(data.playerId);
      const now = performance.now();
      if (!last || last.lootId !== data.lootId || now - last.t > CRATE_GESTURE_AGAIN_MS) {
        const crate = world.lootItemsData.get(data.lootId);
        remoteGesture(data.playerId, 'crate', crate ? gestureAt(crate, 0.45) : null);
      }
      lastCrateBy.set(data.playerId, { lootId: data.lootId, t: now });
    }
    const item = world.lootItemsData.get(data.lootId);
    if (item) item.contents = data.contents;
    if (!data.contents.length) world.removeLootItem(data.lootId);
    invalidateHudSensors(hudSensorState);
    cratePanel.update(data.lootId, data.contents);
    if (data.playerId === net.selfId) applyLootedInventory(data);
  },

  onAirdropInbound(data) {
    airdropFx.start(data, performance.now());
    hud.showToast('¡Paquete de suministros en camino! Míralo en el minimapa', 'plane');
  },

  onAirdropLanded(data) {
    airdropFx.landed(data);
  },

  onLootSpawned(data) {
    if (data.items) world.addLootItems(data.items);
  },

  /** Se abrió un regalo: queda desarmado y sus objetos (en loot_spawned) saltan alrededor. */
  /** Drones en el aire (cada tick mientras haya). */
  onDrones(data) {
    world.syncDrones(data.drones);
  },

  /** Drones guardados / en el aire del jugador y si controla uno (con su aviso). */
  onDroneItems(data) {
    droneControl.onItems(data);
  },

  onDroneDestroyed(data) {
    droneControl.onDestroyed(data);
    world.removeDrone(data.droneId);
    // Derribado: estalla en el aire (el choque del Atlas ya manda su propia explosión); suena según el dron
    if (data.reason === 'shot') this.onExplosion({ id: `drone_down_${data.droneId}`, type: droneDownType(data.type), kind: 'frag', x: data.x, y: data.y, z: data.z, r: 3 });
  },

  /** El Halcón lanzó un arma: zumbido del lanzamiento cerca del dron. */
  onDroneFired(data) {
    const v = world.getDroneView(data.droneId);
    if (v) {
      const d = camera.position.distanceTo(v.root.position);
      audio.playExplosion?.(Math.max(40, d), v.root.position);
    }
  },

  onGiftOpened(data) {
    const item = world.lootItemsData.get(data.lootId);
    world.openGiftVisual(data.lootId);
    remoteGesture(data.playerId, 'gift', item ? gestureAt(item, 0.25) : null);
    invalidateHudSensors(hudSensorState);
    if (item) {
      const d = Math.hypot(item.x - camera.position.x, item.y - camera.position.y, item.z - camera.position.z);
      audio.playGiftOpen?.(d, item);
    }
    if (data.playerId === net.selfId) hud.showToast('¡Regalo abierto! Recoge lo que salió', 'gift');
  },

  /** Soltaste el arma en la mano: queda en el suelo y la mano pasa a la siguiente que tengas. */
  onWeaponDropped(data) {
    localPlayer.reloading = false;
    audio.cancelReload?.();
    localPlayer.equipped = data.equipped;
    localPlayer.weapons = data.weapons;
    localPlayer.reserveAmmo = data.reserveAmmo;
    localPlayer.setEquippedWeaponVisual(localPlayer.equipped);
    invalidateHudSensors(hudSensorState);
    hud.showToast(`Soltaste: ${lootItemLabel({ type: data.type, variant: data.variant })}`);
  },

  onMeleeThrown(data) {
    thrownBlades.spawn(data);
    if (data.playerId !== net.selfId) {
      const dist = Math.hypot(data.x - localPlayer.x, data.y - localPlayer.y, data.z - localPlayer.z);
      audio.playShot('fists', dist, { x: data.x, y: data.y, z: data.z }, false);
    }
  },

  onMeleeLanded(data) {
    thrownBlades.land(data);
    bulletImpactAt('fists', { x: data.x - data.dx, y: data.y - data.dy, z: data.z - data.dz }, { x: data.x, y: data.y, z: data.z }, data.hit === 'body');
  },

  onShotFired(data) {
    if (data.droneId) {
      droneGunShot(data);
      return;
    }
    localPlayer.spectatorShot(data.shooterId, data.weapon, Boolean(data.suppressed));
    // Para la repetición: los ajenos se dibujan con retraso; los propios, ya
    replayRecorder.recordShot(performance.now() + (data.shooterId === net.selfId ? 0 : drawDelayMs()), {
      shooterId: data.shooterId, origin: data.origin, endPoint: data.endPoint, extraEnds: data.extraEnds,
      weapon: data.weapon, hitPlayer: data.hitPlayer, suppressed: data.suppressed
    });
    // La trazadora propia en primera persona sale de la boca real del arma y converge al impacto (que sigue yendo del
    // ojo a la cruz); al apuntar, desde la línea de mira (muzzleProject.tracerVisualStart). La boca, la cámara y el
    // apuntado son los del instante del disparo (guardados al disparar); sin ellos, los de ahora. Mientras dura, su
    // inicio sigue a la cámara (pegado al arma en pantalla) y el impacto queda fijo.
    let tracerOrigin = data.origin;
    let pinLocal = null;
    const isSelfShot = data.shooterId === net.selfId;
    // (por el alza de la M2 emplazada la trazadora sale de la boca del arma del mundo, como en tercera persona)
    if (isSelfShot && data.endPoint && localPlayer.viewMode === 'first' && !localPlayer.isMountFp()) {
      const shot = localPlayer.takeShotVisual(data.origin, data.endPoint, data.weapon);
      if (shot) {
        _selfEye.copy(shot.eye);
        _selfFwd.copy(shot.forward);
        _selfUp.copy(shot.up);
        _selfMuzzle.copy(shot.muzzle);
      }
      const ok = shot || (data.weapon === localPlayer.equipped && localPlayer.getFirstPersonMuzzle(_selfMuzzle));
      if (ok && !shot) {
        localPlayer.camera.getWorldPosition(_selfEye);
        localPlayer.camera.getWorldDirection(_selfFwd);
        _selfUp.set(0, 1, 0).applyQuaternion(localPlayer.camera.getWorldQuaternion(_selfQuat));
      }
      // Con la pared pegada al ojo la boca queda detrás del impacto: se conserva el origen del servidor (null)
      const ads = shot ? shot.ads : localPlayer.fpRig.adsBlend || 0;
      if (ok && tracerVisualStart(_selfEye, _selfFwd, _selfUp, _selfMuzzle, data.endPoint, ads, _selfMuzzle)) {
        tracerOrigin = _selfMuzzle;
        pinLocal = toViewLocal(_selfEye, _selfFwd, _selfUp, _selfMuzzle, _selfPin);
      }
    } else if (data.endPoint && data.weapon !== 'fists') {
      // Los demás (y uno mismo en tercera persona): la trazadora sale de la boca visible del arma de su avatar (el origen
      // de los demás es su ojo en primera persona; el del M2 y el M249, unos cm bajo el cañón)
      const shooter = isSelfShot ? localPlayer : net.remotePlayers.get(data.shooterId);
      if (shooter?.avatar?.getMuzzleWorldPosition) {
        _remoteMuzzle.set(data.origin.x, data.origin.y, data.origin.z);
        shooter.avatar.getMuzzleWorldPosition(_remoteMuzzle, _remoteMuzzle, true);
        _remoteFwd.set(data.endPoint.x - data.origin.x, data.endPoint.y - data.origin.y, data.endPoint.z - data.origin.z);
        // Avatar interpolado lejos del origen (teletransporte, vehículo): se conserva el origen
        const near = _remoteMuzzle.distanceToSquared(data.origin) < 2 * 2;
        if (near && _remoteFwd.lengthSq() > 1e-4 && muzzleBeforeImpact(data.origin, _remoteFwd.normalize(), _remoteMuzzle, data.endPoint)) {
          tracerOrigin = _remoteMuzzle;
        }
      }
    }
    if (WEAPONS[data.weapon]?.projectile) emitHeavyLaunchFx(data);
    // Trazadora viajera (effects.js): sale a la velocidad del arma por su parábola y, al llegar la punta, el impacto,
    // el hueco y su sonido (onTracerArrive -> bulletImpactAt). Con silenciador y bala subsónica apenas se ve.
    const ballistic = WEAPONS[data.weapon] || null;
    // El machete no dispara: sin trazadora (se veía como una línea en el centro de la pantalla al golpear)
    if (data.weapon === 'fists') {
      if (data.hitPlayer && data.endPoint) bulletImpactAt(data.weapon, data.origin, data.endPoint, true);
    } else {
      const dimTracer = Boolean(data.suppressed) && isSubsonicWeapon(data.weapon);
      world.spawnShotFX(tracerOrigin, data.endPoint, data.hitPlayer, data.extraEnds, pinLocal, ballistic, dimTracer, data);
      // Chasquido de la bala si pasa cerca del oyente, en el instante en que pasa (audio: playBulletFlyby)
      if (data.shooterId !== net.selfId && data.endPoint) {
        const len = Math.hypot(data.endPoint.x - data.origin.x, data.endPoint.y - data.origin.y, data.endPoint.z - data.origin.z);
        audio.playBulletFlyby?.(data.weapon, data.origin, data.endPoint, ballistic ? bulletTimeOfFlight(ballistic, len) : 0);
      }
    }

    const dist = Math.hypot(
      data.origin.x - localPlayer.x,
      data.origin.y - localPlayer.y,
      data.origin.z - localPlayer.z
    );
    const isSelf = data.shooterId === net.selfId;
    // El propio ya sonó en el fotograma del clic (localPlayer.onShotFx): su eco no lo repite
    if (!isSelf || !ownShotLedger.consume(data.weapon, performance.now())) {
      audio.playShot(data.weapon, isSelf ? 0 : dist, isSelf ? null : data.origin, Boolean(data.suppressed));
    }
    // Tiroteo cerca: el ambiente baja para que manden los disparos
    if (!isSelf && dist < 45 && !data.suppressed) audio.duckAmbience?.(1 - dist / 60);
    // Vaina y humo de los demás (los propios salen en el momento del disparo, ver localPlayer.onShotFx)
    if (!isSelf && data.weapon !== 'fists' && data.endPoint) {
      const shooter = net.remotePlayers.get(data.shooterId);
      _remoteFwd.set(data.endPoint.x - data.origin.x, data.endPoint.y - data.origin.y, data.endPoint.z - data.origin.z);
      if (_remoteFwd.lengthSq() > 1e-4) {
        _remoteMuzzle.set(data.origin.x, data.origin.y, data.origin.z);
        if (shooter?.avatar?.getMuzzleWorldPosition) shooter.avatar.getMuzzleWorldPosition(_remoteMuzzle, _remoteMuzzle, true);
        gunFx.emitShot({ weapon: data.weapon, muzzle: _remoteMuzzle, forward: _remoteFwd, suppressed: Boolean(data.suppressed) });
      }
    }

    // La cadena de golpes propia sigue a la del servidor (si un golpe no llegó, el siguiente no se anima como remate)
    if (data.shooterId === net.selfId && Number.isInteger(data.combo) && localPlayer.meleeClock) localPlayer.meleeClock.comboStep = data.combo;
    if (data.shooterId === net.selfId && localPlayer.weapons[data.weapon]) {
      localPlayer.weapons[data.weapon].mag = data.mag;
      localPlayer.reserveAmmo = data.reserveAmmo;
    }
  },

  // Corrección de una bala que voló más de un tick: el impacto real (sangre, o polvo y hueco en la superficie)
  onBulletImpact(data) {
    if (data?.point) bulletImpactAt(data.weapon, data.fromDrone ? nearImpactOrigin(data.origin, data.point) : data.origin, data.point, Boolean(data.hitPlayer));
  },

  onPlayerDamaged(data) {
    // Modo Zombie: el zombi herido se queja (no siempre: con ráfagas sería un coro)
    if ((data.hp ?? 1) > 0 && String(data.targetId).startsWith('zombie_') && Math.random() < 0.35) zombieVoice(net.remotePlayers.get(data.targetId), 'hurt');
    if (data.attackerId === net.selfId && data.targetId !== net.selfId) {
      damageLog.addDealt(data, data.hpBefore ?? lastSnapshotPlayers?.[data.targetId]?.hp, performance.now());
      // Baja (o abatido): marca roja y su propio golpe; chaleco o escudo: marca gris azulada
      const lethal = (data.hp ?? 1) <= 0;
      // Golpe cuerpo a cuerpo que acierta: el arma en pantalla se congela un instante y la vista da un tirón
      if (data.source === 'fists') {
        localPlayer.hitStopUntil = performance.now() + HIT_STOP_MS;
        localPlayer.addCameraTrauma?.(0.28);
      }
      const armorOnly = !lethal && (data.armorDamage || 0) + (data.shieldDamage || 0) > (data.damage || 0);
      audio.playHitmarker(data.isHeadshot);
      if (lethal) audio.playKillConfirm?.(data.isHeadshot);
      else if (data.armorDamage > 0 && data.armor === 0) audio.playArmorBreak?.();
      hud.showHitmarker(lethal ? 'kill' : data.isHeadshot ? 'head' : armorOnly ? 'armor' : 'body');
      hud.spawnFloatingDamage(data.hitPoint, data.damage, data.isHeadshot, data.armorDamage || 0, data.shieldDamage || 0);
      if (data.shieldDamage) audio.playShieldHit?.(data.shieldBroken);
      // De un zombi solo se ve el daño (el número que flota), no cuánta vida le queda
      if (!isZombieId(data.targetId)) hud.showEnemyHealthFeedback(data.targetName, data.hp, data.maxHp || 100);
    }
    if (data.targetId === net.selfId) {
      // (si este golpe lo mata, su cuerpo cae según de dónde vino: soldierClips.js deathNodeFor)
      if (data.from) localPlayer.avatar?.setDeathHit?.(data.from.x, data.from.z, Boolean(data.isHeadshot));
      damageLog.addReceived(data, localPlayer.hp, performance.now()); // antes de pisar la vida que tenías
      localPlayer.hp = data.hp;
      if (data.armor !== undefined) localPlayer.armor = data.armor;
      if (data.shield !== undefined) localPlayer.shield = data.shield;
      if (data.shieldDamage) {
        audio.playShieldHit?.(data.shieldBroken);
        localPlayer.fpRig?.kickShield?.(Math.min(1, data.shieldDamage / 60));
        if (data.shieldBroken) hud.showToast('¡Se te rompió el escudo!', 'shield');
      }
      if (data.source === 'fall') {
        audio.playFallImpact(data.damage);
        localPlayer.triggerCameraShake(Math.min(0.45, 0.14 + data.damage * 0.004), 0.38);
        hud.flashDamage('rgba(220, 38, 38, 0.78)');
        hud.showToast(`¡Impacto por caída! (-${data.damage} HP)`, 'triangle-alert');
      } else {
        audio.playDamage(data.damage);
        hud.flashDamage('rgba(239, 68, 68, 0.65)');
        if (data.from) damageIndicator.add(data.from, data.damage, data.attackerId, performance.now());
        // Golpe de cámara: se ladea hacia el lado contrario al tirador y tiembla según el daño (no mueve la puntería)
        if (data.damage > 0 && data.source !== 'explosion') localPlayer.applyHitPunch?.(data.damage, data.from || null);
      }
    }
  },

  onWildlifeHit(data) {
    world.triggerWildlifeHitFlash(data.animalId, data.hp, data.maxHp);
    if (data.attackerId === net.selfId) {
      audio.playHitmarker(false);
      hud.showHitmarker(false);
      hud.spawnFloatingDamage(data.hitPoint, data.damage || 18, false);
      hud.showEnemyHealthFeedback(data.speciesName, data.hp, data.maxHp || 100);
    }
  },

  onWildlifeAggro(data) {
    const dist = Math.hypot(data.x - localPlayer.x, data.z - localPlayer.z);
    audio.playAnimalAlert(data.species, dist, data);
    if (data.targetId === net.selfId) {
      hud.showToast(`¡${data.speciesName} enfurecido te persigue!`, 'paw-print');
    }
  },

  onWildlifeAttack(data) {
    const dist = Math.hypot(data.x - localPlayer.x, data.z - localPlayer.z);
    audio.playAnimalAlert(data.species, dist, data);
  },

  onWildlifeKilled(data) {
    world.removeWildlife(data.animalId);
    if (data.killerId === net.selfId) {
      hud.showToast(`${data.speciesName} abatido (soltó suministros)`, 'leaf');
    }
  },

  // ---- Modo Equipos ----
  onTeamRoundOver(data) {
    releaseRevive();
    // La siguiente ronda corta la pantalla de eliminado y la repetición: se acortan para que se vea la muerte
    roundCutAt = performance.now() + (data.nextInMs ?? 5000);
    deathScreen.shorten(1200);
    killcam.fitInto(data.nextInMs ?? 5000);
    teamHud.roundOver(data);
    const myTeam = lastSnapshotPlayers?.[net.selfId]?.team;
    if (data.winner && data.winner === myTeam) audio.playVictory?.();
  },

  /** Modo Resurgimiento: marcador en vivo, reloj y reapariciones pendientes. */
  onResurgenceState(data) {
    if (teamMatch?.kind === 'resurgence' || teamMatch?.kind === 'ctf') teamMatch = { ...teamMatch, ...data };
    teamHud.resurgenceState(data);
    if (data?.flags) ctfFlags.sync(data.flags);
  },

  /** Captura la bandera: a una bandera la tomaron, la soltaron, la devolvieron o la entregaron. */
  onCtfFlag(data) {
    teamHud.ctfFlag(data);
    const myTeam = lastSnapshotPlayers?.[net.selfId]?.team;
    if (data.action === 'captured' && data.team === myTeam) audio.playVictory?.();
    else audio.playSelect?.();
  },

  /** Modo Zombie: ronda, zombis que faltan y puntos de todos. */
  onZombieState(data) {
    zombieHud.state(data);
    if (data?.limbs) for (const [id, mask] of Object.entries(data.limbs)) zombieLimbs.set(id, mask);
    if (data && 'boss' in data) zombieHud.boss(data.boss);
    if (data) zombieWorld.sync(currentMap, data);
    zombieRevivePaid = Boolean(data?.revive);
    for (const id of ['instaKill', 'doublePoints']) {
      if (data?.effects) zombieHud.effect(id, ZOMBIE_POWERUPS[id].name, data.effects[id] || 0);
    }
  },

  /** Modo Zombie: empieza una oleada (la primera abre la ronda), o se acabó una oleada o la ronda entera. */
  onZombieRound(data) {
    zombieHud.round(data);
    const starts = !data.cleared && !data.waveCleared;
    if (starts) zombieLimbs.clear(); // oleada nueva: los zombis de la anterior ya no están
    if (starts) audio.playSelect?.();
  },

  /** Modo Zombie: alguien pagó el cartel de revivir: los caídos vuelven al empezar la siguiente oleada. */
  onZombieRevive(data) {
    zombieRevivePaid = true;
    const who = data.by === net.selfId ? 'Pagaste' : `${data.name} pagó`;
    hud.showToast(`${who} el cartel: los caídos vuelven en la siguiente oleada`);
    audio.playSelect?.();
  },

  onZombiePoints(data) {
    zombieHud.points(data);
  },

  /** Modo Zombie: un potenciador cae al suelo, se va o alguien lo recoge (vale para todos). */
  onZombiePowerup(data) {
    if (data.action === 'spawn') return zombieWorld.addPowerup(data);
    zombieWorld.removePowerup(data.id);
    if (data.action !== 'take') return;
    const def = ZOMBIE_POWERUPS[data.type];
    if (!def) return;
    zombieHud.announce('Potenciador', def.name, 2200);
    if (data.ms > 0) zombieHud.effect(data.type, def.name, data.ms);
    audio.playSelect?.();
  },

  /** Modo Zombie: mis ventajas cambiaron (compré una, me levantó «Segundo Aire» o las perdí al caer). */
  onZombiePerks(data) {
    zombiePerks = new Set(data.perks || []);
    zombieUpgraded = new Set(data.upgraded || []);
    if (data.upgradedNow) hud.showToast(`${wallWeaponLabel(data.upgradedNow)} mejorada: daño ×${ZOMBIE_CONFIG.upgradeDamageMult}`);
    zombieHud.perks([...zombiePerks].map((id) => ZOMBIE_PERKS[id]?.name || id));
    if (Number.isFinite(data.maxHp)) localPlayer.maxHp = data.maxHp;
    if (Number.isFinite(data.hp) && localPlayer.alive) localPlayer.hp = data.hp;
    if (data.bought) hud.showToast(`${ZOMBIE_PERKS[data.bought].name}: ${ZOMBIE_PERKS[data.bought].desc}`);
    if (data.revived) hud.showToast(`¡${ZOMBIE_PERKS.revive.name}! Te levantaste`);
  },

  /** Modo Zombie: alguien compró una barrera: se quita el muro y hay más pueblo por donde moverse. */
  /** Modo Zombie: un zombi lanza su golpe (el zarpazo es el tajo del machete, sin machete). */
  onZombieAttack(data) {
    const entry = net.remotePlayers.get(data.zombieId);
    entry?.avatar?.triggerFireEffect?.();
    if (entry) entry.zombieAttackAt = performance.now();
    zombieVoice(entry, Math.random() < 0.3 ? 'bite' : 'attack');
  },

  /** Modo Zombie: el jefe de la ronda llega, sale, pierde vida, usa lo suyo, tumba una casa o cae. */
  onZombieBoss(data) {
    const voice = (kind) => zombieVoice(net.remotePlayers.get(data.id), kind);
    switch (data.action) {
      case 'incoming':
        zombieHud.announce('Se acerca un jefe', data.name, 3200);
        break;
      case 'spawn':
        zombieHud.announce('Jefe', data.name, 2600);
        zombieHud.boss(data);
        voice('attack');
        break;
      case 'hp':
        zombieHud.boss(data);
        break;
      case 'slam':
      case 'leap':
      case 'summon': {
        const entry = net.remotePlayers.get(data.id);
        if (entry) entry.zombieAttackAt = performance.now();
        voice(data.action === 'summon' ? 'groan' : 'attack');
        if (data.action === 'summon') hud.showToast('El jefe llama a los suyos');
        break;
      }
      case 'raze':
        zombieWorld.razeHouse(data.box);
        break;
      case 'dead':
        zombieHud.boss(null);
        zombieHud.announce('Jefe abatido', data.name, 2600);
        break;
      default:
    }
  },

  /** Modo Zombie: un jefe levanta algo para arrojarlo: lo sube sobre la cabeza (zombiePose.js) y lo suelta en arco. */
  onZombieThrow(data) {
    const now = performance.now();
    zombieThrows.add(data, now);
    const entry = net.remotePlayers.get(data.bossId);
    if (!entry) return;
    entry.zombieThrowAt = now;
    entry.zombieThrowMs = data.releaseInMs || 600;
    zombieVoice(entry, 'attack');
  },

  /** Modo Zombie: cae lo que arrojó un jefe (polvo y golpe), o se le cayó de las manos. */
  onZombieThrowHit(data) {
    zombieThrows.land(data, performance.now());
  },

  /** Modo Zombie: un zombi pierde un brazo o una pierna (se le encoge el hueso en updateZombieAvatars). */
  onZombieLimb(data) {
    zombieLimbs.set(data.id, data.limbs);
  },

  onZombieBarrier(data) {
    zombieWorld.openBarrier(data.id);
    const def = zombieLayoutFor(currentMap?.mapId).barriers.find((b) => b.id === data.id);
    hud.showToast(`${data.by === net.selfId ? 'Abriste' : `${data.name} abrió`} la ${def?.name || 'barrera'}`);
    audio.playSelect?.();
  },

  /** Modo Zombie: quien cayó vuelve al empezar la ronda (como en Resurgimiento). */
  onZombieRespawn(data) {
    this.onResurgenceRespawn(data);
  },

  /** Modo Resurgimiento: alguien vuelve a la partida; si eres tú, de pie en tu punto con el arma inicial. */
  onResurgenceRespawn(data) {
    teamHud.respawned(data);
    if (data.playerId !== net.selfId) return;
    roundCutAt = 0;
    killcam.stop(); // la repetición taparía la cámara y las manos de quien ya está en pie
    hideDeathUi();
    standUpRevived(data);
    respawnOnFoot(localPlayer, data);
    if (data.loadout) applyServerLoadout(data.loadout);
    lifeStartedAt = performance.now();
    hud.showToast('¡De vuelta en la partida!', 'crosshair');
  },

  /** Modo Carrera de armas: niveles, muertes, reloj y reapariciones pendientes. */
  onGunGameState(data) {
    if (teamMatch?.kind === 'gungame') teamMatch = { ...teamMatch, ...data };
    teamHud.gunGameState(data);
  },

  /** Modo Carrera de armas: subiste de nivel; si estás vivo, el arma nueva en la mano ya (sin aviso en pantalla). */
  onGunGameLevel(data) {
    if (data.playerId !== net.selfId || !data.loadout || !localPlayer.alive) return;
    applyServerLoadout(data.loadout);
    audio.playPickup?.();
  },

  onTeamReviveState(data) {
    teamHud.reviveState(data);
  },

  onTeamDowned(data) {
    killfeed.add(data.attackerName, data.victimName, 'downed');
    if (data.victimId === net.selfId) goDown(Math.round(data.ms / 1000));
  },

  onTeamRevived(data) {
    teamHud.revived(data);
    // Se levanta del suelo: destello de partículas de curación alrededor del cuerpo (el avatar pasa del clip Dead a de
    // pie con la mezcla del grafo de animación) y sonido si está cerca
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      world.spawnHealParticles(data.x + Math.cos(a) * 0.45, data.y + 0.2 + (i % 2) * 0.5, data.z + Math.sin(a) * 0.45);
    }
    if (Math.hypot(data.x - localPlayer.x, data.z - localPlayer.z) < 30) audio.playPickup();
    if (data.playerId === net.selfId) {
      standUpRevived(data);
      hud.showToast(`${data.reviverName || 'Un compañero'} te revivió`, 'briefcase-medical');
    } else if (data.reviverId === net.selfId) {
      hud.showToast(`Reviviste a ${data.playerName}`, 'briefcase-medical');
    }
  },

  // ---- Campo de pruebas (rust/cocora-sala/src/campo.rs) ----
  /** Respuesta del servidor a un comando de la consola. */
  onTestFieldReply(data) {
    devConsole.print(data.text, data.ok ? 'ok' : 'error');
    if (testFieldPanel.isOpen()) testFieldPanel.setStatus(data.text, data.ok);
    else if (toastNextReply && data.ok) hud.showToast(data.text, toastNextReply);
    else if (!data.ok && !devConsole.isOpen()) hud.showToast(data.text, 'triangle-alert');
    toastNextReply = null;
  },
  /** Reaparición en la base tras caer: de pie, con la vida y el inventario de nuevo. */
  onTestFieldRespawn(data) {
    standUpRevived(data);
    localPlayer.yaw = (data.yaw || 0) + Math.PI;
    localPlayer.pitch = -0.05;
    applyLootedInventory(data);
    localPlayer.armor = data.armor ?? 0;
    hud.showToast(data.place ? `De vuelta: ${data.place}` : 'De vuelta en la torre', 'rotate-ccw');
  },
  /** Se retiraron vehículos o botín (`quitar`): fuera de la escena sin explosión. */
  onTestFieldCleared(data) {
    for (const id of data.vehicles || []) vehicleView.remove(id);
    for (const id of data.loot || []) world.removeLootItem(id);
  },

  onPlayerEliminated(data) {
    // Modo Zombie: cada zombi abatido no se anuncia (son decenas por ronda)
    if (!data.zombie) killfeed.add(data.killerName, data.victimName, data.reason);
    else zombieVoice(net.remotePlayers.get(data.victimId), 'death');
    if (data.victimId === net.selfId) {
      localPlayer.alive = false;
      localPlayer.downed = 0;
      audio.cancelReload?.();
      localPlayer.endSlide();
      localPlayer.isVaulting = false;
      localPlayer.cancelClientHeal(false);
      localPlayer.fpRig?.clearBandage?.();
      localPlayer.fpRig?.resetInteract?.();
      localPlayer.avatar?.clearBandage?.();
      localPlayer.isCrouching = false;
      localPlayer.isProne = false;
      localPlayer.state = PLAYER_STATE.DEAD;
      // Al morir se ve desde los ojos de quien te eliminó (si es un jugador o bot vivo)
      localPlayer.resetSpectator?.();
      localPlayer.spectate?.(data.killerId);
      hideOpticsUi();
      // El resumen se arma ya, con los datos del momento
      const match = {
        placement: practiceMatch ? null : data.placement ?? null,
        total: data.total ?? null,
        survivedMs: performance.now() - lifeStartedAt,
        kills: localPlayer.kills || 0,
        ...damageLog.matchTotals()
      };
      const summary = data.reason === 'quit' ? null : damageLog.summarize({
        selfId: net.selfId,
        killerId: data.killerId,
        killerName: data.killerName,
        reason: data.reason,
        now: performance.now(),
        selfPos: localPlayer,
        // (la vida que le quedó llega en el aviso: pudo eliminarte de lejos, sin que recibieras la suya)
        killer: data.killerHp === undefined ? lastSnapshotPlayers?.[data.killerId] : { ...lastSnapshotPlayers?.[data.killerId], hp: data.killerHp },
        nameOf: (id) => lastSnapshotPlayers?.[id]?.name
      });
      // Repetición desde los ojos de quien te eliminó (si fue alguien y está grabado)
      const lastShot = replayRecorder.shotsBetween(performance.now() - 6000, Infinity).filter((s) => s.shooterId === data.killerId).pop();
      // Con explosivos, dron o vehículo el nombre lo pone la repetición (lo que de verdad te alcanzó)
      const byBullet = !['explosion', 'fire', 'drone', 'vehicle'].includes(data.reason);
      const weaponLabel = byBullet ? WEAPONS[lastShot?.weapon || data.reason]?.name || '' : '';
      const replay = {
        victimId: net.selfId,
        killerId: data.killerId,
        killerName: data.killerName,
        weaponLabel,
        reason: data.reason,
        tDeath: performance.now() + drawDelayMs()
      };
      killcam.stop();
      deathInfo.hide();
      if (testFieldMatch) {
        // Campo de pruebas: sin pantalla de eliminado; el servidor te devuelve a la base en 3 s
        hud.showToast(`Caíste (${data.killerName}). Reapareces en la base en 3 s`, 'rotate-ccw');
      } else if (summary) {
        deathScreen.show({
          summary,
          match,
          weaponLabel,
          hasReplay: summary.byPlayer,
          onDone: () => {
            deathInfo.show(summary, match);
            if (killcam.start(replay) && roundCutAt) killcam.fitInto(roundCutAt - performance.now());
          }
        });
        // Resurgimiento: se vuelve a los 5 s, y la pantalla de eliminado sola ya dura casi eso (tapaba la cuenta atrás)
        if (teamMatch?.kind === 'resurgence' || teamMatch?.kind === 'gungame' || teamMatch?.kind === 'ctf') {
          roundCutAt = performance.now() + RESPAWN_DELAY_MS;
          deathScreen.shorten(1200);
        }
      }
    } else if (data.killerId === net.selfId) {
      if (data.teamKill) hud.showToast(`Eliminaste a tu compañero ${data.victimName}`, 'triangle-alert');
      else hud.showToast(`¡Eliminaste a ${data.victimName}!`, 'crosshair');
    }
  },

  /** Alguien empuja un vehículo volcado: sus manos en él y un golpe por empujón (cada aviso llega cada 0,25 s). */
  onVehicleFlipPush(data) {
    remoteGesture(data.playerId, 'flip');
  },

  // Un vehículo explota (rust/cocora-sala/src/vehiculos.rs destroyVehicle): la misma explosión que una granada, más grande
  onVehicleDestroyed(data) {
    this.onExplosion({ ...data, id: `boom_${data.id}`, kind: 'frag', type: 'vehicle' });
  },

  /** Marca propia o de un compañero (shared/pings.js). */
  onPing(data) {
    pingMarkers.add(data);
  },

  onExplosion(data) {
    replayRecorder.recordEvent(performance.now() + drawDelayMs(), { kind: 'explosion', data });
    explosivesFx.explode(data);
    const dist = Math.hypot(data.x - localPlayer.x, data.y - localPlayer.y, data.z - localPlayer.z);
    // Fallida (la espoleta aún no se había armado): un golpe seco, sin estallido ni sacudida
    if (data.kind === 'dud') {
      audio.playGrenadeBounce?.(dist, data);
      return;
    }
    if (data.kind === 'smoke') audio.playSmokeGrenade?.(dist, data);
    else if (data.kind === 'fire') audio.playMolotov?.(dist, data);
    else audio.playExplosion(dist, data);
    // Sacudida de cámara según la cercanía (y el tamaño de la explosión)
    if (data.kind !== 'smoke' && dist < data.r * 5) {
      const k = 1 - dist / (data.r * 5);
      localPlayer.triggerCameraShake(Math.min(0.6, 0.08 + k * 0.5), 0.3 + k * 0.4);
      // Cerca: el ambiente baja y, muy cerca, pitido y mezcla apagada (la aturdidora ya lo hace en onStunned)
      audio.duckAmbience?.(Math.min(1, 0.4 + k));
      if (k > 0.45 && data.kind !== 'fire' && data.kind !== 'stun' && localPlayer.alive) audio.playEarRing?.((k - 0.45) / 0.55);
    }
  },

  onAreaEffect(data) {
    explosivesFx.addArea(data);
  },

  onPlayerBurning(data) {
    if (data.playerId === net.selfId) {
      // Llamas sobre uno mismo (se ven en tercera persona) y aviso en pantalla
      explosivesFx.setBurning(data.playerId, data.ms, () => (localPlayer.alive ? localPlayer : null));
      hud.flashDamage('rgba(249, 115, 22, 0.55)');
      if (!localPlayer.burningToastAt || performance.now() - localPlayer.burningToastAt > 4000) {
        localPlayer.burningToastAt = performance.now();
        hud.showToast('¡Te estás quemando! Sal del fuego o lánzate al agua', 'flame');
      }
      return;
    }
    const entry = net.remotePlayers.get(data.playerId);
    if (!entry) return;
    explosivesFx.setBurning(data.playerId, data.ms, () => (entry.alive && entry.avatarShown !== false ? entry.avatar.root.position : null));
  },

  // Alguien pulsó su detonador de C4: su avatar lo saca y lo pulsa, y el clic se oye cerca (el propio ya sonó y su
  // gesto empezó al pulsar: grenadeThrow.pressDetonator)
  onExplosiveDetonator(data) {
    if (data.playerId === net.selfId) return;
    const entry = net.remotePlayers.get(data.playerId);
    entry?.avatar?.triggerDetonator?.();
    const pos = entry?.avatar?.root.position;
    const d = pos ? Math.hypot(pos.x - localPlayer.x, pos.z - localPlayer.z) : Infinity;
    if (d < 25) audio.playDetonatorClick?.(d, pos);
  },

  onStunned(data) {
    hud.flashStun?.(data.ms) ?? hud.flashDamage('rgba(255, 255, 255, 0.95)');
    audio.playStunRing?.(data.ms);
    audio.muffleMix?.(Math.max(1, (data.ms || 3000) / 1000), 700);
  },

  onReloadComplete(data) {
    localPlayer.reloading = false;
    localPlayer.weapons = data.weapons;
    localPlayer.reserveAmmo = data.reserveAmmo;
    audio.playReload(); // clic de cierre (la toma de recarga sonó al empezar)
  },

  // Munición que entró a mitad de recarga (cargador dentro, cada cartucho de la escopeta)
  onAmmoUpdate(data) {
    localPlayer.weapons = data.weapons;
    localPlayer.reserveAmmo = data.reserveAmmo;
  },

  onHealStarted(data) {
    if (!data || data.playerId === net.selfId) {
      // Lo que dura la manda el servidor (cada objeto la suya: shared/config.js healDurationMs)
      const item = data?.itemType || 'medkit';
      const ms = data?.durationMs || healDurationMs(item);
      localPlayer.beginClientHeal(item, ms);
      audio.playBandagingStart(item, ms);
    }
  },

  // Otro jugador empieza o deja de curarse (a la vez que su animación): su venda o botiquín suena desde donde está;
  // al dejarlo, si curó (done) lo que suena acaba solo, si la cortó (o murió) se calla
  onRemoteHeal(entry, on, done = false) {
    const p = entry?.avatar?.root?.position;
    if (!on || !p) {
      audio.endHealAt?.(entry?.id, on ? false : done);
      return;
    }
    const d = Math.hypot(p.x - localPlayer.x, p.y - localPlayer.y, p.z - localPlayer.z);
    const item = entry.healingItem || 'medkit';
    audio.playHealAt?.(entry.id, item, healDurationMs(item), d, { x: p.x, y: p.y, z: p.z });
  },

  // Otro jugador sale de la partida: se calla su curación
  onRemoteGone(entry) {
    audio.endHealAt?.(entry?.id, false);
    // Y lo que se recordaba de sus gestos (golpes al empujar, caja que saqueaba)
    lastShoveAt.delete(entry?.id);
    lastCrateBy.delete(entry?.id);
  },

  onHealCancelled() {
    localPlayer.cancelClientHeal(false);
  },

  onPlayerHealed(data) {
    localPlayer.healDoneFrame = true; // la animación la da por terminada (venda puesta)
    localPlayer.isHealing = false;
    audio.stopBandaging();
    localPlayer.hp = data.hp;
    localPlayer.medkits = data.medkits;
    localPlayer.bandages = data.bandages ?? localPlayer.bandages;
    audio.playPickup();
    hud.flashDamage('rgba(16, 185, 129, 0.45)');
    const msg =
      data.itemType === 'bandage' ? '+20 Salud (Venda aplicada)' : '+50 Salud (Botiquín aplicado)';
    hud.showToast(msg, data.itemType === 'bandage' ? 'bandage' : 'briefcase-medical');
  },

  /** Alguien tomó una bebida (shared/drinks.js): la propia enciende su efecto en el HUD; la de otro, su brillo. */
  onDrinkUsed(data) {
    const drink = drinkOf(data.drink);
    const until = drink ? performance.now() + data.durationMs : 0;
    const self = data.playerId === net.selfId;
    const root = self ? localPlayer.avatar?.root : net.remotePlayers.get(data.playerId)?.avatar?.root;
    if (drink) setDrinkAura(data.playerId, root, drink.color, data.durationMs);
    else clearDrinkAura(data.playerId);
    if (!self) return;
    localPlayer.drinkEffect = drink ? drink.id : '';
    localPlayer.drinkEffectEnd = until;
    if (!drink) return;
    audio.playPickup();
    hud.flashDamage(`${drink.color}55`);
    hud.showToast(`${drink.label}: ${drink.hint} (${Math.round(data.durationMs / 1000)} s)`, 'cup-soda');
  },

  onGameOver(data) {
    finishReport(); // (Equipos y Resurgimiento: solo al acabar la partida, no en cada ronda)
    planeIntro.stop();
    victoryCinematic.stop({ showSummary: false });
    killcam.stop();
    hideDeathUi();
    document.exitPointerLock?.();
    resetHudCache(hudCache);
    ui.stormWarning.classList.add('hidden');
    hideOpticsUi();
    ui.stormVignette.style.opacity = '0';

    // Perfil local: partidas, bajas y victorias (nivel del lobby)
    const myRow = (data.ranking || []).find((r) => r.id === net.selfId);
    // En el modo Equipos gana todo el bando ganador
    // (Carrera de armas es todos contra todos: gana una persona, como en Battle Royale)
    const iWon = data.teams && data.teams.kind !== 'gungame' ? Boolean(data.teams.winner) && myRow?.team === data.teams.winner : data.winnerId === net.selfId;
    const isNew = isNewMatchEnd(data); // al volver de un corte llega otra vez: ni se cuenta ni suena de nuevo
    if (iWon && isNew && !leftMatch) audio.playVictory();
    zombieHud.hide();
    zombieWorld.clear();
    zombieThrows.clear();
    ctfFlags.clear();
    teamMatch = null;
    releaseRevive();
    teamHud.hide();
    hud.setTeamMode(null);
    const kills = Number(myRow?.kills) || 0;
    const before = levelOf(loadStats());
    const after = isNew ? levelOf(recordMatch({ kills, won: iWon })) : before;
    mainMenu.refreshStats();
    if (net.selfId) sendLoadout(); // el nivel nuevo se ve en la sala de los demás

    // Quien ya salió al lobby no ve la pantalla final (sigue en la sala hasta que todos vuelvan)
    if (!leftMatch) {
      const summaryStats = {
        placement: Number(myRow?.placement) || (data.ranking || []).length,
        total: (data.ranking || []).length,
        kills,
        xp: xpForMatch({ kills, won: iWon }),
        before,
        after
      };
      const showSummary = () => {
        if (!leftMatch) lobby.renderGameOver(data, iWon, summaryStats);
      };
      // Refrescar el arma actual de quienes siguen en escena antes de elegir los ganadores
      for (const [pid, e] of net.remotePlayers.entries()) {
        const prev = matchRoster.get(pid);
        if (prev && e?.state?.equipped && e.state.equipped !== 'fists') prev.weapon = e.state.equipped;
      }
      const winners = resolveWinners(data, matchRoster, {
        selfId: net.selfId,
        localInfo: {
          name: myNickname || 'Cafetero',
          character: loadout.character || 'auto',
          weapon: localPlayer.equipped && localPlayer.equipped !== 'fists' ? localPlayer.equipped : 'rifle',
          weaponSkins: localPlayer.weaponSkins || null,
          colorIdx: 0
        }
      });
      if (canStartVictoryCinematic({ enabled: cinematicsEnabled(), data, winners, leftMatch, practiceMatch, testFieldMatch }) && currentMap) {
        const firstWinner = winners[0];
        const winnerEnt = firstWinner?.id === net.selfId ? localPlayer : net.remotePlayers.get(firstWinner?.id)?.state;
        const anchor = winnerEnt && Number.isFinite(winnerEnt.x) ? { x: winnerEnt.x, z: winnerEnt.z } : null;
        victoryCinematic.start({
          map: currentMap,
          winners,
          anchor,
          title: data.teams && data.teams.kind !== 'gungame'
            ? (iWon ? '¡TU ESCUADRA GANÓ!' : 'EXTRACCIÓN DE GANADORES')
            : (iWon ? '¡CAMPEÓN DEL COCORA!' : `GANADOR · ${firstWinner.name}`),
          accent: iWon ? 'gold' : 'cyan',
          onShowSummary: showSummary
        });
      } else {
        showSummary();
      }
    }
  },

  onReturnedToLobby() {
    finishReport(); // por si la sala volvió sin pantalla final
    planeIntro.stop();
    victoryCinematic.stop({ showSummary: false });
    // Igual que al abandonar (leaveMatchToLobby): sin esto el panel del dron quedaba encima de la sala y seguía mandando
    // el control del dron de la partida anterior
    droneControl.reset();
    world.syncDrones([]);
    scoreboard.hide();
    resetDeathSummary();
    teamMatch = null;
    ctfFlags.clear();
    zombieHud.hide();
    zombieWorld.clear();
    releaseRevive();
    teamHud.hide();
    hud.setTeamMode(null);
    practiceMatch = false;
    if (testFieldMatch) {
      testFieldMatch = false;
      syncTestFieldScene();
    }
    hud.setPracticeMode(false);
    practiceArsenal.close();
    leftMatch = false;
    // "Jugar otra vez" (anfitrión): en cuanto la sala vuelve, se pulsa JUGAR con el mismo modo
    if (playAgainPending) {
      playAgainPending = false;
      setTimeout(() => mainMenu.play(), 600);
    }
    gameMenu.close();
    explosivesFx.reset();
    airdropFx.reset();
    vehicleView.clear();
    decals.clear();
    remoteFootprints.clear();
    gunFx.clear();
    // Fuera de partida vuelven las apariencias elegidas en la armería
    lastServerSkins = null;
    localPlayer.setWeaponSkins(loadSavedWeaponSkins());
    audio.setMusicEnabled(true); // la música vuelve solo en el lobby
    backToLobbyWork();
    audio.stopAmbience?.();
    audio.stopPendingSfx?.();
    document.exitPointerLock?.();
    localPlayer.grenadeCookStart = null;
    localPlayer.grenadeReturnWeapon = null;
    localPlayer.active = false;
    localPlayer.endSlide();
    localPlayer.isVaulting = false;
    localPlayer.isCrouching = false;
    localPlayer.isProne = false;
    localPlayer.state = PLAYER_STATE.LOBBY;
    resetHudCache(hudCache);
    hideOpticsUi();
    ui.hudScreen.classList.add('hidden');
    ui.gameoverScreen.classList.add('hidden');
    ui.lobbyScreen.classList.remove('hidden');
    ui.stormVignette.style.opacity = '0';
  }
}, { useChannel: !urlParams.has('sincanal') });
// Vehículos: la red dibuja a los sentados según el vehículo; el jugador local baja/cambia de asiento
net.vehicleView = vehicleView;
// Modo Equipos: el jugador local caído, como cuerpo que otro reanima (sus manos van a su pecho)
net.localReviveTarget = () => ({ avatar: localPlayer.avatar, downed: localPlayer.downed });
localPlayer.vehicleRenderTime = () => net.serverClock.renderTime(performance.now());
localPlayer.onVehicleExitRequest = () => net.vehicleExit();
localPlayer.onVehicleSeatRequest = () => net.vehicleSeat();

// ==================== VERSIÓN DEL SERVIDOR ====================
/** Lo que la sala dejó en pausa durante la partida: el escaparate, los personajes de quien entró y los retratos. */
function backToLobbyWork() {
  if (quality.mobile && governor) rememberGpuLevel(governor.level.gpu, resolutionSteps());
  lobbyShowcase.resume();
  for (const id of lobbyCharacters) needCharacter(id);
  queueMissingPortraits();
}
/** Personajes de la gente de la sala (los que no se pueden soltar tras dibujar su retrato). */
let lobbyCharacters = new Set();
let pageBuildId = null;
function reloadForNewBuild() {
  hud.showToast?.('El servidor se actualizó: recargando el juego…', 'refresh-cw');
  setTimeout(() => location.reload(), 900);
}

// ==================== AJUSTES ====================
// Se aplican al momento: volúmenes al audio, contador de FPS; la sensibilidad, el campo de visión y las teclas se
// leen directamente donde se usan (input.js, camera.js).
onSettingsChange((s) => {
  // Ayudas en pantalla (HUD, panel de controles) con las teclas elegidas
  renderKeyHints();
  ui.btnMute.title = `Silenciar / Activar Audio (Tecla ${keyHint('mute')})`;
  audio.setVolumes?.({
    master: s.volMaster,
    music: s.volMusic,
    sfx: s.volSfx,
    ambience: s.volAmbience,
    weapons: s.volWeapons,
    explosions: s.volExplosions,
    player: s.volPlayer,
    world: s.volWorld,
    ui: s.volUi
  });
  for (const el of [ui.fpsCount, ui.pingMs]) el?.parentElement?.classList.toggle('hidden', !s.showFps);
});
/** Calidad elegida (Ajustes o la consola): se aplica al momento, sin recargar la página. */
function applyChosenQuality(id, label = id) {
  const preset = QUALITY_PRESETS[id];
  if (!preset || preset.id === quality.id) return;
  try {
    applyQualityLive(preset);
  } catch {
    // Aún cargando (el bucle de dibujo no existe todavía): se aplica al recargar
    location.reload();
    return;
  }
  hud.showToast?.(`Calidad gráfica «${label}» aplicada`, 'monitor');
}
const settingsMenu = createSettingsMenu({
  // La calidad elegida en Ajustes se aplica al momento, sin recargar la página
  onQualityChange: applyChosenQuality,
  // Lo que no se puede cambiar en caliente (motor de dibujo WebGL/WebGPU) pide recargar
  onClose({ needsReload } = {}) {
    if (!needsReload) return;
    if (inGameView()) {
      hud.showToast?.('Los nuevos ajustes gráficos se aplicarán al volver a cargar el juego.', 'monitor');
    } else {
      // En el lobby se recarga ya (sin ?calidad ni ?render en la dirección, que mandarían sobre lo elegido)
      const url = new URL(location.href);
      url.searchParams.delete('calidad');
      url.searchParams.delete('render');
      location.replace(url.toString());
    }
  }
});
localPlayer.keyCaptureActive = () => settingsMenu.isCapturing();
// Botón ⚙ junto al de audio (lobby y partida)
const btnSettings = document.createElement('button');
btnSettings.id = 'btn-settings';
btnSettings.type = 'button';
btnSettings.className = 'floating-audio-btn floating-settings-btn';
btnSettings.title = 'Ajustes: ratón, volumen, gráficos y teclas';
setIconText(btnSettings, 'settings', 'Ajustes');
setIconText(ui.btnMute, 'volume-2', 'Audio');
hydrateIcons(document);
btnSettings.addEventListener('click', () => {
  document.exitPointerLock?.();
  settingsMenu.open();
});
// Ajustes y Audio van juntos arriba a la derecha; el HUD y la barra del lobby se apartan según su ancho real
const topActions = document.createElement('div');
topActions.className = 'top-actions';
topActions.append(btnSettings, ui.btnMute);
document.body.appendChild(topActions);
const syncTopActionsWidth = () =>
  document.documentElement.style.setProperty('--top-actions-w', `${Math.ceil(topActions.getBoundingClientRect().width)}px`);
syncTopActionsWidth();
if (typeof ResizeObserver === 'function') new ResizeObserver(syncTopActionsWidth).observe(topActions);

// ==================== MENÚ DE PARTIDA (Esc) ====================
let leftMatch = false; // salió al lobby con la partida en curso: entra en la siguiente
let playAgainPending = false;
/** Últimos jugadores del servidor (nombre, vivo, bajas) para la tabla de Tab. */
let lastSnapshotPlayers = {};
// Modo Equipos: resumen de la partida (null en Battle Royale y práctica)
let teamMatch = null;
/** El Modo Zombie puso la noche: al volver a la sala se repone la hora elegida. */
let zombieNight = false;
/** Captura la bandera: dónde se dibuja quien lleva una bandera (el jugador local o el avatar de otro). */
function ctfCarrierPosition(id) {
  if (id === net.selfId) return localPlayer.alive ? localPlayer : null;
  return net.remotePlayers.get(id)?.avatar?.root.position ?? null;
}

/** Datos del modo Equipos para el letrero de la zona del HUD. */
function teamHudMode(tm) {
  return { round: tm.round, unlimited: tm.config.roundTimeSec === 0, closing: tm.config.stormCloseSec > 0, resurgence: tm.kind === 'resurgence' || tm.kind === 'gungame' || tm.kind === 'ctf' };
}

/**
 * Inventario que manda el servidor al reaparecer (Resurgimiento, Carrera de armas) o al subir de nivel (Carrera de
 * armas): sustituye las armas, la munición y las curas, y pone en la mano la que diga.
 */
function applyServerLoadout(lo) {
  localPlayer.weapons = createWeaponInventory();
  for (const [id, w] of Object.entries(lo.weapons || {})) {
    if (localPlayer.weapons[id]) Object.assign(localPlayer.weapons[id], w);
  }
  localPlayer.reserveAmmo = lo.reserveAmmo ?? localPlayer.reserveAmmo;
  localPlayer.bandages = lo.bandages ?? localPlayer.bandages;
  localPlayer.medkits = lo.medkits ?? localPlayer.medkits;
  localPlayer.throwables = {};
  localPlayer.reloading = false;
  audio.cancelReload?.();
  if (lo.equipped && localPlayer.weapons[lo.equipped]) {
    localPlayer.equipped = lo.equipped;
    localPlayer.setEquippedWeaponVisual(lo.equipped, true);
  }
}
// Aliado al que se está reviviendo con E mantenida (id) o null
let revivingTargetId = null;
function releaseRevive() {
  if (revivingTargetId) net.teamRevive(revivingTargetId, false);
  revivingTargetId = null;
}
const scoreboard = createScoreboard();
/** La partida en curso es de práctica (todas las armas; el menú Esc ofrece elegir cualquiera). */
let practiceMatch = false;
/** Inventario propio tras recoger botín o saquear una caja (lo manda el servidor). */
function applyLootedInventory(data) {
  audio.playPickup();
  if (data.hp !== undefined) localPlayer.hp = data.hp;
  if (data.armor !== undefined) localPlayer.armor = data.armor;
  if (data.shield !== undefined) localPlayer.shield = data.shield;
  localPlayer.medkits = data.medkits;
  localPlayer.bandages = data.bandages ?? localPlayer.bandages;
  if (Array.isArray(data.drinks)) localPlayer.drinks = carriedDrinks(data.drinks);
  localPlayer.equipped = data.equipped;
  localPlayer.weapons = data.weapons;
  localPlayer.reserveAmmo = data.reserveAmmo;
  if (data.throwables) localPlayer.throwables = data.throwables;
  // El modelo recogido (variante) pasa a ser el de su ranura, en primera y tercera persona
  if (data.weaponSkins) applyServerSkins(data.weaponSkins);
  localPlayer.setEquippedWeaponVisual(localPlayer.equipped);
}

// Panel de saqueo de las cajas militares; al cerrarlo se vuelve a capturar el ratón para seguir jugando
const cratePanel = createCratePanel({
  onTake: (lootId, index) => net.requestCrateTake(lootId, index),
  onClose: () => {
    if (inGameView() && localPlayer.alive && !gameMenu.isOpen() && !isMobileMode()) renderer.domElement.requestPointerLock?.();
  }
});

// Mochila (ui/backpackPanel.js): rueda de ocho sectores con lo que se usa. Tecla I (reasignable) o tocar la barra rápida.
// Suelta el ratón mientras está abierta; al cerrarla se vuelve a capturar para seguir jugando
const backpackPanel = createBackpackPanel({
  getSectors: () => buildWheel(localPlayer, droneControl),
  getFootnote: () => wheelFootnote(localPlayer),
  keyLabel: () => keyHint('backpack'),
  // La rueda ya se cerró cuando llega aquí: lo elegido se hace con el juego de vuelta
  onAction({ type, id }) {
    if (type === 'weapon') localPlayer.trySwitchWeapon(id);
    else if (type === 'throwable') {
      localPlayer.setWeaponSkins({ ...localPlayer.weaponSkins, throwable: id });
      net.selectThrowable(id);
      localPlayer.trySwitchWeapon('throwable');
    } else if (type === 'drink') {
      localPlayer.drinkSel = id;
      localPlayer.onDrinkSelected?.(id);
    } else if (type === 'heal') localPlayer.tryRequestHeal(id);
    else if (type === 'drone') net.droneUse(id);
  },
  onOpen() {
    scoreboard.hide();
    if (document.pointerLockElement) document.exitPointerLock?.();
  },
  onClose() {
    if (inGameView() && localPlayer.alive && !gameMenu.isOpen() && !settingsMenu.isOpen() && !cratePanel.isOpen() && !isMobileMode()) {
      requestRawPointerLock(renderer.domElement);
    }
  }
});
/** ¿Se puede abrir la mochila ahora? En partida, vivo y sin otro menú encima. */
const canOpenBackpack = () =>
  inGameView() && localPlayer.alive && !settingsMenu.isOpen() && !gameMenu.isOpen() && !practiceArsenal.isOpen() && !testFieldPanel.isOpen() &&
  !cratePanel.isOpen() && !devConsole.isOpen() && !droneControl?.isControlling?.();
window.addEventListener('keydown', (e) => {
  if (e.repeat || mapKey(e.code) !== 'KeyI' || e.ctrlKey || e.metaKey || settingsMenu.isCapturing()) return;
  const el = document.activeElement;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
  if (backpackPanel.isOpen()) backpackPanel.close();
  else if (canOpenBackpack()) backpackPanel.open();
});
// En pantalla táctil (o con el ratón suelto) tocar la barra rápida abre la mochila
document.querySelector('.consumables-row')?.addEventListener('click', () => {
  if (!backpackPanel.isOpen() && canOpenBackpack()) backpackPanel.open();
});

const practiceArsenal = createPracticeArsenal({
  getCurrent: () => ({ equipped: localPlayer.equipped, skins: localPlayer.weaponSkins }),
  onDummiesHere() {
    net.practiceDummiesHere();
    practiceArsenal.close();
    gameMenu.close();
    requestRawPointerLock(renderer.domElement);
  },
  onPick(slot, variant) {
    const skins = { ...localPlayer.weaponSkins, [slot]: variant };
    localPlayer.setWeaponSkins(skins);
    if (slot === 'throwable') net.selectThrowable(variant);
    else net.sendWeaponSkins(skins);
    if (localPlayer.equipped !== slot) localPlayer.trySwitchWeapon(slot);
    // Elegida: de vuelta al juego con el arma en la mano
    practiceArsenal.close();
    gameMenu.close();
    requestRawPointerLock(renderer.domElement);
  }
});
const gameMenu = createGameMenu({
  isAlive: () => localPlayer.alive,
  isPractice: () => practiceMatch,
  isTestField: () => testFieldMatch,
  onArsenal: () => practiceArsenal.open(),
  onResume: () => requestRawPointerLock(renderer.domElement),
  onSettings: (tab) => settingsMenu.open(tab),
  onForfeit: () => {
    net.forfeit(); // el servidor lo da por eliminado ("Abandonó la partida")
    leaveMatchToLobby();
  },
  onLeave: () => {
    // Eliminado: el servidor sabe que ya no mira; si nadie más juega ni mira, termina la partida y la sala vuelve
    // (antes había que esperar a que los bots la acabaran)
    net.forfeit();
    leaveMatchToLobby();
  }
});
/** En partida, con el HUD a la vista y sin la pantalla final. */
const inGameView = () =>
  localPlayer.active &&
  localPlayer.state !== PLAYER_STATE.LOBBY &&
  !ui.hudScreen.classList.contains('hidden') &&
  ui.gameoverScreen.classList.contains('hidden');

// ==================== CONSOLA (F2) ====================
// ui/devConsole.js (panel) + ui/consoleCommands.js (comandos). Se abre en la sala y en partida; al abrirla se suelta el
// ratón (sin abrir el menú Esc) y al cerrarla, en partida, se vuelve a capturar.
// F2 (reasignable) o º, la tecla de arriba a la izquierda
const isConsoleKey = (e) => mapKey(e.code) === 'F2' || e.code === 'Backquote';
/** Jugadores para la consola: los de la sala, con vivos y bajas de la partida en curso si la hay. */
function consolePlayers() {
  const hostId = lastLobbyState?.hostId;
  const byId = new Map();
  for (const p of lastLobbyState?.players || []) {
    byId.set(p.id, { id: p.id, name: p.name || 'Jugador', isBot: Boolean(p.isBot), team: p.team || null });
  }
  if (lastLobbyState?.phase !== GAME_PHASE.LOBBY) {
    for (const [id, p] of Object.entries(lastSnapshotPlayers || {})) {
      const prev = byId.get(id) || { id, name: p.name || 'Jugador', isBot: Boolean(p.isBot), team: p.team || null };
      byId.set(id, { ...prev, alive: p.alive !== false, kills: Math.max(0, Number(p.kills) | 0) });
    }
  }
  return [...byId.values()].map((p) => ({ ...p, self: p.id === net.selfId, host: p.id === hostId }));
}
const START_BUTTONS = { br: 'btnStartSolo', practice: 'btnStartPractice', teams: 'btnStartTeams' };
const consoleCommands = createConsoleCommands({
  settings: { get: getSettings, update: updateSettings, fovMin: FOV_FIRST_MIN, fovMax: FOV_FIRST_MAX, fovBase: fovDegrees(0).first },
  clear: () => devConsole.clear(),
  getPosition: () => (inGameView() ? { x: localPlayer.x, y: localPlayer.y, z: localPlayer.z } : null),
  measurePing: (done) => net.askAlive(done),
  listPlayers: consolePlayers,
  toggleMute: () => {
    ui.btnMute.click(); // el mismo botón de Audio (ui/lobby.js cambia también su icono)
    return Boolean(audio.muted);
  },
  qualityChoices: () => qualityChoices(),
  currentQuality: () => (readQualityChoice() === 'auto' ? `auto (${quality.id})` : quality.id),
  setQuality: (choice) => {
    try {
      if (choice === 'auto') localStorage.removeItem('cocora.calidad');
      else localStorage.setItem('cocora.calidad', choice);
    } catch {}
    clearAutoDowngrade();
    applyChosenQuality(resolveQualityId(choice));
  },
  toggleCamera: () => {
    if (!inGameView() || (!localPlayer.alive && localPlayer.state !== PLAYER_STATE.PLANE)) return null;
    localPlayer.toggleCameraMode();
    return localPlayer.state === PLAYER_STATE.PLANE ? localPlayer.planeViewMode : localPlayer.cameraMode;
  },
  sendChat: (text) => net.sendLobbyChat(text),
  isHost: () => Boolean(lastLobbyState && net.selfId && lastLobbyState.hostId === net.selfId),
  inLobby: () => lastLobbyState?.phase === GAME_PHASE.LOBBY,
  isPractice: () => practiceMatch && inGameView(),
  configureBots: (cfg) => net.configureBots(cfg),
  addBot: () => net.addBot(),
  clearBots: () => {
    if (ui.botCountSelect) ui.botCountSelect.value = '0';
    net.clearBots();
  },
  // Los mismos botones que usa el menú principal (ui/mainMenu.js): mismas opciones de bots y avión
  startGame: (mode) => ui[START_BUTTONS[mode]]?.click(),
  resetLobby: () => net.resetLobby(),
  kick: (id) => net.kickPlayer(id),
  transferHost: (id) => net.transferHost(id),
  dummiesHere: () => net.practiceDummiesHere(),
  // Práctica (antes en la consola de vehículos): un vehículo delante, montado o no, e «ir» a un lugar
  devSpawnVehicle: (type, ride) => net.devSpawnVehicle(type, ride),
  devTeleport: (x, z) => net.devTeleport(x, z),
  devGrantDrone: (type) => net.devGrantDrone(type),
  // Campo de pruebas (rust/cocora-sala/src/campo.rs): entrar, comandos con el punto al que se apunta, entorno y vitrinas
  startTestField: () => net.startGame({ testField: true }),
  inTestField: () => testFieldMatch && inGameView(),
  testFieldCmd: (cmd, args) => net.sendTestFieldCmd(cmd, args, testFieldAimPoint()),
  environment: () => testEnvironment,
  timePresets: () => Object.keys(TIME_PRESETS),
  fogPresets: () => FOG_PRESETS,
  localFx: (kind) => playLocalFx(kind),
  showcase: () => showcase,
  showcaseCatalog,
  showcaseEmotes: () => SHOWCASE_EMOTES,
  triggerCinematic: (mode) => {
    if (mode === 'parar') {
      planeIntro.stop();
      victoryCinematic.stop({ showSummary: false });
      return { ok: true, message: 'Cinemática detenida.' };
    }
    if (mode === 'intro') {
      const ok = planeIntro.tryStart({
        enabled: true,
        force: true,
        planeState,
        localPlayer,
        mapName: currentMap ? mapFullName(currentMap.mapId) : 'Valle del Cocora',
        modeLabel: 'Vista previa',
        timeLabel: world.timeOfDay === 'night' ? 'Noche' : 'Día'
      });
      return ok
        ? { ok: true, message: 'Cinemática de intro del avión iniciada.' }
        : { ok: false, reason: 'Debes estar vivo dentro del avión para probar la intro.' };
    }
    if (mode === 'extraccion') {
      if (!currentMap) return { ok: false, reason: 'No hay un mapa cargado todavía.' };
      planeIntro.stop();
      const previewWinner = [{
        id: net.selfId || 'preview',
        name: myNickname || 'Cafetero',
        kills: localPlayer.kills || 5,
        character: loadout.character || 'auto',
        weapon: localPlayer.equipped && localPlayer.equipped !== 'fists' ? localPlayer.equipped : 'rifle',
        weaponSkins: localPlayer.weaponSkins || null,
        colorIdx: 0
      }];
      const ok = victoryCinematic.start({
        map: currentMap,
        winners: previewWinner,
        anchor: { x: localPlayer.x, z: localPlayer.z },
        title: '¡CAMPEÓN DEL COCORA!',
        accent: 'gold'
      });
      return ok
        ? { ok: true, message: 'Cinemática de extracción iniciada (Espacio para salir).' }
        : { ok: false, reason: 'No se pudo iniciar la extracción en este mapa.' };
    }
    return { ok: false, reason: 'Modo no reconocido.' };
  }
});
/** Una consola cerró su pantalla tras mandar un comando (ascensor, garaje): la respuesta sale como aviso con este icono. */
let toastNextReply = null;
// Pantallas de las consolas de la Torre de pruebas (ascensor y consola de cada piso): se abren con [E]
const testFieldPanel = createTestFieldPanel({
  run: (line, at = null) => {
    if (line.startsWith('tp ')) toastNextReply = 'chevrons-up';
    else if (line.startsWith('aparecer vehiculo ')) toastNextReply = 'car';
    testFieldAimOverride = at;
    try {
      runCommandLine(line, consoleCommands, (text, kind) => {
        devConsole.print(text, kind);
        if (testFieldPanel.isOpen()) testFieldPanel.setStatus(text, kind !== 'error');
        else if (kind === 'error') hud.showToast(text, 'triangle-alert');
      });
    } finally {
      testFieldAimOverride = null;
    }
  },
  openArsenal: () => practiceArsenal.open(),
  catalog: showcaseCatalog,
  emotes: () => SHOWCASE_EMOTES,
  showcaseList: () => showcase.list(),
  houseTargets: () =>
    (currentMap?.destructibleHouses || []).map((h, i) => ({ label: `Casa ${i + 1} · ${String(h.key).replace(/_/g, ' ')}`, x: h.x, y: h.y, z: h.z })),
  groundY: () => localPlayer.y,
  createPreview: (canvas) => createVehiclePreview(canvas),
  // Accesorios de cada arma que se tiene (mira y silenciador): se aplican al momento, como T y U
  attachments: () => {
    localPlayer.ensureSightState?.();
    const weapons = [];
    for (const [id, spec] of Object.entries(WEAPONS)) {
      if (!localPlayer.weapons?.[id]?.unlocked) continue;
      const sights = compatibleSights(id).filter((s) => localPlayer.sights?.[s]).map((s) => ({ id: s, label: SIGHTS[s].label }));
      const suppressible = canSuppress(id);
      if (sights.length || suppressible) weapons.push({ id, name: spec.name || id, sight: localPlayer.getSightFor(id), sights, suppressible });
    }
    return { equipped: localPlayer.equipped, weapons, suppressorOwned: Boolean(localPlayer.suppressorOwned), suppressorOn: localPlayer.suppressorOn !== false };
  },
  setSight: (weaponId, sightId) => localPlayer.selectSightFor?.(weaponId, sightId),
  setSuppressor: (on) => localPlayer.setSuppressorOn?.(on),
  onClose: ({ relock }) => {
    if (relock && inGameView() && localPlayer.alive && !gameMenu.isOpen() && !isMobileMode()) requestRawPointerLock(renderer.domElement);
  }
});
/** [E] frente a una consola de la torre (world.testFieldTerminals): abre su pantalla y suelta el ratón. */
function openTestFieldTerminal(id) {
  if (!testFieldMatch) return;
  const terminal = world.testFieldTerminals?.find((t) => t.id === id);
  if (!terminal) return;
  localPlayer.clearActiveInputs();
  if (document.pointerLockElement) document.exitPointerLock?.();
  testFieldPanel.open(terminal);
}
const devConsole = createDevConsole({
  getCommands: () => consoleCommands,
  hotkeyLabel: () => keyHint('console'),
  isToggleKey: isConsoleKey,
  onOpen() {
    localPlayer.clearActiveInputs(); // que no siga corriendo ni disparando con lo que estaba pulsado
    scoreboard.hide();
    if (document.pointerLockElement) document.exitPointerLock?.();
  },
  onClose() {
    if (inGameView() && !gameMenu.isOpen() && !settingsMenu.isOpen() && !practiceArsenal.isOpen() && !testFieldPanel.isOpen() && !cratePanel.isOpen() && !isMobileMode()) {
      requestRawPointerLock(renderer.domElement);
    }
  }
});
window.addEventListener('keydown', (e) => {
  if (!isConsoleKey(e) || e.repeat || settingsMenu.isCapturing()) return;
  const el = document.activeElement;
  // Escribiendo en otra caja (chat de la sala, apodo) la tecla es suya
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
  e.preventDefault();
  devConsole.toggle();
});

// Atajos del navegador (Ctrl+W cierra la pestaña…): pantalla completa con teclado bloqueado, atajos cancelados y
// confirmación antes de cerrar mientras se juega (core/browserShortcuts.js)
installBrowserShortcutGuard({
  isInMatch: inGameView,
  isEnabled: () => getSettings().lockBrowserKeys,
  canvas: renderer.domElement
});
// Tabla de la partida: visible mientras se mantiene pulsado Tab (vivos, bajas de cada jugador)
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Tab') return;
  if (!inGameView() || settingsMenu.isOpen() || gameMenu.isOpen()) return;
  e.preventDefault(); // que Tab no mueva el foco por la página
  if (!e.repeat) scoreboard.show(lastSnapshotPlayers, net.selfId, teamMatch);
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Tab') scoreboard.hide();
});
// Al perder el foco la ventana (Alt+Tab) no llega el keyup: se cierra igual
window.addEventListener('blur', () => scoreboard.hide());
// Esc suelta el ratón (lo hace el navegador): en partida, eso abre el menú
document.addEventListener('pointerlockchange', () => {
  // Clic en el juego con la consola abierta: vuelve el ratón, la consola se cierra (si no, las teclas irían al jugador)
  if (document.pointerLockElement && devConsole.isOpen()) devConsole.close();
  if (!document.pointerLockElement && inGameView() && !settingsMenu.isOpen() && !cratePanel.isOpen() && !backpackPanel.isOpen() && !devConsole.isOpen() && !testFieldPanel.isOpen()) gameMenu.open();
});
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || document.pointerLockElement || settingsMenu.isOpen() || !inGameView()) return;
  if (practiceArsenal.isOpen()) practiceArsenal.close(); // Esc en el arsenal vuelve al menú
  else if (testFieldPanel.isOpen()) testFieldPanel.close();
  else if (gameMenu.isOpen()) gameMenu.close();
  else gameMenu.open();
});
// Móvil: «volver al juego» (no hay ratón que capturar, core/input.js) cierra los menús igual
// Móvil: «atrás» cierra lo que esté abierto; en partida abre el menú; en la sala, sin nada abierto, la siguiente vez sale
document.addEventListener('cocora:back', (e) => {
  const visible = (sel) => [...document.querySelectorAll(sel)].find((el) => el.checkVisibility?.() ?? el.offsetParent !== null);
  const close = visible('.tc-editor [data-act="cancel"], .set-close, .pa-close, .cp-close, .armory-close, .lb-drawer-close');
  if (close) {
    /** @type {HTMLElement} */ (close).click();
    e.preventDefault();
  } else if (inGameView()) {
    if (gameMenu.isOpen()) gameMenu.close();
    else gameMenu.open();
    e.preventDefault();
  }
});
document.addEventListener('cocora:touch-resume', () => {
  gameMenu.close();
  settingsMenu.close();
  practiceArsenal.close();
  testFieldPanel.close();
});
// Al volver a capturar el ratón (clic en el juego) el menú se cierra
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) {
    gameMenu.close();
    settingsMenu.close();
    practiceArsenal.close();
    testFieldPanel.close();
  }
});
// Caja militar abierta: se cierra al alejarse, al morir o si la caja desapareció
setInterval(() => {
  // La mochila se cierra al morir, al caer abatido o al salir de la partida
  if (backpackPanel.isOpen() && (!localPlayer.alive || localPlayer.downed || !inGameView())) backpackPanel.close();
  if (!cratePanel.isOpen()) return;
  const item = world.lootItemsData.get(cratePanel.openId());
  const far = !item || Math.hypot(item.x - localPlayer.x, item.z - localPlayer.z) > 3.6 || Math.abs(item.y - localPlayer.y) > 2.2;
  if (far || !localPlayer.alive || !inGameView()) cratePanel.close();
}, 250);
/** Soltar el arma con el aviso ya programado (dropRequest.js): no se programa otro. */
const dropGuard = { pending: false };
// Soltar el arma en la mano (Y por defecto, se cambia en Ajustes → Controles): queda en el suelo para un aliado
window.addEventListener('keydown', (e) => {
  if (e.repeat || mapKey(e.code) !== 'KeyY' || !inGameView() || !localPlayer.alive || localPlayer.downed) return;
  if (settingsMenu.isOpen() || gameMenu.isOpen() || practiceArsenal.isOpen() || testFieldPanel.isOpen()) return;
  if (document.activeElement?.tagName === 'INPUT') return;
  if (localPlayer.state !== PLAYER_STATE.GROUND) return;
  if (droneControl.isControlling()) return; // manejando un dron las teclas son del dron
  const eq = localPlayer.equipped;
  if (!eq || eq === 'fists' || eq === 'throwable') {
    hud.showToast('No tienes un arma para soltar');
    return;
  }
  // Primera persona: la mano deja ir el arma abajo y afuera (fpInteract 'drop') y el aviso sale cuando ya está fuera, si
  // el gesto no se cortó (disparar, apuntar...: el arma vuelve y no se suelta); al cambiar el servidor de arma sube la
  // siguiente con su resorte de sacar
  // (dropGuard: Y dos veces seguidas no programa dos avisos)
  requestDrop({
    play: () => playGesture('drop'),
    sendAt: interactSendAt('drop'),
    stillDropping: () => localPlayer.alive && localPlayer.equipped === eq && localPlayer.fpRig.interactActive('drop'),
    send: () => net.dropWeapon(),
    guard: dropGuard
  });
});

// Práctica: P abre directamente el arsenal (suelta el ratón para poder elegir). Antes era la B, que ahora cambia de hombro
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyP' || e.repeat || !practiceMatch || testFieldMatch || !inGameView() || !localPlayer.alive) return; // campo: en las consolas
  if (settingsMenu.isOpen() || practiceArsenal.isOpen()) return;
  document.exitPointerLock?.(); // eso abre el menú Esc; el arsenal queda encima
  practiceArsenal.open();
});

// Modo Equipos: mantener E junto al cuerpo de un aliado caído lo revive (soltar o alejarse lo cancela)
window.addEventListener('keydown', (e) => {
  if (e.repeat || !teamMatch || !inGameView() || !localPlayer.alive) return;
  if (mapKey(e.code) !== 'KeyE' || settingsMenu.isOpen() || gameMenu.isOpen()) return;
  const target = teamHud.nearestRevivable();
  if (!target) return;
  revivingTargetId = target.id;
  localPlayer.interruptEmote(); // reanimar corta el baile (el servidor también)
  net.teamRevive(target.id, true);
});
window.addEventListener('keyup', (e) => {
  if (revivingTargetId && mapKey(e.code) === 'KeyE') releaseRevive();
});
window.addEventListener('blur', releaseRevive);

/** Salir de la partida al lobby (eliminado o tras abandonar): la partida sigue para los demás. */
function leaveMatchToLobby({ ended = false } = {}) {
  finishReport();
  planeIntro.stop();
  victoryCinematic.stop({ showSummary: false });
  resetDeathSummary();
  droneControl.reset();
  world.syncDrones([]);
  leftMatch = true;
  releaseRevive();
  teamHud.hide();
  hud.setTeamMode(null);
  practiceMatch = false;
  if (testFieldMatch) {
    testFieldMatch = false;
    syncTestFieldScene();
  }
  hud.setPracticeMode(false);
  practiceArsenal.close();
  scoreboard.hide();
  gameMenu.close();
  document.exitPointerLock?.();
  audio.stopAmbience?.();
  audio.stopPendingSfx?.();
  audio.setMusicEnabled(true);
  backToLobbyWork();
  explosivesFx.reset();
  airdropFx.reset();
  localPlayer.active = false;
  ui.hudScreen.classList.add('hidden');
  hideOpticsUi();
  ui.stormVignette.style.opacity = '0';
  ui.lobbyScreen.classList.remove('hidden');
  // No se puede iniciar otra partida mientras esta sigue: el servidor devuelve a todos a la sala al terminar
  for (const b of [ui.btnStartSolo, ui.btnStartMatch, ui.btnStartPractice, ui.btnStartTeams, ui.btnStartResurgence, ui.btnStartZombies, ui.btnStartGunGame, ui.btnStartCtf]) if (b) b.disabled = true;
  mainMenu.syncPlayState();
  if (ui.lobbyCountdown) {
    ui.lobbyCountdown.textContent = ended
      ? 'La partida terminó: la sala vuelve cuando el anfitrión decida (o en 30 s).'
      : 'Partida en curso: entrarás en la siguiente cuando termine.';
  }
}

// Fauna y jugadores comparten el reloj del servidor: se dibujan en el mismo instante y el
// disparo envía ese instante para la compensación de latencia.
world.wildlifeClock = net.serverClock;
world.onContainerLanded = (at, speed) => audio.playVehicleCrash(Math.min(18, 6 + speed), Math.hypot(at.x - localPlayer.x, at.z - localPlayer.z), at);

localPlayer.onJumpRequest = () => net.requestJump();
localPlayer.onShootRequest = (payload) => net.requestShoot(payload);
localPlayer.getAimDistance = (origin, dir, maxDist) => net.aimDistance(origin, dir, maxDist, localPlayer.vehicleId);
// Gestos (bailes): menú con la tecla N y aviso al servidor (player/emotes.js)
const emoteWheel = createEmoteWheel();
localPlayer.onEmoteMenuChange = (open, pick) => emoteWheel.update(open, pick);
localPlayer.onEmoteRequest = (id, seq) => net.sendEmote(id, seq);
// En la sala de espera: botón «Bailes» (o N) abre el mismo menú para elegir con clic; todos lo ven en la vitrina
function isLobbyOnScreen() {
  return !ui.lobbyScreen.classList.contains('hidden');
}
// Con un baile en curso el centro del menú lo para: en la sala no hay cómo cortarlo moviéndose
const openLobbyEmotes = () =>
  emoteWheel.openPicker((id) => net.sendEmote(id), lobbySelfEmote ? () => net.sendEmote(null) : null);
document.getElementById('lb-open-emotes')?.addEventListener('click', openLobbyEmotes);
window.addEventListener('keydown', (e) => {
  if (mapKey(e.code) !== 'KeyN' || e.repeat || localPlayer.active || !isLobbyOnScreen()) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  openLobbyEmotes();
});
localPlayer.onShotFx = (shot) => {
  gunFx.emitShot(shot);
  // Sonido del disparo propio sin esperar al servidor (un RTT tarde se sentía blando); el eco ya no lo repite
  audio.playShot(shot.weapon, 0, null, Boolean(shot.suppressed));
  ownShotLedger.note(shot.weapon, performance.now());
  audio.duckAmbience?.(shot.suppressed ? 0.3 : 0.7);
};
localPlayer.onCasingDrop = (drop) => gunFx.emitDrop(drop);
localPlayer.onReloadRequest = () => net.requestReload();
localPlayer.onSwitchWeaponRequest = (w) => net.requestSwitchWeapon(w);
localPlayer.onMeleeHandsRequest = (hands) => net.setMeleeHands(hands);
localPlayer.onThrowMeleeRequest = (dir) => net.throwMelee(dir);
localPlayer.onSelectThrowableRequest = (type) => net.selectThrowable(type);
localPlayer.onDetonateRequest = () => net.detonateCharges();
// Primera persona: la granada o el cohete propios salen de la mano / del tubo en el fotograma del lanzamiento
localPlayer.onLocalLaunch = (launch) => explosivesFx.launchLocal(launch);
// Espectador: jugadores vivos que se ven en el mapa (no los que siguen dentro del avión)
// La killcam usa el modelo de primera persona mientras dura: el espectador no lo toca
localPlayer.isViewmodelBusy = () => killcam.active;
localPlayer.getSpectateTargets = () => {
  const out = [];
  for (const e of net.remotePlayers.values()) {
    if (!e.alive || e.state === PLAYER_STATE.PLANE || e.state === PLAYER_STATE.LOBBY || !e.avatar?.root || e.avatarShown === false) continue; // lógico (no el recorte por encuadre: cullRemoteAvatar)
    if (isZombieId(e.id)) continue; // Modo Zombie: solo se sigue a jugadores
    out.push({
      id: e.id,
      name: e.name,
      alive: true,
      position: e.avatar.root.position,
      avatar: e.avatar,
      yaw: e.yaw,
      pitch: e.pitch,
      // Para el HUD del espectador: vida y arma de quien se sigue
      hp: e.hp,
      maxHp: e.maxHp,
      equipped: e.equipped,
      weaponSkins: e.weaponSkins,
      reloading: Boolean(e.reloading),
      // Para sus manos en primera persona (spectator.js updateSpectatorViewmodel)
      avatarInfo: e.avatarInfo,
      state: e.state,
      speed: e.drawnSpeed,
      mode: e.drawnMode,
      sliding: e.isSliding,
      crouching: e.isCrouching,
      swimming: Boolean(e.isSwimming)
    });
  }
  return out;
};
localPlayer.onHealRequest = (itemType) => net.requestHeal(itemType);
localPlayer.onDrinkRequest = (id) => net.requestDrink(id);
localPlayer.onDrinkSelected = (id) => {
  const drink = drinkOf(id);
  if (drink) hud.showToast(`Bebida elegida: ${drink.label} (${drink.hint})`, 'cup-soda');
};
localPlayer.onGrenadePin = () => audio.playGrenadePin(localPlayer.weaponSkins?.throwable);
localPlayer.onCancelHealRequest = () => net.cancelHeal();
localPlayer.onHealCancelledLocal = () => hud.showToast('Curación cancelada', 'circle-x');
localPlayer.onDeployHint = (msg, icon) => hud.showToast(msg, icon);
// Javelin: retícula de fijado y blancos (jugadores remotos en tierra, vivos)
localPlayer.onJavelinLock = (st) => updateJavelinHud(st);
localPlayer.getLockCandidates = () => {
  const out = [];
  for (const e of net.remotePlayers.values()) {
    if (!e.alive || e.state !== PLAYER_STATE.GROUND || !e.avatar?.root) continue;
    const p = e.avatar.root.position;
    out.push({ id: e.id, x: p.x, y: p.y, z: p.z });
  }
  // Vehículos (no el propio ni los destruidos): el Javelin los persigue igual
  vehicleView.forEach((v) => {
    if (v.id === localPlayer.vehicleId || (vehicleView.latest(v.id)?.flags ?? 0) & 4) return;
    const p = v.root.position;
    out.push({ id: v.id, x: p.x, y: p.y + 0.3, z: p.z, vehicle: true });
  });
  // Drones en el aire (no los propios): el Javelin los fija y los derriba (findLockCandidate mira 1 m sobre `y`)
  for (const d of world.dronesById?.values() || []) {
    if (!d.state || d.state.owner === net.selfId) continue;
    const p = d.root.position;
    out.push({ id: d.id, x: p.x, y: p.y - 1, z: p.z });
  }
  return out;
};
localPlayer.onSightChange = (weaponId, sightId, picked) => {
  const label = SIGHTS[sightId]?.label || 'Mira de hierro';
  hud.showToast(picked ? `Mira montada: ${label} · T para cambiar` : `Mira: ${label}`, 'telescope');
};
// Clic de la rueda en tercera persona: el modo de apuntar que queda (player/camera.js toggleTpAimMode)
localPlayer.onTpAimModeChange = (mode) => hud.showToast(`Apuntado: ${TP_AIM_MODES[mode]}`, mode === 'zoom' ? 'zoom-in' : 'crosshair');
localPlayer.onSuppressorChange = (on, picked) => {
  const key = keyHint('suppressor');
  if (picked) hud.showToast(`Silenciador puesto (pistola, subfusil, fusiles y francotirador) · ${key} para quitarlo`);
  else hud.showToast(on ? 'Silenciador puesto' : 'Silenciador quitado', on ? 'volume-x' : 'volume-2');
};
localPlayer.onSpawnHealParticles = (x, y, z) => world.spawnHealParticles(x, y, z);
localPlayer.onSlideChange = (active) => net.sendSlideState(active);
localPlayer.onSpawnSlideDust = (x, y, z, yaw) => world.spawnSlideDust(x, y, z, yaw);
localPlayer.onSpawnAirJumpPuff = (x, y, z) => world.spawnAirJumpPuff(x, y, z);
localPlayer.onSpawnWaterRipples = (x, z, moving, intensity) => world.spawnWaterRipples(x, z, moving, intensity);
localPlayer.onFootprint = (x, z, yaw, left) => decals.addFootprint(x, z, yaw, left);
localPlayer.onBreakWindowRequest = (windowId) => net.requestBreakWindow(windowId);
// Drones (shared/drones.js): J / K, control remoto, cámara y panel (player/droneControl.js)
const droneControl = new DroneControl({ net, camera, localPlayer, world, hud, audio });
localPlayer.droneControl = droneControl;
world.droneSpotted = droneControl.spotted;
// Diagnóstico de la primera persona (?diag o F9; Mayús+F9 copia): para la captura de un jugador sin manos ni arma
installFpDiag({ renderer, localPlayer, droneControl, getQuality: () => quality?.id });

/** Último golpe de empujar un vehículo de cada jugador (ms): uno por empujón, no por cada aviso. */
const lastShoveAt = new Map();
/** Última caja que saqueaba cada jugador ({ lootId, t }): el gesto al empezar, no con cada objeto. */
const lastCrateBy = new Map();
const CRATE_GESTURE_AGAIN_MS = 4000;
/**
 * Gesto de otro jugador cuando el servidor dice quién fue (puerta, recoger con E, regalo, caja militar, enderezar): su
 * mano en tercera persona (tpInteract.js) y el sonido del gesto si está cerca. El propio ya lo hizo al pulsar E.
 * `target`: lo que toca (punto del mundo), si se sabe: su mano va ahí.
 */
function remoteGesture(playerId, kind, target = null) {
  if (!playerId || playerId === net.selfId) return;
  const entry = net.remotePlayers.get(playerId);
  const avatar = entry?.avatar;
  if (!avatar || !entry.alive) return;
  avatar.playInteract?.(kind, target);
  const p = avatar.root.position;
  const d = camera.position.distanceTo(p);
  if (kind === 'flip') {
    const now = performance.now();
    if (now - (lastShoveAt.get(playerId) ?? 0) < 450) return;
    lastShoveAt.set(playerId, now);
  }
  audio.playInteractCues?.(kind, true, d, p);
}

/** Lo que tocan las manos en primera persona (player/fpInteract.js): un punto del mundo y, en las puertas, empujar o tirar. */
const gestureTarget = { x: 0, y: 0, z: 0, push: true };
/** Punto del mundo de un objeto del suelo a la altura `up` (m) sobre su base, para el gesto de las manos. */
function gestureAt(item, up) {
  gestureTarget.x = item.x;
  gestureTarget.y = item.y + up;
  gestureTarget.z = item.z;
  gestureTarget.push = true;
  return gestureTarget;
}

/**
 * Gesto de las manos (primera persona, fpInteract.js; tercera, tpInteract.js) sin poder romper nunca lo que lo pidió:
 * la petición al servidor ya salió antes. Devuelve lo que dure en primera persona (0 si no se jugó).
 */
function playGesture(kind, target = null) {
  try {
    return localPlayer.playInteractGesture(kind, target);
  } catch (err) {
    console.warn('[manos] gesto', kind, err?.message || err);
    return 0;
  }
}

// Sonidos de los gestos de primera persona, cada uno en su momento de la animación (fpInteract.js)
localPlayer.fpRig.onInteractCue = (name) => audio.playInteractSound(name);

localPlayer.onInteractRequest = () => {
  const currentInteractable = hud.getInteractable();
  if (!currentInteractable || localPlayer.downed) return;
  const lootItem = currentInteractable.kind === 'loot' ? world.lootItemsData.get(currentInteractable.id) : null;
  if (lootItem?.type === 'crate') {
    // Caja militar: abre el panel de saqueo y suelta el ratón para poder hacer clic (las manos levantan la tapa)
    cratePanel.open(lootItem);
    document.exitPointerLock?.();
    playGesture('crate', gestureAt(lootItem, 0.45));
  } else if (currentInteractable.kind === 'loot') {
    net.requestPickup(currentInteractable.id);
    // Regalo: las dos manos lo abren; lo demás, la izquierda baja y lo coge
    if (lootItem) playGesture(lootItem.type === 'gift' ? 'gift' : 'loot', gestureAt(lootItem, lootItem.type === 'gift' ? 0.25 : 0.08));
  } else if (currentInteractable.kind === 'door') {
    net.requestInteractDoor(currentInteractable.id);
    // La izquierda a la manija: empuja o tira según hacia dónde gira la hoja
    const door = world.doorVisuals?.get(currentInteractable.id);
    playGesture('door', door ? doorGrip(door.data, door.curAngle, localPlayer.x, localPlayer.z, gestureTarget) : null);
  } else if (currentInteractable.kind === 'vehicle') {
    localPlayer.interruptEmote(); // subirse corta el baile (el servidor también)
    net.vehicleEnter(currentInteractable.id);
  } else if (currentInteractable.kind === 'terminal') {
    openTestFieldTerminal(currentInteractable.id); // ascensor o consola de un piso de la torre
  } else if (currentInteractable.kind === 'vehicle_flip') {
    localPlayer.interruptEmote(); // empujar el vehículo volcado, también
    startVehicleFlipHold(currentInteractable.id);
    const veh = vehicleView.get(currentInteractable.id);
    playGesture('flip', veh ? gestureAt(veh.root.position, 0.4) : null);
  } else if (currentInteractable.kind === 'fruit') {
    // Uvas de playa: la izquierda baja y coge el racimo (cura en el servidor)
    net.pickFruit(currentInteractable.id);
    playGesture('loot', gestureAt(currentInteractable, 0.1));
  } else if (currentInteractable.kind === 'attraction') {
    // Solo aviso (la cabina aún va por el aire): la tecla no hace nada
    if (currentInteractable.action === 'none') return;
    // Subir o bajar lo decide el servidor: su ATTRACTION_STATE (riders) pega o suelta al jugador de la cabina
    net.requestInteractAttraction({
      attraction: currentInteractable.attraction,
      action: currentInteractable.action,
      cabinIndex: currentInteractable.cabinIndex
    });
    invalidateHudSensors(hudSensorState);
  }
};

// Vehículo volcado: mantener E lo endereza (el servidor cuenta un aviso cada 0,25 s; 1,5 s seguidos)
let vehicleFlipTimer = null;
function startVehicleFlipHold(vehicleId) {
  if (vehicleFlipTimer) return;
  net.vehicleFlip(vehicleId);
  let pushes = 0;
  vehicleFlipTimer = setInterval(() => {
    const it = hud.getInteractable();
    if (!localPlayer.keys.KeyE || !localPlayer.alive || it?.kind !== 'vehicle_flip' || it.id !== vehicleId) {
      clearInterval(vehicleFlipTimer);
      vehicleFlipTimer = null;
      localPlayer.releaseInteractGesture('flip'); // las manos se apartan y vuelve el arma
      return;
    }
    net.vehicleFlip(vehicleId);
    // En tercera persona (sin el gesto de primera, que suena solo) un golpe por empujón (cada dos avisos)
    if (localPlayer.viewMode !== 'first' && ++pushes % 2 === 0) audio.playInteractSound?.('shove');
  }, 250);
}
localPlayer.onCameraModeChanged = (mode) => {
  const labels = {
    cabin_third: 'Vista Avión: Cabina 3ra Persona',
    cabin_first: 'Vista Avión: Asiento 1ra Persona',
    plane_exterior: 'Vista Avión: Exterior Panorámica',
    third: 'Cámara: 3ra Persona Cel-Shaded',
    first: 'Cámara: 1ra Persona Táctica'
  };
  hud.showToast(labels[mode] || 'Vista cambiada', 'video');
};

// Armería: apariencia de armas elegida por el jugador (guardada en el navegador y sincronizada por red)
localPlayer.setWeaponSkins(loadSavedWeaponSkins());
// Lobby principal: menú (modos, paneles, perfil) y el personaje elegido en 3D en el centro
const mainMenu = createMainMenu({ ui, audio });
// novedades.json: se abre sola si hay entradas que el jugador no ha visto; lo visto va también a su cuenta
const newsModal = createNewsModal({ audio, onSeen: (id) => net.sendNewsSeen(id) });
// Salas del servidor: cambiar de sala o abrir una nueva; al entrar a una que ya está en partida, ofrece las demás
const roomsPanel = createRoomsPanel({
  audio,
  room: currentRoom,
  // (despedirse a propósito: si no, el servidor deja el cuerpo esperando medio minuto en la sala que se deja)
  leave: () => net.socket.disconnect(),
  isInMatch: () => localPlayer.active && localPlayer.state !== PLAYER_STATE.LOBBY
});
roomsPanel.checkOnEntry();
// Cuenta: código de recuperación y traer una cuenta a este navegador
const accountPanel = createAccountPanel({ audio, onNewCode: () => net.sendRecoveryNew(), onRecover: (code) => net.sendRecover(code) });
// Modo Equipos: panel de la sala (bandos y opciones) e interfaz en partida (marcador, aliados, revivir)
const teamLobby = createTeamLobby({ root: document.getElementById('tm-root'), net, audio, getSelfId: () => net.selfId });
// Modo Resurgimiento: el mismo panel de bandos con sus opciones (escenario, tamaño, duración, arma inicial, bots)
const resurgenceLobby = createTeamLobby({ root: document.getElementById('rs-root'), net, audio, getSelfId: () => net.selfId, mode: 'resurgence' });
// Modo Carrera de armas: el mismo panel sin bandos (escenario, jugadores, tiempo límite, bots)
const gunGameLobby = createTeamLobby({ root: document.getElementById('gg-root'), net, audio, getSelfId: () => net.selfId, mode: 'gungame' });
// Modo Captura la bandera: el panel de escuadras con sus opciones (escenario, capturas para ganar, duración, bots)
const ctfLobby = createTeamLobby({ root: document.getElementById('ctf-root'), net, audio, getSelfId: () => net.selfId, mode: 'ctf' });
const lobbyChat = createLobbyChat({ root: document.getElementById('lb-chat'), net, getSelfId: () => net.selfId });
const zombieHud = createZombieHud({ getSelfId: () => net.selfId });
const zombieWorld = createZombieWorld({ scene });
/** Material del polvo y las astillas de lo que arroja un jefe al caer (gunFx.js). */
const ZOMBIE_THROW_DUST = Object.freeze({ rock: 'stone', dirt: 'dirt', debris: 'wood' });
// Modo Zombie: piedras, terrones y trozos de casa que arrojan los jefes (world/zombieThrows.js)
const zombieThrows = createZombieThrows(scene, {
  getHands: (id, out) => {
    const root = net.remotePlayers.get(id)?.avatar?.root;
    return !!root?.visible && zombieHandsPosition(root, out);
  },
  onLand: (kind, p) => {
    // Un estallido de polvo y astillas hacia arriba y hacia los lados, y el golpe sordo
    const material = ZOMBIE_THROW_DUST[kind] || 'dirt';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      gunFx.emitImpact({ x: p.x, y: p.y + 0.15, z: p.z }, { x: p.x + Math.cos(a), y: p.y + 1.4, z: p.z + Math.sin(a) }, false, material);
    }
    if (kind === 'debris') gunFx.emitImpact({ x: p.x, y: p.y + 0.2, z: p.z }, { x: p.x, y: p.y + 2, z: p.z }, false, 'stone');
    const d = Math.hypot(p.x - localPlayer.x, p.y - localPlayer.y, p.z - localPlayer.z);
    audio.playVehicleCrash?.(kind === 'debris' ? 14 : 9, d, p);
    if (d < 9 && localPlayer.alive) localPlayer.triggerCameraShake(0.22 * (1 - d / 9) + 0.05, 0.3);
  }
});
// Modo Captura la bandera: las dos banderas y los aros de sus bases
const ctfFlags = createCtfFlags({ scene });
// Modo Zombie: de pie junto a una barrera o un arma de pared sale el aviso, y E la compra (el servidor cobra y decide)
/** @type {{ kind: 'weapon' | 'barrier' | 'box' | 'perk', id: string, def: any } | null} */
let zombieBuyTarget = null;
/** Ventajas que tiene el jugador (ZOMBIE_PERKS): no se compran dos veces. */
let zombiePerks = new Set();
/** Ya se pagó el cartel de revivir para la siguiente oleada (lo dice zombie_state). */
let zombieRevivePaid = false;
/** ¿Hay algún aliado caído (que no sea zombi)? */
function zombieFallenAllies() {
  for (const [id, e] of net.remotePlayers) if (!isZombieId(id) && e.alive === false) return true;
  return false;
}
/** Armas que el jugador ya mejoró en la máquina. */
let zombieUpgraded = new Set();
/** Lo que cuesta y lo que dice el aviso de una compra; `cost` null si no se puede (ventaja que ya se tiene). */
function zombieBuyInfo(t) {
  if (t.kind === 'barrier') return { cost: t.def.cost, text: `Abrir la ${t.def.name}` };
  if (t.kind === 'upgrade') {
    const eq = localPlayer.equipped;
    if (!eq || eq === 'fists' || eq === 'throwable') return { cost: null, text: 'Saca un arma para mejorarla' };
    if (zombieUpgraded.has(eq)) return { cost: null, text: 'Esta arma ya está mejorada' };
    return { cost: ZOMBIE_CONFIG.costs.upgrade, text: `Mejorar ${wallWeaponLabel(eq)} (daño ×${ZOMBIE_CONFIG.upgradeDamageMult})` };
  }
  if (t.kind === 'box') return { cost: ZOMBIE_CONFIG.costs.mysteryBox, text: 'Caja de armas: un arma al azar' };
  if (t.kind === 'revive') {
    if (zombieRevivePaid) return { cost: null, text: 'Pagado: los caídos vuelven en la siguiente oleada' };
    if (!zombieFallenAllies()) return { cost: null, text: 'Revivir aliados: no hay nadie caído' };
    return { cost: ZOMBIE_CONFIG.costs.revive, text: 'Revivir aliados (vuelven en la siguiente oleada)' };
  }
  if (t.kind === 'grenade') {
    if ((localPlayer.throwableCount?.() ?? 0) >= ZOMBIE_CONFIG.grenadeMax) return { cost: null, text: `Ya llevas ${ZOMBIE_CONFIG.grenadeMax} granadas` };
    return { cost: ZOMBIE_CONFIG.costs.grenades, text: `Comprar ${ZOMBIE_CONFIG.grenadePack} granadas` };
  }
  if (t.kind === 'perk') {
    const perk = ZOMBIE_PERKS[t.def.perk];
    if (zombiePerks.has(t.def.perk)) return { cost: null, text: `Ya tienes ${perk.name}` };
    return { cost: zombiePerkCost(t.def.perk, zombieHud.getPlayerCount()), text: `${perk.name} (${perk.desc})` };
  }
  const owned = localPlayer.weapons?.[t.def.weapon]?.unlocked;
  return { cost: owned ? t.def.ammoCost : t.def.cost, text: `${owned ? 'Munición de' : 'Comprar'} ${wallWeaponLabel(t.def.weapon)}` };
}
/** Extremidades que le faltan a cada zombi: id → máscara de ZOMBIE_LIMBS (la manda el servidor). */
const zombieLimbs = new Map();
/** Hueso que se encoge por cada extremidad: de la rodilla o del codo para abajo. */
const ZOMBIE_LIMB_BONES = Object.freeze({ armL: 'LeftForeArm', armR: 'RightForeArm', legL: 'LeftLeg', legR: 'RightLeg' });
/**
 * En cada fotograma, tras animar, los avatares de los zombis: sin machete en la mano (su «arma» es `fists`, que en los
 * jugadores es el machete) y con los huesos de las extremidades perdidas encogidos.
 */
/** Voz de un zombi en su sitio (audio.playZombieVoice): 'groan', 'attack', 'bite', 'hurt' o 'death'. */
function zombieVoice(entry, kind) {
  const p = entry?.avatar?.root?.position;
  if (!p) return;
  audio.playZombieVoice?.(kind, Math.hypot(p.x - localPlayer.x, p.z - localPlayer.z), { x: p.x, y: p.y + 1.5, z: p.z });
}

function updateZombieAvatars() {
  const nowMs = performance.now();
  for (const [id, entry] of net.remotePlayers) {
    if (!String(id).startsWith('zombie_')) continue;
    // Gruñidos sueltos: cada zombi vivo lleva su propio reloj (3 a 9 s) para que no suenen a la vez
    if (entry.hp > 0 && nowMs >= (entry.zombieGroanAt ?? 0)) {
      if (entry.zombieGroanAt) zombieVoice(entry, 'groan');
      entry.zombieGroanAt = nowMs + 3000 + Math.random() * 6000;
    }
    const blade = entry.avatar?.weapons?.fists;
    if (blade) blade.visible = false;
    const mask = zombieLimbs.get(id);
    const root = entry.avatar?.root;
    if (!root) continue;
    // Una bestia de cuatro patas: su modelo con sus clips en vez del soldado (player/zombieBeast.js); sin postura de zombi
    // ni extremidades que encoger
    if (isZombieBeast(entry.avatarInfo?.character)) {
      updateZombieBeast(entry, nowMs, Math.hypot(root.position.x - localPlayer.x, root.position.z - localPlayer.z));
      continue;
    }
    // El jefe de la ronda (`zombie_<ronda>_jefe`) es más grande que los demás
    if (id.endsWith(ZOMBIE_BOSS_SUFFIX)) {
      const round = Number(id.split('_')[1]) || 1;
      root.scale.setScalar(ZOMBIE_BOSSES[(round - 1) % ZOMBIE_BOSSES.length].scale);
    }
    // Andan y golpean como zombis, no con la guardia del machete (player/zombiePose.js). Sin piernas se arrastran con
    // su clip, y el que cae, con el de la muerte
    const legless = (mask & ZOMBIE_LIMBS.legL) && (mask & ZOMBIE_LIMBS.legR);
    const p = root.position;
    if (!legless && entry.alive !== false && (entry.hp ?? 1) > 0 && Math.hypot(p.x - localPlayer.x, p.z - localPlayer.z) < 90) {
      const swipe = entry.zombieAttackAt ? (nowMs - entry.zombieAttackAt) / ZOMBIE_SWIPE_MS : -1;
      // El jefe que arroja algo: la preparación dura lo que tarda en soltarlo (zombie_throw)
      const throwT = entry.zombieThrowAt ? (nowMs - entry.zombieThrowAt) / entry.zombieThrowMs : -1;
      const climb = entry.moveMode === MOVE_MODE.VAULT_CLIMB;
      applyZombiePose(root, { time: nowMs / 1000, seed: (entry.zombieSeed ??= Math.random() * 100), swipe, throwT, climb });
    }
    if (!mask) continue;
    // Los huesos se buscan una vez por avatar (si se rehace, el nuevo no los trae guardados)
    let bones = root.userData.zombieLimbBones;
    if (!bones) {
      bones = {};
      root.traverse((o) => {
        if (!o.isBone) return;
        for (const key of Object.keys(ZOMBIE_LIMB_BONES)) if (o.name === ZOMBIE_LIMB_BONES[key]) bones[key] = o;
      });
      root.userData.zombieLimbBones = bones;
    }
    for (const key of Object.keys(bones)) if (mask & ZOMBIE_LIMBS[key]) bones[key].scale.setScalar(0.001);
  }
}
setInterval(() => {
  if (!zombieHud.isActive()) return;
  const t = localPlayer.alive && inGameView() ? zombieWorld.nearest(localPlayer.x, localPlayer.z) : null;
  zombieBuyTarget = t;
  if (!t) return zombieHud.prompt(null);
  const { cost, text } = zombieBuyInfo(t);
  if (cost === null) return zombieHud.prompt(text);
  zombieHud.prompt(`E · ${text} · ${cost} puntos`, zombieHud.getPoints() < cost);
}, 150);
window.addEventListener('keydown', (e) => {
  if (e.repeat || !zombieHud.isActive() || !zombieBuyTarget || !inGameView() || !localPlayer.alive) return;
  if (mapKey(e.code) !== 'KeyE' || settingsMenu.isOpen() || gameMenu.isOpen()) return;
  const { cost } = zombieBuyInfo(zombieBuyTarget);
  if (cost === null) return;
  if (zombieHud.getPoints() < cost) {
    hud.showToast(`Te faltan ${cost - zombieHud.getPoints()} puntos`);
    return;
  }
  net.zombieBuy(zombieBuyTarget.kind, zombieBuyTarget.id);
});
const teamHud = createTeamHud({ camera, getSelfId: () => net.selfId, localPlayer, net, getPlayers: () => lastSnapshotPlayers, getMap: () => world.mapData, getFlagPosition: (team) => ctfFlags.positionOfFlag(team) });
// Disparo automático del móvil (opcional): ¿la mira pasa por un enemigo vivo a menos de `range` m y sin pared en medio?
// Cuerpo aproximado por tres esferas (piernas, pecho y cabeza) sobre la posición dibujada; sin asignaciones salvo el
// rayo contra los vóxeles, y solo cuando ya hay alguien alineado.
const _afDir = new THREE.Vector3();
const AF_HEIGHTS = [0.55, 1.15, 1.62];
const AF_RADIUS2 = 0.42 * 0.42;
function autoFireTarget(range) {
  if (!currentMap) return false;
  camera.getWorldDirection(_afDir);
  const o = camera.position;
  for (const e of net.remotePlayers.values()) {
    if (!e.alive || !e.avatar || (net.selfTeam && e.team === net.selfTeam)) continue;
    const p = e.avatar.root.position;
    for (const h of AF_HEIGHTS) {
      const vx = p.x - o.x;
      const vy = p.y + h - o.y;
      const vz = p.z - o.z;
      const t = vx * _afDir.x + vy * _afDir.y + vz * _afDir.z;
      if (t <= 0.5 || t > range) continue;
      if (vx * vx + vy * vy + vz * vz - t * t > AF_RADIUS2) continue;
      if (!raycastVoxels(currentMap, o, _afDir, t - 0.3).hit) return true;
      break;
    }
  }
  return false;
}
// Controles táctiles (solo en el móvil): joystick, mirar arrastrando y botones; van a la misma entrada que el teclado
const touchControls = isMobileMode()
  ? createTouchControls({
      player: localPlayer,
      hud,
      world,
      droneControl,
      isBlocked: () =>
        !inGameView() || settingsMenu.isOpen() || gameMenu.isOpen() || cratePanel.isOpen() || backpackPanel.isOpen() || practiceArsenal.isOpen() || testFieldPanel.isOpen(),
      openPause: () => gameMenu.open(),
      openEmotes: () =>
        emoteWheel.openPicker((id) => {
          if (localPlayer.canEmote?.(false)) localPlayer.startEmote(id);
        }),
      canRevive: () => Boolean(teamMatch && teamHud.nearestRevivable()),
      isReplay: () => killcam.active || deathScreen.active,
      requestPickup: (id) => net.requestPickup(id),
      getSelfId: () => net.selfId,
      autoFireTarget,
      sendChat: (text) => net.sendLobbyChat(text)
    })
  : null;
if (touchControls) {
  touchControls.mountSettings(document.querySelector('#settings-menu [data-pane="tactil"]'));
  if (urlParams.has('debug')) window.__touch = touchControls;
}
matchChatToast = (msg) => {
  const team = msg?.scope === 'team';
  if (!msg?.text || !inGameView() || !(team || touchControls)) return;
  hud.showToast(`${team ? '[Equipo] ' : ''}${msg.name || '?'}: ${String(msg.text).slice(0, 80)}`, 'message-square');
};
const lobbyShowcase = createLobbyShowcase({
  container: document.getElementById('lb-showcase'),
  // Ni con la armería, los ajustes o un panel de la sala encima (tapan el escaparate con un desenfoque: el navegador lo
  // recalculaba en cada fotograma del escaparate; quieto, una vez)
  isVisible: () => !ui.lobbyScreen.classList.contains('hidden') && !(window.__loading && document.getElementById('loading-screen')) && !lobbyCoveredByPanel(),
  maxPixelRatio: quality.mobile ? 1 : 1.5
});
const lobbyCovers = [];
/** ¿Hay un panel a pantalla completa sobre la sala (armería, ajustes, equipamiento, sala, equipos, controles)? */
function lobbyCoveredByPanel() {
  if (!lobbyCovers.length) {
    lobbyCovers.push(...document.querySelectorAll('.lb-drawer, .set-menu'));
    const armoryEl = document.getElementById('armory-overlay');
    if (armoryEl) lobbyCovers.push(armoryEl);
    if (lobbyCovers.length < 3) {
      lobbyCovers.length = 0; // aún no están todos creados: se vuelve a mirar
      return false;
    }
  }
  for (const el of lobbyCovers) if (!el.classList.contains('hidden')) return true;
  return false;
}
const loadoutPicker = createLoadoutPicker({
  characterContainer: document.getElementById('character-cards'),
  weaponContainer: document.getElementById('weapon-cards'),
  parachuteContainer: document.getElementById('parachute-cards'),
  onChange(next) {
    loadout = next;
    if (net.selfId) sendLoadout();
    mainMenu.setLoadout(next);
    lobbyShowcase.set({ character: next.character, weapon: next.weapon });
    needCharacter(next.character);
  }
});
loadout = loadoutPicker.get();
/** Equipo elegido + nivel del perfil (el nivel solo se muestra en la sala de los demás). */
function sendLoadout() {
  net.sendLoadout({ ...loadout, level: levelOf(loadStats()).level });
}
mainMenu.setLoadout(loadout);
lobbyShowcase.set({ character: loadout.character, weapon: loadout.weapon, skins: localPlayer.weaponSkins });
lobbyShowcase.start();
// Retratos del selector (ui/loadoutPortraits.js): de uno en uno en los momentos libres de la sala, cada uno en su
// tarjeta en cuanto está. Antes iban los tres lotes (20 personajes, paracaídas y armas) en un solo fotograma, con la
// compilación y la codificación PNG síncronas: la sala se congelaba al aparecer y al cambiar algo en la armería.
const portraitUrls = { character: new Map(), weapon: new Map(), parachute: new Map() };
const portraitSetters = {
  character: [(m) => loadoutPicker.setCharacterImages(m), (m) => mainMenu.setCharacterImages(m)],
  weapon: [(m) => loadoutPicker.setWeaponImages(m), (m) => mainMenu.setWeaponImages(m)],
  parachute: [(m) => loadoutPicker.setParachuteImages(m), (m) => mainMenu.setParachuteImages(m)]
};
/** Pone un retrato en su tarjeta y en el resumen, y suelta la imagen anterior del mismo id. */
function setPortrait(kind, id, url) {
  const map = portraitUrls[kind];
  const prev = map.get(id);
  map.set(id, url);
  portraitSetters[kind][0](new Map([[id, url]]));
  portraitSetters[kind][1](map);
  if (prev && prev !== url && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
}
/** Cola de retratos: un solo renderizador a la vez; si llegan dos peticiones de armas seguidas, solo cuenta la última. */
let portraitQueue = Promise.resolve();
let weaponPortraitToken = 0;
const queuePortraits = (job, what) => {
  portraitQueue = portraitQueue.then(job).catch((err) => console.warn(`[sala] no se pudieron dibujar ${what} del selector:`, err?.message || err));
};
/** Retratos de las armas iniciales con la apariencia de la armería (se rehacen al cambiarla). */
function refreshWeaponPortraits() {
  const token = ++weaponPortraitToken;
  queuePortraits(() => {
    if (token !== weaponPortraitToken) return null;
    const skins = localPlayer.weaponSkins || {};
    return renderWeaponPortraits(STARTING_WEAPON_OPTIONS.map((o) => ({ id: o.id, skin: skins[o.id] })), (id, url) => setPortrait('weapon', id, url));
  }, 'las armas');
}
// Los modelos ya están precargados: retratos una sola vez, después del primer cuadro de la sala
// Los personajes ya cargados, con la sala; el resto se baja, se dibuja y se suelta la primera vez que se abre el equipamiento
const characterIds = CHARACTER_OPTIONS.map((o) => o.id).filter((id) => id !== 'auto');
let portraitsWanted = false; // el equipamiento ya se abrió: hacen falta todos
const queueCharacterPortraits = (ids) => queuePortraits(
  () => renderCharacterPortraits(ids, (id, url) => setPortrait('character', id, url), {
    load: ensureSoldierCharacter,
    // Empezó la partida: lo que falte, al volver a la sala (backToLobbyWork)
    cancelled: () => localPlayer.active,
    release(id) {
      const used = id === loadout.character || lobbyCharacters.has(id) || avatarWarmSpecList.some(([c]) => c === id)
        || localPlayer.active || [...net.remotePlayers.values()].some((e) => e.avatarInfo.character === id);
      if (!used) releaseSoldierCharacter(id);
    }
  }),
  'los personajes'
);
function queueMissingPortraits() {
  if (!portraitsWanted) return;
  const rest = characterIds.filter((id) => !portraitUrls.character.has(id));
  if (rest.length) queueCharacterPortraits(rest);
}
{
  const drawer = document.getElementById('lb-drawer-loadout');
  const open = () => {
    portraitsWanted = true;
    queueMissingPortraits();
  };
  if (!drawer) requestAnimationFrame(open);
  else {
    const watch = new MutationObserver(() => {
      if (drawer.classList.contains('hidden')) return;
      watch.disconnect();
      open();
    });
    watch.observe(drawer, { attributes: true, attributeFilter: ['class'] });
  }
}
requestAnimationFrame(() => {
  queueCharacterPortraits(characterIds.filter(isSoldierCharacterReady));
  refreshWeaponPortraits();
  queuePortraits(() => renderParachutePortraits(PARACHUTE_OPTIONS.map((o) => o.id).filter((id) => id !== 'auto'), (id, url) => setPortrait('parachute', id, url)), 'los paracaídas');
});
const armory = createArmory({
  onChange(skins) {
    localPlayer.setWeaponSkins(skins);
    net.sendWeaponSkins(skins);
    refreshWeaponPortraits();
    lobbyShowcase.set({ skins: { ...skins } });
  }
});

lobby.bindControls({
  audio,
  net,
  armory,
  onPlayAgain: () => {
    playAgainPending = true;
  },
  onLeaveToLobby: () => {
    net.forfeit(); // si ya nadie mira la pantalla final, la sala vuelve sin esperar al anfitrión
    ui.gameoverScreen.classList.add('hidden');
    leaveMatchToLobby({ ended: true });
  },
  onNickname: (nickname) => {
    myNickname = nickname;
    saveNickname(nickname);
  }
});
// Se entra a la sala al abrir el juego (con el apodo de la última vez); el apodo se cambia en el perfil
lobby.autoJoin(loadNickname());

let minimapAccum = 0;
// Primera persona: rig de las armas del suelo más cercanas (dos como mucho, a menos de FP_PREWARM_RADIUS m) construido de
// fondo antes de recogerlas (viewmodel.prewarmPack): al recoger una (el servidor la equipa sola si se lleva el machete)
// sale ya, sin mano vacía. Cuatro veces por segundo; sin asignaciones (forEach con la función de módulo)
const FP_PREWARM_RADIUS = 12;
const fpPrewarm = { accum: 0, x: 0, z: 0, a: null, ad: Infinity, b: null, bd: Infinity };
function fpPrewarmVisit(item) {
  const s = fpPrewarm;
  if (localPlayer.weapons?.[item.type]?.unlocked || !localPlayer.fpRig.packKeyOf(item.type)) return;
  const d = (item.x - s.x) * (item.x - s.x) + (item.z - s.z) * (item.z - s.z);
  if (d > FP_PREWARM_RADIUS * FP_PREWARM_RADIUS) return;
  if (d < s.ad) {
    s.b = s.a;
    s.bd = s.ad;
    s.a = item.type;
    s.ad = d;
  } else if (d < s.bd && item.type !== s.a) {
    s.b = item.type;
    s.bd = d;
  }
}

// Ambiente de partida (bosque, río, motor del avión) y explosiones de los cañones del AC-130
const AIRBORNE_STATES = new Set([PLAYER_STATE.SKYDIVING, PLAYER_STATE.PARACHUTING]);
const ambienceState = { inGame: false, riverProximity: 0, planeDistance: 1e9, inPlane: false, altitude: 0, swimming: false };
let ambienceAccum = 0;
let cannonClock = 0;

// Sonido de los vehículos: motores (tono por velocidad y acelerador), derrapes, choques y el pedaleo de la bici
const vehAudioState = new Map();
const _heliAudio = {};
function updateVehicleAudio(dt, inGame) {
  if (!inGame) {
    vehAudioState.clear();
    audio.pruneVehicleEngines?.(0);
    return;
  }
  const cam = camera.position;
  vehicleView.forEach((e) => {
    const mine = e.id === localPlayer.vehicleId && localPlayer.vehiclePred;
    const row = vehicleView.latest(e.id);
    if (!row || row.flags & 4) return;
    const s = mine ? localPlayer.vehiclePred : row;
    const pos = e.root.position;
    const dist = Math.hypot(pos.x - cam.x, pos.y - cam.y, pos.z - cam.z);
    if (dist > 120) return;
    let st = vehAudioState.get(e.id);
    if (!st) vehAudioState.set(e.id, (st = { speed: s.speed, skidCd: 0, pedal: 0 }));
    const speed = s.speed || 0;
    const engine = mine ? s.engine : Boolean(row.flags & 1);
    if (VEHICLE_TYPES[e.type]?.flight) {
      // Rotor: el sonido sigue al régimen; cerca del suelo levanta polvo (u ondas en el agua)
      const rotor = mine ? s.rotor || 0 : (vehicleView.sample(e.id, net.serverClock.renderTime(performance.now()), _heliAudio)?.rotor ?? 0);
      if (rotor > 0.02) audio.updateVehicleEngine?.(e.id, 'helicopter', speed, rotor, pos, dt);
      st.dust = (st.dust || 0) - dt;
      if (rotor > 0.6 && st.dust <= 0 && currentMap) {
        st.dust = 0.12;
        const gy = currentMap.getGroundHeightAt(pos.x, pos.z, pos.y + 0.5);
        if (pos.y - gy < 9) {
          const a = Math.random() * Math.PI * 2;
          const r = 2 + Math.random() * 2.5;
          const dx = pos.x + Math.cos(a) * r;
          const dz = pos.z + Math.sin(a) * r;
          if (currentMap.isInWater?.(dx, gy + 0.2, dz)) world.spawnWaterRipples(dx, dz, true, 1.2);
          else world.spawnSlideDust(dx, gy, dz, a);
        }
      }
      // Alarma de daño (por debajo del 30 %) para quien va dentro
      if (e.id === localPlayer.vehicleId && row.hp < 360) {
        st.alarm = (st.alarm || 0) - dt;
        if (st.alarm <= 0) {
          st.alarm = 0.8;
          audio.playLockTone?.('seek');
        }
      }
    } else if (e.type === 'bicycle') {
      st.pedal += (dt * Math.abs(speed)) / 2.2; // una vuelta de biela cada ~2,2 m
      if (st.pedal >= 1) {
        st.pedal %= 1;
        audio.playPedal?.(dist, pos);
      }
    } else if (engine) {
      const keys = localPlayer.keys;
      const load = mine
        ? (keys.KeyW || keys.KeyS || keys.ArrowUp || keys.ArrowDown ? 1 : 0.15) * ((s.boostT || 0) > 0 ? 1.3 : 1)
        : Math.abs(speed) - Math.abs(st.speed) > 0.15 ? 1 : 0.3;
      audio.updateVehicleEngine?.(e.id, e.type, speed, Math.min(1, load), pos, dt);
    }
    // Derrape: la velocidad lateral (la que no va en el sentido del vehículo) chirría
    const slip = Math.sqrt(Math.max(0, (s.vx || 0) ** 2 + (s.vz || 0) ** 2 - speed * speed));
    st.skidCd -= dt;
    if (slip > 3 && st.skidCd <= 0 && (mine ? s.onGround : row.flags & 8)) {
      st.skidCd = 0.3;
      audio.playSkid?.(slip / 8, dist, pos);
    }
    // Choque: una caída brusca de velocidad
    const drop = Math.abs(st.speed) - Math.abs(speed);
    if (drop > 5) audio.playVehicleCrash?.(drop, dist, pos);
    st.speed = speed;
  });
  audio.pruneVehicleEngines?.();
}

/** Siguiente latido con poca vida (performance.now), 0 = sin latido */
let nextHeartbeatAt = 0;
function updateGameAudio(dt) {
  const inGame = localPlayer.active && localPlayer.state !== PLAYER_STATE.LOBBY;
  updateVehicleAudio(dt, inGame);
  // Eco del disparo propio: sala larga en interiores, seco en campo abierto (camera.js measureEnclosure)
  audio.setEnclosure?.(inGame ? localPlayer.enclosure || 0 : 0);
  // Poca vida: latido, más rápido y fuerte cuanto menos queda (gameFeel.js; la viñeta la pone ui/hud.js)
  const lowHp = inGame && localPlayer.alive && !localPlayer.downed ? lowHealthAmount(localPlayer.hp, localPlayer.maxHp || 100) : 0;
  if (lowHp <= 0) nextHeartbeatAt = 0;
  else if (performance.now() >= nextHeartbeatAt) {
    audio.playHeartbeat?.(lowHp);
    nextHeartbeatAt = performance.now() + 60000 / heartbeatBpm(lowHp);
  }
  christmasMusic.update(inGame, world.mapData?.christmasTree);
  // Cañonazos: mientras el avión dispara, un impacto cada ~0,6 s en su punto de mira
  if (inGame && world.aircraftFiring && planeState?.active !== false) {
    cannonClock -= dt;
    if (cannonClock <= 0) {
      cannonClock = 0.45 + Math.random() * 0.35;
      const a = world.aircraftAim;
      const d = Math.hypot(a.x - camera.position.x, a.y - camera.position.y, a.z - camera.position.z);
      audio.playExplosion?.(d, a);
    }
  } else cannonClock = 0.2;

  ambienceAccum += dt;
  if (ambienceAccum < 0.1) return;
  ambienceAccum = 0;
  const s = ambienceState;
  s.inGame = inGame;
  s.inPlane = localPlayer.state === PLAYER_STATE.PLANE;
  s.swimming = Boolean(localPlayer.isSwimming);
  s.altitude = AIRBORNE_STATES.has(localPlayer.state) ? Math.max(0, localPlayer.y - 20) : 0;
  // Viento: fuerte en caída libre, suave con el paracaídas abierto
  s.wind =
    localPlayer.state === PLAYER_STATE.SKYDIVING
      ? Math.min(1, 0.55 + Math.abs(localPlayer.currentDescentSpeed || 0) / 60)
      : localPlayer.state === PLAYER_STATE.PARACHUTING
      ? 0.28
      : 0;
  s.fireProximity = inGame ? explosivesFx.fireProximity(localPlayer.x, localPlayer.z) : 0;
  if (currentMap?.getRiverEdgeCz) {
    // Gran Malecón: distancia a la orilla del Magdalena (marco del corredor), no al canal del río Quindío del Cocora
    const ccx = (localPlayer.x + localPlayer.z) * Math.SQRT1_2;
    const ccz = (localPlayer.z - localPlayer.x) * Math.SQRT1_2;
    const fromShore = Math.max(0, ccz - currentMap.getRiverEdgeCz(ccx));
    s.riverProximity = Math.max(0, Math.min(1, 1 - fromShore / 45));
  } else {
    const wp = getWaterProfileAt(localPlayer.x, localPlayer.z);
    // El campo de pruebas (mapa plano) no tiene río
    s.riverProximity = wp.active && currentMap?.kind !== 'flat' ? Math.max(0, Math.min(1, 1 - wp.distFromEdge / 45)) : 0;
  }
  s.planeDistance = Math.min(
    planeState && planeState.active !== false && world.planeSmoothPos ? camera.position.distanceTo(world.planeSmoothPos) : 1e9,
    victoryCinematic.aircraftDistanceTo(camera.position),
    airdropFx.nearestPlaneDistance(camera.position) // el C-130 de suministros también suena al pasar
  );
  audio.updateAmbience?.(s);
}

// Ping del HUD, al lado de los FPS y con sus mismos colores
const pingMeter = createPingMeter({
  send: (reply) => net.askAlive(reply),
  onUpdate(ms, level) {
    const el = ui.pingMs;
    if (!el) return;
    el.textContent = ms === null ? '--' : `${ms} ms`;
    el.className = `fps-${level}`;
  },
  onSample: (ms) => wasmReport?.ping(ms)
});
// Contador de FPS del HUD (se actualiza dos veces por segundo; el DOM no se toca por fotograma)
const fpsMeter = createFpsMeter({
  onUpdate(fps, level, worstMs) {
    if (wasmReport) {
      wasmReport.fps(fps); // la ventana que acaba de pasar, antes de mirar cómo se está ahora
      syncReportPlaying();
    }
    // Con el informe, el ping se mide aunque el contador esté oculto
    if ((getSettings().showFps || wasmReport) && inGameView()) pingMeter.tick();
    const el = ui.fpsCount;
    if (!el) return;
    el.textContent = String(fps);
    el.className = `fps-${level}`;
    el.parentElement.title = `Fotogramas por segundo · peor fotograma: ${worstMs} ms`;
  }
});

// Medición (?perf) y gobernador de fotograma entre los límites del preset de calidad
const perfOverlay = createPerfOverlay({
  renderer,
  world,
  net,
  getState: () => ({
    quality: quality.id,
    cap: activeFpsCap(),
    level: boot.mobileTier ? `medido ${boot.mobileTier.ms} ms` : '',
    governor: governor ? `gpu ${governor.level.gpu}/${gpuLevelCount(governorLimits)} cpu ${governor.level.cpu}/${PERF_RELIEF_MAX} objetivo ${Math.round(governor.targetMs)} ms` : 'apagado',
    scene: upscaler && upscaler.target.width > 1 ? `${upscaler.target.width}×${upscaler.target.height}` : 'lienzo',
    state: localPlayer.state
  }),
  getSystems: () => [
    [upscaler, 'render', 'dibujo'],
    [scene, 'updateMatrixWorld', 'matrices*'], // (* dentro de dibujo)
    [localPlayer, 'renderViewmodel', 'arma'],
    [localPlayer, 'update', 'jugador'],
    [net, 'updateInterpolation', 'soldados'],
    [vehicleView, 'update', 'vehículos'],
    [world, 'update', 'mundo'],
    [world, 'updateRenderBudget', 'recortes'],
    [explosivesFx, 'update', 'explosivos'],
    [hud, 'update', 'hud'],
    [minimap, 'draw', 'mapa'],
    [teamHud, 'update', 'equipo'],
    [net, 'syncSnapshotPlayers', 'red'],
    [touchControls, 'update', 'táctil']
  ]
});
// Con el reescalado mueve la escala interna (no redimensiona el canvas); ?resfija o ?escala la fijan
const fixedResolution = new URLSearchParams(window.location.search).has('resfija') || scaleOverride !== null;
// Límites de la escala interna (o del pixelRatio sin reescalado) del preset acotado al presupuesto de píxeles de la
// ventana (fitToScreen). El máximo puede quedar por debajo del mínimo nominal en pantallas DPR 1
const limitsOf = (preset, q = fitToScreen(preset)) => {
  const max = upscaler ? q.renderScaleMax : Math.min(window.devicePixelRatio || 1, q.maxPixelRatio);
  const min = Math.min(upscaler ? q.renderScaleMin : q.minPixelRatio, max);
  return { min, max, detailLevels: DETAIL_LEVELS };
};
let governorLimits = limitsOf(quality);
/**
 * Gobernador de fotograma (core/frameGovernor.js): sustituye a la resolución y al detalle dinámicos (solo tenían
 * palancas de GPU) y al alivio del vigilante. Con la p75 del fotograma y su tiempo de CPU decide si falta CPU o GPU y
 * baja la palanca que sirve: GPU = escala interna y detalle (MSAA, pasto, sombras lejanas de soldados); CPU =
 * core/perfRelief.js. Nada de eso recompila shaders. ?resfija o «Ajuste automático del rendimiento» apagado lo quitan.
 * @param {(typeof QUALITY_PRESETS)[keyof typeof QUALITY_PRESETS]} preset
 */
const makeGovernor = (preset) => {
  governorLimits = limitsOf(preset);
  return fixedResolution || !getSettings().autoPerf
    ? null
    : createFrameGovernor({
      gpuMax: gpuLevelCount(governorLimits),
      cpuMax: PERF_RELIEF_MAX,
      capFps: activeFpsCap(),
      // Teléfono: el calor baja y sube el reloj de la GPU sin aviso; las pruebas de subir, más espaciadas, no oscilan
      // y se empieza donde quedó la última vez (o según la gama de su GPU)
      ...(preset.mobile ? { probeEveryMs: 15000, cooldownMs: 4000, startGpu: readStartGpuLevel(resolutionSteps()), urgentSteps: 3 } : {})
    });
};
/** Escalones de resolución que tiene el gobernador (los demás son de detalle). */
const resolutionSteps = () => gpuLevelCount(governorLimits) - (DETAIL_LEVELS.length - 1);
/** Tope de FPS en uso: el elegido en Ajustes o, en un teléfono sin elegirlo, el de su nivel (30; 60 en el alto). */
const activeFpsCap = () => {
  const st = getSettings();
  return quality.mobile && st.fpsCapAuto ? quality.fpsCap : st.fpsCap;
};
let governor = makeGovernor(quality);
let lastFrameAt = null;
let shadowEvery = Math.max(1, quality.shadowEvery || 1);
let shadowFrame = 0;
/** Metros que avanzó la cámara dentro del avión o de un vehículo desde el último mapa de sombras, y dónde estaba. */
let shadowCarried = 0;
const shadowCamAt = [NaN, 0, 0];
renderer.shadowMap.autoUpdate = shadowEvery <= 1;
// Tope de FPS elegido en Ajustes (0 = sin tope) y tiempo acumulado de los fotogramas de requestAnimationFrame saltados
let fpsCapMs = 0;
/** Teléfonos: avisa si no llega al 90 % de su tope; escritorio, a 28 FPS. */
const makePerfGuard = () => (urlParams.has('resfija') ? null : createPerfGuard(quality.mobile ? { minFps: 0.9 * (activeFpsCap() || 30), windowMs: 3000, graceMs: 6000 } : {}));
// Hora límite del tope (core/framePacer.js): la media sale en el tope con cualquier frecuencia de pantalla
const framePacer = createFramePacer({ even: () => Boolean(quality.mobile) && getSettings().screenSync });
const cappedClock = createCappedClock(framePacer, MAX_SIM_FRAME_DT);
// Vigilante de FPS: si en partida no llega ni con todas las palancas del gobernador bajadas, con calidad automática el
// próximo arranque usa un escalón menos (ahí sí, sin sombras si hace falta: al arrancar no congela)
let perfGuard = makePerfGuard();
// Pasto con los bordes suavizados (nivel alto): es parte de su shader, así que el MSAA que necesita no se quita en caliente
const grassCoverage = Boolean(quality.foliageCoverage);
const samplesWithCoverage = (n) => (grassCoverage ? Math.max(2, n) : n);
let perfDegraded = false;
let perfReliefLevel = 0;
/**
 * Escalón de alivio de rendimiento (core/perfRelief.js). Nunca toca renderer.shadowMap.enabled, sunLight.castShadow,
 * el número de luces ni los materiales: nada que cambie la clave de programa de three (recompilar congelaba 0.5-3 s).
 * @param {number} level
 */
function applyPerfRelief(level) {
  const s = reliefSettings(level, quality);
  perfReliefLevel = s.level;
  shadowEvery = s.shadowEvery;
  shadowFrame = 0;
  renderer.shadowMap.autoUpdate = shadowEvery <= 1;
  renderer.shadowMap.needsUpdate = true;
  world.applyPerfRelief(s);
}
/** Aplica los escalones del gobernador (sin él, la calidad completa): escala interna, detalle y alivio de CPU. */
function applyGovernorLevels() {
  const { scale, detail } = gpuLeversFor(governor ? governor.level.gpu : 0, governorLimits);
  if (!fixedResolution) {
    if (upscaler) upscaler.setScale(scale);
    else renderer.setPixelRatio(scale);
  }
  world.setDetailScale(detail);
  upscaler?.setSamples(samplesWithCoverage(msaaSamplesFor(detail, quality.msaaSamples ?? 0)));
  // Último escalón de GPU: sin postproceso (brillo, color y viñeta); la nitidez la sigue dando el reescalado
  const bypass = Boolean(postFx) && detail <= DETAIL_LEVELS[DETAIL_LEVELS.length - 1];
  if (bypass !== postFxBypassed) {
    postFxBypassed = bypass;
    upscaler?.setPostFx(bypass ? null : postFx, Boolean(postFx));
  }
  const cpu = governor ? governor.level.cpu : 0;
  if (cpu !== perfReliefLevel) applyPerfRelief(cpu);
}
// Ajustes: tope de FPS y gobernador encendido o apagado (al momento)
onSettingsChange((st) => {
  const cap = activeFpsCap();
  fpsCapMs = cap > 0 ? 1000 / cap : 0;
  governor?.setCap(cap);
  if (Boolean(governor) !== (st.autoPerf && !fixedResolution)) {
    governor = makeGovernor(quality);
    applyGovernorLevels();
  }
});
if (quality.mobile) applyPerfRelief(0); // distancias del botín y del detalle de animación de su nivel
if (governor?.level.gpu) applyGovernorLevels(); // teléfono: empieza en su escalón, no al máximo
// Ventana redimensionada o pasada a otro monitor: límites nuevos con el presupuesto de píxeles (y escala dentro de ellos)
/** Lienzo y escala interna del preset para la ventana actual (core/quality.js: liveCanvasSettings). */
const canvasFor = (preset) => liveCanvasSettings(preset, window.innerWidth, window.innerHeight, window.devicePixelRatio || 1, Boolean(upscaler));
onViewportResized = () => {
  const c = canvasFor(quality);
  // Con reescalado el lienzo sigue al preset y al monitor (DPR) aunque la escala interna esté fijada (?resfija, ?escala)
  if (upscaler) renderer.setPixelRatio(c.pixelRatio);
  if (fixedResolution) return;
  // Límites nuevos con los mismos escalones del gobernador (no se pierde lo que ya bajó o subió)
  governorLimits = limitsOf(quality);
  applyGovernorLevels();
};

/**
 * Cambia la calidad gráfica en caliente (Ajustes): sombras y su cadencia, resolución interna y sus límites, MSAA,
 * pasto cercano y luces. Lo que se decide al generar el mapa (densidad de vegetación, decoración pequeña) se aplica
 * en el próximo mapa. El antialias del canvas no se puede cambiar sin recrear el contexto (lo cubre el MSAA).
 * @param {(typeof QUALITY_PRESETS)[keyof typeof QUALITY_PRESETS]} preset
 */
function applyQualityLive(preset) {
  quality = preset;
  applyPostFx();
  renderer.shadowMap.enabled = (preset.shadowMapSize ?? 2048) > 0;
  shadowEvery = Math.max(1, preset.shadowEvery || 1);
  shadowFrame = 0;
  renderer.shadowMap.autoUpdate = shadowEvery <= 1;
  renderer.shadowMap.needsUpdate = true;
  world.applyQualityPreset(preset);
  applyAnisotropyCap(renderer, preset);
  localPlayer.fpRig.setLowDetail(Boolean(preset.lowDetail));
  // Solo se quitan luces (añadir obligaría a crear luces nuevas; al recargar se recupera el número completo)
  world.applyPointLightBudget(preset.pointLights ?? 6);
  const c = canvasFor(preset);
  if (upscaler) {
    upscaler.setSamples(samplesWithCoverage(preset.msaaSamples ?? 0));
    // El lienzo (arma en primera persona y salida del reescalado) con el pixelRatio del preset nuevo: si no, una partida
    // que arrancó en mínima (0.85) se quedaba con el arma borrosa al subir de calidad en Ajustes
    renderer.setPixelRatio(c.pixelRatio);
    if (!fixedResolution) upscaler.setScale(c.renderScale);
  } else if (!fixedResolution) {
    renderer.setPixelRatio(c.pixelRatio);
  }
  governor = makeGovernor(preset);
  perfReliefLevel = -1; // las distancias del preset nuevo se aplican aunque el escalón de CPU sea el mismo
  perfGuard = makePerfGuard();
  fpsCapMs = activeFpsCap() > 0 ? 1000 / activeFpsCap() : 0;
  perfDegraded = false;
  applyGovernorLevels();
  lastFrameAt = null; // el fotograma del cambio (recompilación de shaders) no cuenta
}

/** Punto desde el que se ve la atmósfera (tormenta, humo del helicóptero); reutilizado entre fotogramas. */
const _atmosphereViewer = { active: false, state: PLAYER_STATE.GROUND, x: 0, y: 0, z: 0 };
/**
 * Vivo, el propio jugador. Muerto y espectando, el jugador que se sigue (o la cámara libre): antes la tormenta se
 * miraba desde el cuerpo muerto, así que se veía todo como fuera de la zona aunque el espectado estuviera dentro.
 */
function atmosphereViewer() {
  if (localPlayer.alive || !localPlayer.active) return localPlayer;
  const pos = localPlayer.spectatedTarget?.()?.position || camera.position;
  _atmosphereViewer.active = true;
  _atmosphereViewer.x = pos.x;
  _atmosphereViewer.y = pos.y;
  _atmosphereViewer.z = pos.z;
  return _atmosphereViewer;
}

const _renderViewer = { x: 0, y: 0, z: 0 };

/** Plano cercano de la cámara según la altura y la vista (core/nearPlane.js): desde lo alto nada parpadea a lo lejos. */
function updateNearPlane() {
  const p = camera.position;
  // (en el barco hay pisos bajo la cubierta: el suelo que se tiene debajo, no el terreno)
  const ground = currentMap?.multiLevel ? currentMap.getFloorBelowY(p.x, p.y, p.z) : currentMap?.getTerrainHeightAt?.(p.x, p.z);
  if (ground === undefined) return;
  const st = localPlayer.state;
  const third = localPlayer.viewMode === 'third';
  let view = third ? 'third' : 'first';
  if (planeIntro.active) view = planeIntro.nearView;
  else if (victoryCinematic.active) view = 'open';
  else if (killcam.active || droneControl.viewOnDrone() || !localPlayer.alive) view = 'first';
  else if (st === PLAYER_STATE.PLANE) view = localPlayer.planeViewMode === 'plane_exterior' ? 'open' : 'cabin';
  else if (st === PLAYER_STATE.VEHICLE) view = third ? 'open' : 'cabin';
  else if (third && (st === PLAYER_STATE.SKYDIVING || st === PLAYER_STATE.PARACHUTING)) view = 'open';
  const subject = st === PLAYER_STATE.PLANE || !third ? Infinity : Math.hypot(p.x - localPlayer.x, p.y - localPlayer.y - 1.2, p.z - localPlayer.z);
  applyNearPlane(camera, nearPlaneFor(p.y - ground, view, subject, camera.fov, camera.aspect));
}

/** @param {boolean} [draw] false: solo la lógica (la sala tapa el mundo entero), salvo que quede algo por subir a la GPU */
function renderFrame(dt, elapsed, simDt = dt, draw = true) {
  fpsMeter.tick(performance.now());

  world.update(dt, elapsed, planeState, stormState, localPlayer, atmosphereViewer());
  if (testFieldMatch) showcase.update(dt);
  localPlayer.update(dt, currentMap, planeState, world, net.getRemoteEntityList(), simDt);
  // Filtro subacuático en cámara (tinte azul-verdoso turbio del Río Magdalena cuando camera.position.y < waterLevel)
  const activeWaterY = currentMap?.waterLevel ?? WATER_LEVEL;
  const isCamUnderwater =
    Boolean(currentMap) &&
    camera.position.y < activeWaterY &&
    (currentMap.isInWater?.(camera.position.x, activeWaterY - 0.1, camera.position.z) || localPlayer.isSwimming);
  world.isUnderwater = Boolean(isCamUnderwater);
  let uwOverlay = document.getElementById('underwater-tint');
  if (isCamUnderwater && !uwOverlay) {
    uwOverlay = document.createElement('div');
    uwOverlay.id = 'underwater-tint';
    uwOverlay.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:12;background:radial-gradient(circle at 50% 45%, rgba(72,76,48,0.42), rgba(34,42,26,0.68));transition:opacity 0.18s ease;';
    document.body.appendChild(uwOverlay);
  }
  if (uwOverlay) {
    uwOverlay.style.opacity = isCamUnderwater ? '1' : '0';
  }

  // Gran Malecón del Río: heredar movimiento exacto de la cabina de la Luna del Río o del Carrusel Veneciano
  if (localPlayer.ridingAttraction && (!localPlayer.alive || localPlayer.state !== PLAYER_STATE.GROUND)) localPlayer.ridingAttraction = null;
  if (isMaleconMapId(currentMap?.mapId) && localPlayer.alive && localPlayer.state === PLAYER_STATE.GROUND && currentMap.attractions) {
    const { ferris, carousel } = currentMap.attractions;
    const attrClock = world.maleconState?.attractionClockSec || 0;
    if (ferris) updateFerrisGestures(attrClock);
    if (localPlayer.ridingAttraction?.type === 'ferris' && ferris) {
      const ride = localPlayer.ridingAttraction;
      const entering = ride.phase !== 'in';
      const pose = ferrisRiderWorld(ferris, ride, attrClock);
      ride.clock = attrClock; // para pasar la posición del servidor al marco de la cabina (shared/physics/reconcile.js)
      if (entering) {
        const inside = ride.phase === 'in';
        localPlayer.vx = inside || pose.done ? 0 : (pose.x - localPlayer.x) / Math.max(dt, 1e-3);
        localPlayer.vz = inside || pose.done ? 0 : (pose.z - localPlayer.z) / Math.max(dt, 1e-3);
        const face = ferrisFacingYaw(ferris, ride, attrClock);
        if (face !== null) localPlayer.yaw += Math.atan2(Math.sin(face - localPlayer.yaw), Math.cos(face - localPlayer.yaw)) * Math.min(1, dt * 7);
      }
      localPlayer.x = pose.x;
      localPlayer.y = pose.y;
      localPlayer.z = pose.z;
      localPlayer.vy = 0;
      localPlayer.onGround = true;
      // Dibujar justo donde va la cabina: sin la corrección de la reconciliación (el reloj del servidor difiere unos
      // milisegundos) ni la interpolación entre pasos, que lo hacían temblar unos centímetros dentro de la cabina
      localPlayer.reconcileOffsetX = localPlayer.reconcileOffsetY = localPlayer.reconcileOffsetZ = 0;
      localPlayer._simPrevX = pose.x;
      localPlayer._simPrevY = pose.y;
      localPlayer._simPrevZ = pose.z;
    } else if (carousel) {
      const distCar = Math.hypot(localPlayer.x - carousel.centerWorld[0], localPlayer.z - carousel.centerWorld[2]);
      const onCarouselDeck = distCar <= carousel.radius && Math.abs(localPlayer.y - carousel.deckY) < 0.85;
      if (onCarouselDeck || localPlayer.ridingAttraction?.type === 'carousel') {
        const next = stepCarouselRider(carousel, localPlayer.x, localPlayer.z, dt);
        localPlayer.x = next.x;
        localPlayer.z = next.z;
        localPlayer.yaw = (localPlayer.yaw || 0) + next.dYaw;
        if (localPlayer.ridingAttraction?.type === 'carousel') {
          localPlayer.y = carousel.deckY + 0.04;
          localPlayer.vy = 0;
          localPlayer.onGround = true;
        }
      }
    }
  }
  localPlayer.updateGrenadeCook();
  droneControl.update(dt);
  touchControls?.update();
  camera.getWorldDirection(audioLookDir);
  audio.updateListener(
    camera.position.x,
    camera.position.y,
    camera.position.z,
    Math.atan2(audioLookDir.x, audioLookDir.z)
  );
  damageIndicator.update(localPlayer.x, localPlayer.z, audioLookDir.x, audioLookDir.z, performance.now());
  net.sendPlayerState(localPlayer);
  // Los vehículos antes que los jugadores remotos: los conductores agarran el volante o el manubrio de este fotograma
  vehicleView.update(dt, net.serverClock.renderTime(performance.now()));
  net.updateInterpolation(dt, world, planeState, currentMap, camera);
  if (zombieHud.isActive()) {
    updateZombieAvatars(); // tras animar: los clips devuelven la escala de los huesos
    zombieThrows.update(performance.now(), dt); // después: va en las manos del jefe ya puesto en su postura
  }
  remoteFootprints.update(net.remotePlayers, camera.position, currentMap);
  recordReplayFrame();
  // Repetición al morir: tapa la cámara del espectador; los jugadores de verdad no se ven (están donde están ahora;
  // los de la repetición son sus dobles)
  if (killcam.active) {
    if (localPlayer.avatar?.root) localPlayer.avatar.root.visible = false;
    for (const { avatar } of net.remotePlayers.values()) if (avatar?.root) avatar.root.visible = false;
    killcam.update(dt);
  } else if (planeIntro.active) {
    planeIntro.update(dt, { planeState, localPlayer, world });
  } else if (victoryCinematic.active) {
    victoryCinematic.update(dt);
  }
  // Reanimando (tercera persona): las manos al pecho del compañero caído y el cuerpo hacia él (reviveTarget.js)
  syncReviveTarget(
    localPlayer.avatar,
    localPlayer.isReviving && localPlayer.alive && localPlayer.state === PLAYER_STATE.GROUND,
    localPlayer.isReviving ? net.reviveTargetEntry(localPlayer.reviveTargetId) : null
  );
  explosivesFx.update(dt, net.serverClock.renderTime(performance.now()));
  airdropFx.update(performance.now());
  gunFx.update(dt);
  thrownBlades.update(dt);
  refreshOwnTracers();
  hud.update(dt);
  pingMarkers.update();
  updateOutlineScale(camera, window.innerHeight);
  if (teamMatch?.kind === 'ctf') ctfFlags.update(dt, performance.now() / 1000, ctfCarrierPosition, camera.position);
  teamHud.update();
  updateGameAudio(dt);

  fpPrewarm.accum += dt;
  if (fpPrewarm.accum >= 0.25 && localPlayer.active && localPlayer.alive && localPlayer.state === PLAYER_STATE.GROUND) {
    fpPrewarm.accum = 0;
    fpPrewarm.x = localPlayer.x;
    fpPrewarm.z = localPlayer.z;
    fpPrewarm.a = fpPrewarm.b = null;
    fpPrewarm.ad = fpPrewarm.bd = Infinity;
    world.lootItemsData.forEach(fpPrewarmVisit);
    if (fpPrewarm.a) localPlayer.fpRig.prewarmPack(fpPrewarm.a);
    if (fpPrewarm.b && fpPrewarm.b !== fpPrewarm.a) localPlayer.fpRig.prewarmPack(fpPrewarm.b);
  }

  minimapAccum += dt;
  if (minimapAccum >= 0.05 && localPlayer.active) {
    minimapAccum = 0;
    minimap.draw(elapsed);
  }

  updateNearPlane();
  // (desde el jugador que se mira, no desde el propio parado en otro sitio: core/renderViewer.js)
  world.updateRenderBudget(
    pickRenderViewer(
      localPlayer,
      localPlayer.spectatedTarget?.()?.position,
      camera.position,
      killcam.active || droneControl.viewOnDrone() || planeIntro.active || victoryCinematic.active,
      _renderViewer
    ),
    camera,
    dt
  );
  // Mapa de sombras a ritmo del preset (ver QUALITY_PRESETS.shadowEvery)
  if (renderer.shadowMap.enabled && shadowEvery > 1) {
    shadowFrame = (shadowFrame + 1) % shadowEvery;
    // Dentro del avión o de un vehículo no se espera el ciclo entero: su sombra se quedaría atrás (perfRelief.js)
    const ce = camera.matrixWorld.elements;
    const carried = localPlayer.state === PLAYER_STATE.PLANE || localPlayer.state === PLAYER_STATE.VEHICLE;
    if (carried && !Number.isNaN(shadowCamAt[0])) shadowCarried += Math.hypot(ce[12] - shadowCamAt[0], ce[13] - shadowCamAt[1], ce[14] - shadowCamAt[2]);
    else if (!carried) shadowCarried = 0;
    shadowCamAt[0] = ce[12];
    shadowCamAt[1] = ce[13];
    shadowCamAt[2] = ce[14];
    const due = shadowRedrawDue(shadowFrame, shadowCarried);
    if (due) shadowCarried = 0;
    renderer.shadowMap.needsUpdate = due;
  }
  if (!gpuReady) return; // shaders aún compilando en paralelo: no dibujar todavía
  if (!draw && !gpuWarmUp.isPending()) return;
  const firstFrame = !boot.marks.primerFotograma;
  if (firstFrame) bootMark('primerFotograma');
  const warming = gpuWarmUp.isPending();
  if (warming) gpuWarmUp.beginWarmBatch();
  const renderStart = warming ? performance.now() : 0;
  perfOverlay?.beginGpu();
  world.viewHeightPx = upscaler && upscaler.target.height > 1 ? upscaler.target.height : renderer.domElement.height; // detalle de los soldados (avatarLod.js)
  // Vehículos aparcados, en una malla por material
  // Primera persona dentro de un carro: su cabina por dentro (vidrios, techo, puertas) y la carrocería que deja ver
  vehicleView.setInteriorView?.(localPlayer.state === PLAYER_STATE.VEHICLE && localPlayer.cameraMode === 'first' && !killcam.active ? localPlayer.vehicleId : null);
  vehicleProxies.update(vehicleView, camera, world.viewHeightPx, performance.now());
  let activeRenderCam = camera;
  let savedCenitalFog = null;
  if (debugCenital72) {
    ui.lobbyScreen.classList.add('hidden');
    ui.hudScreen.classList.add('hidden');
    for (const btn of document.querySelectorAll('#settings-btn, #audio-btn, .top-right-controls, #lobby-top-bar')) {
      if (btn instanceof HTMLElement) btn.style.display = 'none';
    }
    if (lobbyShowcase?.group) lobbyShowcase.group.visible = false;
    const c72Node = scene.getObjectByName('Calle72_Roundabout_Intersection');
    if (c72Node) {
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const halfH = 44;
      if (!window.__cenital72Cam) {
        window.__cenital72Cam = new THREE.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 1, 260);
      }
      const oCam = window.__cenital72Cam;
      oCam.left = -halfH * aspect;
      oCam.right = halfH * aspect;
      oCam.top = halfH;
      oCam.bottom = -halfH;
      const center = new THREE.Vector3();
      c72Node.getWorldPosition(center);
      const focus = new THREE.Vector3(-4.0, 0, 5.0).applyQuaternion(c72Node.quaternion).add(center);
      const northDir = new THREE.Vector3(-1, 0, 0).applyQuaternion(c72Node.quaternion).normalize();
      oCam.position.set(focus.x, 115, focus.z);
      oCam.up.copy(northDir);
      oCam.lookAt(focus.x, 0.25, focus.z);
      oCam.updateProjectionMatrix();
      oCam.updateMatrixWorld(true);
      activeRenderCam = oCam;
      savedCenitalFog = scene.fog;
      scene.fog = null;
    }
  }
  syncCineLook();
  syncRealMaterials(world.mapData?.mapId, quality.id);
  if (upscaler && !debugCenital72) upscaler.render(scene, activeRenderCam, () => perfOverlay?.afterMainRender());
  else {
    renderer.render(scene, activeRenderCam);
    perfOverlay?.afterMainRender();
  }
  if (savedCenitalFog) scene.fog = savedCenitalFog;
  if (warming) gpuWarmUp.adaptWarmRate(performance.now() - renderStart);
  gpuWarmUp.endWarmBatch();
  if (killcam.active) killcamViewmodel.render(renderer);
  else if (!droneControl.viewOnDrone() && !debugCenital72) localPlayer.renderViewmodel(renderer);
  perfOverlay?.endGpu();
  if (firstFrame) {
    // Diagnóstico de arranque: qué programas se compilaron recién en el primer dibujo
    boot.marks.primerFotogramaFin = Math.round(performance.now());
    const before = boot.programsAtShaders?.length ?? 0;
    boot.programsFirstFrame = (renderer.info.programs || []).slice(before).map((p) => `${p.name || '?'} | ${String(p.cacheKey).slice(0, 160)}`);
  }
}

// Con un menú encima (sala, fin de partida) el mundo de fondo apenas se ve (desenfocado) y la cámara gira despacio:
// se dibuja a 8 fps. El lobby principal es opaco (fondo y personaje propios): ahí basta con 2 fps para que la
// lógica de fondo siga viva, y el mundo ni se dibuja (solo mientras el mapa siguiente se sube a la GPU). Así el desenfoque de CSS también se recalcula menos y la GPU queda libre para la interfaz.
const MENU_FRAME_SEC = 1 / 8;
const LOBBY_FRAME_SEC = 1 / 2;
let menuAccum = 0;
let menuDt = 0;
let menuSimDt = 0; // tiempo real para la simulación local (sin el tope de dt: loop.js)
const isMenuOpen = () => !ui.lobbyScreen.classList.contains('hidden') || !ui.gameoverScreen.classList.contains('hidden');

// La pantalla de carga se quita cuando el mapa ya está en la GPU (o tras un tope, para no dejar a nadie esperando)
const LOADING_MAX_MS = 30000;
let loadingActive = Boolean(window.__loading);
let warmQueueStart = 0;
gpuWarmUp.setFast(loadingActive);
/**
 * Teléfono en automático: con la pantalla de carga aún puesta se dibuja varias veces una vista de la plaza y se elige el nivel
 * por lo que tarda de verdad (CPU y GPU; el nombre de la GPU solo da una primera idea). readPixels espera a que acabe la GPU.
 */
function measureMobileTier() {
  if (!quality.mobile || readQualityChoice() !== 'auto' || fixedResolution || !upscaler || !currentMap) return;
  const T = currentMap.christmasTree ?? { x: 0, z: 0 };
  const cam = /** @type {THREE.PerspectiveCamera} */ (camera.clone());
  const at = { x: T.x + 70, y: 0, z: T.z + 35 };
  at.y = currentMap.getTerrainHeightAt(at.x, at.z) + 1.7;
  cam.position.set(at.x, at.y, at.z);
  cam.lookAt(T.x, at.y + 4, T.z);
  cam.updateMatrixWorld(true);
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  let best = Infinity;
  try {
    world.updateFoliageStreaming?.(at, 0, true);
    world.updateRenderBudget(at, cam, 0);
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      upscaler.render(scene, cam);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i > 1) best = Math.min(best, performance.now() - t); // los primeros suben texturas y enlazan programas
    }
  } catch (err) {
    console.warn('[calidad] sin medir:', err?.message || err);
    return;
  }
  const next = withinMobileCeiling(mobileTierForCost(best, quality.id));
  boot.mobileTier = { ms: Math.round(best * 10) / 10, de: quality.id, a: next };
  rememberMobileTier(next);
  if (next !== quality.id) applyQualityLive(QUALITY_PRESETS[next]);
}
function updateLoadingScreen() {
  if (!gpuReady) return;
  const left = gpuWarmUp.remaining();
  warmQueueStart = Math.max(warmQueueStart, left);
  if (warmQueueStart > 0) loadingUi.set(88 + 11 * (1 - left / warmQueueStart));
  if (left === 0 || performance.now() > LOADING_MAX_MS) {
    loadingActive = false;
    measureMobileTier();
    gpuWarmUp.setFast(false);
    bootMark('cargaLista');
    loadingUi.done();
  }
}

net.onRemoteRemoved = (id) => replayRecorder.forget(id);
// JUGAR (botones de la sala, ui/lobby.js): primero se arma el mapa elegido con su pantalla de carga y después se pide
// la partida. Si el servidor no la empieza (no eres el anfitrión, o la rechaza), la pantalla se quita sola
const sendStartGame = net.startGame.bind(net);
let startingMatch = false;
net.startGame = (options = {}) => {
  if (startingMatch) return;
  // Campo de pruebas: su mapa plano no es el del selector; se arma al llegar GAME_STARTED
  if (options?.testField) {
    sendStartGame(options);
    return;
  }
  // Resurgimiento se juega en su escenario, no en el mapa del selector
  // (y el Modo Zombie, en el del selector si tiene distribución, con su propia pantalla de carga)
  const scenarioId = options?.zombies ? zombieLayoutFor(options?.mapId ?? lobbyNextMap.mapId).mapId : options?.resurgence ? lobbyNextMap.scenarioId : options?.gunGame ? lobbyNextMap.gunGameScenarioId : options?.ctf ? lobbyNextMap.ctfScenarioId : null;
  const mapId = sanitizeMapId(scenarioId ?? options?.mapId ?? lobbyNextMap.mapId);
  const seed = lobbyNextMap.seed;
  // Otro mapa que el anunciado (el selector cambió y la sala aún no contestó): lo arma el inicio de la partida
  const prebuild = mapId === (scenarioId ?? lobbyNextMap.mapId) && Number.isInteger(seed);
  startingMatch = true;
  (prebuild ? buildMatchMap(seed, mapId, options?.zombies ? 'zombies' : null) : Promise.resolve(true)).then((ok) => {
    startingMatch = false;
    if (!ok) return;
    const before = net.matchId;
    sendStartGame(options);
    setTimeout(() => {
      if (net.matchId === before && !localPlayer.active) mapLoading.hide();
    }, 8000);
  });
};
if (window.__cocoro) Object.assign(window.__cocoro, { net, killcam, replayRecorder });

/** Con ?protowasm (o =sombra), los lectores de Rust ya puestos; sin ellos se lee en JS. */
let protoWasmUnpack = null;

/** Pone en la red los lectores de Rust de las tablas del world_tick (net/wasmProto.js). Hasta que carga, JS. */
async function prepareWasmProto() {
  try {
    const { createWasmUnpack } = await import('./net/wasmProto.js');
    const { wasm } = await loadWasmModule();
    protoWasmUnpack = createWasmUnpack(wasm, { shadow: protoWasmMode === 'sombra' });
    if (protoWasmUnpack) net.setUnpack(protoWasmUnpack);
    else console.warn('[protowasm] no hay decodificador en el WASM (npm run wasm); el world_tick se lee en JS');
  } catch (err) {
    console.warn('[protowasm] no se preparó el decodificador; el world_tick se lee en JS:', err);
  }
}
if (urlParams.has('protowasm')) prepareWasmProto();
if (window.__cocoro) {
  window.__cocoro.protoWasm = () => ({
    mode: protoWasmMode ?? 'js',
    stats: protoWasmUnpack ? { ...protoWasmUnpack.stats } : null
  });
}
// Qué se estaba haciendo, para el registro de errores (core/errorLog.js): se lee cada segundo, solo campos simples
const gpuName = (() => {
  const gl = renderer.getContext?.();
  const ext = gl?.getExtension?.('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
})();
const STATE_NAMES = { ground: 'a pie', plane: 'en el avión', skydiving: 'en caída', parachuting: 'en paracaídas', vehicle: 'en un vehículo' };
window.__errorLog?.setContext(() => {
  const p = localPlayer;
  const playing = p.active;
  return {
    jugador: net.lastJoinName || '',
    mapa: currentMap?.mapId || '',
    estado: loadingActive || startingMatch ? 'cargando' : !playing ? 'en la sala' : killcam.active ? 'repetición de la muerte' : p.alive ? STATE_NAMES[p.state] ?? p.state : 'muerto',
    ...(playing && {
      arma: p.equipped,
      apuntando: Boolean(p.aimingZoom),
      disparando: Boolean(p.mouseDownLeft),
      vista: p.cameraMode === 'first' ? 'primera persona' : 'tercera persona',
      posicion: [p.x, p.y, p.z].map((v) => Math.round(v)).join(' '),
      jugadores: net.remotePlayers.size + 1
    }),
    personaje: loadout?.character || '',
    calidad: quality.id,
    grafica: gpuName,
    memoriaMB: Math.round((/** @type {any} */ (performance).memory?.usedJSHeapSize || 0) / 1048576),
    texturas: renderer.info?.memory?.textures ?? 0,
    minutosAbierto: Math.round(performance.now() / 6000) / 10,
    version: pageBuildId || ''
  };
});
const frameLoop = createFrameLoop((dt, elapsed, simDt) => {
  const now = performance.now();
  if (loadingActive) {
    // Mientras se ve la pantalla de carga se dibuja a ritmo completo: así el mapa sube antes a la GPU
    renderFrame(Math.min(dt, 0.1), elapsed);
    updateLoadingScreen();
    lastFrameAt = null;
    return;
  }
  if (isMenuOpen()) {
    menuAccum += dt;
    menuDt += dt;
    menuSimDt += simDt;
    const lobbyOpaque = !ui.lobbyScreen.classList.contains('hidden');
    if (menuAccum < (lobbyOpaque ? LOBBY_FRAME_SEC : MENU_FRAME_SEC)) return;
    menuAccum = 0;
    renderFrame(Math.min(menuDt, 0.1), elapsed, menuSimDt, !lobbyOpaque);
    menuDt = 0;
    menuSimDt = 0;
    lastFrameAt = null; // estos fotogramas lentos no cuentan para la resolución dinámica
    return;
  }
  // Tope de FPS (Ajustes): ritmo estable saltando fotogramas de requestAnimationFrame. El tiempo de los saltados se
  // suma al siguiente, el de dibujo y el de la simulación (core/loop.js: simDt), así la simulación no se frena
  const step = cappedClock.step(now, dt, simDt, fpsCapMs, lastFrameAt === null);
  if (!step) return;
  const frameDt = step.dt;
  const frameSimDt = step.simDt;
  const cpuStart = performance.now();
  renderFrame(frameDt, elapsed, frameSimDt);
  const cpuMs = performance.now() - cpuStart;
  perfOverlay?.tick(now, cpuMs);
  // Gobernador con el tiempo REAL del fotograma (el dt del bucle está acotado) y el de CPU de renderFrame
  if (governor && lastFrameAt !== null && localPlayer.active && governor.sample(now - lastFrameAt, cpuMs, now)) {
    applyGovernorLevels();
  }
  if (governor && perfGuard && !perfDegraded && lastFrameAt !== null && localPlayer.active && localPlayer.alive) {
    if (perfGuard.sample(now - lastFrameAt, now, governor.saturated)) {
      // Teléfono: baja de nivel ya, en la partida (nada de lo que cambia recompila shaders), y lo recuerda
      const lower = quality.mobile ? MOBILE_ORDER[MOBILE_ORDER.indexOf(quality.id) - 1] : null;
      if (lower) {
        if (readQualityChoice() === 'auto') rememberMobileTier(lower, { failedAbove: true });
        applyQualityLive(QUALITY_PRESETS[lower]);
        hud.showToast('Detalle reducido para que vaya fluido', 'settings');
        lastFrameAt = null;
        return;
      }
      perfDegraded = true;
      // Ya está todo aliviado sin recompilar (el gobernador): solo se recuerda un escalón menos para el próximo arranque
      const next = rememberAutoDowngrade(quality.id);
      hud.showToast(next
        ? `FPS bajos aun con el detalle reducido. La próxima vez arranca en calidad «${next}».`
        : 'FPS bajos aun con el detalle reducido (puedes bajar la calidad en Ajustes).', 'settings');
    }
  }
  lastFrameAt = now;
});

if (window.__cocoro) {
  // Permite avanzar fotogramas a mano desde la consola aunque la pestaña esté en segundo plano
  window.__cocoro.renderFrame = frameLoop.step;
  window.__cocoro.audio = audio;
  window.__cocoro.christmasMusic = christmasMusic;
  window.__cocoro.upscaler = upscaler;
  window.__cocoro.net = net;
  window.__cocoro.lobbyShowcase = lobbyShowcase;
  window.__cocoro.decals = decals;
  window.__cocoro.gunFx = gunFx;
  window.__cocoro.vehicleView = vehicleView;
  window.__cocoro.vehicleProxies = vehicleProxies;
  window.__cocoro.explosivesFx = explosivesFx;
  window.__cocoro.testFieldPanel = testFieldPanel;
  // Gobernador de fotograma (depuración y tools/perf): escalones de GPU y CPU y objetivo
  Object.defineProperty(window.__cocoro, 'governor', { get: () => governor, configurable: true });
  Object.defineProperty(window.__cocoro, 'quality', { get: () => quality, configurable: true });
  window.__cocoro.textureRelease = cocoraTextureReleaseStats;
}

// Página oculta o cerrada (net/pageLifecycle.js): el teléfono congela la pestaña al cambiar de aplicación o apagar la
// pantalla. La conexión sigue (no se pierde el sitio); al volver se reconecta ya si se cayó y se mide de nuevo el reloj
// del servidor; al cerrar o recargar, el servidor saca al jugador al momento (antes, 16 s de cuerpo fantasma)
installPageLifecycle({
  doc: document,
  win: window,
  socket: net.socket,
  canReconnect: () => !net.kicked,
  onHidden() {
    // En el teléfono el audio seguía sonando (y gastando batería) con el juego detrás; vuelve solo al volver (audio.js)
    if (quality.mobile) audio.ctx?.suspend?.()?.catch?.(() => {});
  },
  onVisible(hiddenMs) {
    lastFrameAt = null; // el tiempo oculto no es un fotograma lento (gobernador y vigilante)
    if (hiddenMs > 1000) net.serverClock.resync();
    // Tras un rato con la pantalla apagada la conexión puede estar muerta sin que se note
    if (hiddenMs > 3000) net.checkAlive();
  }
});
// Cambio de red del teléfono (otro Wi-Fi, datos): la conexión anterior suele quedar muerta sin cerrarse
window.addEventListener('online', () => net.checkAlive());

frameLoop.start();
