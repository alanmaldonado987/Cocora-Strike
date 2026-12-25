// test/helpers/vehiculoScripts.mjs
// Guiones con gente en los vehículos del Valle del Cocora, para comparar la sala de Rust con la de Node
// (test/salaRustVehiculos.test.js). Se graban con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier.

import { C2S } from '../../shared/protocol.js';
import { GAME_PHASE, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE } from '../../shared/config.js';
import { getRiverCenterWorldX } from '../../shared/math.js';
import { flat, isExplosive, takeOut, useAt } from './resurgenceScripts.mjs';
import { hunt, peopleOf, startRoyale } from './royaleScripts.mjs';
import { all, attack, fetch, giftsWith, landAt, wait } from './valleScripts.mjs';

/** Ticks que se espera como mucho a que pase algo; si no pasa, el guion falla en vez de grabar otra cosa. */
const WAIT_TICKS = 2400;

/** Espera quieto hasta que se cumpla `ready`. */
function* until(who, ready, what) {
  for (let i = 0; !ready(); i++) {
    if (i === WAIT_TICKS) throw new Error(`guion: ${who.id} se quedó esperando ${what}`);
    if (who.p?.alive) who.client.steps(3, {});
    yield;
  }
}

/** Quién va en cada asiento, con el número de su nombre y un punto en los vacíos: '1.34'. */
const seating = (veh) => veh.occupants.map((id) => id?.slice(1) ?? '.').join('');

/** Los vehículos de un tipo, en el orden en que aparecieron. */
export const ofType = ({ room }, type) => [...room.vehicles.values()].filter((v) => v.type === type);

/** A qué distancia del centro alcanza a subirse. */
const REACH = { hummer: 3.3, moto: 2.4, bicycle: 2.4, helicopter: 3.2 };

/** Llega junto a `veh`, a donde alcanza a subirse. */
const approach = (ctx, who, veh) => landAt(ctx, who, veh, REACH[veh.type]);

/**
 * Conduce hasta `spot` o hasta que `done()`, a lo sumo a `max` m/s. Si se atasca, retrocede un poco. Devuelve si llegó.
 */
export function* driveTo(who, veh, spot, { reach = 6, max = Infinity, buttons = 0, ticks = 900, done = () => false } = {}) {
  let still = 0;
  let back = 0;
  for (let i = 0; i < ticks; i++) {
    if (flat(veh, spot) < reach) return true;
    if (!who.p.alive || who.p.vehicleId !== veh.id || veh.destroyedAt || done()) return false;
    const turn = Math.atan2(spot.x - veh.x, spot.z - veh.z) - veh.heading;
    const side = Math.max(-1, Math.min(1, -2 * Math.atan2(Math.sin(turn), Math.cos(turn))));
    still = Math.abs(veh.speed) < 0.6 ? still + 1 : 0;
    if (still > 15) [still, back] = [0, 25];
    if (back > 0) back--;
    who.client.steps(3, back > 0 ? { moveX: -side, moveZ: -1 } : { moveX: side, moveZ: veh.speed < max ? 1 : 0, buttons });
    yield;
  }
  return false;
}

/**
 * `asientos`: h1 a h5 piden subirse al Hummer en el mismo tick y h5 no cabe; h2 iba recargando, h3 bailando y h4
 * curándose. Dan la vuelta por los asientos y se bajan. h6 y h7 piden la bicicleta en el mismo tick, h8 intenta subirse a
 * una moto que voló, y h9 pide otra desde el río.
 * @param {Record<string, any>} seen
 */
