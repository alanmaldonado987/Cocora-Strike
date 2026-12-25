// test/helpers/teamScripts.mjs
// Guiones de partidas del modo Equipos para comparar la sala de Rust con la de Node (test/salaRustEquipos*.test.js).
// Se graban con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier, como en vivo.

import { C2S } from '../../shared/protocol.js';
import { GAME_PHASE, PLAYER_INPUT_BUTTONS as B } from '../../shared/config.js';
import { BLOCKED_WHILE_DOWNED } from '../../server/connections.js';
import { hasLineOfSight } from '../../shared/physics/raycast.js';
import { getRiverCenterWorldX } from '../../shared/math.js';
import { isMaleconMapId, PLAYER_STATE } from '../../shared/mapData.js';
import { at, treeNear, trunk } from './maleconScripts.mjs';
import { fight, flat, handleThings, isExplosive, PEOPLE, takeOut, useAt, walkTo } from './resurgenceScripts.mjs';
import { peopleOf, startRoyale } from './royaleScripts.mjs';
import { all, attack, landAt, onDeck, wait } from './valleScripts.mjs';
import { board } from './vehiculoScripts.mjs';

const JOIN = 'op:join';
const REMOVE = 'op:remove';

/** Dos por bando, sin bots, sin avión y a dos rondas: cada guion cambia lo suyo. */
const CONFIG = Object.freeze({
  preset: '2v2',
  planeDrop: false,
  roundsToWin: 2,
  roundTimeSec: 60,
  revive: false,
  weapons: 'assault_rifle',
  fillBots: false,
  stormCloseSec: 0
});

/**
 * Entran las personas, eligen bando, h1 configura y empieza una partida de Equipos en el mapa del guion, y cada una
 * avisa que ya lo armó.
 * @param {import('./scriptedMatch.mjs').ScriptContext} ctx
 * @param {object} [config] cambios a la configuración del modo
 * @param {Record<string, 'A' | 'B' | null>} [people] quiénes juegan y en qué bando
 */
export function* startTeams({ mapId, send }, config = {}, people = PEOPLE) {
  const ids = Object.keys(people);
  for (const id of ids) send(JOIN, id, { name: id });
  yield;
  for (const id of ids) send(C2S.SET_TEAM, id, { team: people[id] });
  send(C2S.SET_TEAM_CONFIG, ids[0], { config: { ...CONFIG, ...config } });
  yield;
  send(C2S.START_GAME, ids[0], { teams: true, mapId });
  yield;
  for (const id of ids) send(C2S.MAP_READY, id);
}

const eyesOf = (p) => ({ x: p.x, y: p.y + 1.64, z: p.z });

/** Se acerca a `foe` hasta verlo y le tira al pecho; el arma hay que recargarla. */
export function hunt(ctx, who, foe) {
  const { p, id, client } = who;
  const chest = { x: foe.x, y: foe.y + 1.1, z: foe.z };
  if (flat(p, foe) > 40 || !hasLineOfSight(ctx.room.map, eyesOf(p), chest, 0.12)) return walkTo(who, foe);
  if (p.weapons[p.equipped].mag > 0) return useAt(ctx, who, chest);
  if (p.reloadingUntil + 100 < ctx.room.now()) ctx.send(C2S.PLAYER_RELOAD, id);
  return client.steps(3, {});
}

/** Los ticks de una ronda o de su pausa, hasta que cambie el estado o acabe la partida. */
function* whileRound({ room }, state, tick = () => {}) {
  while (room.phase === GAME_PHASE.PLAYING && room.teamMatch.roundState === state) {
    tick();
    yield;
  }
}

/**
 * `equiposRonda`: la primera ronda empata por tiempo (nadie se mueve); la segunda la gana por tiempo el bando con más
 * vida, porque h4 hiere a h3, que es de los suyos; las demás, por bajas, hasta el final de la partida. Al que cae en la tercera le
 * siguen llegando balas durante la pausa.
 * @param {Record<string, any>} seen
 */
