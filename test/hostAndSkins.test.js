// Sala: solo el anfitrión (primer humano) inicia/configura; la apariencia de armas se valida y viaja en el snapshot
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom, GAME_OVER_AUTO_LOBBY_MS } from '../server/gameRoom.js';
import { sanitizers } from '../server/validation.js';
import { C2S } from '../shared/protocol.js';
import { DEFAULT_WEAPON_SKINS, WEAPON_VARIANTS, sanitizeWeaponSkins } from '../shared/weaponVariants.js';
import { WorldTickDecoder } from '../shared/snapshotCodec.js';

function fakeIo() {
  const events = [];
  const io = { events, emit(name, data) { events.push({ name, data }); }, to() { return io; } };
  return io;
}
const sock = (id) => ({ id, emit() {} });

test('sala: el primer humano es el anfitrión y el cargo pasa al siguiente si se va', () => {
  const io = fakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer(sock('a'), 'Ana');
  room.addHumanPlayer(sock('b'), 'Beto');
  assert.equal(room.isHost('a'), true);
  assert.equal(room.isHost('b'), false);
  const state = io.events.findLast((e) => e.name === 'lobby_state').data;
  assert.equal(state.hostId, 'a', 'el estado del lobby informa quién es el anfitrión');
  room.removePlayer('a');
  assert.equal(room.isHost('b'), true);
});

test('sala: tras el fin de partida se vuelve solo al lobby', () => {
  const room = new GameRoom(fakeIo());
  clearInterval(room.tickInterval);
  room.addHumanPlayer(sock('a'), 'Ana');
  room.phase = 'ended';
  room.gameOverAt = Date.now() - GAME_OVER_AUTO_LOBBY_MS - 10;
  room.tick();
  assert.equal(room.phase, 'lobby');
});

test('apariencia: el saneado acepta solo variantes del catálogo', () => {
  const pistolId = WEAPON_VARIANTS.pistol[0].id;
  const skins = sanitizeWeaponSkins({ pistol: pistolId, rifle: 'no-existe', hack: 'x', fists: 'melee:karambit' });
  assert.equal(skins.pistol, pistolId);
  assert.equal(skins.rifle, DEFAULT_WEAPON_SKINS.rifle);
  assert.equal(skins.fists, DEFAULT_WEAPON_SKINS.fists, 'las armas blancas retiradas vuelven al machete');
  assert.equal('hack' in skins, false);
  assert.deepEqual(sanitizers[C2S.SET_WEAPON_SKINS]({ skins: { smg: 'glb:mp5' } }).skins.smg, 'glb:mp5');
  assert.equal(sanitizers[C2S.SET_WEAPON_SKINS]('basura'), null);
  for (const [slot, list] of Object.entries(WEAPON_VARIANTS)) {
    assert.equal(new Set(list.map((v) => v.id)).size, list.length, `ids repetidos en ${slot}`);
  }
});

test('apariencia: la elección de cada jugador llega a los demás en el world_tick', () => {
  const io = fakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.addHumanPlayer(sock('a'), 'Ana');
  room.addHumanPlayer(sock('b'), 'Beto');
  room.setWeaponSkins('a', sanitizeWeaponSkins({ assault_rifle: 'glb:m4a1' }));
  room.startGame({ autoFillBots: false, botCount: 1 });
  room.tick();
  const dec = new WorldTickDecoder();
  let snap = null;
  for (const e of io.events) if (e.name === 'world_tick') snap = dec.decode(e.data);
  assert.equal(snap.players.a.weaponSkins.assault_rifle, 'glb:m4a1');
  assert.equal(snap.players.b.weaponSkins.assault_rifle, DEFAULT_WEAPON_SKINS.assault_rifle);
  const bot = Object.values(snap.players).find((p) => p.isBot);
  assert.ok(bot && bot.weaponSkins && WEAPON_VARIANTS.pistol.some((v) => v.id === bot.weaponSkins.pistol));
});

test('sala: con 2 humanos ya no hay cuenta atrás automática (solo el anfitrión inicia)', () => {
  const room = new GameRoom(fakeIo());
  clearInterval(room.tickInterval);
  room.addHumanPlayer(sock('a'), 'Ana');
  room.addHumanPlayer(sock('b'), 'Beto');
  for (let i = 0; i < 20 * 15; i++) room.tick();
  assert.equal(room.phase, 'lobby');
});
