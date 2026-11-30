// client/js/player/animation.js
// Animación procedural por fotograma del avatar (local y remotos): mezcla de poses (caminar, correr, agacharse,
// deslizarse, nadar, curarse, caída libre, paracaídas), respiración, retroceso, aterrizaje, flash de daño e IK de
// brazos hacia el arma. Opera sobre las piezas del rig creadas en ./avatar.js sin asignar memoria por fotograma.

import * as THREE from 'three';
import { solveArmIK } from '/Modelos%203D/cocoraModels.js';
import {
  ANIMATION_FEEL_CONFIG,
  stepPoseWeights,
  damp,
  MOVE_MODE,
  PLAYER_STATE
} from '/shared/mapData.js';

// Vectores temporales reutilizables para la IK de brazos (CERO asignaciones por fotograma)
const _ikTargetWorld = new THREE.Vector3();
const _ikTargetTorso = new THREE.Vector3();
const _ikPoleL = new THREE.Vector3();
const _ikPoleR = new THREE.Vector3();

const clampVal = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Ángulos maestros del sistema aerodinámico de caída (en radianes, 0 = vertical colgado del arnés)
export const AERO_FALL_POSE = Object.freeze({
  glideBodyPitch: 1.48,  // ~85° horizontal belly-to-earth con pecho firme contra el viento
  diveBodyPitch: 2.74,   // ~157° picada vertical head-first apuntando en dirección a la caída
  brakeFlareLift: 0.20,  // elevación adicional del pecho al frenar descenso / mirar arriba
  maxBankRoll: 0.52,     // alabeo lateral máximo (A/D + viraje) en planeo
  diveBankRoll: 0.36     // alabeo lateral acotado en picada de alta velocidad
});

/**
 * Estado mutable reutilizable del controlador aerodinámico de caída (cero asignaciones en bucle).
 */
export function createAerodynamicFallState() {
  return {
    skydiveWeight: 0,
    chuteWeight: 0,
    diveBlend: 0,       // 0 = planeo horizontal estable, 1 = caída en picada head-first
    bodyPitch: 0,       // inclinación global acumulada (interpola suave al abrir paracaídas)
    bankRoll: 0,        // alabeo lateral suavizado (-izq / +der)
    asymArm: 0,         // ajuste asimétrico de brazos al alabear (-1..+1)
    headLookUp: 0,      // elevación natural y limitada de cuello/cabeza mirando al horizonte
    canopyInflate: 1,   // apertura progresiva del velamen (0.28 -> 1)
    harnessSwing: 0,    // péndulo amortiguado al frenar de caída libre/picada al arnés
    harnessSwingVel: 0,
    windPhase: 0,
    wasSkydiving: false
  };
}

/**
 * Avanza un fotograma el sistema aerodinámico de 2 poses (planeo belly-to-earth <-> picada head-first)
 * y su transición continua hacia la postura vertical colgada del paracaídas.
 * @param {ReturnType<typeof createAerodynamicFallState>} aero
 * @param {{ state: string, pitch?: number, vy?: number, moveFwd?: number, moveSide?: number, yawRate?: number }} input
 * @param {number} dt
 */
