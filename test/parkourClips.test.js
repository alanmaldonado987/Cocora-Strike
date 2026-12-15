// Paquete de animaciones de Meshy (soldier_parkour.anim.glb; docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md): preparación de
// los clips (parkourClips.js), elección por modo (soldierClips.js), grafo (soldierAnimGraph.js) y adaptación a cuerpos
// con otro reposo (clipRetarget.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { PARKOUR_CLIPS, PARKOUR_TRIM, PARKOUR_CLIP_DURATION, DOOR_OPEN_UPPER_CLIP, prepareParkourClips } from '../client/js/player/parkourClips.js';
import { pickSoldierClip, SOLDIER_CLIPS, SOLDIER_NODES, locomotionRate, LOCO_ANCHORS } from '../client/js/player/soldierClips.js';
import { createSoldierAnimGraph } from '../client/js/player/soldierAnimGraph.js';
import { PLAYER_STATE, MOVE_MODE, isVaultMoveMode } from '../shared/config.js';
import { VAULT_DURATION, VAULT_KIND } from '../shared/physics/vault.js';

const PACK = new URL('../client/assets/models/characters/soldier_parkour.anim.glb', import.meta.url);

/** Lee el paquete con gltf-transform y lo pasa a clips de three (como haría GLTFLoader). */
async function loadPack() {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(PACK.pathname.replace(/^\/([A-Za-z]:)/, '$1').replace(/%20/g, ' '));
  const hips = doc.getRoot().listNodes().find((n) => n.getName() === 'Hips');
  const clips = doc.getRoot().listAnimations().map((a) => {
    const tracks = a.listChannels().map((c) => {
      const s = c.getSampler();
      const name = `${c.getTargetNode().getName()}.${c.getTargetPath() === 'rotation' ? 'quaternion' : 'position'}`;
      const Track = c.getTargetPath() === 'rotation' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
      return new Track(name, Array.from(s.getInput().getArray()), Array.from(s.getOutput().getArray()));
    });
    return new THREE.AnimationClip(a.getName(), -1, tracks);
  });
  return { clips, standHipsY: hips.getTranslation()[1] };
}

const hipsY = (clip) => {
  const t = clip.tracks.find((k) => k.name === 'Hips.position');
  const ys = [];
  for (let i = 1; i < t.values.length; i += 3) ys.push(t.values[i]);
  return ys;
};

test('paquete: trae los 11 clips del documento con 24 huesos + cadera', async () => {
  const { clips } = await loadPack();
  const names = new Set(clips.map((c) => c.name));
  for (const name of Object.values(PARKOUR_CLIPS)) assert.ok(names.has(name), `falta ${name}`);
  for (const c of clips) {
    assert.equal(c.tracks.length, 25, `${c.name}: pistas`);
    assert.equal(c.tracks.filter((t) => t.name.endsWith('.position')).map((t) => t.name).join(), 'Hips.position', `${c.name}: solo la cadera se traslada`);
  }
});

test('preparación: recortes al tramo de la acción y la cadera de los saltos no sube de la altura de pie', async () => {
  const { clips, standHipsY } = await loadPack();
  const prepared = prepareParkourClips(clips, standHipsY);
  for (const [name, [from, to]] of Object.entries(PARKOUR_TRIM)) {
    assert.ok(Math.abs(prepared.get(name).duration - (to - from)) < 0.04, `${name}: ${prepared.get(name).duration}`);
  }
  const orig = Math.max(...hipsY(clips.find((c) => c.name === PARKOUR_CLIPS.jump)));
  assert.ok(orig > standHipsY + 20, `salto: el original sube la cadera (${orig})`);
  assert.ok(Math.max(...hipsY(prepared.get(PARKOUR_CLIPS.jump))) <= standHipsY + 1e-3, 'salto: cadera acotada');
  // Saltos de obstáculos: la cadera del clip pasa el obstáculo (el avatar descuenta el arco de la simulación)
  for (const name of [PARKOUR_CLIPS.vaultWall, PARKOUR_CLIPS.vaultCar, PARKOUR_CLIPS.vaultWindow]) {
    assert.ok(Math.max(...hipsY(prepared.get(name))) > standHipsY + 20, `${name}: la cadera sube con el clip`);
  }
  // Los demás, intactos (el nado y la cobertura bajan la cadera a propósito)
  assert.deepEqual(hipsY(prepared.get(PARKOUR_CLIPS.swimCrawl)), hipsY(clips.find((c) => c.name === PARKOUR_CLIPS.swimCrawl)));
  // Los originales no se tocan
  assert.ok(Math.max(...hipsY(clips.find((c) => c.name === PARKOUR_CLIPS.vaultWall))) > standHipsY + 20);
  // Puerta: solo torso y brazos (las piernas siguen la marcha)
  const door = prepared.get(DOOR_OPEN_UPPER_CLIP);
  assert.ok(door.tracks.length >= 10);
  assert.ok(door.tracks.every((t) => !/Hips|UpLeg|Leg|Foot|Toe|Spine02/.test(t.name)), 'sin cadera ni piernas');
  assert.ok(door.tracks.some((t) => t.name === 'RightHand.quaternion'));
});

