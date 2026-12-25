// test/helpers/royaleScripts.mjs
// Guiones de partidas de Battle Royale en los escenarios pequeños para comparar la sala de Rust con la de Node
// (test/salaRustRoyale.test.js). Se graban con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier.

import { C2S } from '../../shared/protocol.js';
import { GAME_PHASE } from '../../shared/config.js';
import { createRNG } from '../../shared/math.js';
import { SCENARIO_MAP_IDS } from '../../shared/maps.js';
import { HALCON_WEAPON_IDS } from '../../shared/drones.js';
import { noteBots } from './botScripts.mjs';
import { azar, clientOf, fight, flat, foeOf, handleThings, isExplosive, lootGoal, walkTo } from './resurgenceScripts.mjs';

const JOIN = 'op:join';
const AWAY = 'op:away';
const RESUME = 'op:resume';
const REMOVE = 'op:remove';

/** Las personas de los guiones; `config.people` puede pedir menos. */
export const PEOPLE = Object.freeze(['h1', 'h2', 'h3', 'h4']);

/**
 * Entran las personas, h1 empieza un Battle Royale en el mapa del guion y cada una avisa que ya lo armó.
 * @param {import('./scriptedMatch.mjs').ScriptContext} ctx
 * @param {{ people?: readonly string[], [option: string]: any }} [config] quiénes juegan, y lo demás va en `start_game`
 */
export function* startRoyale({ mapId, send }, { people = PEOPLE, ...options } = {}) {
  for (const id of people) send(JOIN, id, { name: id });
  yield;
  send(C2S.START_GAME, people[0], { mapId, botCount: 0, ...options });
  yield;
  for (const id of people) send(C2S.MAP_READY, id);
}

/** `royaleQuieto`: empieza la partida y nadie se mueve. */
export const royaleQuieto = (config) =>
  function* (ctx) {
    yield* startRoyale(ctx, config);
  };

/** Lo que de verdad pasó con la zona, para que la prueba compruebe que el guion la recorrió entera. */
function noteStorm(room, seen) {
  seen.phases = Math.max(seen.phases ?? 0, room.storm.phaseIndex);
  (seen.states ??= new Set()).add(room.storm.state);
}

/** Las personas de la partida, con su cliente y el mismo azar para todas. */
export const peopleOf = (ctx, ids, seed) => {
  const rng = createRNG(seed);
  return ids.map((id, n) => ({
    id,
    n,
    client: clientOf(ctx, id),
    get p() {
      return ctx.room.players.get(id);
    },
    rng
  }));
};

/** Desde qué fase (contando desde 0) los que siguen la zona se quedan juntos a esperar el cierre total. */
const LAST_STAND_PHASE = 3;

/**
 * `zona`: h1 y h2 se quedan donde salieron y la zona los alcanza; h3 y h4 la siguen hasta el cierre total, donde caerían
 * los dos en el mismo tick. h5 entra a mitad y mira desde afuera.
 * @param {Record<string, any>} seen
 */
export const zona = (seen = {}, seed = 13) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx);
    const [h3, h4] = peopleOf(ctx, ['h3', 'h4'], seed);
    for (let tick = 0; room.phase === GAME_PHASE.PLAYING; tick++) {
      const { storm } = room;
      noteStorm(room, seen);
      if (tick === 1500) send(JOIN, 'h5', { name: 'h5' });
      const goal = { x: storm.targetCenterX, z: storm.targetCenterZ };
      for (const who of [h3, h4]) {
        if (!who.p.alive) continue;
        // Al final esperan juntos; quien tenga más vida se sale de la zona hasta que quedan iguales
        const last = storm.phaseIndex >= LAST_STAND_PHASE;
        const ahead = last && who.p.hp > Math.min(h3.p.hp, h4.p.hp);
        const away = { x: goal.x + (who.p.x - goal.x) * 10 + 1, z: goal.z + (who.p.z - goal.z) * 10 };
        if (ahead) walkTo(who, away);
        else if (flat(who.p, goal) > (last ? 1 : 5)) walkTo(who, goal);
        else who.client.steps(3, {});
      }
      seen.hp = [h3.p.hp, h4.p.hp];
      yield;
    }
    seen.watcher = { hp: room.players.get('h5').hp, spectating: room.players.get('h5').spectating };
    seen.last = [h3.p.hp, h4.p.hp];
    for (;;) yield;
  };

