// Salto en tres fases (jumpPhases.js): despegue, aire por velocidad vertical y aterrizaje según la caída.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  JUMP_TAKEOFF_S,
  JUMP_AIR_POSES,
  JUMP_AIR_CLIPS,
  AIR_ANCHORS,
  FALL_GRACE_S,
  LAND_CLIP_MIN_IMPACT,
  LAND_DIP_MAX_M,
  LAND_DIP_SPAN_S,
  airBlend,
  landingImpact,
  landingClipSeconds,
  landingDipAt
} from '../client/js/player/jumpPhases.js';
import { pickSoldierClip, SOLDIER_CLIPS, SOLDIER_NODES } from '../client/js/player/soldierClips.js';
import { createSoldierAnimGraph } from '../client/js/player/soldierAnimGraph.js';
import { PARKOUR_CLIPS, PARKOUR_CLIP_DURATION } from '../client/js/player/parkourClips.js';
import { PLAYER_STATE, MOVE_MODE, MOVEMENT_CONFIG } from '../shared/config.js';

const pick = (mode, opts) => ({ ...pickSoldierClip({}, PLAYER_STATE.GROUND, mode, opts) });

test('salto: despegue unas décimas y luego el aire mezclado por la velocidad vertical', () => {
  assert.equal(pick(MOVE_MODE.JUMP, { airT: 0.02, vy: 7.4 }).node, SOLDIER_NODES.jump, 'al pulsar, el despegue');
  const up = pick(MOVE_MODE.JUMP, { airT: JUMP_TAKEOFF_S + 0.01, vy: 3 });
  assert.equal(up.node, SOLDIER_NODES.air);
  assert.equal(up.blend, 3);
  const down = pick(MOVE_MODE.FALL, { airT: 1.5, vy: -25 });
  assert.equal(down.node, SOLDIER_NODES.air, 'caída larga: sigue en el aire, no congelado en el clip');
  assert.equal(down.blend, AIR_ANCHORS.fall);
  // Bajar un escalón: un instante en FALL no cambia la marcha; caer de un borde va directo al aire (sin despegue)
  assert.equal(pick(MOVE_MODE.FALL, { airT: FALL_GRACE_S * 0.5, vy: -1, horizSpeed: 3 }).node, SOLDIER_NODES.loco);
  assert.equal(pick(MOVE_MODE.FALL, { airT: FALL_GRACE_S + 0.01, vy: -2 }).node, SOLDIER_NODES.air);
  assert.equal(airBlend(NaN), 0);
  assert.equal(airBlend(99), AIR_ANCHORS.rise);
});

test('salto: las poses del aire están dentro del tramo recortado y en orden', () => {
  const d = PARKOUR_CLIP_DURATION[PARKOUR_CLIPS.jump];
  assert.ok(JUMP_TAKEOFF_S < JUMP_AIR_POSES.rise && JUMP_AIR_POSES.rise < JUMP_AIR_POSES.apex && JUMP_AIR_POSES.apex < JUMP_AIR_POSES.fall);
  assert.ok(JUMP_AIR_POSES.fall < d, `${JUMP_AIR_POSES.fall} < ${d}`);
  // Al acabar el despegue el salto sube aún: la mezcla está más cerca de la pose de subida que de la de arriba
  const vyEnd = MOVEMENT_CONFIG.jumpVelocity - MOVEMENT_CONFIG.gravity * JUMP_TAKEOFF_S;
  assert.ok(airBlend(vyEnd) > AIR_ANCHORS.rise / 2, `vy al acabar el despegue: ${vyEnd}`);
});

test('aterrizaje: según la caída, hundimiento de cadera o clip de amortiguar', () => {
  const normal = landingImpact(-MOVEMENT_CONFIG.jumpVelocity, 0.69);
  assert.equal(normal, MOVEMENT_CONFIG.jumpVelocity);
  assert.equal(landingClipSeconds(normal), 0, 'un salto normal no se agacha entero');
  assert.equal(landingImpact(-5, 0.05), 0, 'un tropiezo con un escalón no aterriza');
  const fuerte = landingClipSeconds(LAND_CLIP_MIN_IMPACT + 1);
  assert.ok(fuerte > 0.3 && fuerte < landingClipSeconds(30), 'más fuerte, más largo');
  // Hundimiento: sube de 0, toca fondo y vuelve; más hondo cuanto más fuerte; nunca pasa del máximo
  const peak = (impact) => Math.max(...Array.from({ length: 70 }, (_, i) => landingDipAt(i * 0.01, impact)));
  assert.equal(landingDipAt(0, normal), 0);
  assert.ok(peak(normal) > 0.03 && peak(normal) < peak(14), `salto normal: ${peak(normal)}`);
  assert.ok(peak(40) <= LAND_DIP_MAX_M + 1e-9);
  assert.equal(peak(2), 0, 'casi sin caída, sin hundimiento');
  assert.equal(landingDipAt(LAND_DIP_SPAN_S + 0.01, 14), 0);
  assert.ok(landingDipAt(LAND_DIP_SPAN_S - 0.01, 14) < 0.05 * peak(14), 'al final ya volvió');
});