export const equiposRonda = (seen = {}, config = {}, seed = 71) =>
  function* (ctx) {
    const { room } = ctx;
    yield* startTeams(ctx, { friendlyFire: true, ...config });
    const people = peopleOf(ctx, Object.keys(PEOPLE), seed);
    const [, , h3, h4] = people;
    seen.pauses = 0;
    for (let round = 1; room.phase === GAME_PHASE.PLAYING; round++) {
      yield* whileRound(ctx, 'fighting', () => {
        if (round === 1) return;
        if (round === 2) {
          if (h3.p.hp === h3.p.maxHp) hunt(ctx, h4, h3.p);
          return;
        }
        for (const who of people) {
          const foes = people.filter((o) => o.p.team !== who.p.team && o.p.alive);
          if (who.p.alive && foes.length) hunt(ctx, who, foes[0].p);
        }
      });
      yield* whileRound(ctx, 'intermission', () => {
        seen.pauses++;
        // En la pausa las balas no hieren
        const hurt = people.find((o) => o.p.alive && people.some((w) => w.p.alive && w.p.team !== o.p.team));
        if (hurt) hunt(ctx, people.find((w) => w.p.alive && w.p.team !== hurt.p.team), hurt.p);
      });
    }
    seen.phase = room.phase;
  };

/**
 * `equiposPelea`: una partida entera con lo que diga `config`. Las cuatro se buscan, saquean y se disparan; h1 le tira a
 * h2, que es de su bando; h5 entra a mitad de la primera ronda y juega desde la segunda; h4 abandona en la segunda.
 * @param {Record<string, any>} seen
 */
export const equiposPelea = (seen = {}, config = {}, seed = 72) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startTeams(ctx, config);
    const people = peopleOf(ctx, [...Object.keys(PEOPLE), 'h5'], seed);
    for (const who of people) who.canUse = (w) => !isExplosive(w);
    const [h1, h2] = people;
    seen.hp = h1.p.maxHp;
    seen.start = h1.p.equipped;
    for (let tick = 0; room.phase === GAME_PHASE.PLAYING; tick++) {
      if (tick === 60) send(JOIN, 'h5', { name: 'h5' });
      if (room.teamMatch.round === 2 && !seen.quit) {
        seen.quit = true;
        seen.late = people[4].p.alive && people[4].p.team;
        send(C2S.PLAYER_FORFEIT, 'h4');
      }
      for (const who of people) {
        if (!who.p?.alive || who.p.spectating) continue;
        // Al empezar se tienen al lado: el tiro a la compañera cuenta o no según la configuración
        if (who === h1 && tick < 40 && h2.p.alive && h1.p.weapons[h1.p.equipped]?.mag > 0) {
          useAt(ctx, h1, { x: h2.p.x, y: h2.p.y + 1.1, z: h2.p.z });
          continue;
        }
        handleThings(ctx, who);
        fight(ctx, who, seen);
      }
      yield;
    }
    seen.phase = room.phase;
  };

/**
 * `equiposZona`: la zona se cierra desde el principio y las cuatro la esperan en el centro. Cuando ya no se cierra más, h3
 * y h4 se salen y mueren por la zona.
 * @param {Record<string, any>} seen
 */
export const equiposZona = (seen = {}, config = {}) =>
  function* (ctx) {
    const { room } = ctx;
    yield* startTeams(ctx, { stormDelaySec: 0, stormCloseSec: 45, stormFinalRadius: 3, roundTimeSec: 0, roundsToWin: 1, ...config });
    const people = peopleOf(ctx, Object.keys(PEOPLE), 73);
    while (room.phase === GAME_PHASE.PLAYING) {
      const { center, B: base } = room.teamMatch.bases;
      const closed = room.storm.state === 'closed';
      for (const who of people) {
        const goal = closed && who.p.team === 'B' ? base : center;
        if (!who.p.alive) continue;
        if (flat(who.p, goal) > 1.5) walkTo(who, goal, B.SPRINT);
        else who.client.steps(3, {});
      }
      (seen.states ??= new Set()).add(room.storm.state);
      seen.phases = room.storm.phaseIndex;
      yield;
    }
  };

/**
 * `ctx` con el filtro de server/connections.js: lo que no puede hacer un abatido no llega a la sala. Los guiones con
 * «Revivir» lo usan siempre, como en vivo.
 */
export const asLive = (ctx) => ({
  ...ctx,
  send(ev, id, data) {
    if (BLOCKED_WHILE_DOWNED.has(ev) && ctx.room.players.get(id)?.downed) return;
    ctx.send(ev, id, data);
  }
});

