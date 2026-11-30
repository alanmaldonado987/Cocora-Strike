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
import { PLAYER_STATE, MOVE_MODE } from '/shared/mapData.js';
import { loadCocoraGltf, isSharedCocoraResource, createCocoraModel } from '../world/cocoraAssets.js';
import { prepareAvatarMaterialsForFade, applyAvatarOpacity, applyActiveWeaponVisibility, readMuzzleWorldPosition } from './avatarPerf.js';
import { pickSoldierClip, SOLDIER_CLIPS, SOLDIER_NODES } from './soldierClips.js';
import { createSoldierAnimGraph } from './soldierAnimGraph.js';
import { FOOT_IK, createFootIKState, updateFootIK } from './footIK.js';
import { solveTwoBoneIK, rotateBoneWorld } from './boneIK.js';
import { sampleReloadMotion, createReloadSample } from './reloadMotion.js';

const SOLDIER_HEIGHT_M = 1.78;
/** Giro del modelo para que mire a +Z (frente del avatar en el juego). */
const SOLDIER_YAW = 0;
/** Agarre del arma respecto a la muñeca (hueso RightHand), en metros y en ejes del avatar con la pose de apuntado. */
const GRIP_OFFSET_M = new THREE.Vector3(0, -0.03, 0.07);
/** Sentado: cuánto baja la cadera (m) y cuánto se doblan cadera y rodilla (rad). */
const SIT_DROP_M = 0.47;
const SIT_HIP_RAD = 1.45;
const SIT_KNEE_RAD = 1.5;
const LEG_SIDES = [{ upLeg: 'LeftUpLeg', leg: 'LeftLeg' }, { upLeg: 'RightUpLeg', leg: 'RightLeg' }];
/**
 * Dónde va la mano derecha al apuntar, respecto al cuello (metros, ejes del avatar: +Z al frente, -X su derecha).
 * Relativo al cuello para que siga al cuerpo al agacharse, saltar o deslizarse.
 */
const RIFLE_HOLD = { x: -0.13, y: -0.18, z: 0.3 };
const HANDGUN_HOLD = { x: -0.04, y: -0.14, z: 0.48 };
const HANDGUN_IDS = new Set(['pistol', 'revolver']);
/** Pivote de vuelo (altura del vientre): el cuerpo gira a su alrededor para planear horizontal. */
const FLIGHT_PIVOT_Y = 1.0;
/** Caída libre: inclinación base (cuerpo casi horizontal) y manos abiertas en "W" respecto al cuello (eje del cuerpo). */
const SKYDIVE_TILT = 1.22;
const SKYDIVE_HAND = { x: 0.56, y: 0.06, z: 0.18 };
const CHUTE_HAND = { x: 0.24, y: 0.55, z: 0.04 };
/** Retraso del giro del cuerpo respecto a la cámara en el aire (1/s): evita que el cuerpo "dé vueltas" al mirar. */
const AIR_YAW_FOLLOW = 2.2;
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

let _template = null; // { scene, clips: Map<string, AnimationClip>, aimPose: Map<string, Quaternion>, scale, offsetY }
let _loading = null;

