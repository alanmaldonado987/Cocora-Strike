// test/botsMalecon.test.js
// Bots en el Gran Malecón del Río (malecon_rio): malla de navegación propia del mapa (no la del Valle del Cocora, que
// antes se usaba con la misma semilla), puentes en la malla, nada de tirarse al río y salida trepando si caen.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { init as initRecast, NavMeshQuery } from '@recast-navigation/core';
import { generateTiledNavMesh } from '@recast-navigation/generators';
import { generateMap, isSwimmingAt, PLAYER_STATE } from '../shared/mapData.js';
import { NavService, navKey, computeNavPath } from '../server/nav/navService.js';
import { buildNavGeometry, buildNavConfig, maleconTerrainTriangles } from '../server/nav/navGeometry.js';
import { isWetSpot, findWaterExit } from '../server/room/bots.js';
import { GameRoom } from '../server/gameRoom.js';

const SEED = 20300;
const S = Math.SQRT1_2;
let map;
/** (cx, cz) del corredor del Malecón (a lo largo del río, de la orilla a la ciudad) a mundo, con la altura del suelo. */
const w = (cx, cz) => {
  const x = (cx - cz) * S;
  const z = (cx + cz) * S;
  return { x, y: map.getFloorBelowY(x, 3, z), z };
};

before(async () => {
  await initRecast();
  map = generateMap(SEED, 'malecon_rio');
});

function fakeIo() {
  const io = { emit() {}, to: () => io };
  return io;
}

function withFakeClock(fn) {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    return fn((ms) => { now += ms; });
  } finally {
    Date.now = realNow;
  }
}

test('navegación: la llave de la malla lleva el mapa; el Malecón no recibe la del Cocora', () => {
  assert.notEqual(navKey(SEED, 'cocora'), navKey(SEED, 'malecon_rio'));
  assert.equal(navKey(SEED), navKey(SEED, 'cocora'));
  const svc = new NavService({ log: {} });
  const posted = [];
  svc._ensureWorker = () => ({ postMessage: (m) => posted.push(m) });
  svc.request(SEED);
  svc.request(SEED, 'malecon_rio');
  svc.request(SEED, 'malecon_rio'); // una sola vez
  assert.deepEqual(posted, [{ seed: SEED, mapId: 'cocora' }, { seed: SEED, mapId: 'malecon_rio' }]);
  // Llega la del Cocora: el Malecón sigue sin malla (sus bots usan la esquiva local hasta que llegue la suya)
  const fakeNav = { seed: SEED, mapId: 'cocora' };
  svc._settle(navKey(SEED, 'cocora'), fakeNav);
  assert.equal(svc.getNav(SEED, 'cocora'), fakeNav);
  assert.equal(svc.getNav(SEED, 'malecon_rio'), null);
});

test('sala: al empezar en el Malecón se pide y se consulta la malla del Malecón', () => {
  const room = new GameRoom(fakeIo());
  clearInterval(room.tickInterval);
  const requests = [];
  const lookups = [];
  room.navService = {
    request: (seed, mapId = 'cocora') => requests.push(`${mapId}:${seed}`),
    getNav: (seed, mapId = 'cocora') => (lookups.push(`${mapId}:${seed}`), null)
  };
  room.configureBots({ botCount: 2, mapId: 'malecon_rio' });
  room.pickNextSeed();
  assert.ok(requests.includes(`malecon_rio:${room.nextSeed}`), `la sala pide la del mapa elegido: ${requests}`);
  room.startGame({ autoFillBots: false, botCount: 2, mapId: 'malecon_rio' });
  assert.ok(requests.includes(`malecon_rio:${room.seed}`));
  assert.ok(!requests.includes(`cocora:${room.seed}`), `no pide la del Cocora para la partida: ${requests}`);
  room.botNavMesh();
  assert.deepEqual(lookups, [`malecon_rio:${room.seed}`]);
});

