// test/helpers/botScripts.mjs
// Guiones de partidas de Resurgimiento con bots para comparar la sala de Rust con la de Node (test/salaRustBots*.test.js).
// Los bots deciden solos: el guion solo pone a las personas y mira qué hicieron.

import { C2S } from '../../shared/protocol.js';
import { MOVE_MODE, PLAYER_INPUT_BUTTONS, WEAPONS } from '../../shared/config.js';
import { createRNG } from '../../shared/math.js';
import { blowUp, clientOf, fight, foeOf, handleThings, isExplosive, takeOut, useAt } from './resurgenceScripts.mjs';

const JOIN = 'op:join';

/** Las dos personas de todos los guiones, y su bando; el resto de cada bando son bots. */
export const PEOPLE = Object.freeze({ h1: 'A', h2: 'B' });
const IDS = Object.keys(PEOPLE);

/**
 * Entran las dos personas, eligen bando, h1 configura y empieza con bots hasta completar, y cada una avisa que ya armó
 * el mapa.
 * @param {import('./scriptedMatch.mjs').ScriptContext} ctx
 * @param {object} [config] cambios a la configuración de Resurgimiento
 */
export function* startWithBots({ mapId, send }, config = {}) {
  for (const id of IDS) send(JOIN, id, { name: id });
  yield;
  for (const id of IDS) send(C2S.SET_TEAM, id, { team: PEOPLE[id] });
  send(C2S.SET_RESURGENCE_CONFIG, IDS[0], { config: { teamSize: 4, durationSec: 300, weapons: 'assault_rifle', fillBots: true, ...config, mapId } });
  yield;
  send(C2S.START_GAME, IDS[0], { resurgence: true });
  yield;
  for (const id of IDS) send(C2S.MAP_READY, id);
}

/** El contenedor de abajo de la pila por la que pasa `p`, por dentro o pegado a ella, o null. */
const pileOver = (map, p) =>
  (map.containers ?? []).find((c) => !c.destroyed && c.tier === 0 && p.x > c.foot.minX - 0.3 && p.x < c.foot.maxX + 0.3 && p.z > c.foot.minZ - 0.3 && p.z < c.foot.maxZ + 0.3) ?? null;

/** Lo que hicieron los bots, para que la prueba compruebe que el guion los puso a hacer lo suyo. */
export function noteBots(room, seen) {
  for (const p of room.players.values()) {
    if (!p.isBot || !p.ai) continue;
    const from = (seen.from ??= {});
    from[p.id] ??= { x: p.x, z: p.z };
    seen.farthest = Math.max(seen.farthest ?? 0, Math.hypot(p.x - from[p.id].x, p.z - from[p.id].z));
    if (p.ai.spottedTargetId) seen.spotted = true;
    if (p.ai.whiskerSide) seen.whiskers = true;
    if (p.ai.coverGoal) seen.cover = true;
    if (p.healingUntil > 0) seen.healed = true;
    if (p.isSliding) seen.slid = true;
    if (!p.onGround) seen.jumped = true;
    if (p.ai.evadeUntil > 0) seen.evaded = true;
    if (p.ai.chases?.size) seen.chased = true;
    const quit = ((seen.quit ??= {})[p.id] ??= new Set());
    for (const [target, { skipUntil }] of p.ai.chases ?? []) {
      if (skipUntil > 0) quit.add(target);
      else if (quit.has(target)) seen.chasedAgain = true;
    }
    if (quit.size) seen.gaveUp = true;
    if (p.stunnedUntil > 0) seen.stunned = true;
    if (p.ai.navPath) seen.routed = true;
    if (p.moveMode === MOVE_MODE.DEPLOYED) seen.deployed = true;
    if (p.ai.weaponBeforeShield) seen.shielded = true;
    (seen.guns ??= new Set()).add(p.equipped);
    const range = ((seen.floors ??= {})[p.id] ??= { low: p.y, high: p.y });
    range.low = Math.min(range.low, p.y);
    range.high = Math.max(range.high, p.y);
  }
  // Los bots a los que se les vino abajo la pila por la que pasaban
  for (const c of seen.piles ?? []) if (c.destroyed) seen.pileFell = (seen.pileFell ?? 0) + 1;
  seen.piles = [...room.players.values()].filter((p) => p.isBot && p.alive).map((p) => pileOver(room.map, p)).filter(Boolean);
  // La multitud de Detour: cuántos tuvo a la vez, si uno cambió de sitio en ella y lo que contó
  const crowd = room._botCrowd;
  if (!crowd) return;
  seen.agents = Math.max(seen.agents ?? 0, crowd.entries.size);
  const places = (seen.places ??= {});
  for (const [id, e] of crowd.entries) (places[id] ??= new Set()).add(e.agent.agentIndex);
  seen.crowd = { ...crowd.stats };
}

