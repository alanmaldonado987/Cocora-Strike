// Al mirar arriba o abajo el cuerpo dibujado dobla el tronco y mueve la cabeza; las zonas de impacto la siguen
// (shared/hitbox.js hitboxLook, hitboxWaistY): hacia abajo la cabeza se adelanta y BAJA, hacia arriba se echa atrás, y
// agachado la cintura desde la que se mueve está más baja.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { loadAvatars } from '../tools/lib/avatarNode.mjs';

const { PLAYER_STATE, MOVE_MODE: M } = await import('../shared/config.js');
const { HITBOX_POSES, hitboxPoseOf, hitboxLook, hitboxWaistY, rayHitsBody } = await import('../shared/hitbox.js');
const create = await loadAvatars({ weapons: true });
const G = PLAYER_STATE.GROUND;

test('la mirada inclina y baja las zonas solo en las posturas erguidas', () => {
  assert.deepEqual({ ...hitboxLook(0, 'stand') }, { lean: 0, drop: 0 });
  assert.deepEqual({ ...hitboxLook(-1, 'prone') }, { lean: 0, drop: 0 });
  const down = { ...hitboxLook(-1, 'stand') };
  const up = { ...hitboxLook(1, 'stand') };
  assert.ok(down.lean > 0 && down.drop > 0, 'abajo: adelante y hacia abajo');
  assert.ok(up.lean < 0 && up.drop === 0, 'arriba: atrás, sin bajar');
  assert.ok(-up.lean > down.lean, 'hacia arriba se echa atrás más de lo que se adelanta hacia abajo');
  // Tope en 1 rad; a media mirada baja bastante menos que a la mirada entera
  assert.deepEqual({ ...hitboxLook(-1.4, 'stand') }, down);
  assert.ok(hitboxLook(-0.5, 'stand').drop < down.drop * 0.5);
  assert.ok(hitboxWaistY('crouch') < hitboxWaistY('stand'));
  assert.equal(hitboxWaistY('crouchWalk_f'), hitboxWaistY('crouch'));
  assert.equal(hitboxWaistY('walk_f'), hitboxWaistY('stand'));
});

/** Tiro horizontal de lado (a lo largo de x) a la altura y, por delante del cuerpo z. */
const sideShot = (y, z, body) => rayHitsBody({ x: -5, y, z }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0, yaw: 0, pose: 'stand', ...body }, 50);

test('de pie mirando abajo, la cabeza se alcanza donde se ve y no donde estaba', () => {
  // De frente: la cabeza a 1,59 m, casi sobre los pies
  assert.equal(sideShot(1.6, 0.05, { pitch: 0 })?.zone, 'head');
  // Mirando abajo del todo se adelanta 18 cm y baja 14: a la altura de antes ya no hay cabeza
  assert.equal(sideShot(1.45, 0.23, { pitch: -1 })?.zone, 'head');
  assert.notEqual(sideShot(1.72, 0.23, { pitch: -1 })?.zone, 'head');
  assert.equal(sideShot(1.72, 0.05, { pitch: 0 })?.zone, 'head');
  // Mirando arriba se echa atrás un palmo
  assert.equal(sideShot(1.6, -0.2, { pitch: 1 })?.zone, 'head');
  assert.notEqual(sideShot(1.6, -0.2, { pitch: 0 })?.zone, 'head');
});

/** Separación (m) entre el centro de la cabeza dibujada y el de su zona, con esa mirada. */
function headGap(gun, mode, speed, crouch, pitch) {
  const a = create('T', 0, false, null, 'base');
  const b = {};
  a.root.traverse((o) => {
    if (o.name === 'head_end') b.top = o;
    if (o.isBone && o.name === 'Head') b.head ??= o;
  });
  a.setWeapon(gun);
  const v = new THREE.Vector3();
  const pose = hitboxPoseOf({ vx: 0, vz: speed, yaw: 0, state: G, moveMode: mode, isCrouching: crouch });
  const cap = HITBOX_POSES[pose].find((c) => c[0] === 'head');
  let y = 0;
  let z = 0;
  const F = 90;
  for (let f = -60; f < F; f++) {
    a.animate(f * 0.12 * (speed || 1), G, gun, pitch, mode, 1 / 30, false, crouch, false, speed, -1, { vy: 0, moveFwd: 1, moveSide: 0 });
    if (f < 0) continue;
    a.root.updateMatrixWorld(true);
    for (const bone of [b.head, b.top]) {
      a.root.worldToLocal(bone.getWorldPosition(v));
      y += v.y / (2 * F);
      z += v.z / (2 * F);
    }
  }
  a.dispose?.();
  const look = hitboxLook(pitch, pose);
  const waist = hitboxWaistY(pose);
  const end = (cy, cz) => [cy - Math.max(0, cy - waist) * look.drop, cz + Math.max(0, cy - waist) * look.lean];
  const [y1, z1] = end(cap[2], cap[3]);
  const [y2, z2] = end(cap[5], cap[6]);
  return Math.hypot(y - (y1 + y2) / 2, z - (z1 + z2) / 2);
}

test('la zona de la cabeza sigue a la cabeza dibujada en toda la mirada', () => {
  // (antes: de pie mirando abajo del todo, 17 cm; agachado andando, 21 cm. El radio de la cabeza es 13 cm)
  for (const pitch of [-1, -0.5, 0, 0.5, 1]) {
    const stand = headGap('assault_rifle', M.IDLE, 0, false, pitch);
    assert.ok(stand < 0.06, `de pie, mira ${pitch}: ${stand.toFixed(2)} m`);
    const walk = headGap('rifle', M.WALK, 5.5, false, pitch);
    assert.ok(walk < 0.1, `andando, mira ${pitch}: ${walk.toFixed(2)} m`);
    const crouchWalk = headGap('rifle', M.CROUCH_WALK, 3.4, true, pitch);
    assert.ok(crouchWalk < 0.1, `agachado andando, mira ${pitch}: ${crouchWalk.toFixed(2)} m`);
  }
});
