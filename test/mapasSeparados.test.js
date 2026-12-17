// Reglas que eran del Cocora y se aplicaban también al Gran Malecón (malecon_rio), y estado que pasaba de una partida a
// la siguiente: botín del campo, fases de la zona, zona y bases de Equipos, atracciones y árboles con fruta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, createRNG, DEFAULT_MAP_SEED, STORM_PHASES, STORM_PHASES_LONG, STORM_STATE } from '../shared/mapData.js';
import { GameRoom } from '../server/gameRoom.js';
import { catalogLootEntries } from '../server/room/loot.js';
import { findTeamBases, teamZoneForMap } from '../server/room/teams.js';
import { ZONE_SIZES } from '../shared/teamMode.js';

const cocora = generateMap(DEFAULT_MAP_SEED, 'cocora');
const malecon = generateMap(DEFAULT_MAP_SEED, 'malecon_rio');

function createRoom(map) {
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.map = map;
  return room;
}

const onLand = (map, x, y, z) => {
  if (map.isInWater(x, (map.waterLevel ?? 12.4) + 0.2, z)) return false;
  const lim = map.limitPosition?.(x, z, 0);
  return !lim || (lim.x === x && lim.z === z);
};

test('Malecón: el botín del campo se coloca en tierra, dentro del mapa, y el catálogo completo aparece', () => {
  const room = createRoom(malecon);
  room.spawnInitialLoot(createRNG(3));
  const gifts = [...room.loot.values()].filter((it) => it.type === 'gift');
  const objects = gifts.flatMap((g) => g.contents);
  for (const g of gifts) assert.ok(onLand(malecon, g.x, g.y, g.z), `regalo en el agua o fuera del mapa (${g.x}, ${g.z})`);
  // Antes el campo buscaba sitios con las medidas del Cocora (±260 m, agua a 12.4): no colocaba ninguno
  const fixed = new Set(malecon.lootSpawns.map((s) => `${Math.round(s.x)},${Math.round(s.z)}`));
  const inField = gifts.filter((g) => !fixed.has(`${Math.round(g.x)},${Math.round(g.z)}`));
  assert.ok(inField.length >= 10, `regalos en el campo: ${inField.length}`);
  const types = new Set(objects.map((o) => o.type));
  for (const e of catalogLootEntries()) assert.ok(types.has(e.type), `falta ${e.type} del catálogo`);
});

test('Cocora: el botín del campo sigue igual (en tierra, fuera del río)', () => {
  const room = createRoom(cocora);
  room.spawnInitialLoot(createRNG(3));
  for (const g of room.loot.values()) assert.ok(!cocora.isInWater(g.x, 12.6, g.z), 'regalo en el río');
});

test('zona: el Malecón usa sus fases (el borde nunca va más rápido que ~5,5 m/s); el Cocora, las de siempre', () => {
  assert.equal(createRoom(cocora).stormPhases(), STORM_PHASES);
  const room = createRoom(malecon);
  room.practice = false;
  assert.equal(room.stormPhases(), STORM_PHASES_LONG);
  room.storm = room.createInitialStorm(createRNG(9));
  assert.equal(room.storm.radius, malecon.stormStart.radius);
  let prevR = room.storm.radius;
  let maxSpeed = 0;
  let phases = 0;
  for (let i = 0; i < 40000 && room.storm.state !== STORM_STATE.CLOSED; i++) {
    const before = room.storm.state;
    room.updateStorm(0.1);
    maxSpeed = Math.max(maxSpeed, (prevR - room.storm.radius) / 0.1);
    prevR = room.storm.radius;
    if (before === STORM_STATE.SHRINKING && room.storm.state !== STORM_STATE.SHRINKING) phases++;
  }
  assert.equal(phases, STORM_PHASES_LONG.length);
  assert.ok(maxSpeed <= 5.6, `el borde se mueve a ${maxSpeed.toFixed(1)} m/s`);
});

test('Equipos en el Malecón: «Mapa completo» cubre el corredor y ninguna base cae al agua', () => {
  const full = teamZoneForMap(malecon, ZONE_SIZES.full);
  assert.equal(full.radius, malecon.stormStart.radius);
  assert.equal(teamZoneForMap(cocora, ZONE_SIZES.full), ZONE_SIZES.full, 'el Cocora no cambia');
  for (const key of Object.keys(ZONE_SIZES)) {
    const zone = teamZoneForMap(malecon, ZONE_SIZES[key]);
    for (let s = 0; s < 8; s++) {
      const b = findTeamBases(malecon, createRNG(500 + s), zone);
      for (const p of [b.A, b.B, b.center]) assert.ok(onLand(malecon, p.x, 0, p.z), `${key}: base en el agua (${p.x}, ${p.z})`);
      const d = Math.hypot(b.A.x - b.B.x, b.A.z - b.B.z);
      assert.ok(Math.abs(d - zone.baseDistance) < 1, `${key}: bases a ${d.toFixed(0)} m`);
    }
  }
});

test('nueva partida: nadie sigue montado en una atracción y se olvidan los árboles con fruta del mapa anterior', () => {
  const room = createRoom(malecon);
  room.players.set('A', { id: 'A', ridingAttraction: { type: 'ferris', cabinIndex: 3 } });
  room._fruitRegrowing = new Set([{ id: 7, fruits: 0 }]);
  room.beginMatchMap({ mapId: 'cocora' });
  assert.equal(room.players.get('A').ridingAttraction, null);
  assert.equal(room._fruitRegrowing.size, 0);
});