/** Un tick de quien busca pelea: primero un arma (sale del botín) y después el enemigo más cercano. */
export function hunt(ctx, who, seen) {
  handleThings(ctx, who);
  const armed = Object.keys(who.p.weapons).some((w) => who.p.weapons[w].unlocked && w !== 'fists' && !isExplosive(w));
  if (armed) fight(ctx, who, seen);
  else walkTo(who, lootGoal(ctx, who));
}

/**
 * `ultimoEnPie`: h1, h2 y h3 se arman del suelo y se cazan hasta que queda uno, cada baja con su caja. Entre tanto h4
 * abandona, h5 se desconecta y h6 entra a mitad y mira. Al final vuelven a la sala.
 * @param {Record<string, any>} seen
 */
export const ultimoEnPie = (seen = {}, seed = 17) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx, { people: [...PEOPLE, 'h5'] });
    const hunters = peopleOf(ctx, ['h1', 'h2', 'h3'], seed).map((who) => Object.assign(who, { canUse: (w) => !isExplosive(w) }));
    for (let tick = 0; room.phase === GAME_PHASE.PLAYING; tick++) {
      noteStorm(room, seen);
      if (tick === 200) send(C2S.PLAYER_FORFEIT, 'h4');
      if (tick === 250) send(JOIN, 'h6', { name: 'h6' });
      if (tick === 300) send(REMOVE, 'h5');
      if (tick === 320) send(AWAY, 'h2');
      if (tick === 340) send(RESUME, 'h2', {});
      for (const who of hunters) if (who.p.alive && !who.p.away) hunt(ctx, who, seen);
      yield;
    }
    seen.watcher = { hp: room.players.get('h6').hp, spectating: room.players.get('h6').spectating };
    for (let i = 0; i < 20; i++) yield;
    send(RESUME, 'h2', {}); // le llega otra vez el final
    yield;
    send(C2S.RESET_LOBBY, room.hostId);
    for (;;) yield;
  };

/** Hacia dónde queda `to` desde `from`: yaw, pitch y vector. */
function toward(from, to) {
  const dir = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const len = Math.hypot(dir.x, dir.y, dir.z);
  return { dir: { x: dir.x / len, y: dir.y / len, z: dir.z / len }, yaw: Math.atan2(dir.x, dir.z), pitch: Math.asin(dir.y / len) };
}

/**
 * Un tick de quien tiene un Halcón: quieto, lo apunta al enemigo más cercano y dispara lo que quede; de a ratos sale de
 * su cámara y vuelve, dispara al cielo o pide un arma gastada. La mitad de la gente no dispara: su dron sigue en el aire
 * hasta que muere.
 */
function flyHalcon(ctx, who, drone, seen) {
  const { send } = ctx;
  const { id, p, client, rng } = who;
  client.steps(3, {});
  if (p.droneControl !== drone.id || rng() < 0.01) return send(C2S.DRONE_USE, id, { type: 'halcon' });
  const foe = foeOf(ctx, p);
  const aim = toward(drone, foe ? { x: foe.x + (rng() - 0.5) * 8, y: foe.y, z: foe.z + (rng() - 0.5) * 8 } : p);
  send(C2S.DRONE_INPUT, id, { mx: 0, mz: 0, up: 0, yaw: aim.yaw, pitch: rng() < 0.05 ? 1.2 : aim.pitch });
  if (who.n % 2 && rng() < 0.3) {
    const weapon = HALCON_WEAPON_IDS[Math.floor(rng() * 3)];
    const before = drone.fired.length;
    send(C2S.DRONE_FIRE, id, { weapon, dir: rng() < 0.05 ? { ...aim.dir, y: 0.2 } : aim.dir });
    if (drone.fired.length > before) (seen.fired ??= new Set()).add(weapon);
  }
}

