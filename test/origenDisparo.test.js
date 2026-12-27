// El cliente va por delante del servidor (pasos en cola y en camino): corriendo, el origen del disparo que manda queda
// a metros de donde el servidor tiene al jugador. Antes se descartaba a más de 2,1 m y el tiro fallaba aunque la cruz
// estuviera sobre el rival.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { shotOriginSlack, SHOT_ORIGIN_BASE } from '../server/room/combat.js';
import { PLAYER_STATE, MOVE_MODE, MOVEMENT_CONFIG } from '../shared/config.js';

function duel(dist = 8) {
  const io = { emit() {}, to: () => ({ emit() {} }) };
  const room = new GameRoom(io);
  for (const id of ['a', 'b']) room.addHumanPlayer({ id, emit() {} }, id);
  room.startGame({ autoFillBots: false, botCount: 0 });
  clearInterval(room.tickInterval);
  const [a, b] = ['a', 'b'].map((id) => room.players.get(id));
  for (const [p, z, yaw] of [[a, 0, 0], [b, dist, Math.PI]]) Object.assign(p, { state: PLAYER_STATE.GROUND, alive: true, hp: 100, armor: 0, shield: 0, x: 0, y: 150, z, yaw, pitch: 0, vx: 0, vy: 0, vz: 0, moveMode: MOVE_MODE.IDLE, onGround: true, inputQueue: [] });
  a.equipped = 'assault_rifle';
  a.weapons.assault_rifle = { unlocked: true, mag: 30 };
  /** El cliente está `lead` m por delante hacia (ux, uz) y dispara desde la boca del arma al pecho del rival. */
  const fire = (lead, ux, uz) => {
    a.lastShotAt = 0;
    a.weapons.assault_rifle.mag = 30;
    b.hp = 100;
    const o = { x: a.x + ux * lead + 0.18, y: a.y + 1.49, z: a.z + uz * lead + 0.55 };
    const d = { x: b.x - o.x, y: b.y + 1.2 - o.y, z: b.z - o.z };
    const l = Math.hypot(d.x, d.y, d.z);
    room.executeAuthoritativeShot(a, o, { x: d.x / l, y: d.y / l, z: d.z / l }, a.equipped);
    return 100 - b.hp;
  };
  /** El servidor lo tiene esprintando hacia (ux, uz), con `steps` pasos aún sin simular */
  const running = (ux, uz, steps) => {
    a.vx = ux * MOVEMENT_CONFIG.sprintSpeed;
    a.vz = uz * MOVEMENT_CONFIG.sprintSpeed;
    a.inputQueue = Array.from({ length: steps }, (_, i) => ({ seq: i + 1 }));
  };
  return { room, a, b, fire, running };
}

test('origen del disparo: quieto, el margen es el de siempre', () => {
  const { a, fire } = duel();
  assert.equal(shotOriginSlack(a), SHOT_ORIGIN_BASE);
  assert.ok(fire(0, 1, 0) > 0);
  assert.equal(fire(3, 1, 0), 0, 'quieto y a 3 m de su sitio: no es él');
});

test('origen del disparo: corriendo con pasos en cola, el tiro da aunque vaya 2-3 m por delante', () => {
  const { a, fire, running } = duel();
  // 9 pasos en cola (150 ms, el margen normal de la cola) a 8,2 m/s: 1,2 m de adelanto, más lo que aún no llegó
  for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    running(ux, uz, 9);
    assert.ok(shotOriginSlack(a) > 4);
    for (const lead of [1, 2, 2.5, 3]) assert.ok(fire(lead, ux, uz) > 0, `adelanto ${lead} m hacia ${ux},${uz}`);
  }
});

test('origen del disparo: tras un atasco de la red (30 pasos juntos) también da, y hay un tope', () => {
  const { a, fire, running } = duel();
  running(1, 0, 30);
  assert.ok(fire(5, 1, 0) > 0);
  a.inputQueue = Array.from({ length: 60 }, (_, i) => ({ seq: i + 1 }));
  assert.ok(shotOriginSlack(a) <= 8);
  assert.equal(fire(12, 1, 0), 0, 'ni corriendo se acepta un origen a 12 m');
});

test('origen del disparo: los bots y quien va en un vehículo', () => {
  const { a } = duel();
  assert.equal(shotOriginSlack({ ...a, isBot: true, vx: 9 }), SHOT_ORIGIN_BASE);
  assert.ok(shotOriginSlack(a, 20) > 4, 'de pasajero a 20 m/s');
});
