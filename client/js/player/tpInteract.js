// client/js/player/tpInteract.js
// Gestos de las manos en tercera persona (el de primera persona es fpInteract.js):
//  - tecla E: la mano izquierda deja el guardamanos, se estira hacia la puerta, el vehículo volcado, la caja o el objeto
//    del suelo y vuelve. Lo ven los demás cuando el servidor dice quién fue (puerta, recoger a mano, regalo, caja
//    militar, enderezar) y el propio jugador en tercera persona. La altura se adapta a la postura (agachado más bajo;
//    cuerpo a tierra y corriendo, nada);
//  - dron: mientras alguien maneja un dron, el mando en las dos manos delante del pecho (el arma, guardada).
// Una capa más del soldado (soldierAvatar.js, tras las manos del arma): bailando no se aplica (emoteLayers.js, capa
// 'interact'). Sin asignaciones por fotograma; el mando se crea al primer uso y se libera con dispose().

import * as THREE from 'three';
import { solveTwoBoneIK, rotateBoneWorld, protractToReach } from './boneIK.js';
import { createDroneController, disposeDroneController, CONTROLLER_GRIPS } from './interactProps.js';

/**
 * Cada gesto: duración (s) y adónde va la mano izquierda en el espacio del personaje (m: +X su izquierda, +Y arriba desde
 * los pies, +Z adelante) cuando no se sabe qué toca; crouchY: la altura agachado. lean: lo más que se inclina el tronco
 * (rad) para alcanzar lo que toca de verdad (la manija, la tapa, el objeto) si el brazo se queda corto.
 */
export const TP_INTERACT = Object.freeze({
  door: Object.freeze({ dur: 0.6, at: Object.freeze([0.26, 1.25, 0.58]), crouchY: 0.95, lean: 0.35 }),
  flip: Object.freeze({ dur: 1.2, at: Object.freeze([0.2, 1.12, 0.6]), crouchY: 0.85, lean: 0.3 }),
  loot: Object.freeze({ dur: 0.7, at: Object.freeze([0.2, 0.58, 0.5]), crouchY: 0.28, lean: 0.6 }),
  gift: Object.freeze({ dur: 0.8, at: Object.freeze([0.14, 0.62, 0.52]), crouchY: 0.34, lean: 0.6 }),
  crate: Object.freeze({ dur: 0.8, at: Object.freeze([0.18, 0.72, 0.55]), crouchY: 0.46, lean: 0.6 })
});
/**
 * Lo que se toca de verdad solo cuenta si queda delante del cuerpo y a menos de esto del hombro (m, en horizontal): más
 * lejos (un aviso del servidor que llega con el jugador ya en otra parte) la mano va a su punto de siempre.
 */
export const TP_INTERACT_REACH_M = 1.7;
/** Metros que adelanta el hombro cada radián de inclinación del tronco (de la cadera al hombro hay ~0,5 m). */
const LEAN_M_PER_RAD = 0.45;
/** Lo más que gira la clavícula (rad) hacia lo que se toca. */
const SHOULDER_MAX = 0.45;

/**
 * ¿Sirve este punto del mundo como lo que toca la mano? Delante del cuerpo y al alcance.
 * @param {{ x: number, z: number }} target
 * @param {{ x: number, z: number }} shoulder
 * @param {{ x: number, z: number }} forward dirección del cuerpo (unitaria, en el suelo)
 */
export function tpInteractTargetUsable(target, shoulder, forward) {
  const dx = target.x - shoulder.x;
  const dz = target.z - shoulder.z;
  const d = Math.hypot(dx, dz);
  if (!(d <= TP_INTERACT_REACH_M)) return false;
  // (pegado al cuerpo vale en cualquier dirección: el objeto a los pies)
  return d < 0.35 || (dx * forward.x + dz * forward.z) / d > 0.2;
}

/**
 * Cuánto se inclina el tronco (rad) para que el brazo llegue: lo que le falta, sin pasar de `max`.
 * @param {number} dist del hombro a lo que se toca (m)
 * @param {number} armLength largo del brazo (m)
 * @param {number} max rad
 */
