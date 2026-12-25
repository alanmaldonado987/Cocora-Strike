// test/helpers/practiceScripts.mjs
// Guiones de la Práctica (partida libre) para comparar la sala de Rust con la de Node (test/salaRustPractica.test.js):
// muñecos de tiro, munición y curas que no se acaban, y la consola (`carro`, `ir`). Se graban con recordScriptedMatch
// (scriptedMatch.mjs), con los rayos de Rapier.

import { C2S } from '../../shared/protocol.js';
import { EXPLOSIVES, GAME_PHASE, PLAYER_INPUT_BUTTONS as B, WEAPONS } from '../../shared/config.js';
import { AIRDROP_CONFIG } from '../../server/room/airdrops.js';
import { createRNG } from '../../shared/math.js';
import { isScenarioMapId } from '../../shared/maps.js';
import { hasLineOfSight } from '../../shared/physics/raycast.js';
import { VEHICLE_TYPES } from '../../shared/vehicles.js';
import { azar, fight, flat, isExplosive, takeOut, useAt } from './resurgenceScripts.mjs';
import { peopleOf, startRoyale } from './royaleScripts.mjs';
import { openSpot } from './scriptedMatch.mjs';
import { all, joyride, landAt, wait } from './valleScripts.mjs';

const JOIN = 'op:join';
const AWAY = 'op:away';
const RESUME = 'op:resume';
const REMOVE = 'op:remove';

const C4 = Object.keys(EXPLOSIVES).find((t) => EXPLOSIVES[t].remote);
const FRAG = 'v2:granada-fragmentacion';
const TYPES = Object.keys(VEHICLE_TYPES);

/** Empieza una Práctica. Pide bots a propósito: en este modo no entra ninguno. */
const startPractice = (ctx, options) => startRoyale(ctx, { practice: true, botCount: 6, autoFillBots: true, ...options });

const dummiesOf = ({ room }) => [...room.players.values()].filter((p) => p.isDummy);
const carsOf = ({ room }) => [...room.vehicles.values()];
const teleport = (ctx, who, spot) => ctx.send(C2S.DEV_TELEPORT, who.id, { x: spot.x, z: spot.z });

/** El pecho del muñeco más cercano de los que se ven; si no se ve ninguno, del más cercano. */
function dummyNear(ctx, p) {
  const chests = dummiesOf(ctx).map((d) => ({ x: d.x, y: d.y + 1.1, z: d.z }));
  chests.sort((a, b) => flat(p, a) - flat(p, b));
  const eyes = { x: p.x, y: p.y + 1.6, z: p.z };
  return chests.find((c) => hasLineOfSight(ctx.room.map, eyes, c, 0.6)) ?? chests[0] ?? null;
}

/** Un sitio seco y despejado del mapa, cerca de (x, z). En un escenario, uno de sus puntos de salida. */
function clearSpot({ room }, x, z) {
  if (!isScenarioMapId(room.mapId)) return openSpot(room.map, x, z);
  return [...room.map.spawnPoints].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
}

/** Vacía el cargador de `weapon` contra el muñeco más cercano y recarga, `times` veces. */
function* emptyMagazines(ctx, who, weapon, times, seen) {
  const { p, id, client } = who;
  yield* takeOut(ctx, who, weapon);
  const spec = WEAPONS[weapon];
  for (let n = 0; n < times; n++) {
    for (let i = 0; i < 600 && p.alive && p.weapons[weapon].mag > 0; i++) {
      const aim = dummyNear(ctx, p);
      if (spec.deploy) client.steps(3, { yaw: Math.atan2(aim.x - p.x, aim.z - p.z), buttons: B.ADS });
      useAt(ctx, who, aim);
      yield;
    }
    if (p.weapons[weapon].mag > 0) throw new Error(`guion: ${id} no vació ${weapon}`);
    ctx.send(C2S.PLAYER_RELOAD, id);
    for (let i = 0; i < 300 && p.weapons[weapon].mag < spec.magSize; i++) {
      client.steps(3, {});
      yield;
    }
    (seen.reserves ??= []).push(spec.ownReserve ? p.weapons[weapon].reserve : p.reserveAmmo);
  }
}