/** Una partida entera en la que se cazan, y a cada baja lanzan y manejan su Halcón. Quien lo maneja a veces pierde la red. */
function* huntWithDrones(ctx, people, seen) {
  const { room, send } = ctx;
  for (let tick = 0; room.phase === GAME_PHASE.PLAYING; tick++) {
    for (const who of people) {
      if (!who.p.alive) continue;
      if (who.back === tick) send(RESUME, who.id, {});
      if (who.p.away) continue;
      const mine = [...room.drones.values()].find((d) => d.owner === who.id);
      if (!mine && who.p.droneItems.halcon) send(C2S.DRONE_USE, who.id, { type: 'halcon' });
      if (mine && !mine.leavingAt) flyHalcon(ctx, who, mine, seen);
      else hunt(ctx, who, seen);
      if (mine && who.p.alive && who.rng() < 0.002) {
        send(AWAY, who.id);
        who.back = tick + 40;
        seen.away = true;
      }
    }
    yield;
  }
  if (room.drones.size > 0) seen.inTheAir = true;
  for (const who of people) {
    if (who.p.away) send(RESUME, who.id, {});
    who.back = undefined;
  }
}

/**
 * `drones`: ocho personas se cazan, partida tras partida. Cada baja da un Halcón: quien lo tiene lo lanza y lo maneja, y
 * las demás siguen buscando pelea. Nadie le tira al dron: el techo invisible del
 * escenario queda por debajo de su órbita y para las balas (también lo que él lanza).
 * @param {Record<string, any>} seen
 */
export const drones = (seen = {}, seed = 23) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = [...PEOPLE, 'h5', 'h6', 'h7', 'h8'];
    yield* startRoyale(ctx, { people: ids });
    const people = peopleOf(ctx, ids, seed).map((who) => Object.assign(who, { canUse: (w) => !isExplosive(w) }));
    for (;;) {
      yield* huntWithDrones(ctx, people, seen);
      seen.matches = (seen.matches ?? 0) + 1;
      for (let i = 0; i < 10; i++) yield;
      send(C2S.DRONE_USE, 'h1', { type: 'halcon' }); // con la partida terminada
      send(C2S.RESET_LOBBY, room.hostId);
      yield;
      send(C2S.DRONE_USE, 'h2', { type: 'halcon' }); // en la sala
      send(C2S.START_GAME, room.hostId, { mapId: ctx.mapId, botCount: 0 });
      yield;
      for (const id of ids) send(C2S.MAP_READY, id);
    }
  };

/** Quiénes juegan cuando hay bots. */
const PAIR = Object.freeze(['h1', 'h2']);

/** Lo que hicieron los bots, y si alguno quedó cerca del borde de la zona o por fuera (`outsideSafe` de bots.js). */
function noteRoyaleBots(room, seen) {
  noteBots(room, seen);
  noteStorm(room, seen);
  const { centerX, centerZ, radius } = room.storm;
  const edge = Math.max(14, radius * 0.84);
  const everyone = [...room.players.values()];
  const peopleDead = everyone.filter((p) => !p.isBot && !p.alive).length;
  seen.botOnBot = everyone.reduce((n, p) => n + (p.isBot ? p.kills : 0), 0) > peopleDead;
  for (const p of room.players.values()) if (p.isBot && p.alive && Math.hypot(p.x - centerX, p.z - centerZ) > edge) seen.outside = (seen.outside ?? 0) + 1;
}

/** Un tick de quien huye: lejos del bot más cercano, sin salirse de la zona, y curándose cuando puede. */
function hide(ctx, who) {
  const { p } = who;
  const { targetCenterX: x, targetCenterZ: z } = ctx.room.storm;
  if (p.hp < 60 && !p.healingUntil) ctx.send(C2S.PLAYER_HEAL, who.id, { itemType: p.medkits > 0 ? 'medkit' : 'bandage' });
  const foe = foeOf(ctx, p);
  if (foe && flat(p, foe) < 25) walkTo(who, { x: p.x + (p.x - foe.x) + (x - p.x) * 0.3, z: p.z + (p.z - foe.z) + (z - p.z) * 0.3 });
  else if (p.hp < p.maxHp) who.client.steps(3, {});
  else walkTo(who, lootGoal(ctx, who));
  handleThings(ctx, who);
}

/**
 * `royaleConBots`: dos personas y ocho bots, que se arman del suelo, se atacan entre ellos y vuelven a la zona cuando
 * quedan por fuera. Las personas huyen hasta que eso pasa, y después pelean.
 * @param {Record<string, any>} seen
 */