export const asientos = (seen = {}, seed = 3) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8, h9] = peopleOf(ctx, ids, seed);
    const [car] = ofType(ctx, 'hummer');
    const bike = ofType(ctx, 'bicycle')[3];
    const motos = ofType(ctx, 'moto');
    const moto = motos[4];
    const enter = (who, veh) => send(C2S.VEHICLE_ENTER, who.id, { vehicleId: veh.id });
    const swap = (who) => send(C2S.VEHICLE_SEAT, who.id);
    const leave = (who) => send(C2S.VEHICLE_EXIT, who.id);
    const riders = [h1, h2, h3, h4, h5];
    const here = new Set();
    const note = (what) => (seen.seats ??= []).push(`${what} ${seating(car)}`);

    const arrive = function* (who) {
      yield* approach(ctx, who, car);
      here.add(who.id);
    };
    /** h4 recoge con qué curarse. */
    const nurse = function* () {
      const gift = giftsWith(ctx, 'medkit', car)[0];
      yield* landAt(ctx, h4, gift, 2);
      send(C2S.PLAYER_PICKUP, 'h4', { lootId: gift.id });
      for (let i = 0; i < 60 && !h4.p.medkits; i++) {
        yield;
        h4.client.steps(3, {});
        const kit = [...room.loot.values()].find((l) => l.fromGift === gift.id && l.type === 'medkit');
        if (kit) send(C2S.PLAYER_PICKUP, 'h4', { lootId: kit.id });
      }
      yield* arrive(h4);
    };
    const gunner = function* () {
      yield* fetch(ctx, h2, 'assault_rifle', car);
      yield* takeOut(ctx, h2, 'assault_rifle');
      yield* arrive(h2);
    };
    const captain = function* () {
      yield* arrive(h1);
      enter(h1, { id: 'veh_99' }); // no existe
      yield* until(h1, () => here.size === riders.length, 'a los demás');
      // h5 golpea a h4, que se cura; h3 baila y h2 recarga
      yield* landAt(ctx, h5, h4.p, 1);
      for (let i = 0; i < 40 && h4.p.hp === h4.p.maxHp; i++) {
        useAt(ctx, h5, { x: h4.p.x, y: h4.p.y + 1.2, z: h4.p.z });
        h4.client.steps(3, {});
        yield;
      }
      send(C2S.PLAYER_EMOTE, 'h3', { id: 'salsa' });
      useAt(ctx, h2, { x: h2.p.x + 20, y: h2.p.y + 12, z: h2.p.z });
      send(C2S.PLAYER_HEAL, 'h4', { itemType: 'medkit' });
      yield* wait(3);
      send(C2S.PLAYER_RELOAD, 'h2');
      yield* wait(3);
      const now = room.now();
      seen.busy = [h2.p.reloadingUntil > now, h3.p.emote !== '', h4.p.healingUntil > now];
      for (const who of riders) enter(who, car);
      yield;
      note('suben');
      seen.stopped = [h2.p.reloadingUntil, h3.p.emote, h4.p.healingUntil, h4.p.healEnd];
      const stay = function* (ticks) {
        for (let i = 0; i < ticks; i++) {
          for (const who of riders) who.client.steps(3, { yaw: i * 0.02 });
          yield;
        }
      };
      yield* stay(20);
      swap(h2); // no hay asiento libre
      enter(h2, bike); // ya va en uno
      yield;
      note('lleno');
      leave(h1);
      yield* stay(4);
      note('baja h1');
      for (const who of [h2, h3, h4]) {
        swap(who);
        yield;
        note(`se corre ${who.id}`);
      }
      yield* stay(4);
      // Dos bajan por lados distintos; h5 entra donde quedó campo y h1 vuelve
      leave(h3);
      leave(h4);
      leave(h4); // ya no va en nada
      yield;
      note('bajan h3 y h4');
      enter(h5, car);
      yield;
      swap(h5);
      swap(h5);
      yield;
      note('h5 se corre dos veces');
      yield* stay(10);
      for (const who of [h2, h5]) leave(who);
      yield* wait(10);
      note('vacío');
      seen.out = riders.map((who) => who.p.state);
    };
    const cyclists = function* () {
      yield* all(approach(ctx, h6, bike), approach(ctx, h7, bike));
      for (let i = 0; i < 3; i++) {
        const [first, second] = i % 2 ? [h7, h6] : [h6, h7];
        yield* all(approach(ctx, h6, bike), approach(ctx, h7, bike));
        enter(first, bike);
        enter(second, bike);
        yield;
        (seen.bike ??= []).push(seating(bike));
        yield* wait(5);
        send(C2S.VEHICLE_SEAT, first.id); // solo hay uno
        leave(first);
        leave(second);
        yield* wait(5);
      }
    };
    const wrecker = function* () {
      yield* fetch(ctx, h8, 'rocket_launcher', motos[0]);
      yield* takeOut(ctx, h8, 'rocket_launcher');
      const wreck = motos[0];
      yield* attack(ctx, h8, () => (wreck.destroyedAt ? null : { x: wreck.x, y: wreck.y + 0.6, z: wreck.z }), { range: 30, min: 10 });
      yield* approach(ctx, h8, wreck);
      enter(h8, wreck);
      yield;
      seen.wreck = [Boolean(wreck.destroyedAt), room.vehicles.has(wreck.id), h8.p.state, flat(h8.p, wreck) < 2.5];
    };
    const swimmer = function* () {
      yield* landAt(ctx, h9, { x: moto.x + 6, z: moto.z + 3 }, 1);
      // La pide en cada paso mientras se acerca: se sube apenas alcanza
      for (let i = 0; i < 200 && !h9.p.vehicleId; i++) {
        const { p } = h9;
        seen.asked = flat(p, moto);
        const yaw = Math.atan2(moto.x - p.x, moto.z - p.z);
        h9.client.steps(3, { moveX: Math.sin(yaw) * 0.3, moveZ: Math.cos(yaw) * 0.3, yaw });
        enter(h9, moto);
        yield;
      }
      seen.boarded = h9.p.vehicleId === moto.id;
      leave(h9);
      yield* landAt(ctx, h9, { x: getRiverCenterWorldX(moto.z), z: moto.z }, 2);
      enter(h9, moto);
      yield;
      seen.swimming = [h9.p.isSwimming, h9.p.state];
    };
    yield* all(captain(), arrive(h3), arrive(h5), nurse(), gunner(), cyclists(), wrecker(), swimmer());
    yield* wait(20);
    seen.done = true;
  };

/** Se sube a `veh`; «quien llega primero, conduce». */
export function* board(ctx, who, veh) {
  yield* approach(ctx, who, veh);
  for (let i = 0; i < 60 && !who.p.vehicleId; i++) {
    ctx.send(C2S.VEHICLE_ENTER, who.id, { vehicleId: veh.id });
    yield;
  }
  if (who.p.alive && !who.p.vehicleId) throw new Error(`guion: ${who.id} no pudo subirse al ${veh.type}`);
}

/** El colisionador más cercano a `spot`, de `min` m en adelante; con `tags`, solo de esas etiquetas. */
function nearest({ room }, spot, tags, min = 0) {
  const mid = (c) => (c.type === 'cylinder' ? { x: c.x, z: c.z } : { x: (c.minX + c.maxX) / 2, z: (c.minZ + c.maxZ) / 2 });
  let best = null;
  for (const c of room.map.colliders.allColliders) {
    if (tags && !tags.includes(c.tag)) continue;
    const at = mid(c);
    const d = flat(at, spot);
    if (d >= min && (!best || d < best.d)) best = { ...at, d, tag: c.tag };
  }
  return best;
}

/** Anota en `list` cada golpe seco: cuánta velocidad pierde `veh` de un tick a otro. */
function* watchCrashes(ctx, veh, list) {
  let last = 0;
  while (ctx.room.vehicles.has(veh.id) && !veh.destroyedAt) {
    const now = Math.hypot(veh.vx, veh.vz);
    if (last - now > 6) list.push(Math.round(last - now));
    last = now;
    yield;
  }
}

/** Corre `main` hasta el final, con `others` al lado mientras dure. */
function* during(main, ...others) {
  while (!main.next().done) {
    for (const o of others) o.next();
    yield;
  }
}

/**
 * `conducir`: h1 vuelca un Hummer en la loma del monumento, h2 salta de una moto en marcha, h3 hunde la bicicleta en el río,
 * h4 muere de un tiro de h5 mientras maneja, y h6 y h7 se estrellan contra una casa y contra un árbol.
 * @param {Record<string, any>} seen
 */