/** Deja `n` explosivos de `type` (los que se tiran o se pegan) y anota con cuántos queda en la mochila. */
function* useMany(ctx, who, type, n, seen) {
  const { p, client } = who;
  yield* takeOut(ctx, who, 'throwable', type);
  let used = 0;
  for (let i = 0; i < n * 60 && used < n && p.alive; i++) {
    const before = ctx.room.projectiles?.size ?? 0;
    // Al piso, un poco adelante y girando: cada carga en su sitio
    const a = i / 7;
    useAt(ctx, who, { x: p.x + Math.sin(a) * 2.2, y: p.y, z: p.z + Math.cos(a) * 2.2 });
    yield;
    if ((ctx.room.projectiles?.size ?? 0) !== before) used++;
    client.steps(3, {});
    yield;
  }
  (seen.left ??= {})[type] = p.throwables[type];
}

/** Se cura con cada cosa después de lastimarse con una granada propia; no se gastan. */
function* healUp(ctx, who, seen) {
  const { p, id, client } = who;
  const before = [p.medkits, p.bandages];
  for (const itemType of ['bandage', 'medkit']) {
    yield* takeOut(ctx, who, 'throwable', FRAG);
    for (let i = 0; i < 1000 && p.alive && p.hp >= p.maxHp; i++) {
      // Contra el piso, cada vez más cerca: la primera que lo alcanza lo lastima sin matarlo
      const aim = { x: p.x + 7 - i / 125, y: p.y, z: p.z };
      if (i % 80 === 0) useAt(ctx, who, aim, { cookMs: 1500 });
      else client.steps(3, {});
      yield;
    }
    if (!p.alive || p.hp >= p.maxHp) throw new Error(`guion: ${id} no quedó herido (${p.hp})`);
    const hp = p.hp;
    ctx.send(C2S.PLAYER_HEAL, id, { itemType });
    for (let i = 0; i < 160 && p.hp <= hp; i++) {
      client.steps(3, {});
      yield;
    }
    (seen.healed ??= []).push(p.hp > hp);
    // Con el botiquín queda lleno; con la venda, casi: otra más para poder volver a lastimarse sin caer
    for (let k = 0; k < 6 && p.hp < p.maxHp; k++) {
      ctx.send(C2S.PLAYER_HEAL, id, { itemType: 'medkit' });
      yield* wait(120);
    }
  }
  seen.kept = before[0] === p.medkits && before[1] === p.bandages;
}

/** Los muñecos: llegan solos al aterrizar, se traen, no llegan al río y no caen. */
function* dummyTour(ctx, who, seen) {
  const { room, send } = ctx;
  const { p, id } = who;
  yield* wait(3);
  seen.dummies = dummiesOf(ctx).length;
  const first = dummiesOf(ctx).map((d) => d.id);
  const land = clearSpot(ctx, p.x + 40, p.z + 25);
  teleport(ctx, who, land);
  who.client.steps(3, { yaw: 2.1 });
  yield;
  send(C2S.PRACTICE_DUMMIES_HERE, id);
  yield;
  seen.sameDummies = dummiesOf(ctx).every((d, i) => d.id === first[i]);
  seen.nearDummy = flat(p, dummyNear(ctx, p));
  // Fuera del mapa: queda en el borde
  teleport(ctx, who, { x: 4900, z: -4900 });
  yield* wait(2);
  seen.edge = Math.max(Math.abs(p.x), Math.abs(p.z));
  send(C2S.PRACTICE_DUMMIES_HERE, id);
  yield* wait(2);
  teleport(ctx, who, land);
  yield* wait(20);
  send(C2S.PRACTICE_DUMMIES_HERE, id);
  yield;
  const river = room.map.isInWater && riverBank(ctx, p);
  if (river) {
    teleport(ctx, who, river);
    who.client.steps(3, { yaw: river.yaw });
    yield;
    send(C2S.PRACTICE_DUMMIES_HERE, id);
    yield;
    seen.wetDummies = dummiesOf(ctx).filter((d) => flat(d, p) < 7.5).length;
    teleport(ctx, who, land);
    yield* wait(20);
    send(C2S.PRACTICE_DUMMIES_HERE, id);
    yield;
  }
}

