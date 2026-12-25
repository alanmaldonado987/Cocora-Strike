// test/helpers/botValleScripts.mjs
// Guiones de Battle Royale con bots en el Valle del Cocora para comparar la sala de Rust con la de Node
// (test/salaRustBotsValle.test.js). Los bots deciden solos: el guion pone a las personas y mira qué hicieron. Se graban
// con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier.

import { GAME_PHASE, PLAYER_STATE, SWIM_CONFIG } from '../../shared/config.js';
import { getRiverCenterWorldX, isSwimmingAt } from '../../shared/mapData.js';
import { noteBots } from './botScripts.mjs';
import { fight, takeOut } from './resurgenceScripts.mjs';
import { peopleOf, royaleConBots, royaleSinPersonas, startRoyale } from './royaleScripts.mjs';
import { all, attack, azarValle, fetch, landAt, onDeck } from './valleScripts.mjs';
import { board, driveTo, ofType } from './vehiculoScripts.mjs';

/** Los bots de cada guion, si no pide otra cosa. */
const BOTS = 8;

/** Anota lo propio del Valle: el salto, el río y los vehículos. Lo demás, `noteBots` (botScripts.mjs). */
export function noteValley(room, seen, tick) {
  noteBots(room, seen);
  seen.brokenBridges = room.serializeBridgeDamage().length;
  const before = (seen.before ??= {});
  for (const p of room.players.values()) {
    if (!p.isBot) continue;
    const was = before[p.id];
    const side = Math.sign(p.x - getRiverCenterWorldX(p.z));
    before[p.id] = { state: p.state, side, trip: p.ai.vehicleTrip && { ...p.ai.vehicleTrip } };
    if (!was) continue;
    if (was.state === PLAYER_STATE.PLANE && p.state !== was.state) (seen.jumps ??= []).push(tick);
    if (was.state === PLAYER_STATE.PARACHUTING && p.state === PLAYER_STATE.GROUND) {
      seen.landed = (seen.landed ?? 0) + 1;
      if (isSwimmingAt(room.map, p.x, p.y, p.z)) seen.landedInWater = (seen.landedInWater ?? 0) + 1;
    }
    if (!p.alive) continue;
    if (p.isSwimming) {
      seen.swam = (seen.swam ?? 0) + 1;
      if (p.breath < SWIM_CONFIG.maxBreath) seen.outOfBreath = (seen.outOfBreath ?? 0) + 1;
      if (p.ai.spottedTargetId) seen.swamWithEnemy = (seen.swamWithEnemy ?? 0) + 1;
    }
    if (p.state === PLAYER_STATE.GROUND && was.state === PLAYER_STATE.GROUND && side !== was.side) seen.crossed = (seen.crossed ?? 0) + 1;
    noteTrip(room, seen, p, was.trip);
    const target = p.ai.spottedTargetId && room.players.get(p.ai.spottedTargetId);
    if (target && !target.isBot) (seen.aimedAt ??= new Set()).add(room.vehicles.get(target.vehicleId)?.type ?? target.state);
  }
}

/** Cómo le va a un bot con su viaje en vehículo; `was` es el viaje del tick anterior. */
export function noteTrip(room, seen, p, was) {
  const trip = p.ai.vehicleTrip;
  const trips = (seen.trips ??= {});
  const count = (what) => (trips[what] = (trips[what] ?? 0) + 1);
  const veh = room.vehicles.get((trip ?? was)?.id);
  if (trip && !was) count('busca');
  if (trip?.drivingSince && !was?.drivingSince) {
    count('sube');
    (seen.drove ??= new Set()).add(veh.type);
  }
  if (trip?.stucks > (was?.stucks ?? 0)) count(trip.stucks === 4 ? 'desiste' : 'retrocede');
  if (trip?.ramId && !was?.ramId) count('embiste');
  if (trip?.idleSec > 6) count('no avanza');
  if (trip || !was) return;
  if (was.drivingSince) {
    const far = Math.hypot(was.goal.x - p.x, was.goal.z - p.z);
    count(far < 32 ? 'llega' : 'se baja antes');
  } else if (!veh || veh.destroyedAt) count('se lo destruyen');
  else if (veh.occupants[0] && veh.occupants[0] !== p.id) count('se lo ganan');
  else if (!p.ai.spottedTargetId) count('no lo alcanza');
}

