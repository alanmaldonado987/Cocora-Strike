// test/helpers/modosScripts.mjs
// Partidas al azar de Equipos y de Carrera de armas, y de todos los modos y mapas seguidos en la misma sala, para comparar la
// sala de Rust con la de Node (test/salaRustModosPartidas.test.js y salaRustModosAzar.test.js). Es el `azar` de resurgenceScripts.mjs con lo de cada modo.

import { C2S } from '../../shared/protocol.js';
import { GAME_PHASE } from '../../shared/config.js';
import { isMaleconMapId } from '../../shared/mapData.js';
import { createRNG } from '../../shared/math.js';
import { isScenarioMapId } from '../../shared/maps.js';
import { startGunGame } from './gunGameScripts.mjs';
import { attractionOrder, treeNear } from './maleconScripts.mjs';
import { typeAtRandom } from './practiceScripts.mjs';
import { azar, foeOf, handleThings, PEOPLE, walkTo } from './resurgenceScripts.mjs';
import { hunt, startTeams } from './teamScripts.mjs';
import { closestVehicle, joyride } from './valleScripts.mjs';

/** En los escenarios pequeños se juega todo; en los grandes, todo menos los dos modos en que se reaparece. */
const MAPAS = Object.freeze(['cocora', 'malecon_rio', 'pueblo_atomico', 'carguero']);

const pick = (rng, list) => list[Math.floor(rng() * list.length)];

/** Mantiene la E junto al compañero caído más cercano, o va hacia él. */
function rescue(ctx, who) {
  const { p, id, rng } = who;
  const fallen = [...ctx.room.players.values()].filter((o) => o.downed && o.team === p.team && o !== p);
  const mate = fallen.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  if (!mate || p.downed) return chaseFoe(ctx, who);
  if (Math.hypot(mate.x - p.x, mate.z - p.z) > 1.4) return walkTo(who, mate);
  who.client.steps(3, {});
  if (!p.reviving) ctx.send(C2S.TEAM_REVIVE, id, { targetId: mate.id, active: true });
  else if (rng() < 0.01) ctx.send(C2S.TEAM_REVIVE, id, { targetId: mate.id, active: false });
}

/** Persigue al rival más cercano y le tira con lo que lleve. */
function chaseFoe(ctx, who) {
  const foe = foeOf(ctx, who.p);
  if (!foe) return handleThings(ctx, who);
  if (who.p.equipped === 'fists' || who.p.equipped === 'throwable') return walkTo(who, foe);
  return hunt(ctx, who, foe);
}

/** Lo que en cada mapa le da sentido a un mensaje suelto. */
const STRAY = {
  ...Object.fromEntries([C2S.VEHICLE_ENTER, C2S.VEHICLE_FLIP].map((ev) => [ev, ({ ctx, p }) => ({ vehicleId: (p && closestVehicle(ctx, p)?.id) ?? 'veh_1' })])),
  [C2S.PLAYER_INTERACT_ATTRACTION]: ({ rng }) => attractionOrder(rng),
  [C2S.PICK_FRUIT]: ({ ctx, p }) => ({ treeId: (p && isMaleconMapId(ctx.room.mapId) && ctx.room.phase !== GAME_PHASE.LOBBY && treeNear(ctx, p, true)?.id) || 0 })
};

/** Configuraciones de Equipos: rondas cortas, para que haya varias. */
const teamConfig = (rng) => ({
  preset: pick(rng, ['2v2', '4v4']),
  roundsToWin: pick(rng, [2, 3, 5]),
  roundTimeSec: pick(rng, [60, 90]),
  zone: pick(rng, ['tiny', 'small', 'medium', 'large']),
  weapons: pick(rng, ['all', 'loot', 'assault_rifle', 'shotgun', 'sniper']),
  revive: rng() < 0.7,
  friendlyFire: rng() < 0.4,
  loot: rng() < 0.5,
  planeDrop: rng() < 0.3,
  stormDelaySec: pick(rng, [0, 20]),
  stormCloseSec: pick(rng, [0, 45]),
  wildlife: rng() < 0.5
});