export function stepAerodynamicFallPose(aero, input, dt) {
  const safeDt = Math.min(0.1, Math.max(0, dt));
  const isSkydive = input.state === PLAYER_STATE.SKYDIVING;
  const isChute = input.state === PLAYER_STATE.PARACHUTING;
  const pitch = clampVal(input.pitch || 0, -1.42, 1.30);
  const descentSpeed = Math.max(0, -(input.vy || 0));
  const moveFwd = clampVal(input.moveFwd || 0, -1, 1);
  const moveSide = clampVal(input.moveSide || 0, -1, 1);
  const yawRate = clampVal(input.yawRate || 0, -8, 8);

  // Detectar apertura del paracaídas para inyectar péndulo natural de desaceleración en el arnés
  if (isChute && aero.wasSkydiving) {
    aero.canopyInflate = 0.28;
    aero.harnessSwingVel = clampVal(aero.bodyPitch * 1.35, 0.6, 3.6);
  }
  aero.wasSkydiving = isSkydive;

  aero.skydiveWeight = damp(aero.skydiveWeight, isSkydive ? 1 : 0, isChute ? 6.5 : 8.5, safeDt);
  aero.chuteWeight = damp(aero.chuteWeight, isChute ? 1 : 0, 6.5, safeDt);
  aero.canopyInflate = isChute ? damp(aero.canopyInflate, 1, 9.0, safeDt) : 1;

  // Resorte amortiguado de recepción del arnés al abrir el paracaídas desde planeo o desde picada vertical
  if (isChute || Math.abs(aero.harnessSwing) > 1e-4 || Math.abs(aero.harnessSwingVel) > 1e-4) {
    const springK = 26.0;
    const dampC = 7.2;
    const acc = -springK * aero.harnessSwing - dampC * aero.harnessSwingVel;
    aero.harnessSwingVel += acc * safeDt;
    aero.harnessSwing = clampVal(aero.harnessSwing + aero.harnessSwingVel * safeDt, -0.35, 0.48);
    if (!isChute && !isSkydive) {
      aero.harnessSwing = damp(aero.harnessSwing, 0, 12, safeDt);
      aero.harnessSwingVel *= Math.exp(-12 * safeDt);
    }
  }

  // Factor continuo 0..1 entre Pose 1 (planeo belly-to-earth) y Pose 2 (picada head-first):
  // responde a impulsar hacia adelante/abajo (W + pitch negativo) y a la velocidad vertical real de caída.
  let targetDive = 0;
  if (isSkydive) {
    if (moveFwd < -0.15) {
      // Frenar con S mantiene postura horizontal firme de máxima resistencia al aire
      targetDive = 0;
    } else {
      const pitchFactor = clampVal((-pitch - 0.16) / 0.78, 0, 1);
      const speedFactor = descentSpeed > 0.5 ? clampVal((descentSpeed - 16.0) / 3.4, 0, 1) : 0;
      const fwdDrive = moveFwd > 0.1 ? moveFwd * clampVal((-pitch + 0.30) / 0.55, 0.35, 1) : 0;
      const lookUpBrake = pitch > 0.05 ? pitch * 0.75 : 0;
      targetDive = clampVal(
        Math.max(pitchFactor * 0.88 + speedFactor * 0.25, fwdDrive * 0.68 + pitchFactor * 0.52 + speedFactor * 0.22) - lookUpBrake,
        0,
        1
      );
    }
  } else if (!isChute) {
    targetDive = 0;
  } else {
    // Al abrir el paracaídas deshace suavemente la postura de picada hacia la postura colgada
    targetDive = 0;
  }
  aero.diveBlend = damp(aero.diveBlend, targetDive, isSkydive ? 7.2 : 5.8, safeDt);

  // Micro-oscilación tensa de resistencia al viento (frecuencia más viva en picada, amplitud siempre contenida)
  const windFreq = 10.5 + aero.diveBlend * 4.5;
  aero.windPhase += safeDt * windFreq;

  // Inclinación maestra del cuerpo: interpola sin cortes entre planeo (1.48), picada (2.74) y arnés vertical (~0.06)
  const brakeLift = isSkydive
    ? (moveFwd < -0.1 ? -moveFwd * AERO_FALL_POSE.brakeFlareLift : 0) + clampVal(pitch * 0.22, 0, AERO_FALL_POSE.brakeFlareLift)
    : 0;
  const targetSkydivePitch =
    AERO_FALL_POSE.glideBodyPitch +
    (AERO_FALL_POSE.diveBodyPitch - AERO_FALL_POSE.glideBodyPitch) * aero.diveBlend -
    brakeLift * (1 - aero.diveBlend);
  const chuteSway = Math.sin(aero.windPhase * 0.14) * 0.035;
  const targetChutePitch = 0.06 + aero.harnessSwing + moveFwd * 0.12 + clampVal(-pitch * 0.10, -0.10, 0.14) + chuteSway;

  const targetBodyPitch = isSkydive
    ? targetSkydivePitch
    : isChute
    ? targetChutePitch
    : 0;
  const pitchLambda = isSkydive ? 8.5 : isChute ? 5.8 : 11.0;
  aero.bodyPitch = damp(aero.bodyPitch, targetBodyPitch, pitchLambda, safeDt);

  // Alabeo lateral (roll) y asimetría de brazos con A/D y velocidad de giro horizontal
  const maxRoll = AERO_FALL_POSE.maxBankRoll + (AERO_FALL_POSE.diveBankRoll - AERO_FALL_POSE.maxBankRoll) * aero.diveBlend;
  const rawSteer = clampVal(moveSide * 0.82 - yawRate * 0.16, -1, 1);
  const targetRoll = isSkydive
    ? rawSteer * maxRoll
    : isChute
    ? clampVal(moveSide * 0.26 - yawRate * 0.08, -0.32, 0.32) + chuteSway * 0.8
    : 0;
  aero.bankRoll = damp(aero.bankRoll, targetRoll, 8.5, safeDt);
  aero.asymArm = damp(aero.asymArm, (isSkydive || isChute) ? clampVal(moveSide * 0.9 - yawRate * 0.12, -1, 1) : 0, 9.0, safeDt);

  // Mirar hacia arriba/horizonte mientras planea (acotado estrictamente para nunca quebrar la malla del cuello)
  const targetHeadUp = isSkydive
    ? (1 - aero.diveBlend) * clampVal(0.78 + pitch * 0.28, 0.42, 0.96) + aero.diveBlend * 0.18
    : 0;
  aero.headLookUp = damp(aero.headLookUp, targetHeadUp, 9.5, safeDt);

  return aero;
}

/**
 * Crea la función de animación de un avatar. Recibe las piezas del rig y el estado mutable `st` del avatar.
 * @param {object} rig piezas del rig y estado (ver createVoxelAvatar)
 * @returns {Function} animate(walkPhase, state, equipped, pitch, moveMode, dt, isSliding, isCrouching, isHealing, horizSpeed)
 */