export const conducir = (seen = {}, seed = 5) =>
  function* (ctx) {
    const { send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7] = peopleOf(ctx, ids, seed);
    const motos = ofType(ctx, 'moto');
    const hummers = ofType(ctx, 'hummer');
    const leave = (who) => send(C2S.VEHICLE_EXIT, who.id);
    seen.crashes = [];
    const roll = function* () {
      const car = hummers[1];
      yield* rollOver(ctx, h1, car);
      for (let i = 0; i < 30; i++) {
        h1.client.steps(3, { moveZ: 1 }); // volcado no anda
        yield;
      }
      seen.rolled = car.flipped;
      leave(h1);
    };
    const jumper = function* () {
      const moto = motos[0];
      yield* board(ctx, h2, moto);
      yield* driveTo(h2, moto, { x: 60, z: 28 }, { buttons: B.SPRINT, done: () => moto.speed > 13 });
      const { hp } = h2.p;
      seen.jumpSpeed = moto.speed;
      leave(h2);
      yield* wait(1);
      seen.jumpDamage = hp - h2.p.hp;
      yield* wait(60);
      seen.loose = [moto.occupants[0], Math.abs(moto.speed) < 1];
    };
    const swimmer = function* () {
      const [bike] = ofType(ctx, 'bicycle');
      yield* board(ctx, h3, bike);
      yield* driveTo(h3, bike, { x: getRiverCenterWorldX(bike.z), z: bike.z }, { reach: 1, done: () => !bike.engine });
      seen.drowned = !bike.engine;
      yield* wait(5);
      leave(h3);
    };
    const target = function* () {
      const moto = motos[3];
      yield* board(ctx, h4, moto);
      yield* until(h4, () => h5.ready, 'a h5');
      const line = { x: moto.x + 200, z: moto.z - 60 };
      yield* driveTo(h4, moto, line, {
        done: () => {
          h4.speed = moto.speed;
          return false;
        }
      });
      seen.shotAt = h4.speed;
      seen.empty = [moto.occupants[0], h4.p.vehicleId, h4.p.state, h4.p.alive];
    };
    const shooter = function* () {
      yield* fetch(ctx, h5, 'assault_rifle', motos[3]);
      yield* takeOut(ctx, h5, 'assault_rifle');
      yield* landAt(ctx, h5, { x: motos[3].x - 5, z: motos[3].z + 2 }, 2);
      yield* until(h5, () => h4.p.vehicleId, 'a que h4 se suba');
      h5.ready = true;
      yield* until(h5, () => h4.speed > 9 || !h4.p.alive, 'a que h4 ande');
      yield* attack(ctx, h5, () => (h4.p.alive ? { x: h4.p.x + h4.p.vx * 0.05, y: h4.p.y + 0.9, z: h4.p.z + h4.p.vz * 0.05 } : null), { range: 300 });
    };
    const crash = function* (who, veh, tags, min) {
      yield* board(ctx, who, veh);
      const spot = nearest(ctx, veh, tags, min);
      const hits = [];
      yield* during(
        driveTo(who, veh, spot, { reach: 0, ticks: 300, done: () => hits.length > 0 }),
        watchCrashes(ctx, veh, hits)
      );
      const nose = { x: veh.x + Math.sin(veh.heading) * 1.5, z: veh.z + Math.cos(veh.heading) * 1.5 };
      seen.crashes.push([veh.type, hits[0], nearest(ctx, nose).tag]);
      yield* wait(10);
      leave(who);
    };
    yield* all(roll(), jumper(), swimmer(), target(), shooter(), crash(h6, motos[1], ['house_chunk', 'era_structure'], 25), crash(h7, motos[2], ['tree_trunk', 'palm_trunk'], 27));
    seen.done = true;
    yield* wait(20);
  };

/** Operaciones de conexión (ROOM_OP de server/roomInputs.js, que aquí no se puede importar arriba). */
const AWAY = 'op:away';
const RESUME = 'op:resume';
const REMOVE = 'op:remove';

/**
 * `conductorAusente`: h1 deja de mandar mensajes con el Hummer en marcha y h2 pierde la red en una moto. Frenan solos, y los
 * dos vuelven a manejar. h3, que iba de pasajero, se queda callado sin que nada cambie, y h4 no vuelve: se queda sin red y
 * sale de la partida sentado.
 * @param {Record<string, any>} seen
 */
export const conductorAusente = (seen = {}, seed = 6) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5] = peopleOf(ctx, ids, seed);
    const [car] = ofType(ctx, 'hummer');
    const motos = ofType(ctx, 'moto');
    const ride = function* (who, veh, spot, { quiet, back, passenger }) {
      yield* board(ctx, who, veh);
      if (passenger) yield* until(who, () => passenger.p.vehicleId === veh.id, 'a quien lo acompaña');
      yield* driveTo(who, veh, spot, { done: () => veh.speed > 11 });
      const note = { fast: veh.speed };
      quiet();
      for (let i = 0; i < 160; i++) {
        yield;
        if (!note.stopped && Math.abs(veh.speed) < 0.05) note.stopped = i;
      }
      if (!back) return void ((seen.rides ??= {})[who.id] = note);
      back();
      note.at = { x: veh.x, z: veh.z };
      yield* driveTo(who, veh, spot, { ticks: 80 });
      note.again = flat(veh, note.at) > 10;
      delete note.at;
      (seen.rides ??= {})[who.id] = note;
      send(C2S.VEHICLE_EXIT, who.id);
    };
    const rider = function* () {
      yield* approach(ctx, h3, car);
      yield* until(h3, () => car.occupants[0], 'a que suba h1');
      yield* board(ctx, h3, car);
      for (let i = 0; i < 40; i++) {
        h3.client.steps(3, { yaw: 1 });
        yield;
      }
      // Se queda callado hasta el final
    };
    yield* all(
      ride(h1, car, { x: 78, z: 120 }, { quiet: () => {}, back: () => {}, passenger: h3 }),
      rider(),
      ride(h2, motos[0], { x: 60, z: 28 }, { quiet: () => send(AWAY, 'h2'), back: () => send(RESUME, 'h2', {}) }),
      ride(h4, motos[3], { x: -40, z: 130 }, { quiet: () => send(AWAY, 'h4') }),
      landAt(ctx, h5, { x: -100, z: 100 }, 5)
    );
    seen.seated = [h3.p.vehicleId, h4.p.vehicleId, h4.p.away].map(Boolean);
    send(REMOVE, 'h4');
    yield;
    seen.left = [room.players.has('h4'), motos[3].occupants[0]];
    yield* wait(20);
    seen.done = true;
  };

/** Lleva el Hummer del cañón a la loma del monumento y lo vuelca. */
function* rollOver(ctx, who, car) {
  yield* board(ctx, who, car);
  for (const spot of [{ x: -15, z: -110 }, { x: -15, z: -66 }]) yield* driveTo(who, car, spot, { done: () => car.flipped });
  if (!car.flipped) throw new Error('guion: el Hummer no se volcó');
}

/**
 * `atropellos`: h1 atropella a h3 por la derecha y a h2, por la izquierda, hasta matarlo; la moto que h5 suelta en marcha se
 * lleva a h6; h7 caza un oso con el Hummer y h4 un chigüiro con la moto; y h9 salta por encima de la moto en la que h8 va
 * muy despacio.
 * @param {Record<string, any>} seen
 */
