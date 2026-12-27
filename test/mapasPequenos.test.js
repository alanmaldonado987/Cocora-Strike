// Pueblo atómico y Carguero elegidos en la sala: Battle Royale, Práctica y Equipos también se juegan en ellos. Con techo
// y paredes invisibles, se empieza en tierra, sin avión, vehículos ni paquetes aéreos, y con una zona de su tamaño.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { sanitizers } from '../server/validation.js';
import { C2S, S2C } from '../shared/protocol.js';
import { PLAYER_STATE, SCENARIO_MAP_IDS, MAP_CATALOG, generateMap } from '../shared/mapData.js';

function room() {
  const events = [];
  const io = { emit: (name, data) => events.push({ name, data }), to: () => io };
  const r = new GameRoom(io);
  clearInterval(r.tickInterval);
  r.addHumanPlayer({ id: 'h1', emit() {} }, 'Uno');
  r.addHumanPlayer({ id: 'h2', emit() {} }, 'Dos');
  return { r, events };
}
const inside = (b, p) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ;

for (const id of SCENARIO_MAP_IDS) {
  test(`${id}: se elige en la sala como los demás mapas`, () => {
    const { r } = room();
    assert.ok(MAP_CATALOG[id].name);
    assert.equal(sanitizers[C2S.CONFIGURE_BOTS]({ mapId: id }).mapId, id);
    r.configureBots({ mapId: id });
    assert.equal(r.lobbyState().mapId, id);
    assert.equal(r.resurgenceConfig.mapId, id, 'también es el de Resurgimiento');
    r.configureBots({ mapId: 'malecon_rio' });
    assert.equal(r.lobbyState().mapId, 'malecon_rio');
  });

  for (const practice of [false, true]) {
    test(`${id}: ${practice ? 'Práctica' : 'Battle Royale'} empieza en tierra`, () => {
      const { r, events } = room();
      r.configureBots({ mapId: id });
      r.startGame({ practice, botCount: practice ? 0 : 6, mapId: id });
      assert.equal(r.map.mapId, id);
      assert.equal(r.plane, null);
      assert.equal(r.vehicles.size, 0);
      assert.ok(r.loot.size > 0, 'sin botín');
      for (const item of r.loot.values()) assert.ok(inside(r.map.playBounds, item), 'botín fuera del mapa');
      const people = [...r.players.values()].filter((p) => !p.isDummy);
      for (const p of people) {
        assert.equal(p.state, PLAYER_STATE.GROUND);
        assert.ok(inside(r.map.playBounds, p), `${p.name} fuera del mapa`);
        assert.ok(Math.hypot(p.x - r.storm.centerX, p.z - r.storm.centerZ) < r.storm.radius, 'empieza en la tormenta');
      }
      assert.equal(new Set(people.map((p) => `${p.x},${p.z}`)).size, people.length, 'cada uno en su punto');
      assert.equal(events.find((e) => e.name === S2C.GAME_STARTED).data.plane, null);
      for (let i = 0; i < 60; i++) r.tick();
      for (const p of r.players.values()) if (p.alive) assert.ok(inside(r.map.playBounds, p) && p.y > r.map.getTerrainHeightAt(p.x, p.z) - 3, `${p.name} se salió`);
    });
  }

  test(`${id}: Equipos empieza en las bases del mapa aunque se pida avión`, () => {
    const { r } = room();
    r.configureBots({ mapId: id });
    r.setTeamConfig({ ...r.teamConfig, planeDrop: true, loot: true, teamSize: 3 });
    r.startGame({ teams: true, mapId: id });
    assert.equal(r.map.mapId, id);
    assert.equal(r.plane, null);
    assert.equal(r.vehicles.size, 0);
    assert.deepEqual(r.teamMatch.bases.A, r.map.teamBases.A);
    for (const p of r.players.values()) assert.ok(inside(r.map.playBounds, p), `${p.name} fuera del mapa`);
    for (const item of r.loot.values()) assert.ok(inside(r.map.playBounds, item), 'botín fuera del mapa');
  });

  test(`${id}: la zona se cierra dentro del mapa`, () => {
    const map = generateMap(7, id);
    const b = map.playBounds;
    assert.ok(map.stormStart.radius >= Math.hypot(b.maxX, b.maxZ), 'arranca por fuera de todo el mapa');
    const radii = map.stormPhases.map((p) => p.targetRadius);
    assert.deepEqual(radii, [...radii].sort((x, y) => y - x));
    assert.equal(radii.at(-1), 0);
    assert.ok(inside(b, map.clampStormCenter(500, -500)));
  });
}

test('Resurgimiento con otro escenario no cambia el mapa elegido en la sala', () => {
  const { r } = room();
  r.configureBots({ mapId: 'pueblo_atomico' });
  r.setResurgenceConfig({ ...r.resurgenceConfig, mapId: 'carguero' });
  r.startGame({ resurgence: true });
  assert.equal(r.map.mapId, 'carguero');
  assert.equal(r.lobbyState().mapId, 'pueblo_atomico');
});
