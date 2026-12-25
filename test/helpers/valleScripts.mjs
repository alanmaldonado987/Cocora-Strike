// test/helpers/valleScripts.mjs
// Guiones de Battle Royale en el Valle del Cocora, a pie, para comparar la sala de Rust con la de Node
// (test/salaRustValle.test.js). Se graban con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier.

import { C2S } from '../../shared/protocol.js';
import { GAME_PHASE, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE, WEAPONS, WILDLIFE_TYPES } from '../../shared/config.js';
import { hasLineOfSight } from '../../shared/physics/raycast.js';
import { findVaultableObstacle, VAULT_KIND } from '../../shared/physics/vault.js';
import { getRiverCenterWorldX } from '../../shared/math.js';
import { azar, flat, foeOf, isExplosive, takeOut, useAt, walkTo } from './resurgenceScripts.mjs';
import { hunt, peopleOf, startRoyale } from './royaleScripts.mjs';

const JOIN = 'op:join';
const AWAY = 'op:away';
const RESUME = 'op:resume';
const REMOVE = 'op:remove';

/** Ticks que se espera como mucho a que alguien llegue a su sitio; si no llega, el guion falla. */
const ARRIVE_TICKS = 2400;

/** Espera `n` ticks. */
export function* wait(n) {
  for (let i = 0; i < n; i++) yield;
}

/** Cada persona hace lo suyo a la vez, hasta que acaben todas. */
export function* all(...parts) {
  const running = new Set(parts);
  for (;;) {
    for (const part of running) if (part.next().done) running.delete(part);
    if (running.size === 0) return;
    yield;
  }
}

/** Camina hacia `goal`; si algo no lo deja avanzar (un carro estacionado, un regalo), lo rodea. */
function go(who, goal, buttons = B.SPRINT) {
  const { p, client } = who;
  const walk = (who.walk ??= { x: p.x, z: p.z, n: 0, detour: 0, side: 1 });
  if (++walk.n % 12 === 0) {
    if (flat(p, walk) < 0.6 && walk.detour <= 0) Object.assign(walk, { detour: 14, side: -walk.side });
    Object.assign(walk, { x: p.x, z: p.z });
  }
  if (walk.detour-- <= 0) return walkTo(who, goal, buttons);
  const yaw = Math.atan2(goal.x - p.x, goal.z - p.z) + walk.side * 1.5;
  client.steps(3, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, buttons });
}

/** Si va en el avión, salta en cuanto empieza a alejarse de `spot`. */
function* leavePlane({ room, send }, who, spot) {
  let near = Infinity;
  while (who.p.alive && who.p.state === PLAYER_STATE.PLANE) {
    const d = flat(room.plane, spot);
    if (d > near && !who.p.cabinDisembarkStartAt) send(C2S.PLAYER_JUMP, who.id);
    near = d;
    yield;
  }
}

/** Salta del avión cuando pasa más cerca de `spot`, planea hasta allá y camina lo que falte, hasta quedar a `reach` m. */
export function* landAt(ctx, who, spot, reach = 1.5) {
  yield* leavePlane(ctx, who, spot);
  for (let i = 0; ; i++) {
    const { p, client } = who;
    if (!p.alive) return;
    if (i === ARRIVE_TICKS) throw new Error(`guion: ${who.id} no llegó a su sitio: quedó a ${flat(p, spot)} m`);
    if (p.state === PLAYER_STATE.GROUND) {
      if (flat(p, spot) < reach) return;
      go(who, spot, flat(p, spot) > 6 ? B.SPRINT : 0);
    } else {
      const yaw = Math.atan2(spot.x - p.x, spot.z - p.z);
      const still = flat(p, spot) < 1;
      client.steps(3, still ? { yaw } : { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw });
    }
    yield;
  }
}

/** ¿Tiene ya esto? `want` es un arma, un explosivo o un dron del botín. */
const owns = (p, want) =>
  want.startsWith('drone_') ? p.droneItems[want.slice(6)] >= 1 : WEAPONS[want] ? p.weapons[want].unlocked : (p.throwables?.[want] ?? 0) > 0;

/** Los regalos cerrados y a cielo abierto que traen `want`, del más cercano a `spot` al más lejano. */
export const giftsWith = ({ room }, want, spot) =>
  [...room.loot.values()]
    .filter((l) => !l.opened && l.contents?.some((c) => c.type === want || c.variant === want) && hasLineOfSight(room.map, { x: l.x, y: l.y + 40, z: l.z }, { x: l.x, y: l.y + 0.6, z: l.z }, 0.1))
    .sort((a, b) => flat(a, spot) - flat(b, spot));

