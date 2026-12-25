// La vida y el cargador de un rival solo le llegan a quien lo tiene cerca (S2C.NEAR_STATE): no van en el world_tick,
// que es igual para toda la sala
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { NEAR_STATE_RADIUS, PLAYER_HOT_FIELDS, PLAYER_COLD_FIELDS, WorldTickDecoder } from '../shared/snapshotCodec.js';
import { OVERHEAD_PLATE_MAX_DISTANCE } from '../client/js/player/animLod.js';

/** Sala con tres humanos y un io que apunta a quién le llega cada mensaje ('*' = a toda la sala). */
function setup() {
  const sent = [];
  const push = (to, not) => ({ emit: (ev, d) => sent.push({ to, not, ev, d }) });
  const io = {
    emit: (ev, d) => sent.push({ to: '*', not: [], ev, d }),
    to: (to) => push([].concat(to), []),
    except: (not) => push('*', [].concat(not))
  };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  for (const id of ['h1', 'h2', 'h3']) room.addHumanPlayer({ id, emit() {} }, id);
  room.startGame({ botCount: 0 });
  const [a, b, c] = ['h1', 'h2', 'h3'].map((id) => room.players.get(id));
  // a y b a 10 m; c a 300 m de los dos
  Object.assign(a, { x: 0, y: 20, z: 0 });
  Object.assign(b, { x: 10, y: 20, z: 0 });
  Object.assign(c, { x: 300, y: 20, z: 0 });
  /** Lo que recibió `id` de un tipo de mensaje */
  const got = (id, ev) => sent.filter((e) => e.ev === ev && (e.to === '*' ? !e.not.includes(id) : e.to.includes(id))).map((e) => e.d);
  return { room, sent, a, b, c, got };
}

test('vida cercana: el radio cubre de sobra la distancia a la que se ve la placa del rival', () => {
  assert.ok(NEAR_STATE_RADIUS >= OVERHEAD_PLATE_MAX_DISTANCE + 10);
});

test('vida cercana: ni el world_tick ni game_started llevan vida o cargador', () => {
  assert.ok(!PLAYER_HOT_FIELDS.includes('hp') && !PLAYER_HOT_FIELDS.includes('mag'));
  assert.ok(!PLAYER_COLD_FIELDS.includes('hp') && !PLAYER_COLD_FIELDS.includes('mag'));
  const { room, sent } = setup();
  for (const p of Object.values(room.serializePlayers())) {
    assert.equal(p.hp, undefined);
    assert.equal(p.mag, undefined);
  }
  const started = sent.find((e) => e.ev === 'game_started');
  for (const p of Object.values(started.d.players)) assert.equal(p.hp, undefined);
});

test('vida cercana: cada uno recibe la suya y la del rival cercano, no la del lejano', () => {
  const { room, sent, a, b, c, got } = setup();
  b.hp = 37;
  sent.length = 0;
  room.sendSelfStates();
  assert.deepEqual(Object.keys(got('h1', 'near_state').at(-1)).sort(), ['h1', 'h2']);
  assert.equal(got('h1', 'near_state').at(-1).h2[0], 37);
  assert.deepEqual(Object.keys(got('h3', 'near_state').at(-1)), ['h3'], 'el lejano solo sabe de sí mismo');
  // Sin cambios no se repite
  sent.length = 0;
  room.sendSelfStates();
  assert.equal(sent.filter((e) => e.ev === 'near_state').length, 0);
  // El lejano se acerca: ahora la recibe; al alejarse, la lista llega sin ella
  c.x = 10 + NEAR_STATE_RADIUS - 1;
  room.sendSelfStates();
  assert.equal(got('h3', 'near_state').at(-1).h2[0], 37);
  c.x = 300;
  sent.length = 0;
  room.sendSelfStates();
  assert.deepEqual(Object.keys(got('h3', 'near_state').at(-1)), ['h3']);
  assert.ok(a.alive);
});

test('vida cercana: el compañero de bando y quien está muerto reciben la de todos los que les toca', () => {
  const { room, sent, a, c, got } = setup();
  a.team = 'A';
  c.team = 'A';
  sent.length = 0;
  room.sendSelfStates();
  assert.ok(got('h3', 'near_state').at(-1).h1, 'la de su compañero, aunque esté lejos');
  assert.equal(got('h3', 'near_state').at(-1).h2, undefined, 'la del rival lejano, no');
  c.team = null;
  c.alive = false;
  room.sendSelfStates();
  assert.deepEqual(Object.keys(got('h3', 'near_state').at(-1)).sort(), ['h1', 'h2', 'h3'], 'muerto: observa a cualquiera');
});

