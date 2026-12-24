// test/botsMalecon.test.js
// Bots en el Gran Malecón del Río (malecon_rio): malla de navegación propia del mapa (no la del Valle del Cocora, que
// antes se usaba con la misma semilla), puentes en la malla, nada de tirarse al río y salida trepando si caen.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { init as initRecast, NavMeshQuery } from '@recast-navigation/core';
import { generateTiledNavMesh } from '@recast-navigation/generators';
import { generateMap, getWaterDepthAt, isSwimmingAt, PLAYER_STATE } from '../shared/mapData.js';
import { NavService, navKey, computeNavPath } from '../server/nav/navService.js';
import { buildNavGeometry, buildNavConfig, maleconTerrainTriangles } from '../server/nav/navGeometry.js';
import { noteChase, hasGivenUp, CHASE_SKIP_MS } from '../server/room/botLoot.js';
import { isWetSpot, findWaterExit, isEnclosed } from '../server/room/bots.js';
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

/**
 * Sala en el Malecón con `n` bots en tierra, sin combate (solo navegación) y sin fin de partida por falta de humanos.
 * Con `randomSeed` el azar de la sala se repite igual.
 */
function maleconRoom(n, randomSeed = null) {
  const room = new GameRoom(fakeIo(), { randomSeed });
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

/** Deja a un bot de pie y armado en (x, z), sin nada pendiente de antes. */
function standBot(bot, { x, y, z }, weapon = null) {
  Object.assign(bot, { state: PLAYER_STATE.GROUND, x, y, z, vx: 0, vy: 0, vz: 0, onGround: true, hp: 100, fallPeakY: y });
  if (weapon) {
    Object.assign(bot.weapons[weapon], { unlocked: true, mag: 30 });
    Object.assign(bot, { equipped: weapon, reserveAmmo: 120 });
  }
}

/** Avanza `seconds` de partida a 20 ticks/s; `each` se llama tras cada tick. */
function play(room, seconds, each = null) {
  withFakeClock((advance) => {
    for (let i = 0; i < seconds * 20; i++) {
      advance(50);
      room.tick();
      each?.();
    }
  });
}

test('aterrizaje: ningún bot apunta al río, a un caño ni a un puente sobre el agua', () => {
  const room = maleconRoom(1, 5);
  for (let i = 0; i < 200; i++) {
    const pt = room.pickBotLandingPoint();
    assert.ok(getWaterDepthAt(room.map, pt.x, pt.z) < 0.3, `aterriza en el agua en (${pt.x.toFixed(1)}, ${pt.z.toFixed(1)})`);
  }
});

test('bot en el borde de un puente, por fuera de la baranda: vuelve al tablero', () => {
  // Entre la baranda (1,2 m) y el agua del caño: hacia fuera no se tira y la baranda no la saltan los bots
  for (const [cx, cz] of [[413.4, -46.7], [642.5, -49.9]]) {
    const room = maleconRoom(1, 5);
    room.loot.clear();
    const bot = [...room.players.values()].find((p) => p.isBot);
    const p = w(cx, cz);
    standBot(bot, { x: p.x, y: 0.32, z: p.z });
    play(room, 12);
    assert.ok(bot.alive);
    assert.ok(Math.hypot(bot.x - p.x, bot.z - p.z) > 3, `sigue parado en el borde (cx ${cx}, cz ${cz})`);
  }
});

test('bot con sus dos armas principales: no se queda rondando un arma pesada que no puede recoger', () => {
  const room = maleconRoom(1, 5);
  room.loot.clear();
  const bot = [...room.players.values()].find((p) => p.isBot);
  const p = w(-240, -45);
  standBot(bot, p, 'smg');
  standBot(bot, p, 'rifle');
  bot.throwables = { 'v2:granada-fragmentacion': 1 };
  const gun = room.createLootItem('lmg_m60', p.x, p.y, p.z);
  play(room, 15);
  assert.ok(room.loot.has(gun.id), 'no la recoge: ya lleva dos armas principales');
  assert.ok(Math.hypot(bot.x - p.x, bot.z - p.z) > 12, `sigue junto al arma (a ${Math.hypot(bot.x - p.x, bot.z - p.z).toFixed(1)} m)`);
});

test('bot con una ranura principal libre: sí va por el arma pesada', () => {
  const room = maleconRoom(1, 5);
  room.loot.clear();
  const bot = [...room.players.values()].find((p) => p.isBot);
  const p = w(-240, -45);
  standBot(bot, p, 'pistol');
  const at = w(-228, -45);
  room.createLootItem('lmg_m60', at.x, at.y, at.z);
  play(room, 6);
  assert.ok(bot.weapons.lmg_m60.unlocked, 'recogió la M60');
});

test('bot sin camino a un botín: desiste y sigue su paseo', () => {
  const room = maleconRoom(1, 5);
  room.loot.clear();
  const bot = [...room.players.values()].find((p) => p.isBot);
  const p = w(-240, -45);
  standBot(bot, p);
  // Lo tiene en cuenta (menos de 4 m de desnivel), pero ni saltando lo alcanza
  const gun = room.createLootItem('rifle', p.x, p.y, p.z);
  gun.y = p.y + 3.8;
  play(room, 20);
  assert.ok(room.loot.has(gun.id));
  assert.ok(Math.hypot(bot.x - p.x, bot.z - p.z) > 12, `sigue bajo el botín (a ${Math.hypot(bot.x - p.x, bot.z - p.z).toFixed(1)} m)`);
});

test('bot con varios botines sin camino en el mismo sitio: tras desistir de uno se aleja, no los prueba todos', () => {
  const room = maleconRoom(1, 5);
  room.loot.clear();
  const bot = [...room.players.values()].find((p) => p.isBot);
  const p = w(-240, -45);
  standBot(bot, p);
  for (let k = 0; k < 6; k++) room.createLootItem('rifle', p.x + k * 0.3, p.y, p.z).y = p.y + 3.8;
  let farthest = 0;
  play(room, 9, () => (farthest = Math.max(farthest, Math.hypot(bot.x - p.x, bot.z - p.z))));
  assert.ok(farthest > 8, `sigue bajo los botines (se alejó ${farthest.toFixed(1)} m)`);
});

test('bot que persigue algo que no alcanza: el reloj de la paciencia no se detiene mientras esquiva', () => {
  const ai = {};
  let gaveUpAt = 0;
  // Atascado: 1,2 s persiguiendo y 1,2 s esquivando (sin llamadas), a la misma distancia
  for (let ms = 0; ms <= 10000 && !gaveUpAt; ms += 50) {
    if (Math.floor(ms / 1200) % 2) continue;
    if (noteChase(ai, 'regalo', 10, ms, 3)) gaveUpAt = ms;
  }
  assert.ok(gaveUpAt >= 3000 && gaveUpAt < 4000, `desistió a los ${gaveUpAt} ms`);
  assert.ok(hasGivenUp(ai, 'regalo', gaveUpAt + 1000) && !hasGivenUp(ai, 'regalo', gaveUpAt + CHASE_SKIP_MS));
  // Acercarse, o dejar de perseguirlo un rato largo (una pelea), no cuenta como espera
  assert.ok(!noteChase(ai, 'otro', 10, 0, 3) && !noteChase(ai, 'otro', 8, 2900, 3) && !noteChase(ai, 'otro', 8, 5000, 3));
  assert.ok(!noteChase(ai, 'otro', 8, 60000, 3));
});

test('bot a pie hacia un carro al que no llega: desiste, no insiste contra el muro', () => {
  const room = maleconRoom(1, 5);
  room.loot.clear();
  const bot = [...room.players.values()].find((p) => p.isBot);
  // El edificio queda entre el bot y el carro
  standBot(bot, w(-148.7, -50));
  const car = [...room.vehicles.values()].find((v) => v.type === 'tesla_m3');
  const at = w(-152.3, -25.2);
  room.vehicles.clear();
  room.vehicles.set(car.id, Object.assign(car, { ...at, vx: 0, vz: 0 }));
  bot.ai.vehicleTrip = { id: car.id, goal: w(141, -70), until: Infinity, stuckT: 0, reverseUntil: 0, stucks: 0, ramId: null, ramUntil: 0, stopping: false };
  play(room, 9);
  assert.equal(bot.ai.vehicleTrip, null, 'sigue empeñado en ir al carro');
});

test('aterrizaje: ningún bot cae en un recinto cerrado, del que no sale o le cuesta', () => {
  const room = maleconRoom(1, 5);
  // Dentro del pabellón de cristal (una sola puerta: buscándola a ciegas no la encuentra a tiempo) y metido en su muro
  for (const [cx, cz] of [[-204.7, -52.3], [-200.5, -45.94], [-217.8, -45.7]]) {
    assert.ok(isEnclosed(room.map, w(cx, cz).x, w(cx, cz).z), `(${cx}, ${cz}) está cerrado`);
  }
  assert.ok(!isEnclosed(room.map, w(-240, -45).x, w(-240, -45).z), 'la plaza está abierta');
  assert.ok(!isEnclosed(room.map, w(49.8, -73.7).x, w(49.8, -73.7).z), 'la cancha de fútbol tiene portón');
  const bot = [...room.players.values()].find((p) => p.isBot);
  // Azar que apunta siempre a esos recintos: tiene que elegir otro punto
  const enclosed = w(-204.7, -52.3);
  const poi = room.map.landmarks.findIndex((m) => Math.abs(m.x - enclosed.x) < 29 && Math.abs(m.z - enclosed.z) < 29);
  assert.ok(poi >= 0, 'hay un sitio de interés junto al pabellón');
  const mark = room.map.landmarks[poi];
  const draws = [(poi + 0.5) / room.map.landmarks.length, (enclosed.x - mark.x) / 60 + 0.5, (enclosed.z - mark.z) / 60 + 0.5];
  const real = room.random.bind(room);
  room.random = () => draws.shift() ?? real();
  const pt = room.pickBotLandingPoint(bot);
  assert.ok(Math.hypot(pt.x - enclosed.x, pt.z - enclosed.z) > 0.1, 'aterriza en el recinto');
  assert.ok(!isEnclosed(room.map, pt.x, pt.z));
});

/** Sienta a un bot al volante de un carro puesto en `at`, a `speed` m/s hacia `toward`, con destino `goal`. */
function driveBot(room, at, toward, goal, speed) {
  const bot = [...room.players.values()].find((p) => p.isBot);
  room.loot.clear();
  const veh = [...room.vehicles.values()].find((v) => v.type === 'tesla_m3');
  const heading = Math.atan2(toward.x - at.x, toward.z - at.z);
  Object.assign(veh, { x: at.x, y: at.y + 0.1, z: at.z, heading, vx: Math.sin(heading) * speed, vy: 0, vz: Math.cos(heading) * speed });
  standBot(bot, { x: at.x + 1.5, y: at.y, z: at.z });
  assert.ok(room.handleVehicleEnter(bot.id, veh.id), 'se sube');
  bot.ai.vehicleTrip = { id: veh.id, goal: { x: goal.x, z: goal.z }, until: 0, stuckT: 0, reverseUntil: 0, stucks: 0, ramId: null, ramUntil: 0, stopping: false, drivingSince: 0 };
  return { bot, veh };
}

test('bot al volante que no avanza: se baja en vez de mecerse contra el obstáculo', () => {
  const room = maleconRoom(1, 5);
  const { bot } = driveBot(room, w(-320.7, -41.1), w(-310.7, -43.78), w(141, -70), 0);
  play(room, 9);
  assert.notEqual(bot.state, PLAYER_STATE.VEHICLE, 'sigue en el carro');
});

test('bot al volante con el río delante: frena, no se tira', () => {
  const room = maleconRoom(1, 5);
  // El destino queda al lado de la orilla y el carro llega lanzado hacia ella
  const { bot } = driveBot(room, w(-318.8, -47.7), w(-311.5, -54.5), w(-261, -54), 19);
  let swam = 0;
  play(room, 15, () => (swam += isWetSpot(room.map, bot.x, bot.z) ? 1 : 0));
  assert.equal(swam, 0, 'acabó en el río');
});

test('bot al volante con el río a un costado: no acelera hacia un roce que lo tire al agua', () => {
  const room = maleconRoom(1, 5);
  const { bot } = driveBot(room, w(0, -38), w(0.342, -38.94), w(200, -40), 14);
  let swam = 0;
  play(room, 12, () => (swam += isWetSpot(room.map, bot.x, bot.z) ? 1 : 0));
  assert.equal(swam, 0, 'acabó en el río');
});

test('bots en el Malecón: 40 s de paseo sin tirarse al río ni atascarse', () => {
  // Azar nuevo en cada corrida; si falla, el mensaje da la semilla para repetirlo igual con maleconRoom(6, semilla)
  const randomSeed = Date.now() % 1_000_000;
  const room = maleconRoom(6, randomSeed);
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
  assert.deepEqual(deaths.filter((d) => d === 'drown'), [], `nadie se ahoga (semilla ${randomSeed})`);
  for (const b of bots) {
    assert.ok((water.get(b.id) || 0) < 3, `${b.id} nadó ${(water.get(b.id) || 0).toFixed(1)} s (semilla ${randomSeed})`);
    assert.ok(ref.get(b.id).maxStuck <= 10, `${b.id} quieto ${ref.get(b.id).maxStuck} s seguidos (semilla ${randomSeed})`);
  }
});