/** Llega al regalo con `want` más cercano a `spot` (el primero, saltando del avión), lo abre y recoge lo que salga. */
export function* fetch(ctx, who, want, spot = who.p) {
  const taken = (ctx.taken ??= new Set());
  const gift = giftsWith(ctx, want, spot).find((l) => !taken.has(l.id));
  if (!gift) throw new Error(`guion: no hay un regalo con «${want}»`);
  taken.add(gift.id);
  yield* landAt(ctx, who, gift, 2);
  ctx.send(C2S.PLAYER_PICKUP, who.id, { lootId: gift.id });
  yield;
  for (let i = 0; i < 40 && who.p.alive && !owns(who.p, want); i++) {
    const item = [...ctx.room.loot.values()].find((l) => l.fromGift === gift.id && (l.type === want || l.variant === want));
    if (!item) break;
    if (flat(item, who.p) > 1) go(who, item, 0);
    else who.client.steps(3, {});
    ctx.send(C2S.PLAYER_PICKUP, who.id, { lootId: item.id });
    yield;
  }
  const left = [...ctx.room.loot.values()].filter((l) => l.fromGift === gift.id).map((l) => `${l.type} a ${flat(l, who.p)} m, ${l.y - who.p.y} m más arriba`);
  if (who.p.alive && !owns(who.p, want)) throw new Error(`guion: ${who.id} no recogió «${want}» de ${gift.id} (a ${flat(gift, who.p)} m y ${gift.y - who.p.y} más arriba, abierto: ${gift.opened}, ${who.p.state}); queda ${left}; lleva ${JSON.stringify(who.p.throwables)}`);
}

/** Se acerca hasta ver el blanco a menos de `range` y le tira con lo que tiene en la mano, hasta que `target()` dé null o se le acabe la munición. */
export function* attack(ctx, who, target, { range = 30, min = 0, extra = () => ({}) } = {}) {
  const { room, send } = ctx;
  const { p, id, client } = who;
  for (let i = 0; i < ARRIVE_TICKS; i++) {
    const aim = target();
    if (!aim || !p.alive || room.phase !== GAME_PHASE.PLAYING) return;
    const gun = p.weapons[p.equipped];
    const spec = WEAPONS[p.equipped];
    const eye = { x: p.x, y: p.y + 1.6, z: p.z };
    if (!spec.throwable && gun.mag === 0) {
      if ((spec.ownReserve ? gun.reserve : p.reserveAmmo) <= 0) return;
      if (p.reloadingUntil + 100 < room.now()) send(C2S.PLAYER_RELOAD, id);
      client.steps(3, {});
    } else if (spec.throwable && !(p.throwables?.[p.weaponSkins.throwable] > 0)) return;
    else if (flat(p, aim) > range || !hasLineOfSight(room.map, eye, aim, 0.6)) go(who, aim);
    else if (flat(p, aim) < min) go(who, { x: 2 * p.x - aim.x, z: 2 * p.z - aim.z });
    else if (spec.deploy) {
      // Sobre su trípode: arrodillado con el clic derecho
      client.steps(3, { yaw: Math.atan2(aim.x - p.x, aim.z - p.z), buttons: B.ADS });
      send(C2S.PLAYER_SHOOT, id, { origin: { ...eye, y: p.y + 1.1 }, dir: { x: aim.x - p.x, y: aim.y - p.y - 1.1, z: aim.z - p.z } });
    } else useAt(ctx, who, aim, extra(aim));
    yield;
  }
}

/** Anota por qué estados pasó cada quien. */
const noteStates = (people, seen) => {
  for (const { id, p } of people) if (p) (seen[id] ??= new Set()).add(p.state);
};

/**
 * `salto`: h1 salta de una y abre a mano; h2 abre, cierra y vuelve a abrir; h3 no salta y el avión la baja al final de la
 * ruta; h4 se desconecta adentro. Entre tanto h2 pierde la red en el avión, h5 entra a mirar y el avión espera a quien arma
 * el mapa. Después, una partida con cada avión elegido y dos con el automático.
 * @param {Record<string, any>} seen
 */
export const salto = (seen = {}, seed = 5) =>
  function* (ctx) {
    const { room, send } = ctx;
    for (const id of ['h1', 'h2', 'h3', 'h4']) send(JOIN, id, { name: id });
    yield;
    send(C2S.START_GAME, 'h1', { mapId: ctx.mapId, botCount: 0 });
    send(C2S.MAP_LOADING, 'h3');
    const people = peopleOf(ctx, ['h1', 'h2', 'h3', 'h4'], seed);
    const [h1, h2, h3] = people;
    const chute = { yaw: 1, buttons: B.PARACHUTE };
    for (let tick = 0; tick < 1500; tick++) {
      noteStates(people, seen);
      if (tick === 5) send(C2S.PLAYER_JUMP, 'h1'); // el avión aún no arranca
      if (tick === 12) for (const id of ['h1', 'h2', 'h3', 'h4']) send(C2S.MAP_READY, id);
      if (tick === 40) send(C2S.PLAYER_JUMP, 'h1');
      if (tick === 45) send(C2S.PLAYER_JUMP, 'h1'); // ya va por la rampa
      if (tick === 50) send(AWAY, 'h2');
      if (tick === 60) send(REMOVE, 'h4');
      if (tick === 70) send(RESUME, 'h2');
      if (tick === 80) send(JOIN, 'h5', { name: 'h5' });
      if (tick === 90) send(C2S.PLAYER_JUMP, 'h2');
      if (tick === 150) send(C2S.PLAYER_JUMP, 'h1'); // abre a mano desde lo alto
      if (tick === 155) send(C2S.PLAYER_JUMP, 'h1'); // ya está abierto
      h1.client.steps(3, { moveX: 0.6, moveZ: 0.8, yaw: 0.64, pitch: tick % 80 < 40 ? 0.9 : -0.6 });
      const pulse = h2.p.state === PLAYER_STATE.SKYDIVING || h2.p.state === PLAYER_STATE.PARACHUTING;
      if (tick < 50 || tick > 70) h2.client.steps(3, pulse && tick % 25 < 2 ? chute : { yaw: 1, moveZ: tick % 60 < 30 ? 1 : 0 });
      if (tick % 3 === 0) h3.client.steps(9, { yaw: tick * 0.01, moveX: 1 });
      yield;
    }
    seen.landed = [h1, h2, h3].every((w) => !w.p.alive || w.p.state === PLAYER_STATE.GROUND);
    seen.aircraft = [room.plane.aircraftType];
    for (const aircraftType of ['ac130', 'ch47', 'auto', 'auto']) {
      send(C2S.RESET_LOBBY, 'h1');
      yield* wait(2);
      send(C2S.START_GAME, 'h1', { mapId: ctx.mapId, botCount: 0, aircraftType });
      yield;
      seen.aircraft.push(room.plane.aircraftType);
      yield* wait(20);
    }
  };

