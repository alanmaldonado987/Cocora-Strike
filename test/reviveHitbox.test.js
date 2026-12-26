// Reanimar desde lejos: el cuerpo de rodillas se dibuja acercado al caído (shared/revive.js) y el servidor mueve igual la
// caja de impacto (teams.updateReviveShift, combat.intersectRayPlayer), también al rebobinar (lagCompensation): un tiro
// al torso que se ve acierta y uno a la raíz vacía falla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REVIVE_SHIFT_MAX, reviveShiftFor, reviveChestXZ, reviveShiftGoal } from '../shared/revive.js';

test('shared/revive: la misma regla para el cliente y el servidor', () => {
  assert.equal(REVIVE_SHIFT_MAX, 0.9);
  const chest = reviveChestXZ({ x: 0, z: 0 }, Math.PI / 2, { x: 0, z: 0 });
  assert.ok(Math.abs(chest.x - 0.23) < 1e-6 && Math.abs(chest.z + 0.019) < 1e-6, 'el pecho, delante del caído girado');
  const g = reviveShiftGoal(2, 0, 0.2, 0, { x: 0, z: 0 });
  assert.ok(Math.abs(Math.hypot(g.x, g.z) - reviveShiftFor(1.8)) < 1e-9);
  assert.ok(g.x < 0, 'hacia el pecho');
  // El cliente usa la misma regla (reviveTarget.js la reexporta)
  const rt = fs.readFileSync(new URL('../client/js/player/reviveTarget.js', import.meta.url), 'utf8');
  assert.match(rt, /export \{ REVIVE_SHIFT_FROM, REVIVE_SHIFT_MAX, REVIVE_SHIFT_RATE, reviveShiftFor \} from '\.\.\/\.\.\/\.\.\/shared\/revive\.js';/);
});

test('acercamiento: muerto, ocultado o fuera del suelo vuelve a 0 de golpe (un cuerpo tendido no se desliza)', async () => {
  const { stepReviveShiftToward } = await import('../shared/revive.js');
  const cur = { x: -0.8, z: 0.1 };
  stepReviveShiftToward(cur, { x: -0.8, z: 0.1 }, 1 / 60, false);
  assert.deepEqual(cur, { x: 0, z: 0 });
  // En el suelo, sin reanimar: vuelve suave
  const back = { x: -0.8, z: 0 };
  stepReviveShiftToward(back, { x: 0, z: 0 }, 1 / 60, true);
  assert.ok(back.x < -0.7 && back.x > -0.8);
  // Cliente: el muerto (clip dead) o fuera del suelo no está "en el suelo"; suspend() lo pone a 0
  const src = fs.readFileSync(new URL('../client/js/player/soldierAvatar.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /const grounded = st\.state === PLAYER_STATE\.GROUND && st\.choice\?\.clip !== SOLDIER_CLIPS\.dead;/);
  assert.match(src, /\n {4}suspend\(\) \{[\s\S]*?st\.reviveShiftX = st\.reviveShiftZ = 0;[\s\S]*?\n {4}\},/);
});

test('cliente: si un remoto reanima se toma de lo que se dibuja (interpolado), no de lo último recibido', async () => {
  const { applyRemoteReviveDrawn } = await import('../client/js/net/remoteAvatarState.js');
  const entry = {};
  applyRemoteReviveDrawn(entry, { reviving: 'a2' });
  assert.deepEqual(entry, { reviving: true, revivingId: 'a2' });
  applyRemoteReviveDrawn(entry, { reviving: true });
  assert.deepEqual(entry, { reviving: true, revivingId: null }, 'servidor anterior (booleano)');
  applyRemoteReviveDrawn(entry, { reviving: null });
  assert.equal(entry.reviving, false);
  const net = fs.readFileSync(new URL('../client/js/net/network.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(net, /applySampledPose\(entry, data\) \{\n\s*if \(!data\) return;\n\s*applyRemoteReviveDrawn\(entry, data\);/);
  assert.match(net, /if \(entry\.reviving === undefined\) applyRemoteReviveDrawn\(entry, pData\);/, 'lo recibido solo la primera vez');
  assert.doesNotMatch(net, /entry\.reviving = Boolean\(pData\.reviving\)/);
});
