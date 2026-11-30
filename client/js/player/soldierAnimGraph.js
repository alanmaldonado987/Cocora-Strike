// client/js/player/soldierAnimGraph.js
// Grafo de animación del soldado con Animouse (máquina de estados + blend trees sobre THREE.AnimationMixer).
//   loco   : LinearBlendTree idle (0 m/s) -> caminar (1.6) -> correr (5.6), mezclado por la velocidad real.
//            Caminar y correr van en el mismo SyncGroup: los pies quedan en fase durante toda la mezcla.
//   crouch : LinearBlendTree pose agachada quieta (0) -> andar agachado (1.4).
//   jump, swim, slide, dead: ClipState (jump/slide/dead de una sola pasada, quedan en el último fotograma).
// Los cambios de nodo son transiciones por evento con fundido; golpes y patadas siguen siendo acciones sueltas del
// mismo mixer (no pertenecen al grafo) que se superponen con más peso mientras duran.

import * as THREE from 'three';
import { AnimationMachine, ClipState, LinearBlendTree } from 'animouse';
import { SOLDIER_CLIPS, SOLDIER_NODES, LOCO_ANCHORS, CROUCH_ANCHORS, CROUCH_HOLD_CLIP, CROUCH_HOLD_AT_S } from './soldierClips.js';

export const GRAPH_FADE_S = 0.18;

const _poseClips = new WeakMap();

/** Clip de 1 s que mantiene la pose de `clip` en el segundo `atSeconds` (se cachea por clip de origen). */
export function createPoseClip(clip, atSeconds, name) {
  let byName = _poseClips.get(clip);
  if (!byName) _poseClips.set(clip, (byName = new Map()));
  const key = `${name}@${atSeconds}`;
  if (byName.has(key)) return byName.get(key);
  const t = Math.min(Math.max(0, atSeconds), clip.duration);
  const tracks = clip.tracks.map((track) => {
    const v = Array.from(track.createInterpolant().evaluate(t));
    return new track.constructor(track.name, [0, 1], [...v, ...v]);
  });
  const pose = new THREE.AnimationClip(name, 1, tracks);
  byName.set(key, pose);
  return pose;
}

/**
 * @param {THREE.AnimationMixer} mixer
 * @param {Map<string, THREE.AnimationClip>} clips clips del soldado por nombre
 */
export function createSoldierAnimGraph(mixer, clips) {
  const action = (name, loop, clip = clips.get(name)) => {
    if (!clip) throw new Error(`[soldierAnimGraph] falta el clip ${name}`);
    const a = mixer.clipAction(clip);
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    return a;
  };
  const crouchClip = clips.get(SOLDIER_CLIPS.crouch);
  const crouchHold = action(CROUCH_HOLD_CLIP, true, crouchClip && createPoseClip(crouchClip, CROUCH_HOLD_AT_S, CROUCH_HOLD_CLIP));

  const states = {
    [SOLDIER_NODES.loco]: new LinearBlendTree([
      { action: action(SOLDIER_CLIPS.idle, true), value: LOCO_ANCHORS.idle, isSynchronized: false },
      { action: action(SOLDIER_CLIPS.walk, true), value: LOCO_ANCHORS.walk },
      { action: action(SOLDIER_CLIPS.run, true), value: LOCO_ANCHORS.run }
    ]),
    [SOLDIER_NODES.crouch]: new LinearBlendTree([
      { action: crouchHold, value: CROUCH_ANCHORS.hold, isSynchronized: false },
      { action: action(SOLDIER_CLIPS.crouch, true), value: CROUCH_ANCHORS.walk }
    ]),
    [SOLDIER_NODES.jump]: new ClipState(action(SOLDIER_CLIPS.jump, false)),
    [SOLDIER_NODES.swim]: new ClipState(action(SOLDIER_CLIPS.swim, true)),
    [SOLDIER_NODES.slide]: new ClipState(action(SOLDIER_CLIPS.slide, false)),
    [SOLDIER_NODES.dead]: new ClipState(action(SOLDIER_CLIPS.dead, false))
  };
  for (const [name, state] of Object.entries(states)) state.name = name;
  const loco = states[SOLDIER_NODES.loco];
  const crouch = states[SOLDIER_NODES.crouch];
  loco.setBlend(0);
  crouch.setBlend(0);

  const machine = new AnimationMachine(loco, mixer);
  for (const [name, state] of Object.entries(states)) machine.addEventTransition(name, { to: state, duration: GRAPH_FADE_S });

  return {
    machine,
    states,
    /** Aplica la elección de pickSoldierClip: { node, blend, rate }. */
    apply(choice) {
      const state = states[choice.node] ?? loco;
      if (state === loco || state === crouch) {
        const blend = Number.isFinite(choice.blend) ? choice.blend : 0;
        if (state.blendValue !== blend) state.setBlend(blend);
      }
      const rate = Number.isFinite(choice.rate) && choice.rate >= 0 ? choice.rate : 1;
      if (state.timeScale !== rate) state.timeScale = rate;
      if (machine.currentState !== state) machine.handleEvent(state.name);
    },
    /** Avanza el grafo y el mixer (sustituye a mixer.update). */
    update(dt) {
      machine.update(Number.isFinite(dt) && dt > 0 ? dt : 0);
    },
    get node() {
      return machine.currentState.name;
    }
  };
}