export function tpInteractLean(dist, armLength, max) {
  const short = dist - armLength * 0.98;
  return short > 0 ? Math.min(max, short / LEAN_M_PER_RAD) : 0;
}
/** Subida y bajada de la mano (s). */
export const TP_INTERACT_FADE_S = 0.22;
/** Corriendo más rápido que esto (m/s) no hay gesto de la tecla E (la mano iría hacia el suelo con el cuerpo lanzado). */
export const TP_INTERACT_MAX_SPEED = 4.2;
/**
 * Mando del dron: dónde va (espacio del personaje, m: centrado entre la cintura y el pecho, a un antebrazo del cuerpo),
 * su inclinación (rad: la pantalla hacia la cara; el mando mira al personaje, girado media vuelta) y el ritmo con que sube
 * o baja (1/s).
 */
const DRONE_AT = Object.freeze([0, 1.08, 0.32]);
const DRONE_TILT = 0.75;
const DRONE_RATE = 6;
/** Postura: de pie, agachado, cuerpo a tierra. */
export const TP_STANCE = Object.freeze({ stand: 0, crouch: 1, prone: 2 });

const smooth = (x) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

/** Peso del gesto `kind` a los t s (0 fuera, 1 con la mano en su sitio). */
export function tpInteractWeight(kind, t) {
  const g = TP_INTERACT[kind];
  if (!g || !(t >= 0) || t >= g.dur) return 0;
  return smooth(t / TP_INTERACT_FADE_S) * smooth((g.dur - t) / TP_INTERACT_FADE_S);
}

const _target = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _lat = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * @param {{ root: THREE.Object3D, bones: Map<string, THREE.Object3D>, leftHand: THREE.Object3D | null | undefined,
 *   rightHand?: THREE.Object3D | null }} deps
 */
