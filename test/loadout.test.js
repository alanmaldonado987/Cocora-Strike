// Selector de la sala: personaje (validación y viaje en el snapshot). El arma no se elige: todos con machete.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { sanitizers } from '../server/validation.js';
import { C2S } from '../shared/protocol.js';
import { WEAPONS } from '../shared/mapData.js';
import {
  CHARACTER_OPTIONS,
  STARTING_WEAPON_OPTIONS,
  PARACHUTE_OPTIONS,
  DEFAULT_LOADOUT,
  sanitizeLoadout,
  randomCharacter,
  randomParachute
} from '../shared/loadout.js';
import { WorldTickDecoder } from '../shared/snapshotCodec.js';

function fakeIo() {
  const events = [];
  const io = { events, emit(name, data) { events.push({ name, data }); }, to() { return io; } };
  return io;
}
const sock = (id) => ({ id, emit() {} });

test('loadout: el saneado acepta solo valores del catálogo (personaje y paracaídas)', () => {
  // El arma ya no se elige: cualquier valor (también de un perfil guardado de antes) vuelve al machete
  assert.deepEqual(sanitizeLoadout({ character: 'selva', weapon: 'smg' }), {
    character: 'selva',
    weapon: 'fists',
    parachute: 'auto'
  });
  assert.deepEqual(sanitizeLoadout({ character: 'paisa', weapon: 'fists', parachute: 'parachute_tactical' }), {
    character: 'paisa',
    weapon: 'fists',
    parachute: 'parachute_tactical'
  });
  assert.equal(sanitizeLoadout({ character: 'guerrillero' }).character, 'guerrillero');
  assert.equal(sanitizeLoadout({ parachute: 'parachute_airdrop' }).parachute, 'parachute_airdrop');
  assert.equal(sanitizeLoadout({ parachute: 'cohete_falso' }).parachute, 'auto');
  for (const o of [...CHARACTER_OPTIONS, ...STARTING_WEAPON_OPTIONS, ...PARACHUTE_OPTIONS]) {
    assert.ok(o.label && o.hint, `tarjeta sin texto: ${o.id}`);
  }
  assert.deepEqual(sanitizeLoadout({ character: 'ninja', weapon: 'sniper', parachute: 'invalido' }), DEFAULT_LOADOUT, 'francotirador no es arma inicial');
  assert.deepEqual(sanitizeLoadout(null), DEFAULT_LOADOUT);
  assert.deepEqual(sanitizers[C2S.SET_LOADOUT]({ character: 'oficial', weapon: 'pistol', parachute: 'parachute_military' }).loadout, {
    character: 'oficial',
    weapon: 'fists',
    parachute: 'parachute_military'
  });
  assert.deepEqual(STARTING_WEAPON_OPTIONS.map((o) => o.id), ['fists'], 'solo machete al empezar');
  assert.equal(sanitizers[C2S.SET_LOADOUT]({ character: 'base', level: 7.4 }).level, 7);
  assert.equal(sanitizers[C2S.SET_LOADOUT]('basura'), null);
  for (const o of STARTING_WEAPON_OPTIONS) assert.ok(WEAPONS[o.id], `arma inicial desconocida: ${o.id}`);
  for (let i = 0; i < 20; i++) {
    assert.notEqual(randomCharacter(), 'auto');
    assert.notEqual(randomParachute(), 'auto');
  }
  // Los personajes solo para humanos (p. ej. hechos a partir de una foto) no se reparten a los bots
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'Abelardo');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'Petro');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'Uribe');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'garra');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'bollo');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'neblina');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'cunado');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'maga');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'drifter');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'pibe');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'scout');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'ejecutiva');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'novia');
  for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'operadora');
  assert.equal(sanitizeLoadout({ character: 'Abelardo' }).character, 'Abelardo');
  assert.equal(sanitizeLoadout({ character: 'Petro' }).character, 'Petro');
  assert.equal(sanitizeLoadout({ character: 'Uribe' }).character, 'Uribe');
  assert.equal(sanitizeLoadout({ character: 'garra' }).character, 'garra');
  assert.equal(sanitizeLoadout({ character: 'bollo' }).character, 'bollo');
  assert.equal(sanitizeLoadout({ character: 'neblina' }).character, 'neblina');
  assert.equal(sanitizeLoadout({ character: 'cunado' }).character, 'cunado');
  assert.equal(sanitizeLoadout({ character: 'maga' }).character, 'maga');
  assert.equal(sanitizeLoadout({ character: 'drifter' }).character, 'drifter');
  assert.equal(sanitizeLoadout({ character: 'pibe' }).character, 'pibe');
  assert.equal(sanitizeLoadout({ character: 'scout' }).character, 'scout');
  assert.equal(sanitizeLoadout({ character: 'ejecutiva' }).character, 'ejecutiva');
  assert.equal(sanitizeLoadout({ character: 'novia' }).character, 'novia');
  assert.equal(sanitizeLoadout({ character: 'operadora' }).character, 'operadora');
  assert.ok(CHARACTER_OPTIONS.some((o) => o.id === 'auto'));
  assert.ok(PARACHUTE_OPTIONS.some((o) => o.id === 'auto'));
});

test('loadout: todos aparecen con el machete y personaje + paracaídas viajan en el world_tick', () => {
  const io = fakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer(sock('a'), 'Ana');
  room.addHumanPlayer(sock('b'), 'Beto');
  // Un cliente viejo o tramposo que manda un arma: el servidor la ignora pero respeta personaje y paracaídas válidos
  room.setLoadout('a', { character: 'montana', weapon: 'shotgun', parachute: 'parachute_airdrop' });
  room.startGame({ autoFillBots: false, botCount: 1 });
  const a = room.players.get('a');
  const b = room.players.get('b');
  assert.equal(a.equipped, 'fists');
  assert.equal(a.weapons.shotgun.unlocked, false, 'las armas solo salen del botín');
  assert.equal(a.reserveAmmo, b.reserveAmmo);
  assert.equal(b.equipped, 'fists');
  room.tick();
  const dec = new WorldTickDecoder();
  let snap = null;
  for (const e of io.events) if (e.name === 'world_tick') snap = dec.decode(e.data);
  assert.equal(snap.players.a.character, 'montana');
  assert.equal(snap.players.a.parachute, 'parachute_airdrop');
  assert.equal(snap.players.b.character, 'auto');
  assert.equal(snap.players.b.parachute, 'auto');
  const bot = Object.values(snap.players).find((p) => p.isBot);
  assert.ok(bot && bot.character !== 'auto', 'los bots llevan un uniforme concreto');
  assert.ok(bot && bot.parachute !== 'auto', 'los bots llevan un paracaídas concreto');
});

test('loadout: un bot no puede cambiarse el equipo y fuera de la sala no se reenvía el estado', () => {
  const io = fakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer(sock('a'), 'Ana');
  const before = io.events.filter((e) => e.name === 'lobby_state').length;
  room.setLoadout('a', { character: 'oficial', weapon: 'revolver' });
  assert.equal(io.events.filter((e) => e.name === 'lobby_state').length, before + 1);
  assert.equal(io.events.findLast((e) => e.name === 'lobby_state').data.players[0].character, 'oficial');
  room.setLoadout('nadie', { character: 'oficial', weapon: 'revolver' });
});