/** El punto más cercano a `p` de los fragmentos en pie de la fila del suelo: sin esos se cae lo de arriba. */
function wallOf(house, p) {
  const low = Math.min(...[...house.cells.values()].map((c) => c.min[1]));
  let best = null;
  for (const c of house.cells.values()) {
    if (c.destroyed || c.min[1] > low + 1) continue;
    const [x, y, z] = [p.x, c.max[1] - 0.4, p.z].map((v, k) => Math.max(c.min[k], Math.min(c.max[k], v)));
    if (!best || flat({ x, z }, p) < flat(best, p)) best = { x, y, z };
  }
  return best;
}

/** El punto del tablero de un puente en el medio de uno de sus tramos. */
export const onDeck = (bridge, k) => ({ x: bridge.x + bridge.sectionLen * ((k + 0.5) / 4 - 0.5), y: bridge.deckY, z: bridge.z });

/**
 * `demolicion`: h1 a cohetazos y h2 con granadas contra una casa, h3 con la M2 contra otra, h4 con un C4 en la pared de
 * una tercera; h5 y h8 tumban los dos puentes con el Javelin, uno con h7 encima y el otro con un C4 de h6. h9 entra a mitad.
 * @param {Record<string, any>} seen
 */
export const demolicion = (seen = {}, seed = 7) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8] = peopleOf(ctx, ids, seed);
    const houses = room.map.destructibleHouses;
    const [first, second] = room.map.bridges;
    const wall = (who, house) => () => wallOf(house, who.p);
    const against = function* (who, weapon, house, range) {
      yield* fetch(ctx, who, weapon, house);
      yield* takeOut(ctx, who, weapon);
      yield* attack(ctx, who, wall(who, house), { range });
    };
    const throwing = function* (who, type, house) {
      yield* fetch(ctx, who, type, house);
      yield* takeOut(ctx, who, 'throwable', type);
      yield* attack(ctx, who, wall(who, house), { range: 9 });
    };
    const charge = function* (who, house) {
      yield* fetch(ctx, who, 'v2:bomba-mochila', house);
      yield* takeOut(ctx, who, 'throwable', 'v2:bomba-mochila');
      yield* attack(ctx, who, wall(who, house), { range: 4 });
      yield* landAt(ctx, who, { x: 2 * who.p.x - house.x, z: 2 * who.p.z - house.z }, 3); // lejos de la casa
      send(C2S.PLAYER_DETONATE, who.id);
    };
    const missile = function* (who, bridge, sections, ready = () => true) {
      yield* fetch(ctx, who, 'javelin', bridge);
      yield* takeOut(ctx, who, 'javelin');
      while (!ready()) yield;
      const gun = who.p.weapons.javelin;
      const full = gun.mag + gun.reserve;
      yield* attack(ctx, who, () => onDeck(bridge, sections[Math.min(full - gun.mag - gun.reserve, 1)]), { range: 90, min: 25, extra: (target) => ({ target }) });
    };
    const bomber = function* () {
      yield* fetch(ctx, h6, 'v2:bomba-mochila', first);
      yield* landAt(ctx, h6, onDeck(first, 1), 1);
      yield* takeOut(ctx, h6, 'throwable', 'v2:bomba-mochila');
      useAt(ctx, h6, { x: h6.p.x + 0.4, y: h6.p.y, z: h6.p.z });
      yield* wait(20);
      const c4 = [...room.projectiles.values()].find((pr) => pr.stuck && pr.owner === 'h6');
      yield* landAt(ctx, h6, { x: first.x + 30, z: first.z }, 3);
      seen.charged = true;
      while (room.projectiles.has(c4.id)) yield; // estalla en cadena con el misil
    };
    const bather = function* () {
      yield* landAt(ctx, h7, onDeck(second, 1), 1);
      while (h7.p.alive && !h7.p.isSwimming) {
        if (flat(h7.p, onDeck(second, 1)) > 1) walkTo(h7, onDeck(second, 1), 0);
        else h7.client.steps(3, {});
        yield;
      }
      seen.fell = h7.p.isSwimming;
    };
    yield* all(
      against(h1, 'rocket_launcher', houses[7], 25),
      throwing(h2, 'v2:granada-fragmentacion', houses[2]),
      against(h3, 'hmg_m2', houses[1], 12),
      charge(h4, houses[3]),
      missile(h5, second, [1, 2]),
      missile(h8, first, [1, 2], () => seen.charged),
      bomber(),
      bather()
    );
    send('op:join', 'h9', { name: 'h9' });
    yield* wait(20);
    seen.houses = room.serializeHouseDamage().map(([id, cells]) => [id, cells.length]);
    seen.bridges = room.serializeBridgeDamage();
    seen.tick = room.tick;
  };

