// test/helpers/gunGameScripts.mjs
// Guiones de partidas de Carrera de armas para comparar la sala de Rust con la de Node (test/salaRustCarrera*.test.js).
// Se graban con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier, como en vivo.

import { C2S } from '../../shared/protocol.js';
import { GAME_PHASE, PLAYER_INPUT_BUTTONS as B } from '../../shared/config.js';
import { hasLineOfSight } from '../../shared/physics/raycast.js';
import { noteBots } from './botScripts.mjs';
import { eyesOf, fight, flat, foeOf, handleThings, useAt, walkTo } from './resurgenceScripts.mjs';
import { peopleOf } from './royaleScripts.mjs';
import { hunt } from './teamScripts.mjs';

const JOIN = 'op:join';
const REMOVE = 'op:remove';
const AWAY = 'op:away';
const RESUME = 'op:resume';
const IDS = Object.freeze(['h1', 'h2', 'h3', 'h4']);

/** Cinco minutos y sin bots: cada guion cambia lo suyo. */
const CONFIG = Object.freeze({ players: 4, durationSec: 300, fillBots: false, botDifficulty: 'normal' });

/**
 * Entran las personas, h1 configura y empieza una Carrera de armas en el mapa del guion, y cada una avisa que ya lo armó;
 * la última tarda dos segundos más, y mientras tanto el reloj no corre.
 * @param {import('./scriptedMatch.mjs').ScriptContext} ctx
 * @param {object} [config] cambios a la configuración del modo
 * @param {readonly string[]} [ids]
 */
export function* startGunGame({ mapId, send }, config = {}, ids = IDS) {
  for (const id of ids) send(JOIN, id, { name: id });
  yield;
  send(C2S.SET_GUN_GAME_CONFIG, ids[0], { config: { ...CONFIG, ...config, mapId } });
  yield;
  send(C2S.START_GAME, ids[0], { gunGame: true });
  yield;
  for (const id of ids) send(C2S.MAP_LOADING, id);
  yield;
  for (const id of ids.slice(0, -1)) send(C2S.MAP_READY, id);
  for (let i = 0; i < 40; i++) yield;
  send(C2S.MAP_READY, ids.at(-1));
}

/** Persigue a `foe` con el arma de su nivel; con el machete, hasta tenerlo enfrente. */
function chase(ctx, who, foe) {
  const { p } = who;
  if (p.equipped !== 'fists') return hunt(ctx, who, foe);
  if (flat(p, foe) > 1.3 || Math.abs(p.y - foe.y) > 1) return walkTo(who, foe);
  return useAt(ctx, who, { x: foe.x, y: foe.y + 1.1, z: foe.z });
}

/** Lo que la partida tiene de propio, para que la prueba compruebe que pasó. */
function noteLevels({ room }, seen) {
  const tm = room.teamMatch;
  if (!tm) return;
  for (const [id, level] of tm.levels) {
    seen.top = Math.max(seen.top ?? 0, level);
    const p = room.players.get(id);
    if (level === tm.order.length - 1 && p?.alive) seen.last = true;
    if (level > 0 && p && !p.alive) seen.climbedDead = true;
  }
}

/**
 * `carreraCompleta`: h1 sube hasta el machete y gana con él; las demás pelean a ratos. Entre tanto, h5 entra a mirar, h2 se
 * cae y vuelve, y h3 abandona. De vuelta en la sala, otra partida en el otro escenario, con bots.
 * @param {Record<string, any>} seen
 * @param {object} [config] cambios a la configuración
 * @param {number} [seed]
 */
export const carreraCompleta = (seen = {}, config = {}, seed = 61) =>
  function* (ctx) {
    const { room, send, mapId } = ctx;
    yield* startGunGame(ctx, config);
    const people = peopleOf(ctx, IDS, seed);
    const [h1] = people;
    for (let tick = 0; room.phase === GAME_PHASE.PLAYING; tick++) {
      noteLevels(ctx, seen);
      if (tick === 300) send(JOIN, 'h5', { name: 'h5' });
      if (tick === 500) send(AWAY, 'h2');
      if (tick === 560) send(RESUME, 'h2', {});
      if (tick === 900) send(C2S.PLAYER_FORFEIT, 'h3');
      for (const who of people) {
        if (!who.p.alive || who.p.spectating || who.p.away || who.p.leftMatch) continue;
        const foe = foeOf(ctx, who.p);
        if (who !== h1) {
          handleThings(ctx, who);
          if (who.rng() < 0.7) walkTo(who, h1.p, B.SPRINT);
          else fight(ctx, who, seen, 0.1);
        } else if (foe) chase(ctx, who, foe);
        // Subir de nivel corta la cura; soltar el arma no se puede
        if (who === h1 && who.p.hp < 60 && who.p.bandages > 0 && who.rng() < 0.05) send(C2S.PLAYER_HEAL, 'h1', { itemType: 'bandage' });
      }
      yield;
    }
    seen.phase = room.phase;
    seen.result = [room.lastGameOver.winnerId, room.lastGameOver.teams.reason];
    send(C2S.RESET_LOBBY, room.hostId);
    yield;
    const other = mapId === 'carguero' ? 'pueblo_atomico' : 'carguero';
    send(C2S.SET_GUN_GAME_CONFIG, room.hostId, { config: { ...CONFIG, players: 8, fillBots: true, mapId: other } });
    yield;
    send(C2S.START_GAME, room.hostId, { gunGame: true });
    yield;
    seen.second = { mapId: room.mapId, people: room.players.size };
    for (;;) {
      noteBots(room, seen);
      yield;
    }
  };

