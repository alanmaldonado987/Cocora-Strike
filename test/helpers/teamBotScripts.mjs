// test/helpers/teamBotScripts.mjs
// Guiones del modo Equipos con bots para comparar la sala de Rust con la de Node (test/salaRustEquiposBots.test.js).
// Los bots deciden solos: el guion mueve a las personas y mira a quién levantan, a quién dejan y cómo se arrastran.

import { GAME_PHASE } from '../../shared/config.js';
import { isSwimmingAt } from '../../shared/mapData.js';
import { noteBots } from './botScripts.mjs';
import { climbTo, fight, flat, handleThings, isExplosive, walkTo } from './resurgenceScripts.mjs';
import { peopleOf } from './royaleScripts.mjs';
import { hunt, startTeams } from './teamScripts.mjs';

/** Una persona por bando: el resto son bots. */
const PEOPLE = Object.freeze({ h1: 'A', h2: 'B' });

/** Cuatro por bando, completados con bots, y con abatidos. */
const CONFIG = Object.freeze({ preset: '4v4', fillBots: true, revive: true, roundTimeSec: 90 });

/** Lo que hicieron los bots con los caídos de su bando. */
export function noteRevives(room, seen) {
  noteBots(room, seen);
  const now = room.now();
  for (const p of room.players.values()) {
    if (p.reviveSpotCache) seen.spot ??= p.reviveSpotCache.spot === null ? 'none' : 'some';
    if (p.reviveSpotCache?.spot?.wet) seen.wetSpot = true;
    if (p.downed && p.isBot) {
      const from = ((seen.fallen ??= {})[p.id] ??= { x: p.x, z: p.z });
      seen.crawled = Math.max(seen.crawled ?? 0, Math.hypot(p.x - from.x, p.z - from.z));
    } else if (seen.fallen) delete seen.fallen[p.id];
    if (!p.isBot || !p.ai) continue;
    if (p.reviving) {
      const body = room.players.get(p.reviving.targetId);
      if (body?.isBot) seen.revivedBot = true;
      else seen.revivedHuman = true;
      if (body?.deathPos && isSwimmingAt(room.map, body.deathPos.x, body.deathPos.y, body.deathPos.z)) seen.revivedInWater = true;
    }
    if (p.ai.reviveNearId) {
      seen.near = true;
      if (now - p.ai.reviveNearSince >= 1500) seen.stuck = true;
    }
    if (p.ai.reviveHoldSince) seen.held = true;
    if (p.ai.reviveSkipId) seen.skipped = true;
    const target = p.ai.cachedTargetId && room.players.get(p.ai.cachedTargetId);
    if (target?.downed) seen.finishesOff = true;
  }
}

/**
 * `equiposConBots`: las dos personas pelean con los bots hasta que se decide la partida.
 * @param {Record<string, any>} seen
 */
export const equiposConBots = (seen = {}, config = {}, seed = 91) =>
  function* (ctx) {
    const { room } = ctx;
    yield* startTeams(ctx, { ...CONFIG, ...config }, PEOPLE);
    const people = peopleOf(ctx, Object.keys(PEOPLE), seed);
    for (const who of people) who.canUse = (w) => !isExplosive(w);
    while (room.phase === GAME_PHASE.PLAYING) {
      noteRevives(room, seen);
      for (const who of people) {
        if (!who.p?.alive || who.p.spectating) continue;
        handleThings(ctx, who);
        fight(ctx, who, seen);
      }
      yield;
    }
    seen.phase = room.phase;
  };

/** Carguero: de la base de Amarillo a una pila de uno y, de ahí, a la de dos de al lado. */
const PILES = [[8.4, -38], [8.4, -33.1], [10.9, -33.1]];

/**
 * `equiposCaidoEnLoAlto` (Carguero): h2, que es de los suyos, tumba a h1 en el borde de lo alto de dos contenedores. Su bot
 * llega al pie, no lo alcanza desde abajo y al rato lo deja; el otro bando no se mueve de su base.
 * @param {Record<string, any>} seen
 */
export const equiposCaidoEnLoAlto = (seen = {}, config = {}) =>
  function* (ctx) {
    const { room } = ctx;
    yield* startTeams(ctx, { ...CONFIG, weapons: 'rifle', friendlyFire: true, ...config }, { h1: 'A', h2: 'A', h3: 'B', h4: 'B', h5: 'B' });
    const [h1, h2] = peopleOf(ctx, ['h1', 'h2'], 92);
    const steps = (function* () {
      for (const [x, z] of PILES) yield* climbTo(h1.client, h1.p, x, z);
      const pile = room.map.containers.find((c) => c.tier === 0 && h1.p.x > c.foot.minX && h1.p.x < c.foot.maxX && h1.p.z > c.foot.minZ && h1.p.z < c.foot.maxZ);
      const edge = { x: h1.p.x, z: pile.foot.minZ + 0.3 };
      for (let i = 0; i < 100 && flat(h1.p, edge) > 0.15; i++) {
        walkTo(h1, edge, 0);
        yield;
      }
      seen.top = h1.p.y;
      while (h1.p.alive && !h1.p.downed) {
        hunt(ctx, h2, h1.p);
        yield;
      }
      seen.down = { x: h1.p.x, y: h1.p.y, z: h1.p.z, downed: h1.p.downed };
    })();
    while (room.phase === GAME_PHASE.PLAYING) {
      noteRevives(room, seen);
      steps.next();
      yield;
    }
  };
