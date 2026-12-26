// El nado en primera persona va al ritmo y a la altura del cuerpo que ven los demás (tercera persona): la brazada de
// fpSwim.js dura lo que la del clip de crol, el bracear flotando lo que el clip de flotar, y los ojos quedan donde la
// cabeza del avatar (camera.js swimEyeHeight).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';

const { SWIM_STROKE_S, SWIM_FAST_RATE, SWIM_SCULL_S } = await import('../client/js/player/fpSwim.js');
const { swimEyeHeight, SWIM_EYE_ABOVE_WATER } = await import('../client/js/player/camera.js');
const { pickSoldierClip, SOLDIER_CLIPS } = await import('../client/js/player/soldierClips.js');
const { PLAYER_STATE, MOVE_MODE, SWIM_CONFIG, PLAYER_EYE_HEIGHT } = await import('../shared/config.js');
const create = await loadAvatars({ weapons: true });
const soldier = await import('../client/js/player/soldierAvatar.js');

test('ritmo: la brazada y el flotar de primera persona duran lo que los clips de tercera', () => {
  const clips = soldier.soldierTemplateFor(0, 'base').clips;
  // El crol trae 2 brazadas completas en su clip
  assert.ok(Math.abs(clips.get(SOLDIER_CLIPS.swimCrawl).duration / 2 - SWIM_STROKE_S) < 0.03, `crol: ${clips.get(SOLDIER_CLIPS.swimCrawl).duration} s`);
  assert.ok(Math.abs(clips.get(SOLDIER_CLIPS.swimTread).duration - SWIM_SCULL_S) < 0.1, `flotar: ${clips.get(SOLDIER_CLIPS.swimTread).duration} s`);
  // Nadando rápido, los dos aceleran lo mismo
  const fast = pickSoldierClip({}, PLAYER_STATE.SWIMMING, MOVE_MODE.SWIM_FAST, { horizSpeed: SWIM_CONFIG.swimSprintSpeed });
  const normal = pickSoldierClip({}, PLAYER_STATE.SWIMMING, MOVE_MODE.SWIM, { horizSpeed: SWIM_CONFIG.swimSpeed });
  assert.ok(Math.abs(fast.rate / normal.rate - SWIM_FAST_RATE) < 1e-9);
});

/** Altura media sobre el agua del hueso de la cabeza y de la coronilla del avatar nadando. */
function headAboveWater(mode, speed) {
  const a = create('T', 0, false, null, 'base');
  let head = null;
  let crown = null;
  a.root.traverse((o) => {
    if (o.name === 'head_end') crown = o;
    if (o.isBone && o.name === 'Head') head ??= o;
  });
  const p = new THREE.Vector3();
  let h = 0;
  let c = 0;
  let n = 0;
  for (let i = 0; i < 400; i++) {
    a.root.position.z += speed / 60;
    a.animate(i * 0.2, PLAYER_STATE.SWIMMING, 'assault_rifle', 0, mode, 1 / 60, false, false, false, speed, -1, null);
    if (i < 120) continue;
    a.root.updateMatrixWorld(true);
    h += head.getWorldPosition(p).y - a.root.position.y - SWIM_CONFIG.floatDepth;
    c += crown.getWorldPosition(p).y - a.root.position.y - SWIM_CONFIG.floatDepth;
    n++;
  }
  a.dispose?.();
  return { head: h / n, crown: c / n };
}

test('altura: los ojos de quien nada bajan hacia la cabeza de su cuerpo, sin llegar a la espuma del río', () => {
  const before = PLAYER_EYE_HEIGHT - SWIM_CONFIG.floatDepth; // 0,40 m sobre el agua: la altura de ojos de estar de pie
  const crawl = headAboveWater(MOVE_MODE.SWIM, SWIM_CONFIG.swimSpeed);
  const eyeCrawl = swimEyeHeight(MOVE_MODE.SWIM) - SWIM_CONFIG.floatDepth;
  assert.ok(Math.abs(eyeCrawl - SWIM_EYE_ABOVE_WATER.crawl) < 1e-9);
  // A crol: de 25 cm por encima de la cabeza a menos de 12
  assert.ok(before - crawl.crown > 0.2, `antes: ${(before - crawl.crown).toFixed(2)} m por encima de la cabeza`);
  assert.ok(eyeCrawl >= crawl.crown && eyeCrawl - crawl.crown < 0.12, `ojos a ${eyeCrawl.toFixed(2)} m, cabeza de ${crawl.head.toFixed(2)} a ${crawl.crown.toFixed(2)} m`);
  assert.equal(swimEyeHeight(MOVE_MODE.SWIM_FAST), swimEyeHeight(MOVE_MODE.SWIM));
  // Flotando de pie: dentro de la cabeza
  const float = headAboveWater(MOVE_MODE.SWIM_IDLE, 0);
  const eyeFloat = swimEyeHeight(MOVE_MODE.SWIM_IDLE) - SWIM_CONFIG.floatDepth;
  assert.ok(eyeFloat > float.head && eyeFloat < float.crown, `flotando: ojos a ${eyeFloat.toFixed(2)} m, cabeza de ${float.head.toFixed(2)} a ${float.crown.toFixed(2)} m`);
  // Con el vaivén de la vista (5,5 cm) queda al menos 10 cm por encima de la espuma del río (9 cm sobre el agua)
  assert.ok(eyeCrawl - 0.055 - 0.09 >= 0.1 - 1e-9);
});