/** Tres por bando con «Revivir» y fuego aliado: en su base, las de un mismo bando se tumban y se levantan. */
const SQUADS = Object.freeze({ h1: 'A', h2: 'A', h3: 'A', h4: 'B', h5: 'B', h6: 'B' });

/** Un punto del cuerpo de `foe` donde le daría un tiro de `p`, esté de pie, de rodillas o tendida. */
function bodyAim({ room }, p, foe) {
  const eye = eyesOf(p);
  const at = (h) => ({ x: foe.x + (foe.reviveShiftX || 0), y: foe.y + h, z: foe.z + (foe.reviveShiftZ || 0) });
  const hits = (aim) => {
    const [x, y, z] = [aim.x - eye.x, aim.y - eye.y, aim.z - eye.z];
    const len = Math.hypot(x, y, z);
    return room.intersectRayPlayer(eye, { x: x / len, y: y / len, z: z / len }, foe, 60);
  };
  return [1.1, 0.9, 0.7, 0.5, 0.3, 0.2, 0.1].map(at).find(hits) ?? at(1);
}

/**
 * `equiposAbatidos`: todo lo que le puede pasar a quien cae. La primera ronda: h1 tumba a h2; h3 la reanima, lo deja por
 * cada motivo que lo corta y al final la levanta; h3 cae reanimando y h1 la remata; h2 se desangra. La segunda: quien
 * reanima se va de la partida, y la última en pie muere con otra tendida, que muere con ella. La tercera acaba por tiempo
 * con una tendida: en la cuarta empieza sana y en su base.
 * @param {Record<string, any>} seen
 */