/** Los regalos del árbol de Navidad con `want`, del más alto al más bajo. */
const treeGifts = ({ room }, want) => [...room.loot.values()].filter((l) => l.contents?.some((c) => c.type === want)).sort((a, b) => b.y - a.y);

/** Abre el regalo que tiene al lado y recoge lo que salga, hasta tener `want`. */
function* unwrap(ctx, who, gift, want) {
  ctx.send(C2S.PLAYER_PICKUP, who.id, { lootId: gift.id });
  yield;
  for (let i = 0; i < 60 && !owns(who.p, want); i++) {
    const item = [...ctx.room.loot.values()].find((l) => l.fromGift === gift.id && l.type === want);
    if (!item) return;
    who.client.steps(3, {});
    ctx.send(C2S.PLAYER_PICKUP, who.id, { lootId: item.id });
    yield;
  }
}

/** Se tira de una rama alta del árbol y entra planeando a la de `spot`, que queda debajo de la copa. */
function* glideUnder(ctx, who, spot) {
  const { p, id, client } = who;
  const out = { x: spot.x, z: spot.z + 40 };
  for (let i = 0; i < 400 && (p.y > spot.y + 4 || p.state !== PLAYER_STATE.GROUND); i++) {
    const falling = p.state !== PLAYER_STATE.GROUND;
    const goal = falling && p.y - spot.y < flat(p, spot) * 0.46 + 3 ? spot : out;
    // En la rama hay ramas menores y adornos: va en zigzag para rodearlos
    const yaw = Math.atan2(goal.x - p.x, goal.z - p.z) + (falling ? 0 : [0, 1.2, 0, -1.2][Math.floor(i / 12) % 4]);
    if (!falling) ctx.send(C2S.PLAYER_JUMP, id); // solo abre si ya va cayendo
    client.steps(3, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, buttons: !falling && i % 8 === 0 ? B.JUMP : 0 });
    yield;
  }
}

/** Vuela un Atlas hasta `target()` y choca; `target` se mira en cada tick. */
function* crashAtlas(ctx, who, target) {
  const { room, send } = ctx;
  const { id, p, client } = who;
  send(C2S.DRONE_USE, id, { type: 'atlas' });
  yield;
  for (let i = 0; i < 600; i++) {
    const drone = room.drones.get(p.droneControl);
    if (!drone) return;
    const to = target();
    const up = flat(drone, to) > 25 ? 0 : to.y - drone.y; // de lejos mantiene la altura
    send(C2S.DRONE_INPUT, id, { mx: 0, mz: 1, up: Math.max(-1, Math.min(1, up / 3)), yaw: Math.atan2(to.x - drone.x, to.z - drone.z), pitch: 0 });
    client.steps(3, {});
    yield;
  }
}

/**
 * `botinValle`: h1 y h2 abren los tres regalos del árbol de Navidad (el segundo Atlas no le cabe a h1), h1 estrella el suyo
 * contra una casa y h2 vuela el Halcón mientras h3 le tira con un fusil de precisión y h4 con el Javelin fijado.
 * @param {Record<string, any>} seen
 */
export const botinValle = (seen = {}, seed = 9) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx);
    const [h1, h2, h3, h4] = peopleOf(ctx, ['h1', 'h2', 'h3', 'h4'], seed);
    const [atlasTop, atlasLow] = treeGifts(ctx, 'drone_atlas');
    const halcon = () => [...room.drones.values()].find((d) => d.type === 'halcon' && !d.leavingAt);
    const shooter = function* (who, weapon, extra) {
      yield* fetch(ctx, who, weapon, { x: 51, z: 7 });
      yield* takeOut(ctx, who, weapon);
      while (!halcon()) yield;
      yield* wait(20);
      yield* attack(ctx, who, () => halcon(), { range: 300, extra });
    };
    yield* all(
      (function* () {
        yield* landAt(ctx, h1, atlasTop, 2);
        yield* unwrap(ctx, h1, atlasTop, 'drone_atlas');
        yield* glideUnder(ctx, h1, atlasLow);
        yield* landAt(ctx, h1, atlasLow, 2);
        send(C2S.PLAYER_PICKUP, 'h1', { lootId: atlasLow.id });
        yield;
        const second = [...room.loot.values()].find((l) => l.fromGift === atlasLow.id && l.type === 'drone_atlas');
        for (let i = 0; i < 20; i++) {
          if (i % 5 === 0) send(C2S.PLAYER_PICKUP, 'h1', { lootId: second.id });
          h1.client.steps(3, {});
          yield;
        }
        seen.refused = room.loot.has(second.id) && h1.p.droneItems.atlas === 1;
        yield* crashAtlas(ctx, h1, () => ({ ...room.map.destructibleHouses[0], y: room.map.destructibleHouses[0].y + 2 }));
      })(),
      (function* () {
        const [gift] = treeGifts(ctx, 'drone_halcon');
        yield* landAt(ctx, h2, gift, 2);
        yield* unwrap(ctx, h2, gift, 'drone_halcon');
        send(C2S.DRONE_USE, 'h2', { type: 'halcon' });
        for (let i = 0; i < 900 && h2.p.alive; i++) {
          h2.client.steps(3, {});
          yield;
        }
      })(),
      shooter(h3, 'sniper'),
      shooter(h4, 'javelin', (d) => ({ target: { x: d.x, y: d.y, z: d.z }, lockId: d.id }))
    );
    seen.scratched = [...room.map.destructibleHouses[0].cells.values()].filter((c) => c.hp < 100).length;
  };