test('saltos: cada modo con su clip, al ritmo que lo hace durar lo que dura el salto en la simulación', () => {
  const cases = [
    [MOVE_MODE.VAULT, SOLDIER_NODES.vault, SOLDIER_CLIPS.vaultWall, VAULT_DURATION.vault],
    [MOVE_MODE.VAULT_CLIMB, SOLDIER_NODES.vault, SOLDIER_CLIPS.vaultWall, VAULT_DURATION.climb],
    [MOVE_MODE.VAULT_HOOD, SOLDIER_NODES.vaultHood, SOLDIER_CLIPS.vaultCar, VAULT_DURATION.hood],
    [MOVE_MODE.VAULT_WINDOW, SOLDIER_NODES.vaultWindow, SOLDIER_CLIPS.vaultWindow, VAULT_DURATION.window]
  ];
  for (const [mode, node, clip, dur] of cases) {
    const c = pickSoldierClip({}, PLAYER_STATE.GROUND, mode, { horizSpeed: 5, armed: true });
    assert.equal(c.node, node, mode);
    assert.equal(c.clip, clip, mode);
    assert.equal(c.aim, 0, `${mode}: sin guardia del arma`);
    assert.equal(c.loop, false);
    assert.ok(Math.abs((PARKOUR_CLIP_DURATION[clip] / c.rate) - dur) < 1e-9, `${mode}: dura ${PARKOUR_CLIP_DURATION[clip] / c.rate}`);
    assert.ok(c.rate > 0.5 && c.rate < 2.3, `${mode}: ritmo razonable ${c.rate}`);
    assert.ok(isVaultMoveMode(mode));
  }
  assert.equal(VAULT_KIND.WINDOW, 'window');
});

test('cobertura baja sin asomarse: su clip; asomado o moviéndose, como siempre', () => {
  const c = pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_IDLE, { horizSpeed: 0, isCrouching: true, coverLow: true, armed: true });
  assert.equal(c.node, SOLDIER_NODES.coverLow);
  assert.equal(c.clip, SOLDIER_CLIPS.coverLow);
  assert.equal(c.loop, true);
  const n = pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_IDLE, { horizSpeed: 0, isCrouching: true, coverLow: false });
  assert.equal(n.node, SOLDIER_NODES.crouch);
});

test('sprint: el ritmo sigue continuo de correr al sprint y a ritmo 1 en el ancla del sprint', () => {
  assert.ok(LOCO_ANCHORS.sprint > LOCO_ANCHORS.run);
  assert.ok(Math.abs(locomotionRate(LOCO_ANCHORS.sprint) - 1) < 1e-9);
  let prev = locomotionRate(LOCO_ANCHORS.run);
  for (let v = LOCO_ANCHORS.run; v <= 9; v += 0.05) {
    const r = locomotionRate(v);
    assert.ok(Math.abs(r - prev) < 0.03, `salto de ritmo en ${v.toFixed(2)}: ${prev} -> ${r}`);
    prev = r;
  }
  const c = pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.SPRINT, { horizSpeed: 8.2 });
  assert.equal(c.node, SOLDIER_NODES.loco);
  assert.equal(c.blend, 8.2, 'el árbol mezcla hasta el sprint por la velocidad');
});