test('malla del Malecón: sin agua honda, el puente de la boca del caño une las dos orillas', () => {
  // Suelo: ningún triángulo sobre el río ni los caños (salvo bajo un puente: ahí sube al tablero)
  const region = { cx: [380, 480], cz: [-70, -10] };
  const terrain = maleconTerrainTriangles(map, { cxRange: region.cx, czRange: region.cz });
  assert.ok(terrain.indices.length > 1000);
  const P = terrain.positions;
  let wet = 0;
  for (let k = 0; k < terrain.indices.length; k += 3) {
    const [a, b, c] = [terrain.indices[k] * 3, terrain.indices[k + 1] * 3, terrain.indices[k + 2] * 3];
    if (isWetSpot(map, (P[a] + P[b] + P[c]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3)) wet++;
  }
  assert.equal(wet, 0, 'triángulos de suelo sobre agua honda');

  const geo = buildNavGeometry(map, undefined, { maleconRegion: region });
  const r = generateTiledNavMesh(geo.positions, geo.indices, buildNavConfig());
  assert.ok(r.success);
  const nav = { query: new NavMeshQuery(r.navMesh) };
  // De una orilla del caño a la otra, por el puente (cz -26..-46) y sin pisar el agua
  const from = w(392, -36);
  const to = w(468, -36);
  const path = computeNavPath(nav, from, to, []);
  assert.ok(path, 'hay ruta');
  const end = path[path.length - 1];
  assert.ok(Math.hypot(end.x - to.x, end.z - to.z) < 0.5, 'llega a la otra orilla');
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    for (let d = 0; d <= len; d += 0.5) {
      const x = a.x + ((b.x - a.x) * d) / (len || 1);
      const z = a.z + ((b.z - a.z) * d) / (len || 1);
      assert.ok(!isWetSpot(map, x, z), `la ruta pasa por el agua en (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
  }
  // Un destino en medio del caño no se alcanza: la ruta se queda en la orilla
  const inWater = w(430, 10);
  assert.ok(isWetSpot(map, inWater.x, inWater.z));
  const wetPath = computeNavPath(nav, from, inWater, []);
  const wetEnd = wetPath?.[wetPath.length - 1];
  assert.ok(!wetEnd || !isWetSpot(map, wetEnd.x, wetEnd.z), 'la ruta no termina en el agua');
  nav.query.destroy();
  r.navMesh.destroy();
});

/** Sala en el Malecón con `n` bots en tierra, sin combate (solo navegación) y sin fin de partida por falta de humanos. */
function maleconRoom(n) {
  const room = new GameRoom(fakeIo());
  clearInterval(room.tickInterval);
  room.nextSeed = SEED;
  room.endMatchIfNoHumans = () => false;
  room.canBotSeeTarget = () => false;
  room.configureBots({ botDifficulty: 'normal', botCount: n });
  room.startGame({ autoFillBots: false, botCount: n, mapId: 'malecon_rio' });
  assert.equal(room.map.mapId, 'malecon_rio');
  return room;
}

test('bot en el río: nada a la orilla y sale trepando (sin que lo rescaten ni ahogarse)', () => {
  const room = maleconRoom(1);
  const bot = [...room.players.values()].find((p) => p.isBot);
  // Unos metros dentro del río, frente al paseo del sector Sur
  const cx = -300;
  const p = w(cx, room.map.getRiverEdgeCz(cx) - 5);
  assert.ok(isWetSpot(room.map, p.x, p.z), 'el punto de prueba está en el río');
  assert.ok(findWaterExit(room.map, p.x, p.z), 'hay orilla trepable cerca');
  Object.assign(bot, { state: PLAYER_STATE.GROUND, x: p.x, z: p.z, y: room.map.waterLevel - 0.5, vy: 0, onGround: false, hp: 100 });
  let outAt = -1;
  withFakeClock((advance) => {
    for (let i = 0; i < 20 * 20 && outAt < 0; i++) {
      advance(50);
      const px = bot.x;
      const pz = bot.z;
      room.tick();
      assert.ok(Math.hypot(bot.x - px, bot.z - pz) < 4, 'no lo teletransporta el rescate del río');
      if (i > 2 && !isSwimmingAt(room.map, bot.x, bot.y, bot.z) && !isWetSpot(room.map, bot.x, bot.z)) outAt = i;
    }
  });
  assert.ok(outAt > 0, `sale del agua en menos de 20 s (quedó en ${bot.x.toFixed(1)}, ${bot.z.toFixed(1)})`);
  assert.ok(bot.alive && bot.hp > 0);
});

test('bots en el Malecón: 40 s de paseo sin tirarse al río ni atascarse', () => {
  const room = maleconRoom(6);
  const bots = [...room.players.values()].filter((p) => p.isBot);
  // Ya en tierra, en los puntos donde aterrizan
  for (const b of bots) {
    const pt = room.pickBotLandingPoint();
    Object.assign(b, { state: PLAYER_STATE.GROUND, x: pt.x, z: pt.z, y: room.map.getFloorBelowY(pt.x, 50, pt.z), vy: 0, onGround: true });
    b.fallPeakY = b.y;
  }
  const deaths = [];
  const damage = room.damagePlayer.bind(room);
  room.damagePlayer = (v, amt, att, src, ...rest) => {
    const r = damage(v, amt, att, src, ...rest);
    if (!v.alive) deaths.push(src);
    return r;
  };
  const water = new Map();
  const ref = new Map(bots.map((b) => [b.id, { x: b.x, z: b.z, stuck: 0, maxStuck: 0 }]));
  withFakeClock((advance) => {
    for (let i = 1; i <= 20 * 40; i++) {
      advance(50);
      room.tick();
      for (const b of bots) {
        if (!b.alive) continue;
        if (b.isSwimming) water.set(b.id, (water.get(b.id) || 0) + 0.05);
        if (i % 100 === 0) {
          const r = ref.get(b.id);
          r.stuck = Math.hypot(b.x - r.x, b.z - r.z) < 2 ? r.stuck + 5 : 0;
          r.maxStuck = Math.max(r.maxStuck, r.stuck);
          r.x = b.x;
          r.z = b.z;
        }
      }
    }
  });
  assert.deepEqual(deaths.filter((d) => d === 'drown'), [], 'nadie se ahoga');
  for (const b of bots) {
    assert.ok((water.get(b.id) || 0) < 3, `${b.id} nadó ${(water.get(b.id) || 0).toFixed(1)} s`);
    assert.ok(ref.get(b.id).maxStuck <= 10, `${b.id} quieto ${ref.get(b.id).maxStuck} s seguidos`);
  }
});
