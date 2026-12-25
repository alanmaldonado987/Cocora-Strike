// client/js/player/soldierAnimGraph.js
// Grafo de animación del soldado con Animouse (máquina de estados + blend trees sobre THREE.AnimationMixer).
//   loco   : LinearBlendTree correr atrás (-5.6) <- caminar atrás (-1.6) <- idle (0) -> caminar (1.6) -> correr (5.6),
//            mezclado por la velocidad real (negativa al retroceder: los clips de reversa son los mismos invertidos).
//            Caminar y correr van en el mismo SyncGroup: los pies quedan en fase durante toda la mezcla.
//   crouch : LinearBlendTree agachado atrás (-1.4) <- pose agachada quieta (0) -> andar agachado (1.4).
//   jump, swim, slide, dead: ClipState (jump/slide/dead de una sola pasada, quedan en el último fotograma).
//   Con el paquete de Meshy (parkourClips.js): sprint (6.4) al final de loco, vault / vaultHood / vaultWindow (saltos de
//   obstáculos, una pasada), coverLow (cubierto agachado) y el salto y el nado de Meshy en jump, swim y swimFwd. Sin él,
//   los saltos usan jump y la cobertura, crouch.
//   air    : (con el paquete) LinearBlendTree de tres poses del salto de Meshy por la velocidad vertical: cayendo (-6)
//            <- arriba (0) -> subiendo (4). jump queda para el despegue (jumpPhases.js).
// Los cambios de nodo son transiciones por evento con fundido; golpes y patadas siguen siendo acciones sueltas del
// mismo mixer (no pertenecen al grafo) que se superponen con más peso mientras duran.

import * as THREE from 'three';
import { AnimationMachine, ClipState, LinearBlendTree, PolarBlendTree } from 'animouse';
import {
  SOLDIER_CLIPS,
  SOLDIER_NODES,
  LOCO_ANCHORS,
  CROUCH_ANCHORS,
  CROUCH_HOLD_CLIP,
  CROUCH_HOLD_AT_S,
  PRONE_HOLD_CLIP,
  PRONE_ANCHORS,
  IDLE_CALM_CLIP,
  LOCO_GAITS,
  hasUalLoco,
  gaitRate,
  hasLoco8,
  loco8ClipName,
  loco8Radius,
  LOCO8_DIRS,
  LOCO8_GAIT_KEYS,
  LOCO8_GAIT,
  hasCrouch8,
  crouch8Rate,
  LOCO8_CROUCH_SKIP,
  DEATH_NODE_CLIP,
  crouch8Radius,
  loco8SnapAzimuth
} from './soldierClips.js';
import { JUMP_AIR_POSES, JUMP_AIR_CLIPS, AIR_ANCHORS } from './jumpPhases.js';

export const GRAPH_FADE_S = 0.18;
/** Fundidos del salto (s): el despegue y el aterrizaje entran rápido (responden al botón y al suelo); el aire, suave. */
export const JUMP_FADE_S = Object.freeze({ takeoff: 0.08, air: 0.14, land: 0.08 });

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

const _reversedClips = new WeakMap();

/**
 * El mismo clip reproducido al revés (para retroceder): Animouse no admite timeScale negativo, así que el sentido
 * va en las claves. Cada pista invierte el orden de sus fotogramas y sus tiempos (t' = duración - t).
 */
export function createReversedClip(clip, name = `${clip.name}_reverse`) {
  const cached = _reversedClips.get(clip);
  if (cached) return cached;
  const d = clip.duration;
  const tracks = clip.tracks.map((track) => {
    const n = track.times.length;
    const stride = track.values.length / n;
    const times = new Float32Array(n);
    const values = new track.values.constructor(track.values.length);
    for (let i = 0; i < n; i++) {
      const src = n - 1 - i;
      times[i] = d - track.times[src];
      for (let c = 0; c < stride; c++) values[i * stride + c] = track.values[src * stride + c];
    }
    return new track.constructor(track.name, times, values);
  });
  const rev = new THREE.AnimationClip(name, d, tracks);
  _reversedClips.set(clip, rev);
  return rev;
}

/**
 * @param {THREE.AnimationMixer} mixer
 * @param {Map<string, THREE.AnimationClip>} clips clips del soldado por nombre
 */
