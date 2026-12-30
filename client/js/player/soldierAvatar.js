// client/js/player/soldierAvatar.js
// Avatar de soldado con esqueleto (modelo Meshy del repo CocoraStrike, 24 huesos) que sustituye al antiguo avatar
// de piezas geométricas. Mantiene EXACTAMENTE la API pública que usan el jugador local, la red y los bots:
//   root, parachute, weapons, animate(...), setWeapon, setOpacity, setHealth, triggerDamageFlash,
//   triggerFireEffect, getMuzzleWorldPosition, dispose.
// La animación usa un grafo de Animouse sobre THREE.AnimationMixer (ver soldierAnimGraph.js): blend trees de
// locomoción (idle-caminar-correr) y de agachado mezclados por la velocidad, estados de salto, nado, deslizar y
// muerte con fundidos, golpes superpuestos y una pose de apuntado en la parte superior con arma de fuego.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PLAYER_STATE, MOVE_MODE, WEAPONS, DEPLOY_CONFIG, EXPLOSIVES, MOVEMENT_CONFIG, healDurationMs, isVaultMoveMode } from '/shared/mapData.js';
import { TP_TURN, TP_LEAN, needsTurnStep, tpRecoilFor, bodyLeanTarget } from './gameFeel.js';
import { loadCocoraGltf, releaseCocoraScene, isSharedCocoraResource, markSharedCocoraResource, toToonMaterial } from '../world/cocoraAssets.js';
import { prepareAvatarMaterialsForFade, applyAvatarOpacity, applyActiveWeaponVisibility, readMuzzleWorldPosition, useAvatarCullSphere } from './avatarPerf.js';
import { attachAvatarMatrices } from './avatarMatrices.js';
import { pickSoldierClip, SOLDIER_CLIPS, SOLDIER_NODES, IDLE_LOOK_AFTER_S, IDLE_LOOK_DURATION_S, gaitStrideOf, deathNodeFor, DEATH_HIT_MAX_AGE_MS } from './soldierClips.js';
import { createSoldierAnimGraph } from './soldierAnimGraph.js';
import { FOOT_IK, createFootIKState, updateFootIK } from './footIK.js';
import { landingImpact, landingClipSeconds, landingDipAt, LAND_DIP_SPAN_S, LAND_DIP_LEAN } from './jumpPhases.js';
import { solveTwoBoneIK, rotateBoneWorld, swingElbowToPole, protractToReach } from './boneIK.js';
import { createTwistRig } from './twistBones.js';
import { measureChestProfile, weaponHullPoints, chestPenetration, chestBoneOf, CHEST_WEAPONS, CHEST_OFF } from './tpChest.js';
import { createTpSwim } from './tpSwim.js';
import { createCoverPoseState, stepCoverPose, applyCoverPose, setCoverFromPacked, setCoverFromState } from './coverPose.js';
import { createVaultPoseState, stepVaultPose, vaultBodyDrop, applyVaultBody, applyVaultHands, applyLedgeHands } from './tpVault.js';
import { createAirBoostState, stepAirBoost, applyAirBoost } from './airBoost.js';
import { applyDownedPose } from './downedPose.js';
import { reviveYawFor, reviveLeanAfterLook } from './reviveTarget.js';
import { reviveShiftGoal, stepReviveShiftToward } from '../../../shared/revive.js';
import { VEHICLE_TYPES, SEATED_FEET_BELOW_SEAT } from '../../../shared/vehicles.js';
import { setM2LegFold } from './m2Legs.js';
import { TP_MEASURED_SUPPORT, SUPPORT_REACH, tpSupportOf, tpSupportTarget, tpSupportWarmTasks, stepReloadHandMix, reloadHandOnForend } from './tpSupport.js';
import { driveKindFor, handGrips } from '../world/vehicleControls.js';
import { sampleReloadMotion, createReloadSample, reloadHandGrip } from './reloadMotion.js';
import { createAerodynamicFallState, stepAerodynamicFallPose } from './animation.js';
import { createChuteSwing, stepChuteSwing } from './chuteSwing.js';
import { AIR_LEGS, AIR_HANDS, createChuteOpening, sampleChuteOpening, landingWeight } from './airPose.js';
import { createCarpetBag } from './parachuteBuilders.js';
import { readRestPose, retargetClipsToBody, neutralPoseFor } from './clipRetarget.js';
import { normalizeBodyForAnim, UNUSED_CLIPS } from './rigProfile.js';
import { MELEE_HANDS } from '/shared/melee.js';
import { HEAD_END_GAME_M } from './rigRegistry.js';
import { palmCenter } from './palmMeasure.js';
import { createSpringBones } from './secondaryBones.js';
import { addCharacterOutline } from './charOutline.js';
import { readQualityPreset } from '../core/quality.js';
import { torsoAdditiveClip, hitReactionClipName } from './hitReaction.js';
import { prepareParkourClips, mirrorClip, DOOR_OPEN_UPPER_CLIP, VAULT_CLIP_CLEAR, PARKOUR_CLIP_DURATION, PARKOUR_CLIPS, COVER_WALL_MIRROR_CLIP } from './parkourClips.js';
import { parseEmoteField, EMOTES } from '/shared/emotes.js';
import { DEPLOY_PROPS, createDeployProp, createMortarRound, setDeployElevation, kickDeployProp, stepDeployProp } from './deployProps.js';
import { lobElevationDeg } from '/shared/heavyFlight.js';
import { sampleRocketReload, sampleTubeReload, createRocketSample } from './fpArmsClips.js';
import { rocketShown, createRocketShown } from './rocketLoad.js';
import { clampMountPitch } from './m2Mount.js';
import { FLINCH_SEC, sampleDeployHands, sampleTripodReload } from './deployHands.js';
import { attachFingerHands, releaseFingerHands } from './handModel.js';
import { BASE_CHARACTER_FILE, ALL_BODY_VARIANTS, CHARACTER_VARIANT_INDEX, AUTO_VARIANT_COUNT, resolveCharacterId } from './characterModels.js';
import { GRIP_POSES, createHandRig, applyHandGrip, pickGripPoses, measureFistGrip, FINGER_BONE_SUFFIXES, handleGripFor } from './handGrip.js';
import { sampleDetonatorGesture, createDetonatorGestureSample } from './detonatorGesture.js';
import { createDetonatorModel, setDetonatorState, disposeExplosiveModel } from '../world/explosiveModels.js';
import { createTpHeal } from './tpHeal.js';
import { createTpSmoke, measureMouth } from './tpSmoke.js';
import { emoteLayerTarget, emoteAllowsLayer, stepEmoteBlend } from './emoteLayers.js';
import { createTpInteract, TP_STANCE } from './tpInteract.js';
import { carryBesideShield, carryClassOf, carryPoseOf, selectCarryPose, createCarryState, blendCarry, carryBlendTau, carryWeight, carryLagTau, carrySwayScale, carryDrawLift, carrySway, CARRY_FIRE_HOLD_S, CARRY_DRAW_S, CARRY_DRAW_DIP } from './tpCarry.js';
import { tpStockOf } from './tpSupport.js';
import { magazineParts, updateMagazineParts, breakActionParts, updateBreakAction, MOVING_PART_WEAPONS, LOOSE_MAG_WEAPONS, PALM_RELOAD_WEAPONS } from './magazinePart.js';
import { looseMagazine } from './tpWeaponMerge.js';
import { actionParts, updateActionParts, HAND_CYCLED } from './actionParts.js';
import { shieldHoldPose, shieldFistFrame } from './shieldCarry.js';
import { setBackOverShield, liftBack, SWIM_LIFT, measureHolsterFit, createHolsterRig, pickHolstered, syncHolsters, holsterShown, HOLSTER_ORDER, HOLSTER_SPOTS } from './tpHolster.js';

const SOLDIER_HEIGHT_M = 1.78;
/** Giro del modelo para que mire a +Z (frente del avatar en el juego). */
const SOLDIER_YAW = 0;
/**
 * Respaldo del agarre si no se puede medir la palma: empuñadura respecto a la muñeca (hueso RightHand), en metros y
 * en ejes del avatar con la pose de apuntado. Normalmente el arma se monta en el centro de la palma medido en la malla.
 */
const GRIP_OFFSET_M = new THREE.Vector3(0, -0.03, 0.07);
/**
 * Banco de tropa de CH-47 y AC-130 (medido en sus constructores, metros desde el punto de anclaje del jugador en
 * el piso): cara superior de la lona a 0.477 m y respaldo 0.329 m por detrás.
 */
export const TROOP_SEAT = Object.freeze({ seatTopY: 0.477, backZ: -0.329 });
/**
 * Calibración del soldado sentado (medida sobre la malla con piel):
 * - GLUTE_DEPTH: de la articulación de la cadera a la cara inferior de glúteo/muslo con el muslo horizontal.
 * - BACK_FROM_HIP: de la articulación de la cadera a la espalda (chaleco) en Z.
 * - BACK_GAP: holgura entre espalda y respaldo; SIT_LEAN: inclinación del tronco hacia el respaldo (rad).
 * - ANKLE_H / TOE_H: altura del tobillo y de la punta del pie sobre el piso con la bota plana.
 */
const GLUTE_DEPTH = 0.084;
const BACK_FROM_HIP = -0.139;
const BACK_GAP = 0.02;
const SIT_LEAN = 0.07;
const ANKLE_H = 0.157;
const TOE_H = 0.05;
/** Pantorrilla algo adelantada respecto a la vertical (rad): rodilla a ~93-97° con este banco. */
const SHIN_FWD = 0.1;
/** Inclinación del tronco hacia los mandos al conducir (rad sobre la del asiento): moto y bici, hacia el manubrio. */
const DRIVE_LEAN = Object.freeze({ wheel: 0.05, bar: 0.4, heli: 0.08 });
/**
 * Asiento del conductor (m desde sus pies, que van a SEATED_FEET_BELOW_SEAT bajo el asiento; ver applySeatedPose). Moto
 * y bici: cara de arriba del sillín del modelo (world/vehicleModels.js) y sin respaldo, la cadera justo sobre el punto
 * del asiento (con el banco de tropa quedaba 17 cm detrás y no llegaba al manubrio).
 */
const DRIVER_SEATS = Object.freeze({
  moto: Object.freeze({ seatTopY: 0.58, backZ: BACK_FROM_HIP - BACK_GAP }),
  bicycle: Object.freeze({ seatTopY: 0.52, backZ: BACK_FROM_HIP - BACK_GAP - 0.05 }),
  // Hummer y helicóptero: el conductor, 8 cm delante del respaldo (al borde del cojín, como se conduce)
  hummer: Object.freeze({ seatTopY: TROOP_SEAT.seatTopY, backZ: TROOP_SEAT.backZ + 0.08 }),
  helicopter: Object.freeze({ seatTopY: TROOP_SEAT.seatTopY, backZ: TROOP_SEAT.backZ + 0.08 }),
  // Carros civiles colombianos: postura sentada real, torso ligeramente reclinado, manos en volante y pies en pedales
  taxi_co: Object.freeze({ seatTopY: TROOP_SEAT.seatTopY, backZ: TROOP_SEAT.backZ + 0.06 }),
  spark_gt: Object.freeze({ seatTopY: TROOP_SEAT.seatTopY, backZ: TROOP_SEAT.backZ + 0.06 }),
  tesla_m3: Object.freeze({ seatTopY: TROOP_SEAT.seatTopY, backZ: TROOP_SEAT.backZ + 0.06 }),
  suzuki_swift: Object.freeze({ seatTopY: TROOP_SEAT.seatTopY, backZ: TROOP_SEAT.backZ + 0.06 }),
  // Motos civiles colombianas: postura a horcajadas sobre el sillín, manos en el manillar y pies en posapiés
  akt_nkd: Object.freeze({ seatTopY: 0.58, backZ: BACK_FROM_HIP - BACK_GAP }),
  suzuki_gixxer: Object.freeze({ seatTopY: 0.58, backZ: BACK_FROM_HIP - BACK_GAP }),
  suzuki_gsxr: Object.freeze({ seatTopY: 0.56, backZ: BACK_FROM_HIP - BACK_GAP - 0.03 }),
  bajaj_boxer: Object.freeze({ seatTopY: 0.58, backZ: BACK_FROM_HIP - BACK_GAP })
});
/** Lo más que se adelanta además el tronco si las manos aún no llegan a los mandos (rad). */
const DRIVE_LEAN_MAX = 0.6;
/**
 * Manubrio (moto y bici) girado: los hombros lo siguen esta fracción de su giro y, si aún no llega, la clavícula del lado
 * de fuera se adelanta hasta DRIVE_PROTRACT rad (boneIK.protractToReach). A tope (±0.55 rad) el puño de fuera queda
 * ~18 cm más adelante y la mano se quedaba corta.
 */
const DRIVE_BAR_FOLLOW = 0.6;
const DRIVE_PROTRACT = 0.35;
const _drvWrist = [new THREE.Vector3(), new THREE.Vector3()];
const _drvHandQ = [new THREE.Quaternion(), new THREE.Quaternion()];
const _drvFingers = { right: 'grip', left: 'grip' };
const LEG_SIDES = [
  { sign: 1, upLeg: 'LeftUpLeg', leg: 'LeftLeg', foot: 'LeftFoot', toe: 'LeftToeBase', arm: 'LeftArm', fore: 'LeftForeArm', hand: 'LeftHand' },
  { sign: -1, upLeg: 'RightUpLeg', leg: 'RightLeg', foot: 'RightFoot', toe: 'RightToeBase', arm: 'RightArm', fore: 'RightForeArm', hand: 'RightHand' }
];
// Dónde y cómo se lleva cada arma (guardia, apuntar, esprint...): tpCarry.js
/**
 * M2 llevada (solo se dispara emplazada: shared/config.js deploy 'tripod'): en brazos, baja y pegada al cuerpo, sin
 * seguir del todo la mirada (tpCarry.js, clase 'hmg'). El modelo tiene el cañón subido M2_BARREL_UP rad en su propio marco
 * (está hecho para apoyarse en el suelo con su trípode); llevada se gira para que el cañón quede a nivel y algo más
 * hacia abajo (M2_CARRY_DOWN), con las patas colgando. La derecha en la empuñadura; la izquierda encima del cajón
 * (M2_CARRY_LEFT, espacio del arma), la palma hacia abajo, como quien carga el arma en brazos. El giro, la empuñadura y
 * el apoyo de encima son del modelo GLB (userData.isEraModel); con la M2 procedural de respaldo solo cambia dónde va.
 */
const M2_BARREL_UP = 0.395;
const M2_CARRY_DOWN = 0.12;
const M2_CARRY_LEFT = new THREE.Vector3(0, 0.15, 0.3);
/** Centro de la empuñadura de pistola de la M2 (espacio del arma; el modelo no trae gripPos: su origen va encima). */
const M2_GRIP = new THREE.Vector3(0, -0.09, 0.075);
const _m2CarryQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), M2_BARREL_UP + M2_CARRY_DOWN);
/** Mano izquierda encima del arma en vez de debajo: la de debajo girada media vuelta alrededor del cañón. */
const _qOverTop = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
const _qNone = new THREE.Quaternion();
/**
 * Reanimar (modo Equipos), con el pecho del compañero caído conocido (setReviveTarget, reviveTarget.js) y a su alcance:
 * de rodillas, girado hacia él e inclinado, la derecha le aprieta el pecho con la palma (REVIVE_PRESS_HZ veces por
 * segundo, REVIVE_PRESS_M) y la izquierda sigue con el botiquín sobre la rodilla levantada, como en el clip. Sin él, o
 * si no llega (la muñeca a más de REVIVE_REACH_TOL del punto con todo inclinado), de rodillas sin más: no aprieta el aire.
 * La inclinación (REVIVE_LEAN) descuenta la que ya da la mirada hacia abajo (la cabeza no se mete en el cuerpo), y si no
 * llega se inclina más desde la cintura (REVIVE_LEAN_EXTRA) y adelanta el hombro (REVIVE_PROTRACT).
 */
const REVIVE_LEAN = 0.55;
const REVIVE_NECK = 0.15;
const REVIVE_LEAN_EXTRA = 0.5;
const REVIVE_PROTRACT = 0.3;
const REVIVE_REACH_TOL = 0.05;
/** Cuánto se atenúa la inclinación de la mirada (arriba/abajo) mientras se reanima: la postura la manda la tarea. */
const REVIVE_LOOK_DAMP = 0.7;
/**
 * Con el compañero conocido, el cuerpo de rodillas gira hacia él (rad/s de la mezcla) de modo que su pecho quede
 * delante de la cadera, que el clip de arrodillarse deja ~27 cm a la izquierda de la raíz (REVIVE_HIP_SIDE, con lo que
 * la palma queda algo hacia dentro).
 */