export const atropellos = (seen = {}, seed = 7) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8, h9] = peopleOf(ctx, ids, seed);
    const hummers = ofType(ctx, 'hummer');
    const motos = ofType(ctx, 'moto');
    const leave = (who) => send(C2S.VEHICLE_EXIT, who.id);
    /** Un punto a `side` m del costado de `at`, visto desde `veh`. */
    const beside = (veh, at, side) => {
      const yaw = Math.atan2(at.x - veh.x, at.z - veh.z);
      return { x: at.x + Math.cos(yaw) * side, z: at.z - Math.sin(yaw) * side };
    };
    /** Persigue a `prey()` con el vehículo hasta golpearlo; `side`, por cuál costado. */
    const ram = function* (who, veh, prey, { side = 0, ticks = 500 } = {}) {
      const { hp } = prey();
      for (let i = 0; i < ticks && prey().alive && prey().hp === hp && !veh.destroyedAt; i++) {
        yield* driveTo(who, veh, beside(veh, prey(), side), { reach: 0, ticks: 1 });
      }
      return prey().hp < hp || !prey().alive;
    };
    const stand = function* (who, spot) {
      yield* landAt(ctx, who, spot, 1.5);
      while (who.p.alive && !seen.done) {
        who.client.steps(3, {});
        yield;
      }
    };
    const chase = function* () {
      const car = hummers[0];
      yield* board(ctx, h1, car);
      yield* until(h1, () => [h2, h3].every(({ p }) => p.state === PLAYER_STATE.GROUND && p.onGround), 'a h2 y h3');
      seen.sides = [yield* ram(h1, car, () => h3.p, { side: 1.1 }), yield* ram(h1, car, () => h2.p, { side: -1.1 })];
      while (h2.p.alive && !car.destroyedAt && h1.p.vehicleId) if (!(yield* ram(h1, car, () => h2.p))) break;
      seen.killed = [h2.p.alive, h1.p.kills];
    };
    const loose = function* () {
      const moto = motos[3];
      yield* board(ctx, h5, moto);
      yield* until(h5, () => h6.p.state === PLAYER_STATE.GROUND && h6.p.onGround, 'a h6');
      yield* driveTo(h5, moto, h6.p, { reach: 9 });
      seen.looseSpeed = moto.speed;
      leave(h5);
      const { hp } = h6.p;
      yield* wait(20);
      seen.looseHit = [hp - h6.p.hp, moto.occupants[0]];
    };
    const hunt = function* (who, veh, species) {
      yield* board(ctx, who, veh);
      const [prey] = [...room.wildlife.values()].filter((a) => a.alive && a.species === species).sort((a, b) => flat(a, veh) - flat(b, veh));
      for (let i = 0; i < 6 && prey.alive && who.p.vehicleId; i++) yield* ram(who, veh, () => prey);
      (seen.hunted ??= {})[species] = !prey.alive;
    };
    const slow = function* () {
      const moto = motos[4];
      yield* board(ctx, h8, moto);
      yield* until(h8, () => flat(h9.p, moto) < 6 && h9.p.state === PLAYER_STATE.GROUND, 'a h9');
      for (let i = 0; i < 600 && !seen.hopped; i++) {
        h8.client.steps(3, { moveZ: Math.abs(moto.speed) < 1.2 ? 0.3 : 0, moveX: 1 });
        yield;
      }
    };
    const hopper = function* () {
      const moto = motos[4];
      yield* landAt(ctx, h9, { x: moto.x + 4, z: moto.z }, 1.5);
      yield* until(h9, () => moto.occupants[0], 'a h8');
      const { hp } = h9.p;
      for (let i = 0; i < 600 && h9.p.alive; i++) {
        const { p } = h9;
        if (p.isVaulting) {
          seen.hopped = true;
          seen.hopSpeed = Math.max(seen.hopSpeed ?? 0, Math.abs(moto.speed));
        }
        // Corre contra ella y salta; si queda pegado a un lado, toma impulso
        const yaw = Math.atan2(moto.x - p.x, moto.z - p.z) + (i % 40 > 30 ? Math.PI : 0);
        h9.client.steps(3, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, buttons: i % 4 === 0 ? B.JUMP : 0 });
        yield;
        if (seen.hopped && !p.isVaulting) break;
      }
      seen.unhurt = h9.p.hp === hp;
    };
    const main = all(chase(), loose(), hunt(h7, hummers[1], 'bear'), hunt(h4, motos[2], 'capybara'), slow(), hopper());
    yield* during(main, stand(h2, { x: 140, z: -112 }), stand(h3, { x: 118, z: -56 }), stand(h6, { x: motos[3].x + 30, z: motos[3].z }));
    seen.done = true;
    yield* wait(20);
  };

/**
 * `choques`: el Hummer de h1 embiste la moto de h2 hasta destruirla; h3 y h4 se estrellan de frente en dos motos; h5 empuja
 * una bicicleta parada; y h6 vuelca un Hummer que h7 empieza a enderezar, lo deja a la mitad y h8 lo termina.
 * @param {Record<string, any>} seen
 */
export const choques = (seen = {}, seed = 8) =>
  function* (ctx) {
    const { send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8] = peopleOf(ctx, ids, seed);
    const hummers = ofType(ctx, 'hummer');
    const motos = ofType(ctx, 'moto');
    const sit = function* (who, veh) {
      yield* board(ctx, who, veh);
      while (who.p.alive && who.p.vehicleId) {
        who.client.steps(3, {});
        yield;
      }
    };
    const rammer = function* () {
      const [car] = hummers;
      const moto = motos[4];
      yield* board(ctx, h1, car);
      yield* until(h1, () => moto.occupants[0], 'a h2');
      for (let i = 0; i < 8 && !moto.destroyedAt && !car.destroyedAt; i++) {
        const { hp } = moto;
        yield* driveTo(h1, car, moto, { reach: 0, ticks: 700, done: () => moto.hp < hp });
        // Toma impulso otra vez
        for (let k = 0; k < 50 && !moto.destroyedAt; k++) {
          h1.client.steps(3, { moveZ: -1 });
          yield;
        }
      }
      seen.rammed = [Boolean(moto.destroyedAt), h2.p.alive, h1.p.kills, car.hp < 900];
    };
    /** Cada uno llega por su lado al mismo claro, frenan y se van el uno contra el otro. */
    const headOn = function* (who, veh, other, rival) {
      yield* board(ctx, who, veh);
      yield* driveTo(who, veh, ofType(ctx, 'bicycle')[3], { reach: 15, max: 8 });
      while (who.p.alive && veh.speed > 0.5) {
        who.client.steps(3, { moveZ: -1 });
        yield;
      }
      who.set = true;
      yield* until(who, () => rival.set, 'al otro');
      const { hp } = veh;
      yield* driveTo(who, veh, other, { reach: 0, ticks: 200, done: () => veh.hp < hp });
      yield* wait(5);
      seen.headOn = { ...seen.headOn, [who.id]: [flat(veh, other), hp - veh.hp] };
    };
    const pusher = function* () {
      const car = hummers[2];
      const parked = ofType(ctx, 'bicycle')[2];
      const at = { x: parked.x, z: parked.z };
      yield* board(ctx, h5, car);
      yield* driveTo(h5, car, parked, { reach: 0, ticks: 900, done: () => flat(parked, at) > 0.5 });
      seen.pushed = flat(parked, at);
    };
    const flipper = function* () {
      yield* rollOver(ctx, h6, hummers[1]);
      send(C2S.VEHICLE_EXIT, 'h6');
      seen.flipped = true;
    };
    const push = (who) => send(C2S.VEHICLE_FLIP, who.id, { vehicleId: hummers[1].id });
    const rescue = function* () {
      const car = hummers[1];
      const near = { x: -15, z: -88 };
      yield* all(landAt(ctx, h7, near, 6), landAt(ctx, h8, near, 6));
      yield* until(h7, () => seen.flipped, 'a que se vuelque');
      push(h7); // aún está lejos
      let still = 0;
      yield* until(h7, () => (still = Math.hypot(car.vx, car.vz) < 0.05 ? still + 1 : 0) > 20, 'a que deje de resbalar');
      yield* all(approach(ctx, h7, car), approach(ctx, h8, car));
      const pushes = function* (who, times) {
        for (let i = 0; i < times; i++) {
          push(who);
          for (let k = 0; k < 5; k++) {
            who.client.steps(3, {});
            yield;
          }
        }
      };
      yield* pushes(h7, 3);
      const before = car.flipT;
      yield* landAt(ctx, h7, { x: car.x + 9, z: car.z }, 1);
      push(h7); // se alejó: vuelve a empezar
      yield;
      seen.reset = [before, car.flipT];
      yield* pushes(h8, 4);
      yield* approach(ctx, h7, car);
      push(h7); // releva a h8, desde cero
      yield;
      seen.relief = car.flipT;
      yield* pushes(h8, 5);
      seen.almost = car.flipped;
      yield* pushes(h8, 1);
      seen.righted = !car.flipped;
      yield* board(ctx, h8, car);
      seen.again = yield* driveTo(h8, car, { x: car.x - 15, z: car.z + 25 }, { ticks: 200 });
    };
    const main = all(rammer(), headOn(h3, motos[0], motos[5], h4), headOn(h4, motos[5], motos[0], h3), pusher(), flipper(), rescue());
    yield* during(main, sit(h2, motos[4]));
    seen.done = true;
    yield* wait(20);
  };

