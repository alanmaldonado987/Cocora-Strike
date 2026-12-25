// client/js/player/fpSwim.js
// Nadar en primera persona: sin arma, los brazos del pack (fpArms.js, con la ropa del personaje) dan brazadas de crol
// alternadas delante de la cámara; quieto, flotando, las manos bracean despacio abajo; y al salir del agua trepando
// (shared/physics/playerController.js: vault tras nadar) las dos manos se apoyan en la orilla o la baranda y empujan
// hasta salir de la vista mientras el cuerpo sube. Métodos mezclados en FirstPersonWeaponRig de viewmodel.js (como
// fpDrive.js). Al terminar, el arma vuelve a subir desde abajo con su resorte de sacar (endDrive).
//
// Los brazos cuelgan de la cámara del viewmodel con los hombros del cuerpo (fpDrive.seatPackArms) y cada mano va por IK
// de dos huesos a su punto de la trayectoria, con los codos abajo y fuera (arms.glb acaba sobre el codo: el corte no
// entra en la vista). Sin asignaciones por fotograma.

import * as THREE from 'three';
import { MOVE_MODE, SWIM_CONFIG } from '../../../shared/config.js';
import { solveTwoBoneIK, swingElbowToPole, extendReach } from './boneIK.js';
import { seatPackArms } from './fpDrive.js';

/**
 * Ciclo de una brazada completa (s) a la velocidad normal de nado: el del crol de tercera persona (2 brazadas en los 4,5 s
 * de anim_nado_superficie_corriente), para que los brazos que ve quien nada vayan al ritmo del cuerpo que ven los demás
 * (antes iban a 1,25 s, casi el doble de rápido). Apurando (SWIM_FAST) va SWIM_FAST_RATE más rápido, como ese clip: la
 * velocidad de nado rápido entre la normal.
 */
export const SWIM_STROKE_S = 2.25;
export const SWIM_FAST_RATE = SWIM_CONFIG.swimSprintSpeed / SWIM_CONFIG.swimSpeed;
/** Flotando quieto: lo que dura un bracear de las manos (s), el ciclo del clip de flotar de tercera persona (antes 1,33 s). */
export const SWIM_SCULL_S = 3;
const SCULL_HZ = 1 / SWIM_SCULL_S;
/** Al empezar o dejar de nadar, los brazos entran o salen de la vista en este tiempo (s). */
const SWIM_BLEND_S = 0.3;
/** Trepada para salir del agua (s): lo que dura en la vista (el vault de la física dura ~0,6-0,9 s). */
export const SWIM_CLIMB_S = 0.85;
/** Lo que puede adelantarse un hombro si la mano no llega (m). */
const SWIM_MAX_REACH = 0.2;

/**
 * Trayectoria de la mano derecha en una brazada de crol (marco de la cámara: x derecha, y arriba, −z delante; m). La
 * izquierda es la misma reflejada, medio ciclo después. Entra delante, tira hacia abajo y atrás (sale por abajo de la
 * vista) y vuelve por fuera y por arriba.
 */
const STROKE_POINTS = [
  [0.17, 0.03, -0.5], // entrada: la mano cae delante, a media altura de la vista
  [0.13, -0.06, -0.66], // brazo estirado delante (desliza)
  [0.1, -0.24, -0.6], // agarre del agua
  [0.08, -0.5, -0.36], // tirón bajo el pecho
  [0.24, -0.72, -0.02], // salida junto a la cadera (fuera de la vista)
  [0.46, -0.3, -0.1], // recobro por fuera
  [0.34, -0.01, -0.4] // el codo alto trae la mano por arriba de vuelta delante
];
/** Tramos de la brazada (índice del punto de partida): 0-1 deslizar, 2-4 tirar, 5-6 recobro. */
const STROKE_SEGS = STROKE_POINTS.length;
const _curves = {
  Right: new THREE.CatmullRomCurve3(STROKE_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])), true, 'centripetal'),
  Left: new THREE.CatmullRomCurve3(STROKE_POINTS.map((p) => new THREE.Vector3(-p[0], p[1], p[2])), true, 'centripetal')
};