const REVIVE_TURN_RATE = 5;
const REVIVE_HIP_SIDE = 0.21;
/** Pecho de un caído (para quien lo reanima): sobre el hueso Spine01 tendido, la superficie del chaleco y la mochila. */
const REVIVE_CHEST_ABOVE = 0.1;
const REVIVE_PRESS_HZ = 1.7;
const REVIVE_PRESS_M = 0.025;
/** Palma hacia abajo: la derecha de la empuñadura girada un cuarto de vuelta sobre el frente del avatar. */
const _qPalmDownR = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
const _reviveTarget = new THREE.Vector3();
const _reviveLeft = new THREE.Vector3();
/** Huesos que mueve la pose de reanimar (se guarda la del clip para mezclar). */
const REVIVE_BONES = Object.freeze(['Spine01', 'Spine02', 'neck', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftArm', 'LeftForeArm', 'LeftHand']);
const _reviveSaved = REVIVE_BONES.map(() => new THREE.Quaternion());
const _reviveGoal = new THREE.Vector3();
const _reviveLeftQ = new THREE.Quaternion();
/** Acercamiento del cuerpo al reanimar desde lejos (shared/revive.js), temporales. */
const _shiftCur = { x: 0, z: 0 };
const _shiftGoal = { x: 0, z: 0 };
/**
 * Postura del arma en tercera persona (tpCarry.js): giro del arma respecto a la raíz, mano derecha en el mundo,
 * culata, balanceo del paso y entradas de la selección (temporales compartidos: sin asignar por fotograma).
 */
const _qCarry = new THREE.Quaternion();
const _qHandW = new THREE.Quaternion();
const _qMountInv = new THREE.Quaternion();
const _carryEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _gripT = new THREE.Vector3();
const _stockT = new THREE.Vector3();
const _stockV = new THREE.Vector3();
// Silueta del arma en el mundo y hacia dónde se aparta del pecho (tpChest.js, paso 3 de animate)
const _chestPts = Array.from({ length: 48 }, () => new THREE.Vector3());
const _chestDir = new THREE.Vector3();
const _chestMount = new THREE.Vector3();
const _chestQ = new THREE.Quaternion();
const _sway = { x: 0, y: 0, pitch: 0, yaw: 0 };
const _carryIn = { cls: 'rifle', state: '', moveMode: '', speed: 0, ads: false, firing: false, justFired: false, reloading: false, sliding: false, oneShot: false, deployed: false, dead: false, seated: false, driving: false, swimming: false, airborne: false, busy: false, crouching: false, coverLow: false };
/** Con la animación a saltos (lejos, animLod.js) sin balanceo ni retraso del arma: no se notan y ahorran trabajo. */
const CARRY_DETAIL_MAX_STRIDE = 2;
/** Puertas: corriendo a más de esto (m/s) se abren de un empujón; peso del gesto frente a la marcha y lo que dura el empujón. */
const DOOR_KICK_MIN_SPEED = 6;
const DOOR_GESTURE_WEIGHT = 10;
const DOOR_KICK_SECONDS = 0.75;
/** Retroceso del arma al disparar en tercera persona: atrás (m), arriba (rad) y cuánto tarda en volver (1/s). */
const RECOIL_BACK_M = 0.035;
const RECOIL_PITCH = 0.05;
const RECOIL_DECAY = 16;
/** Pivote de vuelo (altura del vientre): el cuerpo gira a su alrededor para descenso controlado sin invertirse. */
const FLIGHT_PIVOT_Y = 1.0;
/** Del punto de giro de `flight` a los hombros (m): de ahí cuelga el cuerpo en el arnés del paracaídas. */
const CHUTE_HARNESS_UP = 0.45;
/** De la muñeca al hueco del puño con el brazo en alto (m): con la sombrilla y los globos, lo que agarra la mano. */
const FIST_BEYOND_WRIST_M = 0.06;
/** Manos en el borde de la rampa, respecto al cuello (dentro del alcance del brazo para no estirar la malla). */
const RAMP_DIVE_HAND = { x: 0.42, y: 0.20, z: 0.24 };
/** Temporal de las piernas en el aire (airPose.js), mezclando dos posturas. */
const _airLegs = { thigh: 0, knee: 0, ankle: 0, halfX: 0, turnout: 0 };
const _airHand = { x: 0, y: 0, z: 0, pole: [0, 0, 0] };
/** Mezcla dos posturas de piernas o de manos de airPose.js en `out`. */
function mixAir(out, a, b, k) {
  for (const key in out) {
    if (key === 'pole') for (let i = 0; i < 3; i++) out.pole[i] = a.pole[i] + (b.pole[i] - a.pole[i]) * k;
    else out[key] = a[key] + (b[key] - a[key]) * k;
  }
  return out;
}
/**
 * Giro (rad) de la dirección de la bicicleta sobre su eje (casi +Y) para un viraje `steer` (-1 izquierda .. 1 derecha).
 * Negativo a la derecha: girar sobre +Y lleva el frente (+Z) hacia +X, que es la izquierda del personaje.
 * @param {number} steer
 */
export function bikeSteerAngle(steer) {
  return -Math.max(-1, Math.min(1, steer || 0)) * BIKE_STEER_RAD;
}
/**
 * Balanceo de un grupo de globos sobre el nudo: dos vaivenes lentos a destiempo por grupo, más lo que se queda atrás al
 * avanzar (`fwd` 0..1) y al virar (`steer` -1 izquierda .. 1 derecha). Deja en `out` los giros x y z (rad).
 * El racimo está sobre el nudo (+Y): girar sobre +Z lo lleva hacia -X (la derecha del personaje) y sobre +X, hacia +Z.
 * @param {number} t s
 * @param {number} i grupo
 * @param {number} steer
 * @param {number} fwd
 * @param {{ x: number, z: number }} out
 */
export function swayAngles(t, i, steer, fwd, out) {
  const s = Math.max(-1, Math.min(1, steer || 0));
  const f = Math.max(-1, Math.min(1, fwd || 0));
  out.z = Math.sin(t * 1.7 + i * 2.1) * 0.06 + Math.sin(t * 0.83 + i * 1.3) * 0.035 - s * 0.2;
  out.x = Math.cos(t * 1.31 + i * 1.7) * 0.05 + Math.sin(t * 0.61 + i * 2.6) * 0.03 - f * 0.14;
  return out;
}

/** Bicicleta voladora: giro de los pedales a fondo y de las ruedas en punto muerto (rad/s), y giro máximo del manillar (rad). */
const BIKE_PEDAL_RAD_S = 8;
const BIKE_COAST_RAD_S = 5;
const BIKE_STEER_RAD = 0.55;
/** Seguimiento firme del rumbo de cámara en el aire (1/s), sin giros rezagados que provoquen volteretas. */
const AIR_YAW_FOLLOW = 11.0;
/** Huesos que toma la pose de apuntado (sin columna ni cabeza: el clip original gira el torso). */
const AIM_BONES = ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'];

const FOOT_SIDES = [
  { up: 'LeftUpLeg', leg: 'LeftLeg', foot: 'LeftFoot' },
  { up: 'RightUpLeg', leg: 'RightLeg', foot: 'RightFoot' }
];
/** Desfase (m) por debajo del cual un pie no se corrige. */
const FOOT_IK_EPS_M = 0.01;
/** (x, z, refY) => cota del suelo (terreno, puentes, escaleras y pisos). La fija main.js al cargar el mapa. */
let _groundSampler = null;
export function setSoldierGroundSampler(fn) {
  _groundSampler = typeof fn === 'function' ? fn : null;
}

/**
 * (x, y, z, yaw) => el borde del obstáculo que se salta desde ahí (shared/physics/vault.js findVaultLedge) o null. La fija
 * main.js con el mapa de la partida: con ella las manos van al borde de verdad al saltar y al trepar.
 */
let _ledgeFinder = null;
export function setSoldierLedgeFinder(fn) {
  _ledgeFinder = typeof fn === 'function' ? fn : null;
}

let _template = null; // { scene, clips: Map<string, AnimationClip>, aimPose: Map<string, Quaternion>, scale, offsetY }
let _loading = null;
/**
 * Cuerpos alternativos (characterModels.js: uniformes del Ejército de Meshy y personajes con el esqueleto de 24 huesos
 * de soldier.glb): reutilizan los clips y la pose de apuntado del soldado base; cada jugador recibe uno según el
 * personaje elegido o, con 'auto', su colorIdx. El que no carga cae al base.
 */
const SOLDIER_VARIANT_FILES = ALL_BODY_VARIANTS.map((v) => v.file);
/** @type {Array<{ scene: THREE.Object3D, clips: Map<string, THREE.AnimationClip>, aimPose: Map<string, THREE.Quaternion>, scale: number, offsetY: number, mountQuat: THREE.Quaternion, mountPos: THREE.Vector3 }>} */
let _variants = [];

/**
 * Escala de un cuerpo: `head_end` queda siempre a HEAD_END_GAME_M del suelo, así el sombrero, el moño o el pelo no
 * encogen ni agrandan el cuerpo (la paisa quedaba 11 % más baja, furina ×1,148). Sin ese hueso, o con
 * heightFrom 'box' en rigRegistry.js, la caja completa mide SOLDIER_HEIGHT_M como antes.
 * @param {THREE.Object3D} scene
 * @param {THREE.Box3} box
 * @param {import('./rigRegistry.js').RigOverride} [override]
 */
export function bodyScale(scene, box, override = {}) {
  if (override?.scaleOverride > 0) return override.scaleOverride;
  const full = SOLDIER_HEIGHT_M / Math.max(0.01, box.max.y - box.min.y);
  if (override?.heightFrom === 'box') return full;
  const end = scene.getObjectByName('head_end');
  if (!end) return full;
  const h = end.getWorldPosition(new THREE.Vector3()).y - box.min.y;
  return h > 0.3 ? HEAD_END_GAME_M / h : full;
}

/** Escala, apoyo en el piso y montaje del arma de un cuerpo con piel (plantilla compartida o variante). */
function buildBodyTemplate(scene, sourceClips, baseRest, emotes = null, ual = null, parkour = null, label = BASE_CHARACTER_FILE) {
  scene.rotation.y = SOLDIER_YAW;
  scene.updateMatrixWorld(true);
  // Perfil del esqueleto (rigProfile.js): huesos con alias renombrados, dedos, cadera en reposo y pose T o A. Es lo único
  // que necesita un personaje nuevo: con él se adaptan todos los clips de abajo
  const rig = normalizeBodyForAnim(scene, label);
  const box = new THREE.Box3().setFromObject(scene, true);
  const scale = bodyScale(scene, box, rig.override);
  const clips = retargetClipsToBody(sourceClips, scene, baseRest);
  // Gestos (bailes): vienen de otro rig de Meshy, con su propio reposo
  if (emotes) for (const [name, clip] of retargetClipsToBody(emotes.clips, scene, emotes.rest)) clips.set(name, clip);
  // Universal Animation Library (brazada y reacciones a impactos): otro rig, con su propio reposo, como los gestos.
  // Las reacciones se guardan además en versión de torso y suma (hitReaction.js), que es la que se reproduce
  // (ual.more: otros archivos de la misma librería con su propio reposo: la locomoción de soldier_loco.anim.glb)
  if (ual) {
    for (const set of [ual, ...(ual.more || [])]) {
      for (const [name, clip] of retargetClipsToBody(set.clips, scene, set.rest)) clips.set(name, clip);
    }
    for (const name of [SOLDIER_CLIPS.hitChest, SOLDIER_CLIPS.hitHead]) {
      if (clips.has(name)) clips.set(`${name}_torso_add`, torsoAdditiveClip(clips.get(name)));
    }
  }
  // Paquete de Meshy (parkourClips.js): sprint, salto, nado, saltos de obstáculos, puerta, ventana y cobertura; su propio
  // reposo, adaptado a cada cuerpo como los gestos
  if (parkour) for (const [name, clip] of retargetClipsToBody(parkour.clips, scene, parkour.rest)) clips.set(name, clip);
  // Guardia de apuntado de ESTE cuerpo (primer fotograma del clip de rifle ya adaptado a sus huesos)
  const aimPose = extractPose(clips.get(SOLDIER_CLIPS.aim), AIM_BONES);
  // Sitios de las armas guardadas en el cuerpo (tpHolster.js), medidos en su malla en reposo: antes de la pose de apuntar
  let holsterFit = null;
  try {
    holsterFit = measureHolsterFit(scene, scale, rig.override?.holster);
  } catch (err) {
    console.warn('[soldierAvatar] sin armas guardadas en el cuerpo:', err?.message || err);
  }
  // Frente del tronco (tpChest.js): para que la culata no se meta en el pecho de este cuerpo
  const chestFit = measureChestProfile(scene, scale);
  // Pose de partida en caída libre y paracaídas: la misma para todos los cuerpos (la de enlace de cada .glb es T en unos y A
  // en otros)
  const neutralPose = neutralPoseFor(baseRest, scene);
  return { scene, clips, aimPose, scale, offsetY: -box.min.y * scale, holsterFit, chestFit, rig, neutralPose, mouth: measureMouth(scene, scale, label), ...calibrateHandMount(scene, aimPose, scale, rig.override), rigOverride: rig.override };
}


/**
 * Plantilla de cuerpo para un jugador: el personaje elegido en la sala ('base', 'selva', 'oficial', 'montana') o,
 * con 'auto', una variante fija por colorIdx (mismo índice = mismo uniforme en todos los clientes).
 */
export function soldierTemplateFor(colorIdx, character = 'auto') {
  const id = resolveCharacterId(character, colorIdx, _variants.map(Boolean));
  return id === 'base' ? _template : _variants[CHARACTER_VARIANT_INDEX[id]];
}

/**
 * Personaje cuyo cuerpo lleva el jugador (el de soldierTemplateFor: si su variante no cargó, 'base'); antes de cargar
 * (el soldado y sus variantes se publican juntos, preloadSoldierModel), el que le tocará con todas cargadas. Para que
 * la ropa de los brazos de primera persona (fpArmsOutfit.js) sea la misma.
 */
export function soldierCharacterId(colorIdx, character = 'auto') {
  return resolveCharacterId(character, colorIdx, _template ? _variants.map(Boolean) : null);
}

/**
 * Copia del personaje en una pose de reposo (primer tramo del clip de espera) para retratos de la sala: mide
 * SOLDIER_HEIGHT_M, con los pies en y = 0 y mirando a +Z. null si el soldado aún no cargó.
 * @param {string} character id de shared/loadout.js
 */
export function createSoldierPortraitModel(character) {
  const tpl = soldierTemplateFor(0, character);
  if (!tpl) return null;
  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  const idle = tpl.clips.get(SOLDIER_CLIPS.idle);
  if (idle) {
    const mixer = new THREE.AnimationMixer(body);
    mixer.clipAction(idle).play();
    // Sin detener la acción: al detenerla el mezclador devuelve los huesos a la pose de enlace (T)
    mixer.setTime(Math.min(0.6, idle.duration * 0.25));
  }
  const holder = new THREE.Group();
  holder.add(body);
  holder.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  return holder;
}

/** Con qué se arma la plantilla de un personaje que llega más tarde: clips y reposos, los mismos para todos. */
let _variantSource = null;
/** Cargas en curso o hechas de personajes sueltos (índice de CHARACTER_VARIANTS → promesa). */
const _variantJobs = new Map();

/** Descarga y arma un personaje; null si no se pudo (no impide jugar con los demás). */
async function loadVariant(i) {
  const file = SOLDIER_VARIANT_FILES[i];
  try {
    const g = await loadCocoraGltf(file);
    const { clips, baseRest, emotes, ual, parkour } = _variantSource;
    return buildBodyTemplate(g.scene, clips, baseRest, emotes, ual, parkour, file);
  } catch (err) {
    console.warn(`[soldierAvatar] variante no disponible (${file}):`, err?.message || err);
    return null;
  }
}

/**
 * ¿Está ya el cuerpo de este personaje (o se sabe que no cargará)? Mientras no, sus avatares salen con el soldado base:
 * quien los crea los rehace al estar listo (net/network.js, ui/lobbyShowcase.js).
 */
export function isSoldierCharacterReady(character) {
  const i = CHARACTER_VARIANT_INDEX[character];
  return i === undefined || _variants[i] !== undefined;
}

/**
 * Carga un personaje si aún no está: al arrancar solo van los uniformes que reparte 'auto' y el propio; los demás, cuando
 * alguien de la sala lo lleva o al abrir el selector (eran ~20 cuerpos, sus texturas y sus clips en cada carga).
 * @param {string} character id de shared/loadout.js
 * @returns {Promise<void>}
 */
export async function ensureSoldierCharacter(character) {
  const i = CHARACTER_VARIANT_INDEX[character];
  if (i === undefined) return;
  await _loading;
  if (!_variantSource) _variants[i] ??= null; // el soldado no cargó: no habrá variantes
  if (_variants[i] !== undefined) return;
  let job = _variantJobs.get(i);
  if (!job) {
    job = loadVariant(i).then((tpl) => {
      _variants[i] = tpl;
      _variantJobs.delete(i);
    });
    _variantJobs.set(i, job);
  }
  await job;
}

/**
 * Suelta un personaje que nadie lleva (tras dibujar su retrato): geometría, texturas e imágenes. Quien llama se asegura de
 * que ningún avatar lo usa; si alguien lo elige después, se vuelve a cargar (de la caché del navegador).
 */
export function releaseSoldierCharacter(character) {
  const i = CHARACTER_VARIANT_INDEX[character];
  if (i === undefined || i < AUTO_VARIANT_COUNT || !_variants[i]) return;
  releaseCocoraScene(_variants[i].scene);
  _variants[i] = undefined;
}

/**
 * Precarga el soldado, sus clips, los uniformes de 'auto' y los personajes pedidos (una vez). Resuelve a true si quedó
 * listo. Los demás personajes: ensureSoldierCharacter.
 * @param {string[]} [characters]
 */
export function preloadSoldierModel(characters = []) {
  _loading ??= (async () => {
    try {
      const [base, moves, combat, weaponAnims, emoteAnims, ualAnims, parkourAnims, locoAnims, loco8Anims] = await Promise.all([
        loadCocoraGltf(BASE_CHARACTER_FILE),
        loadCocoraGltf('characters/soldier_moves.anim.glb'),
        loadCocoraGltf('characters/soldier_combat.anim.glb'),
        // Machete, lanzamientos, mina, arrodillarse y cargar armas pesadas (opcional: sin él quedan los de respaldo)
        loadCocoraGltf('characters/soldier_weapons.anim.glb').catch((err) => {
          console.warn('[soldierAvatar] clips de armas no disponibles:', err?.message || err);
          return { animations: [] };
        }),
        // Gestos (bailes; shared/emotes.js). Opcional: sin él no hay bailes
        loadCocoraGltf('characters/emotes.anim.glb').catch((err) => {
          console.warn('[soldierAvatar] gestos no disponibles:', err?.message || err);
          return null;
        }),
        // Brazada y reacciones a impactos (Universal Animation Library). Opcional: sin él se nada de pie y no hay sacudón
        loadCocoraGltf('characters/soldier_ual.anim.glb').catch((err) => {
          console.warn('[soldierAvatar] clips de la Universal Animation Library no disponibles:', err?.message || err);
          return null;
        }),
        // Sprint, salto, nado, saltos de obstáculos, puerta, ventana y cobertura de Meshy (docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md).
        // Opcional: sin él quedan los clips de antes y la pose procedural de los saltos (tpVault.js)
        loadCocoraGltf('characters/soldier_parkour.anim.glb').catch((err) => {
          console.warn('[soldierAvatar] paquete de parkour no disponible:', err?.message || err);
          return null;
        }),
        // Caminar, trotar y esprintar de la Universal Animation Library (tools/build_ual_anims.mjs --loco). Opcional: sin
        // él la locomoción usa los clips de siempre
        loadCocoraGltf('characters/soldier_loco.anim.glb').catch((err) => {
          console.warn('[soldierAvatar] locomoción de la Universal Animation Library no disponible:', err?.message || err);
          return null;
        }),
        // Caminar, correr y esprintar en 8 direcciones (paquete de Mixamo, tools/build_mixamo_loco.mjs). Opcional: sin él
        // la locomoción va solo de frente y las piernas se giran hacia el avance
        loadCocoraGltf('characters/soldier_loco8.anim.glb').catch((err) => {
          console.warn('[soldierAvatar] locomoción en 8 direcciones no disponible:', err?.message || err);
          return null;
        })
      ]);
      const baseRest = readRestPose(base.scene);
      const clips = new Map();
      // (los que el juego no reproduce no se adaptan a ningún cuerpo: rigProfile.UNUSED_CLIPS)
      for (const c of [...base.animations, ...moves.animations, ...combat.animations, ...weaponAnims.animations]) {
        if (!UNUSED_CLIPS.has(c.name)) clips.set(c.name, pinRootMotion(c, baseRest.hipsPos));
      }
      // Los gestos traen su esqueleto como nodos sueltos (sin piel): son huesos los que se llaman como los del soldado
      const emotes = emoteAnims?.animations.length
        ? { clips: new Map(emoteAnims.animations.map((c) => [c.name, c])), rest: readRestPose(emoteAnims.scene, (o) => baseRest.quats.has(o.name)) }
        : null;
      const ualSet = (g) =>
        g?.animations.length ? { clips: new Map(g.animations.map((c) => [c.name, c])), rest: readRestPose(g.scene, (o) => baseRest.quats.has(o.name)), more: [] } : null;
      const locoSet = ualSet(locoAnims);
      const loco8Set = ualSet(loco8Anims);
      const ual = ualSet(ualAnims) ?? locoSet ?? loco8Set;
      for (const set of [locoSet, loco8Set]) if (ual && set && ual !== set) ual.more.push(set);
      // Muerte por un golpe desde la izquierda: el paquete solo trae la de la derecha; en espejo, una vez
      const deathRight = loco8Set?.clips.get(SOLDIER_CLIPS.deathRight);
      if (deathRight) {
        try {
          loco8Set.clips.set(SOLDIER_CLIPS.deathLeft, mirrorClip(deathRight, loco8Anims.scene, SOLDIER_CLIPS.deathLeft));
        } catch (err) {
          console.warn('[soldierAvatar] sin la muerte hacia la derecha en espejo:', err?.message || err);
        }
      }
      let parkour = null;
      if (parkourAnims?.animations.length) {
        const rest = readRestPose(parkourAnims.scene, (o) => baseRest.quats.has(o.name));
        parkour = { clips: prepareParkourClips(parkourAnims.animations, rest.hipsY, rest.hipsPos), rest };
        // Cobertura alta asomándose por el otro lado: en espejo, una vez (luego se adapta a cada cuerpo como las demás)
        const wall = parkour.clips.get(PARKOUR_CLIPS.coverWall);
        if (wall) {
          try {
            parkour.clips.set(COVER_WALL_MIRROR_CLIP, mirrorClip(wall, parkourAnims.scene, COVER_WALL_MIRROR_CLIP));
          } catch (err) {
            console.warn('[soldierAvatar] sin la cobertura alta en espejo:', err?.message || err);
          }
        }
      }
      const baseTpl = buildBodyTemplate(base.scene, clips, baseRest, emotes, ual, parkour);
      // Variantes opcionales: una que falle (null) no impide jugar con las demás (o con el soldado base). Se conserva la
      // posición de cada archivo para que el personaje elegido sea el mismo cuerpo; undefined = aún sin cargar
      _variantSource = { clips, baseRest, emotes, ual, parkour };
      const wanted = new Set(characters.map((id) => CHARACTER_VARIANT_INDEX[id]).filter((i) => i !== undefined));
      for (let i = 0; i < AUTO_VARIANT_COUNT; i++) wanted.add(i);
      const list = new Array(SOLDIER_VARIANT_FILES.length).fill(undefined);
      await Promise.all([...wanted].map(async (i) => {
        list[i] = await loadVariant(i);
      }));
      _variants = list;
      // El base se publica con las variantes ya resueltas: entre medias soldierCharacterId (la ropa de los brazos de
      // primera persona) habría resuelto 'base' con las variantes aún sin cargar, distinto del cuerpo que acaba llevando
      _template = baseTpl;
      return true;
    } catch (err) {
      console.warn('[soldierAvatar] no se pudo cargar el soldado:', err?.message || err);
      return false;
    }
  })();
  return _loading;
}

// Calcula una sola vez cómo montar el arma en la mano: con la pose de apuntado aplicada, el cañón (+Z del arma)
// debe quedar hacia el frente del avatar y horizontal. Así no hay que ajustar ángulos a mano por cada rig.
function calibrateHandMount(scene, aimPose, scale, override = null) {
  const bones = new Map();
  scene.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  const hand = bones.get('RightHand');
  if (!hand) return { mountQuat: new THREE.Quaternion(), mountPos: new THREE.Vector3(), palmL: null };
  // Centro de cada palma en el espacio del hueso de la mano (se mide en la pose de reposo, antes de apuntar)
  scene.updateMatrixWorld(true);
  const palmR = measurePalm(scene, hand);
  const palmL = measurePalm(scene, bones.get('LeftHand'));
  const saved = new Map();
  for (const [name, q] of aimPose) {
    const b = bones.get(name);
    if (!b) continue;
    saved.set(b, b.quaternion.clone());
    b.quaternion.copy(q);
  }
  scene.updateMatrixWorld(true);
  const handQuat = hand.getWorldQuaternion(new THREE.Quaternion());
  const handScale = hand.getWorldScale(new THREE.Vector3()).x;
  const inv = handQuat.clone().invert();
  const mountQuat = inv.clone(); // handQuat * mountQuat = identidad (ejes del avatar)
  // Empuñadura en el centro de la palma de ESTE cuerpo (cada malla tiene la mano a otra distancia de la muñeca); sin
  // medida, el desplazamiento fijo: metros del avatar -> unidades de la plantilla -> espacio local del hueso
  const mountPos = override?.handMount ? new THREE.Vector3(...override.handMount) : palmR ? palmR.clone() : GRIP_OFFSET_M.clone().divideScalar(scale).applyQuaternion(inv).divideScalar(handScale);
  // Orientación de cada mano RESPECTO AL ARMA en la pose de apuntado (el arma calibrada = ejes del avatar): la
  // primera persona la reutiliza para que las palmas envuelvan empuñadura y guardamanos
  const rightHandRel = handQuat.clone();
  const leftHandRel = bones.get('LeftHand') ? bones.get('LeftHand').getWorldQuaternion(new THREE.Quaternion()) : handQuat.clone();
  for (const [b, q] of saved) b.quaternion.copy(q); // la plantilla vuelve a su pose de reposo antes de clonarse
  scene.updateMatrixWorld(true);
  // Mango dentro del puño cerrado (cuerpos con dedos): cuchillo y machete
  const fistR = measureFistGrip(hand, bones, 'Right');
  const fistL = measureFistGrip(bones.get('LeftHand'), bones, 'Left');
  // Manos rígidas (La garra, sin huesos de dedos): el mismo marco medido en la palma, para lo que se sostiene o se toca
  // (curarse, los mandos del vehículo, el asa del escudo): sin él los brazos se quedaban colgando
  const gripR = fistR || rigidFist(hand, palmR);
  const gripL = fistL || rigidFist(bones.get('LeftHand'), palmL);
  return { mountQuat, mountPos, rightHandRel, leftHandRel, palmL, fistR, fistL, gripR, gripL };
}

/**
 * Marco del puño (handGrip.measureFistGrip) de una mano sin dedos: en el reposo en pose A los nudillos siguen la mano y el
 * pulgar mira al frente (+Z del cuerpo).
 * @param {THREE.Bone | undefined} hand
 * @param {THREE.Vector3 | null} palm centro de la palma en el espacio del hueso
 */
function rigidFist(hand, palm) {
  if (!hand || !palm) return null;
  const y = hand.localToWorld(palm.clone()).sub(hand.getWorldPosition(new THREE.Vector3())).normalize();
  const z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).premultiply(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
  return { pos: palm.clone(), quat };
}

/**
 * Centro de la palma: centroide (en la pose de reposo) de los vértices cuyo hueso dominante es `hand`, expresado en
 * el espacio local de ese hueso, así sirve en cualquier pose. null si la malla no tiene vértices de esa mano.
 * @param {THREE.Object3D} scene
 * @param {THREE.Bone | undefined} hand
 */
function measurePalm(scene, hand) {
  if (!hand) return null;
  const pts = [];
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const idx = o.skeleton.bones.indexOf(hand);
    // Los dedos (huesos hijos de la mano) cuentan como mano: la palma medida es la misma que sin ellos
    const underHand = (b) => {
      for (let p = b?.parent; p; p = p.parent) if (p === hand) return true;
      return false;
    };
    const fingerIdx = new Set(o.skeleton.bones.map((b, i) => (underHand(b) ? i : -1)).filter((i) => i >= 0));
    const { position, skinIndex, skinWeight } = o.geometry.attributes;
    if (idx < 0 || !position || !skinIndex || !skinWeight) return;
    for (let i = 0; i < position.count; i++) {
      let best = -1;
      let bw = 0;
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(i, k);
        if (w > bw) { bw = w; best = skinIndex.getComponent(i, k); }
      }
      if (best !== idx && !fingerIdx.has(best)) continue;
      v.fromBufferAttribute(position, i);
      o.applyBoneTransform(i, v);
      o.localToWorld(v);
      hand.worldToLocal(v);
      pts.push(v.x, v.y, v.z);
    }
  });
  // Sin puños ni mangas anchas (palmMeasure.js): sin esto la empuñadura de la novia quedaba 4,6 cm de lado
  const c = palmCenter(pts);
  return c ? new THREE.Vector3(c[0], c[1], c[2]) : null;
}

const _qHandParent = new THREE.Quaternion();
/** Lleva un hueso (fracción `t`) a una orientación dada en el mundo. */
function slerpBoneToWorldQuat(bone, worldQuat, t) {
  if (!bone?.parent || t <= 0.001) return;
  bone.parent.getWorldQuaternion(_qHandParent).invert().multiply(worldQuat);
  bone.quaternion.slerp(_qHandParent, Math.min(1, t));
}

export function isSoldierModelReady() {
  return _template !== null;
}


/** Peso del gesto frente a la locomoción (el mixer promedia: 30 frente a ~1 deja el baile casi puro). */
const EMOTE_WEIGHT = 30;
/** Segundos de transición al empezar y al cortar un gesto. */
const EMOTE_FADE_S = 0.25;
/** Peso del gesto por debajo del cual el arma vuelve a la mano al terminarlo (~0,1 s después). */
const EMOTE_WEAPON_BACK_AT = 0.55;

// Los clips "inplace" aún pueden desplazar la cadera en X/Z: se fija en el reposo del soldado (clipRetarget.js la lleva
// luego al reposo de cada cuerpo) para que el avatar no se separe de su posición de red y no dé tirones al pasar de un
// clip a otro (la altura sí se conserva: agacharse y caer bajan la cadera).
function pinRootMotion(clip, rest = null) {
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.position') || !/Hips/i.test(track.name)) continue;
    const v = track.values;
    const x0 = rest ? rest.x : v[0];
    const z0 = rest ? rest.z : v[2];
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
  return clip;
}

// Primer fotograma de un clip como pose estática por hueso (para la postura de apuntado)
function extractPose(clip, bones) {
  const pose = new Map();
  if (!clip) return pose;
  for (const track of clip.tracks) {
    const [node, prop] = track.name.split('.');
    if (prop !== 'quaternion' || !bones.includes(node)) continue;
    pose.set(node, new THREE.Quaternion().fromArray(track.values, 0));
  }
  return pose;
}

const _lateral = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _flightUp = new THREE.Vector3();
const _upVec = new THREE.Vector3();
/** Ejes del cuerpo para el salto de obstáculos (tpVault.js): los mismos vectores, ya al día en cada pose. */
/** Cubierto con el clip de Meshy: parte de la inclinación procedural hacia el obstáculo que se conserva. */
const COVER_CLIP_LEAN = 0.35;
const _vaultAxes = { lateral: _lateral, forward: _forward, up: _upVec };
/** Velocidad del avatar en sus ejes para la mezcla de locomoción (se reutiliza: sin memoria por fotograma). */
const _locoMove = { fwd: 0, side: 0 };
const _target = new THREE.Vector3();
const _neckLocal = new THREE.Vector3();
const _euler = new THREE.Euler();
const _yAxisUp = new THREE.Vector3(0, 1, 0);
const _qPitch = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _pA = new THREE.Vector3();
// Escudo antidisturbios levantado (shieldProp.js, shieldCarry.js): temporales de la mano izquierda en el asa
// (+Z adelante, +X la izquierda del jugador): abajo, hacia el centro y adelante, con el codo doblado
const _shieldQ = new THREE.Quaternion();
const _shieldH = new THREE.Vector3();
const _shieldV = new THREE.Vector3();
/** Lo que se adelanta el hombro izquierdo para llegar al asa (rad). */
const SHIELD_PROTRACT = 0.35;
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _fpZeroTp = Object.freeze({ x: 0, y: 0, z: 0 });
const _vB = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _ankle = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _up = new THREE.Vector3();
const _side = new THREE.Vector3();
const _supShoulder = new THREE.Vector3();
const _supElbow = new THREE.Vector3();
const _supWrist = new THREE.Vector3();
/** Lo que puede girar la clavícula izquierda para que la mano llegue al guardamanos (rad; boneIK.protractToReach). */
const SUPPORT_PROTRACT = 0.3;

// ---------------------------------------------------------------------------------------------------------------
// Poses procedurales compartidas por el jugador y la tripulación de las aeronaves (misma calibración).
// Todas trabajan en el marco `frame` (un Object3D a escala métrica con el origen en el piso y +Z al frente).
// ---------------------------------------------------------------------------------------------------------------

/** Gira `bone` para que su hijo `child` apunte a `target` (mundo); `blend` 0..1. */
function aimBoneAt(bone, child, target, blend = 1) {
  if (!bone || !child || blend <= 0.001) return;
  bone.getWorldPosition(_pA);
  child.getWorldPosition(_pB);
  _vA.subVectors(_pB, _pA);
  _vB.subVectors(target, _pA);
  if (_vA.lengthSq() < 1e-10 || _vB.lengthSq() < 1e-10) return;
  _vA.normalize();
  _vB.normalize();
  const angle = _vA.angleTo(_vB);
  if (angle < 1e-4) return;
  _axis.crossVectors(_vA, _vB);
  if (_axis.lengthSq() < 1e-12) return;
  rotateBoneWorld(bone, _axis.normalize(), angle * blend);
}

/**
 * Rodilla de una pierna de longitudes fijas entre cadera y tobillo (marco local, +Z al frente): queda en el plano
 * vertical que los une, flexionada hacia delante. Si no alcanza, la pierna queda estirada hacia el tobillo.
 */
function solveKnee(hip, ankle, thigh, shin, out) {
  _vA.subVectors(ankle, hip);
  const d = Math.min(_vA.length(), thigh + shin - 1e-4);
  _vA.normalize();
  const a = (thigh * thigh - shin * shin + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, thigh * thigh - a * a));
  // Perpendicular a la pierna hacia el frente (+Z) dentro del plano vertical
  _vB.set(0, 0, 1).addScaledVector(_vA, -_vA.z);
  if (_vB.lengthSq() < 1e-8) _vB.set(0, 0, 1);
  _vB.normalize();
  return out.copy(hip).addScaledVector(_vA, a).addScaledVector(_vB, h);
}

/** Lleva una pierna a rodilla/tobillo dados (coordenadas de `frame`) y deja la bota plana sobre el piso. */
function placeLeg(frame, bones, side, kneeLocal, ankleLocal, blend) {
  const upLeg = bones.get(side.upLeg);
  const leg = bones.get(side.leg);
  const foot = bones.get(side.foot);
  const toe = bones.get(side.toe);
  if (!upLeg || !leg || !foot) return;
  aimBoneAt(upLeg, leg, frame.localToWorld(_pC.copy(kneeLocal)), blend);
  aimBoneAt(leg, foot, frame.localToWorld(_pC.copy(ankleLocal)), blend);
  if (toe) {
    // Punta del pie al frente y a la altura de la suela: bota apoyada sin hundirse ni levantarse
    frame.worldToLocal(foot.getWorldPosition(_pC));
    const footLen = foot.getWorldPosition(_pA).distanceTo(toe.getWorldPosition(_pB));
    const dy = _pC.y - TOE_H;
    const horiz = Math.sqrt(Math.max(0.0001, footLen * footLen - dy * dy));
    _toe.set(_pC.x + side.sign * 0.02, TOE_H, _pC.z + horiz);
    aimBoneAt(foot, toe, frame.localToWorld(_toe), blend);
  }
}

/**
 * Sentado (banco de tropa o butaca de cabina): cadera exactamente sobre el cojín, espalda junto al respaldo, muslos
 * casi paralelos al asiento, rodillas a ~95-100°, botas planas en el piso y manos sobre los muslos o los mandos.
 * Sustituye a la antigua rotación fija de cadera/rodilla sobre el clip, que hundía la pelvis en la lona y doblaba
 * la pierna derecha hacia atrás (el idle tiene una pierna adelantada).
 * @param {{ frame: THREE.Object3D, body: THREE.Object3D, bones: Map<string, THREE.Object3D> }} rig
 * @param {number} blend 0..1
 * @param {{ seatTopY: number, backZ: number, floorY?: number, hands?: (THREE.Vector3|null)[] | null }} seat
 *   floorY: piso de la cabina sobre los pies del marco (carros civiles: su piso va más alto que el del Hummer); las botas
 *   van adelante, apoyadas en él (pedales), con la pierna casi estirada
 */
export function applySeatedPose(rig, blend, seat) {
  if (blend <= 0.01) return;
  const { frame, body, bones } = rig;
  const upL = bones.get('LeftUpLeg');
  const upR = bones.get('RightUpLeg');
  if (!upL || !upR) return;

  // 0) Pelvis de frente: el idle la deja girada (una pierna adelantada); se endereza sobre la vertical
  _up.set(0, 1, 0).transformDirection(frame.matrixWorld);
  frame.worldToLocal(upL.getWorldPosition(_pA));
  frame.worldToLocal(upR.getWorldPosition(_pB));
  rotateBoneWorld(bones.get('Hips'), _up, Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x) * blend);

  // 1) Cadera sobre el cojín y espalda a BACK_GAP del respaldo (corrige la altura medida, no la supone)
  frame.worldToLocal(upL.getWorldPosition(_pA));
  frame.worldToLocal(upR.getWorldPosition(_pB));
  _hip.addVectors(_pA, _pB).multiplyScalar(0.5);
  const targetY = seat.seatTopY + GLUTE_DEPTH;
  const targetZ = seat.backZ + BACK_GAP - BACK_FROM_HIP;
  const bodyScale = body.parent ? body.parent.getWorldScale(_pC).y / frame.getWorldScale(_vA).y : 1;
  body.position.y += ((targetY - _hip.y) * blend) / bodyScale;
  body.position.z += ((targetZ - _hip.z) * blend) / bodyScale;

  // 2) Tronco apoyado en el respaldo
  _side.set(1, 0, 0).transformDirection(frame.matrixWorld);
  rotateBoneWorld(bones.get('Spine01'), _side, -SIT_LEAN * blend);

  // 3) Piernas: muslo hasta la rodilla (pendiente justa para que la pantorrilla baje vertical hasta el tobillo)
  for (const side of LEG_SIDES) {
    const up = bones.get(side.upLeg);
    const leg = bones.get(side.leg);
    const foot = bones.get(side.foot);
    if (!up || !leg || !foot) continue;
    const thigh = up.getWorldPosition(_pA).distanceTo(leg.getWorldPosition(_pB)) / frame.getWorldScale(_vA).y;
    const shin = leg.getWorldPosition(_pA).distanceTo(foot.getWorldPosition(_pB)) / frame.getWorldScale(_vA).y;
    frame.worldToLocal(up.getWorldPosition(_hip));
    if (seat.floorY !== undefined) {
      const ay = seat.floorY + ANKLE_H;
      const reach = (thigh + shin) * 0.9;
      const dy = Math.max(0, _hip.y - ay);
      _ankle.set(_hip.x + side.sign * 0.07, ay, _hip.z + Math.sqrt(Math.max(0.01, reach * reach - dy * dy)));
      solveKnee(_hip, _ankle, thigh, shin, _knee);
      placeLeg(frame, bones, side, _knee, _ankle, blend);
      continue;
    }
    const drop = _hip.y - ANKLE_H;
    const shinDown = shin * Math.cos(SHIN_FWD);
    const sinT = Math.max(-0.2, Math.min(0.7, (drop - shinDown) / Math.max(0.05, thigh)));
    const cosT = Math.sqrt(1 - sinT * sinT);
    _knee.set(_hip.x + side.sign * 0.03, _hip.y - thigh * sinT, _hip.z + thigh * cosT);
    _ankle.set(_hip.x + side.sign * 0.05, _knee.y - shinDown, _knee.z + shin * Math.sin(SHIN_FWD));
    placeLeg(frame, bones, side, _knee, _ankle, blend);
  }

  // 4) Manos: a los mandos si los hay, si no apoyadas sobre la mitad de cada muslo
  for (let i = 0; i < LEG_SIDES.length; i++) {
    const side = LEG_SIDES[i];
    const hand = bones.get(side.hand);
    if (!hand) continue;
    const ctrl = seat.hands?.[i];
    if (ctrl) {
      _pC.copy(ctrl);
    } else {
      const up = bones.get(side.upLeg);
      const leg = bones.get(side.leg);
      frame.worldToLocal(up.getWorldPosition(_hip));
      frame.worldToLocal(leg.getWorldPosition(_knee));
      _pC.lerpVectors(_hip, _knee, 0.6);
      _pC.x += side.sign * 0.035;
      _pC.y += 0.1;
      frame.localToWorld(_pC);
    }
    solveTwoBoneIK(bones.get(side.arm), bones.get(side.fore), hand, _pC, blend);
  }
}