/** El bot vivo más cercano de su bando que cumpla `want`. */
function nearestMate(ctx, p, want = () => true) {
  const far = (o) => Math.hypot(o.x - p.x, o.z - p.z);
  return [...ctx.room.players.values()].filter((o) => o.isBot && o.alive && o.team === p.team && want(o)).sort((a, b) => far(a) - far(b))[0];
}

/** Camina hasta ponerse delante del bot más cercano de su bando y se le queda ahí. */
function* blockBots(ctx, id) {
  const p = ctx.room.players.get(id);
  for (;;) {
    const near = nearestMate(ctx, p);
    if (near && p.alive) {
      const dx = near.x + Math.sin(near.yaw) * 1.2 - p.x;
      const dz = near.z + Math.cos(near.yaw) * 1.2 - p.z;
      const far = Math.hypot(dx, dz) > 0.3;
      ctx.move(id, { moveX: 0, moveZ: far ? 1 : 0, yaw: Math.atan2(dx, dz) });
    }
    yield;
  }
}

/**
 * `bots_sin_malla`: dos personas quietas en su base y seis bots que andan con los bigotes, porque la malla nunca llega.
 * @param {Record<string, any>} seen
 */
export const botsSinMalla = (seen = {}, config = {}) =>
  function* (ctx) {
    yield* startWithBots(ctx, config);
    for (;;) {
      noteBots(ctx.room, seen);
      yield;
    }
  };

/**
 * `bots_con_malla`: la malla llega con la partida empezada (`navFrom` de quien graba) y los bots pasan de los bigotes a la
 * multitud. h1 se les atraviesa a los de su bando.
 * @param {Record<string, any>} seen
 */
export const botsConMalla = (seen = {}, config = {}) =>
  function* (ctx) {
    yield* startWithBots(ctx, config);
    const blocker = blockBots(ctx, IDS[0]);
    for (;;) {
      blocker.next();
      noteBots(ctx.room, seen);
      yield;
    }
  };

/** Las dos personas, con su cliente y su azar. */
const peopleOf = (ctx, seed) => {
  const rng = createRNG(seed);
  return IDS.map((id) => ({ id, client: clientOf(ctx, id), p: ctx.room.players.get(id), rng, first: undefined, canUse: (w) => !isExplosive(w) }));
};

/**
 * `bots_en_pelea`: las dos personas buscan al otro bando y le disparan con todas las armas de bala.
 * @param {Record<string, any>} seen
 */
export const botsEnPelea = (seen = {}, config = {}, seed = 71) =>
  function* (ctx) {
    yield* startWithBots(ctx, { weapons: 'all', ...config });
    const people = peopleOf(ctx, seed);
    for (;;) {
      for (const who of people) {
        if (!who.p.alive) continue;
        handleThings(ctx, who);
        fight(ctx, who, seen.people ??= {});
      }
      noteBots(ctx.room, seen);
      yield;
    }
  };

/** Lo que sigue a un bot, como mucho, hasta que saque la pistola. */
const HAND_OVER_TICKS = 700;

/**
 * Sigue a un bot de su bando y le suelta la ametralladora o el Javelin cuando lleva la pistola (detrás del escudo): un
 * bot solo empuña lo que recoge si es de una ranura mayor que la de su mano.
 */