/** Una orilla con agua al frente a más de 8 m, y hacia dónde mirar; null si el mapa no tiene. */
function riverBank({ room: { map } }, from) {
  const wet = (x, z, over = 0.3) => map.isInWater(x, map.getGroundHeightAt(x, z) + over, z);
  for (let r = 0; r < 400; r += 12) {
    for (let k = 0; k < 24; k++) {
      const x = from.x + r * Math.cos((k / 12) * Math.PI);
      const z = from.z + r * Math.sin((k / 12) * Math.PI);
      if (wet(x, z, 0)) continue;
      for (let j = 0; j < 8; j++) {
        const yaw = (j / 4) * Math.PI;
        if ([10, 15, 20].every((d) => wet(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d))) return { x, z, yaw };
      }
    }
  }
  return null;
}

/** La consola: un vehículo de cada tipo hasta pasar el tope. El más viejo va ocupado, así que se queda. */
function* garage(ctx, who, rider, seen) {
  const { room, send } = ctx;
  const before = room.vehicles.size;
  send(C2S.DEV_SPAWN_VEHICLE, who.id, { type: 'avion' });
  seen.oddType = room.vehicles.size - before;
  const driver = rider ?? who;
  send(C2S.DEV_SPAWN_VEHICLE, driver.id, { type: 'moto', ride: true });
  yield;
  const veh = room.vehicles.get(driver.p.vehicleId);
  seen.rode = Boolean(veh);
  // Montado no se puede pedir otro ni ir a ninguna parte
  send(C2S.DEV_SPAWN_VEHICLE, driver.id, { type: 'hummer' });
  teleport(ctx, driver, { x: 0, z: 0 });
  yield;
  if (!rider) {
    send(C2S.VEHICLE_EXIT, who.id);
    yield* wait(3);
  }
  for (let i = 0; i < 13; i++) {
    who.client.steps(3, { yaw: i });
    yield;
    send(C2S.DEV_SPAWN_VEHICLE, who.id, { type: TYPES[i % TYPES.length] });
    yield* wait(2);
  }
  seen.cars = room.vehicles.size - before;
  seen.oldest = room.vehicles.has(veh.id);
  if (rider) {
    for (let i = 0; i < 60; i++) {
      rider.client.steps(3, { moveZ: 1, moveX: 0.2 });
      yield;
    }
    send(C2S.VEHICLE_EXIT, rider.id);
    yield* wait(5);
  }
}

/** Lo que cambia en la práctica sin tener que ver con los tiros: la hora, los modelos de armas y volver tras un corte. */
function* menus(ctx, who, seen) {
  const { room, send } = ctx;
  const { id } = who;
  send(C2S.SET_TIME_OF_DAY, id, { timeOfDay: 'night' });
  seen.night = room.timeOfDay === 'night';
  send(C2S.SET_WEAPON_SKINS, id, { skins: { pistol: 'glb:makarov' } });
  yield* wait(5);
  send(AWAY, id);
  yield* wait(20);
  send(RESUME, id, {});
  yield* wait(5);
}

/** Lanza una granada a sus pies hasta caer. */
function* giveUp(ctx, who) {
  yield* takeOut(ctx, who, 'throwable', FRAG);
  for (let i = 0; i < 900 && who.p?.alive; i++) {
    if (i % 25 === 0) useAt(ctx, who, { x: who.p.x + 0.4, y: who.p.y, z: who.p.z }, { cookMs: 2500 });
    else who.client.steps(3, {});
    yield;
  }
  if (who.p?.alive) throw new Error(`guion: ${who.id} no cayó`);
}