/**
 * Artillero de pie en el afuste: rodillas algo flexionadas, pie izquierdo adelantado, tronco inclinado hacia el
 * arma y girado con el afuste, manos en las empuñaduras (siguen pan/tilt) y retroceso en hombros al disparar.
 * @param {{ frame: THREE.Object3D, body: THREE.Object3D, bones: Map<string, THREE.Object3D> }} rig
 * @param {{ gripL: THREE.Vector3, gripR: THREE.Vector3, twist: number, recoil: number }} g
 */
export function applyGunnerPose(rig, g) {
  const { frame, body, bones } = rig;
  const scale = frame.getWorldScale(_vA).y;
  body.position.y -= 0.05 / (body.parent ? body.parent.getWorldScale(_pC).y / scale : 1);
  _side.set(1, 0, 0).transformDirection(frame.matrixWorld);
  _up.set(0, 1, 0).transformDirection(frame.matrixWorld);
  // Torso: se inclina hacia el arma y gira con el afuste (la cadera acompaña un poco, el resto la columna)
  rotateBoneWorld(bones.get('Hips'), _up, g.twist * 0.25);
  rotateBoneWorld(bones.get('Spine01'), _up, g.twist * 0.55);
  rotateBoneWorld(bones.get('Spine01'), _side, 0.17 + g.recoil * 0.02);
  // Piernas: base firme, pie izquierdo adelantado y derecho atrás, botas planas. La rodilla se resuelve con las
  // longitudes reales de muslo y pantorrilla (flexionada hacia el frente) para que el tobillo llegue al piso
  for (const side of LEG_SIDES) {
    const up = bones.get(side.upLeg);
    const leg = bones.get(side.leg);
    const foot = bones.get(side.foot);
    if (!up || !leg || !foot) continue;
    const thigh = up.getWorldPosition(_pA).distanceTo(leg.getWorldPosition(_pB)) / scale;
    const shin = leg.getWorldPosition(_pA).distanceTo(foot.getWorldPosition(_pB)) / scale;
    frame.worldToLocal(up.getWorldPosition(_hip));
    _ankle.set(side.sign * 0.15, ANKLE_H, side.sign > 0 ? 0.12 : -0.12);
    solveKnee(_hip, _ankle, thigh, shin, _knee);
    placeLeg(frame, bones, side, _knee, _ankle, 1);
  }
  // Hombros: sacudida corta con cada pulso de retroceso
  if (g.recoil > 0.001) {
    rotateBoneWorld(bones.get('LeftShoulder'), _side, g.recoil * 0.026);
    rotateBoneWorld(bones.get('RightShoulder'), _side, g.recoil * 0.026);
  }
  solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), bones.get('LeftHand'), g.gripL, 1);
  solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), bones.get('RightHand'), g.gripR, 1);
}

/**
 * @param {string} name
 * @param {number} colorIdx
 * @param {boolean} isLocal
 * @param {{ createParachute: () => THREE.Object3D, createOverheadPlate: (name: string, hex: string) => THREE.Sprite, colors: string[] }} deps
 */
