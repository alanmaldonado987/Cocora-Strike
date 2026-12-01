// Grafo de animación del soldado (Animouse): blend trees por velocidad, fase sincronizada y estados de una pasada
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSoldierAnimGraph, createPoseClip, GRAPH_FADE_S } from '../client/js/player/soldierAnimGraph.js';
import { pickSoldierClip, SOLDIER_CLIPS, SOLDIER_NODES, CROUCH_HOLD_CLIP } from '../client/js/player/soldierClips.js';
import { PLAYER_STATE, MOVE_MODE } from '../shared/config.js';

/** Esqueleto mínimo y clips sintéticos con las duraciones reales del GLB. */
function rig() {
  const root = new THREE.Object3D();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  root.add(hips);
  const durations = {
    [SOLDIER_CLIPS.idle]: 4, [SOLDIER_CLIPS.walk]: 1.17, [SOLDIER_CLIPS.run]: 0.73, [SOLDIER_CLIPS.crouch]: 1.13,
    [SOLDIER_CLIPS.jump]: 2.03, [SOLDIER_CLIPS.swim]: 3, [SOLDIER_CLIPS.dead]: 2.97, [SOLDIER_CLIPS.slide]: 1.5,
    [SOLDIER_CLIPS.punchLeft]: 1.73
  };
  const clips = new Map();
  let i = 0;
  for (const [name, d] of Object.entries(durations)) {
    const k = ++i;
    clips.set(name, new THREE.AnimationClip(name, d, [
      new THREE.NumberKeyframeTrack('Hips.position[x]', [0, d], [k, k + d])
    ]));
  }
  const mixer = new THREE.AnimationMixer(root);
  return { root, hips, mixer, clips, graph: createSoldierAnimGraph(mixer, clips) };
}

const weightOf = (mixer, clips, name) => mixer.existingAction(clips.get(name))?.weight ?? 0;
const choice = (state, mode, opts) => pickSoldierClip({}, state, mode, opts);

function run(graph, c, seconds, dt = 1 / 60) {
  for (let t = 0; t < seconds; t += dt) {
    graph.apply(c);
    graph.update(dt);
  }
}

test('grafo: a mitad de camino entre caminar y correr mezcla ambos al 50 % y deja idle en 0', () => {
  const { graph, mixer, clips } = rig();
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.WALK, { horizSpeed: 3.6 }), 0.5);
  assert.equal(graph.node, SOLDIER_NODES.loco);
  assert.ok(Math.abs(weightOf(mixer, clips, SOLDIER_CLIPS.walk) - 0.5) < 1e-6);
  assert.ok(Math.abs(weightOf(mixer, clips, SOLDIER_CLIPS.run) - 0.5) < 1e-6);
  assert.equal(weightOf(mixer, clips, SOLDIER_CLIPS.idle), 0);
});

test('grafo: caminar y correr avanzan en la misma fase (pies sincronizados)', () => {
  const { graph, mixer, clips } = rig();
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.WALK, { horizSpeed: 2.5 }), 1.3);
  const w = mixer.existingAction(clips.get(SOLDIER_CLIPS.walk));
  const r = mixer.existingAction(clips.get(SOLDIER_CLIPS.run));
  const phase = (a) => (a.time / a.getClip().duration) % 1;
  assert.ok(Math.abs(phase(w) - phase(r)) < 0.02, `fases ${phase(w)} vs ${phase(r)}`);
});

test('grafo: acelerar de idle a correr no reinicia los clips ni produce saltos de peso', () => {
  const { graph, mixer, clips } = rig();
  let prevWalk = 0;
  for (let v = 0; v <= 6; v += 0.05) {
    graph.apply(choice(PLAYER_STATE.GROUND, v > 4 ? MOVE_MODE.SPRINT : MOVE_MODE.WALK, { horizSpeed: v }));
    graph.update(1 / 60);
    const wk = weightOf(mixer, clips, SOLDIER_CLIPS.walk);
    assert.ok(Math.abs(wk - prevWalk) < 0.05, `salto de peso a ${v.toFixed(2)} m/s`);
    prevWalk = wk;
  }
  assert.equal(graph.node, SOLDIER_NODES.loco, 'cambiar de modo caminar->correr no cambia de nodo');
});

test('grafo: agachado quieto usa la pose congelada y al andar mezcla con el clip agachado', () => {
  const { graph, mixer, clips } = rig();
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_IDLE), GRAPH_FADE_S + 0.1);
  assert.equal(graph.node, SOLDIER_NODES.crouch);
  const hold = mixer._actions.find((a) => a.getClip().name === CROUCH_HOLD_CLIP);
  assert.ok(hold && Math.abs(hold.weight - 1) < 1e-6);
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_WALK, { horizSpeed: 0.7 }), 0.2);
  assert.ok(Math.abs(weightOf(mixer, clips, SOLDIER_CLIPS.crouch) - 0.5) < 1e-6);
});

test('grafo: la pose congelada reproduce el clip original en ese instante', () => {
  const src = new THREE.AnimationClip('c', 2, [new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 2], [0, 10])]);
  const pose = createPoseClip(src, 0.35, 'hold');
  assert.equal(pose.duration, 1);
  assert.deepEqual(Array.from(pose.tracks[0].values), [1.75, 1.75]);
  assert.equal(createPoseClip(src, 0.35, 'hold'), pose, 'se cachea por clip de origen');
});

test('grafo: morir queda en el último fotograma y revivir vuelve a la locomoción', () => {
  const { graph, mixer, clips } = rig();
  run(graph, choice(PLAYER_STATE.DEAD, MOVE_MODE.IDLE), 4);
  const dead = mixer.existingAction(clips.get(SOLDIER_CLIPS.dead));
  assert.equal(graph.node, SOLDIER_NODES.dead);
  assert.ok(Math.abs(dead.time - dead.getClip().duration) < 1e-6, 'queda sujeto al final');
  assert.ok(Math.abs(dead.weight - 1) < 1e-6);
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.IDLE), 0.5);
  assert.equal(graph.node, SOLDIER_NODES.loco);
  assert.equal(dead.weight, 0);
});

test('grafo: saltar dos veces seguidas reinicia el salto', () => {
  const { graph, mixer, clips } = rig();
  const jump = mixer.existingAction(clips.get(SOLDIER_CLIPS.jump)) ?? null;
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.JUMP), 2.5);
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.IDLE), 0.05);
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.JUMP), 0.1);
  const a = jump ?? mixer.existingAction(clips.get(SOLDIER_CLIPS.jump));
  assert.ok(a.time < 0.5, `el salto vuelve a empezar (t=${a.time})`);
});

test('grafo: un golpe fuera del grafo se superpone sin que el grafo toque su peso', () => {
  const { graph, mixer, clips } = rig();
  const punch = mixer.clipAction(clips.get(SOLDIER_CLIPS.punchLeft));
  punch.setLoop(THREE.LoopOnce, 1);
  punch.setEffectiveWeight(1.6);
  punch.play();
  run(graph, choice(PLAYER_STATE.GROUND, MOVE_MODE.WALK, { horizSpeed: 2 }), 0.3);
  assert.equal(punch.getEffectiveWeight(), 1.6);
  assert.ok(punch.time > 0.25, 'el mixer lo sigue avanzando');
});