/**
 * `rio`: h1 bucea hasta ahogarse, h2 llega ardiendo al agua y h3 trata de plantar una Claymore y tira un molotov dentro;
 * h4 cae al río con el paracaídas abierto.
 * @param {Record<string, any>} seen
 */
export const rio = (seen = {}, seed = 15) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx);
    const [h1, h2, h3, h4] = peopleOf(ctx, ['h1', 'h2', 'h3', 'h4'], seed);
    const river = (z) => ({ x: getRiverCenterWorldX(z), z });
    const dive = function* (who, z, buttons) {
      yield* landAt(ctx, who, river(z), 2);
      for (let i = 0; i < 700 && who.p.alive; i++) {
        if (who.p.isSwimming) (seen.swam ??= new Set()).add(who.id);
        seen.breath = Math.min(seen.breath ?? 100, who.p.breath ?? 100);
        const yaw = Math.atan2(river(who.p.z + 5).x - who.p.x, 5);
        who.client.steps(3, { moveX: Math.sin(yaw) * 0.3, moveZ: Math.cos(yaw) * 0.3, yaw, pitch: -0.8, buttons });
        yield;
      }
    };
    /** Baja en paracaídas hasta caer en medio del río. (Sin él se cae al romperse el puente: `demolicion`.) */
    const fall = function* () {
      const { p, client } = h4;
      const spot = river(-78);
      yield* leavePlane(ctx, h4, spot);
      let last = p.state;
      while (p.state !== PLAYER_STATE.GROUND) {
        last = p.state;
        const yaw = Math.atan2(spot.x - p.x, spot.z - p.z);
        client.steps(3, flat(p, spot) < 1 ? { yaw } : { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw });
        yield;
      }
      yield* wait(5);
      seen.intoWater = p.isSwimming && last;
    };
    const wet = function* () {
      yield* fetch(ctx, h3, 'glb:landmine', river(-20));
      yield* fetch(ctx, h3, 'v2:molotov');
      const at = river(h3.p.z);
      yield* landAt(ctx, h3, at, 3);
      seen.wading = h3.p.y;
      send(C2S.PLAYER_SELECT_THROWABLE, 'h3', { type: 'glb:landmine' });
      send(C2S.PLAYER_SWITCH_WEAPON, 'h3', { weapon: 'throwable' });
      for (let i = 0; i < 60; i++) {
        useAt(ctx, h3, { x: h3.p.x + 0.8, y: h3.p.y, z: h3.p.z });
        yield;
      }
      seen.mines = h3.p.throwables['glb:landmine'];
      send(C2S.PLAYER_SELECT_THROWABLE, 'h3', { type: 'v2:molotov' });
      for (let i = 0; i < 60; i++) {
        useAt(ctx, h3, { x: h3.p.x + 6, y: h3.p.y, z: h3.p.z });
        yield;
      }
    };
    const burning = function* () {
      yield* fetch(ctx, h2, 'v2:molotov', river(40));
      const bank = river(h2.p.z);
      yield* landAt(ctx, h2, bank, 16);
      yield* takeOut(ctx, h2, 'throwable', 'v2:molotov');
      useAt(ctx, h2, { x: h2.p.x + (bank.x - h2.p.x) * 0.15, y: h2.p.y, z: h2.p.z });
      yield* wait(10);
      for (let i = 0; i < 200 && h2.p.alive && !h2.p.isSwimming; i++) {
        if (h2.p.burningUntil > room.now()) seen.burned = true;
        walkTo(h2, bank);
        yield;
      }
      seen.putOut = h2.p.isSwimming && !h2.p.burningUntil;
    };
    yield* all(dive(h1, 100, B.CROUCH), burning(), wet(), fall());
  };

const animals = (ctx, species) => [...ctx.room.wildlife.values()].filter((a) => a.alive && species.includes(a.species));
const closest = (list, p) => list.reduce((best, a) => (!best || flat(a, p) < flat(best, p) ? a : best), null);
const chest = (a) => a && { x: a.x, y: a.y + 0.5, z: a.z, id: a.id };

/** Lo que hizo la fauna, para que la prueba compruebe que el guion la provocó. */
function noteWildlife({ room }, seen) {
  for (const a of room.wildlife.values()) {
    if (!a.alive) continue;
    (seen.moods ??= new Set()).add(`${a.species}: ${a.aiState}`);
    if (a.hp < WILDLIFE_TYPES[a.species].maxHp) (seen.hurt ??= new Set()).add(a.species);
    if (a.species === 'condor') continue;
    if (room.map.bridges.some((b) => Math.abs(a.x - b.x) < b.sectionLen / 2 && Math.abs(a.z - b.z) < b.widthHalf + 0.5)) (seen.onBridge ??= new Set()).add(`${a.species}: ${a.aiState}`);
  }
}

/** `faunaQuieta`: dos personas en tierra que no tocan a ningún animal. */
export const faunaQuieta = (seen = {}, seed = 18) =>
  function* (ctx) {
    yield* startRoyale(ctx, { people: ['h1', 'h2'] });
    const people = peopleOf(ctx, ['h1', 'h2'], seed);
    yield* all(...people.map((who) => landAt(ctx, who, { x: 40 * who.n, z: 20 }, 3)));
    for (let i = 0; i < 1500; i++) {
      for (const who of people) who.client.steps(3, {});
      noteWildlife(ctx, seen);
      yield;
    }
    seen.done = true;
  };