export function createSoldierAvatar(
  name,
  colorIdx,
  isLocal,
  deps,
  weaponSkins = null,
  character = 'auto',
  parachutePref = 'auto'
) {
  const tpl = soldierTemplateFor(colorIdx, character);
  const accentHex = deps.colors[colorIdx % deps.colors.length];
  const root = new THREE.Group();
  root.name = `avatar_${name}`;

  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  // root -> flight (pivote a la altura del vientre: planeo, alabeo y giro con retraso) -> body
  const flight = new THREE.Group();
  flight.rotation.order = 'YXZ';
  flight.position.y = FLIGHT_PIVOT_Y;
  const bodyBaseY = tpl.offsetY - FLIGHT_PIVOT_Y;
  body.position.y = bodyBaseY;
  // Cadera adelantada o atrasada del .glb respecto a la raíz (rigRegistry.js: bodyOffsetZ, m)
  const bodyOffsetZ = tpl.rigOverride?.bodyOffsetZ ?? 0;
  body.position.z = bodyOffsetZ;
  flight.add(body);
  root.add(flight);

  // Material propio por avatar (opacidad de cámara cercana y destello de daño) con la textura compartida y un
  // tinte leve del color del jugador para distinguir a cada uno
  const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(accentHex), 0.22);
  if (tpl.rigOverride?.colorScale) tint.multiplyScalar(tpl.rigOverride.colorScale); // ropa casi blanca: rigRegistry.js
  const mats = [];
  const bones = new Map();
  const bindPose = [];
  // Pose de partida en el aire (la neutra común a todos los cuerpos: clipRetarget.neutralPoseFor)
  const airPose = [];
  // Pose que dejó el mixer en el último paso, antes de las capas procedurales (ver graph.update más abajo)
  const mixerPose = [];
  let mixerPoseValid = false;
  body.traverse((o) => {
    if (o.isBone) {
      bones.set(o.name, o);
      bindPose.push([o, o.quaternion.clone(), o.position.clone()]);
      airPose.push([o, (tpl.neutralPose?.get(o.name) || o.quaternion).clone()]);
      mixerPose.push([o, o.quaternion.clone(), o.position.clone()]);
    }
    if (o.isMesh) {
      o.material = o.material.clone();
      o.material.color.copy(tint);
      o.material.emissive = new THREE.Color(0x000000);
      // La caja de la malla con piel no sigue la animación: esfera fija y holgada (avatarPerf.useAvatarCullSphere)
      if (o.isSkinnedMesh) useAvatarCullSphere(o);
      else o.frustumCulled = false;
      mats.push(o.material);
    }
  });
  // Huesos de torsión de los brazos (twistBones.js): solo los cuerpos que los traen (la plantilla modular); null en los demás
  let twistSkeleton = null;
  body.traverse((o) => { if (!twistSkeleton && o.isSkinnedMesh) twistSkeleton = o.skeleton; });
  const twistRig = twistSkeleton ? createTwistRig(bones, twistSkeleton) : null;
  // Hueso del pecho: el perfil del tronco (tpChest.js) se midió en su espacio
  const chestBone = tpl.chestFit ? chestBoneOf(bones) : null;
  // Borde de silueta (calidad alta, WebGL): una copia de la malla con las caras al revés (charOutline.js). El avatar propio no lo lleva
  // (su material se funde al acercar la cámara)
  if (!isLocal && readQualityPreset().outline) {
    const skins = [];
    body.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
    for (const m of skins) addCharacterOutline(m);
  }
  // Huesos colgantes de falda (Skirt_*): un resorte los mueve; null en los cuerpos que no los tienen
  const springs = createSpringBones(bones);
  // Manos de cinco dedos (guantes) en lugar de la manopla, con el mismo agarre que en primera persona
  const gloves = attachFingerHands(bones, body);
  if (gloves) {
    // Geometría compartida entre los avatares del mismo personaje (handModel.js): no se libera con el avatar
    if (gloves.shared) markSharedCocoraResource(gloves.mesh.geometry);
    gloves.material.color.multiply(tint);
    mats.push(gloves.material);
  }
  const fadeMeshes = prepareAvatarMaterialsForFade(mats, isLocal, root);

  // Armas de época en la mano derecha (mismo contrato que las procedurales: cañón +Z y muzzleTip)
  const rightHand = bones.get('RightHand');
  const leftHand = bones.get('LeftHand');
  const weaponMount = new THREE.Group();
  weaponMount.name = 'weaponMount';
  // Dedos (si el cuerpo los tiene): se cierran sobre lo que sostiene cada mano
  const handRigR = createHandRig(bones, 'Right');
  const handRigL = createHandRig(bones, 'Left');
  if (handRigR) handRigR.five = gloves?.Right || null;
  if (handRigL) handRigL.five = gloves?.Left || null;
  // Los huesos de Meshy heredan la escala de la armadura (p. ej. ×0.01): se compensa con la escala real del
  // hueso para que el arma y el botiquín midan sus metros reales
  root.updateMatrixWorld(true);
  const handScale = rightHand ? rightHand.getWorldScale(new THREE.Vector3()).x : 1;
  weaponMount.scale.setScalar(1 / handScale);
  weaponMount.quaternion.copy(tpl.mountQuat);
  weaponMount.position.copy(tpl.mountPos);
  (rightHand || root).add(weaponMount);
  // Armas con la apariencia elegida por el jugador (sincronizada por red); se pueden cambiar en caliente
  const weapons = deps.createWeapons(weaponSkins);
  const weaponKeys = Object.keys(weapons);
  let currentSkins = { ...(weaponSkins || {}) };
  for (const k of weaponKeys) {
    weapons[k].visible = k === 'fists';
    weaponMount.add(weapons[k]);
  }
  const matrices = attachAvatarMatrices(root, flight, weaponMount); // solo se recalcula lo que cambia (avatarMatrices.js)
  // Armas que lleva y no tiene en la mano, guardadas en el cuerpo (tpHolster.js): espalda, muslo y cinto. owned: lo que
  // lleva (setStowedWeapons; el machete siempre); holsterDirty: recolocar al cambiar de arma o de lo que lleva
  const holster = createHolsterRig(tpl.holsterFit, bones);
  const owned = Object.fromEntries(HOLSTER_ORDER.map((id) => [id, false]));
  const ownsWeapon = (id) => owned[id] === true;
  const holsterWant = { back: null, thigh: null, belt: null };
  const holsterIn = { seated: false, parachute: false, far: false, faded: false };
  let holsterDirty = true;
  /** Recoloca las armas guardadas si cambió algo y decide qué sitios se ven en este estado (sin asignar). */
  function updateHolsters() {
    if (!holster) return;
    if (holsterDirty) {
      holsterDirty = false;
      // (saltando un obstáculo la de la mano también se guarda: st.handsBusy)
      const inHand = st.handsBusy ? null : st.activeWeapon;
      pickHolstered((id) => ownsWeapon(id) || (st.handsBusy && id === st.activeWeapon), inHand, holsterWant);
      syncHolsters(holster, weapons, weaponMount, holsterWant, inHand);
    }
    holsterIn.seated = st.sitBlend > 0.5;
    holsterIn.parachute = st.state === PLAYER_STATE.PARACHUTING;
    holsterIn.far = st.animStride >= 4;
    holsterIn.faded = st.lastAlpha <= 0.25 || st.mountView;
    const lift = st.choice?.node === SOLDIER_NODES.swimFwd ? SWIM_LIFT : 0;
    st.backLift += (lift - st.backLift) * 0.12;
    if (Math.abs(lift - st.backLift) < 2e-3) st.backLift = lift;
    liftBack(holster, st.backLift);
    for (let i = 0; i < HOLSTER_SPOTS.length; i++) {
      const spot = HOLSTER_SPOTS[i];
      const g = holster.groups[spot];
      if (!g) continue;
      const on = !st.downedPose && holsterShown(spot, holsterIn); // abatido: sin armas encima
      if (g.visible !== on) g.visible = on;
    }
  }

  // Reanimando a un compañero (de rodillas): el mismo estuche de curarse, cerrado, en la mano izquierda
  let reviveKit = false;
  // Curarse (tarea 20, tpHeal.js): guardar el arma, vendarse el antebrazo o abrir el botiquín y pincharse, con IK
  const heal = createTpHeal({ root, body, bones, bindPose, fistR: tpl.gripR, fistL: tpl.gripL, makeMat: toToonMaterial, markShared: markSharedCocoraResource });
  // Gesto de la tecla E (tpInteract.js): la izquierda se estira hacia la puerta o el objeto y vuelve; y el mando del dron
  const interact = createTpInteract({ root, bones, leftHand: bones.get('LeftHand'), rightHand: bones.get('RightHand') });
  // Nadar (tpSwim.js): crol a ras del agua con la cabeza fuera, flotar meciéndose y las manos en la orilla al trepar
  const swim = createTpSwim({ root, bones, meshyCrawl: tpl.clips.has(SOLDIER_CLIPS.swimCrawl) });
  const _healGrips = { right: 'cup', left: 'relaxed' };
  // Porro del gesto «Echarse un porro»: en los dedos, a la boca en cada calada y con humo (tpSmoke.js)
  const tpSmoke = createTpSmoke({ root, bones, handScale, grip: tpl.gripR, mouth: tpl.mouth });
  const cigarProp = tpSmoke.prop;

  // Mortero / tatuco emplazado: el arma plantada en el suelo (una por arma, creada al primer uso), la granada que se
  // carga por la boca y la coreografía de las manos (deployProps.js)
  const deployProps = new Map();
  const deployRounds = new Map();
  const deployHands = { right: new THREE.Vector3(), left: new THREE.Vector3(), round: new THREE.Vector3(), roundVisible: false, roundIn: 0, flinch: 0 };
  const tripodReload = { right: new THREE.Vector3(), left: new THREE.Vector3(), cover: 0, belt: false };
  const deployIn = { mouth: new THREE.Vector3(), axis: new THREE.Vector3(), restR: new THREE.Vector3(), restL: new THREE.Vector3(), dropT: -1, reloadP: -1, loaded: true };
  function deployPropFor(id) {
    if (!deployProps.has(id)) {
      const g = createDeployProp(id, EXPLOSIVES[WEAPONS[id]?.projectile]?.launchAngleDeg ?? 60);
      if (g) {
        g.visible = false;
        root.add(g);
      }
      deployProps.set(id, g);
    }
    return deployProps.get(id);
  }
  function deployRoundFor(kind) {
    if (!deployRounds.has(kind)) {
      const r = createMortarRound(kind);
      root.add(r);
      deployRounds.set(kind, r);
    }
    return deployRounds.get(kind);
  }

  const parachute = deps.createParachute(parachutePref, colorIdx);
  // Cómo se lleva (parachuteBuilders.js): con las dos manos en los elevadores (los de tela y el de bolsas), con una sola
  // (`grip`: sombrilla, globos) o montado en él (`bike`: la bicicleta, con sus piezas móviles)
  const chuteModel = parachute.getObjectByName('parachuteModel');
  const chuteGrip = chuteModel?.userData.grip || null;
  // Grupos que se mecen sobre su origen (los globos, sobre el nudo del puño)
  const chuteSway = (chuteModel?.userData.sway || []).map((n) => chuteModel.getObjectByName(n)).filter(Boolean);
  const chuteBike = chuteModel?.userData.bike
    ? {
        steer: chuteModel.getObjectByName('bikeSteer'),
        crank: chuteModel.getObjectByName('bikeCrank'),
        pedalL: chuteModel.getObjectByName('bikePedalL'),
        pedalR: chuteModel.getObjectByName('bikePedalR'),
        wheelF: chuteModel.getObjectByName('bikeWheelF'),
        wheelR: chuteModel.getObjectByName('bikeWheelR'),
        axis: new THREE.Vector3().fromArray(chuteModel.userData.bike.axis),
        grips: chuteModel.userData.bike.grips,
        crankAngle: 0,
        wheelAngle: 0
      }
    : null;
  // Todos cuelgan de la raíz, que se recorre en cada fotograma (avatarMatrices.js: lo que cuelga del cuerpo, de lejos,
  // solo se actualiza con cada pose nueva y se vería a tirones). La bicicleta copia la inclinación del cuerpo en applyFlight
  root.add(parachute);
  // Sombrilla: en la otra mano, el bolso (cuelga de la mano izquierda, no del paracaídas)
  const carpetBag = chuteGrip?.poppins ? createCarpetBag() : null;
  if (carpetBag) root.add(carpetBag);
  /** Dónde va el paracaídas respecto al punto sobre el que gira el cuerpo (`flight`, a FLIGHT_PIVOT_Y de los pies). */
  const chuteFromPivot = new THREE.Vector3(parachute.position.x, parachute.position.y - FLIGHT_PIVOT_Y, parachute.position.z);

  /**
   * Montado en la bicicleta: pedalea al avanzar (si no, va en punto muerto con las ruedas girando), la dirección gira
   * hacia donde se vira, los pies van a los pedales y las manos a los puños del manillar.
   */
  function applyBikePose(cb, dt) {
    const b = chuteBike;
    const fwd = st.chuteFwd || 0;
    b.crankAngle = (b.crankAngle + dt * BIKE_PEDAL_RAD_S * (fwd > 0.1 ? fwd : 0)) % (Math.PI * 2);
    b.wheelAngle = (b.wheelAngle + dt * (BIKE_COAST_RAD_S + BIKE_PEDAL_RAD_S * Math.max(0, fwd))) % (Math.PI * 2);
    b.crank.rotation.x = b.crankAngle;
    b.pedalL.rotation.x = b.pedalR.rotation.x = -b.crankAngle;
    b.wheelF.rotation.x = b.wheelR.rotation.x = b.wheelAngle;
    // asymArm > 0 es virar a la derecha (tecla D) y la derecha del personaje es -X: el giro sobre el eje, negativo
    b.steer.quaternion.setFromAxisAngle(b.axis, bikeSteerAngle(st.aero.asymArm));
    parachute.updateWorldMatrix(true, true);
    // Tronco algo echado hacia el manillar, muslos al frente y rodillas dobladas: desde ahí la IK lleva cada pie a su pedal
    rotateBoneWorld(bones.get('Spine01'), _lateral, 0.14 * cb);
    for (let i = 0; i < LEG_SIDES.length; i++) {
      const side = LEG_SIDES[i];
      rotateBoneWorld(bones.get(side.upLeg), _lateral, -0.75 * cb);
      rotateBoneWorld(bones.get(side.upLeg), _forward, -side.sign * 0.05 * cb);
      rotateBoneWorld(bones.get(side.leg), _lateral, 0.95 * cb);
      // El tobillo, un poco por encima y por detrás del centro del pedal
      (side.sign > 0 ? b.pedalL : b.pedalR).getWorldPosition(_target);
      _target.addScaledVector(_flightUp, 0.1).addScaledVector(_forward, -0.05);
      solveTwoBoneIK(bones.get(side.upLeg), bones.get(side.leg), bones.get(side.foot), _target, cb);
      b.steer.localToWorld(_target.fromArray(side.sign > 0 ? b.grips.left : b.grips.right));
      _target.addScaledVector(_flightUp, 0.03);
      solveTwoBoneIK(bones.get(side.arm), bones.get(side.fore), bones.get(side.hand), _target, cb);
    }
  }
  let overheadPlate = null;
  if (!isLocal) {
    overheadPlate = deps.createOverheadPlate(name, accentHex);
    root.add(overheadPlate);
  }

  // ---------- Animación ----------
  const mixer = new THREE.AnimationMixer(body);
  const actions = new Map();
  for (const [clipName, clip] of tpl.clips) actions.set(clipName, mixer.clipAction(clip));
  const graph = createSoldierAnimGraph(mixer, tpl.clips);
  const hasVaultClips = Boolean(graph.states[SOLDIER_NODES.vault]);
  // Gesto en curso (baile): valor de red "id#n", su acción en el mixer y lo que le queda si no se repite
  const emoteSt = { key: '', def: null, action: null, left: 0 };
  const st = {
    detT: -1, // gesto del detonador (s desde que empezó; -1 = sin gesto)
    detHidKey: null, // arma oculta mientras se ve el detonador y su visibilidad de antes
    detHidVis: true,
    oneShot: null,
    oneShotLeft: 0,
    emoteBlend: 0,
    shieldPose: 'none', // dónde lleva el escudo (shared/shield.js shieldPoseOf)
    handsBusy: false, // saltando un obstáculo o abriendo una puerta: el arma de la mano va guardada en el cuerpo (updateHolsters)
    doorLeft: 0, // s que quedan del gesto de abrir una puerta (playInteract)
    recoil: 0, // 1 al disparar, se apaga solo: retroceso del arma en tercera persona
    actionShotAt: -1, // segundos del último disparo: corredera o cerrojo (actionParts.js)
    backLift: 0, // separación por abajo de lo que va a la espalda (nadando)
    shieldHold: false, // levantado: la izquierda lo sujeta en vez de apoyar el arma
    punchFlip: false,
    // Arma emplazada: 0..1 del montaje (arrodillarse y plantar el arma), tiempo desde que soltó la granada en la
    // boca del tubo (-1: no) y si tiene granada en mano (cargador con munición)
    deployBlend: 0,
    deployDropT: -1,
    // Elevación del tubo del mortero que apunta el artillero local (grados; null: la de su mirada)
    deployElevDeg: null,
    // Sacudida de la M2 en su trípode al disparar (1 al disparar, se apaga sola) y hacia qué lado
    tripodKick: 0,
    // M2 emplazada en primera persona (m2Mount.js): el cuerpo no se dibuja, solo el arma en su trípode
    mountView: false,
    // Trípode plantado de este fotograma (applyDeployHands), para la cámara y los brazos sin buscarlo cada vez
    tripodProp: null,
    tripodKickSide: 1,
    deployLoaded: true,
    aimBlend: 0,
    stillTime: 0, // s de pie y quieto (para el giro de mirar alrededor y la respiración)
    breathT: 0,
    damageFlash: 0,
    lastAlpha: 1,
    fadeMeshes, // avatar local: orden de dibujo según el fundido (avatarPerf.applyAvatarOpacity)
    fadeOrder: -1,
    hideWeaponInAds: false,
    activeWeapon: 'fists',
    state: PLAYER_STATE.GROUND,
    pitch: 0,
    lookYawOffset: 0,
    // Cobertura (coverPose.js): agachado tras un obstáculo, hombro en la pared, asomarse
    cover: createCoverPoseState(),
    // Salto de obstáculos (tpVault.js): baranda, reja trepada o capó de un carro
    vault: createVaultPoseState(),
    // Gesto del segundo salto (airBoost.js): arranca solo al ver subir de golpe la velocidad vertical en el aire
    airBoost: createAirBoostState(),
    // Manos en el borde de verdad (tpVault.js applyLedgeHands): el progreso del salto se cuenta siempre, también con
    // clip; el borde se busca al empezar, desde donde estaba el cuerpo justo antes
    vaultHands: createVaultPoseState(),
    ledge: null,
    ledgeSearched: false,
    ledgeFrom: { x: 0, y: 0, z: 0, yaw: 0, set: false },
    // Salto con clip de Meshy: cuál, cuánto lleva (s de clip; -1 sin salto) y la altura de los pies al empezar
    vaultClip: null,
    vaultClipT: -1,
    vaultBaseY: 0,
    // Conductor (tarea 16): qué agarra ('wheel' | 'bar' | 'heli') y los puntos de agarre del modelo del vehículo
    driveKind: null,
    driveGrips: null,
    seatGeom: null,
    // Va a los mandos ahora (setVehicleSeat) y mezcla de las manos hacia ellos (al bajar se sueltan con la misma rapidez
    // con que se levanta; mientras, se conservan el último agarre y el último asiento: sin saltos)
    driveActive: false,
    driveFade: 0,
    driveType: null,
    driveControls: null,
    lookYawSmooth: 0,
    sitBlend: 0,
    rampBlend: 0,
    flyBlend: 0,
    chuteBlend: 0,
    yawLag: 0,
    yawRate: 0,
    turnTwist: 0,
    lowerYaw: 0,
    walkDir: 1,
    lastParent: null,
    lastYaw: null,
    lastX: null,
    lastY: null,
    lastZ: null,
    velFwd: 0,
    velSide: 0,
    velVert: 0,
    airVy: 0,
    airInputFwd: 0,
    airInputSide: 0,
    hasAirControl: false,
    aero: createAerodynamicFallState(),
    // Vaivén del cuerpo colgado del paracaídas (chuteSwing.js): cada avatar se mece con su propio desfase
    chuteSwing: createChuteSwing(Math.random() * Math.PI * 2),
    // Apertura en curso (airPose.js): segundos desde que se tiró (-1 = no) viniendo de caída libre, con qué inclinación
    // venía el cuerpo, y cuánto se prepara el aterrizaje (0..1)
    openT: -1,
    opening: createChuteOpening(),
    airState: null,
    skyPitch: 0,
    landW: 0,
    aeroInput: { state: PLAYER_STATE.GROUND, pitch: 0, vy: 0, moveFwd: 0, moveSide: 0, yawRate: 0 },
    clock: Math.random() * 10,
    reloadP: -1,
    /** Arma de las cuatro clásicas con su versión de recarga en uso (tpWeaponMerge.looseMagazine), o null. */
    looseMagWeapon: null,
    reloadHandMix: 0, // mano izquierda: 0 = en su apoyo, 1 = la de la coreografía de la recarga (paso 5 de animate)
    reloadHandWeapon: null, // arma de esa mezcla
    reviving: false, // de rodillas reanimando a un compañero (MOVE_MODE.REVIVING)
    reviveBlend: 0,
    reviveT: 0,
    reviveAt: null, // pecho del compañero en el mundo (setReviveTarget) o null: delante de las rodillas
    reviveYaw: 0, // giro del cuerpo hacia el compañero que se reanima (rad, sobre el de la raíz)
    reviveShiftX: 0, // cuerpo acercado (solo a la vista) al compañero lejano que se reanima (m, marco del pivote de vuelo)
    reviveShiftZ: 0,
    reviveReach: 0, // 0..1: la palma llega al pecho del compañero (con 0, de rodillas sin apretar)
    horizBlend: 0, // 0..1 cuerpo horizontal o saltando un obstáculo: la mirada no gira la columna (applyProceduralPose)
    lookTorsoLean: 0, // inclinación hacia delante que ya puso la mirada en este fotograma (rad; tronco y cuello)
    lookHeadLean: 0,
    // Nivel de detalle de la animación (ver animLod.js): se actualiza cada animStride llamadas con el dt acumulado;
    // animTick arranca desfasado para que los soldados lejanos no se actualicen todos en el mismo fotograma
    animStride: 1,
    animSlot: Math.floor(Math.random() * 8),
    animFrame: 0,
    animTick: 0,
    animDt: 0,
    // Postura del arma (tpCarry.js): la mezclada, la que se pide, apuntando (jugador local), tiempo que sigue arriba tras
    // disparar, sacar el arma (s desde el cambio; -1 sin cambio), fase del paso, mirada con el retraso del peso del arma
    carry: createCarryState(),
    carryKey: 'ready',
    ads: false,
    fireHold: 0,
    drawT: -1,
    gaitPhase: 0,
    lagPitch: 0,
    lagYaw: 0,
    moveMode: MOVE_MODE.IDLE,
    horizSpeed: 0,
    // Último golpe recibido (setDeathHit: de dónde vino y si fue a la cabeza) y la muerte que le toca (deathNodeFor)
    deathHit: { x: 0, z: 0, head: false, at: -1e9 },
    deathNode: null,
    airT: 0, // s en el aire (salto o caída) y lo que queda del aterrizaje (pickSoldierClip landing)
    landLeft: 0,
    airVyLast: 0, // velocidad vertical del último fotograma en el aire (m/s)
    landImpact: 0, // velocidad de caída al tocar el suelo (m/s) y s desde entonces (-1: no aterrizando)
    landT: -1,
    landSeconds: 0, // lo que dura el clip de amortiguar de este aterrizaje (0: sin clip)
    choice: { clip: SOLDIER_CLIPS.idle, timeScale: 1, loop: true, holdAt: -1, aim: 0, sit: false, skydive: false, parachute: false, rampDive: false }
  };
  const reloadSample = createReloadSample();
  // RPG-7 y Javelin (tarea 18): recarga propia (el cohete por la boca, el cambio de tubo) con las mismas fases que en
  // primera persona (fpArmsClips.js), y el cohete del tubo solo si queda uno (rocketLoad.js)
  const launcherSample = createRocketSample();
  const rocketShownTp = createRocketShown();
  /** Cohete del RPG-7 (pieza 'rocketbullet…' del GLB): asiento, punto de agarre y copia para la mano (como rocketParts del viewmodel). */
  function tpRocketParts(w) {
    const ud = w.userData;
    if (ud.tpRocket !== undefined) return ud.tpRocket;
    let part = null;
    w.traverse((o) => {
      if (!part && /^rocketbullet/i.test(o.name)) part = o;
    });
    if (!part) return (ud.tpRocket = null);
    w.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(w.matrixWorld).invert();
    const seat = new THREE.Matrix4().multiplyMatrices(inv, part.matrixWorld);
    const box = new THREE.Box3().setFromObject(part).applyMatrix4(inv);
    const prop = part.clone();
    prop.matrixAutoUpdate = false;
    prop.visible = false;
    w.add(prop);
    const grip = new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z + (box.max.z - box.min.z) * 0.3);
    ud.tpRocket = { part, seat, prop, grip };
    return ud.tpRocket;
  }
  const seatRig = { frame: root, body, bones };
  const footSt = createFootIKState();
  const footPos = [new THREE.Vector3(), new THREE.Vector3()];
  const footTarget = new THREE.Vector3();

  // Pies en el terreno (ver footIK.js): solo cerca de la cámara, en suelo y en locomoción
  function applyFootIK(dt) {
    const sampler = _groundSampler;
    if (!sampler) return;
    const node = st.choice.node;
    const p = root.position;
    const enabled =
      root.parent?.isScene === true &&
      st.state === PLAYER_STATE.GROUND &&
      st.animStride === 1 &&
      st.sitBlend < 0.01 &&
      st.flyBlend < 0.01 &&
      st.chuteBlend < 0.01 &&
      st.deployBlend < 0.01 &&
      (node === SOLDIER_NODES.loco || node === SOLDIER_NODES.crouch);
    if (!enabled && footSt.w < 0.01) return;
    for (let i = 0; i < 2; i++) bones.get(FOOT_SIDES[i].foot)?.getWorldPosition(footPos[i]);
    let rootGround = NaN;
    let gL = NaN;
    let gR = NaN;
    if (enabled) {
      const refY = p.y + FOOT_IK.probeUpM;
      rootGround = sampler(p.x, p.z, refY);
      gL = sampler(footPos[0].x, footPos[0].z, refY);
      gR = sampler(footPos[1].x, footPos[1].z, refY);
    }
    const w = updateFootIK(footSt, dt, enabled, p.y, rootGround, gL, gR);
    if (w < 0.01) return;
    // Suelo plano (la mayor parte del mapa): nada que corregir, no se resuelve el IK (~55 µs por soldado)
    const drop = footSt.drop * w;
    if (drop < -FOOT_IK_EPS_M) body.position.y += drop;
    for (let i = 0; i < 2; i++) {
      if (Math.abs(footSt.off[i] * w) < FOOT_IK_EPS_M && drop >= -FOOT_IK_EPS_M) continue;
      const s = FOOT_SIDES[i];
      footTarget.copy(footPos[i]);
      footTarget.y += footSt.off[i] * w;
      solveTwoBoneIK(bones.get(s.up), bones.get(s.leg), bones.get(s.foot), footTarget, 1);
    }
  }

  // Aterrizaje sin el clip de amortiguar (saltos normales, corriendo): la cadera baja unos centímetros y vuelve, los pies
  // se quedan donde estaban (las rodillas se doblan por IK) y el tronco se adelanta un poco (jumpPhases.js). Solo cerca
  // de la cámara, como los pies en el terreno
  function applyLandingDip() {
    if (st.landT < 0 || st.landLeft > 0) return;
    const node = st.choice.node;
    if (root.parent?.isScene !== true || st.animStride !== 1 || st.state !== PLAYER_STATE.GROUND) return;
    if (node !== SOLDIER_NODES.loco && node !== SOLDIER_NODES.crouch) return;
    const dip = landingDipAt(st.landT, st.landImpact);
    if (dip < FOOT_IK_EPS_M) return;
    for (let i = 0; i < 2; i++) bones.get(FOOT_SIDES[i].foot)?.getWorldPosition(footPos[i]);
    body.position.y -= dip;
    rotateBoneWorld(bones.get('Spine02') || bones.get('Spine01'), _lateral, dip * LAND_DIP_LEAN);
    for (let i = 0; i < 2; i++) {
      const s = FOOT_SIDES[i];
      solveTwoBoneIK(bones.get(s.up), bones.get(s.leg), bones.get(s.foot), footPos[i], 1);
    }
  }

  /**
   * Postura del arma (tpCarry.js): elige la del estado, mezcla hacia ella con la rapidez de su peso, avanza el gesto de
   * sacarla, el tiempo que sigue arriba tras disparar, el paso (balanceo) y el retraso con que sigue la mirada. Devuelve
   * la postura pedida (la de los brazos: aimBlend va hacia su `arms`).
   * @param {number} dt
   */
  function stepCarry(dt) {
    const spec = WEAPONS[st.activeWeapon];
    const weight = carryWeight(spec?.moveSpeedMult);
    const ci = _carryIn;
    ci.cls = carryClassOf(st.activeWeapon);
    ci.state = st.state;
    ci.moveMode = st.moveMode;
    ci.speed = st.horizSpeed;
    ci.ads = st.ads;
    ci.firing = st.fireHold > 0;
    ci.justFired = st.fireHold > CARRY_FIRE_HOLD_S - MOVEMENT_CONFIG.sprintFireHoldSec;
    ci.reloading = st.reloadP >= 0;
    ci.sliding = st.choice.clip === SOLDIER_CLIPS.slide;
    ci.oneShot = Boolean(st.oneShot);
    ci.deployed = Boolean(st.choice.deployed);
    ci.dead = st.choice.clip === SOLDIER_CLIPS.dead;
    ci.seated = Boolean(st.choice.sit);
    ci.driving = st.driveActive && st.state === PLAYER_STATE.VEHICLE;
    ci.swimming = st.choice.node === SOLDIER_NODES.swim || st.choice.node === SOLDIER_NODES.swimFwd || swim.climbing(); // (de pie, a crol o trepando)
    ci.airborne = st.state === PLAYER_STATE.SKYDIVING || st.state === PLAYER_STATE.PARACHUTING;
    ci.crouching = st.choice.node === SOLDIER_NODES.crouch;
    ci.coverLow = st.choice.node === SOLDIER_NODES.coverLow;
    ci.coverLow = st.choice.node === SOLDIER_NODES.coverLow;
    // Curándose, reanimando o con el mando del dron, las manos son de esa tarea
    ci.busy = heal.busy() || reviveKit || st.reviving || interact.dronePiloting();
    st.carryKey = selectCarryPose(ci);
    let target = carryPoseOf(ci.cls, st.carryKey);
    if (st.shieldHold) target = carryBesideShield(ci.cls, st.carryKey);
    blendCarry(st.carry, target, dt, carryBlendTau(st.carryKey, weight));
    if (st.fireHold > 0) st.fireHold = Math.max(0, st.fireHold - dt);
    if (st.drawT >= 0) st.drawT = st.drawT + dt > CARRY_DRAW_S ? -1 : st.drawT + dt;
    // Lejos (animación a saltos), sin balanceo ni retraso: la mirada tal cual
    if (st.animStride > CARRY_DETAIL_MAX_STRIDE) {
      st.lagPitch = st.pitch;
      st.lagYaw = 0;
      _sway.x = _sway.y = _sway.pitch = _sway.yaw = 0;
      return target;
    }
    const lag = 1 - Math.exp(-dt / carryLagTau(weight));
    st.lagPitch += (st.pitch - st.lagPitch) * lag;
    // Al girar, el arma se queda un poco atrás (más cuanto más pesa)
    const yawGoal = Math.max(-0.22, Math.min(0.22, -st.yawRate * carryLagTau(weight) * 0.9));
    st.lagYaw += (yawGoal - st.lagYaw) * lag;
    // Balanceo con el paso (al ritmo de los pies: ciclo de caminar a correr según la velocidad)
    const speed = st.state === PLAYER_STATE.GROUND ? st.horizSpeed : 0;
    const cycle = gaitStrideOf(graph.gait, speed); // (la zancada de la misma mezcla de clips que pisa: caminar, correr o esprintar)
    st.gaitPhase = (st.gaitPhase + (dt * speed * Math.PI * 2) / cycle) % (Math.PI * 2);
    carrySway(st.gaitPhase, st.carry.bob * carrySwayScale(weight) * Math.min(1, speed / 3), _sway);
    return target;
  }

  /**
   * Acción suelta encima del grafo (golpe, lanzamiento, puerta). `weight`: el mixer PROMEDIA los pesos en los huesos que
   * comparten pistas, así que con 1,6 frente a la marcha (1) el gesto se quedaba en el 62 %; los que deben verse enteros
   * (abrir la puerta) piden más.
   */
  function playOneShot(clipName, seconds, weight = 1.6) {
    const action = actions.get(clipName);
    if (!action) return false;
    if (st.oneShot && st.oneShot !== action) st.oneShot.fadeOut(0.08);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = false;
    action.setEffectiveWeight(weight); // domina sobre la locomoción mientras dura el golpe
    action.timeScale = action.getClip().duration / seconds;
    action.fadeIn(0.06).play();
    st.oneShot = action;
    st.oneShotLeft = seconds;
    return true;
  }

  /**
   * Paso 3 de animate: con la muñeca en _target (marco de la raíz) y el arma girada por _qCarry, ¿se mete su silueta en
   * el tronco? Entonces adelanta _target lo justo, por el frente del pecho (tpChest.js). Sin asignaciones.
   */
  function pushWeaponOffChest(weapon, rightHand) {
    const hull = weaponHullPoints(weapon);
    const n = Math.min(hull.length, _chestPts.length);
    if (!n) return;
    // muñeca → arma (marco de la raíz), como la culata en el hombro de arriba
    const hs = rightHand.getWorldScale(_vA).x;
    _chestMount.copy(weaponMount.position).multiplyScalar(hs).applyQuaternion(_chestQ.copy(_qCarry).multiply(_qMountInv));
    for (let i = 0; i < n; i++) {
      root.localToWorld(_chestPts[i].copy(hull[i]).applyQuaternion(weapon.quaternion).add(weapon.position).applyQuaternion(_qCarry).add(_chestMount).add(_target));
    }
    chestBone.updateWorldMatrix(true, false);
    const pen = chestPenetration(tpl.chestFit, chestBone, _chestPts, _chestDir, n);
    if (pen <= 0) return;
    // (al marco de la raíz)
    _chestDir.applyQuaternion(root.getWorldQuaternion(_chestQ).invert());
    _target.addScaledVector(_chestDir, pen);
  }

  /** Un arma de las cuatro clásicas que deja de recargar en la mano: otra vez fundida con su cargador, sin el suelto. */
  function restLooseMagazine(w) {
    looseMagazine(w, false);
    const parts = magazineParts(w);
    if (!parts) return;
    updateMagazineParts(parts, null, -1, 0);
    parts.holder.visible = false;
  }

  // Pose procedural sobre la animación: sentarse, caída aerodinámica rígida (2 poses), mirada libre y apuntado IK
  function poseWithTwist(dt) {
    applyProceduralPose(dt);
    twistRig.apply();
  }
  function applyProceduralPose(dt) {
    const k = Math.min(1, dt * 10);
    st.clock += dt;
    // Mientras dura un golpe, lanzamiento o plantar una mina, los brazos son del clip (sin pose de apuntado)
    // (la M2 llevada no se corre "en guardia" como un fusil, con el cañón al cielo: sigue en brazos también corriendo)
    // Bailando (gesto), el clip manda en los brazos: ni guardia ni M2 en brazos
    // (emoteLayers.js: guardia, apoyo medido de la izquierda, M2 en brazos y mano de la recarga cuelgan de aimBlend)
    const emoteOn = Boolean(emoteSt.action);
    st.emoteBlend = stepEmoteBlend(st.emoteBlend, emoteOn, dt);
    // Postura del arma (tpCarry.js) según la clase del arma y el estado; los brazos (aimBlend) van con la suya
    // (con el mando del dron en las manos, sin guardia de apuntado: tpInteract.js)
    const carryTarget = stepCarry(dt);
    st.recoil = st.recoil > 0.01 ? st.recoil * Math.exp(-dt * RECOIL_DECAY) : 0;
    st.aimBlend += (emoteLayerTarget('aim', st.oneShot ? 0 : carryTarget.arms, emoteOn) * (interact.dronePiloting() ? 0 : 1) - st.aimBlend) * k;
    st.sitBlend += ((st.choice.sit ? 1 : 0) - st.sitBlend) * k;
    st.rampBlend += ((st.choice.rampDive ? 1 : 0) - st.rampBlend) * Math.min(1, dt * 12);
    // Montaje del arma emplazada al ritmo del servidor (DEPLOY_CONFIG.setupSec); al recogerla, rápido
    const deployWeapon =
      st.choice.deployed && WEAPONS[st.activeWeapon]?.deploy && DEPLOY_PROPS[st.activeWeapon] && emoteAllowsLayer('deploy', emoteOn) ? st.activeWeapon : null;
    st.deployBlend = deployWeapon ? Math.min(1, st.deployBlend + dt / DEPLOY_CONFIG.setupSec) : Math.max(0, st.deployBlend - dt * 3);
    if (st.deployDropT >= 0) {
      st.deployDropT += dt;
      if (st.deployDropT > DEPLOY_CONFIG.dropSec + FLINCH_SEC) st.deployDropT = -1;
    }
    st.lookYawSmooth += (st.lookYawOffset - st.lookYawSmooth) * Math.min(1, dt * 12);

    applyFlight(dt);
    const aero = st.aero;
    // Abriendo el paracaídas, el paso de caída a colgado lo marca la apertura (airPose.js), no los pesos aerodinámicos
    const opening = st.openT >= 0;
    st.flyBlend = opening ? 1 - st.opening.upright : aero.skydiveWeight;
    st.chuteBlend = opening ? st.opening.upright : aero.chuteWeight;
    const airborneBlend = st.state === PLAYER_STATE.PARACHUTING ? 1 : Math.max(st.flyBlend, st.chuteBlend);

    // Posición vertical limpia (cero oscilación sinusoidal en el tronco durante el descenso)
    body.position.y = bodyBaseY + swim.step(dt, st.choice.node, st.moveMode);
    // Reanimar desde lejos: el cuerpo de rodillas se acerca al compañero (solo a la vista, REVIVE_SHIFT_MAX)
    stepReviveShift(dt);
    body.position.x = st.reviveShiftX;
    body.position.z = st.reviveShiftZ + bodyOffsetZ;
    // Reanimar: el cuerpo de rodillas gira, suave, hacia el compañero caído (su pecho delante de la cadera)
    const yawGoal = reviveYawGoal();
    st.reviveYaw += Math.atan2(Math.sin(yawGoal - st.reviveYaw), Math.cos(yawGoal - st.reviveYaw)) * Math.min(1, dt * REVIVE_TURN_RATE);
    body.rotation.y = st.lowerYaw + st.reviveYaw;
    // Cobertura (coverPose.js): más bajo tras un obstáculo, más alto al asomarse por encima y hacia la esquina
    stepCoverPose(st.cover, dt);
    // (con el clip de cubrirse de Meshy el cuerpo ya va agachado y echado hacia el obstáculo: sin bajar ni inclinar de más)
    const coverByClip = graph.node === SOLDIER_NODES.coverLow ? 1 : 0;
    if (st.cover.drop || st.cover.shiftX || st.cover.shiftZ) {
      const cy = Math.cos(root.rotation.y);
      const sy = Math.sin(root.rotation.y);
      body.position.y += st.cover.drop * (1 - coverByClip);
      body.position.x += st.cover.shiftX * cy - st.cover.shiftZ * sy;
      body.position.z += st.cover.shiftX * sy + st.cover.shiftZ * cy;
    }
    // Salto de obstáculos (tpVault.js): con las piernas recogidas el cuerpo va más bajo que los pies de la simulación.
    // Con los clips de Meshy el cuerpo entero es del clip y la pose procedural solo hace de respaldo, salvo al trepar una
    // reja alta o un contenedor (VAULT_CLIMB): no hay clip de trepar y las manos tienen que llegar al borde de arriba
    stepVaultPose(st.vault, hasVaultClips && st.moveMode !== MOVE_MODE.VAULT_CLIMB ? null : st.moveMode, dt);
    stepVaultPose(st.vaultHands, st.moveMode, dt);
    // (no dentro de un vehículo o del avión: ahí la posición del cuerpo no es la del mundo)
    if (isVaultMoveMode(st.moveMode) && st.state === PLAYER_STATE.GROUND && (!root.parent || root.parent.isScene)) {
      if (!st.ledgeSearched && _ledgeFinder) {
        st.ledgeSearched = true;
        const from = st.ledgeFrom;
        st.ledge = (from.set ? _ledgeFinder(from.x, from.y, from.z, from.yaw) : null) || _ledgeFinder(root.position.x, root.position.y, root.position.z, root.rotation.y) || null;
        // (sin borde, p. ej. el capó de un carro: no se vuelve a buscar en este salto)
      }
    } else {
      st.ledgeSearched = false;
      if (st.vaultHands.blend <= 0.01) st.ledge = null;
      st.ledgeFrom.x = root.position.x;
      st.ledgeFrom.y = root.position.y;
      st.ledgeFrom.z = root.position.z;
      st.ledgeFrom.yaw = root.rotation.y;
      st.ledgeFrom.set = true;
    }
    // Con clip, la altura la pone el clip (su cadera pasa ~1,3 m): se descuenta el arco de la simulación hasta ese alto
    // (VAULT_CLIP_CLEAR) y solo lo que pasa de él (rejas trepadas) sube el cuerpo; al final del clip se suelta para
    // aterrizar donde diga la simulación. Saliendo del agua trepando, no (lo lleva tpSwim.js)
    const vaultClear = hasVaultClips ? VAULT_CLIP_CLEAR[st.choice.clip] : undefined;
    if (vaultClear !== undefined && !swim.climbing()) {
      // (la altura de partida es la de los pies en el último fotograma antes del salto: con pocos FPS el primero del
      // salto ya llega con el cuerpo subiendo)
      if (st.vaultClip !== st.choice.clip || st.vaultClipT < 0) {
        st.vaultClip = st.choice.clip;
        st.vaultClipT = 0;
      }
      st.vaultClipT += dt * (st.choice.rate || 1);
      const h = root.position.y - st.vaultBaseY;
      if (h > 0) {
        const u = Math.min(1, Math.max(0, (st.vaultClipT / (PARKOUR_CLIP_DURATION[st.choice.clip] || 1) - 0.85) / 0.15));
        body.position.y -= Math.min(h, vaultClear) * (1 - u * u * (3 - 2 * u));
      }
    } else {
      st.vaultClipT = -1;
      st.vaultBaseY = root.position.y;
    }
    body.position.y -= vaultBodyDrop(st.vault);
    root.updateWorldMatrix(true, true);

    flight.getWorldQuaternion(_qa);
    _lateral.set(1, 0, 0).applyQuaternion(_qa);
    _flightUp.set(0, 1, 0).applyQuaternion(_qa);
    _forward.set(0, 0, 1).applyQuaternion(_qa);
    _upVec.set(0, 1, 0).applyQuaternion(root.getWorldQuaternion(_qb));
    applyCoverPose(bones, rotateBoneWorld, st.cover, coverByClip ? COVER_CLIP_LEAN : 1);
    applyVaultBody(bones, rotateBoneWorld, _vaultAxes, st.vault);
    // Segundo salto: recogerse y patear hacia abajo, encima de la pose de salto
    applyAirBoost(bones, rotateBoneWorld, _vaultAxes, st.airBoost);

    // 1) Sentado en el banco de la bodega: cadera sobre la lona, espalda al respaldo, botas en el piso
    applySeatedPose(seatRig, st.sitBlend, st.seatGeom || st.passengerGeom || TROOP_SEAT);

    // 1a-pre) Enderezar pelvis y hombros en el aire: el clip Idle deja la cadera girada ~45° de lado, lo que al
    //         inclinarse en caída libre provocaba alabeo permanente y volteretas laterales (boca arriba).
    if (airborneBlend > 0.01) {
      const align = Math.min(1, airborneBlend * 1.15);
      const upL = bones.get('LeftUpLeg');
      const upR = bones.get('RightUpLeg');
      if (upL && upR) {
        flight.worldToLocal(upL.getWorldPosition(_pA));
        flight.worldToLocal(upR.getWorldPosition(_pB));
        const hipYawErr = Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x);
        const hipRollErr = Math.atan2(_pA.y - _pB.y, _pA.x - _pB.x);
        rotateBoneWorld(bones.get('Hips'), _flightUp, hipYawErr * align);
        rotateBoneWorld(bones.get('Hips'), _forward, -hipRollErr * align);
      }
      const shL = bones.get('LeftArm');
      const shR = bones.get('RightArm');
      if (shL && shR) {
        flight.worldToLocal(shL.getWorldPosition(_pA));
        flight.worldToLocal(shR.getWorldPosition(_pB));
        const shYawErr = Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x);
        rotateBoneWorld(bones.get('Spine01'), _flightUp, shYawErr * 0.55 * align);
        rotateBoneWorld(bones.get('Spine'), _flightUp, shYawErr * 0.45 * align);
      }
    }

    // 1a) Impulso controlado en el borde de la rampa del avión antes de entrar en planeo
    if (st.rampBlend > 0.01 && st.flyBlend < 0.85) {
      const rb = st.rampBlend * (1 - st.flyBlend);
      rotateBoneWorld(bones.get('Spine01'), _lateral, 0.22 * rb);
      rotateBoneWorld(bones.get('neck'), _lateral, -0.45 * rb);
      rotateBoneWorld(bones.get('LeftUpLeg'), _lateral, 0.32 * rb);
      rotateBoneWorld(bones.get('RightUpLeg'), _lateral, -0.20 * rb);
      rotateBoneWorld(bones.get('LeftLeg'), _lateral, 0.48 * rb);
      rotateBoneWorld(bones.get('RightLeg'), _lateral, 0.56 * rb);
      placeHandsRelativeToNeck(RAMP_DIVE_HAND, rb, 0, 0);
    }

    // 1b) Caída libre (airPose.js): arco con la cadera abajo, pecho y cabeza arriba, codos a 90° y rodillas dobladas
    //     con las puntas estiradas. Con W pasa a la picada: cuerpo recto, brazos a los costados y piernas juntas.
    //     Sigue al abrir el paracaídas mientras dura el gesto y se va con el tirón.
    if (st.flyBlend > 0.01 && (st.state === PLAYER_STATE.SKYDIVING || opening)) {
      const dive = aero.diveBlend;
      const micro = Math.sin(aero.windPhase) * 0.008 * (1 - dive * 0.5);

      const arch = -0.48 * (1 - dive) * st.flyBlend;
      rotateBoneWorld(bones.get('Spine02'), _lateral, arch * 0.30);
      rotateBoneWorld(bones.get('Spine01'), _lateral, arch * 0.40);
      rotateBoneWorld(bones.get('Spine'), _lateral, arch * 0.30);

      poseAirLegs(mixAir(_airLegs, AIR_LEGS.arch, AIR_LEGS.dive, dive), st.flyBlend, micro, 0, 0);

      // Cabeza firme hacia el horizonte en el arco y hacia el objetivo en tierra en la picada
      const neckLift = -aero.headLookUp * (0.4 + 0.16 * dive) * st.flyBlend;
      const headLift = -aero.headLookUp * (0.3 + 0.14 * dive) * st.flyBlend;
      const airLookTurn = Math.max(-0.26, Math.min(0.26, -aero.asymArm * 0.20)) * st.flyBlend;
      rotateBoneWorld(bones.get('neck'), _lateral, neckLift);
      rotateBoneWorld(bones.get('Head'), _lateral, headLift);
      rotateBoneWorld(bones.get('neck'), _upVec, airLookTurn * 0.45);
      rotateBoneWorld(bones.get('Head'), _upVec, airLookTurn * 0.55);

      const hand = mixAir(_airHand, AIR_HANDS.arch, AIR_HANDS.dive, dive);
      const asym = aero.asymArm * (1 - dive * 0.5);
      placeAirHand(1, hand, st.flyBlend, asym, micro * 0.5);
      placeAirHand(-1, hand, st.flyBlend, asym, micro * 0.5);
    }

    // 1c) Paracaídas abierto: colgado del arnés, algo sentado, manos en los mandos y piernas sueltas; con la sombrilla,
    //     derecho y compuesto como Mary Poppins; montado si es la bicicleta.
    if (st.chuteBlend > 0.01) {
      const cb = opening ? st.chuteBlend : st.state === PLAYER_STATE.PARACHUTING ? Math.max(0.75, st.chuteBlend) : st.chuteBlend;
      const poppins = Boolean(chuteGrip?.poppins);
      // Vaivén de quien cuelga (chuteSwing.js): el tronco ya lo lleva `flight`; aquí las piernas sueltas, la cabeza y los mandos
      const sw = st.chuteSwing;
      const loose = poppins ? 0 : 1; // (con la sombrilla no se descompone)
      // La cabeza no se mece tanto como el cuerpo (se endereza un poco) y mira hacia donde se vira
      rotateBoneWorld(bones.get('Spine01'), _lateral, -sw.pitch * 0.25 * cb * loose);
      rotateBoneWorld(bones.get('Spine01'), _forward, -sw.roll * 0.3 * cb * loose);
      rotateBoneWorld(bones.get('neck'), _lateral, -sw.pitch * 0.2 * cb * loose);
      rotateBoneWorld(bones.get('neck'), _forward, -sw.roll * 0.25 * cb * loose);
      rotateBoneWorld(bones.get('neck'), _upVec, -sw.headTurn * 0.1 * cb);
      rotateBoneWorld(bones.get('Head'), _upVec, -sw.headTurn * 0.14 * cb);
      if (chuteBike) applyBikePose(cb, dt);
      else {
        if (poppins) poseAirLegs(mixAir(_airLegs, AIR_LEGS.poppins, AIR_LEGS.poppins, 0), cb, 0, 0, 0);
        else {
          // Piernas sueltas (cada una a su ritmo, y adelante con el tirón); juntas y por delante al llegar al suelo
          const kick = opening ? st.opening.legKick : 0;
          poseAirLegs(mixAir(_airLegs, AIR_LEGS.hang, AIR_LEGS.land, st.landW), cb, 0, 1 - st.landW * 0.8, kick);
        }
        if (chuteGrip) {
          // Sombrilla o globos: la derecha, en su mango
          parachute.updateWorldMatrix(true, true);
          chuteModel.localToWorld(_target.fromArray(chuteGrip.right));
          _target.addScaledVector(_flightUp, -FIST_BEYOND_WRIST_M); // (la IK lleva la muñeca; el puño va por delante)
          solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, _target, cb);
          // La izquierda: con el bolso (sombrilla) o suelta y algo abierta (globos)
          placeAirHand(1, poppins ? AIR_HANDS.bag : AIR_HANDS.free, cb, 0, 0);
        } else {
          // Mandos: al virar baja la mano de ese lado; al frenar (S) bajan las dos hasta la cadera
          const hand = mixAir(_airHand, AIR_HANDS.toggles, AIR_HANDS.brake, sw.flare);
          placeAirHand(1, hand, cb, aero.asymArm * 0.8, 0);
          placeAirHand(-1, hand, cb, aero.asymArm * 0.8, 0);
        }
      }
    }
    // Al abrir: la derecha atrás, a la base de la mochila, a lanzar el piloto; la izquierda arriba, compensando
    if (opening && st.opening.reach > 0.01) {
      placeAirHand(-1, AIR_HANDS.pilotThrow, st.opening.reach, 0, 0);
      placeAirHand(1, AIR_HANDS.pilotBalance, st.opening.reach, 0, 0);
    }
    placeCarpetBag();
    // 1d) Pies apoyados en escalones, rampas y laderas
    applyFootIK(dt);
    applyLandingDip();
    // 1e) Nadando a crol: cuerpo horizontal a ras del agua (cadera cabeceada, la cabeza fuera)
    swim.applyBody(_lateral);

    // 2) Libre movimiento de torso, cuello y cabeza con la mirada (arriba/abajo y giro horizontal)
    const isDead = st.choice.clip === SOLDIER_CLIPS.dead;
    // Bailando, el clip manda en torso y cabeza (la mirada de la cámara no los dobla)
    const lookWeight = isDead ? 0 : Math.max(0, 1 - st.flyBlend) * (1 - st.emoteBlend);
    // Con el cuerpo horizontal (cuerpo a tierra, plancha, crol) o saltando un obstáculo, el +Y del mundo ya no es el eje de
    // la columna: girar las vértebras sobre él las retorcía de lado. Ahí la columna es del clip y solo la cabeza mira
    // arriba y abajo (sobre el eje lateral del cuerpo, que sigue siendo horizontal)
    const horizontal =
      st.moveMode === MOVE_MODE.PRONE_IDLE || st.moveMode === MOVE_MODE.PRONE_CRAWL || st.moveMode === MOVE_MODE.DIVE ||
      st.choice.node === SOLDIER_NODES.swimFwd || isVaultMoveMode(st.moveMode);
    st.horizBlend += ((horizontal ? 1 : 0) - st.horizBlend) * k;
    const spineLook = 1 - st.horizBlend;
    if (lookWeight > 0.01) {
      const clampedPitch = Math.max(-1.35, Math.min(1.25, st.pitch));
      // Con o sin arma: toda la columna superior y la cabeza acompañan cuando miras hacia arriba o hacia abajo
      // Respiración en reposo (la pose tranquila es un instante fijo del clip Idle): el pecho sube y baja
      const breath = st.choice.node === SOLDIER_NODES.loco && st.stillTime > 0.4
          ? Math.sin(st.breathT * 2.3) * 0.018 * Math.min(1, (st.stillTime - 0.4) / 0.6)
          : 0;
      // (reanimando, la mirada inclina menos: la postura la pone applyReviveHands)
      const reviveDamp = 1 - REVIVE_LOOK_DAMP * st.reviveBlend;
      const torsoPitch = (-clampedPitch * (0.46 + 0.06 * st.aimBlend) * lookWeight * (1 - st.sitBlend * 0.45) + breath) * reviveDamp;
      const headPitch = -clampedPitch * (0.48 - 0.08 * st.aimBlend) * lookWeight * reviveDamp;
      st.lookTorsoLean = torsoPitch;
      st.lookHeadLean = headPitch;
      if (Math.abs(torsoPitch * spineLook) > 1e-4) {
        rotateBoneWorld(bones.get('Spine02'), _lateral, torsoPitch * 0.24 * spineLook);
        rotateBoneWorld(bones.get('Spine01'), _lateral, torsoPitch * 0.38 * spineLook);
        rotateBoneWorld(bones.get('Spine'), _lateral, torsoPitch * 0.38 * spineLook);
      }
      if (Math.abs(headPitch) > 1e-4) {
        rotateBoneWorld(bones.get('neck'), _lateral, headPitch * 0.45);
        rotateBoneWorld(bones.get('Head'), _lateral, headPitch * 0.55);
      }
      // Retroceso en la espalda según el arma (gameFeel.js TP_RECOIL): la escopeta y el francotirador empujan el tronco
      if (st.recoil > 0.01) rotateBoneWorld(bones.get('Spine01'), _lateral, -tpRecoilFor(st.activeWeapon).spine * st.recoil * spineLook);

      // Contrarrotación del tronco respecto a las piernas (diagonales/giro en sitio) + mirada libre sentado en cabina
      const airborne = Math.max(st.flyBlend, st.chuteBlend);
      const footCounterYaw = -st.lowerYaw * (1 - airborne) * (1 - st.sitBlend);
      const cabinLookYaw = Math.max(-1.15, Math.min(1.15, st.lookYawSmooth)) * st.sitBlend;
      const totalUpperYaw = (footCounterYaw + cabinLookYaw) * lookWeight * spineLook;
      if (Math.abs(totalUpperYaw) > 1e-4) {
        rotateBoneWorld(bones.get('Spine02'), _upVec, totalUpperYaw * 0.24);
        rotateBoneWorld(bones.get('Spine01'), _upVec, totalUpperYaw * 0.30);
        rotateBoneWorld(bones.get('Spine'), _upVec, totalUpperYaw * 0.24);
        rotateBoneWorld(bones.get('neck'), _upVec, totalUpperYaw * 0.11);
        rotateBoneWorld(bones.get('Head'), _upVec, totalUpperYaw * 0.11);
      }
    }

    // Machete y cuchillos (sin el escudo levantado): la guardia del clip en los dos brazos, sin llevar la mano al punto de
    // la postura (el IK de 3). Con él la hoja quedaba atravesada delante de la cadera, encima de la izquierda abierta;
    // así va en el puño con la hoja arriba y la izquierda recogida delante del cuerpo
    const meleeGuard = st.activeWeapon === 'fists' && !st.shieldHold;
    // 2b) Brazos en guardia (pose del clip de rifle): la izquierda solo con la mano de apoyo en el arma (carry.left)
    if (st.aimBlend > 0.01) {
      const wl = st.aimBlend * 0.85 * (meleeGuard ? 1 : st.carry.left);
      for (const [boneName, q] of tpl.aimPose) {
        const bone = bones.get(boneName);
        if (bone) bone.quaternion.slerp(q, boneName.charCodeAt(0) === 76 ? wl : st.aimBlend * 0.85); // 76 = 'L'
      }
    }

    const weapon = weapons[st.activeWeapon];
    const armed = st.aimBlend > 0.01 && Boolean(weapon) && !meleeGuard && st.flyBlend < 0.2 && st.chuteBlend < 0.2 && st.deployBlend < 0.3;
    // 4-pre) El arma en el puño: cañón (+Z del arma) por los ejes del montaje calibrado y la empuñadura en el hueco del
    //    puño. Cuchillo y machete: el mango atraviesa el puño cerrado y la hoja sale por el lado del pulgar
    const inFist = st.activeWeapon === 'fists' && tpl.fistR;
    weaponMount.quaternion.copy(inFist ? tpl.fistR.quat : tpl.mountQuat);
    _qMountInv.copy(weaponMount.quaternion).invert();
    // Armas de fuego: misma orientación calibrada, con la empuñadura en el hueco del puño (si el cuerpo tiene dedos)
    weaponMount.position.copy(tpl.fistR ? tpl.fistR.pos : tpl.mountPos);
    // y el arma se corre para que su empuñadura de pistola (userData.gripPos) quede dentro de ese puño
    const gripPos = tpl.fistR && !inFist ? weapon?.userData?.gripPos : null;
    if (weapon) {
      // (el giro, la empuñadura y el apoyo de encima son los del modelo GLB; la M2 procedural de respaldo, como siempre)
      const m2 = st.activeWeapon === 'hmg_m2' && Boolean(weapon.userData.isEraModel);
      if (gripPos) weapon.position.copy(gripPos).negate();
      else if (m2 && tpl.fistR) weapon.position.copy(M2_GRIP).applyQuaternion(_m2CarryQ).negate();
      else weapon.position.set(0, 0, 0);
      // M2 llevada: cañón a nivel (el modelo lo tiene subido) y algo hacia abajo, girando en la empuñadura
      weapon.quaternion.copy(m2 ? _m2CarryQ : _qNone);
      // Bípode plegado bajo el cañón; al emplazarla se abre en la primera mitad del montaje (luego se planta la del
      // trípode, abierta hasta el suelo: deployProps.js) y al recogerla se vuelve a plegar
      if (m2) setM2LegFold(weapon, 1 - Math.min(1, st.deployBlend / 0.5));
    }

    if (armed) {
      // 3) Mano derecha (tpCarry.js): giro del arma respecto a la raíz (la mirada que sigue, guardia baja, cruzada al
      //    esprintar, balanceo y retraso del peso) y la muñeca en su punto respecto al cuello o con la culata en el hombro
      const c = st.carry;
      const lift = carryDrawLift(st.drawT);
      const p = c.follow * st.lagPitch;
      // Retroceso por arma (TP_RECOIL): la muñeca sube (mucho en la pistola) y el hombro va atrás (las pesadas)
      const rec = tpRecoilFor(st.activeWeapon);
      _carryEuler.set(-p + c.down + _sway.pitch + CARRY_DRAW_DIP.down * (1 - lift) - Math.max(RECOIL_PITCH, rec.wrist) * st.recoil, c.yaw + st.lagYaw + _sway.yaw, c.roll);
      _qCarry.setFromEuler(_carryEuler);
      root.getWorldQuaternion(_qa);
      _qHandW.copy(_qa).multiply(_qCarry).multiply(_qMountInv);
      const neck = bones.get('neck');
      if (neck) root.worldToLocal(neck.getWorldPosition(_neckLocal));
      else _neckLocal.set(0, 1.5, 0);
      // Muñeca respecto al cuello, girando con la parte de la mirada que sigue el arma (mirar arriba sube el arma)
      const gy = c.gy + _sway.y;
      const gz = c.gz;
      _gripT.set(_neckLocal.x + c.gx + _sway.x, _neckLocal.y + gy * Math.cos(p) + gz * Math.sin(p), _neckLocal.z - gy * Math.sin(p) + gz * Math.cos(p));
      _target.copy(_gripT);
      // Culata en el hueco del hombro: la muñeca queda donde la pone el arma girada sobre ella
      const stock = c.sh > 0.01 && weapon && rightHand ? tpStockOf(weapon, st.activeWeapon) : null;
      const shoulder = bones.get('RightArm');
      if (stock && shoulder) {
        root.worldToLocal(shoulder.getWorldPosition(_stockT));
        _stockT.x += c.sx;
        _stockT.y += c.sy;
        _stockT.z += c.sz;
        // muñeca → culata (marco de la raíz): el montaje en la mano y la culata en el arma, con el arma ya girada
        const hs = rightHand.getWorldScale(_vA).x;
        _stockV.copy(weaponMount.position).multiplyScalar(hs).applyQuaternion(_qb.copy(_qCarry).multiply(_qMountInv));
        _vB.set(0, stock.y, stock.z).applyQuaternion(weapon.quaternion).add(weapon.position).applyQuaternion(_qCarry);
        _stockT.sub(_stockV).sub(_vB);
        _target.lerp(_stockT, c.sh);
      }
      // Sacar el arma: la muñeca sube desde abajo; al disparar, el retroceso la lleva atrás
      _target.y += CARRY_DRAW_DIP.y * (1 - lift);
      _target.z -= RECOIL_BACK_M * st.recoil * Math.max(1, rec.shoulder / 0.05);
      _target.z += CARRY_DRAW_DIP.z * (1 - lift);
      // Javelin: al cambiar el tubo el lanzador baja del hombro a la cadera y vuelve a subir (fases de sampleTubeReload)
      if (st.activeWeapon === 'javelin' && st.reloadP >= 0) {
        const drop = sampleTubeReload(st.reloadP, _fpZeroTp, launcherSample).drop;
        _target.y -= drop * 1.3;
        _target.z += drop * 0.25;
        _target.x += drop * 0.12;
      }
      // Arma larga fuera del pecho (tpChest.js): si su silueta, con la muñeca ahí, se mete en el tronco de ESTE cuerpo
      // (pecho ancho, chaqueta, chaleco), la muñeca se adelanta lo justo
      if (chestBone && weapon && rightHand && CHEST_WEAPONS.has(st.activeWeapon) && !CHEST_OFF) pushWeaponOffChest(weapon, rightHand);
      root.localToWorld(_target);
      solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, _target, st.aimBlend);
    }

    // 4) La MANO se orienta con el arma (y el arma sigue montada en la palma): mano y arma nunca se separan
    if (rightHand && armed && tpl.rightHandRel) slerpBoneToWorldQuat(rightHand, _qHandW, st.aimBlend);

    // 4b) Recarga: el arma se inclina y la mano izquierda va al cargador, lo cambia y acciona el cerrojo
    const fg = weapon?.userData?.forendGripPos;
    const reloading = armed && fg && st.reloadP >= 0;
    // RPG-7: la izquierda baja a por el cohete, lo trae a la boca y lo mete; el del tubo solo se ve si queda uno
    const rk = st.activeWeapon === 'rocket_launcher' && weapon ? tpRocketParts(weapon) : null;
    let rocketPhase = null;
    if (reloading && st.activeWeapon === 'rocket_launcher') {
      const rs = sampleRocketReload(st.reloadP, fg, rk ? rk.grip : fg, launcherSample);
      reloadSample.hand.x = rs.hand.x;
      reloadSample.hand.y = rs.hand.y;
      reloadSample.hand.z = rs.hand.z;
      rocketPhase = rs.rocket;
      _qPitch.setFromEuler(_euler.set(-rs.tiltX * 0.6, 0, rs.tiltZ * 0.6));
      weaponMount.quaternion.multiply(_qPitch);
    } else if (reloading && st.activeWeapon === 'javelin') {
      const rs = sampleTubeReload(st.reloadP, fg, launcherSample);
      reloadSample.hand.x = rs.hand.x;
      reloadSample.hand.y = rs.hand.y;
      reloadSample.hand.z = rs.hand.z;
      _qPitch.setFromEuler(_euler.set(rs.drop * 0.5, 0, -rs.tiltZ * 0.4));
      weaponMount.quaternion.multiply(_qPitch);
    } else if (reloading) {
      sampleReloadMotion(st.activeWeapon, st.reloadP, fg, weapon.userData.muzzleTip?.position, reloadSample, st.reloadPlan);
      _qPitch.setFromEuler(_euler.set(reloadSample.tiltX, 0, reloadSample.tiltZ));
      weaponMount.quaternion.multiply(_qPitch);
    }
    // Cargador de verdad de las armas nuevas (pieza 'magazine'): sale con la mano izquierda y cae el viejo
    const movingParts = armed && weapon && MOVING_PART_WEAPONS.has(st.activeWeapon);
    // Las cuatro clásicas: fundidas con su cargador, salvo al recargar (tpWeaponMerge.looseMagazine). swap: null = sin
    // esa versión (el cargador, si lo hay, ya va suelto); false = no recarga y su cargador se ve en la malla fundida
    const looseSlot = armed && weapon && LOOSE_MAG_WEAPONS.has(st.activeWeapon);
    const swap = looseSlot ? looseMagazine(weapon, Boolean(reloading)) : null;
    const tpMag = movingParts || looseSlot ? magazineParts(weapon) : null;
    if (tpMag) {
      updateMagazineParts(tpMag, reloading ? reloadSample : null, st.reloadP, dt);
      if (swap === false) tpMag.holder.visible = false;
    }
    // Al cambiar de arma a media recarga, la anterior vuelve a ser la de siempre (también colgada a la espalda)
    const swapWeapon = swap !== null ? weapon : null;
    if (st.looseMagWeapon && st.looseMagWeapon !== swapWeapon) restLooseMagazine(st.looseMagWeapon);
    st.looseMagWeapon = swapWeapon;
    // Recortada: cañones abiertos sobre la bisagra mientras recarga
    const tpBrk = movingParts ? breakActionParts(weapon) : null;
    if (tpBrk) updateBreakAction(tpBrk, reloading ? reloadSample.breakOpen || 0 : 0);
    // Corredera, cerrojo o manija de carga: atrás y de vuelta con cada disparo (solo cerca, como el retroceso)
    const tpAct = movingParts && st.animStride <= CARRY_DETAIL_MAX_STRIDE && !HAND_CYCLED.has(st.activeWeapon) ? actionParts(weapon) : null;
    if (tpAct) {
      tpAct.firedAt = st.actionShotAt;
      updateActionParts(tpAct, performance.now() / 1000);
    }
    if (rk) {
      const shown = rocketShown(st.deployLoaded ? 1 : 0, rocketPhase, rocketShownTp);
      rk.part.visible = shown.mounted;
      rk.prop.visible = shown.hand;
      if (shown.hand) {
        const h = launcherSample.hand;
        _vA.set(h.x - (rk.grip.x + 0.02), h.y - (rk.grip.y - 0.035), h.z - rk.grip.z);
        rk.prop.matrix.makeTranslation(_vA.x, _vA.y, _vA.z).multiply(rk.seat);
        rk.prop.matrixWorldNeedsUpdate = true; // congelada (matrixAutoUpdate = false): ver core/matrixPolicy.js
      }
    }

    // 5) Mano izquierda en el guardamanos (o sujetando la empuñadura en pistolas): la PALMA va al punto de apoyo
    //    (la muñeca queda detrás según la orientación de la guardia) y la mano se orienta respecto al arma; sin esto
    //    la muñeca caía en el guardamanos y la mano colgaba suelta por debajo
    // Recarga: cuánto manda la coreografía (0 = la mano en su apoyo de reposo)
    // (tpSupport.stepReloadHandMix; al cambiar de arma a media recarga no se sale hacia el punto de la anterior)
    st.reloadHandMix = stepReloadHandMix(st.reloadHandMix, reloading ? st.reloadP : -1, dt, st.reloadHandWeapon === st.activeWeapon);
    st.reloadHandWeapon = st.activeWeapon;
    // (con el peso de la mano de apoyo de la postura: al esprintar con la pistola la izquierda bracea con el clip)
    const leftW = st.aimBlend * st.carry.left;
    if (armed && fg && leftHand && !st.shieldHold && leftW > 0.01) {
      weapon.updateWorldMatrix(true, false);
      const rw = st.reloadHandMix;
      // Recarga con cargador de verdad: la PALMA (no la muñeca) va al cargador y la mano sigue orientada como en el
      // guardamanos, con la palma arriba bajo la base; antes la muñeca iba al brocal y la mano colgaba abierta debajo
      const palmReload = PALM_RELOAD_WEAPONS.has(st.activeWeapon);
      const orientLeft = (rw < 1 || palmReload) && tpl.leftHandRel;
      _pA.set(0, 0, 0);
      const m2Top = st.activeWeapon === 'hmg_m2' && Boolean(weapon.userData.isEraModel);
      if (orientLeft) {
        weapon.getWorldQuaternion(_qb);
        if (m2Top) _qb.multiply(_qOverTop);
        _qb.multiply(tpl.leftHandRel);
        if (tpl.palmL) _pA.copy(tpl.palmL).multiplyScalar(leftHand.getWorldScale(_vA).x).applyQuaternion(_qb);
      }
      // Armas largas: apoyo medido en la panza real del guardamanos (tpSupport.js; el forendGripPos genérico quedaba
      // ~5 cm por debajo: la mano flotaba bajo el arma, también en los jugadores remotos). Con el brazo estirado la
      // muñeca no llegaba (M4, AK, AWM, M249, escopeta: 6-20 cm corta): el apoyo retrocede por el cañón hasta donde
      // llega el brazo, sin salir de la panza del guardamanos
      const sup = orientLeft && TP_MEASURED_SUPPORT.has(st.activeWeapon) ? tpSupportOf(weapon, st.activeWeapon) : null;
      if (sup) {
        const upper = bones.get('LeftArm');
        const lower = bones.get('LeftForeArm');
        let reach = 0;
        // El hombro de apoyo se adelanta (gira la clavícula) hacia el punto medido antes de retrocederlo: la mano queda
        // más adelante en el guardamanos, y en la bomba de la escopeta
        tpSupportTarget(sup, weapon, _pA, null, 0, _target);
        protractToReach(bones, 'Left', leftHand, _target, SUPPORT_PROTRACT * (tpl.rigOverride?.reachScale ?? 1) * leftW * (1 - rw), SUPPORT_REACH);
        if (upper && lower) {
          upper.getWorldPosition(_supShoulder);
          lower.getWorldPosition(_supElbow);
          leftHand.getWorldPosition(_supWrist);
          reach = (_supShoulder.distanceTo(_supElbow) + _supElbow.distanceTo(_supWrist)) * SUPPORT_REACH;
        }
        tpSupportTarget(sup, weapon, _pA, upper && lower ? _supShoulder : null, reach, _target);
      } else weapon.localToWorld(_target.copy(m2Top && orientLeft ? M2_CARRY_LEFT : fg)).sub(_pA);
      // Recarga: de ese apoyo a la mano de la coreografía y de vuelta, sin saltos
      if (rw > 0) {
        weapon.localToWorld(_vB.copy(reloadSample.hand));
        if (palmReload) _vB.sub(_pA);
        _target.lerp(_vB, rw);
      }
      solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), leftHand, _target, leftW);
      if (orientLeft) slerpBoneToWorldQuat(leftHand, _qb, leftW * (palmReload ? 1 : 1 - rw));
    }

    // 5b) Escudo levantado: la izquierda en el asa, colgado del hombro (sigue al agacharse); shieldProp.js lo dibuja ahí
    if (st.shieldHold && st.flyBlend < 0.2 && st.chuteBlend < 0.2) applyShieldHold();

    // 6) Arma emplazada: plantada delante, manos sacando la granada, llevándola a la boca y soltándola
    applyDeployHands(deployWeapon, dt);

    // 6b) Detonador del C4 (tarea 17): la derecha sube delante del pecho con él, quita el seguro y aprieta
    if (!emoteAllowsLayer('detonator', emoteOn)) st.detT = -1; // bailando no hay detonador en la mano
    applyDetonatorGesture();

    // 6c) Reanimar: las manos en el pecho del compañero
    applyReviveHands(dt);

    // 6c bis) Abatido: a gatas (downedPose.js)
    if (st.downedPose && st.state === PLAYER_STATE.GROUND) applyDownedPose(bones, root, st.downedGait);

    // 6d) Curarse (tpHeal.js): las manos con la venda o el botiquín (de pie, agachado o cuerpo a tierra)
    const healGrips = heal.apply(st.choice.node === SOLDIER_NODES.prone, _healGrips);

    // 6e) Gesto de la tecla E (tpInteract.js): la izquierda hacia la puerta o el objeto a la altura de la postura (no
    // bailando, curándose, cuerpo a tierra ni corriendo); manejando un dron, el mando en las dos manos
    const stance = st.choice.node === SOLDIER_NODES.prone ? TP_STANCE.prone : st.choice.node === SOLDIER_NODES.crouch ? TP_STANCE.crouch : TP_STANCE.stand;
    const interactW = interact.apply(emoteAllowsLayer('interact', emoteOn) && !healGrips && st.state === PLAYER_STATE.GROUND, stance, st.interactSpeed || 0);
    const droneHands = interact.dronePiloting();

    // 6f) Salto de obstáculos (tpVault.js): las manos en el borde de la baranda, la reja o el capó
    // Con el borde de verdad a mano (applyLedgeHands) las manos van a él; si no, a donde las lleva la pose
    if (!applyLedgeHands(bones, solveTwoBoneIK, st.vaultHands, st.ledge, protractToReach)) applyVaultHands(bones, solveTwoBoneIK, _vaultAxes, st.vault);

    // 7) Dedos cerrados sobre lo que sostiene cada mano
    if (handRigR || handRigL) {
      const deployKind = deployWeapon && st.deployBlend > 0.5 ? WEAPONS[deployWeapon].deploy : null;
      const grips = healGrips || pickGripPoses({
        weapon: st.activeWeapon,
        weaponVisible: weaponMount.visible,
        armed,
        leftOnForend: armed && Boolean(fg) && st.carry.left > 0.5 && reloadHandOnForend(st.reloadHandMix), // (con la mano, no de golpe)
        healing: reviveKit,
        deployed: deployKind,
        holdingRound: deployHands.roundVisible
      });
      // Colgado del paracaídas: puños cerrados en los mandos, el mango o el bolso (la izquierda, suelta con los globos
      // y mientras compensa al abrir)
      const hanging = st.state === PLAYER_STATE.PARACHUTING && st.chuteBlend > 0.5;
      const freeLeft = Boolean(chuteGrip) && !chuteGrip.poppins;
      // Porro del gesto en la derecha: lo cogen las yemas (el clip no trae dedos). En la empuñadura, el cierre medido para
      // el grosor de cada arma (handGrip.HANDLE_GRIPS)
      const rightGrip = cigarProp.visible ? GRIP_POSES.pinch : grips.right === 'handle' ? handleGripFor(st.activeWeapon) : GRIP_POSES[grips.right];
      applyHandGrip(handRigR, droneHands || hanging ? GRIP_POSES.fist : rightGrip, dt);
      // Recarga con cargador de verdad: la izquierda se cierra sobre el cargador y, después, sobre la manija
      const reloadGrip = PALM_RELOAD_WEAPONS.has(st.activeWeapon) && st.reloadP >= 0 && st.reloadHandMix > 0.5
        ? reloadHandGrip(st.reloadP, reloadSample.phases, st.reloadPlan?.kind === 'tactical')
        : null;
      applyHandGrip(handRigL, GRIP_POSES[droneHands || (hanging && !freeLeft) ? 'fist' : hanging ? 'relaxed' : st.shieldHold ? 'fist' : interactW > 0.5 ? 'relaxed' : reloadGrip || grips.left], dt);
    }

    // 7') Porro: la mano lo lleva a los labios en cada calada y se aparta al botar el humo
    const smokeDef = emoteSt.action && emoteSt.def.prop === 'cigar' ? emoteSt.def : null;
    tpSmoke.pose(smokeDef, smokeDef ? smokeDef.seconds - emoteSt.left : 0, st.emoteBlend);

    // 7a) Saliendo del agua trepando: las manos apoyadas en la orilla o la baranda (tpSwim.js)
    swim.applyClimb(_lateral, _forward, _upVec, _groundSampler);

    // 8) Conductor: manos en los mandos del vehículo (lo último: nada las mueve después)
    const onControls = st.driveActive && st.state === PLAYER_STATE.VEHICLE;
    st.driveFade += (emoteLayerTarget('drive', onControls ? 1 : 0, emoteOn) - st.driveFade) * k;
    if (st.driveKind && st.driveFade > 0.01) applyDriveHands(dt, st.driveFade);
    else if (!st.driveActive) {
      st.driveKind = null;
      st.driveGrips = null;
      st.driveControls = null;
    }
    // El asiento propio (sillín, borde del cojín) hasta que se termina de levantar
    if (!st.driveActive && st.sitBlend < 0.01) st.seatGeom = null;

    // 9) Falda: los huesos colgantes siguen al cuerpo ya posado, con retraso (secondaryBones.js)
    springs?.step(dt);
  }

  /** Escudo levantado en el espacio del root: panel, codo y muñeca izquierdos (la correa). Lo lee shieldProp.js. */
  const shieldHeld = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), elbow: new THREE.Vector3(), wrist: new THREE.Vector3(), valid: false };
  /**
   * Mano izquierda en el asa del escudo levantado (shieldCarry.js): el asa va delante del hombro; el puño cerrado sobre
   * ella con el pulgar arriba, el antebrazo por detrás del panel (por su correa) y el codo abajo y hacia fuera.
   */
  function applyShieldHold() {
    const arm = bones.get('LeftArm');
    const fore = bones.get('LeftForeArm');
    const hand = bones.get('LeftHand');
    if (!arm || !fore || !hand) return;
    root.worldToLocal(arm.getWorldPosition(_shieldV));
    shieldHoldPose(_shieldV, shieldHeld.pos, shieldHeld.quat, _shieldH);
    // Del codo (abajo y fuera) al asa: hacia ahí van los nudillos
    _pA.set(_shieldV.x + 0.2, _shieldV.y - 0.24, _shieldV.z + 0.1);
    shieldFistFrame(shieldHeld.quat, _pB.subVectors(_shieldH, _pA), _qb);
    root.getWorldQuaternion(_shieldQ);
    _qb.premultiply(_shieldQ);
    root.localToWorld(_target.copy(_shieldH));
    const fist = tpl.gripL;
    if (fist) {
      _qb.multiply(_shieldQ.copy(fist.quat).invert());
      _target.sub(_pB.copy(fist.pos).multiplyScalar(hand.getWorldScale(_vA).x).applyQuaternion(_qb));
    } else _target.addScaledVector(_pB.normalize().applyQuaternion(_shieldQ), -0.07); // sin dedos: la palma en el asa
    protractToReach(bones, 'Left', hand, _target, SHIELD_PROTRACT);
    solveTwoBoneIK(arm, fore, hand, _target, 1);
    _pC.set(_shieldV.x + 0.5, _shieldV.y - 0.35, _shieldV.z + 0.15);
    swingElbowToPole(arm, fore, hand, root.localToWorld(_pC), 1);
    if (fist) slerpBoneToWorldQuat(hand, _qb, 1);
    hand.updateWorldMatrix(true, false);
    root.worldToLocal(fore.getWorldPosition(shieldHeld.elbow));
    root.worldToLocal(hand.getWorldPosition(shieldHeld.wrist));
    shieldHeld.valid = true;
  }

  /**
   * Conductor (tarea 16): en la moto y la bici el tronco se inclina hacia el manubrio; cada mano, con el centro de su puño
   * (tpl.fistR / fistL, medido en reposo) en el punto de agarre del modelo y girada con su marco (vehicleModels.gripFrame:
   * el mismo convenio que el puño del soldado), codos hacia fuera y abajo, dedos cerrados. Los agarres son nodos del
   * vehículo tal como se dibuja: siguen al volante, al puño del gas y al cíclico también en los jugadores remotos.
   */
  function applyDriveHands(dt, w) {
    // Dónde va cada muñeca y cómo gira la mano (no depende del cuerpo)
    for (let i = 0; i < 2; i++) {
      const grip = i === 0 ? st.driveGrips.left : st.driveGrips.right;
      const fist = i === 0 ? tpl.gripL : tpl.gripR;
      const hand = bones.get(LEG_SIDES[i].hand);
      // El vehículo se movió en este fotograma después de su último dibujo: su matriz al día antes de leer el agarre
      grip.updateWorldMatrix(true, false);
      grip.getWorldPosition(_drvWrist[i]);
      grip.getWorldQuaternion(_drvHandQ[i]);
      if (fist && hand) {
        _drvHandQ[i].multiply(_qb.copy(fist.quat).invert());
        _drvWrist[i].sub(_pB.copy(fist.pos).multiplyScalar(hand.getWorldScale(_vA).x).applyQuaternion(_drvHandQ[i]));
      }
    }
    // Tronco: la inclinación del vehículo (hacia el manubrio en moto y bici), hombros de frente a los mandos (el clip
    // quieto deja uno atrás) y, si aún no llegan, un poco más adelante. Se inclina desde la cintura (Spine02: en este
    // esqueleto la columna va Hips → Spine02 → Spine01 → Spine → hombros), no solo los hombros
    const spine = bones.get('Spine02') || bones.get('Spine01');
    const upL = bones.get('LeftArm');
    const upR = bones.get('RightArm');
    const lean = DRIVE_LEAN[st.driveKind] || 0;
    if (lean) rotateBoneWorld(spine, _lateral, lean * w);
    if (upL && upR) {
      root.worldToLocal(upL.getWorldPosition(_pA));
      root.worldToLocal(upR.getWorldPosition(_pB));
      let yawErr = Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x);
      if (st.driveKind === 'bar') {
        // Con el manubrio girado, los hombros lo siguen (el de fuera hacia delante)
        root.worldToLocal(_pA.copy(_drvWrist[0]));
        root.worldToLocal(_pB.copy(_drvWrist[1]));
        yawErr -= DRIVE_BAR_FOLLOW * Math.atan2(_pA.z - _pB.z, _pA.x - _pB.x);
      }
      rotateBoneWorld(bones.get('Spine01'), _upVec, yawErr * 0.6 * w);
      rotateBoneWorld(bones.get('Spine'), _upVec, yawErr * 0.4 * w);
      // Hasta tres pasadas: adelantar el tronco también baja los hombros (lejos, con la animación a saltos, ninguna)
      let extra = 0;
      for (let pass = 0; pass < (st.animStride > 1 ? 0 : 3) && spine; pass++) {
        let excess = 0;
        for (let i = 0; i < 2; i++) {
          const s = LEG_SIDES[i];
          const up = i === 0 ? upL : upR;
          const fore = bones.get(s.fore);
          const hand = bones.get(s.hand);
          if (!fore || !hand) continue;
          const reach = up.getWorldPosition(_pA).distanceTo(fore.getWorldPosition(_pB)) + _pB.distanceTo(hand.getWorldPosition(_pC));
          excess = Math.max(excess, _pA.distanceTo(_drvWrist[i]) - reach * 0.97);
        }
        if (excess <= 0) break;
        const torso = spine.getWorldPosition(_pA).distanceTo(upL.getWorldPosition(_pB));
        const a = Math.min(DRIVE_LEAN_MAX - extra, Math.asin(Math.min(1, excess / Math.max(0.2, torso))));
        if (a <= 0) break;
        extra += a;
        rotateBoneWorld(spine, _lateral, a * w);
      }
    }
    for (let i = 0; i < LEG_SIDES.length; i++) {
      const side = LEG_SIDES[i];
      const hand = bones.get(side.hand);
      const arm = bones.get(side.arm);
      const fore = bones.get(side.fore);
      if (!hand || !arm || !fore) continue;
      // Si aún no llega (manubrio a tope), el hombro se adelanta girando la clavícula
      if (st.driveKind === 'bar') protractToReach(bones, i === 0 ? 'Left' : 'Right', hand, _drvWrist[i], DRIVE_PROTRACT * w);
      solveTwoBoneIK(arm, fore, hand, _drvWrist[i], w);
      arm.getWorldPosition(_pC).addScaledVector(_lateral, side.sign * 0.45).addScaledVector(_upVec, -0.55);
      swingElbowToPole(arm, fore, hand, _pC, w);
      if (tpl.gripL && tpl.gripR) slerpBoneToWorldQuat(hand, _drvHandQ[i], w);
    }
    // Dedos: puños cerrados; frenando en moto la derecha a la maneta (en la bici las dos), como en primera persona
    if (st.driveControls) handGrips(st.driveKind, st.driveControls, _drvFingers, st.driveType);
    else _drvFingers.right = _drvFingers.left = 'grip';
    applyHandGrip(handRigR, GRIP_POSES[_drvFingers.right === 'lever' ? 'lever' : 'fist'], dt);
    applyHandGrip(handRigL, GRIP_POSES[_drvFingers.left === 'lever' ? 'lever' : 'fist'], dt);
  }

  /** Arrodillado junto al mortero o el tatuco (el clip de arrodillarse pone las piernas; aquí, arma y manos). */
  function applyDeployHands(weaponId, dt) {
    st.tripodProp = null;
    for (const [id, g] of deployProps) if (g && id !== weaponId) g.visible = false;
    if (!weaponId || st.deployBlend <= 0.01) {
      for (const g of deployProps.values()) if (g) g.visible = false;
      for (const r of deployRounds.values()) r.visible = false;
      return;
    }
    const prop = deployPropFor(weaponId);
    if (!prop) return;
    // Se planta a mitad del montaje: hasta entonces sigue en la mano
    const planted = st.deployBlend > 0.5;
    prop.visible = planted;
    if (planted) weaponMount.visible = false;
    // Apoyada en el terreno (laderas, escalones)
    prop.position.y = 0;
    if (_groundSampler && root.parent?.isScene) {
      root.localToWorld(_pA.set(prop.position.x, 0, prop.position.z));
      const g = _groundSampler(_pA.x, _pA.z, root.position.y + 0.8);
      if (Number.isFinite(g)) prop.position.y = Math.max(-0.35, Math.min(0.35, g - root.position.y));
    }
    // Se baja hasta el suelo (desde la mitad del montaje): no aparece de golpe plantada
    const setT = Math.min(1, Math.max(0, (st.deployBlend - 0.5) / 0.3));
    const setK = setT * setT * (3 - 2 * setT);
    prop.position.y += (1 - setK) * 0.32;

    // Ametralladora en su trípode: el cañón sigue la mirada y las manos van a las empuñaduras
    if (prop.userData.cradle) {
      if (planted) st.tripodProp = prop;
      const hbT = Math.min(1, Math.max(0, (st.deployBlend - 0.45) / 0.55));
      const cradle = prop.userData.cradle;
      // Cada disparo de la .50 sacude el arma en su cuna: golpe atrás y un cabeceo que el trípode devuelve rápido
      st.tripodKick *= Math.exp(-dt * 22);
      const rest = cradle.userData.rest || (cradle.userData.rest = cradle.position.clone());
      cradle.position.copy(rest);
      cradle.position.z -= 0.03 * st.tripodKick;
      cradle.rotation.x = -clampMountPitch(st.pitch) - 0.035 * st.tripodKick;
      cradle.rotation.z = 0.012 * st.tripodKick * st.tripodKickSide;
      // El clip de arrodillarse acaba encorvado: tronco erguido y la cabeza a la altura del alza
      rotateBoneWorld(bones.get('Spine02'), _lateral, -0.3 * hbT);
      rotateBoneWorld(bones.get('Spine01'), _lateral, -0.2 * hbT);
      rotateBoneWorld(bones.get('neck'), _lateral, 0.25 * hbT);
      prop.updateMatrixWorld(true);
      cradle.getWorldQuaternion(_qa);
      let [gripR, gripL] = prop.userData.grips;
      // Recarga: la izquierda abre la tapa y mete la cinta; la derecha monta con la palanca (deployHands.js)
      const belt = prop.userData.belt;
      if (st.reloadP >= 0) {
        sampleTripodReload(st.reloadP, gripR, gripL, tripodReload);
        gripR = tripodReload.right;
        gripL = tripodReload.left;
        // La cinta nueva cuelga de la izquierda mientras la sube a la bandeja
        if (belt) {
          belt.visible = tripodReload.belt;
          if (belt.visible) belt.position.copy(gripL);
        }
      } else if (belt) belt.visible = false;
      // Los agarres que siguen las manos de primera persona (m2Mount / fpMount.js): los mismos puntos
      const hands = prop.userData.hands;
      if (hands) {
        hands.right.position.copy(gripR);
        hands.left.position.copy(gripL);
      }
      solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, cradle.localToWorld(_target.copy(gripR)), hbT);
      if (tpl.rightHandRel) slerpBoneToWorldQuat(rightHand, _qb.copy(_qa).multiply(tpl.rightHandRel), hbT);
      solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), leftHand, cradle.localToWorld(_target.copy(gripL)), hbT);
      if (tpl.leftHandRel) slerpBoneToWorldQuat(leftHand, _qb.copy(_qa).multiply(tpl.leftHandRel), hbT);
      return;
    }

    // Tubo a la elevación de la tabla de tiro: la del punto que apunta el artillero local (setDeployElevation) o, para
    // los demás, la que da su mirada (la cámara del mortero mira el punto desde ~2 m de alto y 4 m detrás)
    const wSpec = WEAPONS[weaponId];
    let el = st.deployElevDeg;
    if (el == null) {
      // (mirando al horizonte o al cielo, el alcance máximo, como deployAim; antes se quedaba en ~106 m)
      const down = Math.min(1.2, Math.max(0.004, -st.pitch));
      el = lobElevationDeg(wSpec.projectile, 2.2 / Math.tan(down) - 4, wSpec);
    }
    // Mientras se planta, el tubo pasa de tumbado (llevado) a la elevación de tiro
    if (el != null) setDeployElevation(prop, 28 + (el - 28) * setK);
    stepDeployProp(prop, dt);

    // Manos y granada (marco del artillero: la raíz del avatar, metros, +Z al frente)
    deployIn.mouth.copy(prop.position).add(prop.userData.mouth);
    deployIn.axis.copy(prop.userData.axis);
    const upR = bones.get('RightUpLeg'), legR = bones.get('RightLeg'), legL = bones.get('LeftLeg');
    if (upR && legR) {
      root.worldToLocal(upR.getWorldPosition(_pA));
      root.worldToLocal(legR.getWorldPosition(_pB));
      deployIn.restR.lerpVectors(_pA, _pB, 0.55).add(_pC.set(-0.02, 0.09, 0.03));
    }
    if (legL) deployIn.restL.copy(root.worldToLocal(legL.getWorldPosition(_pA))).add(_pC.set(0.02, 0.07, 0.02));
    deployIn.dropT = st.deployDropT;
    deployIn.reloadP = st.reloadP >= 0 ? st.reloadP : -1;
    deployIn.loaded = st.deployLoaded;
    sampleDeployHands(deployIn, deployHands);
    const hb = Math.min(1, Math.max(0, (st.deployBlend - 0.45) / 0.55));
    // El clip de arrodillarse termina encorvado mirando al suelo: tronco más erguido y cabeza hacia el tubo
    rotateBoneWorld(bones.get('Spine02'), _lateral, -0.2 * hb);
    rotateBoneWorld(bones.get('Spine01'), _lateral, -0.22 * hb);
    rotateBoneWorld(bones.get('neck'), _lateral, -0.32 * hb);
    if (deployHands.flinch > 0.01) {
      // Al salir la granada: cabeza y espalda agachadas
      rotateBoneWorld(bones.get('Spine01'), _lateral, 0.22 * deployHands.flinch * hb);
      rotateBoneWorld(bones.get('neck'), _lateral, 0.38 * deployHands.flinch * hb);
    }
    solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, root.localToWorld(_target.copy(deployHands.right)), hb);
    solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), leftHand, root.localToWorld(_target.copy(deployHands.left)), hb);
    const round = deployRoundFor(DEPLOY_PROPS[weaponId].round);
    round.visible = planted && deployHands.roundVisible;
    if (round.visible) {
      round.position.copy(deployHands.round).addScaledVector(deployIn.axis, -0.12);
      round.quaternion.setFromUnitVectors(_yAxisUp, deployIn.axis);
    }
  }

  /**
   * Las dos piernas en el aire según `pose` (airPose.AIR_LEGS), apuntando muslo, pantorrilla y pie en el espacio de
   * `flight`: igual en todos los cuerpos, vengan de la pose que vengan. `tremor` es la tensión del viento, `loose` 0..1
   * cuánto se mueven sueltas con el vaivén y `kick` cuánto más se van adelante (el tirón).
   */
  function poseAirLegs(pose, w, tremor, loose, kick) {
    const sw = st.chuteSwing;
    for (let i = 0; i < LEG_SIDES.length; i++) {
      const side = LEG_SIDES[i];
      const up = bones.get(side.upLeg);
      const leg = bones.get(side.leg);
      const foot = bones.get(side.foot);
      const toe = bones.get(side.toe);
      if (!up || !leg || !foot) continue;
      const thighLen = up.getWorldPosition(_pA).distanceTo(leg.getWorldPosition(_pB));
      const shinLen = leg.getWorldPosition(_pA).distanceTo(foot.getWorldPosition(_pB));
      // (cada pierna un poco distinta: la derecha va algo más recogida y se mece a destiempo)
      const alt = side.sign * sw.legAlt * 1.6 * loose;
      const thigh = pose.thigh + kick - (sw.legPitch + alt) * loose - side.sign * 0.05 * loose;
      const knee = Math.max(0, pose.knee + (sw.knee - alt * 0.8 - side.sign * 0.09) * loose) + side.sign * tremor;
      const shin = thigh - knee;
      const x = side.sign * pose.halfX + Math.sin(sw.legRoll * loose) * (thighLen + shinLen);
      flight.worldToLocal(up.getWorldPosition(_hip));
      const kx = (_hip.x + x) / 2;
      const thighY = Math.sqrt(Math.max(0.01, thighLen * thighLen - (kx - _hip.x) ** 2));
      _knee.set(kx, _hip.y - Math.cos(thigh) * thighY, _hip.z + Math.sin(thigh) * thighY);
      const shinY = Math.sqrt(Math.max(0.01, shinLen * shinLen - (x - kx) ** 2));
      _ankle.set(x, _knee.y - Math.cos(shin) * shinY, _knee.z + Math.sin(shin) * shinY);
      aimBoneAt(up, leg, flight.localToWorld(_pC.copy(_knee)), w);
      aimBoneAt(leg, foot, flight.localToWorld(_pC.copy(_ankle)), w);
      // Puntas abiertas: el giro es de toda la pierna, desde la cadera (así la suela queda derecha)
      if (pose.turnout) rotateBoneWorld(up, _flightUp, side.sign * pose.turnout * w);
      if (toe) {
        const a = shin + pose.ankle;
        const yaw = side.sign * pose.turnout;
        flight.worldToLocal(foot.getWorldPosition(_toe));
        _toe.x += Math.sin(yaw) * Math.sin(a) * 0.2;
        _toe.y -= Math.cos(a) * 0.2;
        _toe.z += Math.cos(yaw) * Math.sin(a) * 0.2;
        aimBoneAt(foot, toe, flight.localToWorld(_toe), w);
      }
    }
  }

  /**
   * Una mano en el aire (`sign` 1 izquierda, -1 derecha) donde dice `hand` (airPose.AIR_HANDS, respecto al cuello) y con
   * el codo hacia su polo. `asym` inclina las manos al virar.
   */
  function placeAirHand(sign, hand, blend, asym, flutter) {
    const neck = bones.get('neck');
    if (!neck || blend <= 0.001) return;
    const L = sign > 0;
    const upper = bones.get(L ? 'LeftArm' : 'RightArm');
    const fore = bones.get(L ? 'LeftForeArm' : 'RightForeArm');
    const end = L ? leftHand : rightHand;
    if (!upper || !fore || !end) return;
    flight.worldToLocal(neck.getWorldPosition(_neckLocal));
    _target.set(
      _neckLocal.x + sign * hand.x + asym * 0.075,
      _neckLocal.y + hand.y + sign * asym * 0.065 + flutter * sign,
      _neckLocal.z + hand.z - sign * asym * 0.045
    );
    solveTwoBoneIK(upper, fore, end, flight.localToWorld(_target), blend);
    _target.set(_neckLocal.x + sign * hand.pole[0], _neckLocal.y + hand.pole[1], _neckLocal.z + hand.pole[2]);
    swingElbowToPole(upper, fore, end, flight.localToWorld(_target), blend);
  }

  /** El bolso de la sombrilla, colgando del puño izquierdo (siempre a plomo, mirando como el cuerpo). */
  function placeCarpetBag() {
    if (!carpetBag) return;
    carpetBag.visible = parachute.visible && st.chuteBlend > 0.6 && Boolean(leftHand);
    if (!carpetBag.visible) return;
    root.worldToLocal(leftHand.getWorldPosition(carpetBag.position));
    carpetBag.position.y -= 0.07;
    carpetBag.rotation.z = st.chuteSwing.roll * 0.3;
  }

  // Manos respecto al cuello en ejes del cuerpo, con ajuste asimétrico al alabear (A/D) y micro-tensión de viento
  function placeHandsRelativeToNeck(hand, blend, flutter, asym = 0) {
    const neck = bones.get('neck');
    if (!neck) return;
    flight.worldToLocal(neck.getWorldPosition(_neckLocal));
    for (const sign of [1, -1]) {
      // Al alabear a la derecha (asym > 0): brazo izquierdo (sign=+1) abre y sube un poco; derecho (sign=-1) se recoge
      const asymX = asym * 0.075;
      const asymY = sign * asym * 0.065;
      const asymZ = -sign * asym * 0.045;
      _target.set(
        _neckLocal.x + sign * hand.x + asymX,
        _neckLocal.y + hand.y + asymY + flutter * sign,
        _neckLocal.z + hand.z + asymZ
      );
      flight.localToWorld(_target);
      const L = sign > 0;
      solveTwoBoneIK(bones.get(L ? 'LeftArm' : 'RightArm'), bones.get(L ? 'LeftForeArm' : 'RightForeArm'), L ? leftHand : rightHand, _target, blend);
    }
  }

  // Detonador en la mano (el de primera persona, algo mayor para que se lea de lejos) en lugar del arma mientras dura
  // el gesto (detonatorGesture.js); el brazo derecho va por IK delante del pecho, un poco por debajo del hombro
  let detMesh = null;
  const detSample = createDetonatorGestureSample();
  /**
   * Oculta el arma `key` mientras se ve el detonador (null = ninguna) y devuelve la que se ocultaba a como estaba antes
   * del gesto (si ya no es la de la mano, oculta: setWeapon la cambió entre medias).
   */
  function hideWeaponForDetonator(key) {
    if (st.detHidKey === key) return;
    const prev = st.detHidKey ? weapons[st.detHidKey] : null;
    if (prev) prev.visible = st.detHidKey === st.activeWeapon ? st.detHidVis : false;
    holsterDirty = true; // (si la de antes ya estaba guardada en el cuerpo, que se vea)
    st.detHidKey = key;
    const w = key ? weapons[key] : null;
    if (w) {
      st.detHidVis = w.visible;
      w.visible = false;
    }
  }

  /**
   * Reanimar (6c), con el pecho del compañero conocido y a su alcance: tronco inclinado sobre él, la derecha con la palma
   * en su pecho apretando a ritmo y la izquierda (con el botiquín) en la rodilla como en el clip. Si no, nada (de
   * rodillas). Solo brazos, manos y tronco: el estuche lo pone tpHeal.js (setRevive).
   * @param {number} dt
   */
  function applyReviveHands(dt) {
    st.reviveBlend += (emoteLayerTarget('revive', st.reviving && st.reviveAt ? 1 : 0, Boolean(emoteSt.action)) - st.reviveBlend) * Math.min(1, dt * 6);
    if (st.reviveBlend < 0.01 || !st.reviveAt) {
      st.reviveT = 0;
      st.reviveReach = 0;
      return;
    }
    st.reviveT += dt;
    const press = 0.5 - 0.5 * Math.cos(st.reviveT * REVIVE_PRESS_HZ * Math.PI * 2);
    // Pose entera (peso 1) sobre la del clip guardada; después se mezcla con su peso (llegar o no se decide con ella)
    for (let i = 0; i < REVIVE_BONES.length; i++) {
      const bone = bones.get(REVIVE_BONES[i]);
      if (bone) _reviveSaved[i].copy(bone.quaternion);
    }
    // La izquierda (botiquín en la rodilla) se queda donde la deja el clip aunque el tronco se incline
    if (leftHand) {
      leftHand.getWorldPosition(_reviveLeft);
      leftHand.getWorldQuaternion(_reviveLeftQ);
    }
    const lean = reviveLeanAfterLook(REVIVE_LEAN, st.lookTorsoLean) + 0.03 * press;
    rotateBoneWorld(bones.get('Spine01'), _lateral, lean * 0.55);
    rotateBoneWorld(bones.get('Spine02'), _lateral, lean * 0.45);
    rotateBoneWorld(bones.get('neck'), _lateral, reviveLeanAfterLook(REVIVE_NECK, st.lookHeadLean));
    root.worldToLocal(_reviveTarget.copy(st.reviveAt));
    _reviveTarget.y -= REVIVE_PRESS_M * press;
    body.getWorldQuaternion(_qa);
    let gap = Infinity;
    if (rightHand && tpl.rightHandRel) {
      _qb.copy(_qa).multiply(_qPalmDownR).multiply(tpl.rightHandRel);
      root.localToWorld(_target.copy(_reviveTarget));
      if (tpl.mountPos) _target.sub(_pA.copy(tpl.mountPos).multiplyScalar(rightHand.getWorldScale(_vA).x).applyQuaternion(_qb));
      // Compañero algo lejos: el tronco se inclina más (desde la cintura) y el hombro se adelanta hasta llegar
      reachReviveTarget(_target);
      solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, _target, 1);
      slerpBoneToWorldQuat(rightHand, _qb, 1);
      gap = rightHand.getWorldPosition(_pA).distanceTo(_target);
    }
    if (leftHand) {
      solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), leftHand, _reviveLeft, 1);
      slerpBoneToWorldQuat(leftHand, _reviveLeftQ, 1);
    }
    // ¿Llega? Si no, de rodillas sin apretar (sin la mano estirada hacia el aire)
    st.reviveReach += ((gap <= REVIVE_REACH_TOL ? 1 : 0) - st.reviveReach) * Math.min(1, dt * 4);
    const w = st.reviveBlend * st.reviveReach;
    if (w < 0.999) {
      for (let i = 0; i < REVIVE_BONES.length; i++) {
        const bone = bones.get(REVIVE_BONES[i]);
        if (bone) bone.quaternion.copy(_qa.copy(_reviveSaved[i]).slerp(bone.quaternion, w));
      }
    }
  }

  /**
   * Reanimar: si la muñeca derecha no llega a `wrist` (mundo), el tronco se inclina más desde la cintura (hasta
   * REVIVE_LEAN_EXTRA rad) y después la clavícula se adelanta (hasta REVIVE_PROTRACT rad).
   * @param {THREE.Vector3} wrist
   */
  function reachReviveTarget(wrist) {
    const spine = bones.get('Spine02') || bones.get('Spine01');
    const up = bones.get('RightArm');
    const fore = bones.get('RightForeArm');
    if (!spine || !up || !fore || !rightHand) return;
    const reach = (up.getWorldPosition(_pA).distanceTo(fore.getWorldPosition(_pB)) + _pB.distanceTo(rightHand.getWorldPosition(_pC))) * 0.97;
    let extra = 0;
    for (let pass = 0; pass < 3; pass++) {
      const excess = up.getWorldPosition(_pA).distanceTo(wrist) - reach;
      if (excess <= 0.005) break;
      const torso = spine.getWorldPosition(_pB).distanceTo(_pA);
      const a = Math.min(REVIVE_LEAN_EXTRA - extra, Math.asin(Math.min(1, excess / Math.max(0.2, torso))));
      if (a <= 0) break;
      extra += a;
      rotateBoneWorld(spine, _lateral, a);
      spine.updateMatrixWorld(true);
    }
    protractToReach(bones, 'Right', rightHand, wrist, REVIVE_PROTRACT);
  }

  /**
   * Giro del cuerpo (rad, sobre la raíz) para quedar de cara al pecho del compañero que se reanima, o 0 (desde donde
   * está el cuerpo: acercado con stepReviveShift).
   */
  function reviveYawGoal() {
    if (!st.reviving || !st.reviveAt || !emoteAllowsLayer('reviveTurn', Boolean(emoteSt.action))) return 0;
    root.updateWorldMatrix(true, false);
    root.worldToLocal(_reviveGoal.copy(st.reviveAt));
    return reviveYawFor(_reviveGoal.x - st.reviveShiftX, _reviveGoal.z - st.reviveShiftZ, REVIVE_HIP_SIDE);
  }

  /**
   * Reanimar desde lejos: acerca (suave) el cuerpo de rodillas hacia el pecho del compañero lo que haga falta para que
   * la mano llegue, como mucho REVIVE_SHIFT_MAX m (shared/revive.js: el servidor mueve igual su caja de impacto); sin
   * reanimar (o bailando), vuelve a la raíz. Muerto o fuera del suelo, a 0 de golpe (un cuerpo no se desliza).
   * @param {number} dt
   */
  function stepReviveShift(dt) {
    const grounded = st.state === PLAYER_STATE.GROUND && st.choice?.clip !== SOLDIER_CLIPS.dead;
    _shiftGoal.x = _shiftGoal.z = 0;
    if (grounded && st.reviving && st.reviveAt && emoteAllowsLayer('reviveTurn', Boolean(emoteSt.action))) {
      flight.updateWorldMatrix(true, false);
      flight.worldToLocal(_reviveGoal.copy(st.reviveAt));
      reviveShiftGoal(0, 0, _reviveGoal.x, _reviveGoal.z, _shiftGoal);
    }
    _shiftCur.x = st.reviveShiftX;
    _shiftCur.z = st.reviveShiftZ;
    stepReviveShiftToward(_shiftCur, _shiftGoal, dt, grounded);
    st.reviveShiftX = _shiftCur.x;
    st.reviveShiftZ = _shiftCur.z;
  }

  function applyDetonatorGesture() {
    // Muerto, en un vehículo o fuera del suelo: el gesto se corta
    if (st.detT >= 0 && (st.state !== PLAYER_STATE.GROUND || st.choice?.clip === SOLDIER_CLIPS.dead)) st.detT = -1;
    const g = sampleDetonatorGesture(st.detT, detSample);
    if (g.done) {
      if (detMesh?.visible) detMesh.visible = false;
      hideWeaponForDetonator(null);
      return;
    }
    if (!detMesh) {
      detMesh = createDetonatorModel();
      detMesh.scale.setScalar(1.35);
      detMesh.rotation.set(-1.1, 0, 0);
      detMesh.position.set(0, 0.03, 0.02);
      weaponMount.add(detMesh);
    }
    detMesh.visible = g.blend > 0.2;
    hideWeaponForDetonator(detMesh.visible ? st.activeWeapon : null);
    setDetonatorState(detMesh, g.safety, g.press);
    const shoulder = bones.get('RightArm');
    if (!shoulder || !rightHand) return;
    root.worldToLocal(shoulder.getWorldPosition(_target));
    // Delante del pecho a la altura del hombro (bien a la vista), algo hacia el centro; al apretar baja un poco
    _target.set(_target.x * 0.55, _target.y - 0.06 - 0.02 * g.press, _target.z + 0.4);
    root.localToWorld(_target);
    solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, _target, g.blend);
  }

  // Controlador aerodinámico de vuelo + orientación direccional de piernas en tierra
  function applyFlight(dt) {
    if (st.lastParent !== root.parent) {
      st.lastParent = root.parent;
      st.lastX = null;
      st.lastY = null;
      st.lastZ = null;
      st.lastYaw = null;
      st.yawRate = 0;
    }

    const yaw = root.rotation.y;
    let yawDelta = 0;
    if (st.lastYaw !== null && dt > 1e-5) {
      yawDelta = Math.atan2(Math.sin(yaw - st.lastYaw), Math.cos(yaw - st.lastYaw));
      st.yawLag -= yawDelta;
      const instRate = Math.max(-8, Math.min(8, yawDelta / dt));
      st.yawRate += (instRate - st.yawRate) * Math.min(1, dt * 10);
    } else {
      st.yawRate *= Math.exp(-10 * dt);
    }
    st.lastYaw = yaw;

    // Velocidad 3D en ejes del avatar (respaldo automático para remotos/bots y locomoción en suelo)
    const x = root.position.x;
    const y = root.position.y;
    const z = root.position.z;
    if (st.lastX !== null && dt > 1e-5) {
      const vx = (x - st.lastX) / dt;
      const vy = (y - st.lastY) / dt;
      const vz = (z - st.lastZ) / dt;
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      const fwd = vx * s + vz * c;
      const side = vx * c - vz * s; // +side = izquierda (+X), -side = derecha (-X)
      const vLerp = Math.min(1, dt * 8);
      st.velFwd += (fwd - st.velFwd) * vLerp;
      st.velSide += (side - st.velSide) * vLerp;
      st.velVert += (vy - st.velVert) * vLerp;
    } else {
      st.velFwd *= 0.85;
      st.velSide *= 0.85;
      st.velVert *= 0.85;
    }
    st.lastX = x;
    st.lastY = y;
    st.lastZ = z;
    // Aceleración hacia adelante (para echarse atrás al frenar: TP_LEAN)
    const prevFwd = st.prevVelFwd ?? st.velFwd;
    st.fwdAccel = (st.fwdAccel || 0) + (((st.velFwd - prevFwd) / Math.max(dt, 1e-3)) - (st.fwdAccel || 0)) * Math.min(1, dt * 6);
    st.prevVelFwd = st.velFwd;

    // Actualizar el estado aerodinámico unificado (planeo <-> picada <-> transición al paracaídas)
    const ai = st.aeroInput;
    ai.state = st.state;
    ai.pitch = st.pitch;
    ai.vy = st.hasAirControl ? st.airVy : st.velVert;
    ai.moveFwd = st.hasAirControl ? st.airInputFwd : Math.max(-1, Math.min(1, (st.velFwd - 7.0) / 14.0));
    ai.moveSide = st.hasAirControl ? st.airInputSide : Math.max(-1, Math.min(1, -st.velSide / 14.0));
    ai.yawRate = st.yawRate;
    const aero = stepAerodynamicFallPose(st.aero, ai, dt);

    const airborne = st.state === PLAYER_STATE.PARACHUTING ? 1 : Math.max(aero.skydiveWeight, aero.chuteWeight);
    st.yawLag *= st.state === PLAYER_STATE.SKYDIVING ? Math.exp(-AIR_YAW_FOLLOW * dt) : 0;
    st.yawLag = Math.max(-0.14, Math.min(0.14, st.yawLag));

    const ramp = st.rampBlend * (1 - airborne);
    // Apertura: solo viniendo de caída libre (quien aparece ya colgado no hace el gesto)
    if (st.state !== PLAYER_STATE.PARACHUTING) st.openT = -1;
    else if (st.airState === PLAYER_STATE.SKYDIVING) st.openT = 0;
    else if (st.openT >= 0) st.openT += dt;
    st.airState = st.state;
    if (st.openT >= 0 && sampleChuteOpening(st.opening, st.openT, !chuteGrip && !chuteBike).done) st.openT = -1;
    const opening = st.openT >= 0;
    // Cerca del suelo, los pies se juntan y van por delante
    let landGoal = 0;
    if (st.state === PLAYER_STATE.PARACHUTING && !opening && _groundSampler) landGoal = landingWeight(y - _groundSampler(x, z, y));
    st.landW += (landGoal - st.landW) * Math.min(1, dt * 6);
    // Colgado del paracaídas el cuerpo se mece (chuteSwing.js): el vaivén entra y sale con el peso del paracaídas, y
    // gira desde los hombros (el arnés), no desde la cintura: por eso `flight` también se corre un poco
    // (el tirón de la apertura empieza cuando la tela agarra, no mientras la mano va a la mochila)
    const hanging = st.state === PLAYER_STATE.PARACHUTING && (!opening || st.opening.upright > 0);
    const swing = stepChuteSwing(st.chuteSwing, { active: hanging, fwd: ai.moveFwd, steer: aero.asymArm }, dt);
    // Con la sombrilla baja derecha: casi sin vaivén ni inclinación
    const poise = chuteGrip?.poppins ? 0.3 : 1;
    const swingPitch = swing.pitch * aero.chuteWeight * poise;
    const swingRoll = swing.roll * aero.chuteWeight * poise;
    let bodyPitch = aero.bodyPitch * airborne * (st.state === PLAYER_STATE.PARACHUTING ? poise : 1);
    if (st.state === PLAYER_STATE.SKYDIVING) st.skyPitch = bodyPitch;
    else if (opening) bodyPitch = st.skyPitch + (bodyPitch - st.skyPitch) * st.opening.upright;
    flight.rotation.x = bodyPitch + ramp * 0.50 + swingPitch;
    flight.rotation.z = aero.bankRoll * airborne + swingRoll;
    flight.position.x = Math.sin(swingRoll) * CHUTE_HARNESS_UP;
    flight.position.z = -Math.sin(swingPitch) * CHUTE_HARNESS_UP;
    // En paracaídas yaw=0 estricto; en caída libre acotado a ±8° para evitar acople Euler YXZ -> roll
    flight.rotation.y = st.state === PLAYER_STATE.SKYDIVING ? st.yawLag * aero.skydiveWeight : 0;

    st.chuteFwd = ai.moveFwd; // (la bicicleta pedalea al avanzar: applyBikePose)
    if (parachute.visible && chuteSway.length) {
      // Globos: cada grupo se mece a su ritmo y todos se quedan atrás al avanzar y al virar
      for (let i = 0; i < chuteSway.length; i++) swayAngles(st.clock, i, aero.asymArm, ai.moveFwd, chuteSway[i].rotation);
    }
    if (parachute.visible) {
      parachute.scale.setScalar(opening ? Math.max(0.001, st.opening.canopy) : aero.canopyInflate);
      if (chuteBike) {
        // La bicicleta va con el cuerpo: mismo giro que `flight` y alrededor de su mismo punto
        parachute.quaternion.copy(flight.quaternion);
        parachute.position.copy(chuteFromPivot).applyQuaternion(flight.quaternion).add(flight.position);
      } else {
        parachute.rotation.z = -aero.bankRoll * 0.8 + swingRoll * 0.3;
        parachute.rotation.x = Math.max(-0.14, Math.min(0.14, aero.bodyPitch * 0.5 + swingPitch * 0.3));
      }
    }

    // En tierra: las piernas se orientan hacia el vector de avance (diagonales/lateral/atrás) y acompañan giros en sitio
    // Deslizando, muerto o cuerpo a tierra: las piernas siguen al cuerpo (sin girarlas hacia el avance)
    const isSlidingOrDead =
      st.choice.clip === SOLDIER_CLIPS.slide || st.choice.clip === SOLDIER_CLIPS.dead || st.choice.node === SOLDIER_NODES.prone || st.state === PLAYER_STATE.VEHICLE;
    if (airborne < 0.05 && st.sitBlend < 0.05 && !isSlidingOrDead && st.rampBlend < 0.05) {
      const hSpeed = Math.hypot(st.velFwd, st.velSide);
      let targetLowerYaw = 0;
      if (hSpeed > 0.45 && (st.choice.node === SOLDIER_NODES.crouch ? graph.crouch8 : graph.loco8)) {
        // Locomoción en 8 direcciones: los clips ya traen la cadera hacia donde se avanza. Solo en las costuras del
        // paquete (graph.residual) las piernas giran lo que falta, hasta 22°
        st.turnTwist *= Math.exp(-10 * dt);
        st.walkDir = 1;
        targetLowerYaw = graph.residual;
      } else if (hSpeed > 0.45) {
        st.turnTwist *= Math.exp(-10 * dt);
        if (st.velFwd < -0.35) {
          st.walkDir = -1;
          targetLowerYaw = Math.max(-0.78, Math.min(0.78, Math.atan2(-st.velSide, -st.velFwd)));
        } else {
          st.walkDir = 1;
          targetLowerYaw = Math.max(-0.78, Math.min(0.78, Math.atan2(st.velSide, Math.max(0.45, st.velFwd))));
        }
      } else {
        st.walkDir = 1;
        // Giro en el sitio (TP_TURN): los pies se quedan y gira el tronco; pasado el umbral, un paso los realinea en
        // TP_TURN.stepSec (antes los pies patinaban siguiendo la vista)
        let tw = st.turnTwist - yawDelta;
        if (st.turnStepT > 0) {
          st.turnStepT -= dt;
          tw *= Math.exp((-3 * dt) / TP_TURN.stepSec);
        } else if (needsTurnStep(tw)) {
          st.turnStepT = TP_TURN.stepSec;
        } else {
          tw *= Math.exp(-0.5 * dt);
        }
        st.turnTwist = Math.max(-TP_TURN.maxTwistRad, Math.min(TP_TURN.maxTwistRad, tw));
        targetLowerYaw = st.turnTwist;
      }
      st.lowerYaw += (targetLowerYaw - st.lowerYaw) * Math.min(1, dt * 12);
    } else {
      st.walkDir = 1;
      st.turnTwist = 0;
      st.turnStepT = 0;
      st.lowerYaw *= Math.exp(-12 * dt);
    }
    // Inclinación al esprintar (TP_LEAN): hacia dentro de la curva y atrás al frenar; solo se dibuja
    const leanOn = st.state === PLAYER_STATE.GROUND && airborne < 0.05 && st.sitBlend < 0.05 && st.rampBlend < 0.05 && st.horizBlend < 0.05;
    const lean = leanOn ? bodyLeanTarget(st.yawRate, Math.max(0, st.velFwd), st.fwdAccel || 0, MOVEMENT_CONFIG.sprintSpeed) : null;
    const kl = Math.min(1, dt * TP_LEAN.omega);
    st.leanRoll = (st.leanRoll || 0) + ((lean ? lean.roll : 0) - (st.leanRoll || 0)) * kl;
    st.leanPitch = (st.leanPitch || 0) + ((lean ? lean.pitch : 0) - (st.leanPitch || 0)) * kl;
    if (Math.abs(st.leanRoll) > 1e-4) flight.rotation.z += st.leanRoll;
    if (Math.abs(st.leanPitch) > 1e-4) flight.rotation.x -= st.leanPitch;
  }

  const tmpWorldVec = new THREE.Vector3();
  const muzzleWorldOut = new THREE.Vector3();

  return {
    root,
    parachute,
    weapons,
    overheadPlate,
    isSoldier: true,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      releaseFingerHands(gloves); // geometría de las manos compartida (handModel.js): se suelta, no se libera aquí
      heal.dispose(); // venda, rollo, estuche e inyector: geometrías y materiales compartidos (healProps.js)
      interact.dispose(); // mando del dron (propio de este avatar)
      // Detonador: geometría y materiales de la plantilla compartidos; el testigo es propio de la copia
      if (detMesh) disposeExplosiveModel(detMesh);
      deps.disposeParachute?.(parachute);
      parachute.removeFromParent();
      root.traverse((child) => {
        if (child.isSprite && child.material?.map) {
          child.material.map.dispose();
          child.material.dispose();
          return;
        }
        // Textura de huesos (three la crea en el primer dibujo): el esqueleto del cuerpo y el de los guantes son de esta
        // copia. Sin esto quedaban 2 texturas por soldado que se iba (bots de cada partida, dobles de la repetición)
        if (child.isSkinnedMesh) child.skeleton?.dispose();
        if (child.geometry && !isSharedCocoraResource(child.geometry) && !deps.isSharedWeaponGeometry?.(child.geometry)) {
          child.geometry.dispose();
        }
      });
      for (const m of mats) m.dispose();
      tpSmoke.dispose();
    },
    setOpacity(alpha = 1.0, hideWeapon = false) {
      applyAvatarOpacity(st, mats, weaponMount, reviveKit || heal.hidesWeapon(), alpha, hideWeapon);
    },
    setWeapon(weaponId) {
      const prev = st.activeWeapon;
      st.activeWeapon = applyActiveWeaponVisibility(weapons, weaponKeys, st.activeWeapon, weaponId);
      // Cambio de arma: la nueva sale desde abajo (tpCarry.js CARRY_DRAW_S), sin aparecer de golpe en su sitio
      if (st.activeWeapon !== prev) {
        st.drawT = 0;
        st.fireHold = 0;
        // La que se guarda va a su sitio del cuerpo y la que se saca sale de él (tpHolster.js)
        holsterDirty = true;
      }
    },
    /**
     * Armas que lleva el jugador (las que no tiene en la mano se ven guardadas en el cuerpo: tpHolster.js). El registro
     * del snapshot `unlockedWeapons` ({ id: true }) o el inventario local ({ id: { unlocked } }). Solo recoloca si cambió.
     * @param {Record<string, boolean | { unlocked?: boolean }> | null} list
     */
    setStowedWeapons(list) {
      for (let i = 0; i < HOLSTER_ORDER.length; i++) {
        const id = HOLSTER_ORDER[i];
        const v = list ? list[id] : false;
        const has = id === 'fists' || v === true || (typeof v === 'object' && v !== null && v.unlocked === true);
        if (owned[id] !== has) {
          owned[id] = has;
          holsterDirty = true;
        }
      }
    },
    /**
     * Apuntando con la mira: el arma sube a la cara con la rapidez de su peso (tpCarry.js). El jugador local, con el clic
     * derecho; los demás, con el campo `ads` del snapshot (shared/snapshotCodec.js) y en la repetición, el grabado.
     * @param {boolean} on
     */
    setAds(on) {
      st.ads = Boolean(on);
    },
    /**
     * Cobertura (shared/physics/cover.js): el valor empaquetado del snapshot (los demás) o el estado del jugador local.
     * @param {number | Record<string, any>} c
     */
    setCover(c) {
      if (typeof c === 'number') setCoverFromPacked(st.cover, c);
      else if (c) setCoverFromState(st.cover, c);
      else st.cover.mode = 0;
    },
    /** Postura del arma que se pide ahora (tpCarry.js: 'ready', 'aim', 'sprint'...; pruebas y depuración). */
    get carryPose() {
      return st.carryKey;
    },
    /** Medidas pendientes del apoyo de las armas largas (tpSupport.js), una función por arma: calentamiento en la sala. */
    supportWarmTasks() {
      return tpSupportWarmTasks(weapons);
    },
    /**
     * Asiento en un vehículo (tarea 16): el conductor lleva las manos a los mandos del modelo (volante, manubrio, cíclico
     * y colectivo) y guarda el arma; los pasajeros, como siempre. null (o sin agarres) al bajar.
     * @param {THREE.Object3D | null} vehicleRoot modelo del vehículo (world/vehicleModels.js)
     * @param {string} [type]
     * @param {number} [seat]
     */
    setVehicleSeat(vehicleRoot, type, seat) {
      if (vehicleRoot) st.detT = -1; // al subir se guarda el detonador
      // Carros civiles: piso de la cabina respecto a los pies del marco (asiento − SEATED_FEET_BELOW_SEAT)
      const vt = vehicleRoot ? VEHICLE_TYPES[type] : null;
      const sitY = vt?.seats[seat ?? 0]?.y;
      st.cabinFloorY = vt && typeof vt.floorY === 'number' && typeof sitY === 'number' ? vt.floorY - (sitY - SEATED_FEET_BELOW_SEAT) : undefined;
      st.passengerGeom = st.cabinFloorY === undefined ? null : { ...TROOP_SEAT, floorY: st.cabinFloorY };
      const kind = vehicleRoot ? driveKindFor(type, seat) : null;
      const grips = kind ? vehicleRoot.userData.parts?.grips : null;
      const ok = Boolean(grips?.left && grips.right);
      st.driveActive = ok;
      // Al bajar se conservan el último agarre y el asiento mientras las manos se sueltan (applyProceduralPose)
      if (!ok) return;
      st.driveKind = kind;
      st.driveGrips = grips;
      st.driveType = type;
      st.driveControls = vehicleRoot.userData.controls || null;
      const driverSeat = DRIVER_SEATS[type] || null;
      st.seatGeom = driverSeat && st.cabinFloorY !== undefined ? { ...driverSeat, floorY: st.cabinFloorY } : driverSeat;
    },
    /** Desfase horizontal de mirada (rad) respecto al rumbo base del avatar (usado sentado en la bodega del avión). */
    setLookYawOffset(offsetRad = 0) {
      st.lookYawOffset = Number.isFinite(offsetRad) ? offsetRad : 0;
    },
    /** Cambia la apariencia de las armas (solo reconstruye las ranuras que cambiaron). */
    setWeaponSkins(skins) {
      if (!skins) return;
      for (const k of weaponKeys) {
        if (currentSkins[k] === skins[k] && weapons[k]) continue;
        if (weapons[k]) deps.disposeWeapon?.(weapons[k]);
        weapons[k] = deps.createWeapon ? deps.createWeapon(k, skins[k]) : deps.createWeapons(skins)[k];
        weapons[k].visible = k === st.activeWeapon;
        weaponMount.add(weapons[k]);
        // Soldado lejano sin sombra: el arma nueva tampoco la proyecta (recuerda la suya para cuando se acerque)
        if (st.castShadows === false) {
          weapons[k].traverse((o) => {
            if (!o.isMesh) return;
            o.userData.castShadowBase = o.castShadow;
            o.castShadow = false;
          });
        }
      }
      currentSkins = { ...skins };
      holsterDirty = true; // los modelos nuevos, a su sitio
    },
    setHealth(hp, maxHp = 100) {
      overheadPlate?.userData.renderPlate(hp, maxHp);
    },
    triggerDamageFlash() {
      st.damageFlash = 0.14;
    },
    /**
     * Sacudón del torso al recibir un impacto (hitReaction.js): en la cabeza o en el cuerpo. Se suma a lo que esté
     * haciendo; muerto no (cae con su clip).
     * @param {boolean} [isHeadshot]
     */
    /**
     * Anota de dónde vino el último golpe (x, z del mundo) y si fue a la cabeza: si muere enseguida, cae según ese golpe
     * (soldierClips.js deathNodeFor).
     */
    setDeathHit(x, z, isHeadshot = false) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      st.deathHit.x = x;
      st.deathHit.z = z;
      st.deathHit.head = Boolean(isHeadshot);
      st.deathHit.at = performance.now();
    },
    triggerHitReaction(isHeadshot = false) {
      if (st.state === PLAYER_STATE.DEAD) return;
      const action = actions.get(`${hitReactionClipName(isHeadshot)}_torso_add`);
      if (!action) return;
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = false;
      action.setEffectiveWeight(1);
      action.play();
    },
    /** @param {boolean} [suppressed] @param {number} [combo] cuerpo a cuerpo: paso de la cadena (0..2, shared/melee.js) */
    triggerFireEffect(suppressed = false, combo) {
      st.stillTime = 0; // disparar interrumpe el reposo (no mira alrededor justo después)
      // Desde la guardia baja el arma sube a apuntar un rato (tpCarry.js)
      if (st.activeWeapon !== 'fists' && st.activeWeapon !== 'throwable') {
        st.fireHold = CARRY_FIRE_HOLD_S;
        // Retroceso que ven los demás: el arma salta atrás y arriba y vuelve (solo cerca: animStride <= 2)
        if (st.animStride <= CARRY_DETAIL_MAX_STRIDE) st.recoil = 1;
        st.actionShotAt = performance.now() / 1000; // corredera o cerrojo atrás y de vuelta (actionParts.js)
      }
      // Mortero o tatuco emplazado: suelta la granada en la boca del tubo
      if (st.deployBlend > 0.5 && WEAPONS[st.activeWeapon]?.deploy === 'mortar') {
        st.deployDropT = 0;
        return;
      }
      let fl = weapons[st.activeWeapon]?.userData?.muzzleFlash;
      // Ametralladora emplazada: el fogonazo del arma del trípode (la de la mano está oculta)
      for (const g of deployProps.values()) {
        if (g?.visible && g.userData.muzzleFlash) {
          fl = g.userData.muzzleFlash;
          st.tripodKick = 1;
          st.tripodKickSide = Math.random() < 0.5 ? -1 : 1;
        }
      }
      if (fl && st.activeWeapon !== 'fists' && !suppressed) {
        fl.userData.baseScale ??= fl.scale.x;
        // Mirando por el alza de la M2 el fogonazo es más pequeño: no tapa el blanco
        fl.scale.setScalar(fl.userData.baseScale * (0.8 + Math.random() * 0.45) * (st.mountView ? 0.5 : 1));
        fl.rotation.z = Math.random() * Math.PI * 2;
        fl.visible = true;
        st.flashUntil = performance.now() + 45;
        st.flashMesh = fl;
      }
      if (st.activeWeapon === 'fists') {
        st.punchFlip = !st.punchFlip;
        const step = Number.isInteger(combo) ? combo : -1;
        if (currentSkins.fists === MELEE_HANDS) {
          // A puños: izquierda, derecha y derechazo con preparación de remate (sin paso: izquierda y derecha alternadas)
          if (step === 2 && playOneShot(SOLDIER_CLIPS.punchHeavy, 0.62, 2.2)) return;
          const left = step >= 0 ? step === 0 : st.punchFlip;
          playOneShot(left ? SOLDIER_CLIPS.punchLeft : SOLDIER_CLIPS.punchRight, 0.34, 2);
        } else if (actions.has(SOLDIER_CLIPS.macheteSlash)) {
          // Machete o cuchillo: tajo diagonal, hachazo de arriba abajo y estocada de remate (sin paso: los dos tajos alternados)
          if (step === 2 && playOneShot(SOLDIER_CLIPS.punchRight, 0.5, 2.2)) return;
          const slash = step >= 0 ? step === 0 : st.punchFlip;
          playOneShot(slash ? SOLDIER_CLIPS.macheteSlash : SOLDIER_CLIPS.macheteChop, slash ? 0.6 : 0.62);
        } else {
          playOneShot(st.punchFlip ? SOLDIER_CLIPS.punchRight : SOLDIER_CLIPS.punchLeft, 0.42);
        }
      }
    },
    /** Con qué se cura ('bandage' | 'medkit': healingItem del snapshot o el del jugador local; tpHeal.js). */
    setHealItem(item) {
      heal.setItem(item);
    },
    /** Al cortarse la curación, lo que dijo el servidor: true curó, false la cortó sin gastar el objeto (tpHeal.js). */
    setHealDone(done) {
      heal.setServerDone(done);
    },
    /**
     * Gesto de la tecla E en tercera persona (tpInteract.js: 'door' | 'flip' | 'loot' | 'gift' | 'crate').
     * @param {string} kind
     * @param {{ x: number, y: number, z: number } | null} [target] lo que se toca (mundo): la mano izquierda va ahí
     */
    playInteract(kind, target = null) {
      if (kind === 'door') {
        // Corriendo: la puerta se abre de un empujón (cuerpo entero, el de Meshy). Si no, el gesto de la manija con el torso
        // y el brazo (las piernas siguen la marcha). En los dos el arma va un momento al cuerpo: si no, el fusil o el RPG
        // atravesaban la hoja con el brazo
        const kick = (st.interactSpeed || 0) > DOOR_KICK_MIN_SPEED && playOneShot(PARKOUR_CLIPS.doorKick, DOOR_KICK_SECONDS, DOOR_GESTURE_WEIGHT);
        if (kick || playOneShot(DOOR_OPEN_UPPER_CLIP, 0.9, DOOR_GESTURE_WEIGHT)) {
          st.doorLeft = kick ? DOOR_KICK_SECONDS : 0.9;
          // Con la manija a mano (y sin patada), la izquierda va a ella por encima del clip
          if (target && !kick) interact.play(kind, target);
          return;
        }
      }
      interact.play(kind, target);
    },
    /** Dónde lleva el escudo ('front' | 'back' | 'none'; shieldProp.js): la izquierda en el asa, o el arma larga por fuera. */
    setShieldPose(pose) {
      if (st.shieldPose === pose) return;
      st.shieldPose = pose;
      st.shieldHold = pose === 'front';
      shieldHeld.valid = false;
      setBackOverShield(holster, pose === 'back');
    },
    /** Escudo levantado tal como quedó este fotograma ({ pos, quat, elbow, wrist } en el root) o null. */
    shieldHold() {
      return shieldHeld.valid ? shieldHeld : null;
    },
    /** Grupo de la espalda donde cuelga el escudo (o null sin huesos). */
    shieldMount() {
      return holster?.shield || null;
    },
    /** Maneja un dron (snapshot 'drone', o el propio): el mando en las manos y el arma guardada (tpInteract.js). */
    setDroneControl(on) {
      interact.setDrone(on);
    },
    /** Quita la venda puesta (partida nueva, reaparecer; al morir se quita sola). */
    clearBandage() {
      heal.clearBandage();
    },
    /** Crea ya la venda, el rollo, el estuche y el inyector (avatares de muestra: avatarWarmUp.js). */
    prepareHeal() {
      heal.prepare();
    },
    /** Saca el detonador del C4 y lo pulsa (EXPLOSIVE_DETONATOR; también el propio en tercera persona). */
    triggerDetonator() {
      st.detT = 0;
    },
    /**
     * Gesto de lanzar un explosivo por encima del hombro, o de agacharse a plantarlo (minas).
     * @param {string} [kind] tipo de explosivo (EXPLOSIVES[...].kind)
     */
    triggerThrow(kind = 'frag') {
      if (kind === 'mine' && actions.has(SOLDIER_CLIPS.placeMine)) playOneShot(SOLDIER_CLIPS.placeMine, 1.5);
      else if (actions.has(SOLDIER_CLIPS.throwOverhand)) playOneShot(SOLDIER_CLIPS.throwOverhand, 0.95);
      else playOneShot(SOLDIER_CLIPS.punchRight, 0.5);
    },
    /** Mortero o tatuco emplazado: ¿tiene granada para cargar? (sin ella, manos en reposo). */
    setDeployLoaded(loaded) {
      st.deployLoaded = Boolean(loaded);
    },
    /**
     * Reanimando: pecho del compañero caído en el mundo (el cuerpo se gira hacia él y, si llega, la palma le aprieta) o
     * null (de rodillas sin más). Lo dan network.js y main.js (reviveTarget.syncReviveTarget).
     * @param {THREE.Vector3 | null} worldPos
     */
    /** Abatido y sin remate encima: a gatas (downedPose.js). */
    setDowned(on) {
      st.downedPose = Boolean(on);
      if (on) st.downedGait ??= { phase: 0 };
    },
    setReviveTarget(worldPos) {
      if (!worldPos) {
        st.reviveAt = null;
        return;
      }
      st.reviveAt ??= new THREE.Vector3();
      st.reviveAt.copy(worldPos);
    },
    /**
     * Pecho de este avatar tendido (caído en modo Equipos), donde aprieta quien lo reanima: la superficie sobre el
     * tronco (out, mundo).
     * @param {THREE.Vector3} out
     */
    getReviveChest(out) {
      const spine = bones.get('Spine01') || bones.get('Spine');
      if (spine) spine.updateWorldMatrix(true, false);
      if (spine) spine.getWorldPosition(out);
      else root.getWorldPosition(out);
      out.y += spine ? REVIVE_CHEST_ABOVE : 0.3;
      return out;
    },
    /** M2 emplazada en primera persona: el cuerpo (y lo que lleva) no se dibuja; el arma en su trípode, sí. */
    setMountView(on) {
      on = Boolean(on);
      if (st.mountView === on) return;
      st.mountView = on;
      body.visible = !on;
    },
    /** Arma en su trípode plantada y visible (M2), o null. */
    getTripodProp() {
      return st.tripodProp;
    },
    /**
     * Ojo del artillero tras el alza de la M2 emplazada, en el mundo (la cámara de primera persona). false si no está.
     * @param {THREE.Vector3} out
     */
    getMountSight(out) {
      const g = this.getTripodProp();
      if (!g?.userData.sightEye) return false;
      g.updateWorldMatrix(true, true);
      g.userData.cradle.localToWorld(out.copy(g.userData.sightEye));
      return true;
    },
    /** Elevación del tubo del mortero emplazado (grados, de la tabla de tiro del punto apuntado); null = por la mirada. */
    setDeployElevation(deg) {
      st.deployElevDeg = Number.isFinite(deg) ? deg : null;
    },
    /**
     * Sale la granada del mortero o del tatuco emplazado: el tubo da el golpe hacia la base. Devuelve la boca y el eje
     * del tubo en el mundo (para el fogonazo y el humo) o false si no está plantado.
     * @param {THREE.Vector3} mouthOut
     * @param {THREE.Vector3} axisOut
     */
    triggerDeployBlast(mouthOut, axisOut) {
      for (const g of deployProps.values()) {
        if (g?.visible && g.userData.barrel) {
          kickDeployProp(g);
          root.updateWorldMatrix(true, false);
          mouthOut.copy(g.position).add(g.userData.mouth);
          root.localToWorld(mouthOut);
          axisOut.copy(g.userData.axis).transformDirection(root.matrixWorld);
          return true;
        }
      }
      return false;
    },
    /**
     * Boca del tubo del arma emplazada en el mundo (origen del disparo del mortero). false si no está plantada.
     * @param {THREE.Vector3} out
     */
    getDeployMuzzleWorldPosition(out) {
      for (const g of deployProps.values()) {
        if (g?.visible) {
          root.updateWorldMatrix(true, false);
          out.copy(g.position).add(g.userData.mouth);
          root.localToWorld(out);
          return true;
        }
      }
      return false;
    },
    /** Cada cuántas llamadas a animate() se recalcula el esqueleto (1 = siempre; ver animLod.js). */
    setAnimationStride(stride) {
      st.animStride = Math.max(1, stride | 0);
    },
    /** Sombra del soldado (lejos se apaga: ver avatarCastsShadow en animLod.js). Solo recorre al cambiar. */
    setCastShadows(on) {
      on = Boolean(on);
      if (st.castShadows === on) return;
      st.castShadows = on;
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData.castShadowBase === undefined) o.userData.castShadowBase = o.castShadow;
        o.castShadow = on && o.userData.castShadowBase;
      });
    },
    /** Si el soldado proyecta sombra ahora mismo. */
    get castsShadows() {
      return st.castShadows !== false;
    },
    /** Estado de los pies en el terreno (depuración): peso, descenso de cadera y desfase de cada pie. */
    footIK: footSt,
    /** Agarre de cada mano y su mano de cinco dedos (handGrip.js; tools/medir_empunaduras.mjs). null si no tiene dedos. */
    handRigs: { Right: handRigR, Left: handRigL },
    /** Grafo de animación (depuración y pruebas): nodo actual, estados y máquina de Animouse. */
    animGraph: graph,
    /** visual: la boca donde se ve el fogonazo (avatarPerf.readMuzzleWorldPosition); sin él, el origen del disparo. */
    getMuzzleWorldPosition(fallbackOut, targetOut = muzzleWorldOut, visual = false) {
      // Ametralladora emplazada: la boca del cañón del arma del trípode
      for (const g of deployProps.values()) {
        if (g?.visible && g.userData.muzzleTip) {
          root.updateMatrixWorld(true);
          return ((visual && g.userData.boreTip) || g.userData.muzzleTip).getWorldPosition(targetOut);
        }
      }
      return readMuzzleWorldPosition(root, weapons, st.activeWeapon, tmpWorldVec, targetOut, fallbackOut, visual);
    },
    /** Misma firma que el animador procedural (ver ./animation.js), incluyendo airControl opcional sin asignar memoria. */
    /**
     * Gesto (baile) del jugador: valor de red "id#n" de shared/emotes.js o '' para ninguno. Un valor nuevo lo
     * empieza desde el principio (repetir el mismo gesto cambia n).
     */
    setEmote(value) {
      value = typeof value === 'string' ? value : '';
      if (value === emoteSt.key) return;
      emoteSt.key = value;
      if (emoteSt.action) emoteSt.action.fadeOut(EMOTE_FADE_S);
      emoteSt.action = null;
      emoteSt.def = parseEmoteField(value);
      const action = emoteSt.def ? actions.get(emoteSt.def.clip) : null;
      if (!action) {
        emoteSt.def = null;
        return;
      }
      action.reset();
      action.setLoop(emoteSt.def.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = true;
      action.timeScale = 1;
      // Domina sobre la locomoción del grafo (los pesos del mixer se promedian)
      action.setEffectiveWeight(EMOTE_WEIGHT);
      action.fadeIn(EMOTE_FADE_S).play();
      emoteSt.action = action;
      emoteSt.left = emoteSt.def.loop ? Infinity : emoteSt.def.seconds;
    },
    /**
     * El avatar deja de animarse (oculto: muerto sin cuerpo tendido, en la sala, fuera de la bodega del avión): lo que
     * quedaba del gesto se quita ya, sin fundido. El humo está en el mundo y solo se desvanece al animar (se quedaría
     * quieto en el aire), y el peso del gesto (emoteBlend) guardaría el arma al volver a verse. Al volver, quien lo
     * anima vuelve a dar el gesto con setEmote (el del servidor): `key` se olvida para que empiece de nuevo.
     */
    suspend() {
      tpSmoke.clear();
      for (const def of EMOTES) actions.get(def.clip)?.stop();
      emoteSt.action = null;
      emoteSt.def = null;
      emoteSt.key = '';
      emoteSt.left = 0;
      st.emoteBlend = 0;
      // El cuerpo acercado al reanimar, en su sitio (stepReviveShift)
      st.reviveShiftX = st.reviveShiftZ = 0;
    },
    /** Id del gesto que se está viendo (o null). */
    get emoteId() {
      return emoteSt.action ? emoteSt.def.id : null;
    },
    /** Plan de la recarga en curso (táctica, en vacío, cartucho a cartucho...; shared/reloadPlan.js) o null. */
    setReloadPlan(plan) {
      st.reloadPlan = plan || null;
    },
    animate(walkPhase, state, equipped, pitch = 0, moveMode = MOVE_MODE.IDLE, dt = 0.016, isSliding = false, isCrouching = false, isHealing = false, horizSpeed = null, reloadProgress = -1, airControl = null) {
      st.reloadP = reloadProgress;
      st.moveMode = moveMode;
      st.horizSpeed = Number.isFinite(horizSpeed) ? horizSpeed : 0;
      st.reviving = moveMode === MOVE_MODE.REVIVING && state === PLAYER_STATE.GROUND;
      if (st.flashMesh && performance.now() >= st.flashUntil) {
        st.flashMesh.visible = false;
        st.flashMesh = null;
      }
      // Muerte según el tiro: quien cae de pie o agachado por un golpe reciente cae hacia donde le toca; tendido, abatido,
      // nadando, en el aire o sin golpe reciente (caída, tormenta), con el clip de siempre
      if (state !== PLAYER_STATE.DEAD) st.deathNode = null;
      else if (st.state !== PLAYER_STATE.DEAD) {
        st.deathNode = null;
        const h = st.deathHit;
        const standing = st.state === PLAYER_STATE.GROUND && !st.downedPose && (st.choice.node === SOLDIER_NODES.loco || st.choice.node === SOLDIER_NODES.crouch);
        const dx = h.x - root.position.x;
        const dz = h.z - root.position.z;
        if (standing && performance.now() - h.at <= DEATH_HIT_MAX_AGE_MS && dx * dx + dz * dz > 0.01) {
          // (el frente del avatar es (sen yaw, cos yaw) y su izquierda (cos yaw, -sen yaw))
          const yaw = root.rotation.y;
          const node = deathNodeFor(Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw)), h.head, st.choice.node === SOLDIER_NODES.crouch);
          if (graph.states[node]) st.deathNode = node;
        }
      }
      st.state = state;
      if (airControl) {
        st.hasAirControl = true;
        st.airVy = airControl.vy ?? 0;
        st.airInputFwd = airControl.moveFwd ?? 0;
        st.airInputSide = airControl.moveSide ?? 0;
      } else {
        st.hasAirControl = false;
      }
      parachute.visible = state === PLAYER_STATE.PARACHUTING;
      const healing = Boolean(isHealing && state === PLAYER_STATE.GROUND && !isSliding);
      const inFreefallOrChute = state === PLAYER_STATE.SKYDIVING || state === PLAYER_STATE.PARACHUTING;
      // Reanimando (de rodillas) el botiquín en la mano; curándose, la historia de tpHeal.js
      const reviving = moveMode === MOVE_MODE.REVIVING;
      // Bailando no hay curación ni reanimación en las manos (emoteLayers.js; el gesto no se deja empezar con ellas)
      const healAllowed = emoteAllowsLayer('heal', Boolean(emoteSt.action));
      if (reviveKit !== (healing && reviving && healAllowed)) {
        reviveKit = healing && reviving && healAllowed;
        heal.setRevive(reviveKit);
      }
      heal.step(dt, healing && !reviving && healAllowed, st.choice?.clip === SOLDIER_CLIPS.dead, healDurationMs(heal.item()) / 1000); // (cada objeto la suya)
      if (state !== PLAYER_STATE.GROUND || st.choice?.clip === SOLDIER_CLIPS.dead) interact.cancel();
      interact.step(dt);
      st.interactSpeed = horizSpeed ?? 0;
      // Conduciendo, las manos van en los mandos: el arma, guardada. Bailando (gesto), también: las manos son del clip, y
      // al terminar vuelve cuando los brazos ya salen del baile (emoteBlend), no en la mano aún bailando
      const driving = st.driveActive && state === PLAYER_STATE.VEHICLE;
      const emoteHides = Boolean(emoteSt.action) || st.emoteBlend > EMOTE_WEAPON_BACK_AT;
      // Con el mando del dron en las manos (tpInteract.js) el arma también va guardada
      const droneHands = interact.dronePiloting();
      // Nadando, el arma va guardada (a la espalda: no se dibuja en la mano)
      const swimming = state === PLAYER_STATE.SWIMMING || moveMode === MOVE_MODE.SWIM || moveMode === MOVE_MODE.SWIM_FAST || moveMode === MOVE_MODE.SWIM_IDLE || moveMode === MOVE_MODE.SWIMMING;
      // Saltando un obstáculo (baranda, reja, capó, ventana): las manos van al borde y el arma a su sitio en el cuerpo
      const vaulting = isVaultMoveMode(moveMode) && state === PLAYER_STATE.GROUND;
      if (st.doorLeft > 0) st.doorLeft = Math.max(0, st.doorLeft - dt);
      const handsBusy = vaulting || st.doorLeft > 0;
      if (st.handsBusy !== handsBusy) {
        st.handsBusy = handsBusy;
        holsterDirty = true;
      }
      weaponMount.visible =
        !reviveKit && !heal.hidesWeapon() && !inFreefallOrChute && !driving && !droneHands && !swimming && !swim.climbing() && !st.hideWeaponInAds && st.lastAlpha > 0.25 && !st.downedPose && !emoteHides;
      if (handsBusy) weaponMount.visible = false;
      updateHolsters();
      st.pitch = pitch || 0;
      if (state !== PLAYER_STATE.PLANE && state !== PLAYER_STATE.VEHICLE && moveMode !== MOVE_MODE.SEATED) st.lookYawOffset = 0;

      // Reposo: cuenta el tiempo de pie y quieto (sin disparar, recargar ni girar); tras IDLE_LOOK_AFTER_S mira
      // alrededor una vez y vuelve a esperar
      const standingStill =
        state === PLAYER_STATE.GROUND &&
        !isSliding &&
        !isCrouching &&
        !healing &&
        reloadProgress < 0 &&
        (moveMode === MOVE_MODE.IDLE || moveMode === MOVE_MODE.STAND) &&
        (horizSpeed ?? 0) < 0.15 &&
        Math.abs(st.yawRate) < 0.6;
      st.stillTime = standingStill ? st.stillTime + dt : 0;
      if (st.stillTime >= IDLE_LOOK_AFTER_S + IDLE_LOOK_DURATION_S) st.stillTime = 0;
      st.breathT += dt;
      // Salto (jumpPhases.js): en el aire, la pose la pide la velocidad vertical (la de la simulación: el jugador local la
      // pasa en airControl y los remotos, la de su instantánea). Al tocar el suelo, según lo rápido que caía: la cadera
      // baja con las rodillas (applyLandingDip) y, tras una caída fuerte casi quieto, el clip de amortiguar
      const inAir = state === PLAYER_STATE.GROUND && (moveMode === MOVE_MODE.FALL || moveMode === MOVE_MODE.JUMP);
      const vyNow = st.hasAirControl ? st.airVy : st.velVert;
      stepAirBoost(st.airBoost, dt, vyNow, inAir);
      if (inAir) {
        st.airT += dt;
        st.airVyLast = vyNow;
      } else {
        if (st.airT > 0 && state === PLAYER_STATE.GROUND) {
          const impact = landingImpact(st.airVyLast, st.airT);
          if (impact > 0) {
            st.landImpact = impact;
            st.landT = 0;
            st.landSeconds = landingClipSeconds(impact);
            st.landLeft = st.landSeconds;
          }
        }
        st.airT = 0;
        st.landLeft = Math.max(0, st.landLeft - dt);
        if (st.landT >= 0) st.landT = st.landT + dt > LAND_DIP_SPAN_S ? -1 : st.landT + dt;
      }
      // Apuntado solo con armas de fuego: con el machete o un explosivo en mano los brazos son del clip
      pickSoldierClip(st.choice, state, moveMode, {
        isSliding,
        isCrouching,
        horizSpeed,
        armed: Boolean(equipped) && equipped !== 'fists' && equipped !== 'throwable' && !heal.busy(),
        idleLook: st.stillTime >= IDLE_LOOK_AFTER_S,
        // Cubierto tras un obstáculo bajo sin asomarse (coverPose.js; mode 1 = COVER_MODE.LOW): clip de Meshy
        coverLow: st.cover.mode === 1 && !st.cover.peek,
        // De pie contra una pared (mode 2 = COVER_MODE.WALL), quieto y sin asomarse por encima
        coverWall: st.cover.mode === 2 && st.cover.side !== 0,
        // ¿La esquina queda a la derecha del cuerpo? (el clip se asoma a su izquierda, +X del cuerpo)
        coverWallMirror: st.cover.side * (st.cover.nz * Math.cos(root.rotation.y + st.lowerYaw) + st.cover.nx * Math.sin(root.rotation.y + st.lowerYaw)) < 0,
        landing: st.landLeft > 0,
        airT: st.airT,
        vy: vyNow,
        landSeconds: st.landSeconds,
        deathNode: st.deathNode
      });
      _locoMove.fwd = st.velFwd;
      _locoMove.side = st.velSide;
      graph.apply(st.choice, st.walkDir, _locoMove);

      st.animDt += dt;
      // Le toca en su turno; y como muy tarde a los animStride fotogramas del último (el paso puede cambiar entre medias)
      st.animFrame = (st.animFrame + 1) % 5040;
      if (++st.animTick >= st.animStride || (st.animFrame + st.animSlot) % st.animStride === 0) {
        const stepDt = st.animDt;
        st.animTick = 0;
        st.animDt = 0;
        if (st.detT >= 0) st.detT += stepDt;
        if (emoteSt.action && emoteSt.left !== Infinity) {
          emoteSt.left -= stepDt;
          if (emoteSt.left <= 0) {
            emoteSt.action.fadeOut(EMOTE_FADE_S);
            emoteSt.action = null;
          }
        }
        if (st.oneShot) {
          st.oneShotLeft -= stepDt;
          if (st.oneShotLeft <= 0) {
            st.oneShot.fadeOut(0.12);
            st.oneShot = null;
          }
        }
        // THREE.PropertyMixer solo reescribe un hueso si su valor mezclado cambió: con un clip detenido en su último
        // fotograma (arrodillado, salto, muerte) las capas procedurales del paso anterior se acumularían. Se parte
        // siempre de la pose limpia del mixer.
        if (mixerPoseValid) {
          for (let i = 0; i < mixerPose.length; i++) {
            const entry = mixerPose[i];
            entry[0].quaternion.copy(entry[1]);
            entry[0].position.copy(entry[2]);
          }
        }
        graph.update(stepDt);
        if (inFreefallOrChute) {
          // Partir cada fotograma aéreo de la pose neutra común (la misma en los 20 cuerpos, no la de enlace de cada uno):
          // impide acumulación de rotaciones y elimina el giro lateral de 45° en la cadera del clip Idle
          for (let i = 0; i < bindPose.length; i++) {
            const entry = bindPose[i];
            entry[0].quaternion.copy(airPose[i][1]);
            entry[0].position.copy(entry[2]);
          }
        }
        for (let i = 0; i < mixerPose.length; i++) {
          const entry = mixerPose[i];
          entry[1].copy(entry[0].quaternion);
          entry[2].copy(entry[0].position);
        }
        mixerPoseValid = true;
        // (los huesos de torsión van al final: siguen a la mano y al brazo ya con su IK)
        matrices.pose(twistRig ? poseWithTwist : applyProceduralPose, stepDt, st.animStride);
      }
      // Humo del porro: cada fotograma, también el que queda en el aire al acabar el gesto
      const smokeDef = emoteSt.action && emoteSt.def.prop === 'cigar' ? emoteSt.def : null;
      tpSmoke.smoke(smokeDef, smokeDef ? smokeDef.seconds - emoteSt.left : 0, dt);

      if (st.damageFlash > 0) {
        st.damageFlash -= dt;
        const k = Math.max(0, st.damageFlash / 0.14);
        for (const m of mats) m.emissive.setRGB(0.9 * k, 0.1 * k, 0.08 * k);
      }
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Tripulación de las aeronaves (pilotos y artilleros) con el MISMO soldado jugable: sin armas, nombre ni
// paracaídas, sin mezclador por fotograma (la pose base es el primer fotograma del idle) y con un material
// compartido por rol: una malla con piel = una draw call por tripulante.
// ---------------------------------------------------------------------------------------------------------------
/** Tinte del uniforme por rol (multiplica la textura del camuflado): pilotos con el traje de vuelo más oscuro. */
const CREW_TINTS = Object.freeze({ pilot: 0x8f998c, gunner: 0xffffff });
const _crewMaterials = new Map();

