// client/js/player/tpInteract.js
// Gesto de las manos en tercera persona para lo que se hace con la tecla E (el de primera persona es fpInteract.js): la
// mano izquierda deja el guardamanos, se estira hacia la puerta, el vehículo volcado o el objeto del suelo y vuelve. Lo
// ven los demás al recoger o abrir un regalo (LOOT_PICKED y GIFT_OPENED traen quién fue) y el propio jugador en tercera
// persona. Una capa más del soldado (soldierAvatar.js, tras las manos del arma): bailando no se aplica (emoteLayers.js,
// capa 'interact'). Sin asignaciones por fotograma.

import * as THREE from 'three';
import { solveTwoBoneIK } from './boneIK.js';

/**
 * Cada gesto: duración (s) y adónde va la mano izquierda en el espacio del personaje (m: +X su izquierda, +Y arriba desde
 * los pies, +Z adelante).
 */
export const TP_INTERACT = Object.freeze({
  door: Object.freeze({ dur: 0.6, at: Object.freeze([0.16, 1.22, 0.5]) }),
  flip: Object.freeze({ dur: 1.2, at: Object.freeze([0.14, 1.1, 0.55]) }),
  loot: Object.freeze({ dur: 0.7, at: Object.freeze([0.12, 0.62, 0.45]) }),
  gift: Object.freeze({ dur: 0.8, at: Object.freeze([0.08, 0.66, 0.5]) }),
  crate: Object.freeze({ dur: 0.8, at: Object.freeze([0.1, 0.75, 0.5]) })
});
/** Subida y bajada de la mano (s). */
export const TP_INTERACT_FADE_S = 0.22;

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

/**
 * @param {{ root: THREE.Object3D, bones: Map<string, THREE.Object3D>, leftHand: THREE.Object3D | null | undefined }} deps
 */
export function createTpInteract({ root, bones, leftHand }) {
  let kind = null;
  let t = -1;
  return {
    /** Empieza un gesto (los desconocidos no hacen nada). */
    play(k) {
      if (!TP_INTERACT[k]) return;
      kind = k;
      t = 0;
    },
    /** Morir, subir a un vehículo, partida nueva: fuera. */
    cancel() {
      kind = null;
      t = -1;
    },
    step(dt) {
      if (t < 0) return;
      t += dt;
      if (t >= TP_INTERACT[kind].dur) this.cancel();
    },
    /** Peso actual (0..1). */
    weight() {
      return kind ? tpInteractWeight(kind, t) : 0;
    },
    /**
     * La mano izquierda hacia su punto, con el peso del gesto (tras las manos del arma). Devuelve el peso aplicado.
     * @param {boolean} allowed false bailando (emoteLayers) o sin poder usar las manos
     */
    apply(allowed) {
      const w = allowed ? this.weight() : 0;
      if (w < 0.01 || !leftHand) return 0;
      const upper = bones.get('LeftArm');
      const lower = bones.get('LeftForeArm');
      if (!upper || !lower) return 0;
      const at = TP_INTERACT[kind].at;
      root.updateWorldMatrix(true, false);
      root.localToWorld(_target.set(at[0], at[1], at[2]));
      solveTwoBoneIK(upper, lower, leftHand, _target, w);
      return w;
    }
  };
}