/**
 * Empieza la partida con bots, corre `act` (o deja quietas a las personas) y anota lo que pasa hasta que acabe.
 * @param {Record<string, any>} seen
 * @param {{ people?: readonly string[], botCount?: number, [option: string]: any }} config
 * @param {(ctx: import('./scriptedMatch.mjs').ScriptContext, people: any[]) => Generator<void, void, void>} [act]
 * @param {(room: any, seen: Record<string, any>, tick: number) => void} [note]
 */
export const withBots = (seen, { people = ['h1'], seed = 21, ...config }, act, note = noteValley) =>
  function* (ctx) {
    const { room } = ctx;
    yield* startRoyale(ctx, { people, botCount: BOTS, ...config });
    const run = act?.(ctx, peopleOf(ctx, people, seed));
    for (let tick = 0; room.phase === GAME_PHASE.PLAYING; tick++) {
      note(room, seen, tick);
      run?.next();
      yield;
    }
    seen.ended = true;
  };

/** `botsSaltan`: cada bot salta a su hora y cae en tierra firme; la persona no salta y sale al final de la ruta. */
export const botsSaltan = (seen = {}, config = {}) => withBots(seen, config);

/** `botsEnElValle`: dos personas caen, recogen y pelean con los bots. */
export const botsEnElValle = (seen = {}, config = {}) =>
  withBots(seen, { people: ['h1', 'h2'], ...config }, function* (ctx, people) {
    for (;;) {
      for (const who of people) if (who.p?.alive && !who.p.spectating) fight(ctx, who, seen);
      yield;
    }
  });

/** `botsEnElRio`: h1 y h2 tumban los dos puentes con el Javelin apenas caen, y los bots cruzan a nado. */
export const botsEnElRio = (seen = {}, config = {}) =>
  withBots(seen, { people: ['h1', 'h2'], ...config }, function* (ctx, people) {
    const missile = function* (who, bridge) {
      yield* fetch(ctx, who, 'javelin', bridge);
      yield* takeOut(ctx, who, 'javelin');
      const gun = who.p.weapons.javelin;
      const full = gun.mag + gun.reserve;
      const section = () => onDeck(bridge, Math.min(1 + full - gun.mag - gun.reserve, 2));
      yield* attack(ctx, who, section, { range: 90, min: 25, extra: (target) => ({ target }) });
    };
    yield* all(...people.map((who, k) => missile(who, ctx.room.map.bridges[k])));
  });

/** El bot a pie más cercano a `p`. */
const nearestBot = ({ room }, p) =>
  [...room.players.values()]
    .filter((o) => o.isBot && o.alive && o.state === PLAYER_STATE.GROUND)
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];

/** `botsContraVehiculos`: h1 en una moto y h2 en el Hummer pasan una y otra vez junto a los bots, que les disparan. */
export const botsContraVehiculos = (seen = {}, config = {}) =>
  withBots(seen, { people: ['h1', 'h2'], ...config }, function* (ctx, [h1, h2]) {
    const cruise = function* (who, veh) {
      yield* landAt(ctx, who, veh, 2);
      yield* board(ctx, who, veh);
      while (who.p.alive && !veh.destroyedAt) {
        const bot = nearestBot(ctx, who.p);
        if (!bot) return;
        yield* driveTo(who, veh, bot, { reach: 10, max: 14, ticks: 120 });
        yield* driveTo(who, veh, { x: 2 * bot.x - veh.x, z: 2 * bot.z - veh.z }, { max: 14, ticks: 60 });
        yield;
      }
    };
    yield* all(cruise(h1, ofType(ctx, 'moto')[seen.moto ?? 0]), cruise(h2, ofType(ctx, 'hummer')[0]));
  });

/** Otro guion, mirando además lo que hacen sus bots. */
export const watching = (seen, script, note = noteValley) =>
  function* (ctx) {
    const steps = script(ctx);
    for (let tick = 0; !steps.next().done; tick++) {
      note(ctx.room, seen, tick);
      yield;
    }
  };

/** `valleConBots`: `royaleConBots` desde el avión: dos personas que huyen y después pelean, y ocho bots, hasta que gane uno. */
export const valleConBots = (seen = {}, config = {}, seed = 29) => watching(seen, royaleConBots(seen, config, seed));

/** `valleSinPersonas`: `royaleSinPersonas` desde el avión: caen las dos personas, gana un bot y la sala vuelve sola. */
export const valleSinPersonas = (seen = {}, config = {}, seed = 31) => watching(seen, royaleSinPersonas(seen, config, seed));

/** `azarConBots`: el `azar` del Valle con ocho bots. */
export const azarConBots = (seen = {}, seed = 1, botDifficulty = 'normal') =>
  watching(seen, azarValle(seen, seed, { botCount: BOTS, botDifficulty }));
