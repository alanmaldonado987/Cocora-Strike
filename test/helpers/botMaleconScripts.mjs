// test/helpers/botMaleconScripts.mjs
// Guiones de Battle Royale con bots en el Gran Malecón para comparar la sala de Rust con la de Node
// (test/salaRustBotsMalecon.test.js). Los bots deciden solos: el guion pone a las personas y mira qué hicieron. Se graban
// con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier.

import { GAME_PHASE, PLAYER_STATE } from '../../shared/config.js';
import { isSwimmingAt } from '../../shared/mapData.js';
import { C2S } from '../../shared/protocol.js';
import { riverLedgeExit } from '../../shared/map/maleconRiverWall.js';
import { bridgeRimExit } from '../../server/room/bots.js';
import { noteBots } from './botScripts.mjs';
import { noteTrip, watching, withBots } from './botValleScripts.mjs';
import { at, azarMalecon } from './maleconScripts.mjs';
import { fight, flat, walkTo } from './resurgenceScripts.mjs';
import { royaleConBots } from './royaleScripts.mjs';
import { landAt, wait } from './valleScripts.mjs';

/** Un paso de bot mide menos que esto (m): lo que pasa de ahí es que lo pusieron en otro sitio. */
const STEP_MAX_M = 0.8;

/** Anota lo propio del Malecón: el río, sus orillas y los vehículos cerca del agua. Lo demás, `noteBots` (botScripts.mjs). */
export function noteMalecon(room, seen) {
  noteBots(room, seen);
  const count = (what) => (seen[what] = (seen[what] ?? 0) + 1);
  if (!seen.before) spyWaterAhead(room, count);
  const before = (seen.before ??= {});
  for (const p of room.players.values()) {
    if (!p.isBot) continue;
    const { x, y, z, ai } = p;
    const was = before[p.id];
    before[p.id] = { x, y, z, state: p.state, swims: p.isSwimming, dry: ai.dryGoal, trip: ai.vehicleTrip && { ...ai.vehicleTrip } };
    if (!was || !p.alive) continue;
    if (was.state === PLAYER_STATE.PARACHUTING && p.state === PLAYER_STATE.GROUND) {
      count('landed');
      if (isSwimmingAt(room.map, x, y, z)) count('landedInWater');
    }
    noteTrip(room, seen, p, was.trip);
    if (p.isSwimming) {
      count('swam');
      if (room.players.get(ai.spottedTargetId)?.isSwimming) count('chasedSwimmer');
      if (ai.waterExit) count('soughtShore');
    }
    if (ai.dryGoal !== was.dry) count('dryGoals');
    if (p.state !== PLAYER_STATE.GROUND || was.state !== PLAYER_STATE.GROUND || Math.hypot(x - was.x, z - was.z) < STEP_MAX_M) continue;
    if (was.swims) count('climbedOut');
    else if (riverLedgeExit(room.map, was.x, was.z)) count('leftLedge');
    else if (bridgeRimExit(room.map, was.x, was.y, was.z)) count('leftRim');
  }
}

/** Cuenta las veces que un bot al volante vio el agua enfrente o a un costado. */
function spyWaterAhead(room, count) {
  const look = room.botVehicleWaterAhead;
  room.botVehicleWaterAhead = function (veh, speed, turn = 0, scale = 1) {
    const wet = look.call(this, veh, speed, turn, scale);
    if (wet) count(turn ? 'waterBeside' : 'waterAhead');
    return wet;
  };
}

/** `botsEnElMalecon`: una persona cae en el paseo, recoge y pelea con los bots. */
export const botsEnElMalecon = (seen = {}, config = {}) =>
  withBots(seen, config, function* (ctx, [who]) {
    for (;;) {
      if (who.p?.alive && !who.p.spectating) fight(ctx, who, seen);
      yield;
    }
  }, noteMalecon);

/** Los dos caños de la Zona Sur: el centro de cada uno (cx) y el tramo donde se nada (cz). */
const CANALS = Object.freeze([428, 650]);
const CANAL_CZ = Object.freeze([-70, 60]);

/** `botsAlAgua`: una persona nada por el centro de cada caño, frente al bot que le quede más cerca. */
export const botsAlAgua = (seen = {}, config = {}) =>
  withBots(seen, { people: ['h1', 'h2'], ...config }, function* (ctx, people) {
    const swim = function* (who, k) {
      yield* landAt(ctx, who, at(CANALS[k], 0), 3);
      for (;;) {
        const [bot] = [...ctx.room.players.values()]
          .filter((o) => o.isBot && o.alive && o.state === PLAYER_STATE.GROUND)
          .sort((a, b) => flat(a, who.p) - flat(b, who.p));
        const cz = bot ? (bot.z - bot.x) * Math.SQRT1_2 : 0;
        const spot = at(CANALS[k], Math.max(CANAL_CZ[0], Math.min(CANAL_CZ[1], cz)));
        if (flat(who.p, spot) > 2) walkTo(who, spot);
        else who.client.steps(3, {});
        yield;
      }
    };
    const both = people.map(swim);
    for (;;) {
      for (const one of both) one.next();
      yield;
    }
  }, noteMalecon);

/** `botsConRio`: nadie los molesta; se ve cómo pasean y conducen junto al río. */
export const botsConRio = (seen = {}, config = {}) => withBots(seen, config, undefined, noteMalecon);

/** `azarConBots`: el `azar` del Malecón con ocho bots. */
export const azarConBots = (seen = {}, seed = 1, botDifficulty = 'normal') =>
  watching(seen, azarMalecon(seen, seed, { botCount: 8, botDifficulty }), noteMalecon);

/**
 * `maleconEntero`: `royaleConBots` desde el avión: dos personas que huyen y después pelean, y ocho bots, hasta que gane
 * uno. Con `again`, vuelven a la sala y empiezan otra ahí mismo.
 * @param {Record<string, any>} seen
 * @param {{ again?: boolean, [option: string]: any }} config
 */
export const maleconEntero = (seen = {}, { again = false, ...config } = {}, seed = 29) =>
  function* (ctx) {
    const { room, send } = ctx;
    const game = watching(seen, royaleConBots(seen, config, seed), noteMalecon)(ctx);
    while (room.phase !== GAME_PHASE.ENDED) {
      game.next();
      yield;
    }
    seen.endedAt = room.tickCount;
    if (!again) for (;;) yield;
    yield* wait(30);
    send(C2S.RESET_LOBBY, room.hostId);
    yield;
    yield* withBots(seen, { people: ['h1', 'h2'], ...config }, undefined, noteMalecon)(ctx);
  };