/**
 * `fauna`: h1 abre el Halcón del árbol y les tira a los animales; h2 caza con un fusil, h3 con cohetes y h8 con granadas.
 * h4 hiere a un jaguar y se deja alcanzar, h5 a un oso, y h7 a otro depredador, y se pasa al otro lado del río por el puente
 * para que lo cruce. A los cóndores les tira h6.
 * @param {Record<string, any>} seen
 */
export const fauna = (seen = {}, seed = 19) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8] = peopleOf(ctx, ids, seed);
    const nearest = (who, species) => closest(animals(ctx, species), who.p);
    const hunter = function* (who, weapon, species, spot, opts) {
      yield* fetch(ctx, who, weapon, spot);
      yield* takeOut(ctx, who, ...(WEAPONS[weapon] ? [weapon] : ['throwable', weapon]));
      yield* attack(ctx, who, () => chest(nearest(who, species)), opts);
    };
    /** Hiere a `beast` una vez y se queda esperándolo. */
    const provoke = function* (who, beast, range, ticks = 500) {
      const { hp } = beast;
      yield* attack(ctx, who, () => (beast.alive && beast.hp === hp ? chest(beast) : null), { range });
      for (let i = 0; i < ticks && who.p.alive && beast.alive; i++) {
        who.client.steps(3, {});
        yield;
      }
    };
    const prey = function* (who, weapon, species, range) {
      yield* fetch(ctx, who, weapon, closest(animals(ctx, species), { x: 0, z: 0 }));
      yield* takeOut(ctx, who, weapon);
      yield* provoke(who, nearest(who, ['capybara']), range, 60);
      yield* provoke(who, nearest(who, species), range);
    };
    const acrossTheBridge = function* () {
      yield* fetch(ctx, h7, 'sniper', room.map.bridges[0]);
      yield* takeOut(ctx, h7, 'sniper');
      const beasts = room.map.bridges.map((bridge) => ({ bridge, beast: closest(animals(ctx, ['jaguar', 'bear']), bridge) }));
      const { bridge, beast } = beasts.reduce((a, b) => (flat(b.beast, b.bridge) < flat(a.beast, a.bridge) ? b : a));
      const { hp } = beast;
      yield* attack(ctx, h7, () => (beast.alive && beast.hp === hp ? chest(beast) : null), { range: 120 });
      const side = Math.sign(beast.x - getRiverCenterWorldX(beast.z));
      yield* landAt(ctx, h7, { x: bridge.x + side * 11, z: bridge.z }, 1.5);
      yield* landAt(ctx, h7, { x: bridge.x - side * 24, z: bridge.z }, 2);
      for (let i = 0; i < 500 && h7.p.alive && beast.alive; i++) {
        h7.client.steps(3, {});
        yield;
      }
    };
    const pilot = function* () {
      const [gift] = treeGifts(ctx, 'drone_halcon');
      yield* landAt(ctx, h1, gift, 2);
      yield* unwrap(ctx, h1, gift, 'drone_halcon');
      send(C2S.DRONE_USE, 'h1', { type: 'halcon' });
      yield* wait(5);
      for (let i = 0; i < 1500 && h1.p.droneControl; i++) {
        const drone = room.drones.get(h1.p.droneControl);
        const target = drone && chest(closest(animals(ctx, ['capybara', 'bear', 'jaguar']), drone));
        if (target) {
          const dir = { x: target.x - drone.x, y: target.y - (drone.y - 1.2), z: target.z - drone.z };
          send(C2S.DRONE_INPUT, 'h1', { mx: 0, mz: 0, up: 0, yaw: Math.atan2(dir.x, dir.z), pitch: Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) });
          if (i % 40 === 0) send(C2S.DRONE_FIRE, 'h1', { weapon: ['missile', 'gbu', 'bt500'][(i / 40) % 3], dir });
        }
        h1.client.steps(3, {});
        yield;
      }
    };
    const hunting = all(
      pilot(),
      hunter(h2, 'assault_rifle', ['bear', 'jaguar'], { x: 100, z: 100 }, { range: 40 }),
      hunter(h3, 'rocket_launcher', ['bear', 'jaguar', 'capybara'], { x: 100, z: -150 }, { range: 25, min: 8 }),
      prey(h4, 'smg', ['jaguar'], 20),
      prey(h5, 'sniper', ['bear'], 90),
      hunter(h6, 'battle_rifle', ['condor'], { x: 0, z: -100 }, { range: 120 }),
      acrossTheBridge(),
      hunter(h8, 'v2:granada-fragmentacion', ['capybara'], { x: -160, z: 170 }, { range: 9 })
    );
    while (!hunting.next().done) {
      noteWildlife(ctx, seen);
      yield;
    }
  };

/**
 * `paquetes`: h1 y h2 siguen la zona hasta que cae un paquete aéreo; quien llega lo abre y se lleva todo. Con `frozen`, h3
 * salta y su cliente se congela en el aire: la zona no arranca y alcanzan a caer los cuatro paquetes.
 * @param {Record<string, any>} seen
 */