/**
 * `practica`: h1 aterriza (o empieza en tierra), dispara a los muñecos, gasta de todo y saca un vehículo tras otro; con
 * dos personas, h2 baja más tarde y cae antes. Con el último caído se acaba, y la siguiente es un Battle Royale normal.
 * @param {Record<string, any>} seen
 */
export const practica = (seen = {}, people = ['h1'], seed = 3) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startPractice(ctx, { people });
    const [h1, h2] = peopleOf(ctx, people, seed);
    seen.people = room.players.size;
    seen.plane = Boolean(room.plane);
    seen.zone = room.storm.timer;
    // Sin tierra firme aún no hay a quién traer
    send(C2S.PRACTICE_DUMMIES_HERE, 'h1');
    send(C2S.DEV_TELEPORT, 'h1', { x: 1, z: 1 });
    const route = room.plane ? clearSpot(ctx, (room.plane.startX + room.plane.endX) / 2 || 0, (room.plane.startZ + room.plane.endZ) / 2 || 0) : null;
    const spot = route ?? clearSpot(ctx, h1.p.x, h1.p.z);
    const land = (who, at) => (room.plane ? landAt(ctx, who, at, 6) : wait(5));

    const shooter = function* () {
      yield* land(h1, spot);
      yield* dummyTour(ctx, h1, seen);
      for (const weapon of ['assault_rifle', 'shotgun', 'rocket_launcher']) yield* emptyMagazines(ctx, h1, weapon, weapon === 'shotgun' ? 1 : 2, seen);
      seen.dummiesUp = dummiesOf(ctx).every((d) => d.alive && d.hp === d.maxHp);
      yield* healUp(ctx, h1, seen);
    };
    const partner = function* () {
      if (!h2) return;
      yield* land(h2, clearSpot(ctx, spot.x + 60, spot.z + 60));
      yield* menus(ctx, h2, seen);
      yield* useMany(ctx, h2, C4, 23, seen);
      seen.planted = [...room.projectiles.values()].filter((pr) => pr.owner === 'h2' && pr.placed).length;
      teleport(ctx, h2, clearSpot(ctx, h2.p.x + 70, h2.p.z));
      yield* wait(10);
      send(C2S.PLAYER_DETONATE, 'h2');
      yield* wait(60);
    };
    yield* all(shooter(), partner());
    if (!h2) yield* menus(ctx, h1, seen);
    if (room.plane) yield* garage(ctx, h1, h2, seen);
    send(JOIN, 'h9', { name: 'h9' }); // entra a mitad: mira
    // Hasta que caiga el segundo paquete aéreo
    const until = AIRDROP_CONFIG.practiceFirstAfterSec + AIRDROP_CONFIG.practiceEverySec + 30;
    if (room.plane) for (let i = 0; i < until * 20 && (seen.airdrops ?? 0) < 2; i++) {
      seen.airdrops = room.airdropCount;
      yield;
    }
    if (h2) {
      yield* giveUp(ctx, h2);
      yield* wait(20);
      seen.goesOn = room.phase === GAME_PHASE.PLAYING;
    }
    seen.still = room.storm.timer;
    yield* giveUp(ctx, h1);
    yield* wait(3);
    seen.phase = room.phase;
    seen.placement = h1.p.placement;
    send(C2S.RESET_LOBBY, 'h1');
    yield;
    seen.leftInLobby = dummiesOf(ctx).length;
    send(REMOVE, 'h9');
    yield* startRoyale(ctx, { people: ['h1'] });
    seen.next = { practice: room.practice, bots: [...room.players.values()].filter((p) => p.isBot).length, ammo: room.players.get('h1').reserveAmmo };
    yield* wait(40);
    seen.done = true;
  };

/** `n` carros de la consola, girando para que cada uno tenga su sitio. */
function* orderCars({ send }, { id, client }, n) {
  for (let i = 0; i < n; i++) {
    client.steps(3, { yaw: i * 0.7 });
    yield;
    send(C2S.DEV_SPAWN_VEHICLE, id, { type: TYPES[i % TYPES.length] });
    yield* wait(2);
  }
}