function crewMaterial(role, source) {
  const key = `${role}:${source.uuid}`;
  if (!_crewMaterials.has(key)) {
    const m = source.clone();
    m.color.set(CREW_TINTS[role] ?? 0xffffff);
    _crewMaterials.set(key, m);
  }
  return _crewMaterials.get(key);
}

/**
 * Militar caído (decorado: los que iban en el helicóptero estrellado). El mismo modelo que la tripulación del avión,
 * quieto en el último fotograma de la animación de muerte (tendido en el suelo). Sin colisión ni lógica.
 * @param {number} [variant] 0 o 1: cambia un poco el tono del uniforme
 * @returns {THREE.Group | null} null si el modelo del soldado aún no cargó
 */
export function createFallenSoldier(variant = 0) {
  const tpl = _template;
  if (!tpl) return null;
  const root = new THREE.Group();
  root.name = 'fallen_soldier';
  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  root.add(body);
  const role = variant % 2 ? 'pilot' : 'gunner';
  body.traverse((o) => {
    if (o.isMesh) {
      o.material = crewMaterial(role, o.material);
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // la caja de la malla con piel no sigue la pose
    }
  });
  const dead = tpl.clips.get(SOLDIER_CLIPS.dead);
  if (dead) {
    const mixer = new THREE.AnimationMixer(body);
    const action = mixer.clipAction(dead);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    mixer.update(dead.duration);
    // Liberar el mezclador devuelve el esqueleto a su pose original: se guarda la pose final y se vuelve a poner
    const pose = [];
    body.traverse((o) => {
      if (o.isBone || o === body) pose.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]);
    });
    mixer.stopAllAction();
    mixer.uncacheRoot(body);
    for (const [o, p, q, sc] of pose) {
      o.position.copy(p);
      o.quaternion.copy(q);
      o.scale.copy(sc);
    }
  }
  root.updateWorldMatrix(true, true);
  return root;
}