/** Un punto en los ejes de `veh`: `side` m a su izquierda, `ahead` m adelante y `up` m por encima de sus ruedas. */
const around = (veh, side, ahead, up = 1.6) => ({
  x: veh.x + Math.cos(veh.heading) * side + Math.sin(veh.heading) * ahead,
  y: veh.y + up,
  z: veh.z - Math.sin(veh.heading) * side + Math.cos(veh.heading) * ahead
});

/** Dispara hacia `aim` desde el asiento; devuelve cuántos cartuchos gastó. */
function* seatShot({ send }, { id, client, p }, aim, extra = {}) {
  const gun = p.weapons[p.equipped];
  const { mag } = gun;
  const origin = { x: p.x, y: p.y + 1.25, z: p.z };
  client.steps(3, { yaw: Math.atan2(aim.x - p.x, aim.z - p.z) });
  send(C2S.PLAYER_SHOOT, id, { origin, dir: { x: aim.x - origin.x, y: aim.y - origin.y, z: aim.z - origin.z }, ...extra });
  yield;
  const spent = mag - gun.mag;
  yield* wait(8);
  return spent;
}

/** Sigue sentado, sin hacer nada, hasta que `done()` o lo maten. */
function* ride(who, done) {
  while (who.p.alive && who.p.vehicleId && !done()) {
    who.client.steps(3, {});
    yield;
  }
}

/**
 * `tirosDesdeElAsiento`: h2, h3 y h4 disparan desde el Hummer que maneja h1; ni h1 ni hacia dentro ni la M2 de h3 disparan.
 * h7, al lado, y h9, por detrás, solo alcanzan a quien acaba de disparar por su ventana. h6 dispara desde la moto de h5,
 * parada y en marcha, y h8 les da a los dos.
 * @param {Record<string, any>} seen
 */
export const tirosDesdeElAsiento = (seen = {}, seed = 9) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8, h9] = peopleOf(ctx, ids, seed);
    const [car] = ofType(ctx, 'hummer');
    const moto = ofType(ctx, 'moto')[3];
    const ready = new Set();
    const arm = function* (who, near, ...guns) {
      for (const gun of guns) yield* fetch(ctx, who, gun, near);
      yield* takeOut(ctx, who, ...(guns[0].includes(':') ? ['throwable', guns[0]] : [guns[0]]));
    };
    const gather = function* (who, spot, reach, ...guns) {
      yield* arm(who, spot, ...guns);
      yield* landAt(ctx, who, spot, reach);
      ready.add(who.id);
      who.client.steps(3, {});
    };
    /** `shooter` le tira a `spot`: cuánto pierden quien va en `rider` y el carro. */
    const probe = function* (shooter, spot, rider) {
      const before = [rider.p.hp, car.hp];
      useAt(ctx, shooter, spot);
      yield* wait(9);
      return [before[0] - rider.p.hp, before[1] - car.hp].map((lost) => lost > 0);
    };
    yield* all(
      gather(h1, car, 3, 'assault_rifle'),
      gather(h2, car, 3, 'assault_rifle'),
      gather(h3, car, 3, 'hmg_m2', 'v2:bomba-mochila'),
      gather(h4, car, 3, 'rocket_launcher'),
      gather(h5, moto, 2.2, 'pistol'),
      gather(h6, moto, 2.2, 'smg'),
      gather(h7, around(car, -9, 0.25), 1, 'assault_rifle'),
      gather(h8, around(moto, -8, 0), 1, 'assault_rifle'),
      gather(h9, around(car, -0.45, -9), 1, 'assault_rifle')
    );
    const hummer = function* () {
      for (const who of [h1, h2, h3, h4]) {
        yield* board(ctx, who, car);
        yield;
      }
      seen.seats = seating(car);
      const out = { right: around(car, -20, 4), left: around(car, 20, 4), up: around(car, -5, 0, 9), hood: around(car, -1.5, 4, 0) };
      seen.driver = yield* seatShot(ctx, h1, out.left);
      seen.inward = yield* seatShot(ctx, h2, out.left);
      seen.tooHigh = yield* seatShot(ctx, h2, out.up);
      seen.mounted = yield* seatShot(ctx, h3, out.left);
      const [chest, head] = [1.42, 1.62].map((up) => around(car, -0.45, 0.25, up));
      seen.shielded = yield* probe(h7, chest, h2);
      seen.hood = yield* seatShot(ctx, h2, out.hood); // atraviesa su propio capó
      seen.outward = yield* seatShot(ctx, h2, out.right, { origin: out.up }); // origen imposible: vale el del asiento
      seen.exposed = [yield* probe(h7, chest, h2), yield* probe(h7, head, h2)];
      yield* wait(3); // segundo y medio después del tiro
      seen.shieldedAgain = yield* probe(h7, head, h2);
      // Un cohete por encima del capó, y lo que entra por el vidrio trasero
      seen.rocket = yield* seatShot(ctx, h4, out.hood);
      seen.behind = yield* probe(h9, around(car, -0.45, -0.85, 1.5), h4);
      yield* takeOut(ctx, h3, 'throwable', 'v2:bomba-mochila');
      for (const spot of [around(car, 1.5, 3, 0), around(car, 6, -1, 1)]) yield* seatShot(ctx, h3, spot);
      yield* wait(30);
      const charges = [...room.projectiles.values()].filter((pr) => pr.owner === 'h3');
      seen.charges = charges.map((pr) => [pr.stuck, pr.vehicleId ?? null]);
      // Y en marcha
      yield* during(
        driveTo(h1, car, { x: 78, z: 120 }, { ticks: 90 }),
        (function* () {
          for (;;) {
            seen.moving = (seen.moving ?? 0) + (yield* seatShot(ctx, h2, around(car, -30, 6)));
          }
        })()
      );
      send(C2S.PLAYER_DETONATE, 'h3');
      yield* wait(10);
    };
    const bikers = function* () {
      yield* board(ctx, h5, moto);
      yield* board(ctx, h6, moto);
      const hp = () => [h5.p.hp, h6.p.hp];
      const before = hp();
      for (const veh of [h5, h6]) {
        useAt(ctx, h8, { x: veh.p.x, y: veh.p.y + 0.9, z: veh.p.z });
        yield* wait(8);
      }
      seen.bikersHit = hp().map((left, i) => left < before[i]);
      seen.pillion = [yield* seatShot(ctx, h5, h8.p), yield* seatShot(ctx, h6, { ...around(moto, -8, 0, 1.2) })];
      yield* during(
        driveTo(h5, moto, { x: -40, z: 130 }, { ticks: 150, max: 14 }),
        (function* () {
          for (;;) seen.fast = (seen.fast ?? 0) + (yield* seatShot(ctx, h6, around(moto, -30, -5)));
        })()
      );
    };
    yield* all(hummer(), bikers());
    seen.done = true;
    yield* wait(20);
  };