const SIDES = Object.freeze(['Left', 'Right']);
const SIDE_P = Object.freeze(['L', 'R']);
const _bodyQ = new THREE.Quaternion();
const _camQ = new THREE.Quaternion();
const _hq = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _w = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _low = new THREE.Vector3();

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const isSwimMode = (m) => m === MOVE_MODE.SWIM || m === MOVE_MODE.SWIM_FAST || m === MOVE_MODE.SWIM_IDLE || m === MOVE_MODE.SWIMMING;

/**
 * Punto de la mano (marco de la cámara) y hacia dónde van sus dedos y su palma en la brazada.
 * @param {'Left' | 'Right'} side
 * @param {number} phase 0..1 (0 = entrada delante)
 * @param {THREE.Vector3} out
 */
export function strokePoint(side, phase, out) {
  const u = phase - Math.floor(phase);
  _curves[side].getPoint(u, out);
  const s = side === 'Left' ? -1 : 1;
  // Deslizando: dedos delante y palma abajo; tirando: dedos abajo y palma hacia atrás; recobro: palma hacia fuera
  const k = u * STROKE_SEGS;
  const pull = smooth((k - 1.4) / 0.8) * (1 - smooth((k - 3.6) / 0.8));
  const rec = smooth((k - 4.3) / 0.7) * (1 - smooth((k - 6.2) / 0.6));
  _dir.set(s * (0.05 + 0.1 * rec), -0.12 - 0.9 * pull, -1 + 0.6 * pull);
  _palm.set(s * 0.9 * rec, -1 + 0.7 * pull + 0.5 * rec, 0.9 * pull);
  return out;
}

/**
 * Trepada (0..1 del tiempo SWIM_CLIMB_S): las manos suben a la orilla, se apoyan (palmas abajo) y empujan hacia abajo y
 * atrás mientras el cuerpo sube, hasta salir de la vista. Devuelve el peso de los brazos (0 al final).
 * @param {'Left' | 'Right'} side
 * @param {number} t
 * @param {THREE.Vector3} out
 */
export function climbPoint(side, t, out) {
  const s = side === 'Left' ? -1 : 1;
  // 0..0,25: suben desde abajo hasta la orilla; 0,25..0,8: apoyadas, la orilla baja en la vista (el cuerpo sube);
  // 0,8..1: salen por abajo
  const reach = smooth(t / 0.22);
  const push = smooth((t - 0.22) / 0.63);
  const out2 = smooth((t - 0.85) / 0.15);
  out.set(s * 0.24, -0.5 + 0.44 * reach - 0.2 * push - 0.35 * out2, -0.56 + 0.04 * reach + 0.14 * push + 0.12 * out2);
  _dir.set(s * 0.15, -0.35 - 0.3 * push, -1);
  _palm.set(0, -1, 0.15);
  return out;
}