export function createTpInteract({ root, bones, leftHand, rightHand = null }) {
  let kind = null;
  let t = -1;
  /** Lo que se toca de verdad (punto del mundo), si se sabe. */
  const touch = new THREE.Vector3();
  let hasTouch = false;
  let droneOn = false;
  let droneW = 0;
  /** El mando se pudo sostener en el último fotograma (no cuerpo a tierra ni bailando). */
  let droneShown = false;
  /** @type {THREE.Group | null} */
  let ctrl = null;
  return {
    /**
     * Empieza un gesto (los desconocidos no hacen nada). El mismo en marcha (enderezar a empujones) sigue arriba.
     * @param {string} k
     * @param {{ x: number, y: number, z: number } | null} [target] lo que se toca (mundo): la manija, la tapa, el objeto
     */
    play(k, target = null) {
      if (!TP_INTERACT[k]) return;
      if (kind === k && t >= 0) t = Math.min(t, TP_INTERACT_FADE_S);
      else t = 0;
      kind = k;
      hasTouch = Boolean(target) && Number.isFinite(target.x) && Number.isFinite(target.y) && Number.isFinite(target.z);
      if (hasTouch) touch.set(target.x, target.y, target.z);
    },
    /** Morir, subir a un vehículo, partida nueva: fuera (también el mando: un cuerpo caído no lo sostiene). */
    cancel() {
      kind = null;
      t = -1;
      hasTouch = false;
      droneOn = false;
      droneW = 0;
    },
    /** ¿Maneja un dron? (el mando en las manos). */
    setDrone(on) {
      droneOn = Boolean(on);
    },
    /** El mando ya está en las manos (el arma se guarda). */
    dronePiloting() {
      return droneW > 0.5 && droneShown;
    },
    step(dt) {
      droneW += ((droneOn ? 1 : 0) - droneW) * Math.min(1, dt * DRONE_RATE);
      if (droneW < 1e-3) droneW = 0;
      if (t < 0) return;
      t += dt;
      if (t >= TP_INTERACT[kind].dur) this.cancel();
    },
    /** Peso actual del gesto de la tecla E (0..1). */
    weight() {
      return kind ? tpInteractWeight(kind, t) : 0;
    },
    /**
     * La mano izquierda hacia su punto, con el peso del gesto (tras las manos del arma); y el mando del dron en las dos.
     * Devuelve el peso aplicado de la tecla E (el del dron: dronePiloting).
     * @param {boolean} allowed false bailando (emoteLayers) o sin poder usar las manos
     * @param {number} [stance] TP_STANCE
     * @param {number} [speed] m/s
     */
    apply(allowed, stance = TP_STANCE.stand, speed = 0) {
      const upper = bones.get('LeftArm');
      const lower = bones.get('LeftForeArm');
      this.applyDrone(allowed && stance !== TP_STANCE.prone);
      const w = allowed && stance !== TP_STANCE.prone && speed <= TP_INTERACT_MAX_SPEED && droneW < 0.05 ? this.weight() : 0;
      if (w < 0.01 || !leftHand || !upper || !lower) return 0;
      const g = TP_INTERACT[kind];
      root.updateWorldMatrix(true, false);
      root.localToWorld(_target.set(g.at[0], stance === TP_STANCE.crouch ? g.crouchY : g.at[1], g.at[2]));
      // Con lo que se toca de verdad a mano: el tronco se inclina lo que le falte al brazo, el hombro se adelanta y la
      // mano va a ese punto (si aun así no llega, el brazo queda estirado hacia él)
      if (hasTouch) {
        root.getWorldQuaternion(_q);
        _fwd.set(0, 0, 1).applyQuaternion(_q);
        upper.getWorldPosition(_shoulder);
        if (tpInteractTargetUsable(touch, _shoulder, _fwd)) {
          lower.getWorldPosition(_elbow);
          leftHand.getWorldPosition(_wrist);
          const armLength = _shoulder.distanceTo(_elbow) + _elbow.distanceTo(_wrist);
          const lean = tpInteractLean(_shoulder.distanceTo(touch), armLength, g.lean) * w;
          // En este esqueleto la columna va de abajo arriba Spine02 → Spine01 → Spine: se inclina desde abajo, que es
          // lo que adelanta el hombro
          const low = bones.get('Spine02') || bones.get('Spine01');
          if (lean > 0.005 && low) {
            _lat.set(1, 0, 0).applyQuaternion(_q);
            rotateBoneWorld(low, _lat, lean * 0.55);
            low.updateWorldMatrix(false, true);
            if (low !== bones.get('Spine01')) rotateBoneWorld(bones.get('Spine01'), _lat, lean * 0.45);
            low.updateWorldMatrix(false, true);
          }
          _target.copy(touch);
          protractToReach(bones, 'Left', leftHand, _target, SHOULDER_MAX * w);
        }
      }
      solveTwoBoneIK(upper, lower, leftHand, _target, w);
      return w;
    },
    /** El mando delante del pecho y cada mano en su empuñadura (con el peso del dron). */
    applyDrone(allowed) {
      const w = allowed ? droneW : 0;
      // (sin poder sostenerlo, el arma tampoco se guarda: dronePiloting)
      droneShown = w > 0.3;
      if (ctrl) ctrl.visible = droneShown;
      if (w < 0.01) return;
      if (!ctrl) {
        ctrl = createDroneController();
        ctrl.position.set(DRONE_AT[0], DRONE_AT[1], DRONE_AT[2]);
        ctrl.rotation.set(DRONE_TILT, Math.PI, 0, 'YXZ');
        root.add(ctrl);
        ctrl.visible = w > 0.3;
      }
      root.updateWorldMatrix(true, false);
      ctrl.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        const side = i ? 'Right' : 'Left';
        const hand = i ? rightHand : leftHand;
        const grip = i ? CONTROLLER_GRIPS.R : CONTROLLER_GRIPS.L;
        if (!hand) continue;
        ctrl.localToWorld(_grip.set(grip[0], grip[1] - 0.02, grip[2] + 0.01));
        solveTwoBoneIK(bones.get(side + 'Arm'), bones.get(side + 'ForeArm'), hand, _grip, w);
      }
    },
    /** Libera el mando. */
    dispose() {
      disposeDroneController(ctrl);
      ctrl = null;
    }
  };
}
