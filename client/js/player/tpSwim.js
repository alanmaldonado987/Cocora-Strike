// client/js/player/tpSwim.js
// Nadar en tercera persona (lo mismo para el jugador local y para los demás: sale del moveMode de las instantáneas),
// sobre los clips de soldierClips.js (crol ual_swim_fwd y flotar Swim_Idle) y el arma guardada de soldierAvatar.js:
//  - Crol: el clip deja el cuerpo casi entero sobre el agua; se baja a ras (SWIM_CRAWL_SINK) y se cabecea la cadera
//    (SWIM_CRAWL_PITCH) para que la cabeza siga fuera y los pies se hundan un poco: el cuerpo, horizontal en la superficie.
//  - Flotando quieto (vertical): sube y baja despacio con el agua.
//  - Salir trepando (vault justo después de nadar, shared/physics/playerController.js): las dos manos se apoyan en la
//    orilla o la baranda (su altura con el muestreador del suelo) y el tronco se echa adelante mientras el cuerpo sube;
//    al pasar por encima las manos se sueltan.
// Sin asignaciones por fotograma.

import * as THREE from 'three';
import { MOVE_MODE } from '../../../shared/config.js';
import { SOLDIER_NODES } from './soldierClips.js';
import { solveTwoBoneIK, rotateBoneWorld, swingElbowToPole } from './boneIK.js';

/** Lo que se hunde el cuerpo a crol respecto a la pose del clip (m) y el cabeceo de la cadera (rad, cabeza arriba). */
export const SWIM_CRAWL_SINK = 0.17;
export const SWIM_CRAWL_PITCH = 0.12;
/**
 * Crol de Meshy (anim_nado_superficie_corriente, parkourClips.js): trae el cuerpo ya horizontal y la cadera a 0,45 m de
 * los pies, así que con los pies flotando (SWIM_CONFIG.floatDepth bajo la superficie) quedaba entero bajo el agua. Se
 * sube (hundimiento negativo) para que la cabeza y la espalda queden a ras, y apenas se cabecea.
 */
export const SWIM_CRAWL_SINK_MESHY = -0.75;
export const SWIM_CRAWL_PITCH_MESHY = 0.04;
/** Flotando quieto: amplitud (m) y ritmo (rad/s) del vaivén con el agua. */
export const SWIM_FLOAT_BOB = 0.035;
const SWIM_FLOAT_RATE = 1.7;
/** Trepada en tercera persona (s) y cuánto se echa adelante el tronco al empujar (rad). */
export const SWIM_CLIMB_TP_S = 0.8;
const CLIMB_LEAN = 0.38;
/** Sin muestreador del suelo, la orilla se supone a esta altura sobre los pies flotando (m). */
const CLIMB_LEDGE_FALLBACK = 1.65;
/** Manos en la orilla: delante de los hombros y separadas (m). */
const CLIMB_HAND_FWD = 0.42;
const CLIMB_HAND_SIDE = 0.22;

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const _p = new THREE.Vector3();
const _pole = new THREE.Vector3();
const SIDES = Object.freeze([
  Object.freeze({ s: -1, arm: 'LeftArm', fore: 'LeftForeArm', hand: 'LeftHand' }),
  Object.freeze({ s: 1, arm: 'RightArm', fore: 'RightForeArm', hand: 'RightHand' })
]);

/**
 * @param {{ root: THREE.Object3D, bones: Map<string, THREE.Object3D>, meshyCrawl?: boolean }} rig meshyCrawl: el crol es
 *   el de Meshy (soldierAnimGraph.js lo elige si cargó)
 */