/** Vuelve a pedir el bando de cada quien y empieza otra partida de Equipos. */
function teamsAgain({ room, send }, mapId, config) {
  for (const [id, team] of Object.entries(PEOPLE)) if (room.players.has(id)) send(C2S.SET_TEAM, id, { team });
  send(C2S.SET_TEAM_CONFIG, room.hostId, { config });
  send(C2S.START_GAME, room.hostId, { teams: true, mapId });
}

/** `azarEquipos`: rondas, abatidos y rescates al azar. `extra` cambia la configuración (por ejemplo, bots). */
export const azarEquipos = (seen = {}, seed = 1, extra = {}) => {
  const rng = createRNG(seed + 5000);
  const config = () => ({ ...teamConfig(rng), fillBots: false, ...extra });
  return azar(seen, seed, {}, {
    begin: (ctx) => startTeams(ctx, config()),
    again: (ctx) => teamsAgain(ctx, ctx.mapId, config()),
    stray: STRAY,
    moods: [rescue, chaseFoe, joyride]
  });
};

/** `azarCarrera`: subidas y bajadas de nivel al azar. */
export const azarCarrera = (seen = {}, seed = 1, extra = {}) =>
  azar(seen, seed, {}, {
    begin: (ctx) => startGunGame(ctx, extra),
    again: ({ room, send, mapId }) => {
      send(C2S.SET_GUN_GAME_CONFIG, room.hostId, { config: { players: 4, durationSec: 300, fillBots: false, ...extra, mapId } });
      send(C2S.START_GAME, room.hostId, { gunGame: true });
    },
    stray: STRAY,
    moods: [chaseFoe, chaseFoe]
  });

/** Empieza cualquier modo en cualquier mapa donde se juegue, y anota cuál. */
function anyMode({ room, send }, rng, seen) {
  const mapId = pick(rng, MAPAS);
  const mode = pick(rng, ['royale', 'practice', 'teams', ...(isScenarioMapId(mapId) ? ['resurgence', 'gunGame'] : [])]);
  (seen.modes ??= new Set()).add(mode);
  (seen.maps ??= new Set()).add(mapId);
  const fillBots = rng() < 0.3;
  if (mode === 'teams') return teamsAgain({ room, send }, mapId, { ...teamConfig(rng), fillBots });
  if (mode === 'royale') return send(C2S.START_GAME, room.hostId, { mapId, botCount: pick(rng, [0, 0, 3]) });
  if (mode === 'practice') return send(C2S.START_GAME, room.hostId, { mapId, practice: true });
  if (mode === 'gunGame') send(C2S.SET_GUN_GAME_CONFIG, room.hostId, { config: { players: 6, durationSec: 300, fillBots, mapId } });
  else send(C2S.SET_RESURGENCE_CONFIG, room.hostId, { config: { teamSize: 3, durationSec: 300, fillBots, mapId } });
  return send(C2S.START_GAME, room.hostId, { [mode]: true });
}

/**
 * `azarModos`: una partida tras otra en la misma sala, cada una de un modo y en un mapa al azar, que se cortan a cualquier
 * hora. Con lo que la consola pueda pedir en la Práctica.
 * @param {Record<string, any>} seen
 */
export const azarModos = (seen = {}, seed = 1, cutEvery = 160) =>
  function* (ctx) {
    const rng = createRNG(seed + 7000);
    const { room, send } = ctx;
    const people = azar(seen, seed, {}, {
      *begin() {
        for (const id of Object.keys(PEOPLE)) send('op:join', id, { name: id });
        yield;
        anyMode(ctx, rng, seen);
        yield;
      },
      again: () => anyMode(ctx, rng, seen),
      stray: STRAY,
      moods: [chaseFoe, rescue, joyride]
    })(ctx);
    for (;;) {
      if (room.phase !== GAME_PHASE.LOBBY && rng() < 1 / cutEvery) send(C2S.RESET_LOBBY, room.hostId);
      people.next();
      typeAtRandom(ctx, rng, seen);
      yield;
    }
  };