export const fpSwimMethods = {
  /**
   * Nadando o trepando para salir del agua (primera persona): brazos del pack sin arma. Devuelve true si se encarga del
   * fotograma (el arma no se ve); false cuando no hay nada de nado que dibujar (y al acabar deja el arma subir).
   * @param {number} dt
   * @param {Record<string, any>} info del controlador: swimming, moveMode, vaulting
   */
  stepSwim(dt, info) {
    const swimming = Boolean(info.visible && info.swimming);
    // Trepada: empieza al pasar de nadar a saltar el borde (vault) y dura SWIM_CLIMB_S
    if (this._swimWas && !info.swimming && info.vaulting && info.visible) this._swimClimb = 0;
    this._swimWas = Boolean(info.swimming);
    if (this._swimClimb >= 0) {
      this._swimClimb += dt / SWIM_CLIMB_S;
      if (this._swimClimb >= 1 || !info.visible || info.swimming) this._swimClimb = -1;
    }
    const climbing = this._swimClimb >= 0;
    if (!swimming && !climbing) {
      if (this._swimShown) this.endSwim();
      return false;
    }
    if (info.driving || info.mount) return false;
    const arms = this.packArms;
    if (!arms) {
      // Mientras cargan los brazos (o si fallaron) no se ve nada: nadar sin el arma flotando delante
      if (this.armsStatus() !== 'failed' && !this._packArmsReady && performance.now() >= this._packArmsRetryAt) this.ensurePackArms();
      this.pivot.visible = false;
      this.flashLight.intensity = 0;
      return true;
    }
    if (!this._swimShown) {
      this._swimShown = true;
      this._swimIn = 0;
      this._swimT = 0;
      this._swimScull = 0;
    }
    this.pivot.visible = false;
    this.flashLight.intensity = 0;
    this.hideFlames?.();
    this.hideMedkit?.();
    this.hideHealProps?.();
    if (this.arms) this.arms.root.visible = false;
    this._swimIn = Math.min(1, this._swimIn + dt / SWIM_BLEND_S);
    // Brazada: el ciclo avanza más rápido apurando; flotando quieto, el bracear lento
    const moving = info.moveMode === MOVE_MODE.SWIM || info.moveMode === MOVE_MODE.SWIM_FAST;
    const rate = info.moveMode === MOVE_MODE.SWIM_FAST ? SWIM_FAST_RATE : 1;
    // Mezcla entre la brazada y el bracear (no salta al parar o arrancar)
    this._swimScull += ((moving ? 0 : 1) - this._swimScull) * (1 - Math.exp(-dt * 5));
    this._swimT += (dt / SWIM_STROKE_S) * (moving ? rate : 0.35);
    this._swimClock = (this._swimClock || 0) + dt;
    seatPackArms(this.camera, arms, _bodyQ.identity(), this);
    this.camera.getWorldQuaternion(_camQ);
    const b = arms.bones;
    const enter = smooth(this._swimIn);
    for (let i = 0; i < 2; i++) {
      const side = SIDES[i];
      const s = i === 0 ? -1 : 1;
      const hand = i === 0 ? arms.leftHand : arms.rightHand;
      if (climbing) {
        climbPoint(side, this._swimClimb, _p);
      } else {
        // Crol: la izquierda medio ciclo detrás de la derecha
        strokePoint(side, this._swimT + (i === 0 ? 0.5 : 0), _p);
        const sc = this._swimScull;
        if (sc > 0.001) {
          // Bracear flotando: las manos abiertas abajo delante, en ochos lentos
          const a = this._swimClock * SCULL_HZ * Math.PI * 2 + (i === 0 ? Math.PI : 0);
          _low.set(s * (0.25 + 0.08 * Math.sin(a)), -0.19 + 0.03 * Math.cos(2 * a), -0.52 + 0.05 * Math.cos(a));
          _p.lerp(_low, sc);
          _dir.lerp(_w.set(s * 0.35, -0.25, -1), sc);
          _palm.lerp(_w.set(-s * 0.35 * Math.sin(a), -1, 0), sc);
        }
        // Al empezar a nadar las manos suben desde abajo
        if (enter < 1) _p.y -= (1 - enter) * 0.45;
      }
      // Mecerse con el agua: las manos acompañan la cámara (mismo ritmo que camera.js, más suave)
      _p.y += Math.sin(this._swimClock * 1.7 + i) * 0.008;
      _w.copy(_p);
      this.camera.localToWorld(_w);
      arms.orientHand(side, _dir, _palm, _camQ, _hq);
      arms.wristFor(SIDE_P[i], _w, _hq, _w);
      extendReach(b, side, hand, _w, SWIM_MAX_REACH);
      solveTwoBoneIK(b.get(side + 'Arm'), b.get(side + 'ForeArm'), hand, _w, 1);
      // Codo abajo, fuera y atrás
      this.camera.localToWorld(_pole.set(s * 0.55, -0.9, 0.25));
      swingElbowToPole(b.get(side + 'Arm'), b.get(side + 'ForeArm'), hand, _pole, 1);
      arms.setHandWorldQuat(hand, _hq);
    }
    arms.setGrip('flat', 'flat', dt);
    return true;
  },

  /** ¿Se ven los brazos de nadar? (render del viewmodel y vigilante) */
  swimArmsShown() {
    return Boolean(this._swimShown);
  },

  /** Se deja de nadar: fuera los brazos y el arma sube desde abajo con su resorte de sacar (endDrive lo hace). */
  endSwim() {
    this._swimShown = false;
    this._swimClimb = -1;
    if (this.packArms && !this._driveArmsShown) this.packArms.root.visible = false;
    this._equipS.value = 0;
    this._equipS.vel = 0;
    this.equipBlend = 0;
  }
};

/** Para pruebas: ¿el modo es de nado? */
export { isSwimMode };