function* handOver(ctx, who, weapon) {
  const { id, client, p } = who;
  if (!p.weapons[weapon]?.unlocked) return;
  yield* takeOut(ctx, who, weapon);
  for (let i = 0; i < HAND_OVER_TICKS && p.alive; i++) {
    const mate = nearestMate(ctx, p, (o) => o.shield >= 40) ?? nearestMate(ctx, p);
    if (!mate) return;
    const yaw = Math.atan2(mate.x - p.x, mate.z - p.z);
    if (Math.hypot(mate.x - p.x, mate.z - p.z) < 2.2) {
      client.steps(3, { yaw });
      if (WEAPONS[mate.equipped].slot < WEAPONS[weapon].slot) {
        ctx.send(C2S.PLAYER_DROP_WEAPON, id);
        return;
      }
      yield;
      continue;
    }
    client.steps(3, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, buttons: PLAYER_INPUT_BUTTONS.SPRINT });
    yield;
  }
}

/** Carguero: si un bot del otro bando pasa por una pila, le tira cohetes al contenedor de abajo. Dice si lo hizo. */
function toppleOnBot(ctx, who) {
  const { room, send } = ctx;
  const { id, p } = who;
  const foe = [...room.players.values()].find((o) => o.isBot && o.alive && o.team !== p.team && pileOver(room.map, o));
  if (!foe) return false;
  if (p.equipped !== 'rocket_launcher') send(C2S.PLAYER_SWITCH_WEAPON, id, { weapon: 'rocket_launcher' });
  const { foot, y } = pileOver(room.map, foe);
  useAt(ctx, who, { x: (foot.minX + foot.maxX) / 2, y: y + 1.2, z: (foot.minZ + foot.maxZ) / 2 });
  return true;
}

/**
 * `bots_con_explosivos`: las dos personas pelean con lanzables y cohetes, y los bots esquivan, quedan aturdidos y
 * devuelven lo suyo. Al empezar y al reaparecer, h1 le deja la M2 a un bot, y h2, el Javelin.
 * @param {Record<string, any>} seen
 */
export const botsConExplosivos = (seen = {}, config = {}, seed = 81) =>
  function* (ctx) {
    yield* startWithBots(ctx, { weapons: 'all', ...config });
    const people = peopleOf(ctx, seed);
    for (;;) {
      for (const who of people) {
        if (!who.p.alive) {
          who.first = undefined;
          continue;
        }
        if (who.first === undefined) who.first = handOver(ctx, who, who.id === 'h1' ? 'hmg_m2' : 'javelin');
        if (who.first && !who.first.next().done) continue;
        who.first = null;
        if (!toppleOnBot(ctx, who)) blowUp(ctx, who, foeOf(ctx, who.p));
      }
      noteBots(ctx.room, seen);
      yield;
    }
  };

/**
 * `bots_sin_rival`: dos contra dos y h2 abandona, así que el bot de h1 tiene un solo rival. Mientras ese reaparece, el
 * otro no tiene a quién buscar y pasea.
 * @param {Record<string, any>} seen
 */
export const botsSinRival = (seen = {}, config = {}) =>
  function* (ctx) {
    yield* startWithBots(ctx, { teamSize: 2, ...config });
    yield;
    ctx.send(C2S.PLAYER_FORFEIT, IDS[1]);
    for (;;) {
      noteBots(ctx.room, seen);
      const bots = [...ctx.room.players.values()].filter((p) => p.isBot);
      const alone = bots.filter((p) => p.alive && !bots.some((o) => o.alive && o.team !== p.team));
      if (alone.some((p) => p.ai?.nextVehicleCheckAt > ctx.room.now())) seen.alone = (seen.alone ?? 0) + 1;
      yield;
    }
  };

/** Otro guion, mirando además lo que hacen los bots que rellenan los bandos. */
export const conBots = (seen, script) =>
  function* (ctx) {
    const steps = script(ctx);
    for (;;) {
      if (steps.next().done) return;
      noteBots(ctx.room, seen);
      yield;
    }
  };