/** Vuelve a la sala desde la práctica con los muñecos puestos y empieza otra, sola o entre varias. */
export const practicaSeguida = (seen = {}, seed = 5) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startPractice(ctx, { people: ['h1', 'h2', 'h3'] });
    const [h1, h2, h3] = peopleOf(ctx, ['h1', 'h2', 'h3'], seed);
    const spot = clearSpot(ctx, 0, 0);
    if (room.plane) yield* all(landAt(ctx, h1, spot, 8), landAt(ctx, h2, spot, 8), landAt(ctx, h3, spot, 8));
    yield* wait(5);
    seen.first = dummiesOf(ctx).length;
    // La lista de la consola sigue en la partida siguiente, con los mismos números de vehículo
    yield* orderCars(ctx, h1, 4);
    // Dos se van y la que queda sigue; al irse también ella, se acaba
    send(C2S.PLAYER_FORFEIT, 'h2');
    yield* wait(5);
    send(REMOVE, 'h3');
    yield* wait(5);
    seen.goesOn = room.phase === GAME_PHASE.PLAYING;
    send(C2S.PLAYER_FORFEIT, 'h1');
    yield* wait(5);
    seen.phase = room.phase;
    if (room.phase !== GAME_PHASE.LOBBY) send(C2S.RESET_LOBBY, room.hostId);
    yield;
    seen.inLobby = dummiesOf(ctx).length;
    yield* startPractice(ctx, { people: ['h1', 'h2'] });
    if (room.plane) yield* landAt(ctx, h1, spot, 8);
    const mapCars = room.vehicles.size;
    yield* orderCars(ctx, h1, 9);
    seen.lost = mapCars + 9 - room.vehicles.size;
    seen.second = room.practice;
  };

// ---------- Azar ----------

/** Dispara al muñeco más cercano como si fuera de otro bando. */
function shootDummies(ctx, who) {
  const aim = dummyNear(ctx, who.p);
  if (aim && !isExplosive(who.p.equipped) && who.rng() < 0.7) useAt(ctx, who, aim);
  else fight(ctx, who, {});
}

const near = (p, rng, r) => ({ x: (p?.x ?? 0) + (rng() - 0.5) * r, z: (p?.z ?? 0) + (rng() - 0.5) * r });

const PRACTICE = {
  begin: (ctx) => startPractice(ctx),
  again: ({ room, send, mapId }) => send(C2S.START_GAME, room.hostId, { mapId, practice: true }),
  stray: {
    [C2S.VEHICLE_ENTER]: ({ ctx, p }) => ({ vehicleId: carsOf(ctx).sort((a, b) => flat(a, p ?? a) - flat(b, p ?? b))[0]?.id ?? 'veh_1' })
  },
  moods: [shootDummies, shootDummies, joyride]
};

/** Lo que escribe cada quien en la consola, de vez en cuando. */
export function typeAtRandom(ctx, rng, seen) {
  for (const id of ['h1', 'h2', 'h3', 'h4']) {
    if (rng() > 0.02) continue;
    const p = ctx.room.players.get(id);
    const r = rng();
    if (r < 0.3) ctx.send(C2S.PRACTICE_DUMMIES_HERE, id);
    else if (r < 0.6) ctx.send(C2S.DEV_SPAWN_VEHICLE, id, { type: TYPES[Math.floor(rng() * TYPES.length)], ride: rng() < 0.4 });
    else ctx.send(C2S.DEV_TELEPORT, id, near(rng() < 0.5 ? null : p, rng, rng() < 0.1 ? 2000 : 200));
    seen.typed = (seen.typed ?? 0) + 1;
  }
}

/** `azarPractica`: el `azar` del Resurgimiento (resurgenceScripts.mjs) en la Práctica, y además la consola. */
export const azarPractica = (seen = {}, seed = 1) =>
  function* (ctx) {
    const rng = createRNG(seed + 9001);
    const people = azar(seen, seed, {}, PRACTICE)(ctx);
    for (;;) {
      people.next();
      typeAtRandom(ctx, rng, seen);
      yield;
    }
  };