export function createTpSwim({ root, bones, meshyCrawl = false }) {
  const crawlSink = meshyCrawl ? SWIM_CRAWL_SINK_MESHY : SWIM_CRAWL_SINK;
  const crawlPitch = meshyCrawl ? SWIM_CRAWL_PITCH_MESHY : SWIM_CRAWL_PITCH;
  const st = {
    crawl: 0, // 0..1 mezcla del crol (cuerpo horizontal)
    float: 0, // 0..1 flotando quieto
    clock: 0,
    wasSwim: false,
    climbT: -1, // 0..1 de la trepada; -1 sin trepada
    anchors: [new THREE.Vector3(), new THREE.Vector3()],
    anchored: false
  };
  const hips = bones.get('Hips');

  return {
    /**
     * Avanza el estado y devuelve cuánto se desplaza el cuerpo en vertical (m) este fotograma.
     * @param {number} dt
     * @param {string} node nodo del grafo (SOLDIER_NODES)
     * @param {string} moveMode
     */
    step(dt, node, moveMode) {
      const crawling = node === SOLDIER_NODES.swimFwd;
      const floating = node === SOLDIER_NODES.swim;
      const k = 1 - Math.exp(-dt * 6);
      st.crawl += ((crawling ? 1 : 0) - st.crawl) * k;
      st.float += ((floating ? 1 : 0) - st.float) * k;
      st.clock += dt;
      // Del agua a saltar el borde: trepada
      if (st.wasSwim && moveMode === MOVE_MODE.VAULT) {
        st.climbT = 0;
        st.anchored = false;
      }
      st.wasSwim = crawling || floating;
      if (st.climbT >= 0) {
        st.climbT += dt / SWIM_CLIMB_TP_S;
        if (st.climbT >= 1 || st.wasSwim) st.climbT = -1;
      }
      // Al crol, a ras; flotando, sube y baja (el crol también algo, más rápido, con la brazada)
      return -crawlSink * st.crawl + Math.sin(st.clock * SWIM_FLOAT_RATE) * SWIM_FLOAT_BOB * st.float + Math.sin(st.clock * 4.7) * 0.015 * st.crawl;
    },

    /** ¿Está trepando para salir del agua? (el arma sigue guardada hasta acabar) */
    climbing() {
      return st.climbT >= 0;
    },

    /**
     * Cuerpo horizontal a ras con la cabeza fuera: cabeceo de la cadera (gira todo el esqueleto).
     * @param {THREE.Vector3} lateral eje lateral del cuerpo en el mundo
     */
    applyBody(lateral) {
      if (st.crawl < 0.001 || !hips) return;
      rotateBoneWorld(hips, lateral, -crawlPitch * st.crawl);
    },

    /**
     * Manos en la orilla al salir trepando. Después de la pose del clip y de la mirada.
     * @param {THREE.Vector3} lateral
     * @param {THREE.Vector3} forward
     * @param {THREE.Vector3} up
     * @param {((x: number, z: number, maxY: number) => number) | null} sampler suelo (soldierAvatar setSoldierGroundSampler)
     */
    applyClimb(lateral, forward, up, sampler) {
      if (st.climbT < 0) return;
      const t = st.climbT;
      // Primer fotograma: dónde se apoyan las manos (fijas en el mundo mientras el cuerpo sube y pasa)
      if (!st.anchored) {
        st.anchored = true;
        root.updateWorldMatrix(true, false);
        root.getWorldPosition(_p);
        let ledge = _p.y + CLIMB_LEDGE_FALLBACK;
        if (sampler && root.parent?.isScene) {
          const fx = _p.x + forward.x * (CLIMB_HAND_FWD + 0.25);
          const fz = _p.z + forward.z * (CLIMB_HAND_FWD + 0.25);
          const g = sampler(fx, fz, _p.y + 3.2);
          // La orilla al alcance (entre el agua y algo más de un metro por encima)
          if (Number.isFinite(g) && g > _p.y + 1.1 && g < _p.y + 3) ledge = g;
        }
        for (let i = 0; i < 2; i++) {
          st.anchors[i]
            .copy(_p)
            .addScaledVector(forward, CLIMB_HAND_FWD)
            .addScaledVector(lateral, SIDES[i].s * CLIMB_HAND_SIDE);
          st.anchors[i].y = ledge + 0.04;
        }
      }
      // Suben a la orilla (0..0,18), apoyadas empujando (..0,7) y se sueltan
      const w = smooth(t / 0.18) * (1 - smooth((t - 0.7) / 0.3));
      if (w < 0.001) return;
      // El tronco se echa adelante sobre las manos mientras empuja
      const lean = CLIMB_LEAN * w;
      rotateBoneWorld(bones.get('Spine'), lateral, lean * 0.4);
      rotateBoneWorld(bones.get('Spine01'), lateral, lean * 0.35);
      rotateBoneWorld(bones.get('Spine02'), lateral, lean * 0.25);
      root.getWorldPosition(_p);
      for (let i = 0; i < 2; i++) {
        const sd = SIDES[i];
        const arm = bones.get(sd.arm);
        const fore = bones.get(sd.fore);
        const hand = bones.get(sd.hand);
        if (!arm || !fore || !hand) continue;
        solveTwoBoneIK(arm, fore, hand, st.anchors[i], w);
        // Codos hacia fuera y atrás (empujando hacia abajo)
        _pole.copy(_p).addScaledVector(up, 1.1).addScaledVector(forward, -0.5).addScaledVector(lateral, sd.s * 0.6);
        swingElbowToPole(arm, fore, hand, _pole, w);
      }
    },

    /** Para pruebas y el arnés. */
    state: st
  };
}