/**
 * `explotaConGente`: h5 le tira una granada al Hummer lleno de h1 a h4 y lo revienta a cohetazos y tiros; h6 acaba con el de
 * h7 y h8 con el Javelin; h9 le pega un C4 a la moto de h10, que arranca con él puesto; h12 cruza en moto su propia Claymore,
 * que no salta, y h11 vuelve a cruzarla en esa moto.
 * @param {Record<string, any>} seen
 */
export const explotaConGente = (seen = {}, seed = 10) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9', 'h10', 'h11', 'h12'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, h11, h12] = peopleOf(ctx, ids, seed);
    const hummers = ofType(ctx, 'hummer');
    const motos = ofType(ctx, 'moto');
    const body = (v) => (v.destroyedAt ? null : { x: v.x, y: v.y + 0.6, z: v.z });
    const crew = [h1, h2, h3, h4];
    const sit = function* (who, veh, seat = 0) {
      yield* approach(ctx, who, veh);
      yield* until(who, () => veh.occupants.filter(Boolean).length === seat, 'su turno');
      yield* board(ctx, who, veh);
      yield* ride(who, () => seen.done);
    };
    const full = () => hummers[0].occupants.every(Boolean);
    const demolisher = function* () {
      const [car] = hummers;
      yield* fetch(ctx, h5, 'v2:granada-fragmentacion', car);
      yield* fetch(ctx, h5, 'rocket_launcher', car);
      yield* fetch(ctx, h5, 'assault_rifle', car);
      yield* landAt(ctx, h5, around(car, 9, 0), 1);
      yield* until(h5, full, 'a que se llene');
      yield* takeOut(ctx, h5, 'throwable', 'v2:granada-fragmentacion');
      const before = [car.hp, ...crew.map((who) => who.p.hp)];
      useAt(ctx, h5, around(car, 1.5, 0, 0.5));
      yield* landAt(ctx, h5, around(car, 16, 0), 1);
      yield* wait(100);
      seen.grenade = [before[0] - car.hp, ...crew.map((who, i) => before[i + 1] - who.p.hp)];
      yield* takeOut(ctx, h5, 'rocket_launcher');
      yield* attack(ctx, h5, () => (car.hp > 1000 ? body(car) : null), { range: 30, min: 10 });
      yield* takeOut(ctx, h5, 'assault_rifle');
      yield* attack(ctx, h5, () => body(car), { range: 25 });
      seen.crew = [Boolean(car.destroyedAt), ...crew.map((who) => who.p.alive), h5.p.kills];
    };
    const missile = function* () {
      const car = hummers[2];
      yield* fetch(ctx, h6, 'javelin', car);
      yield* takeOut(ctx, h6, 'javelin');
      yield* until(h6, () => car.occupants[1], 'a h7 y h8');
      yield* attack(ctx, h6, () => body(car), { range: 90, min: 25, extra: (target) => ({ target, lockId: car.id }) });
      seen.javelin = [Boolean(car.destroyedAt), h7.p.alive, h8.p.alive, h6.p.kills];
    };
    const bomber = function* () {
      const moto = motos[0];
      const c4 = () => [...room.projectiles.values()].find((pr) => pr.vehicleId === moto.id);
      yield* fetch(ctx, h9, 'v2:bomba-mochila', moto);
      yield* takeOut(ctx, h9, 'throwable', 'v2:bomba-mochila');
      yield* until(h9, () => moto.occupants[0], 'a h10');
      yield* attack(ctx, h9, () => (c4() ? null : body(moto)), { range: 2.4 });
      const at = { x: moto.x, z: moto.z };
      seen.stuck = Boolean(c4());
      yield* until(h9, () => flat(moto, at) > 20, 'a que h10 se aleje');
      seen.carried = flat(c4(), moto) < 2;
      send(C2S.PLAYER_DETONATE, 'h9');
      yield* wait(15);
      seen.c4 = [Boolean(moto.destroyedAt), h10.p.alive, h9.p.kills];
    };
    const carrier = function* () {
      yield* board(ctx, h10, motos[0]);
      yield* until(h10, () => seen.stuck, 'a que h9 le pegue el C4');
      yield* driveTo(h10, motos[0], { x: 60, z: 28 });
    };
    const miner = function* () {
      const moto = motos[4];
      const start = { x: moto.x, z: moto.z };
      yield* fetch(ctx, h12, 'glb:landmine', moto);
      yield* takeOut(ctx, h12, 'throwable', 'glb:landmine');
      yield* landAt(ctx, h12, { x: moto.x - 1.5, z: moto.z + 22 }, 0.5);
      useAt(ctx, h12, { x: h12.p.x + 5, y: h12.p.y, z: h12.p.z }); // atravesada en el camino de la moto
      yield* wait(3);
      const mine = [...room.projectiles.values()].find((pr) => pr.owner === 'h12');
      yield* wait(50);
      yield* board(ctx, h12, moto);
      yield* driveTo(h12, moto, { x: start.x, z: start.z + 36 }, { reach: 2, max: 9 });
      seen.own = [moto.z > mine.z + 5, room.projectiles.has(mine.id)];
      send(C2S.VEHICLE_EXIT, 'h12');
      seen.mine = mine;
      yield* landAt(ctx, h12, { x: mine.x - 5, z: mine.z + 25 }, 3);
      yield* ride(h12, () => true);
    };
    const victim = function* () {
      const moto = motos[4];
      yield* landAt(ctx, h11, { x: moto.x + 8, z: moto.z + 36 }, 4);
      yield* until(h11, () => seen.mine, 'a que h12 suelte la moto');
      const { mine } = seen;
      yield* until(h11, () => Math.abs(moto.speed) < 0.5, 'a que la moto se detenga');
      yield* board(ctx, h11, moto);
      const { hp } = moto;
      // Da la vuelta despacio y persigue el centro del sensor
      yield* driveTo(h11, moto, { x: mine.x + 1.7, z: mine.z }, { reach: 0, max: 5, ticks: 400, done: () => !room.projectiles.has(mine.id) });
      yield* wait(5);
      seen.mined = [room.projectiles.has(mine.id), hp - moto.hp > 0, h11.p.hp < 100];
      delete seen.mine;
    };
    const main = all(demolisher(), missile(), bomber(), carrier(), miner(), victim());
    yield* during(main, ...crew.map((who, seat) => sit(who, hummers[0], seat)), sit(h7, hummers[2]), sit(h8, hummers[2], 1));
    seen.done = true;
    yield* wait(20);
  };