/** Precarga el soldado y sus clips (una vez). Resuelve a true si quedó listo. */
export function preloadSoldierModel() {
  _loading ??= (async () => {
    try {
      const [base, moves, combat] = await Promise.all([
        loadCocoraGltf('characters/soldier.glb'),
        loadCocoraGltf('characters/soldier_moves.anim.glb'),
        loadCocoraGltf('characters/soldier_combat.anim.glb')
      ]);
      const clips = new Map();
      for (const c of [...base.animations, ...moves.animations, ...combat.animations]) {
        clips.set(c.name, pinRootMotion(c));
      }
      const scene = base.scene;
      scene.rotation.y = SOLDIER_YAW;
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene, true);
      const scale = SOLDIER_HEIGHT_M / Math.max(0.01, box.max.y - box.min.y);
      const aimPose = extractPose(clips.get(SOLDIER_CLIPS.aim), AIM_BONES);
      _template = { scene, clips, aimPose, scale, offsetY: -box.min.y * scale, ...calibrateHandMount(scene, aimPose, scale) };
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
function calibrateHandMount(scene, aimPose, scale) {
  const bones = new Map();
  scene.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
  const hand = bones.get('RightHand');
  if (!hand) return { mountQuat: new THREE.Quaternion(), mountPos: new THREE.Vector3() };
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
  // Desplazamiento del agarre: metros del avatar -> unidades de la plantilla -> espacio local del hueso
  const mountPos = GRIP_OFFSET_M.clone().divideScalar(scale).applyQuaternion(inv).divideScalar(handScale);
  // Orientación de cada mano RESPECTO AL ARMA en la pose de apuntado (el arma calibrada = ejes del avatar): la
  // primera persona la reutiliza para que las palmas envuelvan empuñadura y guardamanos
  const rightHandRel = handQuat.clone();
  const leftHandRel = bones.get('LeftHand') ? bones.get('LeftHand').getWorldQuaternion(new THREE.Quaternion()) : handQuat.clone();
  for (const [b, q] of saved) b.quaternion.copy(q); // la plantilla vuelve a su pose de reposo antes de clonarse
  scene.updateMatrixWorld(true);
  return { mountQuat, mountPos, rightHandRel, leftHandRel };
}

export function isSoldierModelReady() {
  return _template !== null;
}

// Los clips "inplace" aún pueden desplazar la cadera en X/Z: se fija en su posición inicial para que el avatar
// no se separe de su posición de red (la altura sí se conserva: agacharse y caer bajan la cadera).
function pinRootMotion(clip) {
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.position') || !/Hips/i.test(track.name)) continue;
    const v = track.values;
    const x0 = v[0];
    const z0 = v[2];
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
const _target = new THREE.Vector3();
const _neckLocal = new THREE.Vector3();
const _euler = new THREE.Euler();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _qPitch = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/**
 * @param {string} name
 * @param {number} colorIdx
 * @param {boolean} isLocal
 * @param {{ createParachute: () => THREE.Object3D, createOverheadPlate: (name: string, hex: string) => THREE.Sprite, colors: string[] }} deps
 */
export function createSoldierAvatar(name, colorIdx, isLocal, deps, weaponSkins = null) {
  const tpl = _template;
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
  flight.add(body);
  root.add(flight);

  // Material propio por avatar (opacidad de cámara cercana y destello de daño) con la textura compartida y un
  // tinte leve del color del jugador para distinguir a cada uno
  const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(accentHex), 0.22);
  const mats = [];
  const bones = new Map();
  body.traverse((o) => {
    if (o.isBone) bones.set(o.name, o);
    if (o.isMesh) {
      o.material = o.material.clone();
      o.material.color.copy(tint);
      o.material.emissive = new THREE.Color(0x000000);
      o.frustumCulled = false; // la caja de la malla con piel no sigue la animación
      mats.push(o.material);
    }
  });
  prepareAvatarMaterialsForFade(mats, isLocal);

  // Armas de época en la mano derecha (mismo contrato que las procedurales: cañón +Z y muzzleTip)
  const rightHand = bones.get('RightHand');
  const leftHand = bones.get('LeftHand');
  const weaponMount = new THREE.Group();
  weaponMount.name = 'weaponMount';
  // Los huesos de Meshy heredan la escala de la armadura (p. ej. ×0.01): se compensa con la escala real del
  // hueso para que el arma y el botiquín midan sus metros reales
  root.updateMatrixWorld(true);
  const handScale = rightHand ? rightHand.getWorldScale(new THREE.Vector3()).x : 1;
  const leftScale = leftHand ? leftHand.getWorldScale(new THREE.Vector3()).x : 1;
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

  // Botiquín en la mano izquierda mientras se cura
  const healProp = createCocoraModel('medkit') || new THREE.Group();
  healProp.scale.multiplyScalar(0.7 / leftScale);
  healProp.visible = false;
  (leftHand || root).add(healProp);

  const parachute = deps.createParachute();
  root.add(parachute);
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
  const st = {
    oneShot: null,
    oneShotLeft: 0,
    punchFlip: false,
    aimBlend: 0,
    damageFlash: 0,
    lastAlpha: 1,
    hideWeaponInAds: false,
    activeWeapon: 'fists',
    pitch: 0,
    sitBlend: 0,
    flyBlend: 0,
    chuteBlend: 0,
    yawLag: 0,
    lastYaw: null,
    lastX: null,
    lastZ: null,
    velFwd: 0,
    velSide: 0,
    clock: Math.random() * 10,
    reloadP: -1,
    // Nivel de detalle de la animación (ver animLod.js): se actualiza cada animStride llamadas con el dt acumulado;
    // animTick arranca desfasado para que los soldados lejanos no se actualicen todos en el mismo fotograma
    animStride: 1,
    animTick: Math.floor(Math.random() * 8),
    animDt: 0,
    choice: { clip: SOLDIER_CLIPS.idle, timeScale: 1, loop: true, holdAt: -1, aim: 0, sit: false, skydive: false, parachute: false }
  };
  const reloadSample = createReloadSample();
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
      st.animStride === 1 &&
      st.sitBlend < 0.01 &&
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

  function playOneShot(clipName, seconds) {
    const action = actions.get(clipName);
    if (!action) return;
    if (st.oneShot && st.oneShot !== action) st.oneShot.fadeOut(0.08);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = false;
    action.setEffectiveWeight(1.6); // domina sobre la locomoción mientras dura el golpe
    action.timeScale = action.getClip().duration / seconds;
    action.fadeIn(0.06).play();
    st.oneShot = action;
    st.oneShotLeft = seconds;
  }

  // Pose procedural sobre la animación: sentarse, apuntar con el arma al hombro y mano izquierda en el guardamanos
  function applyProceduralPose(dt) {
    const k = Math.min(1, dt * 10);
    st.clock += dt;
    st.aimBlend += (st.choice.aim - st.aimBlend) * k;
    st.sitBlend += ((st.choice.sit ? 1 : 0) - st.sitBlend) * k;
    st.flyBlend += ((st.choice.skydive ? 1 : 0) - st.flyBlend) * Math.min(1, dt * 4);
    st.chuteBlend += ((st.choice.parachute ? 1 : 0) - st.chuteBlend) * Math.min(1, dt * 4);
    applyFlight(dt);
    root.updateWorldMatrix(true, false);
    flight.updateWorldMatrix(false, false);
    _lateral.set(1, 0, 0).applyQuaternion(flight.getWorldQuaternion(_qa));

    // 1) Sentado en la bodega: muslos hacia delante y pantorrillas verticales, cadera a la altura del banco
    body.position.y = bodyBaseY - SIT_DROP_M * st.sitBlend;
    if (st.sitBlend > 0.01) {
      for (const side of LEG_SIDES) {
        rotateBoneWorld(bones.get(side.upLeg), _lateral, -SIT_HIP_RAD * st.sitBlend);
        rotateBoneWorld(bones.get(side.leg), _lateral, SIT_KNEE_RAD * st.sitBlend);
      }
    }

    // 1b) Caída libre: piernas algo flexionadas hacia atrás, cabeza levantada y brazos abiertos en "W"
    if (st.flyBlend > 0.01) {
      const flutter = Math.sin(st.clock * 7.3) * 0.05;
      for (const side of LEG_SIDES) {
        rotateBoneWorld(bones.get(side.upLeg), _lateral, (0.32 + flutter) * st.flyBlend);
        rotateBoneWorld(bones.get(side.leg), _lateral, 0.95 * st.flyBlend);
      }
      rotateBoneWorld(bones.get('neck'), _lateral, -0.75 * st.flyBlend);
      placeHandsRelativeToNeck(SKYDIVE_HAND, st.flyBlend, flutter);
    }
    // 1c) Paracaídas: manos arriba sujetando las bandas, piernas colgando relajadas
    if (st.chuteBlend > 0.01) {
      for (const side of LEG_SIDES) {
        rotateBoneWorld(bones.get(side.upLeg), _lateral, -0.22 * st.chuteBlend);
        rotateBoneWorld(bones.get(side.leg), _lateral, 0.3 * st.chuteBlend);
      }
      placeHandsRelativeToNeck(CHUTE_HAND, st.chuteBlend, 0);
    }
    // 1d) Pies apoyados en escalones, rampas y laderas
    applyFootIK(dt);

    // 2) Brazos en guardia de apuntado (pose del clip de rifle) e inclinación del tronco con la cámara
    if (st.aimBlend > 0.01) {
      for (const [boneName, q] of tpl.aimPose) {
        const bone = bones.get(boneName);
        if (bone) bone.quaternion.slerp(q, st.aimBlend * 0.85);
      }
    }
    if (Math.abs(st.pitch) > 1e-3) {
      rotateBoneWorld(bones.get('Spine01'), _lateral, -st.pitch * 0.4 * Math.max(0.35, st.aimBlend));
    }

    const weapon = weapons[st.activeWeapon];
    const armed = st.aimBlend > 0.01 && st.activeWeapon !== 'fists';
    if (armed) {
      // 3) Mano derecha al hombro (armas largas) o con los brazos extendidos (pistolas), girando con el pitch
      const hold = HANDGUN_IDS.has(st.activeWeapon) ? HANDGUN_HOLD : RIFLE_HOLD;
      const p = st.pitch;
      const neck = bones.get('neck');
      if (neck) root.worldToLocal(neck.getWorldPosition(_neckLocal));
      else _neckLocal.set(0, 1.5, 0);
      // Giro del punto de agarre alrededor del cuello con el pitch (mirar arriba sube el arma)
      _target.set(
        _neckLocal.x + hold.x,
        _neckLocal.y + hold.y * Math.cos(p) + hold.z * Math.sin(p),
        _neckLocal.z - hold.y * Math.sin(p) + hold.z * Math.cos(p)
      );
      root.localToWorld(_target);
      solveTwoBoneIK(bones.get('RightArm'), bones.get('RightForeArm'), rightHand, _target, st.aimBlend);
    }

    // 4) Cañón (+Z del arma) hacia el frente del avatar con la inclinación de la cámara; sin apuntar, el arma
    //    sigue a la mano con el montaje calibrado
    if (rightHand && st.aimBlend > 0.01) {
      rightHand.getWorldQuaternion(_qb).invert();
      root.getWorldQuaternion(_qa);
      _qPitch.setFromAxisAngle(_xAxis, -st.pitch);
      _qa.multiply(_qPitch);
      _qb.multiply(_qa);
      weaponMount.quaternion.copy(tpl.mountQuat).slerp(_qb, Math.min(1, st.aimBlend));
    } else {
      weaponMount.quaternion.copy(tpl.mountQuat);
    }

    // 4b) Recarga: el arma se inclina y la mano izquierda va al cargador, lo cambia y acciona el cerrojo
    const fg = weapon?.userData?.forendGripPos;
    const reloading = armed && fg && st.reloadP >= 0;
    if (reloading) {
      sampleReloadMotion(st.activeWeapon, st.reloadP, fg, weapon.userData.muzzleTip?.position, reloadSample);
      _qPitch.setFromEuler(_euler.set(reloadSample.tiltX, 0, reloadSample.tiltZ));
      weaponMount.quaternion.multiply(_qPitch);
    }

    // 5) Mano izquierda en el guardamanos (o sujetando la empuñadura en pistolas)
    if (armed && fg && leftHand) {
      weapon.updateWorldMatrix(true, false);
      _target.copy(reloading ? reloadSample.hand : fg);
      weapon.localToWorld(_target);
      solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), leftHand, _target, st.aimBlend);
    }
  }

  // Manos a puntos simétricos respecto al cuello, en ejes del cuerpo (siguen la inclinación del planeo)
  function placeHandsRelativeToNeck(hand, blend, flutter) {
    const neck = bones.get('neck');
    if (!neck) return;
    flight.worldToLocal(neck.getWorldPosition(_neckLocal));
    for (const sign of [1, -1]) {
      _target.set(_neckLocal.x + sign * hand.x, _neckLocal.y + hand.y + flutter * sign, _neckLocal.z + hand.z);
      flight.localToWorld(_target);
      const L = sign > 0;
      solveTwoBoneIK(bones.get(L ? 'LeftArm' : 'RightArm'), bones.get(L ? 'LeftForeArm' : 'RightForeArm'), L ? leftHand : rightHand, _target, blend);
    }
  }

  // Planeo: cuerpo horizontal según la velocidad, alabeo en los giros y cuerpo que sigue a la cámara con retraso
  function applyFlight(dt) {
    const yaw = root.rotation.y;
    if (st.lastYaw !== null) {
      let d = yaw - st.lastYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      st.yawLag -= d; // el cuerpo no gira de golpe: conserva su rumbo y lo recupera poco a poco
    }
    st.lastYaw = yaw;
    const airborne = Math.max(st.flyBlend, st.chuteBlend);
    st.yawLag *= airborne > 0.02 ? Math.exp(-AIR_YAW_FOLLOW * dt) : 0;
    st.yawLag = Math.max(-1.4, Math.min(1.4, st.yawLag));

    // Velocidad horizontal en ejes del avatar (para inclinarse hacia donde avanza y alabear de lado)
    const x = root.position.x;
    const z = root.position.z;
    if (st.lastX !== null && dt > 0) {
      const vx = (x - st.lastX) / dt;
      const vz = (z - st.lastZ) / dt;
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      const fwd = vx * s + vz * c;
      const side = vx * c - vz * s;
      st.velFwd += (fwd - st.velFwd) * Math.min(1, dt * 3);
      st.velSide += (side - st.velSide) * Math.min(1, dt * 3);
    }
    st.lastX = x;
    st.lastZ = z;

    const fly = st.flyBlend;
    const chute = st.chuteBlend;
    const swing = Math.sin(st.clock * 1.4) * 0.05;
    const forwardLean = Math.max(-0.25, Math.min(0.35, st.velFwd * 0.02));
    flight.rotation.x = fly * (SKYDIVE_TILT + forwardLean) + chute * (0.06 + swing * 0.5);
    flight.rotation.z = -Math.max(-0.6, Math.min(0.6, st.velSide * 0.05)) * (fly + chute * 0.6) + chute * swing;
    flight.rotation.y = st.yawLag * airborne;
  }

  const tmpWorldVec = new THREE.Vector3();
  const muzzleWorldOut = new THREE.Vector3();

  return {
    root,
    parachute,
    weapons,
    isSoldier: true,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      root.traverse((child) => {
        if (child.isSprite && child.material?.map) {
          child.material.map.dispose();
          child.material.dispose();
          return;
        }
        if (child.geometry && !isSharedCocoraResource(child.geometry) && !deps.isSharedWeaponGeometry?.(child.geometry)) {
          child.geometry.dispose();
        }
      });
      for (const m of mats) m.dispose();
    },
    setOpacity(alpha = 1.0, hideWeapon = false) {
      applyAvatarOpacity(st, mats, weaponMount, healProp.visible, alpha, hideWeapon);
    },
    setWeapon(weaponId) {
      st.activeWeapon = applyActiveWeaponVisibility(weapons, weaponKeys, st.activeWeapon, weaponId);
    },
    /** Cambia la apariencia de las armas (solo reconstruye las ranuras que cambiaron). */
    setWeaponSkins(skins) {
      if (!skins) return;
      const fresh = deps.createWeapons(skins);
      for (const k of weaponKeys) {
        if (currentSkins[k] === skins[k] && weapons[k]) {
          deps.disposeWeapon?.(fresh[k]);
          continue;
        }
        if (weapons[k]) deps.disposeWeapon?.(weapons[k]);
        weapons[k] = fresh[k];
        weapons[k].visible = k === st.activeWeapon;
        weaponMount.add(weapons[k]);
      }
      currentSkins = { ...skins };
    },
    setHealth(hp, maxHp = 100) {
      overheadPlate?.userData.renderPlate(hp, maxHp);
    },
    triggerDamageFlash() {
      st.damageFlash = 0.14;
    },
    triggerFireEffect() {
      if (st.activeWeapon === 'fists') {
        // Golpe/tajo cuerpo a cuerpo alternando brazos
        st.punchFlip = !st.punchFlip;
        playOneShot(st.punchFlip ? SOLDIER_CLIPS.punchRight : SOLDIER_CLIPS.punchLeft, 0.42);
      }
    },
    /** Gesto de lanzar una granada (brazo derecho por encima del hombro). */
    triggerThrow() {
      playOneShot(SOLDIER_CLIPS.punchRight, 0.5);
    },
    /** Cada cuántas llamadas a animate() se recalcula el esqueleto (1 = siempre; ver animLod.js). */
    setAnimationStride(stride) {
      st.animStride = Math.max(1, stride | 0);
    },
    /** Estado de los pies en el terreno (depuración): peso, descenso de cadera y desfase de cada pie. */
    footIK: footSt,
    /** Grafo de animación (depuración y pruebas): nodo actual, estados y máquina de Animouse. */
    animGraph: graph,
    getMuzzleWorldPosition(fallbackOut, targetOut = muzzleWorldOut) {
      return readMuzzleWorldPosition(root, weapons, st.activeWeapon, tmpWorldVec, targetOut, fallbackOut);
    },
    /** Misma firma que el animador procedural anterior (ver ./animation.js). */
    animate(walkPhase, state, equipped, pitch = 0, moveMode = MOVE_MODE.IDLE, dt = 0.016, isSliding = false, isCrouching = false, isHealing = false, horizSpeed = null, reloadProgress = -1) {
      st.reloadP = reloadProgress;
      parachute.visible = state === PLAYER_STATE.PARACHUTING;
      const healing = Boolean(isHealing && state === PLAYER_STATE.GROUND && !isSliding);
      healProp.visible = healing;
      weaponMount.visible = !healing && !st.hideWeaponInAds && st.lastAlpha > 0.25;
      st.pitch = pitch || 0;

      pickSoldierClip(st.choice, state, moveMode, { isSliding, isCrouching, horizSpeed, armed: equipped && equipped !== 'fists' });
      graph.apply(st.choice);

      st.animDt += dt;
      if (++st.animTick >= st.animStride) {
        const stepDt = st.animDt;
        st.animTick = 0;
        st.animDt = 0;
        if (st.oneShot) {
          st.oneShotLeft -= stepDt;
          if (st.oneShotLeft <= 0) {
            st.oneShot.fadeOut(0.12);
            st.oneShot = null;
          }
        }
        graph.update(stepDt);
        applyProceduralPose(stepDt);
      }

      if (st.damageFlash > 0) {
        st.damageFlash -= dt;
        const k = Math.max(0, st.damageFlash / 0.14);
        for (const m of mats) m.emissive.setRGB(0.9 * k, 0.1 * k, 0.08 * k);
      }
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Brazos de primera persona sacados del PROPIO soldado: mismos guantes y mangas de camuflado que ven los demás.
// De la malla con piel se conservan solo los triángulos que mueven los huesos de brazo, antebrazo y mano (el resto
// del cuerpo no se dibuja) y las manos se colocan sobre el arma con IK cada fotograma.
// ---------------------------------------------------------------------------------------------------------------
const FP_ARM_BONES = new Set(['LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand']);
const _armsGeoCache = new Map();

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
  armsGeo.setIndex(out);
  armsGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  _armsGeoCache.set(key, armsGeo);
  return armsGeo;
}

/**
 * Brazos del soldado para la escena de primera persona. Devuelve null si el modelo no cargó.
 * El grupo `root` se cuelga de la cámara del viewmodel: el cuello queda justo detrás y debajo de la cámara.
 */
const FP_ARMS_SCALE = 1.3;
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
  return {
    root,
    bones,
    leftHand: bones.get('LeftHand'),
    rightHand: bones.get('RightHand'),
    resetPose() {
      for (const [b, q] of base) b.quaternion.copy(q);
    },
    /**
     * Orienta las manos como en la pose de apuntado respecto al arma (palmas en empuñadura y guardamanos).
     * @param {THREE.Quaternion} weaponWorldQuat
     * @param {boolean} [leftToo]
     */
    alignHands(weaponWorldQuat, leftToo = true) {
      for (const [hand, rel] of [[bones.get('RightHand'), tpl.rightHandRel], [leftToo ? bones.get('LeftHand') : null, tpl.leftHandRel]]) {
        if (!hand || !rel || !hand.parent) continue;
        hand.parent.getWorldQuaternion(_qa).invert();
        _qb.copy(weaponWorldQuat).multiply(rel);
        hand.quaternion.copy(_qa.multiply(_qb));
      }
    },
    setTint(hex) {
      const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(hex), 0.22);
      for (const m of mats) m.color.copy(tint);
    }
  };
}