export const equiposAbatidos = (seen = {}, config = {}) =>
  function* (raw) {
    const ctx = asLive(raw);
    const { room, send } = ctx;
    yield* startTeams(ctx, { revive: true, reviveSec: 6, friendlyFire: true, roundTimeSec: 120, roundsToWin: 3, weapons: 'all', ...config }, SQUADS);
    const [h1, h2, h3, h4, h5, h6] = peopleOf(ctx, Object.keys(SQUADS), 74);
    const revive = (who, target, active = true) => send(C2S.TEAM_REVIVE, who.id, { targetId: target.id, active });
    const rest = function* (n) {
      for (let i = 0; i < n; i++) yield;
    };
    const near = function* (who, target, dist = 1.4) {
      for (let i = 0; flat(who.p, target.p) > dist; i++) {
        if (i === 200) throw new Error(`guion: ${who.id} no llegó a ${target.id}`);
        walkTo(who, target.p, 0);
        yield;
      }
      yield;
    };
    /** `who` le tira a `foe` hasta tumbarla (o hasta que muera, si ya estaba tendida). */
    const shoot = function* (who, foe) {
      const wasDown = foe.p.downed;
      for (let i = 0; foe.p.alive && foe.p.downed === wasDown; i++) {
        if (i === 400) throw new Error(`guion: ${who.id} no tumbó a ${foe.id}`);
        const chest = bodyAim(ctx, who.p, foe.p);
        if (who.p.weapons[who.p.equipped]?.mag > 0) useAt(ctx, who, chest);
        else if (who.p.reloadingUntil + 100 < room.now()) send(C2S.PLAYER_RELOAD, who.id);
        yield;
      }
      yield;
    };
    const round = function* (n) {
      while (room.phase === GAME_PHASE.PLAYING && (room.teamMatch.round < n || room.teamMatch.roundState !== 'fighting')) yield;
      yield;
    };

    // Ronda 1: cada motivo por el que se deja de reanimar
    yield* rest(5);
    yield* shoot(h1, h2);
    h2.client.steps(3, { moveX: 1, yaw: 1 }); // se arrastra
    yield* rest(3);
    const from = { x: h2.p.x, z: h2.p.z };
    for (let i = 0; i < 20; i++) {
      h2.client.steps(3, { moveX: 0.6, moveZ: 0.8, yaw: 0.6, buttons: B.SPRINT | B.JUMP });
      yield;
    }
    seen.crawled = flat(h2.p, from);
    yield* near(h3, h2);
    revive(h3, h2);
    yield* rest(10);
    revive(h1, h2); // ya la reanima otra
    revive(h3, h2, false); // suelta la tecla
    yield;
    revive(h3, h2);
    yield* rest(5);
    useAt(ctx, h3, { x: h3.p.x, y: h3.p.y + 30, z: h3.p.z + 1 }); // dispara
    yield* rest(2);
    revive(h3, h2);
    for (let i = 0; h3.p.reviving; i++) {
      if (i === 60) throw new Error('guion: h3 no se alejó');
      // Se aleja despacio, de espaldas al caído: así se ve en qué paso exacto se pasa del alcance
      const yaw = Math.atan2(h3.p.x - h2.p.x, h3.p.z - h2.p.z);
      h3.client.steps(1, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, buttons: B.ADS });
      yield;
    }
    // h1 le tira de lado: de frente, los tiros altos le darían a la tendida
    yield* near(h3, h2);
    const side = Math.atan2(h2.p.x - h3.p.x, h2.p.z - h3.p.z) + Math.PI / 2;
    yield* near(h1, { id: 'su sitio', p: { x: h3.p.x + Math.sin(side) * 2.5, z: h3.p.z + Math.cos(side) * 2.5 } }, 0.8);
    revive(h3, h2);
    yield* rest(4);
    yield* shoot(h1, h3); // la hieren hasta tumbarla
    seen.bothDown = h2.p.downed && h3.p.downed;
    yield* near(h1, h3);
    revive(h1, h3);
    while (h1.p.reviving) yield;
    seen.revived = !h3.p.downed && h3.p.hp;
    yield* near(h3, h2, 2.3); // desde lejos: el cuerpo se acerca y con él su caja de impacto
    revive(h3, h2);
    while (h3.p.reviving) {
      seen.shift = Math.max(seen.shift ?? 0, Math.hypot(h3.p.reviveShiftX || 0, h3.p.reviveShiftZ || 0));
      yield;
    }
    yield* rest(20);
    yield* shoot(h1, h3);
    yield* rest(22); // se le pasa la gracia
    yield* shoot(h1, h3); // y la remata
    seen.finished = !h3.p.alive;
    yield* shoot(h1, h2);
    while (h2.p.alive && room.teamMatch.roundState === 'fighting') yield; // se desangra
    seen.bled = !h2.p.alive;

    // Ronda 2: se va quien reanima, y cae la última en pie
    yield* round(2);
    yield* rest(5);
    yield* shoot(h4, h5);
    yield* near(h6, h5);
    revive(h6, h5);
    yield* rest(5);
    send(REMOVE, h6.id);
    yield* rest(5);
    seen.aloneDown = h5.p.downed;
    send(C2S.PLAYER_FORFEIT, h4.id);
    yield;
    seen.roundTwo = { ...room.teamMatch.score };
    seen.phase = room.phase;

    // Ronda 3: acaba por tiempo con una tendida
    yield* round(3);
    if (room.phase !== GAME_PHASE.PLAYING) return;
    while (room.teamMatch.roundEndsAt - room.now() > 15_000) yield;
    yield* shoot(h1, h2);
    yield* near(h3, h2);
    while (room.teamMatch.round === 3 && room.phase === GAME_PHASE.PLAYING) yield;
    seen.fresh = [h2.p.downed, h2.p.hp, h2.p.isProne];
    yield* rest(20);
  };

/**
 * `equiposRescate`: una partida entera al azar con «Revivir»: las seis se buscan y se disparan, y quien ve a una de las
 * suyas tendida va a levantarla.
 * @param {Record<string, any>} seen
 */
export const equiposRescate = (seen = {}, config = {}, seed = 75) =>
  function* (raw) {
    const ctx = asLive(raw);
    const { room } = ctx;
    yield* startTeams(ctx, { revive: true, reviveSec: 3, weapons: 'all', ...config }, SQUADS);
    const people = peopleOf(ctx, Object.keys(SQUADS), seed);
    while (room.phase === GAME_PHASE.PLAYING) {
      for (const who of people) {
        const { p, id, client, rng } = who;
        if (!p.alive || p.spectating) continue;
        if (p.downed) {
          client.steps(3, { moveX: rng() - 0.5, moveZ: rng() - 0.5, yaw: rng() * 6 });
          continue;
        }
        const fallen = people.find((o) => o !== who && o.p.downed && o.p.team === p.team && flat(o.p, p) < 25);
        if (fallen && (p.reviving || rng() < 0.9)) {
          if (flat(fallen.p, p) > 1.8) walkTo(who, fallen.p);
          else {
            if (rng() < 0.3) ctx.send(C2S.TEAM_REVIVE, id, { targetId: fallen.id, active: rng() < 0.97 });
            client.steps(3, {});
          }
          continue;
        }
        handleThings(ctx, who);
        fight(ctx, who, seen);
      }
      yield;
    }
  };