/** Vuela el helicóptero hasta `spot`, a `height` m del suelo, y con `stay` se queda ahí. Devuelve si llegó. */
export function* flyTo({ room }, who, heli, spot, { height = 20, reach = 8, ticks = 900, stay = false, done = () => false } = {}) {
  for (let i = 0; i < ticks; i++) {
    if (!who.p.alive || who.p.vehicleId !== heli.id || heli.destroyedAt || done()) return false;
    const up = heli.y - room.map.getTerrainHeightAt(heli.x, heli.z);
    const far = flat(heli, spot);
    if (!stay && far < reach && Math.abs(up - height) < 1.5) return true;
    const turn = Math.atan2(spot.x - heli.x, spot.z - heli.z) - heli.heading;
    const side = far < reach ? 0 : -2 * Math.atan2(Math.sin(turn), Math.cos(turn));
    const ahead = far >= reach && up > Math.min(height, 6) - 1 && Math.abs(side) < 1.2;
    const buttons = up < height - 1 ? B.JUMP : up > height + 1 ? B.CROUCH : 0;
    who.client.steps(3, { moveX: Math.max(-1, Math.min(1, side)), moveZ: ahead ? 1 : 0, buttons });
    yield;
  }
  return false;
}

/** Baja hasta posarse. */
function* touchDown(who, heli) {
  for (let i = 0; i < 400 && who.p.vehicleId === heli.id && !heli.onGround; i++) {
    who.client.steps(3, { buttons: B.CROUCH });
    yield;
  }
}

/**
 * `helicoptero`: h1 sube con h2, h3 y h4; los de las bancas disparan, h2 salta y abre el paracaídas, h3 no lo abre y h4 se
 * baja a poca altura. h1 pierde la red en el aire y el aparato se posa solo; vuelve, choca el rotor contra una palma, se
 * posa y despega otra vez hasta que h9 y h10 lo derriban. En el otro, h5 salta y lo deja caer con h6 y h7; h6 toma el
 * mando, despega y h8 lo derriba con el Javelin.
 * @param {Record<string, any>} seen
 */