export const royaleConBots = (seen = {}, options = {}, seed = 29) =>
  function* (ctx) {
    const { room } = ctx;
    yield* startRoyale(ctx, { people: PAIR, botCount: 8, ...options });
    const people = peopleOf(ctx, PAIR, seed).map((who) => Object.assign(who, { canUse: (w) => !isExplosive(w) }));
    while (room.phase === GAME_PHASE.PLAYING) {
      for (const who of people) {
        if (!who.p.alive) continue;
        if (seen.outside > 100) hunt(ctx, who, seen);
        else hide(ctx, who);
      }
      noteRoyaleBots(room, seen);
      yield;
    }
    for (;;) yield;
  };

/**
 * `royaleSinPersonas`: las dos se dejan matar y la partida termina con los bots que queden; después salen a la sala una
 * por una, y la sala vuelve sola.
 * @param {Record<string, any>} seen
 */
export const royaleSinPersonas = (seen = {}, options = {}, seed = 31) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx, { people: PAIR, botCount: 6, botDifficulty: 'hard', ...options });
    const people = peopleOf(ctx, PAIR, seed);
    while (room.phase === GAME_PHASE.PLAYING) {
      for (const who of people) if (who.p.alive) walkTo(who, foeOf(ctx, who.p) ?? who.p);
      seen.botsLeft = [...room.players.values()].filter((p) => p.isBot && p.alive).length;
      yield;
    }
    for (const id of PAIR) {
      for (let i = 0; i < 30; i++) yield;
      send(C2S.PLAYER_FORFEIT, id);
    }
    for (;;) yield;
  };

/** Ticks que dura cada Resurgimiento de `intercalada` antes de devolver a todos a la sala. */
const RESURGENCE_TICKS = 300;

/**
 * `intercalada`: un Resurgimiento, un Battle Royale que termina con un dron en el aire y otro Resurgimiento, cada uno en
 * el otro escenario y con bots.
 * @param {Record<string, any>} seen
 */
export const intercalada = (seen = {}, seed = 37) =>
  function* (ctx) {
    const { room, send, mapId } = ctx;
    const other = SCENARIO_MAP_IDS.find((id) => id !== mapId);
    for (const id of PEOPLE) send(JOIN, id, { name: id });
    yield;
    const people = peopleOf(ctx, PEOPLE, seed).map((who) => Object.assign(who, { canUse: (w) => !isExplosive(w) }));
    const ready = function* () {
      yield;
      for (const id of PEOPLE) send(C2S.MAP_READY, id);
    };
    const resurgence = function* (where) {
      for (const [n, id] of PEOPLE.entries()) send(C2S.SET_TEAM, id, { team: n < 2 ? 'A' : 'B' });
      send(C2S.SET_RESURGENCE_CONFIG, 'h1', { config: { teamSize: 3, durationSec: 300, weapons: 'all', fillBots: true, mapId: where } });
      send(C2S.START_GAME, 'h1', { resurgence: true });
      yield* ready();
      for (let i = 0; i < RESURGENCE_TICKS; i++) {
        for (const who of people) if (who.p.alive) hunt(ctx, who, seen);
        yield;
      }
      (seen.modes ??= []).push(`${room.teamMatch.kind} ${room.map.mapId}`);
      send(C2S.RESET_LOBBY, 'h1');
      yield;
    };
    yield* resurgence(mapId);
    send(C2S.START_GAME, 'h1', { mapId: other, botCount: 2, botDifficulty: 'easy' });
    yield* ready();
    yield* huntWithDrones(ctx, people, seen);
    seen.modes.push(`royale ${room.map.mapId}`);
    for (let i = 0; i < 10; i++) yield;
    send(C2S.RESET_LOBBY, 'h1');
    yield;
    yield* resurgence(mapId);
    seen.done = true;
    for (;;) yield;
  };

/** Empezar un Battle Royale, para `azar`, con bots o sin ellos. */
const ROYALE = {
  begin: (ctx, { botCount }) => startRoyale(ctx, { botCount }),
  again: ({ room, send, mapId }, { botCount }) => send(C2S.START_GAME, room.hostId, { mapId, botCount })
};

/**
 * `azarRoyale`: el `azar` del Resurgimiento (resurgenceScripts.mjs) en partidas de Battle Royale.
 * @param {Record<string, any>} seen
 */
export const azarRoyale = (seen = {}, seed = 1, botCount = 0) => azar(seen, seed, { botCount }, ROYALE);