/**
 * `carreraConBots`: dos personas y bots hasta completar, a balazos hasta que se acabe el tiempo.
 * @param {Record<string, any>} seen
 */
export const carreraConBots = (seen = {}, config = {}, seed = 62) =>
  function* (ctx) {
    const { room } = ctx;
    const ids = ['h1', 'h2'];
    yield* startGunGame(ctx, { players: 8, fillBots: true, ...config }, ids);
    const people = peopleOf(ctx, ids, seed);
    while (room.phase === GAME_PHASE.PLAYING) {
      noteBots(room, seen);
      noteLevels(ctx, seen);
      for (const who of people) {
        if (!who.p.alive || who.p.spectating) continue;
        handleThings(ctx, who);
        fight(ctx, who, seen, 0.3);
      }
      yield;
    }
    seen.phase = room.phase;
  };

/**
 * `carreraHastaElMachete`: h1 llega al último nivel contra dos personas que solo van hacia él, y hace la baja que gana en el peor momento:
 * en el mismo tick en que se acaba el tiempo (`campana`) o saliendo de la sala antes de que se anuncie (`se va`).
 * @param {Record<string, any>} seen
 * @param {'campana'|'se va'} como
 */
export const carreraHastaElMachete = (seen = {}, como = 'campana', seed = 63) =>
  function* (ctx) {
    const { room, send } = ctx;
    const ids = ['h1', 'h2', 'h3'];
    yield* startGunGame(ctx, {}, ids);
    const [h1, ...rivals] = peopleOf(ctx, ids, seed);
    const tm = room.teamMatch;
    while (room.phase === GAME_PHASE.PLAYING) {
      noteLevels(ctx, seen);
      const foe = h1.p.alive && foeOf(ctx, h1.p);
      const left = tm.roundEndsAt - room.now();
      // Con el machete y el rival casi caído, espera a la campana junto a él
      const waits = como === 'campana' && h1.p.equipped === 'fists' && foe && foe.hp <= 30 && left > 50;
      if (waits) h1.client.steps(3, {});
      else if (foe) chase(ctx, h1, foe);
      if (!waits && h1.p.alive) for (const who of rivals) if (who.p.alive) walkTo(who, h1.p);
      if (tm.winnerId && como === 'se va') send(REMOVE, 'h1');
      if (tm.winnerId) seen.left = left;
      yield;
    }
    seen.reason = room.lastGameOver.teams.reason;
  };

/**
 * `balaHuerfana`: h1 deja a un rival a un tiro de caer, le dispara de lejos y sale de la sala con la bala en el aire. La
 * baja no es de nadie. Sirve para el Resurgimiento y para la Carrera de armas.
 * @param {Record<string, any>} seen
 * @param {(ctx: import('./scriptedMatch.mjs').ScriptContext) => Generator} start cómo empieza la partida
 */
export const balaHuerfana = (seen = {}, start = (ctx) => startGunGame(ctx), seed = 64) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* start(ctx);
    const [h1, ...rivals] = peopleOf(ctx, [...room.players.keys()], seed);
    for (;;) {
      const foe = h1.p?.alive && foeOf(ctx, h1.p);
      if (foe) {
        const far = flat(h1.p, foe);
        const sees = hasLineOfSight(room.map, eyesOf(h1.p), eyesOf(foe), 0.12);
        // Van uno hacia el otro hasta verse de lejos; de cerca, h1 busca otro sitio
        const rival = rivals.find((who) => who.id === foe.id);
        if (!sees || far < 45 || far > 90) {
          walkTo(h1, far < 45 ? { x: 2 * h1.p.x - foe.x, z: 2 * h1.p.z - foe.z } : foe);
          if (far > 45) walkTo(rival, h1.p);
        }
        else {
          useAt(ctx, h1, { x: foe.x, y: foe.y + 1.2, z: foe.z });
          if (foe.hp <= 30 && room.bulletPool?.count > 0) {
            seen.victim = foe.id;
            send(REMOVE, 'h1');
          }
        }
      }
      yield;
      if (seen.victim) seen.fell ||= !room.players.get(seen.victim).alive;
    }
  };

/** `carreraSinRivales`: una sola persona sin pedir bots: entra uno. Al rato ella se va y la partida termina. */
export const carreraSinRivales = (seen = {}, config = {}) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startGunGame(ctx, config, ['h1']);
    seen.rivals = room.players.size - 1;
    for (let i = 0; i < 400; i++) yield;
    send(REMOVE, 'h1');
    yield;
    yield;
    seen.phase = room.phase;
  };