export const helicoptero = (seen = {}, seed = 11) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9', 'h10'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8, h9, h10] = peopleOf(ctx, ids, seed);
    const [first, second] = ofType(ctx, 'helicopter');
    const pad = { x: first.x, z: first.z };
    const leave = (who) => send(C2S.VEHICLE_EXIT, who.id);
    const altitude = (at) => at.y - room.map.getTerrainHeightAt(at.x, at.z);
    const body = (v) => (v.destroyedAt ? null : { x: v.x, y: v.y + 1.2, z: v.z });
    const sit = function* (who, heli, seat, gun) {
      if (gun) {
        yield* fetch(ctx, who, gun, heli);
        yield* takeOut(ctx, who, gun);
      }
      yield* approach(ctx, who, heli);
      yield* until(who, () => heli.occupants.filter(Boolean).length === seat, 'su turno');
      yield* board(ctx, who, heli);
    };
    /** Se baja en el aire y espera a caer; con `chute`, abre el paracaídas. */
    const jump = function* (who, chute) {
      const { hp } = who.p;
      leave(who);
      yield;
      const states = [who.p.state];
      for (let i = 0; i < 400 && who.p.alive && who.p.state !== PLAYER_STATE.GROUND; i++) {
        if (chute && i === 10) send(C2S.PLAYER_JUMP, who.id);
        who.client.steps(3, {});
        yield;
        if (states.at(-1) !== who.p.state) states.push(who.p.state);
      }
      yield* wait(5);
      (seen.jumps ??= {})[who.id] = [states.join(), hp - who.p.hp];
    };
    const passenger = function* (who, seat, gun, stage, chute) {
      yield* sit(who, first, seat, gun);
      const side = seat === 2 ? 1 : -1;
      while (who.p.vehicleId && seen.stage !== stage) {
        if (gun && altitude(first) > 8) (seen.shots ??= {})[who.id] = (seen.shots[who.id] ?? 0) + (yield* seatShot(ctx, who, around(first, side * 14, 3, -8)));
        else who.client.steps(3, {});
        yield;
      }
      if (who.p.alive) yield* jump(who, chute);
    };
    const pilot = function* () {
      yield* sit(h1, first, 0);
      yield* until(h1, () => first.occupants.every(Boolean), 'a los pasajeros');
      yield* flyTo(ctx, h1, first, pad, { height: 28 });
      seen.top = altitude(first);
      seen.stage = 'saltar';
      yield* flyTo(ctx, h1, first, pad, { height: 28, stay: true, ticks: 40 });
      const { hp } = first;
      send(AWAY, 'h1');
      for (let i = 0; i < 400 && !first.onGround; i++) yield;
      yield* wait(20);
      seen.alone = [first.onGround, hp - first.hp, first.occupants[0]];
      send(RESUME, 'h1', {});
      yield* flyTo(ctx, h1, first, pad, { height: 4 });
      seen.low = altitude(first);
      seen.stage = 'bajar';
      yield* wait(4);
      const palm = nearest(ctx, first, ['palm_trunk']);
      yield* flyTo(ctx, h1, first, palm, { height: 9, reach: 0, ticks: 400, done: () => first.hp < hp });
      seen.rotor = hp - first.hp;
      yield* flyTo(ctx, h1, first, pad, { height: 12 });
      const before = first.hp;
      yield* touchDown(h1, first);
      seen.landed = [first.onGround, before - first.hp];
      yield* flyTo(ctx, h1, first, pad, { height: 22 });
      seen.target = true;
      yield* flyTo(ctx, h1, first, pad, { height: 22, stay: true });
      yield* fall(first, 'shot', [h1]);
    };
    /** Desde que lo destruyen hasta que estalla al tocar tierra. */
    const fall = function* (heli, key, crew) {
      const note = [altitude(heli) > 8, heli.pendingBlast, ...crew.map((who) => who.p.alive)];
      for (let i = 0; i < 200 && heli.pendingBlast; i++) yield;
      seen[key] = [...note, heli.pendingBlast, altitude(heli) < 3];
    };
    const gunner = function* (who, gun, side) {
      yield* fetch(ctx, who, gun, pad);
      yield* takeOut(ctx, who, gun);
      yield* landAt(ctx, who, { x: pad.x + side, z: pad.z + 14 }, 2);
      yield* until(who, () => seen.target, 'a que el helicóptero suba');
      yield* attack(ctx, who, () => body(first), { range: 60 });
    };
    const spare = function* (who, seat) {
      yield* sit(who, second, seat);
      yield* ride(who, () => seen.dropped);
    };
    const quitter = function* () {
      yield* sit(h5, second, 0);
      yield* until(h5, () => second.occupants[2], 'a h7');
      yield* flyTo(ctx, h5, second, { x: second.x, z: second.z }, { height: 26 });
      const { hp } = second;
      seen.falling = true;
      yield* jump(h5, true);
      yield* until(h5, () => second.onGround, 'a que caiga');
      seen.hard = [hp - second.hp, h6.p.alive, h7.p.alive];
      seen.dropped = true;
    };
    const heir = function* () {
      yield* spare(h6, 1);
      while (h6.p.seat !== 0) {
        send(C2S.VEHICLE_SEAT, 'h6');
        yield;
      }
      const over = { x: second.x, z: second.z };
      yield* flyTo(ctx, h6, second, over, { height: 26 });
      seen.up = true;
      yield* flyTo(ctx, h6, second, over, { height: 26, stay: true });
      yield* fall(second, 'missile', [h6, h7]);
      seen.kills = h8.p.kills;
    };
    const mate = function* () {
      yield* spare(h7, 2);
      yield* ride(h7, () => false);
    };
    const missile = function* () {
      yield* fetch(ctx, h8, 'javelin', second);
      yield* takeOut(ctx, h8, 'javelin');
      yield* landAt(ctx, h8, { x: 50, z: 180 }, 4);
      yield* until(h8, () => seen.up, 'a que suba');
      yield* attack(ctx, h8, () => body(second), { range: 90, min: 25, extra: (target) => ({ target, lockId: second.id }) });
    };
    yield* all(
      pilot(),
      passenger(h2, 1, null, 'saltar', true),
      passenger(h3, 2, 'assault_rifle', 'saltar', false),
      passenger(h4, 3, 'smg', 'bajar', false),
      gunner(h9, 'assault_rifle', 0),
      gunner(h10, 'rifle', 8),
      quitter(),
      heir(),
      mate(),
      missile()
    );
    seen.done = true;
    yield* wait(20);
  };

/**
 * `valleEnVehiculos`: h1 y h2 van en el Hummer y h3 y h4 en el helicóptero, persiguen a los otros dos y les disparan desde
 * los asientos; quien se queda sin vehículo, o sin rivales por fuera, sigue a pie hasta que queda una persona.
 * @param {Record<string, any>} seen
 */
export const valleEnVehiculos = (seen = {}, seed = 12) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4] = peopleOf(ctx, ids, seed).map((who) => Object.assign(who, { canUse: (w) => !isExplosive(w) }));
    const [car] = ofType(ctx, 'hummer');
    const heli = ofType(ctx, 'helicopter')[1];
    /** A quién persigue: el más cercano de los que no van con él. */
    const rival = ({ p }) =>
      [...room.players.values()].filter((o) => o.alive && o !== p && (!p.vehicleId || o.vehicleId !== p.vehicleId)).sort((a, b) => flat(a, p) - flat(b, p))[0];
    const play = function* (who, veh, seat, aboard) {
      yield* fetch(ctx, who, 'assault_rifle', veh);
      yield* takeOut(ctx, who, 'assault_rifle');
      yield* approach(ctx, who, veh);
      yield* until(who, () => veh.occupants.filter(Boolean).length === seat, 'su turno');
      yield* board(ctx, who, veh);
      if (seat === 0) yield* until(who, () => veh.occupants.filter(Boolean).length === 2, 'a quien lo acompaña');
      while (room.phase === GAME_PHASE.PLAYING && who.p.alive) {
        const foe = rival(who);
        if (!who.p.vehicleId) hunt(ctx, who, seen);
        else if (!foe || !veh.occupants[1] || who.p.weapons.assault_rifle.mag + who.p.reserveAmmo === 0) {
          // Sin rivales por fuera, sin quien dispare o sin munición: se detiene y se baja
          who.client.steps(3, { buttons: veh.type === 'helicopter' ? B.CROUCH : B.JUMP });
          if (veh.onGround && Math.hypot(veh.vx, veh.vz) < 6) send(C2S.VEHICLE_EXIT, who.id);
        } else {
          (seen.rode ??= new Set()).add(veh.type);
          yield* aboard(who, veh, foe);
          continue;
        }
        yield;
      }
    };
    const chase = (who, veh, foe) => driveTo(who, veh, foe, { reach: 0, ticks: 1 });
    const hover = (who, veh, foe) => flyTo(ctx, who, veh, foe, { height: 16, reach: 18, stay: true, ticks: 1 });
    const shoot = function* (who, veh, foe) {
      if (flat(who.p, foe) > 80) who.client.steps(3, {});
      else seen.fromSeat = (seen.fromSeat ?? 0) + (yield* seatShot(ctx, who, { x: foe.x, y: foe.y + 1, z: foe.z }));
      yield;
    };
    yield* all(play(h1, car, 0, chase), play(h2, car, 1, shoot), play(h3, heli, 0, hover), play(h4, heli, 1, shoot));
    seen.winner = [...room.players.values()].filter((p) => p.alive).length;
    yield* wait(30);
  };
