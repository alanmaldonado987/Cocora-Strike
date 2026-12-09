// client/js/player/viewmodel.js
// Arma y brazos en primera persona (viewmodel) con escena y cámara propias: balanceo, retroceso, ADS y fogonazo.
// renderViewmodel se mezcla en LocalPlayerController.prototype.

import * as THREE from 'three';
import { stepCriticallyDampedSpring, PLAYER_STATE } from '/shared/mapData.js';
import { SIGHTS } from '/shared/sights.js';
import { applyActiveWeaponVisibility } from './avatarPerf.js';
import { isSharedArmasV1Geometry } from '/Modelos%203D/armasV1.js';
import { DEFAULT_WEAPON_SKINS } from '/shared/weaponVariants.js';
import { WEAPON_IDS } from '/shared/weapons.js';
import { createWeaponVariantMesh, disposeWeaponMesh, createMountedOptic } from './weaponVariants.js';
import { createFirstPersonArms } from './soldierAvatar.js';
import { solveTwoBoneIK, swingElbowToPole, extendReach, keepShoulderBelow } from './boneIK.js';
import { sampleReloadMotion, createReloadSample } from './reloadMotion.js';
import { measureWeapon, EYE_RELIEF } from './weaponAnchors.js';
import { hipPose, hipRotation, FP_HIP_POSE } from './viewmodelPose.js';
import { adsRecoil, adsNearPlane } from './adsView.js';
import { opticSeat, seatBase, createOpticMount } from './opticMount.js';
import { disposeOpticModel, opticParts } from './opticModels.js';
import { setIronSightsFolded, GRENADE_PIN_NAME } from './ironSights.js';
import { createSuppressorModel, measureBoreFront } from './suppressorModel.js';
import { projectViewmodelPoint } from './muzzleProject.js';
import { packCasingDelay, packCasingDropProgress } from './packCasing.js';
import { applyFirstPersonMaterials, setFirstPersonLowDetail } from './fpWeaponMaterial.js';
import { outfitMaskOf } from './fpArmsOutfit.js';
import { hasFpPack, prefetchFpFiles, FpPackRig, fpPackMeta, loadFpBytes, parseFpGltf, loadMeta } from './fpPackRig.js';
import { fpViewFor, fpDrawnView } from './fpPackState.js';
import { BUILD_PRIO, FP_SPARE_MAX, FP_SPARE_KEEP_MS, buildPriority, pickBuild, canStartBuild, keepPack, spareToEvict, retryDue } from './fpPackQueue.js';
import { meleeFor } from './fpMelee.js';
import { loadFpArms, usesPackArms, PACK_ARMS_VIEW, handRelFor, throwableView } from './fpArms.js';
import {
  sampleBoxReload, createBoxSample, boxReloadPhases, settleBoxSample, BOX_POINTS, COVER_OPEN_RAD, sampleRocketReload, sampleTubeReload, createRocketSample,
  needsLighter, sampleLight, createLightSample, stepLightTime
} from './fpArmsClips.js';
import { WEAPONS } from '/shared/config.js';
import { fpThrowMethods } from './fpThrow.js';
import { setClaymoreLegs } from '../world/explosiveModels.js';
import { fpDriveMethods } from './fpDrive.js';
import { fpMountMethods } from './fpMount.js';
import { THROW_TIMING, PIN_PULL_S } from './throwMotion.js';
import { rocketShown, createRocketShown } from './rocketLoad.js';
import { withTempBoundsTrees } from '../world/raycastAccel.js';

// Vectores temporales reutilizables a nivel de módulo (CERO new THREE.Vector3 en animate / updateCamera / disparos)
const _fpHipPos = new THREE.Vector3();
const _fpHipRot = [0, 0, 0];
/** Retroceso aplicado este fotograma [z, cabeceo] (adsView.adsRecoil) y punto de la mira en la cámara (plano cercano). */
const _fpKick = [0, 0];
const _fpNearV = new THREE.Vector3();
const _fpAdsPos = new THREE.Vector3();
const _fpPos = new THREE.Vector3();
const _fpTarget = new THREE.Vector3();
const _fpQuat = new THREE.Quaternion();
const _fpZero = new THREE.Vector3(0, -0.05, 0.3);
const _fpBox = new THREE.Box3();
// Dibujo de calentamiento (warmDraw): viewport y tijera guardados; mapas de los materiales que se calientan sin texturas
const _fpViewport = new THREE.Vector4();
const _fpScissor = new THREE.Vector4();
const FP_MAP_KEYS = Object.freeze(['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']);
/** Capa de render del dibujo de calentamiento: solo lo que se calienta y las luces de la escena del arma. */
const FP_WARM_LAYER = 31;
let _fpBlankTex = null;
const _fpHandTmp = { x: 0, y: 0, z: 0 };
const _fpQ2 = new THREE.Quaternion();
const _fpQ3 = new THREE.Quaternion();
const _fpV = new THREE.Vector3();
const _fpMuzzle = new THREE.Vector3();
const _fpV2 = new THREE.Vector3();
const _fpV3 = new THREE.Vector3();
const _fpM1 = new THREE.Matrix4();
const _fpEuler = new THREE.Euler();
const _fpSupport = new THREE.Vector3();
const _fpLightState = { needs: false, preparing: false, throwing: false, released: false };
/** Brazos del pack: dónde cuelgan en la cámara en este fotograma y su giro (ver update y solvePackArms). */
const _fpPackRoot = new THREE.Vector3();
const _fpPackRootQ = new THREE.Quaternion();
/** Lo que puede adelantarse un hombro (m de mundo; boneIK.extendReach): la clavícula no se ve en primera persona. */
const MAX_SHOULDER_REACH = 0.25;
/**
 * Hombros de los brazos del pack fuera de la vista (boneIK.keepShoulderBelow): si quedan delante de la cámara, como
 * mucho a −0.10 m − 0.6·distancia (bajo el borde inferior, con margen para la cúpula de la manga). Con el puño alto
 * (molotov por el cuello, mortero y tatuco cogidos por el tubo) el hombro izquierdo tapaba el centro de la pantalla.
 */
const FP_SHOULDER_MAX_Y = -0.1;
const FP_SHOULDER_SLOPE = 0.6;
/** La corrección entra con el hombro a menos de esto detrás de la cámara (m): sin saltos al cruzar su plano. */
const FP_SHOULDER_FADE = 0.06;
// Golpes de machete/cuchillo: se alternan para que no sea siempre el mismo. Cada uno: [preparación, impacto] con
// [x, y, z, rotX, rotY, rotZ] relativos a la pose de cadera (x nunca pasa del centro de la pantalla).
const MELEE_SWINGS = [
  // Tajo diagonal de derecha a izquierda (arriba-derecha -> abajo-izquierda)
  [[0.08, 0.1, 0.05, 0.65, -0.45, -0.6], [-0.15, -0.08, -0.17, -0.95, 0.6, 0.55]],
  // Revés de izquierda a derecha
  [[-0.13, 0.05, 0.02, 0.3, 0.7, 0.55], [0.1, -0.05, -0.16, -0.45, -0.65, -0.45]],
  // Estocada al frente
  [[0.02, 0.02, 0.1, 0.18, 0.05, 0], [-0.05, 0.03, -0.3, -0.12, 0.12, 0.1]]
];

// Espacio libre mínimo (m) entre la cámara del viewmodel y el punto más cercano del arma (culata): evita que el arma
// atraviese el plano cercano o tape la vista, en cadera y al apuntar
// En cadera la culata sale por la esquina inferior derecha (fuera del encuadre): puede pasar por detrás del plano de
// la cámara, como en los shooters modernos; antes se empujaba el arma adelante y se veía pequeña y lejana
const FP_MIN_CLEARANCE_HIP = -0.12;
/** Polos de los codos (cámara del arma): abajo y algo hacia fuera, como al sostener un arma de verdad. */
const FP_ELBOW_POLE = { Left: new THREE.Vector3(-0.02, -0.8, -0.18), Right: new THREE.Vector3(0.5, -0.75, -0.02) };
const _fpPole = new THREE.Vector3();
/** Mano de apoyo bajo el guardamanos: cuánto rodean los dedos (0 = hacia la boca, 1 = perpendiculares al cañón). */
const SUPPORT_WRAP = 0.55;
const FP_MIN_CLEARANCE_ADS = 0.16;
// Frecuencias (rad/s) de los resortes críticamente amortiguados de las transiciones (sin rebote ni saltos de velocidad)
// Velocidad de apuntado por arma (rad/s del resorte ADS): las pesadas tardan más en subir el arma al ojo
const FP_ADS_OMEGA = { pistol: 22, revolver: 21, smg: 19, shotgun: 16, assault_rifle: 17, rifle: 15, sniper: 12, lmg_m60: 11, hmg_m2: 9 };
/** Plano cercano de la cámara del arma sin apuntar (m); al apuntar sube hasta justo antes de la mira (adsNear). */
const FP_NEAR = 0.01;
/**
 * Acción después de cada disparo: la escopeta bombea la corredera (mano izquierda atrás y adelante) y el
 * francotirador acciona el cerrojo (la mano derecha deja la empuñadura: levantar, atrás, adelante, bajar). dur en s.
 */
const FP_CYCLE = { shotgun: { kind: 'pump', dur: 0.55 }, sniper: { kind: 'bolt', dur: 0.95 } };
const _fpCycleHand = new THREE.Vector3();
const _fpBolt = new THREE.Vector3();
/** Quitar el seguro (s): la mano de apoyo llega a la anilla, tira y el pasador cae; luego la mano baja. */
const PIN_PULL_DUR = PIN_PULL_S; // throwMotion.js (el plan del lanzamiento cuenta con la misma)
/** Mano de apoyo en reposo con un explosivo (fuera de la vista, abajo a la izquierda; espacio de la cámara). */
const FP_LEFT_REST = new THREE.Vector3(-0.3, -0.5, -0.2);
const _fpPinW = new THREE.Vector3();
const _fpPinOff = new THREE.Vector3();
const FP_OMEGA = { ads: 17, sprint: 12, slide: 14, equip: 13, reload: 14 };
/** Campo de visión vertical (°) de la cámara del arma; los packs animados traen el suyo (fpPackRig.js). */
const FP_FOV = 60;
/** Pack que llega con el viewmodel de siempre en pantalla (tras un fallo): este baja hasta aquí y sube el del pack. */
const PACK_SWAP_AT = 0.06;
/** Cede el hilo hasta un momento libre entre fotogramas (construcciones de fondo y precarga de packs). */
const nextIdle = () =>
  new Promise((resolve) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => resolve(), { timeout: 300 }) : setTimeout(resolve, 30)));
/**
 * Cede el hilo hasta justo después del siguiente fotograma (construcción del rig del arma en mano: un tramo por
 * fotograma, lo antes posible); si no hay fotogramas (pestaña oculta), a los 100 ms.
 */
const afterFrame = () =>
  new Promise((resolve) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setTimeout(resolve, 0);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
    setTimeout(go, 100);
  });
/** Tramo de una construcción de fondo: como mucho uno por fotograma, y en un momento libre tras él. */
const idleAfterFrame = () => afterFrame().then(nextIdle);
/** Reintento de un pack que no cargó (ms): se duplica en cada fallo hasta PACK_RETRY_MAX_MS. */
const PACK_RETRY_MS = 4000;
const PACK_RETRY_MAX_MS = 60000;
const _fpPackHipRot = [0, 0, 0];
/** Postura de carrera [x, y, z, cabeceo, guiñada, alabeo] a carrera plena (armas del juego; los packs traen la suya). */
const FP_SPRINT_POSE = Object.freeze([-0.07, -0.04, 0.05, 0, 0.45, 0.22]);

// Armas de época (GLB) en primera persona: cuánto se adelanta el arma (m), altura del alza sobre el eje del cañón y
// distancia de la mira a la cámara en ADS
const FP_FORWARD = { pistol: 0.02, revolver: 0.02, smg: 0.1, shotgun: 0.18, assault_rifle: 0.16, rifle: 0.2, sniper: 0.22, lmg_m60: 0.2, hmg_m2: 0.3, rocket_launcher: 0.12, javelin: 0.12, mortar_60mm: 0.1, tatuco: 0.12 };
const FP_SIGHT_ABOVE_BORE = { pistol: 0.055, revolver: 0.055 }; // armas largas: alza más alta (culata baja)
const FP_SIGHT_ABOVE_BORE_LONG = 0.09;
const FP_ADS_Z = { pistol: -0.32, revolver: -0.32, smg: -0.3, shotgun: -0.34, assault_rifle: -0.34, rifle: -0.36, sniper: -0.34 };

const smoothStep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Curación en primera persona: el antebrazo izquierdo delante y la mano derecha da vueltas con la venda alrededor;
// la venda crece sobre el antebrazo con el progreso. Puntos en el espacio de la cámara del arma (m).
const HEAL_LEFT_HAND = new THREE.Vector3(0.02, -0.17, -0.44);
// Manos al conducir (espacio de la cámara): volante del Hummer y manubrio de moto y bicicleta
const DRIVE_WHEEL = Object.freeze({ r: 0.17, y: -0.36, z: -0.46, turn: 1.6 });
const DRIVE_BAR = Object.freeze({ r: 0.27, y: -0.34, z: -0.5, turn: 0.5 });
const HEAL_WRAP_CENTER = new THREE.Vector3(-0.09, -0.2, -0.46);
const HEAL_WRAP_RADIUS = 0.06;
const HEAL_WRAP_TURNS_PER_SEC = 1.7;
// Con los brazos del pack (solvePackHeal), abajo y fuera del centro: los brazos cuelgan de la cámara más abajo y más
// adelante que en cadera (el hombro derecho del pack queda detrás y por encima de la cámara: los antebrazos llegarían
// desde arriba y taparían la vista); vendas = antebrazo izquierdo abajo a la izquierda (codo abajo y fuera) y la derecha da vueltas
// alrededor de la venda; botiquín = estuche sobre la palma izquierda abajo al centro y la derecha va y viene desde
// abajo a la derecha. Espacio de la cámara (m).
const PACK_HEAL_ROOT = new THREE.Vector3(0, -0.12, -0.12);
const PACK_HEAL_LEFT = new THREE.Vector3(-0.05, -0.19, -0.42);
const PACK_HEAL_POLE_L = new THREE.Vector3(-0.45, -0.5, -0.3);
const PACK_HEAL_POLE_R = new THREE.Vector3(0.45, -0.6, -0.15);
const PACK_KIT_ROOT = new THREE.Vector3(0, -0.14, -0.12);
const PACK_KIT_LEFT = new THREE.Vector3(-0.05, -0.22, -0.4);
const PACK_KIT_POLE_L = new THREE.Vector3(-0.35, -0.65, -0.25);
const PACK_KIT_RIGHT = new THREE.Vector3(0.09, -0.27, -0.36);
/** Venda: radio de la venda (más que la manga), de las vueltas de la mano y a qué distancia del eje va el rollo. */
const PACK_WRAP = Object.freeze({ radius: 0.056, hand: 0.11, roll: 0.08 });
/**
 * Mechero (encender el molotov o la bomba de tubo): su punta respecto a lo alto del trapo o la mecha (m, cámara), medio
 * alto del cuerpo, cuánto por debajo del centro lo pinzan los dedos y polo del codo (abajo: el antebrazo no cruza).
 */
const LIGHTER_AT = Object.freeze({ x: -0.012, y: -0.008, z: 0.006 });
const LIGHTER_HALF = 0.025;
const LIGHTER_PINCH = 0.012;
const LIGHTER_ELBOW_POLE = new THREE.Vector3(0.05, -0.8, -0.2);
/** Mano izquierda de los brazos del pack con un explosivo: abajo, fuera de la vista (espacio de la cámara). */
const FP_LEFT_REST_PACK = new THREE.Vector3(-0.2, -0.75, -0.05);
const _kitGeo = new THREE.BoxGeometry(1, 1, 1);
const _kitMat = {
  red: new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.7, metalness: 0 }),
  white: new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.8, metalness: 0 })
};
// Llama del trapo o la mecha y del mechero (conos con la base en el origen) y cuerpo del mechero
const _flameGeo = new THREE.ConeGeometry(1, 1, 10, 1, true).translate(0, 0.5, 0);
const _flameMat = {
  // Por fuera con mezcla normal (naranja también contra el cielo), el núcleo aditivo
  outer: new THREE.MeshBasicMaterial({ color: '#ff5a0a', transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide }),
  inner: new THREE.MeshBasicMaterial({ color: '#ffc04a', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
};
const _lighterMat = new THREE.MeshStandardMaterial({ color: '#1e40af', roughness: 0.45, metalness: 0.1 });
const _healMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.9, metalness: 0 });
const _healGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1);
const _healA = new THREE.Vector3();
const _healB = new THREE.Vector3();
const _healUp = new THREE.Vector3(0, 1, 0);
const _healC = new THREE.Vector3();
const _healU = new THREE.Vector3();
const _healW = new THREE.Vector3();
const _healRad = new THREE.Vector3();

// Geometría y materiales COMPARTIDOS de la utilería (cargador de recarga) y de las miras montadas en el arma
const _propGeo = {
  mag: new THREE.BoxGeometry(0.034, 0.14, 0.07),
  tip: new THREE.BoxGeometry(0.03, 0.02, 0.064)
};
const _propMat = {
  mag: new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.5, metalness: 0.7 }),
  tip: new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.3, metalness: 0.85 })
};
const _opticGeo = {
  box: new THREE.BoxGeometry(1, 1, 1),
  tube: new THREE.CylinderGeometry(1, 1, 1, 14)
};
const _opticMat = {
  body: new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.4, metalness: 0.8 }),
  bodyOpen: new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.4, metalness: 0.8, side: THREE.DoubleSide }),
  accent: new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.4, metalness: 0.5 }),
  glassRed: new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.08, depthWrite: false }),
  glassBlue: new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.1, depthWrite: false }),
  lensGreen: new THREE.MeshBasicMaterial({ color: '#4ade80' })
};
_opticGeo.tubeOpen = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true);

/**
 * Modelo de la mira con el ORIGEN en su eje óptico (la línea de mira) y el frente hacia +Z del arma. userData.rear = cuánto
 * sobresale hacia atrás (m) y userData.below = distancia del eje a la base que se apoya en el riel. Cada tipo tiene su
 * carcasa: punto rojo = tubo redondo abierto; réflex = marco cuadrado; holográfica = caja larga con capucha; 1.5x/2x = tubo
 * corto abierto (se ve la imagen a través, sin máscara); 2.5x+ = telescopio cerrado (la máscara del HUD tapa el arma).
 */
