// client/js/player/soldierAvatar.js
// Avatar de soldado con esqueleto (modelo Meshy del repo CocoraStrike, 24 huesos) que sustituye al antiguo avatar
// de piezas geométricas. Mantiene EXACTAMENTE la API pública que usan el jugador local, la red y los bots:
//   root, parachute, weapons, animate(...), setWeapon, setOpacity, setHealth, triggerDamageFlash,
//   triggerFireEffect, getMuzzleWorldPosition, dispose.
// La animación usa THREE.AnimationMixer con fundidos entre clips (idle, caminar, correr, agachado, salto, nado,
// deslizar, muerte y golpes) y una pose de apuntado en la parte superior cuando lleva un arma de fuego.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PLAYER_STATE, MOVE_MODE } from '/shared/mapData.js';
import { loadCocoraGltf, isSharedCocoraResource, createCocoraModel } from '../world/cocoraAssets.js';
import { prepareAvatarMaterialsForFade, applyAvatarOpacity, applyActiveWeaponVisibility, readMuzzleWorldPosition } from './avatarPerf.js';
import { pickSoldierClip, SOLDIER_CLIPS } from './soldierClips.js';
import { solveTwoBoneIK, rotateBoneWorld } from './boneIK.js';

const SOLDIER_HEIGHT_M = 1.78;
/** Giro del modelo para que mire a +Z (frente del avatar en el juego). */
const SOLDIER_YAW = 0;
const FADE_S = 0.18;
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
/** Huesos que toma la pose de apuntado (sin columna ni cabeza: el clip original gira el torso). */
const AIM_BONES = ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'];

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
  for (const [b, q] of saved) b.quaternion.copy(q); // la plantilla vuelve a su pose de reposo antes de clonarse
  scene.updateMatrixWorld(true);
  return { mountQuat, mountPos };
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
export function createSoldierAvatar(name, colorIdx, isLocal, deps) {
  const tpl = _template;
  const accentHex = deps.colors[colorIdx % deps.colors.length];
  const root = new THREE.Group();
  root.name = `avatar_${name}`;

  const body = cloneSkinned(tpl.scene);
  body.scale.setScalar(tpl.scale);
  body.position.y = tpl.offsetY;
  root.add(body);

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
  const weapons = deps.createWeapons();
  const weaponKeys = Object.keys(weapons);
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
  const st = {
    current: null,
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
    choice: { clip: SOLDIER_CLIPS.idle, timeScale: 1, loop: true, holdAt: -1, aim: 0, sit: false }
  };

  function play(choice) {
    const action = actions.get(choice.clip);
    if (!action) return;
    action.setLoop(choice.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = !choice.loop;
    if (choice.holdAt >= 0) {
      action.time = Math.min(choice.holdAt, action.getClip().duration);
      action.timeScale = 0;
    } else {
      action.timeScale = choice.timeScale;
    }
    if (st.current === action) return;
    action.enabled = true;
    action.setEffectiveWeight(1);
    if (!choice.loop || choice.holdAt >= 0) action.reset();
    if (choice.holdAt >= 0) action.time = Math.min(choice.holdAt, action.getClip().duration);
    action.play();
    if (st.current) st.current.crossFadeTo(action, FADE_S, false);
    st.current = action;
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
    st.aimBlend += (st.choice.aim - st.aimBlend) * k;
    st.sitBlend += ((st.choice.sit ? 1 : 0) - st.sitBlend) * k;
    root.updateWorldMatrix(true, false);
    _lateral.set(1, 0, 0).applyQuaternion(root.getWorldQuaternion(_qa));

    // 1) Sentado en la bodega: muslos hacia delante y pantorrillas verticales, cadera a la altura del banco
    body.position.y = tpl.offsetY - SIT_DROP_M * st.sitBlend;
    if (st.sitBlend > 0.01) {
      for (const side of LEG_SIDES) {
        rotateBoneWorld(bones.get(side.upLeg), _lateral, -SIT_HIP_RAD * st.sitBlend);
        rotateBoneWorld(bones.get(side.leg), _lateral, SIT_KNEE_RAD * st.sitBlend);
      }
    }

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

    // 5) Mano izquierda en el guardamanos (o sujetando la empuñadura en pistolas)
    const fg = weapon?.userData?.forendGripPos;
    if (armed && fg && leftHand) {
      weapon.updateWorldMatrix(true, false);
      _target.copy(fg);
      weapon.localToWorld(_target);
      solveTwoBoneIK(bones.get('LeftArm'), bones.get('LeftForeArm'), leftHand, _target, st.aimBlend);
    }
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
    getMuzzleWorldPosition(fallbackOut, targetOut = muzzleWorldOut) {
      return readMuzzleWorldPosition(root, weapons, st.activeWeapon, tmpWorldVec, targetOut, fallbackOut);
    },
    /** Misma firma que el animador procedural anterior (ver ./animation.js). */
    animate(walkPhase, state, equipped, pitch = 0, moveMode = MOVE_MODE.IDLE, dt = 0.016, isSliding = false, isCrouching = false, isHealing = false, horizSpeed = null) {
      parachute.visible = state === PLAYER_STATE.PARACHUTING;
      const healing = Boolean(isHealing && state === PLAYER_STATE.GROUND && !isSliding);
      healProp.visible = healing;
      weaponMount.visible = !healing && !st.hideWeaponInAds && st.lastAlpha > 0.25;
      st.pitch = pitch || 0;

      pickSoldierClip(st.choice, state, moveMode, { isSliding, isCrouching, horizSpeed, armed: equipped && equipped !== 'fists' });
      play(st.choice);

      if (st.oneShot) {
        st.oneShotLeft -= dt;
        if (st.oneShotLeft <= 0) {
          st.oneShot.fadeOut(0.12);
          st.oneShot = null;
        }
      }
      mixer.update(dt);
      applyProceduralPose(dt);

      if (st.damageFlash > 0) {
        st.damageFlash -= dt;
        const k = Math.max(0, st.damageFlash / 0.14);
        for (const m of mats) m.emissive.setRGB(0.9 * k, 0.1 * k, 0.08 * k);
      }
    }
  };
}