function rig(names) {
  const root = new THREE.Object3D();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  root.add(hips);
  const base = [SOLDIER_CLIPS.idle, SOLDIER_CLIPS.walk, SOLDIER_CLIPS.run, SOLDIER_CLIPS.crouch, SOLDIER_CLIPS.jump, SOLDIER_CLIPS.swim, SOLDIER_CLIPS.dead, SOLDIER_CLIPS.slide];
  const clips = new Map([...base, ...names].map((n, i) => [n, new THREE.AnimationClip(n, 1, [new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [i, i + 1])])]));
  const mixer = new THREE.AnimationMixer(root);
  return { mixer, clips, graph: createSoldierAnimGraph(mixer, clips) };
}

test('grafo: con el paquete, saltos, cobertura, sprint, salto y nado de Meshy; sin él, los de siempre', () => {
  const all = rig(Object.values(PARKOUR_CLIPS));
  const w = (r, name) => r.mixer.existingAction(r.clips.get(name))?.weight ?? 0;
  for (const [mode, node, clip] of [
    [MOVE_MODE.VAULT, SOLDIER_NODES.vault, SOLDIER_CLIPS.vaultWall],
    [MOVE_MODE.VAULT_HOOD, SOLDIER_NODES.vaultHood, SOLDIER_CLIPS.vaultCar],
    [MOVE_MODE.VAULT_WINDOW, SOLDIER_NODES.vaultWindow, SOLDIER_CLIPS.vaultWindow]
  ]) {
    all.graph.apply(pickSoldierClip({}, PLAYER_STATE.GROUND, mode, { horizSpeed: 5 }));
    all.graph.update(0.3);
    assert.equal(all.graph.node, node);
    assert.ok(w(all, clip) > 0.99, `${clip} manda`);
  }
  all.graph.apply(pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.JUMP, {}));
  all.graph.update(0.3);
  assert.ok(w(all, SOLDIER_CLIPS.jumpAir) > 0.99, 'salto de Meshy');
  all.graph.apply(pickSoldierClip({}, PLAYER_STATE.SWIMMING, MOVE_MODE.SWIM, { horizSpeed: 3 }));
  all.graph.update(0.3);
  assert.ok(w(all, SOLDIER_CLIPS.swimCrawl) > 0.99, 'crol de Meshy');
  all.graph.apply(pickSoldierClip({}, PLAYER_STATE.SWIMMING, MOVE_MODE.SWIM_IDLE, { horizSpeed: 0 }));
  all.graph.update(0.3);
  assert.ok(w(all, SOLDIER_CLIPS.swimTread) > 0.99, 'flotar de Meshy');
  all.graph.apply(pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.SPRINT, { horizSpeed: LOCO_ANCHORS.sprint }));
  all.graph.update(0.3);
  assert.ok(w(all, SOLDIER_CLIPS.sprint) > 0.99, 'sprint de Meshy en el ancla del sprint');
  all.graph.apply(pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_IDLE, { isCrouching: true, coverLow: true, horizSpeed: 0 }));
  all.graph.update(0.3);
  assert.equal(all.graph.node, SOLDIER_NODES.coverLow);

  const none = rig([]);
  none.graph.apply(pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.VAULT_HOOD, { horizSpeed: 5 }));
  none.graph.update(0.3);
  assert.equal(none.graph.node, SOLDIER_NODES.jump, 'sin el paquete, el clip de saltar');
  assert.equal(none.graph.states[SOLDIER_NODES.jump].timeScale, 1, 'a su ritmo de siempre');
  none.graph.apply(pickSoldierClip({}, PLAYER_STATE.GROUND, MOVE_MODE.CROUCH_IDLE, { isCrouching: true, coverLow: true, horizSpeed: 0 }));
  none.graph.update(0.3);
  assert.equal(none.graph.node, SOLDIER_NODES.crouch, 'sin el paquete, agachado');
});