/**
 * @param {'pilot'|'gunner'} role
 * @returns {null | { root: THREE.Group, role: string, poseSeated: (seat: object) => void, poseGunner: (g: object) => void }}
 */
export function createCrewSoldier(role = 'gunner') {
  const tpl = _template;
  if (!tpl) return null;
  const root = new THREE.Group();
  root.name = `crew_${role}`;
  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  root.add(body);
  const bones = new Map();
  body.traverse((o) => {
    if (o.isBone) bones.set(o.name, o);
    if (o.isMesh) {
      o.material = crewMaterial(role, o.material);
      o.frustumCulled = false; // la caja de la malla con piel no sigue la pose
    }
  });

  // Pose base: primer fotograma del idle (brazos relajados), muestreada una vez
  const idle = tpl.clips.get(SOLDIER_CLIPS.idle);
  if (idle) {
    const mixer = new THREE.AnimationMixer(body);
    const action = mixer.clipAction(idle);
    action.play();
    mixer.update(0);
    action.stop();
    mixer.uncacheRoot(body);
  }
  const base = [];
  for (const b of bones.values()) base.push([b, b.quaternion.clone(), b.position.clone()]);
  const baseY = body.position.y;
  const rig = { frame: root, body, bones };

  function reset() {
    for (const [b, q, p] of base) {
      b.quaternion.copy(q);
      b.position.copy(p);
    }
    body.position.set(0, baseY, 0);
    root.updateWorldMatrix(true, true);
  }

  return {
    root,
    role,
    /** @param {{ seatTopY: number, backZ: number, hands?: (THREE.Vector3|null)[] }} seat */
    poseSeated(seat) {
      reset();
      applySeatedPose(rig, 1, seat);
    },
    /** @param {{ gripL: THREE.Vector3, gripR: THREE.Vector3, twist: number, recoil: number }} g */
    poseGunner(g) {
      reset();
      applyGunnerPose(rig, g);
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Brazos de primera persona sacados del PROPIO soldado: mismos guantes y mangas de camuflado que ven los demás.
// De la malla con piel se conservan solo los triángulos que mueven los huesos de brazo, antebrazo y mano (el resto
// del cuerpo no se dibuja) y las manos se colocan sobre el arma con IK cada fotograma.
// ---------------------------------------------------------------------------------------------------------------
const _fpFistRel = new THREE.Quaternion();
const _fpHandQ = new THREE.Quaternion();
const _fpHandScale = new THREE.Vector3();
const _fpHandOff = new THREE.Vector3();
const FP_ARM_BONES = new Set(
  ['LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'].concat(
    ...['Left', 'Right'].map((side) => Object.values(FINGER_BONE_SUFFIXES).map((suffix) => `${side}${suffix}`))
  )
);
const _armsGeoCache = new Map();

/**
 * Mangas de primera persona: cada vértice de brazo y antebrazo se acerca al eje de su hueso (FP_SLEEVE_SLIM) en
 * proporción al peso de esos huesos; el guante y los dedos no cambian (los agarres y la palma medida siguen igual).
 * Los brazos de primera persona son algo más grandes que los reales (FP_ARMS_SCALE) para alcanzar el arma: sin esto
 * las mangas del cuerpo de tercera persona tapaban media pantalla.
 */
const FP_SLEEVE_SLIM = 0.58;
const SLEEVE_SEGMENTS = Object.freeze({
  LeftArm: 'LeftForeArm',
  LeftForeArm: 'LeftHand',
  RightArm: 'RightForeArm',
  RightForeArm: 'RightHand'
});
function slimSleevePositions(mesh, posAttr, si, sw, boneNames, isArm) {
  const pos = posAttr.clone();
  const skel = mesh.skeleton;
  const bindInv = mesh.bindMatrixInverse;
  // Origen de cada hueso en el espacio de la geometría (pose de enlace)
  const origin = (name) => {
    const i = boneNames.indexOf(name);
    if (i < 0) return null;
    return new THREE.Vector3().setFromMatrixPosition(skel.boneInverses[i].clone().invert()).applyMatrix4(bindInv);
  };
  const segs = new Map();
  for (const [from, to] of Object.entries(SLEEVE_SEGMENTS)) {
    const a = origin(from);
    const b = origin(to);
    if (a && b && a.distanceToSquared(b) > 1e-8) segs.set(boneNames.indexOf(from), [a, b]);
  }
  // Mano -> segmento de su antebrazo (para el puño de la manga)
  const handForearm = new Map();
  for (const side of ['Left', 'Right']) {
    const s = segs.get(boneNames.indexOf(`${side}ForeArm`));
    if (s) handForearm.set(boneNames.indexOf(`${side}Hand`), s);
  }
  const p = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const seg = new THREE.Line3();
  for (let v = 0; v < pos.count; v++) {
    if (!isArm[v]) continue;
    // Peso de los huesos de manga y el segmento del de más peso
    let wSleeve = 0;
    let best = -1;
    let bestW = 0;
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(v, c);
      const bi = si.getComponent(v, c);
      if (!segs.has(bi)) continue;
      wSleeve += w;
      if (w > bestW) {
        bestW = w;
        best = bi;
      }
    }
    p.fromBufferAttribute(pos, v);
    if (best < 0 || wSleeve < 0.5) {
      // Puño de la manga pesado a la mano: detrás de la muñeca (sobre el eje del antebrazo) también se adelgaza
      const fore = handForearm.get(dominantBone(si, sw, v));
      if (!fore) continue;
      seg.set(fore[0], fore[1]);
      if (seg.closestPointToPointParameter(p, false) > 0.98) continue;
      seg.closestPointToPoint(p, true, axis);
      p.sub(axis).multiplyScalar(FP_SLEEVE_SLIM).add(axis);
      pos.setXYZ(v, p.x, p.y, p.z);
      continue;
    }
    const [a, b] = segs.get(best);
    seg.set(a, b);
    seg.closestPointToPoint(p, true, axis);
    const k = 1 - (1 - FP_SLEEVE_SLIM) * Math.min(1, wSleeve);
    p.sub(axis).multiplyScalar(k).add(axis);
    pos.setXYZ(v, p.x, p.y, p.z);
  }
  return pos;
}

function dominantBone(si, sw, v) {
  let best = -1;
  let bestW = -1;
  for (let c = 0; c < 4; c++) {
    const w = sw.getComponent(v, c);
    if (w > bestW) {
      bestW = w;
      best = si.getComponent(v, c);
    }
  }
  return best;
}

function armsOnlyGeometry(mesh) {
  const key = mesh.geometry.uuid;
  if (_armsGeoCache.has(key)) return _armsGeoCache.get(key);
  const g = mesh.geometry;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const boneNames = mesh.skeleton.bones.map((b) => b.name);
  const isArm = new Uint8Array(si.count);
  for (let v = 0; v < si.count; v++) {
    let best = 0;
    let bestW = -1;
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(v, c);
      if (w > bestW) {
        bestW = w;
        best = si.getComponent(v, c);
      }
    }
    isArm[v] = FP_ARM_BONES.has(boneNames[best]) ? 1 : 0;
  }
  const src = g.index ? g.index.array : null;
  const triCount = src ? src.length / 3 : si.count / 3;
  const out = [];
  for (let t = 0; t < triCount; t++) {
    const a = src ? src[t * 3] : t * 3;
    const b = src ? src[t * 3 + 1] : t * 3 + 1;
    const c = src ? src[t * 3 + 2] : t * 3 + 2;
    if (isArm[a] && isArm[b] && isArm[c]) out.push(a, b, c);
  }
  const armsGeo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) armsGeo.setAttribute(name, attr);
  // Mangas adelgazadas (copia propia de las posiciones: el cuerpo de tercera persona no cambia)
  armsGeo.setAttribute('position', slimSleevePositions(mesh, g.attributes.position, si, sw, boneNames, isArm));
  armsGeo.setIndex(out);
  armsGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  _armsGeoCache.set(key, armsGeo);
  return armsGeo;
}