export const paquetes = (seen = {}, seed = 21, { frozen = false } = {}) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx, { people: frozen ? ['h1', 'h2', 'h3'] : ['h1', 'h2'] });
    const people = peopleOf(ctx, ['h1', 'h2'], seed);
    seen.opened = new Set();
    if (frozen) {
      yield* wait(40);
      send(C2S.PLAYER_JUMP, 'h3');
    }
    for (const who of people) who.trip = landAt(ctx, who, { x: who.n * 20, z: 10 }, 3);
    while (room.phase === GAME_PHASE.PLAYING) {
      const { storm } = room;
      seen.radius = storm.radius;
      const drop = [...room.loot.values()].find((l) => l.airdrop && !seen.opened.has(l.id)) ?? room.airdrops[0];
      const goal = drop ? { x: drop.tx ?? drop.x, z: drop.tz ?? drop.z } : { x: storm.targetCenterX + 4, z: storm.targetCenterZ };
      for (const who of people) {
        if (!who.p.alive || (who.trip && !who.trip.next().done)) continue;
        who.trip = null;
        if (flat(who.p, goal) > 2.5) walkTo(who, goal);
        else who.client.steps(3, {});
        if (drop?.type === 'crate' && flat(who.p, drop) < 3 && room.loot.has(drop.id)) {
          send(C2S.CRATE_TAKE, who.id, { lootId: drop.id, index: 0 });
          send(C2S.CRATE_TAKE, who.id, { lootId: drop.id, index: 'all' });
          seen.opened.add(drop.id);
        }
      }
      yield;
    }
  };

/**
 * `vehiculosParados`: h1 les dispara a las motos, h2 a una bicicleta (que no se destruye) y h8 les tira granadas; h5 le pega un C4 a un carro y h3
 * lo revienta a cohetazos, con h6 al lado; h9 le pega otro a la primera moto de h1, y queda en el suelo cuando ella explota; h4
 * fija los helicópteros con el Javelin, y h7 salta por encima de otra moto.
 * @param {Record<string, any>} seen
 */
export const vehiculosParados = (seen = {}, seed = 25) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9'];
    yield* startRoyale(ctx, { people: ids });
    const [h1, h2, h3, h4, h5, h6, h7, h8, h9] = peopleOf(ctx, ids, seed);
    const parked = [...room.vehicles.values()];
    const ofType = (type) => parked.filter((v) => v.type === type);
    const body = (v) => (v.destroyedAt || !room.vehicles.has(v.id) ? null : { x: v.x, y: v.y + 0.6, z: v.z });
    const [car] = ofType('hummer');
    const motos = ofType('moto');
    const hood = motos[3]; // el capó del Hummer pasa de lo que se salta
    const charged = new Map();
    /** Arma en mano, destruye cada uno de `vehicles`; con `ready`, espera antes de empezar. */
    const wreck = function* (who, weapon, vehicles, { ready = () => true, lock = false, ...opts } = {}) {
      yield* fetch(ctx, who, weapon, vehicles[0]);
      yield* takeOut(ctx, who, ...(WEAPONS[weapon] ? [weapon] : ['throwable', weapon]));
      while (!ready()) yield;
      for (const v of vehicles) yield* attack(ctx, who, () => body(v), { range: 30, ...opts, extra: (target) => (lock ? { target, lockId: v.id } : {}) });
    };
    /** Le pega un C4 a `v`, se aleja y mira qué pasa con él hasta que cae o estalla. */
    const sticky = function* (who, v) {
      yield* fetch(ctx, who, 'v2:bomba-mochila', v);
      yield* takeOut(ctx, who, 'throwable', 'v2:bomba-mochila');
      const c4 = () => [...room.projectiles.values()].find((pr) => pr.vehicleId === v.id);
      yield* attack(ctx, who, () => (c4() ? null : body(v)), { range: 2.4 });
      yield* landAt(ctx, who, { x: v.x + 30, z: v.z - 20 }, 3);
      const charge = c4();
      charged.set(v.id, charge);
      while (charge.vehicleId && room.projectiles.has(charge.id)) yield;
      if (!room.projectiles.has(charge.id)) return void (seen.chained = true);
      seen.dropped = Boolean(v.destroyedAt);
      yield* wait(20);
      send(C2S.PLAYER_DETONATE, who.id);
    };
    /** Un sitio desde el que se puede saltar por encima de `v`, y hacia dónde. */
    const hoodSpot = (v) => {
      for (let i = 0; i < 480; i++) {
        const [yaw, along] = [(i % 24) * (Math.PI / 12), (Math.floor(i / 24) % 10) * 0.4 - 1.8];
        const back = i < 240 ? 1.1 : 1.5;
        const spot = { x: v.x + Math.sin(v.heading) * along - Math.sin(yaw) * back, z: v.z + Math.cos(v.heading) * along - Math.cos(yaw) * back };
        const y = room.map.getFloorBelowY(spot.x, v.y + 0.5, spot.z);
        const over = findVaultableObstacle(room.map, spot.x, y, spot.z, yaw, [v]);
        if (over?.kind === VAULT_KIND.HOOD) return { ...spot, yaw };
      }
      return null;
    };
    const hop = function* () {
      yield* landAt(ctx, h7, hood, 6);
      const spot = hoodSpot(hood);
      if (!spot) throw new Error('guion: la moto no se puede saltar desde ningún lado');
      yield* landAt(ctx, h7, spot, 0.35);
      for (let i = 0; i < 40 && h7.p.alive; i++) {
        if (h7.p.isVaulting) seen.vaulted = true;
        h7.client.steps(3, { moveX: Math.sin(spot.yaw), moveZ: Math.cos(spot.yaw), yaw: spot.yaw, buttons: i % 4 === 0 ? B.JUMP : 0 });
        yield;
      }
    };
    const bystander = function* () {
      yield* landAt(ctx, h6, { x: car.x + 3.5, z: car.z }, 1);
      while (h6.p.alive && !car.destroyedAt) {
        h6.client.steps(3, {});
        yield;
      }
    };
    const wrecking = all(
      wreck(h1, 'rifle', motos.slice(0, 3), { ready: () => charged.has(motos[0].id) }),
      wreck(h2, 'assault_rifle', ofType('bicycle').slice(0, 1)),
      wreck(h3, 'rocket_launcher', [car], { min: 10, ready: () => charged.has(car.id) }),
      wreck(h4, 'javelin', ofType('helicopter').reverse(), { range: 90, min: 25, lock: true }),
      sticky(h5, car),
      sticky(h9, motos[0]),
      hop(),
      bystander(),
      wreck(h8, 'v2:granada-fragmentacion', motos.slice(4), { range: 9 })
    );
    while (!wrecking.next().done) {
      for (const v of parked) if (v.destroyedAt) (seen.wrecked ??= new Set()).add(v.type);
      seen.gone = parked.length - room.vehicles.size;
      yield;
    }
  };