function buildOptic(sight) {
  const g = new THREE.Group();
  g.userData.isOptic = true;
  const add = (geo, mat, sx, sy, sz, px, py, pz) => {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(px, py, pz);
    m.userData.isOptic = true;
    g.add(m);
    return m;
  };
  const tubeZ = (mat, r, len, z, open = false) => {
    const t = add(open ? _opticGeo.tubeOpen : _opticGeo.tube, mat, r, len, r, 0, 0, z);
    t.rotation.x = Math.PI / 2;
    return t;
  };
  const h = sight.housing;
  if (h === 'tube') {
    // Punto rojo: tubo redondo abierto con aro trasero y base
    tubeZ(_opticMat.bodyOpen, 0.019, 0.05, 0, true);
    tubeZ(_opticMat.bodyOpen, 0.022, 0.008, -0.022, true);
    add(_opticGeo.box, _opticMat.body, 0.016, 0.012, 0.04, 0, -0.025, 0);
    g.userData.rear = 0.026;
    g.userData.below = 0.031;
  } else if (h === 'box') {
    // Réflex: marco CUADRADO con capucha superior roja y ventana abierta
    const w = 0.044, ht = 0.04, d = 0.034, t = 0.006;
    add(_opticGeo.box, _opticMat.body, w, t, d, 0, ht / 2, 0);
    add(_opticGeo.box, _opticMat.body, w, t, d, 0, -ht / 2, 0);
    add(_opticGeo.box, _opticMat.body, t, ht, d, -w / 2, 0, 0);
    add(_opticGeo.box, _opticMat.body, t, ht, d, w / 2, 0, 0);
    add(_opticGeo.box, _opticMat.accent, w * 0.8, 0.004, d * 0.7, 0, ht / 2 + 0.005, -0.004);
    add(_opticGeo.box, _opticMat.body, 0.03, 0.012, 0.04, 0, -ht / 2 - 0.008, 0);
    add(_opticGeo.box, _opticMat.glassRed, w - t, ht - t, 0.002, 0, 0, d * 0.35);
    g.userData.rear = d / 2;
    g.userData.below = ht / 2 + 0.014;
  } else if (h === 'holo') {
    // Holográfica: caja larga y baja con ventana ancha, paredes laterales largas y bloque trasero
    const w = 0.056, ht = 0.044, d = 0.09, t = 0.006;
    add(_opticGeo.box, _opticMat.body, w, t, d, 0, ht / 2, 0);
    add(_opticGeo.box, _opticMat.body, w, t, 0.03, 0, -ht / 2, -d / 2 + 0.015);
    add(_opticGeo.box, _opticMat.body, t, ht, d, -w / 2, 0, 0);
    add(_opticGeo.box, _opticMat.body, t, ht, d, w / 2, 0, 0);
    add(_opticGeo.box, _opticMat.body, 0.034, 0.016, 0.07, 0, -ht / 2 - 0.01, 0);
    add(_opticGeo.box, _opticMat.glassRed, w - t, ht - t, 0.002, 0, 0, d * 0.2);
    g.userData.rear = d / 2;
    g.userData.below = ht / 2 + 0.018;
  } else if (h === 'scope_low') {
    // 1.5x / 2x: tubo corto ABIERTO con campanas, se mira a través (sin máscara negra)
    const r = 0.023, len = 0.1;
    tubeZ(_opticMat.bodyOpen, r, len, 0, true);
    tubeZ(_opticMat.bodyOpen, r * 1.35, 0.025, len / 2 - 0.008, true);
    tubeZ(_opticMat.bodyOpen, r * 1.2, 0.02, -len / 2 + 0.006, true);
    add(_opticGeo.box, _opticMat.body, 0.016, 0.02, 0.06, 0, -r - 0.01, 0);
    g.userData.rear = len / 2;
    g.userData.below = r + 0.02;
  } else {
    // Telescópicas 2.5x-4x y nocturna: tubo cerrado
    const nv = sight.nightVision;
    const r = nv ? 0.026 : 0.021;
    const len = nv ? 0.17 : 0.07 + sight.magnification * 0.035;
    tubeZ(_opticMat.body, r, len, 0);
    tubeZ(_opticMat.body, r * 1.4, 0.03, len / 2);
    add(_opticGeo.box, _opticMat.body, 0.014, 0.05, 0.05, 0, -r - 0.012, 0);
    add(_opticGeo.box, nv ? _opticMat.lensGreen : _opticMat.glassBlue, r * 1.5, r * 1.5, 0.004, 0, 0, len / 2 + 0.016);
    g.userData.rear = len / 2;
    g.userData.below = r + 0.03;
  }
  return g;
}

// ==================== RIG VIEWMODEL EN 1RA PERSONA CON SOPORTE PARA LAS 5 ARMAS ====================
export class FirstPersonWeaponRig {
  constructor() {
    this.scene = new THREE.Scene();
    // Cámara propia del arma con plano cercano mínimo (1 cm) y lejano corto: el arma nunca se recorta al acercarse a la vista
    this.camera = new THREE.PerspectiveCamera(FP_FOV, window.innerWidth / window.innerHeight, FP_NEAR, 6);

    this.scene.add(new THREE.HemisphereLight('#eef8ff', '#3a5a40', 1.05));
    const keyLight = new THREE.DirectionalLight('#fff5db', 1.45);
    keyLight.position.set(2.2, 3.8, 2.5);
    this.scene.add(keyLight);

    this.flashLight = new THREE.PointLight('#ffb366', 0, 3.2);
    this.flashLight.position.set(0.2, -0.1, -0.8);
    this.scene.add(this.flashLight);

    this.pivot = new THREE.Group();
    this.scene.add(this.camera);
    this.camera.add(this.pivot);

    this.skins = { ...DEFAULT_WEAPON_SKINS };
    this.models = {};
    for (const id of WEAPON_IDS) {
      this.models[id] = this.buildArmedRig(id, this.skins[id]);
    }
    // Brazos y manos del soldado (los mismos de la tercera persona), colocados sobre el arma por IK
    this.arms = createFirstPersonArms();
    if (this.arms) this.camera.add(this.arms.root);
    this.reloadSample = createReloadSample();
    this.modelKeys = Object.keys(this.models);
    for (let i = 0; i < this.modelKeys.length; i++) {
      const k = this.modelKeys[i];
      const m = this.models[k];
      m.visible = k === 'fists';
      this.pivot.add(m);
    }

    this.currentWeapon = 'fists';
    this.adsBlend = 0;
    this.sprintBlend = 0;
    this.slideBlend = 0;
    this.equipBlend = 1;
    // Un resorte críticamente amortiguado por transición (value + vel)
    this._adsS = { value: 0, vel: 0 };
    this._sprintS = { value: 0, vel: 0 };
    this._slideS = { value: 0, vel: 0 };
    this._equipS = { value: 1, vel: 0 };
    this._reloadS = { value: 0, vel: 0 };
    // Mira doble (4x con micro punto rojo encima): 0 = por la óptica, 1 = por el micro punto rojo
    this._pigS = { value: 0, vel: 0 };
    this.piggyBlend = 0;
    this.reloadBlend = 0;
    this.scopeOverlay = false; // lo pone el controlador de armas cuando hay una óptica con máscara
    this.cooking = false; // explosivo con el seguro quitado
    this.throwClock = -1; // reloj del gesto de lanzar (s desde soltar; grenadeThrow.syncThrowRig, fpThrow.js)
    this.throwPlan = null;
    this.sightMount = {};
    this.suppressorMount = {};
    this.propMag = null;
    this.propVel = 0;
    this.propY = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.bobTime = 0;
    this.recoilZ = 0;
    this.recoilPitch = 0;
    // Plano cercano al apuntar (updateNearPlane): el de la mira, el punto de la mira que sigue al arma y su distancia al
    // ojo en reposo apuntando (los pone update; render puede llegar antes)
    this._nearAds = FP_NEAR;
    this._nearRef = null;
    this._nearRelief = 0;
    this.meleeProgress = 0;
    this.flashTimer = 0;
    // Packs animados de primera persona (brazos + arma, fpPackRig.js): clave -> { rig, failed }; el rig se construye al
    // recoger (o equipar) el arma, el del arma blanca ya en la precarga (preloadPacks). activePack = el rig que se dibuja
    // en lugar de brazos + arma de la ranura
    this.packs = new Map();
    this.activePack = null;
    // Lo que se dibujó en mano el último fotograma (fpPackState.fpDrawnView: 'pack', 'arms', 'wait' = nada mientras
    // carga, 'legacy' = el de siempre si falló, 'swap' = el de siempre bajando)
    this._fpView = 'wait';
    this._preload = null;
    this._preloadFails = 0;
    // Cola de construcción de rigs (fpPackQueue.js): en espera, en curso (como mucho una de fondo y la del arma en mano),
    // armas que se tienen (última instantánea), repuestos (lista reutilizada), materiales que guardan los programas de
    // la GPU de los packs aún sin rig (warmPrograms) y tiempos de cada construcción (buildLog, para medir)
    this._buildQueue = [];
    this._building = new Set();
    this._unlocked = null;
    this._spareList = [];
    this._programKeep = [];
    this.buildLog = [];
    this._prioOf = (e) => this.buildPrioOf(e);
    // Brazos del pack (sin arma) para las ranuras sin pack propio y al curarse (fpArms.js): precargados en el lobby (o la
    // primera vez que hacen falta). _packArmsMode = los brazos del pack sostienen el arma de la ranura en este fotograma
    this.packArms = null;
    this._packArmsReady = null;
    this._packArmsFails = 0;
    this._packArmsRetryAt = 0;
    this._packArmsMode = null;
    // Conduciendo (fpDrive.js): brazos en los mandos, su subida al montarse (0..1) y las piezas solo de profundidad
    this._driveArmsShown = false;
    this._driveBlend = 0;
    this._driveExit = -1; // salida de las manos al bajar (0..1; fpDrive.stepDriveExit)
    this._driveOcc = null;
    this._dt = 0;
    // Clips por código de los brazos del pack (fpArmsClips.js): muestras reutilizadas, encender (s desde que se
    // empieza a cocinar un molotov o una bomba de tubo; -1 = no) y el cohete del RPG-7 montado (info.magAmmo)
    this.boxSample = createBoxSample();
    this.rocketSample = createRocketSample();
    this.lightSample = createLightSample();
    this.lightT = -1;
    this.reloadGrip = null;
    this._rocketMag = null; // cohetes en el tubo del RPG-7 (info.magAmmo; rocketLoad.rocketShown)
    this._rocketShown = createRocketShown();
    // M249 (tarea 7): la caja vieja que cae al soltarla (velocidad, m/s, y altura en el espacio del arma, m)
    this.boxVel = 0;
    this.boxFall = 0;
    this.setWeapon('fists', true);
  }

