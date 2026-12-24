// Resumen del estado de la sala (server/recording/stateDigest.js): con él se compara una partida repetida, en Node o en Rust.
// Cada caso cambia un solo dato de una sala real: si el resumen no cambia, esa diferencia pasaría sin verse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { stateDigest, stateRows } from '../server/recording/stateDigest.js';
import { applyRoomInput, ROOM_OP } from '../server/roomInputs.js';
import { spawnBullet } from '../shared/bulletSim.js';
import { C2S } from '../shared/protocol.js';

const fakeIo = () => { const io = { emit() {}, to() { return io; }, except() { return io; } }; return io; };

/** Sala de Resurgimiento con dos personas, una por escuadra. */
function resurgenceRoom(mapId) {
  const room = new GameRoom(fakeIo(), { randomSeed: 3, clock: () => 1_700_000_000_000 });
  clearTimeout(room.tickInterval);
  const send = (ev, id, data) => applyRoomInput(room, ev, id, data);
  send(ROOM_OP.JOIN, 'a1', { name: 'Uno' });
  send(ROOM_OP.JOIN, 'b1', { name: 'Dos' });
  room.setResurgenceConfig({ fillBots: false, mapId });
  send(C2S.START_GAME, 'a1', { resurgence: true });
  assert.equal(room.map.mapId, mapId);
  return room;
}

const pueblo = resurgenceRoom('pueblo_atomico');
const carguero = resurgenceRoom('carguero');
const player = (room) => room.players.get('a1');
const first = (map) => map.values().next().value;

/** Dato que cambia → fila de stateRows donde debe verse. @type {[string, string, any, (room: any) => void][]} */
const CHANGES = [
  ['la posición de un jugador, en un solo bit', 'players', pueblo, (r) => { player(r).x += Number.EPSILON * 64; }],
  ['la munición del cargador', 'weapons', pueblo, (r) => { player(r).weapons.assault_rifle.mag -= 1; }],
  ['la reserva de munición', 'players', pueblo, (r) => { player(r).reserveAmmo -= 1; }],
  ['las vendas', 'players', pueblo, (r) => { player(r).bandages += 1; }],
  ['los explosivos que lleva', 'weapons', pueblo, (r) => { player(r).throwables = { 'v2:granada-humo': 2 }; }],
  ['un botín nuevo', 'loot', pueblo, (r) => { r.createLootItem('medkit', 1, 16, 1); }],
  ['un regalo abierto', 'loot', pueblo, (r) => { r.createLootItem('gift', 2, 16, 2).opened = true; }],
  ['una puerta abierta', 'doors', carguero, (r) => { const d = first(r.doorsById); d.isOpen = !d.isOpen; }],
  ['una puerta rota', 'doors', carguero, (r) => { first(r.doorsById).destroyed = true; }],
  ['una ventana rota', 'windows', carguero, (r) => { first(r.windowsById).broken = true; }],
  ['un contenedor movido', 'containers', carguero, (r) => { r.map.containers.at(-1).y -= 2.6; }],
  ['un contenedor destruido', 'containers', carguero, (r) => { r.map.containers[0].destroyed = true; }],
  ['una bala en vuelo', 'bullets', pueblo, (r) => { spawnBullet(r.ensureBulletPool(), 0, 17, 0, 700, 0, 0, 9.8, 2); }],
  ['una granada', 'projectiles', pueblo, (r) => { r.spawnProjectile('v2:granada-fragmentacion', player(r), 0, 17, 0, 5, 5, 0, r.now()); }],
  ['el humo de una granada', 'areas', pueblo, (r) => { r.areaEffects.push({ id: 9, kind: 'smoke', x: 0, y: 16, z: 0, r: 5, until: 1, owner: null, dps: 0 }); }],
  ['el marcador', 'match', pueblo, (r) => { r.teamMatch.score.A += 1; }],
  ['la hora de reaparición', 'match', pueblo, (r) => { r.teamMatch.respawnAt.set('b1', 1_700_000_005_000); }],
  ['el nivel en Carrera de armas', 'match', pueblo, (r) => { r.teamMatch.levels = new Map([['a1', 2]]); }],
  ['una petición de azar de más', 'random', pueblo, (r) => { r.random(); }],
  ['el radio de la zona', 'match', pueblo, (r) => { r.storm.radius -= 1; }]
];

for (const [what, row, room, change] of CHANGES) {
  test(`stateDigest: se nota ${what}`, () => {
    const digest = stateDigest(room);
    const rows = JSON.parse(JSON.stringify(stateRows(room)));
    assert.equal(stateDigest(room), digest, 'sin cambios, el mismo resumen');
    change(room);
    assert.notEqual(stateDigest(room), digest);
    const after = JSON.parse(JSON.stringify(stateRows(room)));
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(rows[k]));
    assert.deepEqual(changed, [row], 'solo cambia la fila de ese tema');
  });
}

test('stateRows: los números van con sus bits, para que Rust no imite cómo los escribe JavaScript', () => {
  player(pueblo).x = 1.5;
  player(pueblo).z = -0;
  const row = stateRows(pueblo).players.find(([id]) => id === 'a1');
  assert.ok(row.includes('3ff8000000000000'), '1,5');
  assert.ok(row.includes('8000000000000000'), '-0 no se confunde con 0');
  const hasNumber = (v) => typeof v === 'number' || (v && typeof v === 'object' && Object.values(v).some(hasNumber));
  assert.equal(hasNumber(stateRows(pueblo)), false);
  assert.equal(hasNumber(stateRows(carguero)), false);
});