/**
 * Brazos del soldado para la escena de primera persona. Devuelve null si el modelo no cargó.
 * El grupo `root` se cuelga de la cámara del viewmodel: el cuello queda justo detrás y debajo de la cámara.
 */
const FP_ARMS_SCALE = 1.12;
const FP_NECK_Y = -0.26;
const FP_NECK_Z = -0.06;

export function createFirstPersonArms(opts = {}) {
  const tpl = _template;
  if (!tpl) return null;
  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  const bones = new Map();
  const mats = [];
  body.traverse((o) => {
    if (o.isBone) bones.set(o.name, o);
    if (o.isSkinnedMesh) {
      o.geometry = armsOnlyGeometry(o);
      o.material = o.material.clone();
      o.frustumCulled = false;
      o.castShadow = false;
      mats.push(o.material);
    } else if (o.isMesh) {
      o.visible = false;
    }
  });
  const root = new THREE.Group();
  root.name = 'fpArms';
  root.add(body);
  root.rotation.y = Math.PI; // el soldado mira a +Z; la cámara mira a -Z
  // Brazos de primera persona más largos que los reales (truco habitual de los FPS): el arma se ve a ~0.5-0.9 m
  // de la cámara y un brazo real no llega; solo se ven en la escena de primera persona
  root.scale.setScalar(opts.scale ?? FP_ARMS_SCALE);
  root.updateMatrixWorld(true);
  const neck = bones.get('neck');
  const neckWorld = neck ? neck.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 1.5, 0);
  // El cuello va justo debajo de la cámara y un poco por delante: los hombros quedan fuera del encuadre
  root.position.set(0, (opts.neckY ?? FP_NECK_Y) - neckWorld.y, (opts.neckZ ?? FP_NECK_Z) - neckWorld.z);
  // Pose base de brazos (guardia de apuntado) que se restaura antes de cada IK para que no se acumule
  const base = [];
  for (const [name, q] of tpl.aimPose) {
    const b = bones.get(name);
    if (b) base.push([b, q.clone()]);
  }
  const fingersR = createHandRig(bones, 'Right');
  const fingersL = createHandRig(bones, 'Left');
  // Las mismas manos de cinco dedos que en tercera persona (la malla con piel se dibuja en la escena del arma)
  const gloves = attachFingerHands(bones, body);
  if (gloves) {
    if (gloves.shared) markSharedCocoraResource(gloves.mesh.geometry);
    if (fingersR) fingersR.five = gloves.Right;
    if (fingersL) fingersL.five = gloves.Left;
  }
  return {
    root,
    bones,
    leftHand: bones.get('LeftHand'),
    rightHand: bones.get('RightHand'),
    /** Centro de la palma de cada mano y del puño cerrado (espacio local del hueso) y orientación de cada mano respecto al arma. */
    /** Manos de cinco dedos (handModel.js), null si el cuerpo no tiene dedos. */
    gloves,
    palmR: tpl.mountPos, palmL: tpl.palmL, fistR: tpl.fistR, rightHandRel: tpl.rightHandRel, leftHandRel: tpl.leftHandRel,
    /** Ejes de una mano en su espacio local: hacia las puntas de los dedos (en reposo) y normal de la palma. */
    handAxes(side) {
      const f1 = bones.get(side + 'HandFingers1');
      const along = new THREE.Vector3(0, 1, 0);
      const palm = new THREE.Vector3(0, 0, 1);
      if (f1) { along.applyQuaternion(f1.quaternion); palm.applyQuaternion(f1.quaternion); }
      return { along, palm };
    },
    /**
     * Cierra los dedos (agarres de handGrip.js) sobre el arma.
     * @param {keyof GRIP_POSES} right
     * @param {keyof GRIP_POSES} left
     */
    setGrip(right, left) {
      applyHandGrip(fingersR, GRIP_POSES[right] || GRIP_POSES.relaxed, 0);
      applyHandGrip(fingersL, GRIP_POSES[left] || GRIP_POSES.relaxed, 0);
    },
    resetPose() {
      for (const [b, q] of base) b.quaternion.copy(q);
    },
    /**
     * Orienta las manos como en la pose de apuntado respecto al arma (palmas en empuñadura y guardamanos).
     * @param {THREE.Quaternion} weaponWorldQuat
     * @param {boolean} [leftToo]
     */
    alignHands(weaponWorldQuat, leftToo = true, melee = false) {
      const rightRel = melee && tpl.fistR ? _fpFistRel.copy(tpl.fistR.quat).invert() : tpl.rightHandRel;
      for (const [hand, rel] of [[bones.get('RightHand'), rightRel], [leftToo ? bones.get('LeftHand') : null, tpl.leftHandRel]]) {
        if (!hand || !rel || !hand.parent) continue;
        hand.parent.getWorldQuaternion(_qa).invert();
        _qb.copy(weaponWorldQuat).multiply(rel);
        hand.quaternion.copy(_qa.multiply(_qb));
      }
    },
    /**
     * Dónde va la muñeca derecha para que el arma quede en el puño como en tercera persona: la empuñadura de pistola
     * (userData.gripPos) o el mango del arma blanca dentro del hueco del puño (measureFistGrip). null si el cuerpo no
     * tiene dedos (se usa el agarre de antes).
     * @param {THREE.Object3D} weapon malla del arma de primera persona
     * @param {boolean} melee cuchillo o machete
     * @param {THREE.Vector3} out
     */
    rightWristTarget(weapon, melee, out) {
      const fist = tpl.fistR;
      const hand = bones.get('RightHand');
      if (!fist || !hand) return null;
      weapon.getWorldQuaternion(_fpHandQ).multiply(melee ? _fpFistRel.copy(fist.quat).invert() : tpl.rightHandRel);
      const gp = melee ? null : weapon.userData.gripPos;
      out.set(gp?.x || 0, gp?.y || 0, gp?.z || 0);
      weapon.localToWorld(out);
      hand.getWorldScale(_fpHandScale);
      return out.sub(_fpHandOff.copy(fist.pos).multiplyScalar(_fpHandScale.x).applyQuaternion(_fpHandQ));
    },
    /** Si el cuerpo tiene dedos (puño medido en las dos manos). */
    hasFists: Boolean(tpl.fistR && tpl.fistL),
    /**
     * Pose de una mano cerrada sobre una pieza del arma: el hueco del puño en `centerLocal` (espacio del arma) y el
     * puño orientado como `frameInWeapon` (+Z hacia el pulgar, +Y hacia las puntas de los dedos, en ejes del arma).
     * Devuelve dónde va la muñeca (outPos) y su orientación en el mundo (outQuat); null sin dedos.
     * @param {'Right' | 'Left'} side
     * @param {THREE.Object3D} weapon
     * @param {THREE.Quaternion} frameInWeapon
     * @param {THREE.Vector3} centerLocal
     * @param {THREE.Vector3} outPos
     * @param {THREE.Quaternion} outQuat
     */
    handOnWeapon(side, weapon, frameInWeapon, centerLocal, outPos, outQuat) {
      const fist = side === 'Right' ? tpl.fistR : tpl.fistL;
      const hand = bones.get(`${side}Hand`);
      if (!fist || !hand) return null;
      weapon.getWorldQuaternion(outQuat).multiply(frameInWeapon).multiply(_fpFistRel.copy(fist.quat).invert());
      weapon.localToWorld(outPos.copy(centerLocal));
      hand.getWorldScale(_fpHandScale);
      return outPos.sub(_fpHandOff.copy(fist.pos).multiplyScalar(_fpHandScale.x).applyQuaternion(outQuat));
    },
    /** Orienta la mano en el mundo (después del IK del brazo). Acepta el lado ('Left' / 'Right') o el hueso. */
    setHandWorldQuat(side, worldQuat) {
      const hand = typeof side === 'string' ? bones.get(`${side}Hand`) : side;
      if (!hand?.parent) return;
      hand.parent.getWorldQuaternion(_qa).invert();
      hand.quaternion.copy(_qa.multiply(worldQuat));
    },
    setTint(hex) {
      const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(hex), 0.22);
      for (const m of mats) m.color.copy(tint);
    }
  };
}
