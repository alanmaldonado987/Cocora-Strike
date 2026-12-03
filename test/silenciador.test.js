// Silenciador: botín al azar con copias garantizadas, se guarda en los accesorios y el disparo sale "suppressed"
// solo si se tiene, va puesto y el arma lo admite
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { sightCatalogEntries } from '../server/room/loot.js';
import { sanitizers } from '../server/validation.js';
import { C2S, S2C } from '../shared/protocol.js';
import { LOOT_TYPES } from '../shared/mapData.js';
import { SUPPRESSOR_LOOT_TYPE, SUPPRESSIBLE_WEAPONS, canSuppress, isShotSuppressed } from '../shared/suppressor.js';

function openFieldRoom(events) {
  const io = {
    emit(ev, data) {
      events?.push([ev, data]);
    },
    to() {
      return io;
    }
  };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.phase = 'playing';
  return room;
}

test('silenciador: qué armas lo admiten', () => {
  for (const w of ['pistol', 'smg', 'assault_rifle', 'rifle', 'sniper']) assert.ok(canSuppress(w), w);
  for (const w of ['revolver', 'shotgun', 'lmg_m60', 'rocket_launcher', 'fists', 'throwable']) assert.ok(!canSuppress(w), w);
  assert.equal(isShotSuppressed({ suppressor: true }, 'smg'), true);
  assert.equal(isShotSuppressed({ suppressor: true }, 'smg', false), false, 'quitado con U');
  assert.equal(isShotSuppressed({ suppressor: true }, 'shotgun'), false);
  assert.equal(isShotSuppressed({}, 'smg'), false);
  assert.equal(isShotSuppressed(undefined, 'smg'), false);
  assert.ok(SUPPRESSIBLE_WEAPONS.length === 5);
});

test('silenciador: es un tipo de botín y el mapa garantiza algunas copias', () => {
  assert.equal(LOOT_TYPES[SUPPRESSOR_LOOT_TYPE]?.label, 'Silenciador');
  const n = sightCatalogEntries().filter((e) => e.type === SUPPRESSOR_LOOT_TYPE).length;
  assert.ok(n >= 3, `copias garantizadas (${n})`);
});

test('silenciador: recogerlo lo guarda en los accesorios, no se duplica y la práctica lo da', () => {
  const room = openFieldRoom();
  const p = room.createFreshParticipant('p1', 'Uno');
  room.players.set('p1', p);
  assert.equal(room.applyLootToPlayer(p, room.createLootItem(SUPPRESSOR_LOOT_TYPE, 0, 0, 0, false)), true);
  assert.equal(p.attachments.suppressor, true);
  assert.equal(room.applyLootToPlayer(p, room.createLootItem(SUPPRESSOR_LOOT_TYPE, 0, 0, 0, false)), false, 'ya lo tiene');
  const q = room.createFreshParticipant('p2', 'Dos');
  room.givePracticeArsenal(q);
  assert.equal(q.attachments.suppressor, true);
});

test('silenciador: el saneador del disparo conserva sup solo si es true', () => {
  const s = sanitizers[C2S.PLAYER_SHOOT];
  const base = { origin: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: 1 } };
  assert.equal(s({ ...base, sup: true }).sup, true);
  assert.equal(s({ ...base, sup: 'yes' }).sup, false);
  assert.equal(s(base).sup, false);
  // El mismo saneador deja pasar el blanco fijado del Javelin (antes se perdía)
  assert.equal(s({ ...base, lockId: 'abc' }).lockId, 'abc');
  assert.equal(s({ ...base, lockId: 5 }).lockId, null);
});

test('silenciador: el disparo sale marcado como silenciado solo con silenciador puesto y arma compatible', () => {
  const events = [];
  const room = openFieldRoom(events);
  const shooter = room.createFreshParticipant('a', 'A');
  const sx = 100;
  const sz = -150;
  const sy = room.map.getTerrainHeightAt(sx, sz);
  Object.assign(shooter, { alive: true, state: 'ground', x: sx, y: sy, z: sz, equipped: 'smg' });
  room.players.set('a', shooter);
  for (const w of ['smg', 'shotgun']) {
    shooter.weapons[w].unlocked = true;
    shooter.weapons[w].mag = 8;
  }
  const shoot = (weapon, sup) => {
    events.length = 0;
    shooter.equipped = weapon;
    shooter.lastShotAt = 0;
    shooter.reloadingUntil = 0;
    room.handleShoot('a', { origin: { x: sx, y: sy + 1.64, z: sz }, dir: { x: 0, y: 0, z: 1 }, viewTime: null, cookMs: 0, target: null, sup });
    const ev = events.find(([e]) => e === S2C.SHOT_FIRED);
    assert.ok(ev, `${weapon}: hubo disparo`);
    return ev[1].suppressed;
  };
  assert.equal(shoot('smg', true), false, 'sin silenciador recogido');
  shooter.attachments = { suppressor: true };
  assert.equal(shoot('smg', true), true);
  assert.equal(shoot('smg', false), false, 'quitado');
  assert.equal(shoot('shotgun', true), false, 'la escopeta no lo admite');
});