test('aterrizaje: el clip de amortiguar solo casi quieto; corriendo sigue la marcha', () => {
  const slow = pick(MOVE_MODE.IDLE, { landing: true, horizSpeed: 0.5, landSeconds: 0.5 });
  assert.equal(slow.node, SOLDIER_NODES.land);
  assert.ok(slow.rate < pick(MOVE_MODE.IDLE, { landing: true, horizSpeed: 0.5, landSeconds: 0.34 }).rate, 'caída más fuerte, más lento');
  assert.equal(pick(MOVE_MODE.SPRINT, { landing: true, horizSpeed: 6.5 }).node, SOLDIER_NODES.loco);
  assert.equal(pick(MOVE_MODE.WALK, { landing: true, horizSpeed: 4 }).node, SOLDIER_NODES.loco);
});

/** Grafo con clips falsos: cada clip mueve Hips.position[x] a su índice. */
function rig(withPack) {
  const root = new THREE.Object3D();
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  root.add(hips);
  const base = [SOLDIER_CLIPS.idle, SOLDIER_CLIPS.walk, SOLDIER_CLIPS.run, SOLDIER_CLIPS.crouch, SOLDIER_CLIPS.jump, SOLDIER_CLIPS.swim, SOLDIER_CLIPS.dead, SOLDIER_CLIPS.slide];
  const names = withPack ? [...base, ...Object.values(PARKOUR_CLIPS)] : base;
  const clips = new Map(names.map((n, i) => [n, new THREE.AnimationClip(n, 1, [new THREE.NumberKeyframeTrack('Hips.position[x]', [0, 1], [i, i + 1])])]));
  const mixer = new THREE.AnimationMixer(root);
  return { mixer, graph: createSoldierAnimGraph(mixer, clips) };
}
const weightOf = (r, name) => r.mixer._actions.filter((a) => a.getClip().name === name).reduce((s, a) => s + a.getEffectiveWeight(), 0);

test('grafo: el aire sigue la velocidad vertical (también al retroceder) y el despegue se reinicia en cada salto', () => {
  const r = rig(true);
  r.graph.apply(pick(MOVE_MODE.JUMP, { airT: 0.01, vy: 7.5 }));
  r.graph.update(0.15);
  assert.equal(r.graph.node, SOLDIER_NODES.jump);
  r.graph.apply(pick(MOVE_MODE.JUMP, { airT: 0.3, vy: 4 }));
  r.graph.update(0.3);
  assert.equal(r.graph.node, SOLDIER_NODES.air);
  assert.ok(weightOf(r, JUMP_AIR_CLIPS.rise) > 0.99, 'subiendo');
  r.graph.apply(pick(MOVE_MODE.FALL, { airT: 0.5, vy: 0 }), -1);
  r.graph.update(0.05);
  assert.ok(weightOf(r, JUMP_AIR_CLIPS.apex) > 0.99, 'arriba, aunque vaya hacia atrás');
  r.graph.apply(pick(MOVE_MODE.FALL, { airT: 0.7, vy: -9 }), -1);
  r.graph.update(0.05);
  assert.ok(weightOf(r, JUMP_AIR_CLIPS.fall) > 0.99, 'cayendo, aunque vaya hacia atrás');
  r.graph.apply(pick(MOVE_MODE.IDLE, { horizSpeed: 0 }));
  r.graph.update(0.4);
  r.graph.apply(pick(MOVE_MODE.JUMP, { airT: 0.01, vy: 7.5 }));
  r.graph.update(0.02);
  const takeoff = r.mixer._actions.find((a) => a.getClip().name === PARKOUR_CLIPS.jump);
  assert.ok(takeoff.time < 0.05, `el despegue empieza de nuevo (${takeoff.time})`);

  // Sin el paquete, el aire es el clip de saltar de siempre (sin reiniciarlo al pasar del despegue al aire)
  const n = rig(false);
  n.graph.apply(pick(MOVE_MODE.JUMP, { airT: 0.01, vy: 7.5 }));
  n.graph.update(0.25);
  n.graph.apply(pick(MOVE_MODE.JUMP, { airT: 0.3, vy: 3 }));
  n.graph.update(0.05);
  assert.equal(n.graph.node, SOLDIER_NODES.jump);
  assert.ok(n.mixer._actions.find((a) => a.getClip().name === SOLDIER_CLIPS.jump).time > 0.25);
});