const MOTORBIKES = ['moto', 'akt_nkd', 'suzuki_gixxer', 'suzuki_gsxr', 'bajaj_boxer'];

/**
 * `equiposEnElMapa`: en un mapa grande y con el avión. En la primera ronda h1 tumba un puente del Valle (en el Malecón, un
 * árbol), h3 tumba a h2 de su moto y la reanima, h5 mata a h4 en agua honda, donde nadie queda tendido, y h6 se queda
 * sentada en su carro hasta que se acaba el tiempo. La segunda empieza con todo repuesto, y todas se buscan en el centro.
 * @param {Record<string, any>} seen
 */
export const equiposEnElMapa = (seen = {}, config = {}, seed = 77) =>
  function* (raw) {
    const ctx = asLive(raw);
    const { room, send } = ctx;
    const options = { planeDrop: true, zone: 'full', weapons: 'all', revive: true, reviveSec: 3, friendlyFire: true, wildlife: true, roundTimeSec: 120 };
    yield* startTeams(ctx, { ...options, ...config }, SQUADS);
    const people = peopleOf(ctx, Object.keys(SQUADS), seed);
    const [h1, h2, h3, h4, h5, h6] = people;
    const malecon = isMaleconMapId(ctx.mapId);
    const { center } = room.teamMatch.bases;
    const near = (list, spot) => [...list].sort((a, b) => flat(a, spot) - flat(b, spot));
    const bike = near(room.vehicles.values(), center).find((v) => MOTORBIKES.includes(v.type));
    const car = near(room.vehicles.values(), center).find((v) => v.type === (malecon ? 'taxi_co' : 'hummer'));
    const pool = malecon ? at(0, -80) : { x: getRiverCenterWorldX(100), z: 100 };
    const bank = malecon ? at(0, -45) : { x: pool.x + 14, z: pool.z };
    const chest = ({ p }) => (p.alive && !p.downed ? { x: p.x, y: p.y + (p.isSwimming ? 0.2 : 1.1), z: p.z } : null);

    const wrecker = function* () {
      if (malecon) {
        const tree = treeNear(ctx, center);
        yield* landAt(ctx, h1, { x: tree.x + 12, z: tree.z }, 3);
        yield* takeOut(ctx, h1, 'rocket_launcher');
        yield* attack(ctx, h1, trunk(tree, h1.p));
        seen.felled = tree.destroyed;
        return;
      }
      const [bridge] = room.map.bridges;
      yield* landAt(ctx, h1, { x: bridge.x + 40, z: bridge.z }, 3);
      yield* takeOut(ctx, h1, 'javelin');
      const gun = h1.p.weapons.javelin;
      const full = gun.mag + gun.reserve;
      const broken = () => room.serializeBridgeDamage()[0]?.[1] ?? [];
      yield* attack(ctx, h1, () => (broken().length < 2 ? onDeck(bridge, 1 + ((full - gun.mag - gun.reserve) % 2)) : null), { range: 90, min: 25, extra: (target) => ({ target }) });
      seen.broken = broken();
    };
    const rider = function* () {
      yield* board(ctx, h2, bike);
      seen.rode = bike.type;
      while (!h2.p.downed && h2.p.alive) yield;
      seen.fell = h2.p.downed && !h2.p.vehicleId;
    };
    const medic = function* () {
      yield* landAt(ctx, h3, { x: bike.x + 5, z: bike.z + 3 }, 2);
      while (!h2.p.vehicleId) yield;
      yield* attack(ctx, h3, () => chest(h2), { range: 20 });
      while (h2.p.alive && h2.p.downed) {
        if (flat(h3.p, h2.p) > 1.6) walkTo(h3, h2.p, 0);
        else if (!h3.p.reviving) send(C2S.TEAM_REVIVE, 'h3', { targetId: 'h2', active: true });
        yield;
      }
      seen.revived = h2.p.alive;
    };
    const bather = function* () {
      yield* landAt(ctx, h4, pool, 4);
      while (h4.p.alive) {
        if (h4.p.isSwimming) seen.swam = true;
        const yaw = Math.atan2(pool.x - h4.p.x, pool.z - h4.p.z);
        h4.client.steps(3, flat(h4.p, pool) > 2 ? { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw } : { yaw });
        yield;
      }
      seen.drowned = !h4.p.downed;
    };
    const shooter = function* () {
      yield* landAt(ctx, h5, bank, 3);
      while (!h4.p.isSwimming) yield;
      while (h4.p.alive) {
        yield* attack(ctx, h5, () => chest(h4), { range: 60 });
        yield;
      }
    };
    const driver = function* () {
      yield* board(ctx, h6, car);
      while (room.teamMatch.round === 1) {
        h6.client.steps(3, { moveZ: 0.4, moveX: 0.6 });
        seen.seated = h6.p.vehicleId;
        yield;
      }
      seen.again = {
        broken: room.serializeBridgeDamage().length,
        states: new Set(people.map(({ p }) => p.state)),
        vehicle: h6.p.vehicleId,
        hurt: [...room.vehicles.values()].filter((v) => v.maxHp && v.hp < v.maxHp).length,
        animals: [...room.wildlife.values()].filter((a) => a.alive).length,
        gifts: [...room.loot.values()].filter((l) => l.type === 'gift' && !l.opened).length
      };
    };
    yield* all(wrecker(), rider(), medic(), bather(), shooter(), driver());

    const spot = room.teamMatch.bases.center;
    for (const who of people) who.trip = landAt(ctx, who, { x: spot.x + who.n * 3, z: spot.z }, 6);
    // h1 vuelve, por la orilla, al tramo que se había caído y se apoya en su baranda
    const overBridge = function* ([bridge]) {
      yield* landAt(ctx, h1, { x: bridge.x + 40, z: bridge.z }, 1);
      for (const k of [3, 2, 1]) yield* landAt(ctx, h1, onDeck(bridge, k), 0.8);
      for (let i = 0; i < 40; i++) {
        h1.client.steps(3, { moveZ: 1 }); // sin saltar: walkTo la pasaría por encima
        yield;
      }
      seen.crossed = Math.abs(h1.p.z - bridge.z) < bridge.widthHalf && h1.p.y > bridge.deckY - 1;
    };
    if (!malecon) h1.trip = overBridge(room.map.bridges);
    while (room.phase === GAME_PHASE.PLAYING) {
      for (const who of people) {
        if (!who.p.alive || who.p.downed || (who.trip && !who.trip.next().done)) continue;
        who.trip = null;
        handleThings(ctx, who);
        fight(ctx, who, seen);
      }
      yield;
    }
    seen.phase = room.phase;
  };