  /**
   * Empieza a cargar los brazos del pack (una vez; si fallan, se reintenta con espera creciente como los packs).
   * @returns {Promise<import('./fpArms.js').FpArms | null>}
   */
  ensurePackArms() {
    if (this.packArms) return Promise.resolve(this.packArms);
    if (this._packArmsReady) return this._packArmsReady;
    if (performance.now() < this._packArmsRetryAt) return Promise.resolve(null);
    this._packArmsReady = loadFpArms()
      .then(async (arms) => {
        arms.root.visible = false;
        this.camera.add(arms.root);
        const tex = new Set();
        for (const m of arms.materials) for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, outfitMaskOf(m)]) if (t) tex.add(t);
        await this.warmRig(arms.root, [...tex], afterFrame, null, null);
        this.packArms = arms;
        return arms;
      })
      .catch((err) => {
        this._packArmsFails++;
        this._packArmsRetryAt = performance.now() + Math.min(PACK_RETRY_MAX_MS, PACK_RETRY_MS * 2 ** (this._packArmsFails - 1));
        console.warn('[viewmodel] sin brazos del pack (se reintenta):', err?.message || err);
        return null;
      })
      .finally(() => {
        this._packArmsReady = null;
      });
    return this._packArmsReady;
  }

  /**
   * Posición de los brazos del pack en el espacio del pivote del arma de la ranura (una vez por modelo) para que el
   * centro del puño derecho del reposo caiga en la empuñadura medida del arma (PACK_ARMS_VIEW.grip), con el arma girada
   * como la del pack (los explosivos se giran en la mano con weaponRot).
   * @param {THREE.Object3D} holder
   * @param {string} slot
   */
  packArmsAnchor(holder, slot) {
    const ud = holder.userData;
    if (ud.packArmsAt) return ud.packArmsAt;
    const arms = this.packArms;
    const cfg = this.packView(slot);
    const mesh = ud.weaponMesh;
    if (slot === 'throwable') {
      // El explosivo en el puño: el marco del arma del pack con el giro de weaponRot
      mesh.quaternion.copy(arms.weaponQuat).multiply(_fpQ2.setFromEuler(_fpEuler.set(cfg.weaponRot[0], cfg.weaponRot[1], cfg.weaponRot[2])));
      mesh.rotation.setFromQuaternion(mesh.quaternion);
    }
    mesh.updateMatrix();
    ud.packArmsAt = new THREE.Vector3(cfg.grip[0], cfg.grip[1], cfg.grip[2]).applyMatrix4(mesh.matrix).sub(arms.gripRig);
    return ud.packArmsAt;
  }

  /**
   * Vista de los brazos del pack de la ranura: la del explosivo en mano según su forma (fpArms.throwableView) o la de la
   * ranura.
   * @param {string} slot
   */
  packView(slot) {
    return slot === 'throwable' ? throwableView(this.skins.throwable) : PACK_ARMS_VIEW[slot];
  }

  /**
   * Pack de la ranura (clave de packs.json / PACK_VIEW): la propia ranura en las armas de fuego; en la ranura fists, el
   * del arma blanca elegida (fpMelee.meleeFor; null = el machete por código con los brazos del soldado).
   * @param {string} slot
   * @returns {string | null}
   */
  packKeyOf(slot) {
    const key = slot === 'fists' ? meleeFor(this.skins.fists)?.pack ?? null : slot;
    return key && hasFpPack(key) ? key : null;
  }

  /**
   * Pide el rig del pack de la ranura (una vez; los bytes, de la precarga): entra en la cola de construcción
   * (fpPackQueue.js: el arma en mano primero, después las del inventario de la más nueva a la más vieja, después los
   * repuestos). Mientras tanto no se ve nada en la mano (fpPackState.fpViewFor) y al estar listo update() lo saca con su
   * clip de sacar; el viewmodel de siempre solo si la carga falla. Un pack fallido se vuelve a pedir pasada su espera.
   * @param {string} slot
   * @param {boolean} [spare] repuesto: arma del suelo cerca que aún no se tiene (prewarmPack)
   */
  ensurePack(slot, spare = false) {
    const key = this.packKeyOf(slot);
    if (!key) return null;
    const now = performance.now();
    const entry = this.packs.get(key);
    if (entry && !retryDue(entry, now)) {
      if (spare && entry.spareUntil > 0) entry.spareUntil = now + FP_SPARE_KEEP_MS;
      return entry;
    }
    // Liberado mientras se construía o esperaba (soltada y recogida otra vez): se recupera esa construcción, sin otra
    // en paralelo
    if (!entry) {
      const old = this.findEvictedBuild(key);
      if (old) {
        old.evicted = false;
        old.spareUntil = spare ? now + FP_SPARE_KEEP_MS : 0;
        this.packs.set(key, old);
        this.pumpBuilds();
        return old;
      }
    }
    const e = { key, slot, rig: null, failed: false, fails: entry?.fails || 0, retryAt: 0, evicted: false, ready: null, done: null, at: now, spareUntil: spare ? now + FP_SPARE_KEEP_MS : 0, timing: null };
    e.ready = new Promise((resolve) => {
      e.done = resolve;
    });
    this.packs.set(key, e);
    this._buildQueue.push(e);
    this.pumpBuilds();
    return e;
  }

  /** Construcción liberada (en curso o en espera) del pack `key`, para recuperarla. */
  findEvictedBuild(key) {
    for (const b of this._building) if (b.key === key && b.evicted) return b;
    for (const b of this._buildQueue) if (b.key === key && b.evicted) return b;
    return null;
  }

  /** Prioridad de construcción de una entrada (fpPackQueue.buildPriority). */
  buildPrioOf(e) {
    return buildPriority(e.key === this.packKeyOf(this.currentWeapon), e.slot === 'fists' || Boolean(this._unlocked?.[e.slot]));
  }

  /**
   * Arranca las construcciones que tocan (fpPackQueue.pickBuild / canStartBuild): una a la vez; la del arma en mano no
   * espera a una de fondo. Las liberadas que esperaban se descartan.
   */
  pumpBuilds() {
    const q = this._buildQueue;
    for (let i = q.length - 1; i >= 0; i--) {
      if (!q[i].evicted) continue;
      q[i].done(null);
      q.splice(i, 1);
    }
    for (;;) {
      const i = pickBuild(q, this._prioOf);
      if (i < 0) return;
      let urgent = false;
      for (const b of this._building) if (this.buildPrioOf(b) === BUILD_PRIO.CURRENT) urgent = true;
      if (!canStartBuild(this.buildPrioOf(q[i]), this._building.size, urgent)) return;
      const e = q.splice(i, 1)[0];
      this._building.add(e);
      this.buildPack(e).finally(() => {
        this._building.delete(e);
        this.pumpBuilds();
      });
    }
  }

  /**
   * Espera entre dos tramos de una construcción: la del arma en mano, al siguiente fotograma; una de fondo, a un momento
   * libre, y parada mientras se construye la del arma en mano.
   */
  async buildSlice(e) {
    for (;;) {
      if (this.buildPrioOf(e) === BUILD_PRIO.CURRENT) return afterFrame();
      let urgent = null;
      for (const b of this._building) if (b !== e && this.buildPrioOf(b) === BUILD_PRIO.CURRENT) urgent = b;
      if (!urgent) return idleAfterFrame();
      await urgent.ready;
    }
  }

  /**
   * Compila los programas de `root` y sube sus texturas a la GPU en tramos (una textura por tramo, `slice` entre ellos),
   * así el primer fotograma con el rig no compila ni sube nada y ningún tramo traba el juego. T: marcas de tiempo (ms).
   * @param {THREE.Object3D} root
   * @param {THREE.Texture[]} textures
   * @param {() => Promise<void>} slice
   * @param {{ compile: number, upload: number, maxSliceMs: number } | null} T
   * @param {(() => boolean) | null} cancelled
   */
  async warmRig(root, textures, slice, T, cancelled) {
    const r = this._renderer;
    if (!r?.compileAsync) return;
    await slice();
    let t0 = performance.now();
    try {
      const p = r.compileAsync(root, this.camera, this.scene);
      if (T) T.maxSliceMs = Math.max(T.maxSliceMs, performance.now() - t0);
      await p;
    } catch (err) {
      console.warn('[viewmodel] no se pudo precompilar', root.name, err?.message || err);
    }
    if (T) T.compile = Math.round(performance.now() - t0);
    t0 = performance.now();
    for (const t of textures) {
      await slice();
      if (cancelled?.()) return;
      const s = performance.now();
      r.initTexture(t);
      if (T) T.maxSliceMs = Math.max(T.maxSliceMs, performance.now() - s);
    }
    if (T) T.upload = Math.round(performance.now() - t0);
    // Primer dibujo (búferes, textura de huesos y lo que el controlador de la GPU deja para el primer uso: con la Iris Xe
    // eran 30-250 ms en el primer fotograma con el rig) en un tramo propio, no en un fotograma a la vista
    await slice();
    if (cancelled?.()) return;
    const d = this.warmDraw(root);
    if (T) {
      T.draw = Math.round(d);
      T.maxSliceMs = Math.max(T.maxSliceMs, d);
    }
  }

  /**
   * Dibuja `root` (oculto) una vez en un píxel del lienzo con la escena y la cámara del arma (los mismos programas que
   * al verse): el coste del primer dibujo queda fuera de los fotogramas a la vista. El fotograma siguiente borra el lienzo.
   * @param {THREE.Object3D} root
   * @returns {number} ms
   */
  warmDraw(root) {
    const r = this._renderer;
    if (!r?.render || r.getRenderTarget?.()) return 0;
    const t0 = performance.now();
    const vis = root.visible;
    const pivotVis = this.pivot.visible;
    const autoClear = r.autoClear;
    const scissorTest = r.getScissorTest();
    r.getViewport(_fpViewport);
    r.getScissor(_fpScissor);
    root.visible = true;
    this.pivot.visible = true;
    // Solo `root` (y las luces, para los mismos programas) en la capa del calentamiento: el resto de la escena del arma
    // (arma de la ranura, brazos del soldado) no se dibuja
    const camMask = this.camera.layers.mask;
    const lights = [];
    this.scene.traverse((o) => {
      if (o.isLight) lights.push(o);
    });
    root.traverse((o) => o.layers.enable(FP_WARM_LAYER));
    for (const l of lights) l.layers.enable(FP_WARM_LAYER);
    this.camera.layers.set(FP_WARM_LAYER);
    try {
      r.autoClear = false;
      r.setViewport(0, 0, 1, 1);
      r.setScissor(0, 0, 1, 1);
      r.setScissorTest(true);
      r.render(this.scene, this.camera);
    } catch (err) {
      console.warn('[viewmodel] dibujo de calentamiento fallido', err?.message || err);
    } finally {
      this.camera.layers.mask = camMask;
      root.traverse((o) => o.layers.disable(FP_WARM_LAYER));
      for (const l of lights) l.layers.disable(FP_WARM_LAYER);
      r.setScissorTest(scissorTest);
      r.setScissor(_fpScissor);
      r.setViewport(_fpViewport);
      r.autoClear = autoClear;
      root.visible = vis;
      this.pivot.visible = pivotVis;
    }
    return performance.now() - t0;
  }

  /**
   * Construye el rig de una entrada de la cola en tramos: bytes (caché o red), interpretar el GLB, el rig, compilar y una
   * textura por tramo (warmRig); las miras, el silenciador y el arma blanca elegidos se cuelgan antes de compilar. Anota
   * los tiempos en `e.timing` y en buildLog (bytes, parse, compile, upload, total, el tramo más largo y los programas
   * nuevos de la GPU).
   */
  async buildPack(e) {
    const t0 = performance.now();
    const r = this._renderer;
    const programs0 = r?.info?.programs?.length ?? 0;
    const T = { key: e.key, prio: this.buildPrioOf(e), start: Math.round(t0), bytes: 0, parse: 0, rig: 0, compile: 0, upload: 0, draw: 0, total: 0, maxSliceMs: 0, programsNew: 0 };
    let rig = null;
    try {
      const meta = await fpPackMeta(e.key);
      const data = await loadFpBytes(meta.file);
      T.bytes = Math.round(performance.now() - t0);
      await this.buildSlice(e);
      if (e.evicted) return;
      const t = performance.now();
      const gltf = await parseFpGltf(data);
      T.parse = Math.round(performance.now() - t);
      await this.buildSlice(e);
      if (e.evicted) return;
      const s = performance.now();
      rig = new FpPackRig(e.key, meta, gltf);
      T.rig = Math.round(performance.now() - s);
      T.maxSliceMs = Math.max(T.maxSliceMs, T.rig);
      rig.root.visible = false;
      this.pivot.add(rig.root);
      // Las miras y el silenciador elegidos para esa ranura antes de que llegara el pack; el arma blanca elegida
      if (rig.melee) this.attachMelee(rig);
      const cur = this.sightMount[e.slot];
      if (cur) rig.setSight(cur.id, (spec) => this.makeOptic(spec));
      if (this.suppressorMount[e.slot]) rig.setSuppressor(true);
      await this.warmRig(rig.root, rig.uploadTextures(), () => this.buildSlice(e), T, () => e.evicted);
      if (e.evicted) return;
      e.rig = rig;
      rig = null;
      T.total = Math.round(performance.now() - t0);
      T.maxSliceMs = Math.round(T.maxSliceMs * 10) / 10;
      T.programsNew = (r?.info?.programs?.length ?? 0) - programs0;
      e.timing = T;
      this.buildLog.push(T);
      if (this.buildLog.length > 40) this.buildLog.shift();
    } catch (err) {
      e.failed = true;
      e.retryAt = performance.now() + Math.min(PACK_RETRY_MAX_MS, PACK_RETRY_MS * 2 ** e.fails);
      e.fails++;
      console.warn(`[viewmodel] sin pack de primera persona para ${e.key} (reintento en ${Math.round((e.retryAt - performance.now()) / 1000)} s):`, err?.message || err);
    } finally {
      // Liberado mientras se construía (muerte, partida nueva, arma soltada): se descarta sin usarlo
      rig?.dispose();
      e.done(e.rig);
    }
  }

  /**
   * Arma del suelo cerca que no se tiene (main.js, unas veces por segundo): su rig se construye de fondo como repuesto,
   * así al recogerla (también si el servidor la equipa sola) sale ya. Como mucho FP_SPARE_MAX a la vez (se libera el que
   * caduca antes); cada uno caduca FP_SPARE_KEEP_MS después de la última vez que estuvo cerca (syncPacks lo libera).
   * @param {string} slot tipo del botín (la ranura)
   */
  prewarmPack(slot) {
    const key = this.packKeyOf(slot);
    if (!key || slot === 'fists' || this._unlocked?.[slot]) return;
    const now = performance.now();
    const e = this.packs.get(key);
    if (e) {
      if (e.spareUntil > 0) e.spareUntil = now + FP_SPARE_KEEP_MS;
      return;
    }
    const spares = this._spareList;
    spares.length = 0;
    for (const x of this.packs.values()) if (x.spareUntil > 0 && x.slot !== this.currentWeapon) spares.push(x);
    const k = spareToEvict(spares, FP_SPARE_MAX);
    if (k >= 0) this.releasePack(spares[k].key, spares[k]);
    spares.length = 0;
    this.ensurePack(slot, true);
  }

  /**
   * Nuestras armas que sostienen los brazos del pack (pesadas, explosivo; fpArms.usesPackArms) listas en la precarga, de
   * fondo y una por tramo: las medidas que se hacían al verlas por primera vez (agarres y miras, measureWeapon; cajas de
   * sus geometrías; dónde cuelgan los brazos del pack), programas compilados y un primer dibujo (warmDraw). Con la Iris
   * Xe el primer fotograma con la M249 en la mano tardaba ~0.5 s y con la M2 más de 1 s.
   */
  async warmHolders() {
    const r = this._renderer;
    if (!r?.compileAsync) return;
    for (const slot of this.modelKeys) {
      if (!usesPackArms(slot)) continue;
      const holder = this.models[slot];
      if (!holder || holder.userData.warmed) continue;
      await idleAfterFrame();
      try {
        this.ensureAnchors(slot);
        holder.traverse((o) => {
          if (o.geometry && !o.geometry.boundingBox) o.geometry.computeBoundingBox();
        });
        if (this.packArms && holder.userData.weaponMesh) this.packArmsAnchor(holder, slot);
        await idleAfterFrame();
        const vis = holder.visible;
        holder.visible = true;
        const p = r.compileAsync(holder, this.camera, this.scene);
        holder.visible = vis;
        await p;
        await idleAfterFrame();
        this.warmDraw(holder);
        holder.userData.warmed = true;
      } catch (err) {
        console.warn('[viewmodel] no se pudo precalentar', slot, err?.message || err);
      }
    }
    // Utilería de curarse y del mechero (se crea al primer uso): sus materiales compilados y dibujados una vez
    if (this._propsWarmed) return;
    this._propsWarmed = true;
    await idleAfterFrame();
    const props = new THREE.Group();
    for (const m of [_healMat, _kitMat.red, _kitMat.white, _lighterMat, _flameMat.outer, _flameMat.inner]) props.add(new THREE.Mesh(_kitGeo, m));
    props.visible = false;
    this.camera.add(props);
    try {
      await r.compileAsync(props, this.camera, this.scene);
      await idleAfterFrame();
      this.warmDraw(props);
    } catch (err) {
      console.warn('[viewmodel] no se pudo precalentar la utilería', err?.message || err);
    }
    props.removeFromParent();
  }

  /**
   * Programas de la GPU de los packs que aún no tienen rig (en la precarga del lobby, de fondo y sin construcciones en
   * curso): cada uno se interpreta, se compila sin subir texturas y se libera conservando sus materiales (fpPackRig
   * dispose(true)); el rig de verdad, al recoger el arma, reutiliza esos programas en vez de compilarlos.
   */
  async warmPrograms() {
    const r = this._renderer;
    if (!r?.compileAsync) return;
    const meta = await loadMeta();
    for (const key in meta.slots) {
      if (!hasFpPack(key) || this.packs.has(key)) continue; // con rig (o construyéndose): sus programas ya están
      while (this._building.size || this._buildQueue.length) await nextIdle();
      try {
        const m = meta.slots[key];
        const data = await loadFpBytes(m.file);
        await nextIdle();
        const gltf = await parseFpGltf(data);
        await nextIdle();
        const rig = new FpPackRig(key, m, gltf);
        rig.root.visible = false;
        this.pivot.add(rig.root);
        await nextIdle();
        await r.compileAsync(rig.root, this.camera, this.scene);
        await nextIdle();
        // Primer dibujo con texturas de 1 píxel (los mismos programas; nada que subir): lo que el controlador de la GPU
        // prepara en el primer dibujo de cada malla (formatos de vértices del pack) queda hecho para el rig de verdad
        const textures = rig.textures();
        _fpBlankTex ??= new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        _fpBlankTex.needsUpdate = true;
        for (const mat of rig.materials) for (const k of FP_MAP_KEYS) if (mat[k]) mat[k] = _fpBlankTex;
        this.warmDraw(rig.root);
        for (const mat of rig.dispose(true)) this._programKeep.push(mat);
        for (const t of textures) {
          t.image?.close?.();
          t.dispose();
        }
      } catch (err) {
        console.warn('[viewmodel] no se pudieron precalentar los programas de', key, err?.message || err);
      }
      await nextIdle();
    }
  }

  /**
   * Estado de la carga del pack `key` (fpPackState.fpViewFor): un pack que ya falló una vez cuenta como fallido también
   * mientras se reintenta (se ve el de siempre hasta que llegue).
   * @param {string | null} key
   * @returns {'ready' | 'loading' | 'failed'}
   */
  packStatus(key) {
    const e = key ? this.packs.get(key) : null;
    if (e?.rig) return 'ready';
    return e && (e.failed || e.fails > 0) ? 'failed' : 'loading';
  }

  /** Estado de la carga de los brazos del pack (como packStatus). @returns {'ready' | 'loading' | 'failed'} */
  armsStatus() {
    if (this.packArms) return 'ready';
    return this._packArmsFails > 0 ? 'failed' : 'loading';
  }

  /** Rig del pack de la ranura en mano, si ya cargó. */
  currentRig() {
    return this.packs.get(this.packKeyOf(this.currentWeapon))?.rig || null;
  }

  /** ¿Se dibuja el arma de la ranura (con los brazos del pack o los del soldado) según lo último dibujado? */
  holderShown() {
    const v = this._fpView;
    return v === 'arms' || v === 'legacy' || v === 'swap';
  }

  /**
   * Precarga en segundo plano (main.js, ya en el lobby, antes de la primera partida): los brazos del pack (explosivos,
   * pesadas, curarse) y el pack del arma blanca elegida (todos empiezan con ella) construidos y con sus shaders
   * compilados; después los bytes de los demás packs (fpPackRig.prefetchFpFiles), uno tras otro y cediendo el hilo entre
   * cada paso. Los rigs de las armas de fuego se construyen desde memoria al recogerlas (syncPacks) y se liberan al
   * soltarlas; los bytes se quedan. Una sola vez.
   * @param {THREE.WebGLRenderer} [renderer] para precompilar (si no, el del primer render)
   * @returns {Promise<number>} bytes de los GLB precargados
   */
  preloadPacks(renderer) {
    if (renderer) this._renderer = renderer;
    this._preload ??= (async () => {
      await this.ensurePackArms();
      await this.warmHolders();
      await nextIdle();
      const melee = this.packKeyOf('fists');
      if (melee) await this.ensurePack('fists')?.ready;
      await nextIdle();
      const bytes = await prefetchFpFiles(melee ? [melee] : []);
      await this.warmPrograms();
      this._preloadFails = 0;
      return bytes;
    })().catch((err) => {
      // packs.json no llegó: se reintenta con espera creciente (lo ya construido se conserva)
      this._preloadFails++;
      const wait = Math.min(PACK_RETRY_MAX_MS, PACK_RETRY_MS * 2 ** (this._preloadFails - 1));
      console.warn(`[viewmodel] precarga de packs incompleta (reintento en ${Math.round(wait / 1000)} s):`, err?.message || err);
      setTimeout(() => {
        this._preload = null;
        this.preloadPacks();
      }, wait);
      return 0;
    });
    return this._preload;
  }

  /**
   * Packs según las armas que se tienen (cada instantánea del servidor): se pide el de cada ranura recogida (a la cola,
   * la más nueva antes) y se guardan los de todas las que se tienen (a ellas se cambiará); se libera el de las que ya no
   * se tienen (soltada, muerte, partida nueva) y los repuestos caducados (fpPackQueue.keepPack). El de la mano no se toca.
   * @param {Record<string, boolean>} unlocked
   */
  syncPacks(unlocked) {
    if (!unlocked) return;
    this._unlocked = unlocked;
    for (const slot in unlocked) {
      if (!unlocked[slot]) continue;
      const key = this.packKeyOf(slot);
      if (key && !this.packs.has(key)) this.ensurePack(slot);
    }
    const now = performance.now();
    for (const [key, entry] of this.packs) {
      // El arma blanca (fists) siempre se tiene; sí se libera el pack de una que ya no es la elegida (otra apariencia)
      const owned = entry.slot === 'fists' || Boolean(unlocked[entry.slot]);
      if (owned) entry.spareUntil = 0; // un repuesto recogido pasa a ser del inventario
      if (keepPack(owned, entry.slot === this.currentWeapon, entry.spareUntil, now) && this.packKeyOf(entry.slot) === key) continue;
      this.releasePack(key, entry);
    }
    this.pumpBuilds();
  }

  /** Libera el pack `key` de packs.json (si aún carga, se libera al llegar). */
  releasePack(key, entry = this.packs.get(key)) {
    if (!entry) return;
    this.packs.delete(key);
    entry.evicted = true;
    if (!entry.rig) return;
    if (this.activePack === entry.rig) this.showPack(null);
    entry.rig.dispose();
    entry.rig = null;
  }

  /**
   * Calidad baja (preset lowDetail): el arma en mano sin mapa de entorno, con el cielo calculado (fpWeaponMaterial.js);
   * los brazos no cambian (tarea 9). Al cambiar se recompilan ya los shaders de la escena del arma (si no, el primer
   * fotograma con cada arma se trabaría).
   * @param {boolean} on
   */
  setLowDetail(on) {
    if (!setFirstPersonLowDetail(on)) return;
    const r = this._renderer;
    if (r?.compileAsync) r.compileAsync(this.scene, this.camera).catch(() => {});
  }

  /** Promesa que se resuelve con el rig del pack de la ranura (o null si no tiene o no cargó). Para el arnés. */
  whenPackReady(slot) {
    return this.ensurePack(slot)?.ready ?? Promise.resolve(null);
  }

  /**
   * Muestra el rig del pack (o ninguno) en lugar de brazos + arma de la ranura actual: el clip arranca limpio y la
   * cámara del arma toma el campo de visión del rig.
   * @param {import('./fpPackRig.js').FpPackRig | null} rig
   */
  showPack(rig) {
    const prev = this.activePack;
    if (prev && prev !== rig) {
      prev.root.visible = false;
      if (prev.flash) prev.flash.visible = false;
      // El arma de la ranura (pack quitado sin cambiar de arma) la vuelve a mostrar update() si toca (fpViewFor)
    }
    this.activePack = rig;
    if (rig) {
      rig.root.visible = true;
      rig.equip();
      const holder = this.models[rig.slot];
      if (holder) holder.visible = false;
    }
    const fov = rig ? rig.fov : FP_FOV;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Modelo de la mira con materiales de primera persona (el mismo que se monta en las armas del juego). */
  makeOptic(spec) {
    return applyFirstPersonMaterials(createMountedOptic(spec) || buildOptic(spec), true);
  }

  buildArmedRig(weaponId, variantId) {
    const holder = new THREE.Group();
    // Arma con la apariencia elegida por el jugador (la misma que ven los demás en tercera persona)
    const weapon = createWeaponVariantMesh(weaponId, variantId);
    applyFirstPersonMaterials(weapon); // PBR con brillo solo en la mano (fpWeaponMaterial.js)
    weapon.rotation.y = Math.PI;
    holder.add(weapon);
    const normalized = Boolean(weapon.userData.isNormalizedModel);
    if (!normalized) weapon.scale.setScalar(1.15); // armas procedurales v1: escala histórica de primera persona
    if (normalized && weaponId === 'fists' && weapon.userData.muzzleTip) {
      // Armas blancas: hoja un poco hacia arriba para que se vea entera en la esquina inferior derecha
      // (orden XYZ: tras el giro de 180° la inclinación positiva levanta la punta)
      weapon.rotation.set(0.95, Math.PI - 0.35, 0);
      holder.userData.hipPos = new THREE.Vector3(0.2, -0.2, -0.36);
    }
    if (normalized && weaponId === 'throwable') {
      // Explosivo en la mano derecha, abajo a la derecha (sin mira: se lanza en arco)
      weapon.rotation.set(0.4, Math.PI - 0.5, 0);
      holder.userData.hipPos = new THREE.Vector3(0.2, -0.17, -0.36);
    } else if (normalized && weaponId !== 'fists') {
      // El origen está en la empuñadura: se adelanta el arma para que la culata no invada la cámara y en ADS la
      // línea de mira (eje del cañón + alza) queda exactamente en el centro de la pantalla
      const fwd = FP_FORWARD[weaponId] ?? 0.12;
      weapon.position.z = -fwd;
      const sightY = weapon.userData.muzzleTip.position.y + (FP_SIGHT_ABOVE_BORE[weaponId] ?? FP_SIGHT_ABOVE_BORE_LONG);
      holder.userData.adsPos = new THREE.Vector3(0, -sightY, FP_ADS_Z[weaponId] ?? -0.24);
    }
    holder.userData.weaponMesh = weapon;
    return holder;
  }

  /** Cambia la apariencia de las armas de primera persona (solo reconstruye las ranuras que cambiaron). */
  setWeaponSkins(skins) {
    if (this.skins.throwable !== skins?.throwable) this.restorePin();
    for (const k of this.modelKeys) {
      if (this.skins[k] === skins?.[k]) continue;
      const old = this.models[k];
      this.setSight(k, 'iron'); // la mira es compartida: se quita antes de liberar el arma
      this.setSuppressor(k, false);
      // Utilería de geometría compartida colgada del arma (cargador y caja de recarga): fuera antes de liberarla
      const om = old.userData.weaponMesh;
      if (this.propMag?.parent === om) this.propMag.removeFromParent();
      if (om?.userData.rocket) om.userData.rocket.prop.removeFromParent();
      disposeWeaponMesh(old.userData.weaponMesh, isSharedArmasV1Geometry);
      old.removeFromParent();
      const fresh = this.buildArmedRig(k, skins?.[k]);
      fresh.visible = k === this.currentWeapon && !this.activePack && this.holderShown();
      this.models[k] = fresh;
      this.pivot.add(fresh);
    }
    const meleeBefore = this.skins.fists;
    this.skins = { ...DEFAULT_WEAPON_SKINS, ...(skins || {}) };
    if (this.skins.fists !== meleeBefore) this.onMeleeSkinChange();
  }

  /**
   * Otra arma blanca en la ranura fists: con el mismo pack se cambia el modelo en la mano; con otro se quita el anterior
   * y se pide el nuevo (ya precargado si está en la mano o desde la precarga: siempre se tiene; mientras carga, nada).
   */
  onMeleeSkinChange() {
    const key = this.packKeyOf('fists');
    for (const [k, entry] of this.packs) {
      if (entry.slot !== 'fists') continue;
      if (k === key) {
        if (entry.rig) this.attachMelee(entry.rig);
      } else {
        this.releasePack(k, entry);
      }
    }
    if (this._preload || this.currentWeapon === 'fists') this.ensurePack('fists');
  }

  /**
   * Arma blanca elegida en la mano del pack: su entrada de fpMelee.js y su modelo (la misma apariencia que ven los
   * demás) con materiales de primera persona, o el arma del propio pack; el anterior se libera como las armas de la ranura.
   * @param {import('./fpPackRig.js').FpPackRig} rig
   */
  attachMelee(rig) {
    const entry = meleeFor(this.skins.fists);
    if (!entry) return;
    // El cuchillo del propio pack (fpMelee: model null) ya está en su mano
    if (!entry.model) {
      rig.setMelee(entry, null);
      return;
    }
    const model = createWeaponVariantMesh('fists', this.skins.fists);
    applyFirstPersonMaterials(model);
    rig.setMelee(entry, model, (m) => disposeWeaponMesh(m, isSharedArmasV1Geometry));
  }

  setShirtColor(hex) {
    this.arms?.setTint(hex);
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setWeapon(weaponId, instant = false) {
    const key = this.models[weaponId] ? weaponId : 'fists';
    if (this.currentWeapon === key) return;
    if (!instant) {
      this.equipBlend = 0;
      this._equipS.value = 0;
      this._equipS.vel = 0;
    }
    this.resetThrow();
    this.restorePin();
    this.reloadBlend = 0;
    this._reloadS.value = 0;
    this._reloadS.vel = 0;
    if (this.propMag) this.propMag.visible = false;
    this.currentWeapon = applyActiveWeaponVisibility(this.models, this.modelKeys, this.currentWeapon, key);
    // Pack animado de la ranura: si ya cargó se ve en lugar de brazos + arma; si no, se pide y mientras tanto nada (ni el
    // arma ni los brazos de siempre: fpViewFor); lo mismo con los brazos del pack de las armas sin pack propio
    const entry = this.ensurePack(key);
    this.showPack(entry?.rig || null);
    if (usesPackArms(key)) this.ensurePackArms();
    this.pumpBuilds(); // el del arma en mano (quizá ya en la cola) va primero
    const packKey = this.packKeyOf(key);
    this._fpView = this.activePack ? 'pack' : fpViewFor(Boolean(packKey), this.packStatus(packKey), usesPackArms(key), this.armsStatus());
    this.models[key].visible = this.holderShown();
  }

  addMouseSway(dx, dy) {
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.00014));
    this.swayY = Math.max(-0.035, Math.min(0.035, this.swayY + dy * 0.00014));
  }

  /** @param {string} weaponId @param {boolean} [suppressed] con silenciador no hay fogonazo */
  triggerFire(weaponId, suppressed = false) {
    if (weaponId === 'throwable') return; // el gesto de lanzar lo llevan beginThrow / releaseThrowNow (fpThrow.js)
    if (weaponId === 'fists') {
      // Pack del arma blanca: el siguiente golpe es un clip del pack (fpMelee.js); si no, el golpe por código
      if (this.activePack?.slot === 'fists' && this.activePack.attack()) return;
      this.meleeProgress = 0.001;
      // Siguiente golpe distinto al anterior (tajo, revés, estocada)
      const n = MELEE_SWINGS.length;
      this.meleeSwing = ((this.meleeSwing ?? -1) + 1 + (Math.random() < 0.35 ? 1 : 0)) % n;
      return;
    }
    const recoilScale =
      weaponId === 'shotgun' || weaponId === 'sniper'
        ? 0.085
        : weaponId === 'revolver'
        ? 0.068
        : weaponId === 'smg'
        ? 0.032
        : weaponId === 'assault_rifle'
        ? 0.042
        : 0.05;
    // Pack animado: su clip de disparo (o el cerrojo por código) y el retroceso por código escalado (el M4 ya trae el golpe)
    const pack = this.activePack?.slot === weaponId ? this.activePack : null;
    if (pack) pack.fire();
    const recoilK = pack ? pack.view.recoil : 1;
    const cyc = pack ? null : FP_CYCLE[weaponId];
    if (cyc) {
      this.cycleT = 1e-4;
      this.cycleKind = cyc.kind;
      this.cycleDur = cyc.dur;
    }
    this.recoilZ = Math.min(0.12, this.recoilZ + recoilScale * recoilK);
    this.recoilPitch = Math.min(0.22, this.recoilPitch + recoilScale * 1.1 * recoilK);
    this.flashTimer = suppressed ? 0 : 0.035; // uno o dos fotogramas, como un fogonazo real
    this.flashJitter = 0.75 + Math.random() * 0.5;
  }

  /**
   * Seguro de la granada: al empezar a cocinar, la mano de apoyo va a la anilla, tira de ella y el pasador sale y cae
   * (en la escena del arma, con gravedad); después la mano baja. Deja en this.pinHand dónde va la muñeca izquierda
   * (mundo) mientras dura. Las granadas sin pasador (bombas de mecha, molotov) no lo hacen.
   */
  updatePinPull(dt, wMesh) {
    const cooking = Boolean(this.cooking);
    // Pasador de la granada en mano (si ya salió, el que va en la mano o cayendo)
    const pin = wMesh?.getObjectByName(GRENADE_PIN_NAME) || null;
    // Al empezar a mantener, o al lanzar con un clic rápido sin haberla quitado (fpThrow.beginThrow)
    if (((cooking && !this._wasCooking && !(this.throwPlan && this.throwClock >= 0)) || this._pinStartPending) && pin && !this.pinFall && !(this.pinT > 0)) {
      this.pinT = 1e-4;
      this.pinObj = pin;
      pin.userData.home ??= { parent: pin.parent, pos: pin.position.clone(), quat: pin.quaternion.clone() };
    }
    this._wasCooking = cooking;
    this._pinStartPending = false;
    // Pasador cayendo (en el espacio de la cámara del arma, que es la escena del viewmodel)
    if (this.pinFall) {
      const f = this.pinFall;
      f.t += dt;
      f.vel.y -= 9.8 * dt;
      f.obj.position.addScaledVector(f.vel, dt);
      f.obj.rotation.x += dt * 9;
      f.obj.rotation.z += dt * 5;
      if (f.t > 0.9) f.obj.visible = false;
    }
    if (!(this.pinT > 0) || !this.pinObj) return;
    // Lanzando con la anilla a medias: lo que falta, comprimido (throwMotion.planThrow cuenta con ello)
    this.pinT += dt / (this.throwPlan ? THROW_TIMING.quickPinS : PIN_PULL_DUR);
    const t = this.pinT;
    if (t >= 1) {
      this.pinT = 0;
      return;
    }
    // Anilla en el espacio de la cámara (mientras sigue en la granada)
    this.camera.updateMatrixWorld(true);
    if (!this.pinFall) {
      // Centro de la anilla: el de la caja del pasador (sus mallas fusionadas tienen el origen en la granada)
      this.pinObj.updateWorldMatrix(true, true);
      (this._pinBox ??= new THREE.Box3()).setFromObject(this.pinObj).getCenter(_fpPinW);
      this.camera.worldToLocal(_fpPinW);
      this.pinRingCam = (this.pinRingCam || new THREE.Vector3()).copy(_fpPinW);
    }
    const ringCam = this.pinRingCam;
    // Muñeca: abajo a la izquierda de la anilla, con los dedos llegando a ella; tirón hacia la izquierda
    const reach = smoothStep(0, 0.42, t);
    const pull = smoothStep(0.42, 0.68, t);
    const away = smoothStep(0.7, 1, t);
    _fpPinOff.set(-0.15 - pull * 0.1, -0.045 - pull * 0.03, 0.01 + pull * 0.02);
    _fpPinW.copy(ringCam).add(_fpPinOff);
    const handCam = _fpPinOff.lerpVectors(FP_LEFT_REST, _fpPinW, reach * (1 - away));
    this.pinHand = this.camera.localToWorld((this._pinHandW ??= new THREE.Vector3()).copy(handCam));
    // El pasador sale con la mano (sigue a la muñeca durante el tirón) y, al soltarlo, cae
    if (pull > 0.05 && !this.pinFall) {
      this.camera.attach(this.pinObj);
      this.pinFall = { obj: this.pinObj, vel: new THREE.Vector3(), t: -1, pos0: this.pinObj.position.clone(), hand0: handCam.clone() };
    }
    const f = this.pinFall;
    if (f && f.t < 0) {
      f.obj.position.copy(f.pos0).add(handCam).sub(f.hand0);
      if (pull >= 1) {
        f.t = 0;
        f.vel.set(-0.35, 0.2, 0.1);
      }
    }
  }

  /** Devuelve el pasador a su granada (la siguiente que se saca lo lleva puesto). */
  restorePin() {
    const obj = this.pinObj;
    this.lightT = -1; // el siguiente explosivo sale apagado
    this.pinT = 0;
    this.pinFall = null;
    if (!obj?.userData.home) return;
    const h = obj.userData.home;
    h.parent.add(obj);
    obj.position.copy(h.pos);
    obj.quaternion.copy(h.quat);
    obj.rotation.setFromQuaternion(h.quat);
    obj.visible = true;
  }

  /**
   * Distancia libre entre la cámara y la culata en cadera y al apuntar. Se calcula UNA vez por modelo, la primera vez
   * que se muestra (así el modelo ya está cargado) a partir de su caja envolvente, y desplaza el arma hacia delante
   * lo justo para que ninguna variante atraviese el plano cercano ni tape el centro de la vista.
   */
  solveClearance(holder, weaponId) {
    const ud = holder.userData;
    if (ud.clearanceDone) return;
    ud.clearanceDone = true;
    ud.zShiftHip = 0;
    ud.zShiftAds = 0;
    const mesh = ud.weaponMesh;
    if (!mesh || this.models.fists === holder || this.models.throwable === holder) return;
    holder.updateMatrixWorld(true);
    _fpBox.setFromObject(holder);
    if (!Number.isFinite(_fpBox.max.z)) return;
    const rear = _fpBox.max.z; // punto del arma más cercano a la cámara (en el espacio del pivote del arma)
    const hip = ud.hipPos ? ud.hipPos.z : hipPose(weaponId).pos?.[2] ?? -0.34;
    const ads = ud.adsPos ? ud.adsPos.z : -0.35;
    ud.zShiftHip = Math.max(0, hip + rear - -FP_MIN_CLEARANCE_HIP);
    // Con la línea de mira calculada (applyAds) el alivio del ojo ya garantiza el despeje
    ud.zShiftAds = ud.anchors ? 0 : Math.max(0, ads + rear - -FP_MIN_CLEARANCE_ADS);
  }

  /**
   * Mide el arma (una vez) con sus mallas reales: altura/posición del alza y del riel, empuñadura y apoyo de la mano de
   * soporte (weaponAnchors.js). Con eso se calcula la pose de apuntado de CUALQUIER variante.
   */
  ensureAnchors(weaponId) {
    const holder = this.models[weaponId];
    const ud = holder?.userData;
    if (!ud || ud.anchorsDone || !ud.weaponMesh || weaponId === 'fists' || weaponId === 'throwable') return ud?.anchors || null;
    ud.anchorsDone = true;
    // measureWeapon lanza rayos contra todos los triángulos del modelo (M2 .50: ~1 s con la Iris Xe): con un árbol de
    // cajas temporal (three-mesh-bvh, raycastAccel.js) da lo mismo en milisegundos; los árboles creados aquí se liberan
    ud.anchors = withTempBoundsTrees(ud.weaponMesh, () => measureWeapon(ud.weaponMesh, weaponId));
    this.applyAds(weaponId);
    return ud.anchors;
  }

  /**
   * Pose de apuntado: el OJO (origen de la cámara) queda exactamente sobre el eje de la mira (alza o eje óptico de la
   * óptica montada), centrado, y a una distancia detrás de ella (alivio del ojo) que nunca mete la cámara en el arma.
   */
  applyAds(weaponId) {
    const holder = this.models[weaponId];
    const ud = holder.userData;
    const a = ud.anchors;
    if (!a) return;
    const mount = this.sightMount[weaponId];
    const relief = EYE_RELIEF[weaponId] ?? 0.14;
    let eyeY = a.lineY;
    let eyeZ = a.rearSightZ - relief;
    // Distancia del ojo a lo primero que se mira (alza u óptica): lo que quede más cerca se recorta al apuntar
    let sightDist = relief;
    if (mount) {
      const ob = mount.obj;
      // Asiento (opticMount.js): base sobre el riel o la montura y adelanto de las miras largas
      eyeY = a.sightTop + (mount.liftLocal ?? 0) + (ob.userData.belowLocal ?? ob.userData.below);
      sightDist = ob.userData.reliefLocal ?? relief;
      eyeZ = a.mountZ + (mount.alongLocal ?? 0) - (ob.userData.rearLocal ?? ob.userData.rear) - sightDist;
    }
    // La culata o el cajón nunca por encima del ojo en el tramo entre el ojo y la mira. Con la línea de mira conocida
    // (ironSights.js) no se adelanta el ojo: lo que quede entre el ojo y el alza (la culata) se recorta (adsNear)
    let guard = a.fixedLine ? 99 : 0;
    while (guard++ < 12) {
      let worst = -Infinity;
      const limit = (mount ? a.mountZ + (mount.alongLocal ?? 0) - (mount.obj.userData.rearLocal ?? mount.obj.userData.rear) : a.rearSightZ) - 0.005;
      for (let z = eyeZ; z < limit; z += 0.01) {
        const t = a.topAt(z);
        if (Number.isFinite(t) && t > worst) worst = t;
      }
      if (worst < eyeY - 0.018) break;
      eyeZ += 0.02;
    }
    const mesh = ud.weaponMesh;
    mesh.updateMatrix();
    _fpV.set(a.sightX, eyeY, eyeZ).applyMatrix4(mesh.matrix);
    ud.adsPos = (ud.adsPos || new THREE.Vector3()).set(-_fpV.x, -_fpV.y, -_fpV.z);
    // Mira doble: segunda pose con el ojo a la altura del micro punto rojo montado encima de la óptica
    const piggyY = mount?.obj.userData.piggyYLocal;
    if (piggyY) {
      _fpV.set(a.sightX, eyeY + piggyY, eyeZ).applyMatrix4(mesh.matrix);
      ud.adsPosAlt = (ud.adsPosAlt || new THREE.Vector3()).set(-_fpV.x, -_fpV.y, -_fpV.z);
    } else {
      ud.adsPosAlt = null;
    }
    ud.zShiftAds = 0;
    // Plano cercano de la cámara al apuntar: un poco antes del alza/óptica (la culata y el cajón pegados al ojo no
    // tapan la vista, como en los shooters modernos). Con ópticas de poca distancia de ojo queda casi en 1 cm.
    const s = mesh.scale.x || 1;
    ud.adsNear = Math.max(FP_NEAR, Math.min(0.2, sightDist * s - 0.035));
    // Punto de la mira a sightDist delante del ojo: el plano cercano retrocede lo que se acerca al ojo (render)
    if (!ud.sightRef) {
      ud.sightRef = new THREE.Object3D();
      ud.sightRef.name = 'fp_sight_ref';
      mesh.add(ud.sightRef);
    }
    ud.sightRef.position.set(a.sightX, eyeY, eyeZ + sightDist);
    ud.adsRelief = sightDist * s;
  }

  /**
   * Boca del arma de primera persona en el mundo: donde se ve el fogonazo del viewmodel (o la tapa del silenciador),
   * llevada de la escena del arma a la del juego por su posición en pantalla (otro FOV), a la misma profundidad.
   * @param {THREE.Vector3} out
   * @param {THREE.PerspectiveCamera} worldCamera cámara del juego
   * @returns {THREE.Vector3|null} null si no hay arma de fuego a la vista
   */
  getMuzzleWorld(out, worldCamera) {
    const pack = this.activePack;
    if (pack) {
      // Boca (o tapa del silenciador) del arma del pack, que sigue al clip
      if (!this.pivot.visible || !pack.muzzle) return null;
      pack.getMuzzleWorld(_fpMuzzle);
      this.camera.worldToLocal(_fpMuzzle);
      return projectViewmodelPoint(_fpMuzzle, this.camera, worldCamera, Math.max(0.3, -_fpMuzzle.z), out);
    }
    const mesh = this.models[this.currentWeapon]?.userData.weaponMesh;
    if (!mesh || this.currentWeapon === 'fists' || !this.pivot.visible || this._fpView === 'wait') return null;
    const sup = this.suppressorMount[this.currentWeapon];
    if (sup) {
      // Tapa frontal del silenciador (userData.capZ del modelo, escalado por su largo)
      _fpMuzzle.set(0, 0, sup.userData.capZ);
      sup.localToWorld(_fpMuzzle);
    } else {
      const src = mesh.userData.muzzleFlash || mesh.userData.muzzleTip;
      if (!src) return null;
      src.getWorldPosition(_fpMuzzle);
    }
    this.camera.worldToLocal(_fpMuzzle);
    return projectViewmodelPoint(_fpMuzzle, this.camera, worldCamera, Math.max(0.3, -_fpMuzzle.z), out);
  }

  /**
   * Demora (s) de la vaina de un disparo con el pack en mano (al bombear, al echar atrás el cerrojo, tras la vaina que
   * anima el propio pack); null sin pack o sin instante medido (world/gunFx.js usa la de siempre). packCasing.js
   * @param {string} weaponId
   * @returns {number | null}
   */
  casingDelay(weaponId) {
    const pack = this.activePack?.slot === weaponId ? this.activePack : null;
    if (!pack) return null;
    const cycle = pack.view?.cycleFire ? (WEAPONS[weaponId]?.fireRateMs || 0) / 1000 : 0;
    return packCasingDelay(weaponId, pack.clips, cycle, pack.firePlayed !== false);
  }

  /**
   * Progreso de la recarga en curso (0..1) en que el pack expulsa los casquillos (revólver: el extractor de
   * `reload_open`); null sin pack o si la recarga no va por fases.
   * @param {string} weaponId
   * @returns {number | null}
   */
  casingDropProgress(weaponId) {
    const pack = this.activePack?.slot === weaponId ? this.activePack : null;
    if (!pack?.state?.reloading) return null;
    return packCasingDropProgress(weaponId, pack.state.phases, pack.clips);
  }

  /**
   * Compila de antemano los materiales de las miras y del silenciador GLB (mapa, entorno y clave fp_weapon_v2, y el
   * caucho a doble cara): sin esto el primer arma con mira recogida colgaba el juego al compilar sus shaders. Los objetos
   * ocultos también se compilan (ver warmUpGpu en core/quality.js). Se llama con los GLB ya cargados; una sola vez.
   */
  addWarmUpAttachments() {
    if (this._warmGroup) return;
    const group = new THREE.Group();
    group.visible = false;
    for (const id of ['red_dot', 'x1_5']) {
      const spec = SIGHTS[id];
      const optic = createMountedOptic(spec) || buildOptic(spec);
      if (optic) group.add(applyFirstPersonMaterials(optic, true));
    }
    group.add(applyFirstPersonMaterials(createSuppressorModel('rifle'), true));
    this._warmGroup = group;
    this.scene.add(group);
  }

  /** Enrosca (o quita) el silenciador en la boca del cañón del arma indicada: solo cambia al cambiar de estado. */
  setSuppressor(weaponId, on) {
    this.packs.get(weaponId)?.rig?.setSuppressor(on); // el pack de la ranura lleva el suyo (solo cambia si cambió)
    const cur = this.suppressorMount[weaponId];
    if (Boolean(cur) === Boolean(on)) return;
    if (cur) {
      cur.removeFromParent();
      delete this.suppressorMount[weaponId];
    }
    const mesh = on ? this.models[weaponId]?.userData.weaponMesh : null;
    if (!mesh) return;
    // En el centro de la boca del cañón (medido una vez por modelo), enroscado 1 cm sobre ella
    if (mesh.userData.boreFront === undefined) mesh.userData.boreFront = measureBoreFront(mesh);
    const front = mesh.userData.boreFront;
    if (!front) return;
    const obj = applyFirstPersonMaterials(createSuppressorModel(weaponId), true);
    // A tamaño real aunque el arma esté escalada
    mesh.updateWorldMatrix(true, false);
    const k = 1 / (mesh.getWorldScale(_fpV).x || 1);
    obj.scale.multiplyScalar(k);
    obj.position.set(front.x, front.y, front.z - 0.01 * k);
    mesh.add(obj);
    this.suppressorMount[weaponId] = obj;
  }

  /** Monta (o quita) el modelo de la mira en el arma indicada: solo cambia al cambiar de mira. */
  setSight(weaponId, sightId) {
    // El pack de la ranura monta la suya en su riel (solo cambia si cambió)
    this.packs.get(weaponId)?.rig?.setSight(sightId, (spec) => this.makeOptic(spec));
    const cur = this.sightMount[weaponId];
    if ((cur?.id ?? 'iron') === sightId) return;
    const holder = this.models[weaponId];
    const mesh = holder?.userData.weaponMesh;
    if (cur) {
      cur.obj.removeFromParent();
      cur.mount?.removeFromParent();
      disposeOpticModel(cur.obj);
      delete this.sightMount[weaponId];
    }
    // El francotirador trae su óptica de fábrica (la nocturna solo cambia la imagen): no se monta otra encima
    if (!mesh || weaponId === 'fists' || weaponId === 'throwable' || weaponId === 'sniper') return;
    this.ensureAnchors(weaponId);
    const a = holder.userData.anchors;
    if (!a) return;
    if (sightId !== 'iron') {
      const spec = SIGHTS[sightId];
      const obj = applyFirstPersonMaterials(createMountedOptic(spec) || buildOptic(spec), true);
      // A tamaño real aunque el arma esté escalada: las medidas de la mira pasan al espacio del arma
      mesh.updateWorldMatrix(true, false);
      const k = 1 / (mesh.getWorldScale(_fpV).x || 1);
      obj.scale.setScalar(k);
      obj.userData.belowLocal = obj.userData.below * k;
      obj.userData.rearLocal = obj.userData.rear * k;
      // Pistola y revólver con óptica: también a medio brazo (EYE_RELIEF); con los 14-16 cm de la óptica los
      // antebrazos subían en vertical y los guantes tapaban la corredera
      const handgun = weaponId === 'pistol' || weaponId === 'revolver';
      obj.userData.reliefLocal = Math.max(spec.eyeReliefM || 0.14, handgun ? EYE_RELIEF[weaponId] : 0) * k;
      if (obj.userData.piggyY) obj.userData.piggyYLocal = obj.userData.piggyY * k;
      // Asiento de la variante (opticMount.js: la M249 con su riel en la tapa de alimentación); sin asiento, en el
      // centro del riel medido como siempre
      const seat = opticSeat(this.skins[weaponId], obj.userData.rear);
      const liftLocal = seat.lift * k;
      const alongLocal = seat.along * k;
      obj.position.set(a.sightX, a.sightTop + liftLocal + obj.userData.belowLocal, a.mountZ + alongLocal);
      mesh.add(obj);
      let mount = seat.mount ? createOpticMount(seat.mount) : null;
      if (mount) {
        mount = applyFirstPersonMaterials(mount, true);
        mount.scale.setScalar(k);
        // Con base (opticMount: AK-47 y escopeta 870 de nuestros modelos), la montura sube sobre el lomo real del arma
        mount.position.set(a.sightX, a.sightTop + seatBase(this.skins[weaponId]) * k, a.mountZ);
        mesh.add(mount);
      }
      this.sightMount[weaponId] = { id: sightId, obj, mount, liftLocal, alongLocal, adsAddMs: spec.adsTimeAddMs || 0, adsHide: opticParts(obj)?.adsHide || null };
    }
    // Miras abatibles: plegadas con óptica, levantadas sin ella
    setIronSightsFolded(mesh, sightId !== 'iron');
    this.applyAds(weaponId);
  }

  /** Cargador de utilería que sale del arma en la recarga (se crea al primer uso y se reutiliza). */
  getPropMag() {
    if (!this.propMag) {
      this.propMag = new THREE.Group();
      const body = new THREE.Mesh(_propGeo.mag, _propMat.mag);
      const tip = new THREE.Mesh(_propGeo.tip, _propMat.tip);
      tip.position.y = 0.07;
      this.propMag.add(body, tip);
      this.propMag.visible = false;
    }
    return this.propMag;
  }

  update(dt, info) {
    this._dt = dt;
    // M2 emplazada (tarea 18, fpMount.js): el arma es la del mundo en su trípode; solo los brazos, en sus empuñaduras
    if (info.visible && info.mount) {
      this.pivot.visible = false;
      this.flashLight.intensity = 0;
      this.hideFlames();
      this.hideMedkit();
      if (!this.solvePackMount(dt, info)) this.hideDrive();
      return;
    }
    // Conduciendo: sin arma, las dos manos en el volante, el manubrio o los mandos del helicóptero (fpDrive.js, brazos
    // del pack con la ropa del personaje); los del soldado solo si arms.glb no cargó
    if (info.visible && info.driving) {
      this.pivot.visible = false;
      this.flashLight.intensity = 0;
      this.hideFlames();
      this.hideMedkit();
      if (!this.solvePackDrive(dt, info)) {
        this.hideDrive();
        this.solveDriveArms(info);
      }
      return;
    }
    // Al bajar: los brazos sueltan los mandos y bajan fuera de la vista (fpDrive.stepDriveExit) y después el arma sube
    // desde abajo
    if (this._driveArmsShown) {
      const fov = this.activePack ? this.activePack.fov : FP_FOV;
      if (info.visible && this.stepDriveExit(dt, fov)) {
        this.pivot.visible = false;
        this.flashLight.intensity = 0;
        return;
      }
      this.endDrive(fov);
    }
    // Tras la máscara de una óptica el arma no se dibuja (el overlay ya la tapa); punto rojo/holográfica/hierro la muestran
    this.pivot.visible = info.visible && (info.state === PLAYER_STATE.GROUND || info.seatedArmed) && !this.scopeOverlay;
    if (!this.pivot.visible) {
      this.flashLight.intensity = 0;
      // Pack ya cargado con el arma fuera de la vista (tercera persona, mira con máscara): se cambia ya, sin que se note
      if (!this.activePack) {
        const rig = this.currentRig();
        if (rig) {
          this.showPack(rig);
          this._fpView = 'pack';
        }
      }
      // Al volver a verse (p. ej. apuntar desde tercera persona) el arma sube a la mira desde la cadera, siempre igual
      this._adsS.value = 0;
      this._adsS.vel = 0;
      return;
    }

    const holder = this.models[this.currentWeapon];
    // El arma de salida (el machete, equipado sin setWeapon) pide su pack la primera vez que se ve en primera persona
    const curKey = this.packKeyOf(this.currentWeapon);
    // (y un pack fallido se vuelve a pedir pasada su espera también con la ranura en la mano)
    if (curKey && retryDue(this.packs.get(curKey), performance.now())) this.ensurePack(this.currentWeapon);
    // Brazos del pack con el arma de la ranura (armas sin pack propio, fpArms.js); curándose también los del pack
    const armsSlot = usesPackArms(this.currentWeapon);
    if ((armsSlot || info.isHealing) && !this.packArms && !this._packArmsReady && performance.now() >= this._packArmsRetryAt) this.ensurePackArms();
    // Qué se dibuja (fpPackState.js): el pack, los brazos del pack con nuestra arma, nada mientras cargan o el de siempre
    // si fallaron. El pack que llega con nada en pantalla sale ya (con su clip de sacar, o el resorte desde abajo); con
    // el de siempre en pantalla (tras un fallo) este baja antes, sin apuntar ni recargar
    const want = fpViewFor(Boolean(curKey), this.packStatus(curKey), armsSlot, this.armsStatus());
    const busy = Boolean(info.reloading || info.aimingZoom);
    const drawn = want === 'pack' && this.activePack ? 'pack' : fpDrawnView(want, this._fpView, this.equipBlend <= PACK_SWAP_AT, busy);
    if (drawn === 'pack' && !this.activePack) {
      this.showPack(this.currentRig());
      this._equipS.value = 0;
      this._equipS.vel = 0;
    } else if (drawn !== 'pack' && this.activePack) {
      this.showPack(null); // pack liberado con la ranura en la mano (otra arma blanca)
    }
    // Lo que sube desde nada (brazos del pack ya cargados, o el de siempre si la carga falló) sube desde abajo
    if (this._fpView === 'wait' && (drawn === 'arms' || drawn === 'legacy')) {
      this._equipS.value = 0;
      this._equipS.vel = 0;
    }
    this._fpView = drawn;
    const pack = this.activePack;
    const shown = drawn === 'arms' || drawn === 'legacy' || drawn === 'swap';
    if (holder) {
      if (holder.visible !== shown) holder.visible = shown;
      if (shown) {
        this.ensureAnchors(this.currentWeapon);
        this.solveClearance(holder, this.currentWeapon);
      }
    }
    // Nada en la mano: sin golpe por código a medias cuando llegue el pack
    if (drawn === 'wait') this.meleeProgress = 0;
    this._rocketMag = info.magAmmo;
    const packArms = drawn === 'arms' && holder?.userData.weaponMesh ? this.packArms : null;
    this._packArmsMode = packArms;
    const mountNow = pack ? pack.sightMount : this.sightMount[this.currentWeapon];

    const isThrowable = this.currentWeapon === 'throwable';
    // Las armas emplazadas (M2, mortero, tatuco) no se apuntan en la mano: el clic derecho las planta (tercera persona)
    const canAds = info.aimingZoom && this.currentWeapon !== 'fists' && !isThrowable && !info.reloading && !WEAPONS[this.currentWeapon]?.deploy;
    const canSprint = info.sprinting && info.moving && info.onGround && !info.isSliding && !canAds && !info.reloading;

    // Transiciones con resortes críticamente amortiguados: cambian de velocidad con suavidad, sin saltos ni rebote
    // Tiempo de apuntado: el del arma más el extra de la mira (con un resorte crítico, ~95 % en 4.74/ω segundos)
    const adsOmegaBase = FP_ADS_OMEGA[this.currentWeapon] ?? FP_OMEGA.ads;
    const adsAdd = mountNow?.adsAddMs || 0;
    const adsOmega = adsAdd > 0 ? 4.74 / (4.74 / adsOmegaBase + adsAdd / 1000) : adsOmegaBase;
    this.adsBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._adsS, canAds ? 1 : 0, adsOmega, dt)));
    // Al apuntar, lo que queda entre el ojo y la mira (culata, cajón) no se dibuja: plano cercano de la mira, que
    // retrocede con el arma al disparar (se fija en render, con el arma ya colocada: adsView.adsNearPlane)
    const wud = pack ? null : this.models[this.currentWeapon]?.userData;
    this._nearAds = (pack ? pack.adsNear : wud?.adsNear) ?? FP_NEAR;
    this._nearRef = (pack ? pack.sightRef : wud?.sightRef) || null;
    this._nearRelief = (pack ? pack.adsRelief : wud?.adsRelief) ?? 0;
    // Óptica abierta (1.5x/2x): con el ojo en el ocular solo queda el aro de goma alrededor de la imagen ampliada
    const hide = mountNow?.adsHide;
    if (hide) {
      const show = this.adsBlend < 0.92;
      if (hide[0] && hide[0].visible !== show) for (let i = 0; i < hide.length; i++) hide[i].visible = show;
    }
    this.sprintBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._sprintS, canSprint ? 1 : 0, FP_OMEGA.sprint, dt)));
    this.slideBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._slideS, info.isSliding ? 1 : 0, FP_OMEGA.slide, dt)));
    this.equipBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._equipS, drawn === 'swap' ? 0 : 1, FP_OMEGA.equip, dt)));
    this.reloadBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._reloadS, info.reloading && this.currentWeapon !== 'fists' ? 1 : 0, FP_OMEGA.reload, dt)));

    const freq = info.moving && info.onGround && !info.isSliding ? (info.sprinting ? 12.5 : 8.5) : 1.9;
    this.bobTime += dt * freq;
    const bobAmp = info.moving && info.onGround && !info.isSliding ? (info.sprinting ? 1 : 0.55) : 0.08;
    const bobX = Math.cos(this.bobTime * 0.5) * 0.014 * bobAmp * (1 - this.adsBlend * 0.8);
    const bobY = Math.abs(Math.sin(this.bobTime * 0.5)) * -0.013 * bobAmp * (1 - this.adsBlend * 0.8);

    // Explosivo pesado (Claymore, tubo, molotov): el balanceo de la mirada se asienta más despacio (inercia)
    const swayRate = isThrowable ? 12 / (1 + 0.45 * this.packView('throwable').weight) : 12;
    this.swayX *= Math.exp(-swayRate * dt);
    this.swayY *= Math.exp(-swayRate * dt);
    this.recoilZ *= Math.exp(-16 * dt);
    this.recoilPitch *= Math.exp(-14 * dt);

    // Posición ADS despejada sin asignaciones new THREE.Vector3 por fotograma
    // Cadera como en los shooters modernos: el arma grande en la esquina inferior derecha, cerca de la cámara (los
    // brazos quedan doblados con el codo abajo en vez de estirados desde el borde de la pantalla)
    // Postura de cadera por arma (viewmodelPose.js): baja a la derecha con el cañón casi horizontal hacia la mira
    const hp = hipPose(this.currentWeapon);
    // Arma blanca y explosivo (pos null): su posición va abajo (fists) o en userData.hipPos; si no, la de siempre
    _fpHipPos.fromArray(hp.pos ?? FP_HIP_POSE.legacy.pos);
    _fpAdsPos.set(0.095, -0.172, -0.35);
    if (this.currentWeapon === 'fists') {
      _fpHipPos.set(0.28, -0.22, -0.42);
      _fpAdsPos.copy(_fpHipPos);
    } else if (this.currentWeapon === 'pistol' || this.currentWeapon === 'revolver') {
      _fpAdsPos.set(0.075, -0.152, -0.32);
    } else if (this.currentWeapon === 'assault_rifle') {
      _fpAdsPos.set(0.085, -0.178, -0.34);
    }
    // Giro de cadera (sin apuntar): se deshace al apuntar para que la mira quede centrada
    let hr = hipRotation(this.currentWeapon, this.adsBlend, _fpHipRot);
    // Pack animado: el pivote es la mano derecha del rig; en cadera el encuadre del animador (más el ajuste de
    // PACK_VIEW) y al apuntar la pose que centra su línea de mira (fpPackRig.computeAds)
    const ud = pack ? null : holder?.userData;
    let adsAlt = ud?.adsPosAlt || null;
    if (pack) {
      _fpHipPos.copy(pack.hipPos);
      _fpAdsPos.copy(pack.adsPos);
      adsAlt = pack.adsPosAlt;
      const k = 1 - this.adsBlend;
      for (let i = 0; i < 3; i++) _fpPackHipRot[i] = pack.hipRot[i] * k;
      hr = _fpPackHipRot;
    } else {
      if (ud?.hipPos) _fpHipPos.copy(ud.hipPos);
      if (ud?.adsPos) _fpAdsPos.copy(ud.adsPos);
    }
    if (packArms) {
      // Brazos del pack: la postura de cadera de siempre del arma más el ajuste de la ranura
      const pv = this.packView(this.currentWeapon);
      _fpHipPos.x += pv.hip[0];
      _fpHipPos.y += pv.hip[1];
      _fpHipPos.z += pv.hip[2];
      const k = 1 - this.adsBlend;
      for (let i = 0; i < 3; i++) _fpPackHipRot[i] = hr[i] + pv.hipRot[i] * k;
      hr = _fpPackHipRot;
      // Los brazos cuelgan de la cámara con el giro de cadera del arma (sin balanceo, retroceso ni recarga: las manos
      // siguen al arma por IK y los hombros no se mueven con esos giros). Con un explosivo se quedan donde estarían en
      // cadera: al lanzar gira el brazo, no todo el rig alrededor de la mano
      _fpPackRootQ.setFromEuler(_fpEuler.set(hr[0], hr[1], hr[2]));
      _fpPackRoot.copy(this.packArmsAnchor(holder, this.currentWeapon)).applyQuaternion(_fpPackRootQ);
      if (isThrowable) _fpPackRoot.add(_fpHipPos);
    }
    // Mira doble: el arma baja (el ojo sube) del eje de la óptica al del micro punto rojo con un resorte
    const pigTarget = this.piggyOn && adsAlt ? 1 : 0;
    this.piggyBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._pigS, pigTarget, FP_OMEGA.ads ?? 18, dt)));
    if (this.piggyBlend > 1e-3 && adsAlt) _fpAdsPos.lerp(adsAlt, this.piggyBlend);
    // Despeje de la culata respecto a la cámara (ver solveClearance)
    _fpHipPos.z -= ud?.zShiftHip || 0;
    _fpAdsPos.z -= ud?.zShiftAds || 0;
    _fpPos.copy(_fpHipPos).lerp(_fpAdsPos, this.adsBlend);
    const swayK = 1 - this.adsBlend * 0.7; // al apuntar el vaivén del ratón se reduce ~70 %
    // Carrera: la del pack gira alrededor de su mano derecha, mucho más cerca de la cámara (fpPackRig.PACK_VIEW.sprint)
    const sp = pack?.view.sprint || FP_SPRINT_POSE;
    const sb = this.sprintBlend;
    // Recarga: el pack que la trae baja de la vista (AKM) se sube y se gira para que manos y cargador sigan a la vista
    const rv = pack?.view.reload || null;
    const rb = rv ? this.reloadBlend : 0;
    _fpPos.x += bobX + this.swayX * swayK + sb * sp[0] + (rb && rb * rv[0]);
    // Al sacar el arma sube desde abajo; el pack con clip de sacar ya lo trae (el AKM lo hace aquí, girando la boca)
    const codeDraw = !pack || pack.state.codeDraw;
    const unequip = 1 - this.equipBlend;
    _fpPos.y += bobY + this.swayY * swayK + sb * sp[1] - (codeDraw ? unequip * 0.22 : 0) - (info.isHealing ? 0.18 : 0) + (rb && rb * rv[1]);
    // Retroceso: apuntando, más corto hacia atrás y con tope (la mira no se mete en el ojo, adsView.adsRecoil)
    adsRecoil(this.recoilZ, this.recoilPitch, this.adsBlend, _fpKick);
    _fpPos.z += _fpKick[0] + sb * sp[2] + (rb && rb * rv[2]);

    let rotX = hr[0] + _fpKick[1] + this.swayY * 1.4 + sb * sp[3] - (info.isHealing ? 0.35 : 0);
    let rotY = hr[1] + sb * sp[4] + this.swayX * 1.5 + (rb && rb * rv[4]);
    let rotZ = hr[2] - this.slideBlend * 0.25 * (1 - this.adsBlend * 0.6) + sb * sp[5] - this.swayX * 1.6 + (rb && rb * rv[5]);
    if (rb) rotX += rb * rv[3];
    if (pack && codeDraw && unequip > 1e-3) {
      // Sacar por código (pack sin clip de sacar): sube con la boca abajo y ladeado, y se endereza al llegar
      const u = unequip * unequip;
      rotX -= u * 0.55;
      rotZ += u * 0.35;
    }

    if (this.meleeProgress > 0) {
      this.meleeProgress += dt * 3.2;
      if (this.meleeProgress >= 1) this.meleeProgress = 0;
      else {
        // Preparación rápida, golpe seco y vuelta suave a la guardia
        const p = this.meleeProgress;
        const [wind, hit] = MELEE_SWINGS[this.meleeSwing ?? 0];
        const w = smoothStep(0, 0.22, p);
        const s = smoothStep(0.22, 0.5, p);
        const back = 1 - smoothStep(0.58, 1, p);
        const k = (i) => (wind[i] * (1 - s) + hit[i] * s) * w * back;
        _fpPos.x += k(0);
        _fpPos.y += k(1);
        _fpPos.z += k(2);
        rotX += k(3);
        rotY += k(4);
        rotZ += k(5);
      }
    }

    // Explosivo (fpThrow.js / throwMotion.js): mantener sube el explosivo, la izquierda quita la anilla o enciende y el
    // brazo se echa atrás con la izquierda delante; al soltar, impulso y latigazo, el explosivo sale de la mano en el
    // fotograma del envío al servidor, el brazo sigue cruzando y baja, y sube el siguiente. Con los brazos del pack el
    // cuerpo gira con el brazo y baja al colocar (C4, Claymore)
    let grenadeHidden = false;
    this.pinHand = null;
    if (isThrowable) this.updatePinPull(dt, shown ? holder?.userData.weaponMesh : null);
    if (isThrowable) {
      grenadeHidden = this.stepThrow(dt);
      // Detonador del C4 (fpThrow.stepDetonator): baja el C4, sube el detonador en la derecha y el pulgar quita el seguro
      const det = this.stepDetonator(dt, shown ? holder?.userData.weaponMesh : null);
      if (det.shown) grenadeHidden = false;
      _fpPos.y -= 0.2 * det.dip;
      _fpPos.x -= 0.04 * det.up;
      rotX += 0.25 * det.up;
      const tp = this.throwPose;
      _fpPos.x += tp.x;
      _fpPos.y += tp.y;
      _fpPos.z += tp.z;
      rotX += tp.rx;
      rotY += tp.ry;
      rotZ += tp.rz;
      if (this.cooking && !this.throwPlan) _fpPos.x += Math.sin(this.bobTime * 3.1) * 0.002; // pulso leve de la mano
      if (packArms) this.applyThrowBody(_fpPackRoot, _fpPackRootQ);
      // Claymore: las patas se abren al bajarla para clavarla (plegadas en la mano)
      const tw = shown ? holder?.userData.weaponMesh : null;
      if (tw?.userData.isClaymore) setClaymoreLegs(tw, tp.legs);
      // Molotov y bomba de tubo: al prepararlos se encienden con el mechero (brazos del pack) y siguen encendidos hasta
      // salir de la mano; un clic rápido los enciende comprimido al empezar el lanzamiento (fpArmsClips.stepLightTime)
      _fpLightState.needs = needsLighter(this.skins.throwable);
      _fpLightState.preparing = Boolean(this.cooking) && !this.throwPlan;
      _fpLightState.throwing = Boolean(this.throwPlan);
      _fpLightState.released = grenadeHidden;
      this.lightT = stepLightTime(this.lightT, dt, _fpLightState);
    } else {
      this.lightT = -1;
    }

    // Con el pack animado la recarga, el cerrojo y las manos los trae su clip: el arma de la ranura no se usa (ni sin nada
    // en la mano)
    const wMesh = shown ? holder?.userData.weaponMesh : null;
    let reloadHand = null;
    const prop = this.reloadBlend > 0.001 && wMesh ? this.getPropMag() : this.propMag;
    if (wMesh) {
      wMesh.visible = !grenadeHidden && !info.isHealing;
      const slide = wMesh.userData.slideGroup;
      const mag = wMesh.userData.magGroup;
      const fg = wMesh.userData.forendGripPos;
      const blend = this.reloadBlend;
      if (this.currentWeapon !== 'fists' && blend > 0.001) {
        // Recarga por fases (reloadMotion.js), sincronizada con el tiempo real de recarga del arma. Al empezar y al
        // acabar (o al cancelar cambiando de arma) todo se mezcla con `blend` para que no haya saltos
        const p = info.reloading ? Math.min(1, Math.max(0, info.reloadProgress)) : this.lastReloadP || 0;
        this.lastReloadP = p;
        if (info.reloading) this.lastReloadPlan = info.reloadPlan || null;
        // Brazos del pack: la mano izquierda parte de su apoyo medido; M249, RPG-7 y Javelin con su recarga propia
        const pv = packArms ? this.packView(this.currentWeapon) : null;
        const base = pv?.support ? _fpSupport.set(pv.support[0], pv.support[1], pv.support[2]) : fg;
        const own = pv ? this.sampleArmsReload(this.currentWeapon, p, base, wMesh, dt, Boolean(info.reloading)) : null;
        const rs = own || sampleReloadMotion(this.currentWeapon, p, base || _fpZero, wMesh.userData.muzzleTip?.position, this.reloadSample, this.lastReloadPlan);
        rotZ += rs.tiltZ * blend;
        rotX += rs.tiltX * blend;
        _fpPos.y += (-rs.drop + rs.jolt) * blend;
        _fpPos.x += (rs.shiftX || 0) * blend;
        if (base) {
          _fpHandTmp.x = base.x + (rs.hand.x - base.x) * blend;
          _fpHandTmp.y = base.y + (rs.hand.y - base.y) * blend;
          _fpHandTmp.z = base.z + (rs.hand.z - base.z) * blend;
          reloadHand = _fpHandTmp;
        } else {
          reloadHand = rs.hand;
        }
        this.reloadGrip = own ? rs.grip : null;
        // Armas procedurales v1 con cargador separado: además se mueve la pieza
        if (mag) {
          const ph = rs.phases;
          const out = p > ph.toMag && p < ph.magIn ? Math.sin(((p - ph.toMag) / (ph.magIn - ph.toMag)) * Math.PI) : 0;
          if (wMesh.userData.isRevolver) mag.position.x = out * 0.036;
          else mag.position.y = -out * 0.14;
        }
        if (own) {
          if (prop) prop.visible = false;
        } else {
          this.updateReloadProp(prop, wMesh, rs, p, dt, Boolean(mag));
        }
      } else {
        if (prop) prop.visible = false;
        this.reloadGrip = null;
        if (packArms) this.sampleArmsReload(this.currentWeapon, -1, null, wMesh, dt);
        if (mag) {
          mag.position.x = 0;
          mag.position.y = 0;
        }
        if (slide && !wMesh.userData.isRevolver) slide.position.z = -this.recoilZ * 1.1;
      }

      // Bombeo o cerrojo después del disparo (si no se está recargando)
      this.cycleRight = null;
      if (this.cycleT > 0 && FP_CYCLE[this.currentWeapon]?.kind === this.cycleKind && blend < 0.01) {
        this.cycleT += dt / this.cycleDur;
        if (this.cycleT >= 1) this.cycleT = 0;
        else {
          const t = this.cycleT;
          const env = smoothStep(0.05, 0.25, t) * (1 - smoothStep(0.72, 1, t));
          if (this.cycleKind === 'pump' && fg) {
            // Corredera atrás y adelante con la mano de apoyo
            const back = smoothStep(0.18, 0.45, t) * (1 - smoothStep(0.5, 0.8, t));
            _fpCycleHand.set(fg.x, fg.y, fg.z - 0.11 * back);
            reloadHand = _fpCycleHand;
            _fpPos.z += 0.012 * back;
          } else if (this.cycleKind === 'bolt') {
            // Cerrojo a la derecha del cajón, encima y delante de la empuñadura (derecha del tirador = -X del arma)
            const gp = wMesh.userData.gripPos || _fpZero;
            _fpBolt.set(gp.x - 0.045, gp.y + 0.085, gp.z + 0.07);
            const up = smoothStep(0.12, 0.3, t) * (1 - smoothStep(0.62, 0.86, t));
            const pull = smoothStep(0.3, 0.45, t) * (1 - smoothStep(0.47, 0.62, t));
            _fpCycleHand.copy(gp).lerp(_fpBolt, up);
            _fpCycleHand.z -= 0.075 * pull;
            _fpCycleHand.y += 0.012 * smoothStep(0.25, 0.32, t) * (1 - smoothStep(0.58, 0.66, t));
            this.cycleRight = _fpCycleHand;
            rotZ -= 0.16 * env; // el arma se ladea para dejar ver el cerrojo
          }
          rotX += 0.03 * env;
        }
      }
    }

    // RPG-7 con los brazos del soldado (si los del pack no cargaron): el cohete montado también solo si queda uno (o desde que
    // la recarga lo mete); con los del pack lo lleva sampleArmsReload
    if (wMesh && !packArms && this.currentWeapon === 'rocket_launcher') {
      const rk = this.rocketParts(wMesh);
      if (rk) {
        rk.prop.visible = false;
        // Fase de la recarga del RPG-7 (fpArmsClips): solo para saber si ya entró (estos brazos no llevan el de la mano)
        const ph = info.reloading ? sampleRocketReload(info.reloadProgress || 0, _fpZero, rk.grip, this.rocketSample).rocket : null;
        rk.part.visible = rocketShown(info.magAmmo, ph, this._rocketShown).mounted;
      }
    }

    // Fogonazo: en la boca del arma de la ranura o en la del arma del pack
    const flash = pack ? pack.flash : wMesh?.userData.muzzleFlash;
    if (pack || wMesh) {
      if (this.flashTimer > 0) {
        this.flashTimer -= dt;
        if (flash) {
          if (!flash.visible) {
            flash.userData.baseScale ??= flash.scale.x;
            flash.scale.setScalar(flash.userData.baseScale * (this.flashJitter || 1));
            flash.rotation.z = Math.random() * Math.PI * 2;
          }
          flash.visible = true;
        }
        this.flashLight.intensity = 2.2;
      } else {
        if (flash) flash.visible = false;
        this.flashLight.intensity = 0;
      }
    } else {
      this.flashLight.intensity = 0;
    }

    if (packArms && !isThrowable) _fpPackRoot.add(_fpPos); // con el arma: se trasladan con ella (también al apuntar)
    this.pivot.position.copy(_fpPos);
    this.pivot.rotation.set(rotX, rotY, rotZ);
    if (pack) {
      // Vendándose el arma del pack baja fuera de la vista (las manos de la venda son las del soldado)
      pack.root.visible = !info.isHealing;
      pack.pose(this.adsBlend);
      pack.update(dt, Boolean(info.reloading), Math.min(1, Math.max(0, info.reloadProgress || 0)), info.reloadPlan || null, WEAPONS[pack.slot]?.reloadMs);
    }
    this.solveArms(wMesh, reloadHand, info, grenadeHidden);
  }

  /**
   * Cargador de utilería en la mano durante la recarga (sirve para todos los modelos, tengan o no cargador propio):
   * 0.30-0.44 el cargador viejo sale con la mano y baja; 0.44-0.52 cae (se suelta); 0.50-0.62 el nuevo sube con la
   * mano hasta el arma; después desaparece (ya está dentro). En la escopeta es una cartuchera que sube en cada ciclo.
   */
  updateReloadProp(prop, wMesh, rs, p, dt, hasOwnMag) {
    if (!prop) return;
    const shotgun = this.currentWeapon === 'shotgun';
    let show = false;
    // Fases del plan (táctica, en vacío o las de siempre): sale el viejo, cae, sube el nuevo y entra
    const ph = rs.phases;
    const dropAt = ph.magOut - (ph.magOut - ph.toMag) * 0.12;
    const pickAt = ph.magOut + (ph.magIn - ph.magOut) * 0.22;
    if (shotgun) {
      show = rs.shellInHand;
    } else if (!hasOwnMag) {
      show = (p >= ph.toMag && p < dropAt) || (p >= pickAt && p < ph.magIn + 0.02);
    }
    // Cargador viejo soltado: cae por gravedad un instante
    const falling = !shotgun && !hasOwnMag && p >= dropAt && p < pickAt;
    if (!show && !falling) {
      prop.visible = false;
      this.propVel = 0;
      this.propY = 0;
      return;
    }
    if (prop.parent !== wMesh) wMesh.add(prop);
    prop.visible = true;
    if (falling) {
      this.propVel += 9.8 * dt;
      this.propY -= this.propVel * dt;
    } else {
      this.propVel = 0;
      this.propY = 0;
    }
    const h = rs.hand;
    prop.position.set(h.x, h.y - 0.05 + this.propY, h.z + (shotgun ? -0.01 : 0));
    prop.rotation.set(shotgun ? Math.PI / 2 : 0, 0, 0);
    const sc = shotgun ? 0.55 : 1;
    prop.scale.set(sc, sc * (shotgun ? 0.6 : 1), sc);
  }

  /**
   * Orientación de la mano de apoyo: dedos hacia `d` y palma hacia `n` (ejes del arma). 'side' (pistola): dedos al frente y
   * palma hacia el arma por la izquierda; si no, C bajo el guardamanos: palma arriba y dedos rodeando por la derecha.
   */
  orientSupportHand(side, wq, out) {
    const arms = this.arms;
    if (!this._leftInv) {
      const ax = arms.handAxes('Left');
      _fpV3.crossVectors(ax.along, ax.palm);
      this._leftInv = new THREE.Matrix4().makeBasis(ax.along, ax.palm, _fpV3).invert();
    }
    if (side) {
      _fpV.set(0, 0, 1);
      _fpV2.set(-1, 0, 0);
    } else {
      // Bajo el guardamanos: dedos en diagonal hacia delante y rodeando por la derecha (no perpendiculares al cañón:
      // con el antebrazo llegando desde abajo a la izquierda eso doblaba la muñeca ~90° y se veía torcida), palma
      // arriba y algo inclinada hacia la izquierda del arma
      _fpV.set(-SUPPORT_WRAP, 0.08, 1 - SUPPORT_WRAP).normalize();
      _fpV2.set(0.4, 1, 0);
      _fpV2.addScaledVector(_fpV, -_fpV2.dot(_fpV)).normalize();
    }
    _fpV3.crossVectors(_fpV, _fpV2);
    _fpM1.makeBasis(_fpV, _fpV2, _fpV3).multiply(this._leftInv);
    out.setFromRotationMatrix(_fpM1).premultiply(wq);
    return out;
  }

  /**
   * Coloca una mano para que el centro de su palma (o del puño cerrado) quede en `anchor` (espacio local del arma) con la
   * orientación `handQuat` (mundo): la muñeca = ancla - giro(palma). Así el arma atraviesa el puño, no la mano al arma.
   */
  gripHand(side, wMesh, anchor, handQuat, palm, bonesPrefix) {
    const arms = this.arms;
    const b = arms.bones;
    const hand = side === 'R' ? arms.rightHand : arms.leftHand;
    _fpTarget.copy(anchor);
    wMesh.localToWorld(_fpTarget);
    if (palm) {
      const sc = hand.getWorldScale(_fpV).x;
      _fpTarget.sub(_fpV2.copy(palm).multiplyScalar(sc).applyQuaternion(handQuat));
    }
    this.extendReach(bonesPrefix, hand, _fpTarget);
    solveTwoBoneIK(b.get(bonesPrefix + 'Arm'), b.get(bonesPrefix + 'ForeArm'), hand, _fpTarget, 1);
    const pole = FP_ELBOW_POLE[bonesPrefix];
    if (pole) {
      _fpPole.copy(pole);
      this.camera.localToWorld(_fpPole);
      swingElbowToPole(b.get(bonesPrefix + 'Arm'), b.get(bonesPrefix + 'ForeArm'), hand, _fpPole, 1);
    }
    arms.setHandWorldQuat(hand, handQuat);
  }

  /**
   * Si la mano no llega al punto de agarre con el brazo estirado, se adelanta el hombro (fuera de cámara) lo que falte:
   * así la mano de apoyo agarra el guardamanos aunque el arma quede lejos (cadera, carrera, armas largas).
   */
  /**
   * Hombro izquierdo de los brazos del pack: primero fuera de la vista (con el puño alto, molotov por el cuello, mortero y
   * tatuco por el tubo, quedaba delante de la cámara) y después adelantado lo que le falte al brazo para llegar a
   * `target`: al revés, bajarlo después podía dejar la mano corta del RPG-7, del Javelin o del C4 a dos manos.
   * @param {any} arms
   * @param {THREE.Vector3} target
   */
  placeLeftShoulder(arms, target) {
    keepShoulderBelow(arms.bones, 'Left', this.camera, FP_SHOULDER_MAX_Y, FP_SHOULDER_SLOPE, FP_SHOULDER_FADE);
    this.extendReach('Left', arms.leftHand, target, arms);
  }

  extendReach(prefix, hand, target, arms = this.arms) {
    extendReach(arms.bones, prefix, hand, target, MAX_SHOULDER_REACH);
  }


  /**
   * Respaldo con los brazos del soldado si arms.glb no cargó (lo normal es fpDrive.solvePackDrive): manos al volante
   * (Hummer: a las 9 y a las 3, el volante gira con la dirección) o al manubrio (moto y bicicleta: los puños giran
   * alrededor del eje de la dirección). info.driving = tipo de vehículo; info.steer −1..1 (+ derecha).
   */
  solveDriveArms(info) {
    const arms = this.arms;
    if (!arms) return;
    arms.root.visible = true;
    this._driveArmsShown = true;
    if (this.healProps) this.healProps.visible = false;
    this.camera.updateMatrixWorld(true);
    arms.resetPose();
    if (this._shoulderBase) for (const [bn, p] of this._shoulderBase) bn.position.copy(p);
    arms.root.updateMatrixWorld(true);
    this.camera.getWorldQuaternion(_fpQ3);
    const steer = Math.max(-1, Math.min(1, info.steer || 0));
    const wheel = info.driving === 'hummer';
    for (const side of ['Left', 'Right']) {
      const sign = side === 'Left' ? -1 : 1;
      const hand = side === 'Left' ? arms.leftHand : arms.rightHand;
      // Agarre del modelo del vehículo (world/vehicleModels.js: sigue al volante o al manubrio); si no, uno fijo
      const gripObj = info.driveGrips?.[side === 'Left' ? 'left' : 'right'];
      if (gripObj && info.driveCamera) {
        // El brazo vive en la escena propia del viewmodel: el agarre (en el mundo) se pasa al espacio de la cámara
        // del juego y de ahí a la del viewmodel, corrigiendo la diferencia de campo de visión para que la mano
        // quede en pantalla justo sobre el volante
        gripObj.getWorldPosition(_fpTarget);
        info.driveCamera.worldToLocal(_fpTarget);
        const k = Math.tan((this.camera.fov * Math.PI) / 360) / Math.tan((info.driveCamera.fov * Math.PI) / 360);
        _fpTarget.x *= k;
        _fpTarget.y *= k;
        this.camera.localToWorld(_fpTarget);
        this.extendReach(side, hand, _fpTarget);
        solveTwoBoneIK(arms.bones.get(side + 'Arm'), arms.bones.get(side + 'ForeArm'), hand, _fpTarget, 1);
        if (wheel) {
          const ang = (sign < 0 ? Math.PI : 0) - steer * DRIVE_WHEEL.turn;
          this.orientHandCam(side, -sign * 0.35, 0.25, -1, -Math.cos(ang), -Math.sin(ang), 0, _fpQ3, _fpQ2);
        } else {
          this.orientHandCam(side, -sign * 0.15, -0.45, -1, 0, -1, 0.35, _fpQ3, _fpQ2);
        }
      } else if (wheel) {
        // Girar a la derecha = sentido horario visto por el conductor
        const ang = (sign < 0 ? Math.PI : 0) - steer * DRIVE_WHEEL.turn;
        _fpTarget.set(Math.cos(ang) * DRIVE_WHEEL.r, DRIVE_WHEEL.y + Math.sin(ang) * DRIVE_WHEEL.r, DRIVE_WHEEL.z);
        this.camera.localToWorld(_fpTarget);
        this.extendReach(side, hand, _fpTarget);
        solveTwoBoneIK(arms.bones.get(side + 'Arm'), arms.bones.get(side + 'ForeArm'), hand, _fpTarget, 1);
        // Dedos hacia delante rodeando el aro, palma hacia el centro del volante
        this.orientHandCam(side, -sign * 0.35, 0.25, -1, -Math.cos(ang), -Math.sin(ang), 0, _fpQ3, _fpQ2);
      } else {
        // A la derecha el puño derecho vuelve hacia el piloto y el izquierdo se adelanta
        const a = steer * DRIVE_BAR.turn;
        _fpTarget.set(sign * DRIVE_BAR.r * Math.cos(a), DRIVE_BAR.y, DRIVE_BAR.z + sign * DRIVE_BAR.r * Math.sin(a));
        this.camera.localToWorld(_fpTarget);
        this.extendReach(side, hand, _fpTarget);
        solveTwoBoneIK(arms.bones.get(side + 'Arm'), arms.bones.get(side + 'ForeArm'), hand, _fpTarget, 1);
        // Puño cerrado sobre el manubrio: dedos hacia delante y abajo, palma hacia abajo
        this.orientHandCam(side, -sign * 0.15, -0.45, -1, 0, -1, 0.35, _fpQ3, _fpQ2);
      }
      arms.setHandWorldQuat(hand, _fpQ2);
    }
    arms.setGrip?.('fist', 'fist');
  }

  /**
   * Vendarse: el arma baja fuera de la vista; el antebrazo izquierdo queda delante y la mano derecha rodea el antebrazo
   * con la venda, que va cubriendo el brazo según el progreso de la curación (info.healProgress 0..1).
   */
  solveHealArms(info) {
    const arms = this.arms;
    arms.root.visible = true;
    this.camera.updateMatrixWorld(true);
    arms.resetPose();
    if (this._shoulderBase) for (const [bn, p] of this._shoulderBase) bn.position.copy(p);
    arms.root.updateMatrixWorld(true);
    if (!this.healProps) {
      // Venda en el antebrazo y rollo en la mano derecha (geometría y material compartidos)
      const g = new THREE.Group();
      const wrap = new THREE.Mesh(_healGeo, _healMat);
      const roll = new THREE.Mesh(_healGeo, _healMat);
      g.add(wrap, roll);
      g.userData = { wrap, roll };
      this.camera.add(g);
      this.healProps = g;
    }
    this.healProps.visible = true;
    const progress = Math.min(1, Math.max(0, info.healProgress || 0));
    const b = arms.bones;
    // Antebrazo izquierdo delante, mano casi horizontal
    _fpTarget.copy(HEAL_LEFT_HAND);
    this.camera.localToWorld(_fpTarget);
    this.extendReach('Left', arms.leftHand, _fpTarget);
    solveTwoBoneIK(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _fpTarget, 1);
    // Mano izquierda con la palma hacia abajo y los dedos hacia la derecha (el antebrazo se ofrece de lado)
    this.camera.getWorldQuaternion(_fpQ3);
    this.orientHandCam('Left', 1, 0, 0, 0, -1, 0, _fpQ3, _fpQ2);
    arms.setHandWorldQuat(arms.leftHand, _fpQ2);
    // Mano derecha dando vueltas alrededor del antebrazo
    const ang = (performance.now() / 1000) * Math.PI * 2 * HEAL_WRAP_TURNS_PER_SEC;
    _fpTarget.set(HEAL_WRAP_CENTER.x, HEAL_WRAP_CENTER.y + Math.sin(ang) * HEAL_WRAP_RADIUS, HEAL_WRAP_CENTER.z + Math.cos(ang) * HEAL_WRAP_RADIUS);
    this.camera.localToWorld(_fpTarget);
    this.extendReach('Right', arms.rightHand, _fpTarget);
    solveTwoBoneIK(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _fpTarget, 1);
    // Mano derecha con los dedos hacia la izquierda, la palma mirando al antebrazo según la vuelta
    this.orientHandCam('Right', -1, 0, 0, 0, -Math.sin(ang), -Math.cos(ang), _fpQ3, _fpQ2);
    arms.setHandWorldQuat(arms.rightHand, _fpQ2);
    arms.setGrip?.('cup', 'relaxed');
    // Venda: desde la muñeca hacia el codo, más larga cuanto más avanza la curación
    const { wrap, roll } = this.healProps.userData;
    b.get('LeftForeArm').getWorldPosition(_healA);
    arms.leftHand.getWorldPosition(_healB);
    this.camera.worldToLocal(_healA);
    this.camera.worldToLocal(_healB);
    const len = _healA.distanceTo(_healB);
    const cover = len * (0.25 + 0.6 * progress);
    _fpV.subVectors(_healA, _healB).normalize();
    wrap.position.copy(_healB).addScaledVector(_fpV, cover / 2 - len * 0.05);
    wrap.quaternion.setFromUnitVectors(_healUp, _fpV);
    wrap.scale.set(0.052, cover, 0.052);
    arms.rightHand.getWorldPosition(_healA);
    this.camera.worldToLocal(_healA);
    roll.position.copy(_healA);
    roll.quaternion.setFromUnitVectors(_healUp, _fpV);
    const r = 0.026 * (1 - 0.5 * progress);
    roll.scale.set(r, 0.045, r);
  }

  /**
   * Orientación de una mano en el espacio de la cámara: dedos hacia (ax, ay, az) y palma hacia (px, py, pz).
   * @param {'Left' | 'Right'} side
   */
  orientHandCam(side, ax, ay, az, px, py, pz, camQuat, out) {
    const key = side === 'Left' ? '_leftInvCam' : '_rightInvCam';
    if (!this[key]) {
      const h = this.arms.handAxes(side);
      _fpV3.crossVectors(h.along, h.palm);
      this[key] = new THREE.Matrix4().makeBasis(h.along, h.palm, _fpV3).invert();
    }
    _fpV.set(ax, ay, az).normalize();
    _fpV2.set(px, py, pz);
    _fpV2.addScaledVector(_fpV, -_fpV2.dot(_fpV)).normalize();
    _fpV3.crossVectors(_fpV, _fpV2);
    _fpM1.makeBasis(_fpV, _fpV2, _fpV3).multiply(this[key]);
    return out.setFromRotationMatrix(_fpM1).premultiply(camQuat);
  }

  // Manos del soldado sobre el arma: la derecha cierra el puño sobre la empuñadura (o el mango del machete / el objeto),
  // la izquierda se apoya bajo el guardamanos, la bomba o la empuñadura (pistolas) o sigue la recarga
  solveArms(wMesh, reloadHand, info, grenadeHidden = false) {
    const arms = this.arms;
    const pa = this.packArms;
    if (info.isHealing || this.currentWeapon !== 'throwable' || !this._packArmsMode) this.hideFlames();
    if (info.isHealing && this.pivot.visible) {
      // Con los brazos del pack (las mismas manos que las armas); mientras cargan, nada; los del soldado si fallaron
      const heal = fpViewFor(false, 'loading', true, this.armsStatus());
      if (heal === 'arms') {
        if (arms) arms.root.visible = false;
        this.solvePackHeal(info);
      } else if (heal === 'legacy' && arms) {
        this.solveHealArms(info);
      } else {
        if (arms) arms.root.visible = false;
        if (this.healProps) this.healProps.visible = false;
        this.hideMedkit();
      }
      return;
    }
    if (this.healProps) this.healProps.visible = false;
    this.hideMedkit();
    // Nada en la mano mientras carga el pack o los brazos del pack (fpViewFor): ni los brazos del soldado
    if (this._fpView === 'wait') {
      if (arms) arms.root.visible = false;
      if (pa) pa.root.visible = false;
      return;
    }
    if (this._packArmsMode) {
      if (arms) arms.root.visible = false;
      this.solvePackArms(wMesh, reloadHand, info, grenadeHidden);
      return;
    }
    if (pa) pa.root.visible = false;
    if (!arms) return;
    // Con el pack animado los brazos son los suyos
    if (this.activePack) {
      arms.root.visible = false;
      return;
    }
    arms.root.visible = this.pivot.visible && !grenadeHidden;
    if (!arms.root.visible || !wMesh) return;
    this.camera.updateMatrixWorld(true);
    arms.resetPose();
    // Hombros a su sitio (extendReach los adelanta cada fotograma según haga falta)
    if (!this._shoulderBase) {
      this._shoulderBase = ['Left', 'Right'].map((p) => arms.bones.get(p + 'Shoulder')).filter(Boolean).map((bn) => [bn, bn.position.clone()]);
    }
    for (const [bn, p] of this._shoulderBase) bn.position.copy(p);
    arms.root.updateMatrixWorld(true);
    const holder = this.models[this.currentWeapon];
    const anchors = holder?.userData.anchors;
    const wq = wMesh.getWorldQuaternion(_fpQuat);
    const melee = this.currentWeapon === 'fists';
    // --- mano derecha ---
    if (melee && arms.fistR) {
      // El mango cruza el puño cerrado: orientación inversa del marco del puño, mango en el origen del arma
      _fpQ2.copy(arms.fistR.quat).invert();
      _fpQ3.copy(wq).multiply(_fpQ2);
      _fpV.set(0, 0, 0);
      this.gripHand('R', wMesh, _fpV, _fpQ3, arms.fistR.pos, 'Right');
    } else {
      _fpQ3.copy(wq).multiply(arms.rightHandRel);
      const gp = wMesh.userData.gripPos;
      if (this.cycleRight) _fpV.copy(this.cycleRight);
      else if (gp) _fpV.copy(gp);
      else if (anchors) _fpV.set(anchors.grip.x, anchors.grip.y, anchors.grip.z);
      else _fpV.set(0, 0, 0);
      this.gripHand('R', wMesh, _fpV, _fpQ3, arms.fistR ? arms.fistR.pos : arms.palmR, 'Right');
    }
    // --- mano izquierda ---
    const fg = wMesh.userData.forendGripPos;
    if (this.currentWeapon === 'throwable') {
      // Con un explosivo la mano de apoyo queda abajo, salvo cuando quita el seguro (updatePinPull)
      if (this.pinHand) _fpTarget.copy(this.pinHand);
      else {
        _fpTarget.copy(FP_LEFT_REST);
        this.camera.localToWorld(_fpTarget);
      }
      this.extendReach('Left', arms.leftHand, _fpTarget);
      solveTwoBoneIK(arms.bones.get('LeftArm'), arms.bones.get('LeftForeArm'), arms.leftHand, _fpTarget, 1);
      if (this.pinHand) {
        // Dedos hacia la anilla (arriba a la derecha), palma hacia la granada
        this.camera.getWorldQuaternion(_fpQ3);
        this.orientHandCam('Left', 1, 0.25, -0.25, 0, -1, -0.3, _fpQ3, _fpQ2);
        arms.setHandWorldQuat(arms.leftHand, _fpQ2);
      }
    } else if (melee || (!fg && !anchors)) {
      _fpTarget.set(-0.3, -0.5, -0.2);
      this.camera.localToWorld(_fpTarget);
      solveTwoBoneIK(arms.bones.get('LeftArm'), arms.bones.get('LeftForeArm'), arms.leftHand, _fpTarget, 1);
    } else {
      // Primero la orientación: orientSupportHand usa _fpV/_fpV2/_fpV3 como temporales (antes pisaba el punto de
      // agarre y la mano izquierda se iba ~1 m fuera del arma)
      this.orientSupportHand(anchors?.support.style === 'side', wq, _fpQ2);
      if (reloadHand) _fpV.set(reloadHand.x, reloadHand.y - 0.03, reloadHand.z);
      else if (anchors) _fpV.set(anchors.support.x, anchors.support.y - 0.014, anchors.support.z);
      else _fpV.set(fg.x, fg.y - 0.035, fg.z);
      this.gripHand('L', wMesh, _fpV, _fpQ2, arms.palmL, 'Left');
    }
    arms.setGrip?.(
      melee ? 'fist' : this.currentWeapon === 'throwable' ? 'cup' : this.cycleRight ? 'fist' : 'handle',
      this.currentWeapon === 'throwable'
        ? this.pinHand && this.pinT > 0.35
          ? 'fist'
          : 'relaxed'
        : !melee && (!reloadHand || reloadHand === _fpCycleHand)
        ? 'forend'
        : 'relaxed'
    );
  }

  /**
   * Brazos del pack con el arma de la ranura (fpArms.js): cuelgan de la cámara donde el puño derecho del reposo cae en
   * la empuñadura con el arma en cadera (se trasladan con el arma, también al apuntar, pero no giran con el balanceo, el
   * retroceso ni la recarga); las dos manos van por IK: la derecha a la empuñadura (o al explosivo) y la izquierda al
   * apoyo medido (PACK_ARMS_VIEW.support) o a donde la lleve la recarga, con el giro de muñeca del pack respecto al
   * arma; dedos de fpGripPoses.js. Con un explosivo los brazos se quedan en su sitio de cadera (al lanzar gira el brazo)
   * y la izquierda queda abajo salvo para quitar el seguro o encender.
   */
  solvePackArms(wMesh, reloadHand, info, grenadeHidden) {
    const arms = this.packArms;
    const slot = this.currentWeapon;
    const cfg = this.packView(slot);
    arms.root.visible = this.pivot.visible && Boolean(wMesh);
    if (!arms.root.visible) return;
    if (arms.root.parent !== this.camera) this.camera.add(arms.root);
    arms.root.position.copy(_fpPackRoot);
    arms.root.quaternion.copy(_fpPackRootQ);
    arms.resetPose();
    this.camera.updateMatrixWorld(true);
    const b = arms.bones;
    let right = cfg.right;
    let left = cfg.left;
    // Mano derecha a la empuñadura (o al explosivo): el centro de su puño en ella, la muñeca como la del pack
    // respecto al arma. Sin giros del arma sobre la cadera coincide con el reposo (el IK no cambia nada)
    wMesh.localToWorld(_fpV.set(cfg.grip[0], cfg.grip[1], cfg.grip[2]));
    _fpQ2.copy(wMesh.getWorldQuaternion(_fpQuat)).multiply(handRelFor(arms, 'R', cfg.rightTurn, _fpQ3));
    arms.wristFor('R', _fpV, _fpQ2, _fpTarget);
    this.extendReach('Right', arms.rightHand, _fpTarget, arms);
    solveTwoBoneIK(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _fpTarget, 1);
    arms.setHandWorldQuat(arms.rightHand, _fpQ2);
    if (slot === 'throwable') {
      // La izquierda: abajo, a la anilla (quitar el seguro: la pinza del índice y el pulgar sobre ella y tirón a la
      // izquierda) o con el mechero bajo el trapo o la mecha (encender)
      let k = 0;
      let lighting = false;
      this.camera.getWorldQuaternion(_fpQ3);
      left = 'relaxed';
      if (this.pinT > 0 && this.pinRingCam) {
        const t = this.pinT;
        const pull = smoothStep(0.42, 0.68, t);
        k = smoothStep(0, 0.42, t) * (1 - smoothStep(0.7, 1, t));
        _fpPinW.copy(this.pinRingCam).add(_fpV.set(-0.1 * pull, -0.03 * pull, 0.02 * pull));
        arms.orientHand('Left', _fpV.set(0.85, 0.35, -0.4), _fpV2.set(0.1, -0.6, 0.8), _fpQ3, _fpQ2);
        left = t > 0.3 ? 'pin' : 'open';
      } else if (this.lightT >= 0 && !grenadeHidden) {
        // Mechero de pie entre el índice y el pulgar, su llama tocando el trapo por la izquierda; la mano llega desde
        // abajo (codo abajo: el antebrazo no cruza la vista)
        const ls = sampleLight(this.lightT, this.lightSample);
        k = ls.reach;
        this.ragPoint(wMesh, _fpPinW).add(_fpV.set(LIGHTER_AT.x, LIGHTER_AT.y - LIGHTER_HALF - LIGHTER_PINCH, LIGHTER_AT.z));
        arms.orientHand('Left', _fpV.set(0.3, 1, -0.3), _fpV2.set(1, -0.1, 0.2), _fpQ3, _fpQ2);
        left = 'pin';
        lighting = true;
      }
      // Base: reposo, preparada, delante apuntando, recogida o sosteniendo (fpThrow.throwLeftTarget)
      const tw = this.throwLeftTarget(_fpTarget, FP_LEFT_REST_PACK, wMesh, arms, _fpQ3);
      if (k > 0) {
        this.camera.localToWorld(_fpPinW);
        arms.wristFor('L', _fpPinW, _fpQ2, _fpPinOff, arms.pinchL);
        _fpTarget.lerp(_fpPinOff, k);
      }
      this.placeLeftShoulder(arms, _fpTarget);
      solveTwoBoneIK(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _fpTarget, 1);
      if (lighting) {
        this.camera.localToWorld(_fpV.copy(LIGHTER_ELBOW_POLE));
        swingElbowToPole(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _fpV, k);
      }
      if (k > 0.05) arms.setHandWorldQuat(arms.leftHand, _fpQ2);
      else this.orientThrowLeft(arms, tw);
      if (k <= 0.05 && tw > 0.35) left = 'open';
      this.updateFlameProps(arms, wMesh, k, grenadeHidden);
      if (grenadeHidden) right = 'release'; // dedos estirados al soltar (fpGripPoses)
      else if (this._detShown) right = 'grip'; // detonador en el puño, el pulgar sobre el seguro
      else if (this.throwPose?.support > 0.35 && cfg.support) left = cfg.left; // las dos manos (C4, Claymore)
    } else {
      // Apoyo: centro del puño izquierdo en el punto medido (o en el de la recarga), muñeca girada como la del pack
      const wq = wMesh.getWorldQuaternion(_fpQuat);
      const s = cfg.support;
      if (reloadHand) _fpV.set(reloadHand.x, reloadHand.y, reloadHand.z);
      else _fpV.set(s[0], s[1], s[2]);
      wMesh.localToWorld(_fpV);
      _fpQ3.copy(wq).multiply(handRelFor(arms, 'L', cfg.leftTurn, _fpQ2));
      arms.wristFor('L', _fpV, _fpQ3, _fpTarget);
      this.placeLeftShoulder(arms, _fpTarget);
      solveTwoBoneIK(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _fpTarget, 1);
      arms.setHandWorldQuat(arms.leftHand, _fpQ3);
      if (reloadHand) left = this.reloadGrip || 'mag';
    }
    arms.setGrip(right, left, this._dt);
  }

  /**
   * Recarga propia de la M249 (caja de cinta), el RPG-7 (cohete por la boca) y el Javelin (tubo) con los brazos del
   * pack (fpArmsClips.js), al progreso p de la recarga del servidor; con p < 0 (sin recargar) solo deja las piezas en su
   * sitio. reloading = false: la recarga acabó o se cortó y se está saliendo de ella (mezcla this.reloadBlend). Devuelve
   * la muestra (mano izquierda en el espacio del arma, giros, agarre) o null: las demás armas siguen con reloadMotion.js.
   */
  sampleArmsReload(slot, p, support, wMesh, dt, reloading = true) {
    if (slot === 'lmg_m60') {
      // M249 (tarea 7): caja, cinta y tapa de verdad (piezas del GLB) con las fases del plan (táctica o en vacío)
      const parts = this.m249Parts(wMesh);
      if (p < 0) {
        if (parts) this.updateBoxParts(null, parts, dt);
        return null;
      }
      const plan = this.lastReloadPlan;
      const reloadMs = WEAPONS.lmg_m60.reloadMs;
      const s = sampleBoxReload(p, support, this.boxSample, boxReloadPhases(plan?.kind || 'tactical', plan?.durationMs || reloadMs, reloadMs));
      // Cortada con la caja fuera (o acabada): la caja vuelve a su sitio y la tapa se cierra con la mezcla de salida
      if (!reloading) settleBoxSample(s, this.reloadBlend);
      if (parts) this.updateBoxParts(s, parts, dt);
      return s;
    }
    if (slot === 'rocket_launcher') {
      const rk = this.rocketParts(wMesh);
      if (p < 0) {
        if (rk) {
          rk.part.visible = rocketShown(this._rocketMag, null, this._rocketShown).mounted;
          rk.prop.visible = false;
        }
        return null;
      }
      const s = sampleRocketReload(p, support, rk ? rk.grip : support, this.rocketSample);
      if (rk) {
        // Cohete montado solo desde que entra; en la mano, el asentado desplazado con la mano (rocketLoad.js)
        const shown = rocketShown(this._rocketMag, s.rocket, this._rocketShown);
        rk.part.visible = shown.mounted;
        rk.prop.visible = shown.hand;
        if (rk.prop.visible) {
          const h = s.hand;
          _fpV.set(h.x - (rk.grip.x + 0.02), h.y - (rk.grip.y - 0.035), h.z - rk.grip.z);
          rk.prop.matrix.makeTranslation(_fpV.x, _fpV.y, _fpV.z).multiply(rk.seat);
        }
      }
      return s;
    }
    if (slot === 'javelin') return p < 0 ? null : sampleTubeReload(p, support, this.rocketSample);
    return null;
  }

  /**
   * Cohete del RPG-7 (pieza aparte del GLB, 'rocketbullet…'): asiento en el espacio del arma, punto por donde lo coge la
   * mano y su copia para llevarlo en la mano (comparte geometría y material). Gancho de la tarea 8 (cohete visible).
   */
  rocketParts(wMesh) {
    const ud = wMesh.userData;
    if (ud.rocket !== undefined) return ud.rocket;
    let part = null;
    wMesh.traverse((o) => {
      if (!part && /^rocketbullet/i.test(o.name)) part = o;
    });
    if (!part) return (ud.rocket = null);
    wMesh.updateMatrixWorld(true);
    const inv = _fpM1.copy(wMesh.matrixWorld).invert();
    const seat = new THREE.Matrix4().multiplyMatrices(inv, part.matrixWorld);
    const box = new THREE.Box3().setFromObject(part).applyMatrix4(inv);
    const prop = part.clone();
    prop.matrixAutoUpdate = false;
    prop.visible = false;
    wMesh.add(prop);
    // La mano lo coge por el cuerpo, detrás de la cabeza
    const grip = new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z + (box.max.z - box.min.z) * 0.3);
    ud.rocket = { part, seat, prop, grip };
    return ud.rocket;
  }

  /**
   * M249 (tarea 7): piezas sueltas del GLB que mueve la recarga (una vez por arma, en userData). La caja con su cinta
   * cuelga de un grupo con el origen en el agarre de la mano (BOX_POINTS.box, espacio del arma) y la tapa de otro en su
   * bisagra (borde delantero de arriba); `fall` = copia de la caja con su cinta (misma geometría y material) para la
   * vieja que cae mientras la mano coge la nueva. null si el modelo no trae las piezas.
   */
  m249Parts(wMesh) {
    const ud = wMesh.userData;
    if (ud.m249Parts !== undefined) return ud.m249Parts;
    const box = wMesh.getObjectByName('box');
    const cover = wMesh.getObjectByName('cover');
    if (!box || !cover) return (ud.m249Parts = null);
    wMesh.updateMatrixWorld(true);
    const holder = new THREE.Group();
    holder.position.set(BOX_POINTS.box.x, BOX_POINTS.box.y, BOX_POINTS.box.z);
    wMesh.add(holder);
    holder.updateMatrixWorld(true);
    for (const name of ['box', 'belt', 'belt_links']) {
      const o = wMesh.getObjectByName(name);
      if (o) holder.attach(o);
    }
    // Bisagra de la tapa: su borde de arriba hacia la boca (+Z), medido en el espacio del arma
    const inv = _fpM1.copy(wMesh.matrixWorld).invert();
    const cb = new THREE.Box3().setFromObject(cover).applyMatrix4(inv);
    const hinge = new THREE.Group();
    hinge.position.set((cb.min.x + cb.max.x) / 2, cb.max.y, cb.max.z);
    wMesh.add(hinge);
    hinge.updateMatrixWorld(true);
    hinge.attach(cover);
    const fall = holder.clone();
    fall.visible = false;
    wMesh.add(fall);
    // Gravedad de la caja que cae en unidades del arma (el arma en mano está escalada): 9.8 m/s² a escala
    wMesh.updateWorldMatrix(true, false);
    const gravity = 9.8 / (wMesh.getWorldScale(_fpV).x || 1);
    ud.m249Parts = { holder, hinge, fall, gravity };
    return ud.m249Parts;
  }

  /**
   * Coloca la caja (en su sitio o en la mano), la vieja que cae y la tapa según la muestra de la recarga (null = sin
   * recargar: todo en su sitio). Sin asignaciones.
   */
  updateBoxParts(s, parts, dt) {
    const { holder, hinge, fall, gravity } = parts;
    const gx = BOX_POINTS.box.x, gy = BOX_POINTS.box.y, gz = BOX_POINTS.box.z;
    if (!s || s.box === 'seated') {
      holder.position.set(gx, gy, gz);
      holder.rotation.z = 0;
      holder.visible = true;
    } else if (s.box === 'hand') {
      holder.position.set(gx + s.boxOffset.x, gy + s.boxOffset.y, gz + s.boxOffset.z);
      holder.rotation.z = s.boxRoll;
      holder.visible = true;
    } else {
      holder.visible = false;
    }
    // La vieja: sale de donde la soltó la mano (el grupo de la caja guarda el último fotograma en la mano) y cae;
    // desaparece al coger la nueva
    if (s && s.prop === 2) {
      if (!fall.visible) {
        fall.position.copy(holder.position);
        fall.rotation.copy(holder.rotation);
        this.boxVel = 0;
        this.boxFall = holder.position.y;
        fall.visible = true;
      }
      this.boxVel += gravity * dt;
      this.boxFall -= this.boxVel * dt;
      fall.position.y = this.boxFall;
    } else if (fall.visible) {
      fall.visible = false;
    }
    hinge.rotation.x = s ? s.cover * COVER_OPEN_RAD : 0;
  }

  /** Oculta el mechero y las llamas (otra arma, curándose, conduciendo). */
  hideFlames() {
    if (!this.flameProps) return;
    this.flameProps.rag.visible = false;
    this.flameProps.lighter.visible = false;
  }

  /** Trapo del molotov (o mecha de la bomba de tubo) en el espacio de la cámara: lo alto de esa pieza o del explosivo. */
  ragPoint(wMesh, out) {
    const ud = wMesh.userData;
    if (!ud.ragLocal) {
      wMesh.updateMatrixWorld(true);
      const node = wMesh.getObjectByName('fabric') || wMesh;
      const box = new THREE.Box3().setFromObject(node);
      ud.ragLocal = wMesh.worldToLocal(new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2));
    }
    wMesh.localToWorld(out.copy(ud.ragLocal));
    return this.camera.worldToLocal(out);
  }

  /**
   * Mechero en la mano izquierda (mientras sube a encender), su llama al prender y la llama del trapo o la mecha (desde
   * que prende hasta que el explosivo sale de la mano). k = cuánto está la mano junto al trapo.
   */
  updateFlameProps(arms, wMesh, k, released) {
    const ls = this.lightSample;
    const lit = this.lightT >= 0;
    if (!this.flameProps) {
      const mk = (mat) => new THREE.Mesh(_flameGeo, mat);
      const rag = new THREE.Group();
      rag.add(mk(_flameMat.outer), mk(_flameMat.inner));
      rag.children[1].scale.setScalar(0.55);
      const lighter = new THREE.Group();
      const body = new THREE.Mesh(_kitGeo, _lighterMat);
      body.scale.set(0.022, 0.05, 0.012);
      const spark = new THREE.Group();
      spark.add(mk(_flameMat.outer), mk(_flameMat.inner));
      spark.children[1].scale.setScalar(0.55);
      spark.position.y = 0.027;
      spark.scale.set(0.006, 0.02, 0.006);
      lighter.add(body, spark);
      lighter.userData.spark = spark;
      this.camera.add(rag, lighter);
      this.flameProps = { rag, lighter };
    }
    const { rag, lighter } = this.flameProps;
    const now = performance.now() / 1000;
    // Llama del trapo: derecha hacia arriba de la escena, con parpadeo
    rag.visible = Boolean(arms && wMesh) && lit && ls.flame > 0.01 && !released;
    if (rag.visible) {
      this.ragPoint(wMesh, rag.position);
      const f = ls.flame * (1 + 0.18 * Math.sin(now * 37) + 0.1 * Math.sin(now * 23.7));
      rag.scale.set(0.014 * ls.flame, 0.05 * f, 0.014 * ls.flame);
      rag.rotation.set(0.12 * Math.sin(now * 11), 0, 0.12 * Math.sin(now * 13.3));
    }
    lighter.visible = Boolean(arms) && lit && k > 0.02;
    if (lighter.visible) {
      // De pie, sujeto por la parte de abajo entre el índice y el pulgar (asoma por encima de los dedos)
      arms.leftHand.localToWorld(lighter.position.copy(arms.pinchL));
      this.camera.worldToLocal(lighter.position);
      lighter.position.y += LIGHTER_PINCH;
      lighter.quaternion.identity();
      lighter.userData.spark.visible = ls.spark || (k > 0.6 && ls.flame < 0.99);
    }
  }

  /**
   * Curarse con los brazos del pack (colgados de la cámara): vendas = el antebrazo izquierdo delante y la derecha da
   * vueltas con el rollo (la venda crece con el progreso); botiquín = la izquierda sostiene el estuche y la derecha saca
   * la gasa y la aprieta sobre el antebrazo, dos veces. info.healProgress 0..1, info.healItem 'bandage' | 'medkit'.
   */
  solvePackHeal(info) {
    const arms = this.packArms;
    arms.root.visible = true;
    if (arms.root.parent !== this.camera) this.camera.add(arms.root);
    const medkit = info.healItem === 'medkit';
    arms.root.position.copy(medkit ? PACK_KIT_ROOT : PACK_HEAL_ROOT);
    arms.root.quaternion.identity();
    arms.resetPose();
    this.camera.updateMatrixWorld(true);
    this.camera.getWorldQuaternion(_fpQ3);
    const b = arms.bones;
    const progress = Math.min(1, Math.max(0, info.healProgress || 0));
    // Antebrazo izquierdo delante, casi horizontal, palma abajo y dedos hacia la derecha
    this.camera.localToWorld(_fpTarget.copy(medkit ? PACK_KIT_LEFT : PACK_HEAL_LEFT));
    this.extendReach('Left', arms.leftHand, _fpTarget, arms);
    solveTwoBoneIK(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _fpTarget, 1);
    // Codo a la izquierda: el antebrazo cruza la vista (si no, sale de abajo y tapa la mano derecha)
    this.camera.localToWorld(_fpV.copy(medkit ? PACK_KIT_POLE_L : PACK_HEAL_POLE_L));
    swingElbowToPole(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _fpV, 1);
    if (medkit) arms.orientHand('Left', _fpV.set(0.45, 0.05, -1), _fpV2.set(0.1, 1, 0.1), _fpQ3, _fpQ2); // palma arriba con el estuche
    else arms.orientHand('Left', _fpV.set(1, 0.1, -0.5), _fpV2.set(0, -1, 0), _fpQ3, _fpQ2);
    arms.setHandWorldQuat(arms.leftHand, _fpQ2);
    arms.root.updateMatrixWorld(true);
    // Antebrazo izquierdo (codo -> muñeca) en el espacio de la cámara
    b.get('LeftForeArm').getWorldPosition(_healA);
    arms.leftHand.getWorldPosition(_healB);
    this.camera.worldToLocal(_healA);
    this.camera.worldToLocal(_healB);
    _fpV3.subVectors(_healA, _healB).normalize(); // hacia el codo
    let rightGrip = 'roll';
    if (medkit) {
      // La gasa, dos veces: la derecha (abajo a la derecha) la coge del estuche y la aprieta sobre la muñeca izquierda
      const cyc = (progress * 2) % 1;
      const take = smoothStep(0.05, 0.3, cyc) * (1 - smoothStep(0.38, 0.55, cyc));
      const toArm = smoothStep(0.45, 0.65, cyc) * (1 - smoothStep(0.85, 1, cyc));
      const press = Math.sin(smoothStep(0.62, 0.85, cyc) * Math.PI) * 0.012;
      this.kitPoint(arms, _fpV).add(_fpV2.set(0.05, 0.03, 0)); // sobre el estuche, por su lado derecho
      _fpPinW.copy(_healB).lerp(_healA, 0.25).add(_fpV2.set(0.03, 0.05 - press, 0.02)); // sobre el antebrazo izquierdo
      _fpTarget.copy(PACK_KIT_RIGHT).lerp(_fpV, take).lerp(_fpPinW, toArm);
      this.camera.localToWorld(_fpTarget);
      arms.wristFor('R', _fpTarget, this.orientPackRight(arms, toArm, _fpQ2), _fpPinOff);
      this.extendReach('Right', arms.rightHand, _fpPinOff, arms);
      solveTwoBoneIK(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _fpPinOff, 1);
      // Codo abajo a la derecha: el antebrazo derecho llega desde abajo y no tapa media pantalla
      this.camera.localToWorld(_fpV.copy(PACK_HEAL_POLE_R));
      swingElbowToPole(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _fpV, 1);
      arms.setHandWorldQuat(arms.rightHand, _fpQ2);
      rightGrip = toArm > 0.5 ? 'open' : 'pinch';
      this.updateMedkitProp(arms, Math.max(take, toArm));
      if (this.healProps) this.healProps.visible = false;
    } else {
      // Vueltas de la mano derecha alrededor de la venda (en el antebrazo, junto a la muñeca), por fuera de ella: en
      // el plano perpendicular al antebrazo, empezando por arriba y por delante
      const ang = (performance.now() / 1000) * Math.PI * 2 * HEAL_WRAP_TURNS_PER_SEC;
      this.wrapFrame(progress);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      _healRad.copy(_healU).multiplyScalar(ca).addScaledVector(_healW, sa);
      _fpTarget.copy(_healC).addScaledVector(_healRad, PACK_WRAP.hand);
      this.camera.localToWorld(_fpTarget);
      // Dedos a lo largo de la vuelta, palma hacia la venda
      _fpV.copy(_healW).multiplyScalar(ca).addScaledVector(_healU, -sa);
      _fpV2.copy(_healRad).negate();
      arms.orientHand('Right', _fpV, _fpV2, _fpQ3, _fpQ2);
      arms.wristFor('R', _fpTarget, _fpQ2, _fpPinOff);
      this.extendReach('Right', arms.rightHand, _fpPinOff, arms);
      solveTwoBoneIK(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _fpPinOff, 1);
      this.camera.localToWorld(_fpV.copy(PACK_HEAL_POLE_R));
      swingElbowToPole(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _fpV, 1);
      arms.setHandWorldQuat(arms.rightHand, _fpQ2);
      this.hideMedkit();
      this.updateBandageProps(arms, progress);
    }
    arms.setGrip(rightGrip, 'open', this._dt);
  }

  /**
   * Marco de la venda en la cámara (después del IK de la izquierda; _healA = codo, _healB = muñeca, _fpV3 = hacia el
   * codo): centro de la venda _healC (crece desde la muñeca con el progreso) y dos ejes perpendiculares al antebrazo,
   * _healU (lo más hacia arriba posible) y _healW.
   */
  wrapFrame(progress) {
    const len = _healA.distanceTo(_healB);
    _healC.copy(_healB).addScaledVector(_fpV3, len * (0.12 + 0.12 * progress));
    _healU.set(0, 1, 0).addScaledVector(_fpV3, -_fpV3.y).normalize();
    _healW.crossVectors(_fpV3, _healU).normalize();
  }

  /** Punto de la cámara donde se apoya el estuche del botiquín: sobre la palma izquierda (abierta, hacia arriba). */
  kitPoint(arms, out) {
    arms.leftHand.localToWorld(out.copy(arms.palmL));
    out.addScaledVector(arms.palmDir('Left', _fpV2), 0.045);
    return this.camera.worldToLocal(out);
  }

  /**
   * Mano derecha con la gasa del botiquín: la coge del estuche por el lado derecho (dedos hacia la izquierda y abajo: la
   * muñeca queda al lado del estuche, a su distancia; con los dedos hacia delante la mano y el antebrazo quedaban entre
   * la cámara y el estuche, enormes) y aprieta con los dedos hacia la izquierda.
   */
  orientPackRight(arms, toArm, out) {
    _fpV.set(-0.9, -0.3 - 0.45 * toArm, -0.35 - 0.05 * toArm);
    _fpV2.set(-0.3, -1, 0.1);
    return arms.orientHand('Right', _fpV, _fpV2, _fpQ3, out);
  }

  /** Venda (sobre el antebrazo izquierdo, crece con el progreso) y rollo en la mano derecha, con los brazos del pack. */
  updateBandageProps(arms, progress) {
    if (!this.healProps) {
      const g = new THREE.Group();
      const wrap = new THREE.Mesh(_healGeo, _healMat);
      const roll = new THREE.Mesh(_healGeo, _healMat);
      g.add(wrap, roll);
      g.userData = { wrap, roll };
      this.camera.add(g);
      this.healProps = g;
    }
    this.healProps.visible = true;
    const { wrap, roll } = this.healProps.userData;
    // La venda: desde junto a la muñeca hacia el codo, más larga con el progreso, más ancha que la manga
    const len = _healA.distanceTo(_healB);
    const cover = len * (0.12 + 0.24 * progress);
    wrap.position.copy(_healB).addScaledVector(_fpV3, len * 0.06 + cover / 2);
    wrap.quaternion.setFromUnitVectors(_healUp, _fpV3);
    wrap.scale.set(PACK_WRAP.radius, cover, PACK_WRAP.radius);
    // El rollo, entre la mano y la venda (por fuera de ella, a la vista), con su eje a lo largo del antebrazo
    roll.position.copy(_healC).addScaledVector(_healRad, PACK_WRAP.roll);
    roll.quaternion.setFromUnitVectors(_healUp, _fpV3);
    const r = 0.022 * (1 - 0.4 * progress);
    roll.scale.set(r, 0.05, r);
  }

  /** Oculta el estuche del botiquín y su gasa (cuelgan de la cámara por separado). */
  hideMedkit() {
    if (!this.medkitProp) return;
    this.medkitProp.visible = false;
    this.medkitProp.userData.gauze.visible = false;
  }

  /** Estuche del botiquín en la mano izquierda y gasa en la derecha (mientras va del estuche al brazo). */
  updateMedkitProp(arms, toArm) {
    if (!this.medkitProp) {
      const g = new THREE.Group();
      const box = new THREE.Mesh(_kitGeo, _kitMat.red);
      box.scale.set(0.12, 0.05, 0.09);
      const crossA = new THREE.Mesh(_kitGeo, _kitMat.white);
      crossA.scale.set(0.05, 0.004, 0.016);
      crossA.position.y = 0.026;
      const crossB = crossA.clone();
      crossB.scale.set(0.016, 0.004, 0.05);
      const gauze = new THREE.Mesh(_kitGeo, _healMat);
      gauze.scale.set(0.05, 0.012, 0.04);
      g.add(box, crossA, crossB);
      this.camera.add(g, gauze);
      g.userData.gauze = gauze;
      this.medkitProp = g;
    }
    const g = this.medkitProp;
    g.visible = true;
    // El estuche sobre la palma izquierda abierta (por encima de los dedos)
    this.kitPoint(arms, g.position);
    arms.leftHand.getWorldQuaternion(_fpQ2);
    this.camera.getWorldQuaternion(_fpQuat).invert();
    g.quaternion.copy(_fpQuat).multiply(_fpQ2);
    const gauze = g.userData.gauze;
    gauze.visible = toArm > 0.08;
    // La gasa entre el pulgar y el índice (delante del puño)
    arms.rightHand.localToWorld(_healA.copy(arms.palmR));
    _healA.addScaledVector(arms.palmDir('Right', _fpV2), 0.03);
    this.camera.worldToLocal(_healA);
    gauze.position.copy(_healA);
    arms.rightHand.getWorldQuaternion(_fpQ2);
    gauze.quaternion.copy(_fpQuat).multiply(_fpQ2);
  }

  /**
   * Plano cercano de la cámara del arma (adsView.adsNearPlane): el de cadera, el de la mira al apuntar y, si el retroceso
   * o el clip de disparo acercan el arma al ojo, retrocede lo mismo (sin cortar la mira ni dejar ver el interior del
   * arma). La distancia del punto de la mira se mide con el arma ya colocada (solo apuntando; recalcula la cadena de
   * matrices de ese punto, sin asignar).
   */
  updateNearPlane() {
    const b = this.adsBlend;
    const ref = this._nearRef;
    let depth = this._nearRelief;
    if (ref && b > 1e-3 && ref.parent) {
      ref.getWorldPosition(_fpNearV).applyMatrix4(this.camera.matrixWorldInverse);
      depth = -_fpNearV.z;
    }
    const near = adsNearPlane(FP_NEAR, this._nearAds, b, this._nearRelief, depth);
    if (Math.abs(this.camera.near - near) > 1e-4) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  render(renderer) {
    this._renderer = renderer; // para precompilar los packs al cargarlos (ensurePack)
    // Conduciendo el arma no está (pivot oculto) pero las manos sí, en el volante
    if (!this.pivot.visible && !this._driveArmsShown) return;
    this.updateNearPlane();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }
}

export const viewmodelMethods = {
  renderViewmodel(renderer) {
    // Nadando el arma va guardada: no se dibuja en primera persona
    if (this.viewMode === 'first' && this.state !== PLAYER_STATE.PLANE && !this.isSwimming) {
      this.fpRig.render(renderer);
    }
  }
};

// Lanzamiento de explosivos en primera persona (fpThrow.js)
Object.assign(FirstPersonWeaponRig.prototype, fpThrowMethods);
// Manos en los mandos de los vehículos (fpDrive.js)
Object.assign(FirstPersonWeaponRig.prototype, fpDriveMethods);
// Manos en las empuñaduras de la M2 emplazada (fpMount.js)
Object.assign(FirstPersonWeaponRig.prototype, fpMountMethods);