/**
 * `valleCompleta`: cuatro personas se tiran juntas, se arman y se cazan hasta que queda una; después juegan otra partida en
 * el Carguero.
 * @param {Record<string, any>} seen
 */
export const valleCompleta = (seen = {}, seed = 27) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3', 'h4'];
    yield* startRoyale(ctx);
    const people = peopleOf(ctx, ids, seed).map((who) => Object.assign(who, { canUse: who.n % 2 ? undefined : (w) => !isExplosive(w) }));
    for (const [i, who] of people.entries()) who.trip = landAt(ctx, who, { x: 60 + 12 * i, z: 60 }, 3);
    const play = function* () {
      while (room.phase === GAME_PHASE.PLAYING) {
        for (const who of people) {
          if (!who.p.alive || (who.trip && !who.trip.next().done)) continue;
          who.trip = null;
          hunt(ctx, who, seen);
        }
        yield;
      }
    };
    yield* play();
    seen.first = room.mapId;
    yield* wait(30);
    send(C2S.RESET_LOBBY, room.hostId);
    yield;
    send(C2S.START_GAME, room.hostId, { mapId: 'carguero', botCount: 0 });
    yield;
    for (const id of ids) send(C2S.MAP_READY, id);
    for (let i = 0; i < 400 && room.phase === GAME_PHASE.PLAYING; i++) {
      for (const who of people) if (who.p.alive) hunt(ctx, who, seen);
      yield;
    }
    seen.second = room.mapId;
  };

/** El vehículo que sirve más cerca de `p`. */
export const closestVehicle = ({ room }, p) => closest([...(room.vehicles?.values() ?? [])].filter((v) => !v.destroyedAt), p);

/** Un ánimo de `azar`: busca un vehículo, se sube y conduce sin cuidado hacia alguien. */
export function joyride(ctx, who) {
  const { id, p, client, rng } = who;
  const veh = p.vehicleId ? ctx.room.vehicles.get(p.vehicleId) : closestVehicle(ctx, p);
  if (!veh) return void client.steps(3, {});
  if (!p.vehicleId) {
    if (flat(veh, p) < 5 && rng() < 0.3) ctx.send(veh.flipped ? C2S.VEHICLE_FLIP : C2S.VEHICLE_ENTER, id, { vehicleId: veh.id });
    if (p.state === PLAYER_STATE.GROUND) return go(who, veh);
    const yaw = Math.atan2(veh.x - p.x, veh.z - p.z);
    return void client.steps(3, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw });
  }
  const goal = foeOf(ctx, p) ?? { x: 0, z: 0 };
  const turn = Math.atan2(goal.x - veh.x, goal.z - veh.z) - veh.heading;
  const buttons = (veh.type === 'helicopter' && rng() < 0.7 ? B.JUMP : 0) | (rng() < 0.2 ? B.SPRINT : 0);
  client.steps(3, { moveX: Math.max(-1, Math.min(1, -2 * Math.sin(turn))), moveZ: rng() < 0.95 ? 1 : -1, buttons });
}

/** Lo propio del Battle Royale en el Valle, para `azar`. */
export const VALLE = {
  begin: (ctx, { botCount, botDifficulty }) => startRoyale(ctx, { botCount, botDifficulty }),
  again: ({ room, send, mapId }, { botCount, botDifficulty }) => send(C2S.START_GAME, room.hostId, { mapId, botCount, botDifficulty }),
  stray: Object.fromEntries([C2S.VEHICLE_ENTER, C2S.VEHICLE_FLIP].map((ev) => [ev, ({ ctx, p }) => ({ vehicleId: (p && closestVehicle(ctx, p)?.id) ?? 'veh_1' })])),
  moods: [joyride, joyride, joyride]
};

/** `azarValle`: el `azar` del Resurgimiento (resurgenceScripts.mjs), desde el avión. `bots`: cuántos y qué tan difíciles. */
export const azarValle = (seen = {}, seed = 1, bots = { botCount: 0 }) => azar(seen, seed, bots, VALLE);

export { startRoyale };