/**
 * `equiposTrasRoyale`: un Battle Royale en el que alcanza a salir un paquete aéreo, y luego Equipos en la misma sala y en
 * el mismo mapa: los paquetes y su cuenta siguen donde iban.
 * @param {Record<string, any>} seen
 */
export const equiposTrasRoyale = (seen = {}, config = {}) =>
  function* (ctx) {
    const { room, send, mapId } = ctx;
    yield* startRoyale(ctx);
    const people = peopleOf(ctx, Object.keys(PEOPLE), 78);
    const spot = { x: 0, z: 0 };
    yield* all(...people.map((who) => landAt(ctx, who, { x: spot.x + who.n * 4, z: spot.z + 10 }, 4)));
    while (room.airdropCount === 0) yield;
    seen.flying = room.airdrops.length;
    send(C2S.RESET_LOBBY, 'h1');
    yield;
    for (const [id, team] of Object.entries(PEOPLE)) send(C2S.SET_TEAM, id, { team });
    send(C2S.SET_TEAM_CONFIG, 'h1', { config: { ...CONFIG, zone: 'medium', ...config } });
    yield;
    send(C2S.START_GAME, 'h1', { teams: true, mapId });
    yield;
    for (const { id } of people) send(C2S.MAP_READY, id);
    seen.kept = room.airdropCount;
    yield* wait(700);
    seen.landed = [...room.loot.values()].filter((l) => l.airdrop).length;
    seen.states = new Set(people.map(({ p }) => p.state === PLAYER_STATE.GROUND));
  };
