// Sala: el cliente sabe su id antes de ver la sala, y la partida libre arranca con un solo humano
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { S2C } from '../shared/protocol.js';

function room() {
  const events = [];
  const io = { emit(ev, d) { events.push(['all', ev, d]); }, to() { return io; } };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  return { r, events };
}

test('sala: LOBBY_JOINED (id propio) llega antes que el estado de la sala', () => {
  const { r, events } = room();
  r.addHumanPlayer({ id: 'h1', emit(ev, d) { events.push(['h1', ev, d]); } }, 'Uno');
  const joined = events.findIndex(([to, ev]) => to === 'h1' && ev === S2C.LOBBY_JOINED);
  const state = events.findIndex(([, ev]) => ev === S2C.LOBBY_STATE);
  assert.ok(joined >= 0 && state >= 0);
  assert.ok(joined < state, 'primero el id, después la sala');
  assert.equal(events[joined][2].selfId, 'h1');
  assert.equal(r.hostId, 'h1');
});

test('partida libre: un humano solo, sin bots, sin daño de tormenta ni fin de partida', () => {
  const { r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ practice: true, botCount: 6 });
  assert.equal(r.phase, 'playing');
  assert.equal([...r.players.values()].filter((p) => p.isBot).length, 0);
  const me = r.players.get('h1');
  me.state = 'ground';
  r.storm.radius = 1;
  r.storm.centerX = 9999;
  const hp = me.hp;
  for (let i = 0; i < 60; i++) r.updateStorm(0.1);
  assert.equal(me.hp, hp, 'la tormenta no daña');
  r.checkWinCondition();
  assert.equal(r.phase, 'playing', 'un solo vivo no termina la partida libre');
  r.resetToLobby(true);
  assert.equal(r.practice, false);
});

test('sala: la partida usa el mapa anunciado (nextSeed) y al volver al lobby se anuncia otro', () => {
  const { r, events } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  const announced = events.filter(([, ev]) => ev === S2C.LOBBY_STATE).pop()[2].nextSeed;
  assert.ok(Number.isInteger(announced));
  r.startGame({ practice: true });
  assert.equal(r.seed, announced, 'el cliente ya tiene armado este mapa');
  let changed = false;
  for (let i = 0; i < 20 && !changed; i++) {
    r.resetToLobby(true);
    changed = r.nextSeed !== announced;
    r.startGame({ practice: true });
  }
  assert.ok(changed, 'después de una partida se elige otro mapa');
});

test('partida libre: se empieza con todas las armas, explosivos y munición que no se acaba', async () => {
  const { WEAPONS, THROWABLE_WEAPON_ID, WEAPONS_AWAITING_MODEL } = await import('../shared/config.js');
  const { PRACTICE_RESERVE_AMMO, PRACTICE_THROWABLE } = await import('../server/room/explosives.js');
  const { r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ practice: true });
  const me = r.players.get('h1');
  for (const [id, spec] of Object.entries(WEAPONS)) {
    if (WEAPONS_AWAITING_MODEL.includes(id)) continue; // sin modelo todavía: nadie las lleva
    assert.ok(me.weapons[id].unlocked, `${id} desbloqueada`);
    if (id !== 'fists' && id !== THROWABLE_WEAPON_ID) assert.equal(me.weapons[id].mag, spec.magSize, `${id} con cargador lleno`);
  }
  assert.equal(me.reserveAmmo, PRACTICE_RESERVE_AMMO);
  assert.ok(Object.keys(me.throwables).length > 1, 'todos los explosivos');
  assert.equal(me.weaponSkins[THROWABLE_WEAPON_ID], PRACTICE_THROWABLE);
  // Recargar en práctica rellena la reserva
  me.state = 'ground';
  me.equipped = 'pistol';
  me.weapons.pistol.mag = 0;
  me.reserveAmmo = 3;
  me.reloadWeapon = 'pistol';
  me.reloadingUntil = Date.now() - 1;
  r.tick();
  assert.equal(me.reserveAmmo, PRACTICE_RESERVE_AMMO);
});

test('partida normal: no se regala el arsenal', () => {
  const { r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  r.startGame({ botCount: 0 });
  const me = r.players.get('h1');
  assert.equal(me.weapons.sniper.unlocked, false);
  assert.equal(me.reserveAmmo, 24);
});

test('sala: el anfitrión cede el liderazgo a otro humano (no a un bot ni si no es anfitrión)', () => {
  const { r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  assert.equal(r.hostId, 'h1');
  assert.equal(r.transferHost('h2', 'h2'), false, 'quien no es anfitrión no puede');
  r.addBot();
  const bot = [...r.players.values()].find((p) => p.isBot);
  if (bot) assert.equal(r.transferHost('h1', bot.id), false, 'un bot no puede ser anfitrión');
  assert.equal(r.transferHost('h1', 'h2'), true);
  assert.equal(r.hostId, 'h2');
});

test('sala: solo el anfitrión puede expulsar, y nunca a sí mismo ni a un bot', () => {
  const { r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  assert.equal(r.canKick('h1', 'h2'), true);
  assert.equal(r.canKick('h2', 'h1'), false);
  assert.equal(r.canKick('h1', 'h1'), false);
  assert.equal(r.canKick('h1', 'nadie'), false);
});

test('partida libre: curarse no gasta botiquines ni vendas (campo de entrenamiento)', () => {
  const { r } = room();
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.startGame({ practice: true });
  const me = r.players.get('h1');
  me.state = 'ground';
  for (const item of ['medkit', 'bandage']) {
    const before = { medkits: me.medkits, bandages: me.bandages };
    me.hp = 10;
    me.healingItem = item;
    me.healingUntil = Date.now() - 1;
    r.tick();
    assert.ok(me.hp > 10, `${item}: cura`);
    assert.deepEqual({ medkits: me.medkits, bandages: me.bandages }, before, `${item}: no se gasta`);
  }
  r.resetToLobby(true);
});