test('vida cercana: el aviso de daño lleva la vida solo a quien pegó, al herido y a quien está cerca', () => {
  const { room, sent, a, b, c, got } = setup();
  // c pega de lejos a b; a está al lado de b
  sent.length = 0;
  room.damagePlayer(b, 10, c, 'pistol');
  assert.equal(got('h3', 'player_damaged')[0].hp, b.hp, 'quien pegó');
  assert.equal(got('h3', 'player_damaged')[0].hpBefore, b.hp + 10);
  assert.equal(got('h2', 'player_damaged')[0].hp, b.hp, 'el herido');
  assert.equal(got('h1', 'player_damaged')[0].hp, b.hp, 'quien está cerca');
  // a pega a b: c, lejos, se entera del golpe pero no de la vida
  sent.length = 0;
  room.damagePlayer(b, 10, a, 'pistol');
  const far = got('h3', 'player_damaged');
  assert.equal(far.length, 1);
  assert.equal(far[0].hp, undefined);
  assert.equal(far[0].hpBefore, undefined);
  assert.equal(far[0].damage, 10);
});

test('vida cercana: el chaleco y lo que queda de escudo van con la vida; a toda la sala, solo si lleva escudo', () => {
  const { room, sent, a, b, c, got } = setup();
  assert.ok(!PLAYER_COLD_FIELDS.includes('armor'));
  b.armor = 55;
  b.shield = 33;
  const pub = room.serializePlayers();
  assert.equal(pub.h2.armor, undefined);
  assert.ok(pub.h2.shield > 33, 'lleva escudo: como nuevo para quien no lo ve de cerca');
  assert.equal(pub.h1.shield, 0);
  sent.length = 0;
  room.sendSelfStates();
  assert.deepEqual(got('h1', 'near_state').at(-1).h2.slice(2), [55, 33]);
  assert.equal(got('h3', 'near_state').at(-1).h2, undefined);
  // El cliente: de cerca, lo exacto; de lejos, solo que lo lleva
  const key = room.tickEncoder.encodeKeyframe({ t: 0, players: pub, wildlife: null, plane: null, storm: {}, aliveCount: 3 });
  const near = new WorldTickDecoder();
  near.setNear(room.nearStateOf(a));
  assert.equal(near.decode(key).players.h2.shield, 33);
  assert.equal(near.decode(key).players.h2.armor, 55);
  const far = new WorldTickDecoder();
  far.setNear(room.nearStateOf(c));
  assert.equal(far.decode(key).players.h2.shield, pub.h2.shield);
  assert.equal(far.decode(key).players.h2.armor, undefined);
  // El golpe: quien está lejos no recibe cuánto chaleco ni escudo le queda
  sent.length = 0;
  room.damagePlayer(b, 10, a, 'rifle', false, null, null, 'chest');
  assert.equal(got('h3', 'player_damaged')[0].armor, undefined);
  assert.equal(got('h3', 'player_damaged')[0].shield, undefined);
  assert.equal(got('h1', 'player_damaged')[0].armor, b.armor);
});

test('vida cercana: al caído le llega la vida que le quedó a quien lo eliminó, aunque esté lejos', () => {
  const { room, sent, b, c, got } = setup();
  c.hp = 64;
  sent.length = 0;
  room.damagePlayer(b, 500, c, 'pistol', true);
  assert.equal(got('h2', 'player_eliminated')[0].killerHp, 64);
  assert.equal(got('h1', 'player_eliminated')[0].killerHp, undefined);
});

test('vida cercana: el cliente junta lo recibido con el tick y deja sin vida a quien no está en la lista', () => {
  const { room } = setup();
  const dec = new WorldTickDecoder();
  const key = room.tickEncoder.encodeKeyframe({ t: 0, players: room.serializePlayers(), wildlife: null, plane: null, storm: {}, aliveCount: 3 });
  dec.setNear(room.nearStateOf(room.players.get('h1')));
  const snap = dec.decode(key);
  assert.equal(snap.players.h1.hp, 100);
  assert.equal(snap.players.h2.hp, 100);
  assert.equal(snap.players.h3.hp, undefined);
  assert.equal(snap.players.h3.mag, undefined);
});