export function createAvatarAnimator(rig) {
  const {
    pelvisGroup,
    torsoGroup,
    chestGroup,
    ruanaGroup,
    ruanaFrontPivot,
    ruanaBackPivot,
    backpackGroup,
    neckGroup,
    headPivot,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponMount,
    healProp,
    hitFlashMats,
    weapons,
    parachute,
    st
  } = rig;

  return function animate(
    walkPhase,
    state,
    equipped,
    pitch = 0,
    moveMode = MOVE_MODE.IDLE,
    dt = 0.016,
    isSliding = false,
    isCrouching = false,
    isHealing = false,
    horizSpeed = null,
    reloadProgress = -1,
    airControl = null
  ) {
    void reloadProgress;
    st.aero ??= createAerodynamicFallState();
    st.breathClock += dt * 2.3;
    st.recoilAmount = damp(st.recoilAmount, 0, 16, dt);
    parachute.visible = state === PLAYER_STATE.PARACHUTING;
    const activeHeal = Boolean(isHealing && state === PLAYER_STATE.GROUND && !isSliding);
    healProp.visible = activeHeal;
    weaponMount.visible = !activeHeal && !st.hideWeaponInAds && st.lastAlpha > 0.25;

    if (st.damageFlashTimer > 0) {
      st.damageFlashTimer -= dt;
      const activeHex = st.damageFlashTimer > 0 ? 0xdc2626 : 0x000000;
      for (let i = 0; i < hitFlashMats.length; i++) {
        hitFlashMats[i].emissive.setHex(activeHex);
      }
    }

    const activeW = weapons[equipped] || weapons.fists;
    const flash = activeW?.userData?.muzzleFlash;
    if (st.flashTimer > 0) {
      st.flashTimer -= dt;
      if (flash) {
        flash.visible = true;
        flash.rotation.z = Math.random() * Math.PI;
      }
    } else if (flash) {
      flash.visible = false;
    }
    const slideGrp = activeW?.userData?.slideGroup;
    if (slideGrp && !activeW.userData.isRevolver) {
      slideGrp.position.z = -st.recoilAmount * 0.042;
    }

    const speed = 13;

    // Nado ("swimming" / swim / swim_fast / swim_idle): crol fluido con brazadas alternas, pataleo con tobillo
    // extendido y flotabilidad horizontal; o pataleo vertical suave al mantenerse en el sitio. El arma va guardada.
    const isSwimPose =
      state === PLAYER_STATE.SWIMMING ||
      moveMode === MOVE_MODE.SWIMMING ||
      moveMode === MOVE_MODE.SWIM ||
      moveMode === MOVE_MODE.SWIM_FAST ||
      moveMode === MOVE_MODE.SWIM_IDLE;

    if (isSwimPose) {
      weaponMount.visible = false;
      const moving = moveMode !== MOVE_MODE.SWIM_IDLE;
      const stroke = walkPhase;
      pelvisGroup.position.y = damp(pelvisGroup.position.y, moving ? 1.02 : 0.90, 8, dt);
      pelvisGroup.rotation.set(
        damp(pelvisGroup.rotation.x, moving ? 1.08 : 0.14, 7, dt),
        damp(pelvisGroup.rotation.y || 0, moving ? Math.sin(stroke) * 0.08 : 0, 8, dt),
        damp(pelvisGroup.rotation.z || 0, moving ? Math.cos(stroke) * 0.06 : 0, 8, dt)
      );
      torsoGroup.rotation.set(
        damp(torsoGroup.rotation.x, moving ? 0.10 : 0.04, 8, dt),
        damp(torsoGroup.rotation.y, moving ? Math.sin(stroke) * 0.24 : 0, 8, dt),
        damp(torsoGroup.rotation.z, 0, 8, dt)
      );
      if (ruanaFrontPivot) ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, moving ? 0.16 : 0.06, 8, dt);
      if (ruanaBackPivot) ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, moving ? -0.38 : -0.14, 8, dt);
      if (neckGroup) neckGroup.rotation.set(damp(neckGroup.rotation.x, moving ? -0.32 : -0.05, 8, dt), 0, 0);

      if (moving) {
        rightArm.shoulder.rotation.set(-1.55 + Math.sin(stroke) * 1.55, 0, -0.18);
        leftArm.shoulder.rotation.set(-1.55 - Math.sin(stroke) * 1.55, 0, 0.18);
        rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.25 - Math.max(0, Math.cos(stroke)) * 0.72, 14, dt), 0, 0);
        leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, -0.25 - Math.max(0, -Math.cos(stroke)) * 0.72, 14, dt), 0, 0);
        const kick = Math.sin(stroke * 3) * 0.34;
        leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, kick, 18, dt), 0, 0.04);
        rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, -kick, 18, dt), 0, -0.04);
        leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, 0.22 + Math.max(0, kick), 18, dt);
        rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, 0.22 + Math.max(0, -kick), 18, dt);
        if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, 0.42, 14, dt);
        if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, 0.42, 14, dt);
        headPivot.rotation.set(damp(headPivot.rotation.x, -0.68, 10, dt), Math.sin(stroke) * 0.14, 0);
      } else {
        const tread = Math.sin(st.breathClock * 2.6);
        rightArm.shoulder.rotation.set(-0.55 + tread * 0.22, 0, -0.75 - tread * 0.28);
        leftArm.shoulder.rotation.set(-0.55 - tread * 0.22, 0, 0.75 + tread * 0.28);
        rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.52, 10, dt), 0, 0);
        leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, -0.52, 10, dt), 0, 0);
        leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, -0.35 + tread * 0.35, 10, dt), 0, 0.06);
        rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, -0.35 - tread * 0.35, 10, dt), 0, -0.06);
        leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, 0.78, 10, dt);
        rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, 0.78, 10, dt);
        if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, 0.24 - tread * 0.18, 10, dt);
        if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, 0.24 + tread * 0.18, 10, dt);
        headPivot.rotation.set(damp(headPivot.rotation.x, -pitch * 0.5, 10, dt), 0, 0);
      }
      return;
    }

    if (state === PLAYER_STATE.PLANE) {
      if (moveMode === MOVE_MODE.STAND) {
        // 1. Levantarse suavemente desde el banco lateral de la bodega (~0.35s)
        const u = Math.max(0, Math.min(1, walkPhase / 1.6));
        pelvisGroup.position.y = damp(pelvisGroup.position.y, 0.50 + u * 0.46, 14, dt);
        pelvisGroup.rotation.set(damp(pelvisGroup.rotation.x, 0.14 * (1 - u), 14, dt), 0, 0);
        torsoGroup.rotation.set(damp(torsoGroup.rotation.x, 0.28 - u * 0.18, 14, dt), 0, 0);
        if (ruanaFrontPivot) ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, 0.26 - u * 0.18, 14, dt);
        if (ruanaBackPivot) ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, -0.06, 14, dt);
        if (neckGroup) neckGroup.rotation.set(0, 0, 0);

        const hipTarget = -1.48 + u * 1.38;
        const kneeTarget = 1.52 - u * 1.38;
        leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, hipTarget, 14, dt), 0, 0.05);
        leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, kneeTarget, 14, dt);
        rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, hipTarget + 0.08 * u, 14, dt), 0, -0.05);
        rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, kneeTarget, 14, dt);
        if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, -0.10 * u, 14, dt);
        if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, -0.10 * u, 14, dt);

        leftArm.shoulder.rotation.set(damp(leftArm.shoulder.rotation.x, -0.45 + u * 0.15, 14, dt), 0, 0.10);
        leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, -0.85 + u * 0.30, 14, dt), 0, 0);
        rightArm.shoulder.rotation.set(damp(rightArm.shoulder.rotation.x, -0.45 + u * 0.15, 14, dt), 0, -0.10);
        rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.85 + u * 0.30, 14, dt), 0, 0);
        headPivot.rotation.set(damp(headPivot.rotation.x, 0.05 * (1 - u), 14, dt), 0, 0);
        return;
      }

      if (moveMode === MOVE_MODE.WALK_CABIN) {
        // 2. Avanzar por el pasillo central antideslizante hacia el borde de la rampa trasera abierta
        const sPhi = Math.sin(walkPhase);
        const cPhi = Math.cos(walkPhase);
        const thL = -0.52 * sPhi;
        const thR = 0.52 * sPhi;
        const kneeL = 0.12 + 0.92 * Math.pow(Math.max(0, cPhi), 1.4);
        const kneeR = 0.12 + 0.92 * Math.pow(Math.max(0, -cPhi), 1.4);

        pelvisGroup.position.y = damp(pelvisGroup.position.y, 0.95 - 0.03 * sPhi * sPhi, 16, dt);
        pelvisGroup.rotation.set(damp(pelvisGroup.rotation.x, 0.08, 14, dt), 0.06 * sPhi, 0);
        torsoGroup.rotation.set(damp(torsoGroup.rotation.x, 0.14, 14, dt), -0.05 * sPhi, 0);
        if (ruanaFrontPivot) ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, 0.12, 14, dt);
        if (ruanaBackPivot) ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, -0.18, 14, dt);
        if (neckGroup) neckGroup.rotation.set(-0.04, 0, 0);

        leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, thL, 18, dt), 0, 0.04);
        leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, kneeL, 18, dt);
        rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, thR, 18, dt), 0, -0.04);
        rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, kneeR, 18, dt);
        if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, -(thL + kneeL) * 0.55, 16, dt);
        if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, -(thR + kneeR) * 0.55, 16, dt);

        leftArm.shoulder.rotation.set(damp(leftArm.shoulder.rotation.x, -0.35 - 0.42 * sPhi, 16, dt), 0, 0.08);
        leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, -0.62, 16, dt), 0, 0);
        rightArm.shoulder.rotation.set(damp(rightArm.shoulder.rotation.x, -0.45 + 0.36 * sPhi, 16, dt), 0, -0.08);
        rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.68, 16, dt), 0, 0);
        headPivot.rotation.set(damp(headPivot.rotation.x, -0.04, 14, dt), 0, 0);
        return;
      }

      if (moveMode === MOVE_MODE.RAMP_JUMP) {
        // 3. Salto atlético desde el labio de la rampa hacia el vacío antes de desacoplarse a skydiving
        pelvisGroup.position.y = damp(pelvisGroup.position.y, 0.92, 18, dt);
        pelvisGroup.rotation.set(damp(pelvisGroup.rotation.x, 0.48, 18, dt), 0, 0);
        torsoGroup.rotation.set(damp(torsoGroup.rotation.x, 0.28, 18, dt), 0, 0);
        if (ruanaFrontPivot) ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, -0.18, 18, dt);
        if (ruanaBackPivot) ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, -0.62, 18, dt);
        if (neckGroup) neckGroup.rotation.set(-0.22, 0, 0);

        leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, -0.92, 18, dt), 0, 0.12);
        leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, 1.24, 18, dt);
        rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, 0.38, 18, dt), 0, -0.12);
        rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, 0.32, 18, dt);
        if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, 0.35, 18, dt);
        if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, 0.45, 18, dt);

        leftArm.shoulder.rotation.set(damp(leftArm.shoulder.rotation.x, -1.55, 18, dt), 0, -0.42);
        leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, -0.35, 18, dt), 0, 0);
        rightArm.shoulder.rotation.set(damp(rightArm.shoulder.rotation.x, -1.55, 18, dt), 0, 0.42);
        rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.35, 18, dt), 0, 0);
        headPivot.rotation.set(damp(headPivot.rotation.x, -0.24, 18, dt), 0, 0);
        st.wasAirborne = true;
        return;
      }
    }

    if (state === PLAYER_STATE.PLANE || moveMode === MOVE_MODE.SEATED) {
      const turb = Math.sin(st.breathClock * 1.4) * 0.035;
      pelvisGroup.position.y = damp(pelvisGroup.position.y, 0.50, speed, dt);
      pelvisGroup.rotation.set(damp(pelvisGroup.rotation.x, 0, speed, dt), 0, 0);
      torsoGroup.rotation.set(
        damp(torsoGroup.rotation.x, 0.06 + turb, speed, dt),
        0,
        damp(torsoGroup.rotation.z, turb * 1.1, speed, dt)
      );
      if (ruanaFrontPivot) ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, 0.28, speed, dt);
      if (ruanaBackPivot) ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, -0.04, speed, dt);
      if (neckGroup) neckGroup.rotation.set(0, 0, 0);
      leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, -1.48, speed, dt), 0, 0.05);
      leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, 1.52, speed, dt);
      rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, -1.48, speed, dt), 0, -0.05);
      rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, 1.52, speed, dt);
      if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, 0, speed, dt);
      if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, 0, speed, dt);

      leftArm.shoulder.rotation.set(damp(leftArm.shoulder.rotation.x, -0.45, speed, dt), 0, 0.08);
      leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, -0.95, speed, dt), 0, 0);
      rightArm.shoulder.rotation.set(damp(rightArm.shoulder.rotation.x, -0.45, speed, dt), 0, -0.08);
      rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.95, speed, dt), 0, 0);
      headPivot.rotation.set(damp(headPivot.rotation.x, -pitch * 0.5, speed, dt), 0, 0);
      return;
    }

    const aero = stepAerodynamicFallPose(
      st.aero,
      {
        state,
        pitch,
        vy: airControl?.vy ?? 0,
        moveFwd: airControl?.moveFwd ?? 0,
        moveSide: airControl?.moveSide ?? 0,
        yawRate: airControl?.yawRate ?? 0
      },
      dt
    );

    if (state === PLAYER_STATE.SKYDIVING || state === PLAYER_STATE.PARACHUTING) {
      weaponMount.visible = false;
      const d = aero.diveBlend;
      const chute = aero.chuteWeight;
      const micro = Math.sin(aero.windPhase) * (0.018 * (1 - d * 0.45)) * (1 - chute);
      const microAlt = Math.sin(aero.windPhase + 1.9) * (0.016 * (1 - d * 0.45)) * (1 - chute);
      const asym = aero.asymArm;

      if (state === PLAYER_STATE.PARACHUTING) {
        parachute.scale.setScalar(aero.canopyInflate);
        parachute.rotation.z = -aero.bankRoll * 0.65;
        parachute.rotation.x = clampVal((aero.bodyPitch - 0.06) * 0.35, -0.22, 0.28);
      }

      // Pelvis y torso interpolados continuamente entre planeo horizontal, picada head-first y arnés vertical
      const targetPelvisY = (0.94 - d * 0.04) * (1 - chute) + 0.88 * chute;
      pelvisGroup.position.y = damp(pelvisGroup.position.y, targetPelvisY, 12, dt);
      pelvisGroup.rotation.set(aero.bodyPitch, -asym * 0.12 * (1 - chute), aero.bankRoll * 0.72);

      // Tensión muscular dorsal en planeo (-0.24 rad), torso recto en picada (-0.02 rad) y erguido en el arnés (-0.04 rad)
      const skyTorsoArch = -0.24 * (1 - d) - 0.02 * d;
      const targetTorsoX = skyTorsoArch * (1 - chute) - 0.04 * chute;
      torsoGroup.rotation.set(
        damp(torsoGroup.rotation.x, targetTorsoX, 12, dt),
        damp(torsoGroup.rotation.y, -asym * 0.10, 10, dt),
        damp(torsoGroup.rotation.z, aero.bankRoll * 0.28, 12, dt)
      );

      // Cuello y cabeza: inclinación positiva natural hacia el horizonte en planeo, alineada en picada y libre en paracaídas
      const skyNeckX = -aero.headLookUp * 0.54;
      const skyHeadX = -aero.headLookUp * 0.46;
      const chuteNeckX = -0.10;
      const chuteHeadX = clampVal(-0.12 - pitch * 0.38, -0.62, 0.52);
      if (neckGroup) {
        neckGroup.rotation.set(
          damp(neckGroup.rotation.x, skyNeckX * (1 - chute) + chuteNeckX * chute, 12, dt),
          damp(neckGroup.rotation.y || 0, -asym * 0.14, 10, dt),
          0
        );
      }
      headPivot.rotation.set(
        damp(headPivot.rotation.x, skyHeadX * (1 - chute) + chuteHeadX * chute, 12, dt),
        damp(headPivot.rotation.y || 0, -asym * 0.18, 10, dt),
        0
      );

      if (ruanaFrontPivot) {
        const rf = (-0.34 * (1 - d) - 0.12 * d + micro * 1.4) * (1 - chute) + (-0.06 + aero.bankRoll * 0.2) * chute;
        ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, rf, 14, dt);
      }
      if (ruanaBackPivot) {
        const rb = (-0.58 * (1 - d) - 0.18 * d - microAlt * 1.4) * (1 - chute) + 0.04 * chute;
        ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, rb, 14, dt);
      }

      // Brazos: semiflexionados y firmes estabilizando en planeo -> pegados a los costados en picada -> bandas del arnés
      if (chute > 0.65) {
        torsoGroup.updateMatrixWorld(true);
        _ikTargetTorso.set(0.30, 0.94 - asym * 0.06, 0.06);
        _ikPoleL.set(1.0, -0.3, 0);
        solveArmIK(leftArm.shoulder, leftArm.elbow, _ikTargetTorso, _ikPoleL, 0.28, 0.31);

        _ikTargetTorso.set(-0.30, 0.94 + asym * 0.06, 0.06);
        _ikPoleR.set(-1.0, -0.3, 0);
        solveArmIK(rightArm.shoulder, rightArm.elbow, _ikTargetTorso, _ikPoleR, 0.28, 0.31);
      } else {
        const shXBase = -1.62 * (1 - d) + 0.22 * d;
        const shZSpread = 0.56 * (1 - d) + 0.09 * d;
        const elBend = -0.54 * (1 - d) - 0.10 * d;
        const asymPitch = asym * 0.18 * (1 - d * 0.5);
        const asymSpread = asym * 0.16 * (1 - d * 0.6);

        leftArm.shoulder.rotation.set(
          damp(leftArm.shoulder.rotation.x, shXBase - asymPitch + micro, 14, dt),
          0,
          damp(leftArm.shoulder.rotation.z || 0, -(shZSpread + asymSpread), 14, dt)
        );
        leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, elBend - asym * 0.10, 14, dt), 0, 0);

        rightArm.shoulder.rotation.set(
          damp(rightArm.shoulder.rotation.x, shXBase + asymPitch - micro, 14, dt),
          0,
          damp(rightArm.shoulder.rotation.z || 0, shZSpread - asymSpread, 14, dt)
        );
        rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, elBend + asym * 0.10, 14, dt), 0, 0);
      }

      // Piernas: firmes atrás con rodillas levemente flexionadas en planeo -> juntas y estiradas en picada -> arnés
      const hipXSky = 0.26 * (1 - d) + 0.04 * d;
      const hipZSky = 0.14 * (1 - d) + 0.025 * d;
      const kneeSky = 0.48 * (1 - d) + 0.06 * d;
      const ankleSky = 0.38 * (1 - d) + 0.52 * d;

      const hipLX = hipXSky * (1 - chute) - 0.26 * chute + micro * 0.6;
      const hipRX = hipXSky * (1 - chute) - 0.14 * chute + microAlt * 0.6;
      const hipZ = hipZSky * (1 - chute) + 0.07 * chute;
      const kneeL = kneeSky * (1 - chute) + 0.36 * chute + micro;
      const kneeR = kneeSky * (1 - chute) + 0.26 * chute + microAlt;
      const ankleRot = ankleSky * (1 - chute) + 0.32 * chute;

      leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, hipLX, 14, dt), 0, damp(leftLeg.hip.rotation.z || 0, hipZ, 14, dt));
      rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, hipRX, 14, dt), 0, damp(rightLeg.hip.rotation.z || 0, -hipZ, 14, dt));
      leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, kneeL, 14, dt);
      rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, kneeR, 14, dt);
      if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, ankleRot, 14, dt);
      if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, ankleRot, 14, dt);

      st.wasAirborne = true;
      return;
    }

    pelvisGroup.rotation.set(
      damp(pelvisGroup.rotation.x, 0, speed, dt),
      damp(pelvisGroup.rotation.y || 0, 0, speed, dt),
      damp(pelvisGroup.rotation.z || 0, 0, speed, dt)
    );

    if (moveMode === MOVE_MODE.VAULT) {
      // Animación v2 ('vault'): pierna derecha flexionada sobre el obstáculo, pierna izquierda impulsando,
      // torso inclinado lateralmente y mano izquierda apoyada al frente mediante IK de 2 huesos.
      pelvisGroup.position.y = damp(pelvisGroup.position.y, 0.92, 18, dt);
      pelvisGroup.rotation.set(
        damp(pelvisGroup.rotation.x, 0.15, 18, dt),
        0,
        damp(pelvisGroup.rotation.z || 0, -0.15, 18, dt)
      );
      torsoGroup.rotation.set(
        damp(torsoGroup.rotation.x, 0.22, 18, dt),
        damp(torsoGroup.rotation.y, 0.12, 18, dt),
        damp(torsoGroup.rotation.z, -0.20, 18, dt)
      );
      if (ruanaFrontPivot) ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, 0.50, 18, dt);
      if (ruanaBackPivot) ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, -0.30, 18, dt);
      if (neckGroup) neckGroup.rotation.set(0, 0.18, 0.05);

      rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, -1.45, 18, dt), 0, damp(rightLeg.hip.rotation.z || 0, -0.42, 18, dt));
      rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, 1.85, 18, dt);
      if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, 0.20, 18, dt);

      leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, 0.50, 18, dt), 0, damp(leftLeg.hip.rotation.z || 0, 0.12, 18, dt));
      leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, 0.45, 18, dt);
      if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, 0.55, 18, dt);

      _ikTargetTorso.set(0.22, -0.02, 0.36);
      _ikPoleL.set(0.7, -1.0, -0.2);
      solveArmIK(leftArm.shoulder, leftArm.elbow, _ikTargetTorso, _ikPoleL, 0.28, 0.31);

      rightArm.shoulder.rotation.set(damp(rightArm.shoulder.rotation.x, -1.15, 18, dt), 0.15, -0.22);
      rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.45, 18, dt), 0, 0);
      headPivot.rotation.set(damp(headPivot.rotation.x, -0.14, 16, dt), 0.08, 0.12);
      st.wasAirborne = true;
      return;
    }

    // Mezcla continua de poses por pesos (blending: idle, walk, sprint, crouch, slide y salto/caída)
    const isJump = moveMode === MOVE_MODE.JUMP;
    const isFall = moveMode === MOVE_MODE.FALL;
    const isAir = isJump || isFall;
    const isSlideNow = Boolean(isSliding || moveMode === MOVE_MODE.SLIDE);
    const isSprint = moveMode === MOVE_MODE.SPRINT;
    const isWalk = moveMode === MOVE_MODE.WALK || isSprint || moveMode === MOVE_MODE.CROUCH_WALK;

    const w = stepPoseWeights(
      st.poseWeights,
      {
        isSliding: isSlideNow,
        isAir,
        isCrouching: Boolean(isCrouching),
        isSprint,
        isWalk,
        horizSpeed
      },
      dt,
      ANIMATION_FEEL_CONFIG
    );

    if (st.wasAirborne && !isAir && !isSlideNow) {
      st.landingCompression = 0.18;
    }
    st.wasAirborne = isAir;
    st.landingCompression = damp(st.landingCompression, 0, 10, dt);

    const breath = Math.sin(st.breathClock * 0.75);
    const sw = Math.sin(st.breathClock * 0.35);
    const sPhi = Math.sin(walkPhase);
    const cPhi = Math.cos(walkPhase);
    const locoWeight = w.walk + w.sprint + w.crouch * (moveMode === MOVE_MODE.CROUCH_WALK || (horizSpeed || 0) > 0.25 ? 1 : 0);
    const runFactor = w.sprint;

    const strideAmp = activeHeal
      ? 0.28 * locoWeight
      : w.walk * 0.44 + w.sprint * 0.78 + w.crouch * (moveMode === MOVE_MODE.CROUCH_WALK || (horizSpeed || 0) > 0.25 ? 0.40 : 0);
    const thL = -strideAmp * sPhi;
    const thR = strideAmp * sPhi;

    const walkVertBob = -(0.02 + 0.03 * runFactor) - (0.035 + 0.03 * runFactor) * sPhi * sPhi;
    const idleVertBob = -0.008 * (1 + Math.sin(st.breathClock * 0.8));
    const blendedPelvisY =
      (w.idle + w.walk + w.sprint + w.air) * (activeHeal ? 0.92 : 0.985) +
      w.crouch * 0.64 +
      w.slide * 0.44 +
      (w.walk + w.sprint) * walkVertBob +
      w.idle * idleVertBob -
      st.landingCompression * (1 - w.slide);

    const blendedPelvisRotX =
      (w.walk + w.sprint) * (0.04 + 0.08 * runFactor) +
      w.slide * -0.48;
    const blendedPelvisRotY = (w.walk + w.sprint) * (0.07 * sPhi);
    const blendedPelvisRotZ = (w.walk + w.sprint) * (0.025 * cPhi);

    pelvisGroup.position.y = damp(pelvisGroup.position.y, blendedPelvisY, 16, dt);
    pelvisGroup.rotation.set(
      damp(pelvisGroup.rotation.x, blendedPelvisRotX, 15, dt),
      damp(pelvisGroup.rotation.y || 0, blendedPelvisRotY, 15, dt),
      damp(pelvisGroup.rotation.z || 0, blendedPelvisRotZ, 15, dt)
    );

    if (chestGroup) {
      chestGroup.scale.y = 1 + breath * 0.015;
    }
    if (ruanaFrontPivot && ruanaBackPivot) {
      const ruanaFWalk = 0.05 + Math.max(0, Math.max(-thL, -thR) - 0.15) * 0.6;
      const targetRuanaF =
        w.slide * 0.58 +
        w.air * 0.35 +
        (w.walk + w.sprint) * ruanaFWalk +
        (w.idle + w.crouch) * 0.04;
      const ruanaBWalk = -0.05 - 0.28 * runFactor + 0.05 * Math.sin(st.breathClock * 3.8) * runFactor;
      const targetRuanaB =
        w.slide * -0.16 +
        w.air * -0.25 +
        (w.walk + w.sprint) * ruanaBWalk +
        (w.idle + w.crouch) * -0.03;
      ruanaFrontPivot.rotation.x = damp(ruanaFrontPivot.rotation.x, targetRuanaF, 14, dt);
      ruanaBackPivot.rotation.x = damp(ruanaBackPivot.rotation.x, targetRuanaB, 14, dt);
    }
    if (ruanaGroup) {
      const targetRuanaZ = (w.walk + w.sprint) * (thL * 0.07) + w.idle * (breath * 0.012);
      ruanaGroup.rotation.set(0, 0, damp(ruanaGroup.rotation.z, targetRuanaZ, 12, dt));
    }
    if (backpackGroup) {
      const targetPack =
        (w.walk + w.sprint) * (0.05 * Math.sin(walkPhase * 2) * (0.5 + runFactor)) +
        w.idle * (0.012 * breath);
      backpackGroup.rotation.x = damp(backpackGroup.rotation.x, targetPack, 14, dt);
    }

    const idleTorsoPitch = 0.06 - pitch * 0.38 + st.landingCompression * 0.5 + breath * 0.015;
    const targetTorsoPitch = activeHeal
      ? 0.16
      : w.slide * (0.38 - pitch * 0.45) +
        w.crouch * (0.32 - pitch * 0.32) +
        w.sprint * (0.26 - pitch * 0.28) +
        w.air * (0.14 - pitch * 0.30) +
        (w.idle + w.walk) * idleTorsoPitch;
    const targetTorsoYaw = w.slide * -0.18 + (w.walk + w.sprint) * (-0.06 * sPhi);
    const targetTorsoRoll = w.slide * 0.12;
    torsoGroup.rotation.set(
      damp(torsoGroup.rotation.x, targetTorsoPitch - st.recoilAmount * 0.05, speed, dt),
      damp(torsoGroup.rotation.y, targetTorsoYaw, speed, dt),
      damp(torsoGroup.rotation.z, targetTorsoRoll, speed, dt)
    );
    if (neckGroup) {
      const neckPitch = activeHeal ? 0.22 : -0.12 * w.sprint;
      neckGroup.rotation.set(damp(neckGroup.rotation.x, neckPitch, 14, dt), 0, 0);
    }

    // Poses individuales de tren inferior para mezcla ponderada sin cortes
    const landingKnee = st.landingCompression * 1.5 * (1 - w.slide);

    // 1) Idle
    const idleKL = 0.11 + 0.03 * sw + landingKnee;
    const idleKR = 0.11 - 0.03 * sw + landingKnee;
    const idleHipL = -0.10 - landingKnee * 0.5;
    const idleHipR = 0.08 - landingKnee * 0.5;
    const idleAnkleL = -idleKL * 0.85;
    const idleAnkleR = -idleKR * 0.85;

    // 2) Walk + Sprint
    const wsWeight = w.walk + w.sprint;
    const wsRunRatio = wsWeight > 1e-4 ? w.sprint / wsWeight : 0;
    const kAmp = 0.85 + 0.70 * wsRunRatio;
    const walkKL = 0.10 + kAmp * Math.pow(Math.max(0, cPhi), 1.5) + 0.12 * Math.max(0, sPhi) * wsRunRatio + landingKnee;
    const walkKR = 0.10 + kAmp * Math.pow(Math.max(0, -cPhi), 1.5) + 0.12 * Math.max(0, -sPhi) * wsRunRatio + landingKnee;
    const pushL = strideAmp > 1e-4 ? Math.max(0, thL / strideAmp) : 0;
    const pushR = strideAmp > 1e-4 ? Math.max(0, thR / strideAmp) : 0;
    const walkAnkleL = -(thL + walkKL) * 0.65 + 0.32 * pushL * (0.6 + wsRunRatio);
    const walkAnkleR = -(thR + walkKR) * 0.65 + 0.32 * pushR * (0.6 + wsRunRatio);
    const walkHipL = thL - landingKnee * 0.5;
    const walkHipR = thR - landingKnee * 0.5;

    // 3) Crouch
    const crouchHipL = -0.78 + thL * 0.5;
    const crouchHipR = -0.78 + thR * 0.5;
    const crouchK = 1.38;
    const crouchAnkle = -0.25;

    // 4) Slide
    const slideHipL = -1.02;
    const slideHipR = -0.18;
    const slideKL = 0.12;
    const slideKR = 2.02;
    const slideAnkleL = -0.15;
    const slideAnkleR = 0.35;

    // 5) Air (Jump / Fall)
    const rising = isJump ? 1.0 : 0.25;
    const airHipL = -0.55 - 0.35 * rising;
    const airHipR = -0.25 - 0.30 * rising;
    const airKL = 0.78 + 0.52 * rising;
    const airKR = 0.58 + 0.40 * rising;
    const airAnkleL = 0.34;
    const airAnkleR = 0.28;

    const finalHipLX = w.idle * idleHipL + wsWeight * walkHipL + w.crouch * crouchHipL + w.slide * slideHipL + w.air * airHipL;
    const finalHipRX = w.idle * idleHipR + wsWeight * walkHipR + w.crouch * crouchHipR + w.slide * slideHipR + w.air * airHipR;
    const finalHipLZ = 0.04 * (1 - w.slide) + 0.08 * w.slide;
    const finalHipRZ = -0.04 * (1 - w.slide) - 0.38 * w.slide;
    const finalKL = w.idle * idleKL + wsWeight * walkKL + w.crouch * crouchK + w.slide * slideKL + w.air * airKL;
    const finalKR = w.idle * idleKR + wsWeight * walkKR + w.crouch * crouchK + w.slide * slideKR + w.air * airKR;
    const finalAnkleL = w.idle * idleAnkleL + wsWeight * walkAnkleL + w.crouch * crouchAnkle + w.slide * slideAnkleL + w.air * airAnkleL;
    const finalAnkleR = w.idle * idleAnkleR + wsWeight * walkAnkleR + w.crouch * crouchAnkle + w.slide * slideAnkleR + w.air * airAnkleR;

    leftLeg.hip.rotation.set(damp(leftLeg.hip.rotation.x, finalHipLX, 16, dt), 0, damp(leftLeg.hip.rotation.z || 0, finalHipLZ, 16, dt));
    rightLeg.hip.rotation.set(damp(rightLeg.hip.rotation.x, finalHipRX, 16, dt), 0, damp(rightLeg.hip.rotation.z || 0, finalHipRZ, 16, dt));
    leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, finalKL, 16, dt);
    rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, finalKR, 16, dt);
    if (leftLeg.ankle) leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, finalAnkleL, 16, dt);
    if (rightLeg.ankle) rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, finalAnkleR, 16, dt);

    const recoilKick = st.recoilAmount * 0.28;
    const isTwoHandLongGun =
      equipped === 'assault_rifle' ||
      equipped === 'rifle' ||
      equipped === 'shotgun' ||
      equipped === 'smg' ||
      equipped === 'sniper';
    const sprintCarryW = st.recoilAmount < 0.05 ? w.sprint * (1 - w.slide) : 0;

    if (activeHeal) {
      // Animación v2 ('heal'): botiquín sostenido entre ambas manos mediante IK analítico de 2 huesos
      const wrapMotion = Math.sin(st.breathClock * 6.5) * 0.035;
      healProp.position.set(0, 0.20 + Math.abs(wrapMotion) * 0.6, 0.34);
      healProp.rotation.z = wrapMotion * 2.2;

      _ikTargetTorso.set(0.10, 0.22 + wrapMotion, 0.33);
      _ikPoleL.set(0.8, -1.0, -0.2);
      solveArmIK(leftArm.shoulder, leftArm.elbow, _ikTargetTorso, _ikPoleL, 0.28, 0.31);

      _ikTargetTorso.set(-0.10, 0.22 - wrapMotion, 0.33);
      _ikPoleR.set(-0.8, -1.0, -0.2);
      solveArmIK(rightArm.shoulder, rightArm.elbow, _ikTargetTorso, _ikPoleR, 0.28, 0.31);

      headPivot.rotation.set(damp(headPivot.rotation.x, 0.26, 14, dt), 0, 0);
      return;
    }

    if (isTwoHandLongGun) {
      const aimShoulderX = -1.34 - pitch * 0.72 + recoilKick;
      const aimShoulderY = -0.08;
      const aimElbowX = -0.26 - recoilKick * 0.6;
      const targetShX = aimShoulderX * (1 - sprintCarryW) + -0.98 * sprintCarryW;
      const targetShY = aimShoulderY * (1 - sprintCarryW) + 0.38 * sprintCarryW;
      const targetShZ = -0.06 * sprintCarryW;
      const targetElX = aimElbowX * (1 - sprintCarryW) + -0.68 * sprintCarryW;

      rightArm.shoulder.rotation.set(
        damp(rightArm.shoulder.rotation.x, targetShX, 18, dt),
        damp(rightArm.shoulder.rotation.y, targetShY, speed, dt),
        damp(rightArm.shoulder.rotation.z || 0, targetShZ, speed, dt)
      );
      rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, targetElX, 18, dt), 0, 0);
      // IK analítico de 2 huesos (solveArmIK): mano izquierda sujeta exactamente el guardamanos de cada arma de Armas v1
      torsoGroup.updateMatrixWorld(true);
      if (activeW?.userData?.forendGripPos) {
        _ikTargetWorld.copy(activeW.userData.forendGripPos);
        activeW.localToWorld(_ikTargetWorld);
      } else {
        _ikTargetWorld.set(0.0, 0.02, 0.24);
        weaponMount.localToWorld(_ikTargetWorld);
      }
      _ikTargetTorso.copy(_ikTargetWorld);
      torsoGroup.worldToLocal(_ikTargetTorso);
      _ikPoleL.set(0.55, -1.0, 0.10);
      solveArmIK(leftArm.shoulder, leftArm.elbow, _ikTargetTorso, _ikPoleL, 0.28, 0.31);
    } else if (equipped === 'pistol' || equipped === 'revolver') {
      const handgunKick = equipped === 'revolver' ? recoilKick * 1.55 : recoilKick * 1.2;
      rightArm.shoulder.rotation.set(
        damp(rightArm.shoulder.rotation.x, -1.42 - pitch * 0.8 + handgunKick, 18, dt),
        damp(rightArm.shoulder.rotation.y, -0.05, speed, dt),
        0
      );
      rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.15 - recoilKick * 0.5, 18, dt), 0, 0);
      torsoGroup.updateMatrixWorld(true);
      _ikTargetWorld.set(0.03, -0.02, 0.04);
      weaponMount.localToWorld(_ikTargetWorld);
      _ikTargetTorso.copy(_ikTargetWorld);
      torsoGroup.worldToLocal(_ikTargetTorso);
      _ikPoleL.set(0.65, -1.0, 0.05);
      solveArmIK(leftArm.shoulder, leftArm.elbow, _ikTargetTorso, _ikPoleL, 0.28, 0.31);
    } else {
      const armSwing =
        moveMode === MOVE_MODE.WALK || moveMode === MOVE_MODE.SPRINT
          ? Math.sin(walkPhase) * (moveMode === MOVE_MODE.SPRINT ? 0.8 : 0.48)
          : Math.sin(st.breathClock) * 0.04;
      const slash = st.recoilAmount * 1.35;
      rightArm.shoulder.rotation.set(
        damp(rightArm.shoulder.rotation.x, -0.58 + armSwing - slash, 16, dt),
        0.1,
        -0.12
      );
      rightArm.elbow.rotation.set(damp(rightArm.elbow.rotation.x, -0.55 + slash * 0.4, 16, dt), 0, 0);
      leftArm.shoulder.rotation.set(damp(leftArm.shoulder.rotation.x, -armSwing, 16, dt), 0, 0.06);
      leftArm.elbow.rotation.set(damp(leftArm.elbow.rotation.x, moveMode === MOVE_MODE.SPRINT ? -0.85 : -0.32, 16, dt), 0, 0);
    }

    headPivot.rotation.set(damp(headPivot.rotation.x, -pitch * 0.58 - st.recoilAmount * 0.03, 16, dt), 0, 0);
  };
}
