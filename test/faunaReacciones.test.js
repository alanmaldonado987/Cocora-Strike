import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { WILDLIFE_TYPES } from '../shared/config.js';

// Reacciones de la fauna (server/room/wildlife.js): alerta y embestida por cercanía, y respuesta al ruido.

function makeRoom() {
  const events = [];
  const io = { events, emit(name, data) { events.push({ name, data }); }, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer({ id: 'h1', emit() {} }, 'Tester');
  room.startGame({ autoFillBots: false, botCount: 0 });
  room.wildlife.clear();
  const p = room.players.get('h1');
  p.state = 'ground';
  p.alive = true;
  return { room, p, events };
}

/** Un animal a `dist` metros del jugador, en calma. */
function animalAt(room, p, species, dist) {
  const a = room.spawnAnimal(species, p.x + dist, p.y, p.z);
  a.pose = 'graze';
  a.nextStateAt = Date.now() + 60000;
  return a;
}

const sense = (room, a, now = Date.now()) => room.senseWildlifeThreat(a, WILDLIFE_TYPES[a.species], now);

test('un depredador se pone en alerta al acercarse y embiste si se acercan más', () => {
  const { room, p, events } = makeRoom();
  const far = animalAt(room, p, 'bear', WILDLIFE_TYPES.bear.alertRange + 5);
  sense(room, far);
  assert.equal(far.aiState, 'peaceful');
  assert.equal(far.pose, 'graze', 'lejos no se entera');

  const mid = animalAt(room, p, 'bear', WILDLIFE_TYPES.bear.alertRange - 2);
  sense(room, mid);
  assert.equal(mid.aiState, 'peaceful');
  assert.equal(mid.pose, 'alert');
  assert.ok(Math.abs(Math.atan2(p.x - mid.x, p.z - mid.z) - mid.yaw) < 1e-6, 'mira al jugador');

  const near = animalAt(room, p, 'bear', WILDLIFE_TYPES.bear.chargeRange - 1);
  sense(room, near);
  assert.equal(near.aiState, 'hostile');
  assert.equal(near.targetId, 'h1');
  assert.ok(events.some((e) => e.name === 'wildlifeAggro' || e.data?.animalId === near.id), 'avisa a los clientes');
});

test('si el jugador se queda cerca de un depredador en alerta, termina embistiendo', () => {
  const { room, p } = makeRoom();
  const a = animalAt(room, p, 'jaguar', WILDLIFE_TYPES.jaguar.alertRange - 2);
  const t0 = Date.now();
  sense(room, a, t0);
  assert.equal(a.aiState, 'peaceful');
  sense(room, a, t0 + WILDLIFE_TYPES.jaguar.alertPatienceMs + 10);
  assert.equal(a.aiState, 'hostile');
});

test('agachado se puede pasar más cerca sin que embista', () => {
  const { room, p } = makeRoom();
  const a = animalAt(room, p, 'bear', WILDLIFE_TYPES.bear.chargeRange - 1);
  p.isCrouching = true;
  sense(room, a);
  assert.equal(a.aiState, 'peaceful');
  assert.equal(a.pose, 'alert');
});

test('el chigüiro huye de quien se acerca y la danta embiste si la acorralan', () => {
  const { room, p } = makeRoom();
  const capy = animalAt(room, p, 'capybara', WILDLIFE_TYPES.capybara.fleeRange - 1);
  sense(room, capy);
  assert.equal(capy.aiState, 'fleeing');
  const tapir = animalAt(room, p, 'tapir', WILDLIFE_TYPES.tapir.chargeRange - 1);
  sense(room, tapir);
  assert.equal(tapir.aiState, 'hostile');
});

test('un disparo cerca enfurece al depredador, lejos lo alerta y a los demás los espanta', () => {
  const { room, p } = makeRoom();
  const close = animalAt(room, p, 'bear', WILDLIFE_TYPES.bear.noiseAggroRange - 3);
  const mid = animalAt(room, p, 'bear', WILDLIFE_TYPES.bear.hearRange - 3);
  const deaf = animalAt(room, p, 'bear', WILDLIFE_TYPES.bear.hearRange + 10);
  const capy = animalAt(room, p, 'capybara', 40);
  const tapir = animalAt(room, p, 'tapir', 40);
  room.wildlifeHearNoise(p.x, p.z, p, 1);
  assert.equal(close.aiState, 'hostile');
  assert.equal(close.targetId, 'h1');
  assert.equal(mid.aiState, 'peaceful');
  assert.equal(mid.pose, 'alert');
  assert.equal(deaf.pose, 'graze');
  assert.equal(capy.aiState, 'fleeing');
  assert.equal(tapir.aiState, 'fleeing');
});

test('una explosión se oye al doble de distancia y el animal que ya persigue no cambia de presa', () => {
  const { room, p } = makeRoom();
  const a = animalAt(room, p, 'jaguar', WILDLIFE_TYPES.jaguar.noiseAggroRange * 2 - 3);
  room.wildlifeHearNoise(p.x, p.z, p, 2);
  assert.equal(a.aiState, 'hostile');
  a.targetId = 'otro';
  room.wildlifeHearNoise(p.x, p.z, p, 2);
  assert.equal(a.targetId, 'otro');
});

test('la alerta se suelta sola y el animal vuelve a lo suyo', () => {
  const { room, p } = makeRoom();
  const a = animalAt(room, p, 'capybara', 300);
  const now = Date.now();
  room.alertWildlife(a, p.x, p.z, now, 700);
  assert.equal(a.pose, 'alert');
  room.updateWildlife(0.05, now + 800);
  assert.notEqual(a.pose, 'alert');
});