const VAULT_NODES = new Set([SOLDIER_NODES.vault, SOLDIER_NODES.vaultHood, SOLDIER_NODES.vaultWindow]);
/** Fundido de entrada a un salto de obstáculo (s). */
export const VAULT_FADE_S = 0.08;
/** Lo más rápido que gira la dirección de avance de la locomoción en 8 direcciones (rad/s): media vuelta en ~0,22 s. */
export const LOCO8_TURN_RATE = 14;

export function createSoldierAnimGraph(mixer, clips) {
  const action = (name, loop, clip = clips.get(name)) => {
    if (!clip) throw new Error(`[soldierAnimGraph] falta el clip ${name}`);
    const a = mixer.clipAction(clip);
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    return a;
  };
  const reversed = (name) => {
    const clip = clips.get(name);
    if (!clip) throw new Error(`[soldierAnimGraph] falta el clip ${name}`);
    return action(`${name}_reverse`, true, createReversedClip(clip));
  };
  const crouchClip = clips.get(SOLDIER_CLIPS.crouch);
  const crouchHold = action(CROUCH_HOLD_CLIP, true, crouchClip && createPoseClip(crouchClip, CROUCH_HOLD_AT_S, CROUCH_HOLD_CLIP));

  // Reposo tranquilo: el primer instante de Idle (es también su último: el giro completo enlaza sin salto)
  const idleClip = clips.get(SOLDIER_CLIPS.idle);
  const idleCalm = action(IDLE_CALM_CLIP, true, idleClip && createPoseClip(idleClip, 0, IDLE_CALM_CLIP));
  const idleLookAction = action(SOLDIER_CLIPS.idle, false);

  const has = (name) => clips.has(name);
  // Juego de clips de locomoción (soldierClips.js LOCO_GAITS): los de la Universal Animation Library si cargaron los tres
  // (sus zancadas calzan con las velocidades del juego); si no, los de siempre
  // Con el paquete en 8 direcciones (hasLoco8) el árbol es polar, por dirección y velocidad, y manda sobre los demás
  const loco8 = hasLoco8(clips);
  const crouch8 = hasCrouch8(clips);
  const ualLoco = hasUalLoco(clips);
  const gait = loco8 ? LOCO8_GAIT : ualLoco ? LOCO_GAITS.ual : LOCO_GAITS.legacy;
  const walkClip = ualLoco ? SOLDIER_CLIPS.locoWalk : SOLDIER_CLIPS.walk;
  const runClip = ualLoco ? SOLDIER_CLIPS.locoJog : SOLDIER_CLIPS.run;
  const sprintClip = ualLoco ? SOLDIER_CLIPS.locoSprint : SOLDIER_CLIPS.sprint;
  const locoAnchors = [
    { action: reversed(runClip), value: -gait.run.speed },
    { action: reversed(walkClip), value: -gait.walk.speed },
    { action: idleCalm, value: LOCO_ANCHORS.idle, isSynchronized: false },
    { action: action(walkClip, true), value: gait.walk.speed },
    { action: action(runClip, true), value: gait.run.speed }
  ];
  // Sprint: torso adelantado y zancada atlética por encima de correr (en fase con los demás)
  if (has(sprintClip)) locoAnchors.push({ action: action(sprintClip, true), value: gait.sprint.speed });
  // Salto: el de Meshy si cargó (con el aire de abajo, solo su despegue; jumpPhases.js)
  const jumpAction = action(has(SOLDIER_CLIPS.jumpAir) ? SOLDIER_CLIPS.jumpAir : SOLDIER_CLIPS.jump, false);
  const states = {
    [SOLDIER_NODES.loco]: loco8
      ? new PolarBlendTree(
          LOCO8_GAIT_KEYS.flatMap((g, ring) =>
            LOCO8_DIRS.map(([d, deg]) => ({ action: action(loco8ClipName(g, d), true), radius: ring + 1, azimuth: (deg * Math.PI) / 180 }))
          ),
          { action: idleCalm, isSynchronized: false }
        )
      : new LinearBlendTree(locoAnchors),
    // Agachado: en 8 direcciones si cargó el paquete (un anillo y el reposo agachado en el centro); si no, de frente
    [SOLDIER_NODES.crouch]: crouch8
      ? new PolarBlendTree(
          LOCO8_DIRS.filter(([d]) => !LOCO8_CROUCH_SKIP.has(d)).map(([d, deg]) => ({ action: action(loco8ClipName('crouch', d), true), radius: 1, azimuth: (deg * Math.PI) / 180 })),
          { action: crouchHold, isSynchronized: false }
        )
      : new LinearBlendTree([
          { action: reversed(SOLDIER_CLIPS.crouch), value: -CROUCH_ANCHORS.walk },
          { action: crouchHold, value: CROUCH_ANCHORS.hold, isSynchronized: false },
          { action: action(SOLDIER_CLIPS.crouch, true), value: CROUCH_ANCHORS.walk }
        ]),
    // Salto: el de Meshy (despegue, aire y primer apoyo) si cargó
    [SOLDIER_NODES.jump]: new ClipState(jumpAction),
    // Flotar quieto: pataleo y manos remando de Meshy si cargó
    [SOLDIER_NODES.swim]: new ClipState(action(has(SOLDIER_CLIPS.swimTread) ? SOLDIER_CLIPS.swimTread : SOLDIER_CLIPS.swim, true)),
    [SOLDIER_NODES.slide]: new ClipState(action(SOLDIER_CLIPS.slide, false)),
    [SOLDIER_NODES.dead]: new ClipState(action(SOLDIER_CLIPS.dead, false)),
    [SOLDIER_NODES.idleLook]: new ClipState(idleLookAction)
  };
  // Brazada (Universal Animation Library, opcional: sin ella se nada de pie con Swim_Idle)
  // (el crol de Meshy, con el cuerpo ya horizontal, manda si cargó)
  if (has(SOLDIER_CLIPS.swimCrawl)) states[SOLDIER_NODES.swimFwd] = new ClipState(action(SOLDIER_CLIPS.swimCrawl, true));
  else if (has(SOLDIER_CLIPS.swimFwd)) states[SOLDIER_NODES.swimFwd] = new ClipState(action(SOLDIER_CLIPS.swimFwd, true));
  // Saltos de obstáculos y cobertura baja (paquete de Meshy, opcional)
  if (has(SOLDIER_CLIPS.vaultWall)) states[SOLDIER_NODES.vault] = new ClipState(action(SOLDIER_CLIPS.vaultWall, false));
  if (has(SOLDIER_CLIPS.vaultCar)) states[SOLDIER_NODES.vaultHood] = new ClipState(action(SOLDIER_CLIPS.vaultCar, false));
  if (has(SOLDIER_CLIPS.vaultWindow)) states[SOLDIER_NODES.vaultWindow] = new ClipState(action(SOLDIER_CLIPS.vaultWindow, false));
  if (has(SOLDIER_CLIPS.coverLow)) states[SOLDIER_NODES.coverLow] = new ClipState(action(SOLDIER_CLIPS.coverLow, true));
  if (has(SOLDIER_CLIPS.coverWall)) states[SOLDIER_NODES.coverWall] = new ClipState(action(SOLDIER_CLIPS.coverWall, true));
  if (has(SOLDIER_CLIPS.coverWallMirror)) states[SOLDIER_NODES.coverWallMirror] = new ClipState(action(SOLDIER_CLIPS.coverWallMirror, true));
  // Muertes según de dónde viene el tiro (paquete de Mixamo, opcionales): una pasada, quedan tendidas
  const deathActions = new Map();
  deathActions.set(states[SOLDIER_NODES.dead], mixer.existingAction(clips.get(SOLDIER_CLIPS.dead)));
  for (const [node, clipName] of Object.entries(DEATH_NODE_CLIP)) {
    if (!has(clipName)) continue;
    const a = action(clipName, false);
    states[node] = new ClipState(a);
    deathActions.set(states[node], a);
  }
  const landAction = has(SOLDIER_CLIPS.land) ? action(SOLDIER_CLIPS.land, false) : null;
  if (landAction) states[SOLDIER_NODES.land] = new ClipState(landAction);
  // Aire (jumpPhases.js): tres instantes del salto de Meshy (cayendo, arriba, subiendo) mezclados por la velocidad
  // vertical. Sin el paquete, el aire es el mismo clip de saltar
  if (has(SOLDIER_CLIPS.jumpAir)) {
    const src = clips.get(SOLDIER_CLIPS.jumpAir);
    const pose = (key) => ({ action: action(JUMP_AIR_CLIPS[key], true, createPoseClip(src, JUMP_AIR_POSES[key], JUMP_AIR_CLIPS[key])), value: AIR_ANCHORS[key], isSynchronized: false });
    states[SOLDIER_NODES.air] = new LinearBlendTree([pose('fall'), pose('apex'), pose('rise')]);
  }
  // Arrodillarse junto al arma emplazada (clip opcional: si no cargó, el agachado quieto hace de reposo)
  if (clips.has(SOLDIER_CLIPS.kneelDown)) states[SOLDIER_NODES.kneel] = new ClipState(action(SOLDIER_CLIPS.kneelDown, false));
  // Cuerpo a tierra (clips opcionales: si no cargaron, hace de reposo el agachado)
  if (clips.has(SOLDIER_CLIPS.proneIdle) && clips.has(SOLDIER_CLIPS.proneCrawl)) {
    const proneHold = action(PRONE_HOLD_CLIP, true, createPoseClip(clips.get(SOLDIER_CLIPS.proneIdle), 0, PRONE_HOLD_CLIP));
    states[SOLDIER_NODES.prone] = new LinearBlendTree([
      { action: reversed(SOLDIER_CLIPS.proneCrawl), value: -PRONE_ANCHORS.crawl },
      { action: proneHold, value: PRONE_ANCHORS.hold, isSynchronized: false },
      { action: action(SOLDIER_CLIPS.proneCrawl, true), value: PRONE_ANCHORS.crawl }
    ]);
  }
  for (const [name, state] of Object.entries(states)) state.name = name;
  const loco = states[SOLDIER_NODES.loco];
  const crouch = states[SOLDIER_NODES.crouch];
  const prone = states[SOLDIER_NODES.prone] || null;
  const air = states[SOLDIER_NODES.air] || null;
  if (loco8) loco.setBlend(0, 0);
  else loco.setBlend(0);
  if (crouch8) crouch.setBlend(0, 0);
  else crouch.setBlend(0);
  prone?.setBlend(0);
  air?.setBlend(AIR_ANCHORS.rise);

  // Dirección de avance de la mezcla polar (rad hacia la izquierda desde el frente): la que se dibuja y la pedida
  let locoAz = 0;
  let locoAzTarget = 0;
  let locoRadius = 0;
  let crouchRadius = 0;
  let locoResidual = 0;

  const machine = new AnimationMachine(loco, mixer);
  const fadeOf = (name) =>
    name === SOLDIER_NODES.jump
      ? JUMP_FADE_S.takeoff
      : name === SOLDIER_NODES.air
        ? JUMP_FADE_S.air
        : name === SOLDIER_NODES.land
          ? JUMP_FADE_S.land
          : GRAPH_FADE_S;
  // Tirarse al suelo dura lo que la transición de la simulación (proneTransitionSec): fundido más largo
  for (const [name, state] of Object.entries(states)) {
    // (los saltos de obstáculos duran ~0,5 s: entran casi de golpe para que el clip mande desde el despegue)
    machine.addEventTransition(name, { to: state, duration: name === SOLDIER_NODES.prone ? 0.4 : VAULT_NODES.has(name) ? VAULT_FADE_S : fadeOf(name) });
  }

  return {
    machine,
    states,
    /** Zancada de los clips de locomoción en uso (LOCO_GAITS): para el balanceo del arma al ritmo de los pies. */
    gait,
    /** ¿Locomoción en 8 direcciones? (el avatar no gira entonces las piernas hacia el avance). */
    loco8,
    /** Lo mismo agachado. */
    crouch8,
    /**
     * Ángulo (rad, hacia la izquierda) entre la dirección de avance real y la del clip en uso: distinto de 0 solo en las
     * costuras del paquete (soldierClips.js LOCO8_SEAMS). El avatar gira las piernas ese ángulo y el tronco al revés.
     */
    get residual() {
      return locoResidual;
    },
    /**
     * Aplica la elección de pickSoldierClip: { node, blend, rate }. dir = -1 al retroceder: la mezcla pasa a las
     * anclas negativas (clips invertidos) con el mismo ritmo.
     */
    apply(choice, dir = 1, move = null) {
      const state =
        states[choice.node] ??
        (choice.node === SOLDIER_NODES.swimFwd
          ? states[SOLDIER_NODES.swim]
          : choice.node === SOLDIER_NODES.kneel || choice.node === SOLDIER_NODES.prone || choice.node === SOLDIER_NODES.coverLow
            ? crouch
            : choice.node === SOLDIER_NODES.coverWall || choice.node === SOLDIER_NODES.coverWallMirror || choice.node === SOLDIER_NODES.land
              ? loco
            : VAULT_NODES.has(choice.node) || choice.node === SOLDIER_NODES.air
              ? states[SOLDIER_NODES.jump]
              : loco);
      let polarRate = -1;
      locoResidual = 0;
      if ((state === loco && loco8) || (state === crouch && crouch8)) {
        // Mezcla polar: hacia dónde se avanza respecto de la vista (move: velocidad al frente y a la izquierda, m/s) y
        // a qué velocidad. Sin move, al frente (o atrás con dir < 0)
        const own = choice.node === (state === loco ? SOLDIER_NODES.loco : SOLDIER_NODES.crouch);
        const speed = own ? Math.abs(Number.isFinite(choice.blend) ? choice.blend : 0) : 0;
        // (casi quieto la dirección no se sabe: se conserva la última; el giro hacia la nueva lo da update, poco a poco)
        // (fuera de las costuras del paquete: loco8SnapAzimuth)
        if (move && Math.hypot(move.fwd, move.side) > 0.2) {
          const raw = Math.atan2(move.side, move.fwd);
          locoAzTarget = loco8SnapAzimuth(raw, locoAzTarget);
          // Lo que falta hasta la dirección real (solo dentro de una costura): el avatar gira las piernas ese ángulo
          locoResidual = Math.atan2(Math.sin(raw - locoAzTarget), Math.cos(raw - locoAzTarget));
        }
        else if (!move) locoAzTarget = dir < 0 ? Math.PI : 0;
        // Arrancando desde quieto no hay giro que hacer: la dirección entra de una vez
        if (state.blendValue.radius < 0.05) locoAz = locoAzTarget;
        if (state === loco) {
          locoRadius = loco8Radius(speed, gait);
          if (own) polarRate = gaitRate(gait, speed);
        } else {
          crouchRadius = crouch8Radius(speed);
          if (own) polarRate = crouch8Rate(speed);
        }
        state.setBlend(locoAz, state === loco ? locoRadius : crouchRadius);
      } else if (state === loco || state === crouch || state === prone || state === air) {
        // (la mezcla del aire es la velocidad vertical: retroceder no la invierte)
        const blend = (Number.isFinite(choice.blend) ? choice.blend : 0) * (dir < 0 && state !== air ? -1 : 1);
        if (state.blendValue !== blend) state.setBlend(blend);
      }
      // (un salto sin su clip usa el de saltar a su ritmo de siempre; la locomoción, el de la zancada de sus clips)
      const rate =
        polarRate >= 0
          ? polarRate
          : state === loco && choice.node === SOLDIER_NODES.loco
          ? gaitRate(gait, Math.abs(Number.isFinite(choice.blend) ? choice.blend : 0))
          : !states[choice.node] && VAULT_NODES.has(choice.node) ? 1 : Number.isFinite(choice.rate) && choice.rate >= 0 ? choice.rate : 1;
      if (state.timeScale !== rate) state.timeScale = rate;
      if (machine.currentState !== state) {
        // (cada vez desde el principio)
        if (state === states[SOLDIER_NODES.idleLook]) idleLookAction.reset();
        else if (landAction && state === states[SOLDIER_NODES.land]) landAction.reset();
        else if (state === states[SOLDIER_NODES.jump]) jumpAction.reset();
        else if (deathActions.has(state)) deathActions.get(state)?.reset();
        machine.handleEvent(state.name);
      }
    },
    /** Avanza el grafo y el mixer (sustituye a mixer.update). */
    update(dt) {
      const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
      // Cambio de dirección en la mezcla polar: gira por el camino corto a LOCO8_TURN_RATE (de izquierda a derecha pasa por
      // el frente o por atrás en vez de saltar de un clip a su contrario)
      if ((loco8 || crouch8) && locoAz !== locoAzTarget) {
        const d = Math.atan2(Math.sin(locoAzTarget - locoAz), Math.cos(locoAzTarget - locoAz));
        const max = LOCO8_TURN_RATE * step;
        locoAz = Math.abs(d) <= max ? locoAzTarget : locoAz + Math.sign(d) * max;
        if (machine.currentState === loco && loco8) loco.setBlend(locoAz, locoRadius);
        else if (machine.currentState === crouch && crouch8) crouch.setBlend(locoAz, crouchRadius);
      }
      machine.update(step);
    },
    get node() {
      return machine.currentState.name;
    }
  };
}
