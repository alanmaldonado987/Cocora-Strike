// test/helpers/resurgenceScripts.mjs
// Guiones de partidas de Resurgimiento sin bots para comparar la sala de Rust con la de Node (test/salaRust.test.js).
// Se graban con recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier, como en vivo.

import { C2S } from '../../shared/protocol.js';
import { together } from './scriptedMatch.mjs';
import { EXPLOSIVES, GAME_PHASE, LOOT_TYPES, PLAYER_INPUT_BUTTONS as B, WEAPONS } from '../../shared/config.js';
import { hasLineOfSight, raycastVoxels } from '../../shared/physics/raycast.js';
import { createRNG } from '../../shared/math.js';
import { EMOTES } from '../../shared/emotes.js';
import { TEST_FIELD_COMMANDS } from '../../shared/testField.js';
import { sanitizers } from '../../server/validation.js';

const JOIN = 'op:join';
const AWAY = 'op:away';
const RESUME = 'op:resume';
const REMOVE = 'op:remove';

/** Las cuatro personas de todos los guiones, y su bando. */
export const PEOPLE = Object.freeze({ h1: 'A', h2: 'A', h3: 'B', h4: 'B' });
const IDS = Object.keys(PEOPLE);

/**
 * Entran las cuatro, eligen bando, h1 configura y empieza, y cada una avisa que ya armó el mapa.
 * @param {import('./scriptedMatch.mjs').ScriptContext} ctx
 * @param {object} [config] cambios a la configuración de Resurgimiento
 */
export function* startResurgence({ mapId, send }, config = {}) {
  for (const id of IDS) send(JOIN, id, { name: id });
  yield;
  for (const id of IDS) send(C2S.SET_TEAM, id, { team: PEOPLE[id] });
  send(C2S.SET_RESURGENCE_CONFIG, IDS[0], { config: { teamSize: 2, durationSec: 300, weapons: 'assault_rifle', fillBots: false, ...config, mapId } });
  yield;
  send(C2S.START_GAME, IDS[0], { resurgence: true });
  yield;
  for (const id of IDS) send(C2S.MAP_READY, id);
}

/** `quietos`: empieza la partida y nadie se mueve. */
export const quietos = (config) =>
  function* (ctx) {
    yield* startResurgence(ctx, config);
  };

/**
 * `vestibulo`: todo lo que se elige y se ve en la sala de espera, el anfitrión que pierde la red, gente que entra con la
 * partida empezada (y mientras se arma el mapa) y quien sale de ella y baila esperando.
 * @param {Record<string, any>} seen
 */
export const vestibulo = (seen = {}) =>
  function* (ctx) {
    const { room, send, mapId } = ctx;
    const wait = function* (n) {
      for (let i = 0; i < n; i++) yield;
    };
    const lobby = [
      () => send(JOIN, 'h1', { name: 'h1' }),
      () => send(C2S.CONFIGURE_BOTS, 'h1', { botCount: 3, botDifficulty: 'hard', aircraftType: 'ch47', cloudiness: 'cloudy', timeOfDay: 'night' }),
      () => send(JOIN, 'h2', { name: 'h2' }),
      () => send(JOIN, 'h2', { name: ' otra ' }),
      () => send(C2S.LOBBY_CHAT, 'h2', { text: 'buenas' }),
      () => send(JOIN, 'h3', { name: '' }),
      () => send(C2S.SET_LOADOUT, 'h1', { character: 'novia', parachute: 'parachute_tactical', level: 12 }),
      () => send(C2S.SET_LOADOUT, 'h2', { character: 'no-existe', parachute: 'parachute_airdrop' }),
      () => send(C2S.SET_WEAPON_SKINS, 'h3', { skins: { pistol: 'glb:beretta' } }),
      () => send(C2S.SET_TEAM_CONFIG, 'h1', { config: { preset: 'custom', teamSize: 2, roundsToWin: 5, revive: false, weapons: 'all', zone: 'closing', stormDelaySec: 60, wildlife: true } }),
      () => send(C2S.SET_GUN_GAME_CONFIG, 'h1', { config: { players: 12, durationSec: 900, fillBots: false, botDifficulty: 'easy', mapId: 'carguero' } }),
      () => send(C2S.SET_GUN_GAME_CONFIG, 'h2', { config: { players: 4 } }), // no es el anfitrión
      ...['malecon_rio', 'pueblo_atomico', 'carguero', 'cocora'].map((id) => () => send(C2S.CONFIGURE_BOTS, 'h1', { mapId: id })),
      () => send(C2S.PLAYER_EMOTE, 'h2', { id: 'raya' }),
      () => send(C2S.PLAYER_EMOTE, 'h3', { id: 'salsa' }),
      () => send(C2S.PLAYER_EMOTE, 'h3', { id: null }),
      () => send(C2S.PLAYER_EMOTE, 'h3', { id: null }), // ya no bailaba
      () => send(AWAY, 'h1'),
      () => send(AWAY, 'h3'),
      () => send(RESUME, 'h1', {}),
      () => send(RESUME, 'h3', {}),
      () => send(AWAY, 'h1'),
      () => send(C2S.TRANSFER_HOST, 'h2', { targetId: 'h3' }),
      () => send(RESUME, 'h1', {}),
      () => send(C2S.TRANSFER_HOST, 'h3', { targetId: 'h1' }),
      () => send(C2S.SET_TIME_OF_DAY, 'h1', { timeOfDay: 'day' }),
      () => send(C2S.ADD_BOT, 'h1'),
      () => send(C2S.CLEAR_BOTS, 'h1'),
      () => send(C2S.SET_TEAM, 'h2', { team: 'B' }),
      () => send(C2S.MOVE_TEAM, 'h1', { targetId: 'h3', team: 'A' }),
      () => send(C2S.SET_RESURGENCE_CONFIG, 'h1', { config: { teamSize: 2, durationSec: 300, weapons: 'all', fillBots: true, mapId } })
    ];
    for (const step of lobby) {
      step();
      yield;
    }
    for (let i = 0; room.players.get('h2').emote; i++) {
      if (i === WAIT_TICKS) throw new Error('guion: el baile de h2 no se acabó');
      yield;
    }
    send(C2S.PLAYER_EMOTE, 'h1', { id: 'vallenato' });
    yield;
    send(C2S.START_GAME, 'h1', { resurgence: true, cloudiness: 'partly', timeOfDay: 'night' });
    for (const id of ['h1', 'h2', 'h3']) send(C2S.MAP_LOADING, id);
    yield* wait(8);
    send(JOIN, 'h4', { name: 'h4' }); // mientras las demás arman el mapa
    send(C2S.WORLD_RESYNC, 'h2');
    yield* wait(8);
    for (const id of ['h1', 'h2', 'h3']) send(C2S.MAP_READY, id);
    yield* wait(30);
    send(C2S.SET_LOADOUT, 'h2', { character: 'garra', parachute: 'auto', level: 3 });
    send(C2S.SET_WEAPON_SKINS, 'h1', { skins: { smg: 'glb:p90' } });
    send(C2S.SET_TIME_OF_DAY, 'h1', { timeOfDay: 'day' });
    send(C2S.SET_GUN_GAME_CONFIG, 'h1', { config: { players: 6 } }); // jugando no se cambia
    yield* wait(20);
    for (const id of ['h1', 'h3']) send(C2S.WORLD_RESYNC, id); // dos a la vez
    yield;
    send(C2S.PLAYER_FORFEIT, 'h3');
    yield;
    send(C2S.PLAYER_EMOTE, 'h3', { id: 'raya' }); // baila en la sala con la partida en curso
    yield* wait(3);
    send(AWAY, 'h2');
    yield* wait(3);
    send(RESUME, 'h2', {});
    send(RESUME, 'h3', {}); // vuelve sin estar jugando
    yield* wait(130);
    seen.danced = room.players.get('h3').emote === '';
    send(REMOVE, 'h4');
    send(C2S.PLAYER_FORFEIT, 'h1');
    yield* wait(5);
    send(C2S.PLAYER_FORFEIT, 'h2');
    yield* wait(3);
    seen.phase = room.phase;
    send(C2S.LOBBY_CHAT, 'h1', { text: 'otra' });
    for (;;) yield;
  };

/** A cuánto (m) del subfusil suelta todo quien lo va a recoger: en un tick no llega y en el segundo sí. */
const SECOND_TICK_REACH = [0.3, 0.55];

/**
 * `relevo`: h2 suelta el subfusil y se aparta; h1 suelta todas sus armas cuando le falta más de un tick para alcanzarlo y
 * lo recoge al pasar. Con los ticks de a tres (`burst`), nadie mira sus teclas 3 y 4 entre soltar y recoger.
 * @param {Record<string, any>} seen
 */
export const relevo = (seen = {}) =>
  function* (ctx) {
    yield* startResurgence(ctx, { weapons: 'all' });
    yield;
    const { room, send } = ctx;
    const [h1, h2] = ['h1', 'h2'].map((id) => ({ id, client: clientOf(ctx, id), p: room.players.get(id) }));
    yield* takeOut(ctx, h2, 'smg');
    send(C2S.PLAYER_DROP_WEAPON, 'h2');
    const smg = [...room.loot.values()].find((l) => l.droppedBy === 'h2');
    const reach = LOOT_TYPES.smg.pickupRadius ?? 1.7;
    for (let i = 0; ; i++) {
      if (i === WAIT_TICKS) throw new Error(`guion: h1 no llegó al subfusil: quedó a ${flat(h1.p, smg)} m`);
      const missing = flat(h1.p, smg) - reach;
      const yaw = Math.atan2(smg.x - h1.p.x, smg.z - h1.p.z);
      const step = { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw };
      if (missing > SECOND_TICK_REACH[0] && missing < SECOND_TICK_REACH[1]) {
        while (h1.p.equipped !== 'fists') send(C2S.PLAYER_DROP_WEAPON, 'h1');
        h1.client.steps(9, step);
        yield;
        seen.picked = h1.p.weapons.smg.unlocked;
        return;
      }
      h1.client.steps(missing > 2 ? 9 : 1, missing > 0 ? step : { ...step, moveX: -step.moveX, moveZ: -step.moveZ });
      yield;
    }
  };

/** Un elemento de `list` al azar. */
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

/**
 * El cliente de cada persona, para mandar los pasos con saltos y ráfagas como en una red mala (`move` de
 * scriptedMatch.mjs manda siempre los tres de un tick).
 */
export function clientOf({ send }, id) {
  let seq = 0;
  return {
    get seq() {
      return seq;
    },
    steps(count, { moveX = 0, moveZ = 0, yaw = 0, pitch = 0, buttons = 0 }) {
      const steps = Array.from({ length: count }, () => ({ seq: ++seq, moveX, moveZ, yaw, pitch, buttons }));
      send(C2S.PLAYER_INPUT, id, { yaw, pitch, steps });
    }
  };
}

export const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Ticks que se espera como mucho a llegar a un sitio o a caer. */
const WAIT_TICKS = 300;

/** Va hasta (x, z) y salta cuando algo le cierra el paso, para treparlo; falla si no llega. */
export function* climbTo(client, p, x, z) {
  let last = { x: NaN, z: NaN };
  for (let i = 0; flat(p, { x, z }) > 0.5 || !p.onGround; i++) {
    if (i === WAIT_TICKS) throw new Error(`guion: ${p.id} no llegó a ${x}, ${z}: quedó en ${p.x}, ${p.y}, ${p.z}`);
    const yaw = Math.atan2(x - p.x, z - p.z);
    const stuck = i % 3 === 0 && p.onGround && flat(p, last) < 0.05;
    last = { x: p.x, z: p.z };
    if (flat(p, { x, z }) <= 0.5) client.steps(3, { yaw });
    else client.steps(3, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, buttons: stuck ? B.JUMP : 0 });
    yield;
  }
}

/** Carguero: de la base de Amarillo a una pila de uno, a la de dos y a la de tres de al lado. */
const STACK_ROUTE = [[8.4, -38], [8.4, -33.1], [10.9, -33.1], [10.9, -27]];

/** Sube a lo alto de una pila de tres y se tira a la cubierta; `inAir` se llama una vez, ya en el aire. */
function* stackDive(client, p, inAir = () => {}) {
  for (const [x, z] of STACK_ROUTE) yield* climbTo(client, p, x, z);
  const step = { moveX: 1, yaw: Math.PI / 2, buttons: B.SPRINT };
  const top = p.y;
  let falling = false;
  for (let i = 0; p.alive && !(falling && p.onGround); i++) {
    if (i === WAIT_TICKS) throw new Error(`guion: ${p.id} no cayó de la pila`);
    client.steps(3, step);
    if (!falling && p.y < top - 0.3) {
      falling = true;
      inAir();
    }
    yield;
  }
}

/** Lo que `paseo` hace con los pies: cada combinación dura unos ticks. */
const GAITS = [0, B.SPRINT, B.SPRINT | B.JUMP, B.SPRINT | B.SLIDE, B.CROUCH, B.PRONE, B.ADS, B.COVER, B.JUMP];

/** Anota en `seen` lo que de verdad pasó, para que la prueba compruebe que el guion lo hizo. */
function noteMoves(p, seen) {
  for (const k of ['isProne', 'isSliding', 'isVaulting', 'isCrouching']) if (p[k]) seen[k] = true;
  if (p.coverMode > 0) seen.cover = true;
  if (!p.onGround) seen.air = true;
  if (p.emote) seen.emote = true;
  if ((p.stepBank ?? 0) > 0) seen.stepBank = true;
}

/**
 * `paseo`: las cuatro andan sin rumbo, con todas las posturas, saltos, gestos, ráfagas de pasos atrasados, pausas y
 * cortes de red. h1 y h2 se buscan de a ratos para empujarse. En el Carguero, h1 y h2 empiezan tirándose de una pila de
 * tres: una cae y se golpea y la otra abre el paracaídas.
 * @param {Record<string, any>} seen
 */
export const paseo = (seen = {}, seed = 3) =>
  function* (ctx) {
    yield* startResurgence(ctx);
    const rng = createRNG(seed);
    const people = IDS.map((id) => ({ id, client: clientOf(ctx, id), p: ctx.room.players.get(id), gait: 0, yaw: 0, lag: 0, away: 0, first: null }));
    if (ctx.mapId === 'carguero') {
      people[0].first = stackDive(people[0].client, people[0].p);
      people[1].first = (function* () {
        while (people[0].first) yield; // arriba no caben las dos: se empujan
        yield* stackDive(people[1].client, people[1].p, () => ctx.send(C2S.PLAYER_JUMP, 'h2'));
      })();
    }
    for (;;) {
      for (const who of people) {
        const { id, client, p } = who;
        noteMoves(p, seen);
        if (who.first && !who.first.next().done) continue;
        who.first = null;
        if (who.away > 0) {
          who.away--;
          if (who.away === 0) ctx.send(RESUME, id, {});
          continue;
        }
        if (rng() < 0.08) {
          who.gait = pick(rng, GAITS);
          who.yaw = rng() * 2 * Math.PI;
          const mate = people[(people.indexOf(who) + 1) % 2].p;
          if (rng() < 0.5) who.yaw = Math.atan2(mate.x - p.x, mate.z - p.z);
        }
        if (rng() < 0.012) ctx.send(C2S.PLAYER_EMOTE, id, { id: pick(rng, EMOTES).id, ...(rng() < 0.7 ? { seq: client.seq + 3 } : {}) });
        if (rng() < 0.003) ctx.send(C2S.PLAYER_EMOTE, id, { id: null });
        if (rng() < 0.01) ctx.send(C2S.PLAYER_JUMP, id);
        if (rng() < 0.004 || (!p.onGround && rng() < 0.02)) {
          ctx.send(AWAY, id);
          who.away = 1 + Math.floor(rng() * 50);
          continue;
        }
        // Sin mandar nada unos ticks y luego todo junto
        if (who.lag === 0 && rng() < 0.01) who.lag = 1 + Math.floor(rng() * 60);
        if (who.lag > 0 && --who.lag > 0) continue;
        const bursts = rng() < 0.02 ? 1 + Math.floor(rng() * 7) : 1;
        const still = rng() < 0.05;
        // Deslizarse y cubrirse salen al pulsar la tecla, no al tenerla hundida
        const taps = who.gait & (B.SLIDE | B.COVER) && rng() < 0.6 ? who.gait & ~(B.SLIDE | B.COVER) : who.gait;
        for (let i = 0; i < bursts; i++) {
          client.steps(bursts > 1 ? 12 : 3, still ? { yaw: who.yaw } : { moveX: Math.sin(who.yaw), moveZ: Math.cos(who.yaw), yaw: who.yaw, pitch: rng() - 0.5, buttons: taps });
        }
      }
      yield;
    }
  };

/** El elemento de `list` más cercano a `p` en el mismo piso, o null. */
function nearest(p, list) {
  let best = null;
  for (const it of list) if (Math.abs(it.y - p.y) < 1.5 && (!best || flat(p, it) < flat(p, best))) best = it;
  return best;
}

/**
 * Un paso hacia `goal`, corriendo; salta si algo le cierra el paso y, si sigue trancado, da un rodeo.
 * @param {{ client: ReturnType<typeof clientOf>, p: any, rng: () => number, last?: any, stuck?: number, detour?: number, yaw?: number }} who
 */
export function walkTo(who, goal, buttons = B.SPRINT) {
  const { client, p, rng } = who;
  who.stuck = flat(p, who.last ?? { x: NaN, z: NaN }) < 0.05 ? (who.stuck ?? 0) + 1 : 0;
  who.last = { x: p.x, z: p.z };
  if (who.stuck > 12) {
    who.detour = 10 + Math.floor(rng() * 25);
    who.yaw = rng() * 2 * Math.PI;
    who.stuck = 0;
  }
  if ((who.detour ?? 0) > 0) who.detour--;
  else who.yaw = Math.atan2(goal.x - p.x, goal.z - p.z);
  const jump = who.stuck % 4 === 3 ? B.JUMP : 0;
  client.steps(3, { moveX: Math.sin(who.yaw), moveZ: Math.cos(who.yaw), yaw: who.yaw, buttons: buttons | jump });
}

/** Lo que cada persona hace con las manos en `saqueo` y en las partidas al azar: cada cosa, con su probabilidad por tick. */
export function handleThings(ctx, who) {
  const { send, room } = ctx;
  const { id, p, rng } = who;
  const near = [...room.loot.values()].filter((l) => flat(l, p) < 3.8);
  if (near.length && rng() < 0.15) {
    const it = pick(rng, near);
    if (it.type === 'crate') send(C2S.CRATE_TAKE, id, { lootId: it.id, index: rng() < 0.4 ? 'all' : Math.floor(rng() * 6) });
    if (it.type !== 'crate' || rng() < 0.1) send(C2S.PLAYER_PICKUP, id, { lootId: it.id });
  }
  const guns = Object.keys(p.weapons).filter((w) => p.weapons[w].unlocked && (who.canUse?.(w) ?? true));
  if (rng() < 0.03 || !guns.includes(p.equipped)) send(C2S.PLAYER_SWITCH_WEAPON, id, { weapon: pick(rng, guns) });
  if (rng() < 0.01) send(C2S.PLAYER_DROP_WEAPON, id);
  if (rng() < 0.02) send(C2S.PLAYER_RELOAD, id);
  if (rng() < (p.hp < p.maxHp ? 0.05 : 0.002)) send(C2S.PLAYER_HEAL, id, { itemType: pick(rng, ['bandage', 'medkit']) });
  if (p.healingUntil > 0 && rng() < 0.008) send(C2S.PLAYER_CANCEL_HEAL, id);
  const door = nearest(p, ctx.room.map.doors ?? []);
  if (door && flat(door, p) < 3 && rng() < 0.04) send(C2S.PLAYER_INTERACT_DOOR, id, { doorId: door.id });
  const win = nearest(p, (ctx.room.map.windows ?? []).filter((w) => !w.broken));
  if (win && flat(win, p) < 4 && rng() < 0.05) send(C2S.PLAYER_BREAK_WINDOW, id, { windowId: win.id });
  if (rng() < 0.01) send(C2S.PLAYER_PING, id, { kind: pick(rng, ['go', 'enemy', 'clear']), x: p.x + 5.123456, y: p.y, z: p.z - 3.987654 });
}

/** A dónde va cada quien en `saqueo`: al botín sin abrir más cercano; de a ratos, a una puerta o a una ventana. */
export function lootGoal(ctx, who) {
  const { p, rng } = who;
  if (who.goal && --who.patience > 0 && flat(p, who.goal) > 0.7) return who.goal;
  who.patience = 100;
  const r = rng();
  const places = r < 0.15 ? ctx.room.map.doors : r < 0.25 ? ctx.room.map.windows : null;
  const loot = [...ctx.room.loot.values()].filter((l) => !l.opened && !(who.skip ??= new Set()).has(l.id));
  who.goal = (places && nearest(p, places)) ?? nearest(p, loot) ?? { x: p.x + rng() * 20 - 10, z: p.z + rng() * 20 - 10 };
  who.skip?.add(who.goal.id); // si no lo alcanza, no se queda ahí
  return who.goal;
}

/**
 * `saqueo`: recorren el mapa abriendo regalos, recogiendo, soltando, cambiando de arma, abriendo puertas, rompiendo
 * vidrios y curándose. h4 abandona a mitad de camino. Las cajas y las recargas las cubre `duelo`: piden bajas y tiros.
 * @param {Record<string, any>} seen
 * @param {string} weapons con `all` hay armas en los regalos; con una sola, las manos quedan vacías al soltarla
 */
export const saqueo = (seen = {}, seed = 11, weapons = 'all') =>
  function* (ctx) {
    yield* startResurgence(ctx, { weapons });
    const rng = createRNG(seed);
    const people = IDS.map((id) => ({ id, client: clientOf(ctx, id), p: ctx.room.players.get(id), rng, first: null }));
    if (ctx.mapId === 'carguero') people[0].first = stackDive(people[0].client, people[0].p);
    for (let tick = 0; ; tick++) {
      for (const who of people) {
        if (!who.p.alive) continue;
        if (who.first && !who.first.next().done) continue;
        who.first = null;
        handleThings(ctx, who);
        if (who.p.healingUntil > 0) who.client.steps(3, {}); // correr corta la cura
        else walkTo(who, lootGoal(ctx, who));
        if (who.p.equipped === 'fists') seen.emptyHands = true;
      }
      if (tick === 1000) ctx.send(C2S.PLAYER_FORFEIT, 'h4');
      yield;
    }
  };

/** Armas que lanzan algo que explota: las usa `estallidos`. */
export const isExplosive = (w) => Boolean(WEAPONS[w].projectile || WEAPONS[w].throwable);

export const eyesOf = (p) => ({ x: p.x, y: p.y + (p.isProne ? 0.42 : p.isCrouching ? 1.02 : 1.64), z: p.z });

/** El enemigo vivo más cercano, o null. Sin bandos (Battle Royale), cualquiera. */
export function foeOf(ctx, p) {
  let best = null;
  for (const o of ctx.room.players.values()) if (o.alive && !o.spectating && o !== p && (!p.team || o.team !== p.team) && (!best || flat(p, o) < flat(p, best))) best = o;
  return best;
}

/** El escudo más cercano, suelto o en un regalo cerrado: hay tres por mapa. */
const shieldOf = (ctx, p) =>
  nearest(p, [...ctx.room.loot.values()].filter((l) => l.type === 'shield' || (!l.opened && l.contents?.some((c) => c.type === 'shield'))));

/** A dónde apunta: a cualquier altura del enemigo si lo ve; si no, a una puerta o a un vidrio de por medio, o al frente. */
function aimOf(ctx, who, foe, sees) {
  const { p, rng } = who;
  if (sees || (foe && flat(p, foe) < 25 && rng() < 0.3)) return { x: foe.x + (rng() - 0.5) * 0.5, y: foe.y + rng() * 1.8, z: foe.z + (rng() - 0.5) * 0.5 };
  const { doors, windows } = ctx.room.map;
  const it = nearest(p, rng() < 0.5 ? doors ?? [] : windows ?? []);
  if (it && flat(it, p) < 15) return { x: it.x, y: it.y + it.height * rng(), z: it.z };
  return { x: p.x + Math.sin(who.yaw ?? 0) * 20, y: p.y + rng() * 4, z: p.z + Math.cos(who.yaw ?? 0) * 20 };
}

/** Un tiro como lo manda el cliente: a veces con el origen corrido o lejos, y con lo que tarde en llegar su vista. */
function shootAt(ctx, who, aim, seen) {
  const { id, p, rng } = who;
  const eye = eyesOf(p);
  const off = rng() < 0.05 ? 3 : 0.2;
  const origin = { x: eye.x + (rng() - 0.5) * off, y: eye.y + (rng() - 0.5) * off, z: eye.z + (rng() - 0.5) * off };
  const back = rng() < 0.02 ? -1 : 1; // un cliente viejo podía apuntar hacia atrás
  const dir = { x: (aim.x - origin.x) * back, y: aim.y - origin.y, z: (aim.z - origin.z) * back };
  const shot = { origin, dir, sup: rng() < 0.5, alt: rng() < 0.3, ads: rng() < 0.5, cookMs: rng() < 0.3 ? rng() * 4000 : 0 };
  if (rng() < 0.9) shot.viewTime = ctx.room.now() - rng() * 420;
  ctx.send(C2S.PLAYER_SHOOT, id, shot);
  if (p.lastShotAt === ctx.room.now()) (seen.guns ??= new Set()).add(p.equipped);
  if (p.reloadingUntil > ctx.room.now() && p.reloadKind) (seen.reloads ??= new Set()).add(p.reloadKind);
}

/** Lo que hace en un tick quien pelea: buscar al enemigo, tenerlo a tiro y dispararle desde cualquier postura. */
export function fight(ctx, who, seen, rate = 0.5) {
  const { client, p, rng } = who;
  const foe = foeOf(ctx, p);
  const sees = foe && flat(p, foe) < 60 && hasLineOfSight(ctx.room.map, eyesOf(p), eyesOf(foe), 0.12);
  const aim = aimOf(ctx, who, foe, sees);
  if (rng() < rate && (who.canUse?.(p.equipped) ?? true)) shootAt(ctx, who, aim, seen);
  if (rng() < 0.05) who.gait = pick(rng, [0, 0, B.SPRINT, B.CROUCH, B.ADS, B.COVER, B.PRONE, B.JUMP]);
  if (p.healingUntil > 0) return client.steps(3, {});
  const gear = who.wantsShield && !p.shield ? shieldOf(ctx, p) : null;
  if (gear) return walkTo(who, gear);
  // La ametralladora emplazada pide quedarse quieto; el machete, acercarse
  if (p.equipped === 'hmg_m2') return client.steps(3, { yaw: Math.atan2(aim.x - p.x, aim.z - p.z), buttons: B.ADS });
  if (!foe || !sees || (p.equipped === 'fists' && flat(p, foe) > 1.2)) return walkTo(who, foe ?? lootGoal(ctx, who));
  const yaw = Math.atan2(aim.x - p.x, aim.z - p.z);
  if (rng() < 0.08) who.side = rng() * 2 * Math.PI;
  const tap = who.gait & (B.PRONE | B.COVER) && rng() < 0.8 ? 0 : who.gait ?? 0;
  client.steps(3, { moveX: Math.sin(who.side ?? 0), moveZ: Math.cos(who.side ?? 0), yaw, pitch: (rng() - 0.5) * 0.6, buttons: tap });
}

/**
 * `duelo`: las cuatro se buscan y se disparan con todas las armas de bala y el machete, recogen blindaje, escudo y lo
 * que dejan los caídos, y reaparecen.
 * @param {Record<string, any>} seen
 */
export const duelo = (seen = {}, seed = 21, weapons = 'all') =>
  function* (ctx) {
    yield* startResurgence(ctx, { weapons });
    const rng = createRNG(seed);
    const people = IDS.map((id) => ({ id, client: clientOf(ctx, id), p: ctx.room.players.get(id), rng, wantsShield: id === 'h1' || id === 'h3', canUse: (w) => !isExplosive(w) }));
    for (;;) {
      for (const who of people) {
        if (!who.p.alive) continue;
        handleThings(ctx, who);
        fight(ctx, who, seen);
      }
      yield;
    }
  };

/**
 * `escopetazo`: las dos de la escuadra B van juntas y las de la A les tiran con escopeta: un solo tiro
 * les da a las dos, y sus daños se aplican en orden.
 */
export const escopetazo = (seen = {}, seed = 31) =>
  function* (ctx) {
    yield* startResurgence(ctx, { weapons: 'drum_shotgun' });
    const rng = createRNG(seed);
    const people = IDS.map((id) => ({ id, client: clientOf(ctx, id), p: ctx.room.players.get(id), rng }));
    const [still, near] = people.filter((w) => w.p.team !== people[0].p.team);
    const shooters = people.filter((w) => w.p.team === people[0].p.team);
    for (;;) {
      const foe = foeOf(ctx, still.p);
      // En el Carguero los contenedores no dejan ver de una base a la otra: se acercan todas
      if (still.p.alive && foe && !hasLineOfSight(ctx.room.map, eyesOf(still.p), eyesOf(foe), 0.12)) walkTo(still, foe);
      else if (still.p.alive) still.client.steps(3, {});
      if (near.p.alive) walkTo(near, still.p);
      const mid = { x: (still.p.x + near.p.x) / 2, y: still.p.y + 1.1, z: (still.p.z + near.p.z) / 2 };
      for (const who of shooters) {
        if (!who.p.alive) continue;
        const eye = eyesOf(who.p);
        if (flat(who.p, mid) > 9 || !hasLineOfSight(ctx.room.map, eye, mid, 0.12)) walkTo(who, mid);
        else {
          who.client.steps(3, { yaw: Math.atan2(mid.x - who.p.x, mid.z - who.p.z) });
          ctx.send(C2S.PLAYER_SHOOT, who.id, { origin: eye, dir: { x: mid.x - eye.x, y: mid.y - eye.y, z: mid.z - eye.z }, viewTime: ctx.room.now() });
          if (still.p.alive && near.p.alive && still.p.hp < 100 && near.p.hp < 100) seen.both = true;
        }
      }
      yield;
    }
  };

const THROWABLE_TYPES = Object.keys(EXPLOSIVES).filter((t) => EXPLOSIVES[t].maxCarry);
const C4 = THROWABLE_TYPES.find((t) => EXPLOSIVES[t].remote);
const CLAYMORE = THROWABLE_TYPES.find((t) => EXPLOSIVES[t].place === 'claymore');

/** Saca un arma (y elige el lanzable) y espera quieto a tenerla lista. */
export function* takeOut(ctx, { id, client, p }, weapon, throwable = null) {
  if (throwable) ctx.send(C2S.PLAYER_SELECT_THROWABLE, id, { type: throwable });
  ctx.send(C2S.PLAYER_SWITCH_WEAPON, id, { weapon });
  for (let i = 0; i < 30; i++) {
    client.steps(3, {});
    yield;
  }
  if (p.alive && p.equipped !== weapon) throw new Error(`guion: ${id} no sacó «${weapon}»`);
}

/** Dispara o lanza hacia `aim`, mirando hacia allá. */
export function useAt(ctx, { id, client, p }, aim, extra = {}) {
  const origin = eyesOf(p);
  client.steps(3, { yaw: Math.atan2(aim.x - p.x, aim.z - p.z) });
  ctx.send(C2S.PLAYER_SHOOT, id, { origin, dir: { x: aim.x - origin.x, y: aim.y - origin.y, z: aim.z - origin.z }, ...extra });
}

/** Carguero: desde dónde se le tira a la pila de STACK_ROUTE, y a qué punto de su contenedor de abajo. */
const ROCKET_SPOT = [13.3, -39];
const ROCKET_AIM = { x: 12.1, y: 22.3, z: -29 };
/** Carguero: una pila de tres con el de abajo abierto. Dónde pegarle el C4 y por dónde se entra. */
const CRUSH_AIM = { x: 4.5, y: 22.2, z: -19 };
const CRUSH_ROUTE_OUT = [[0, -40], [0, -17.5], [4.5, -17.6]];
const CRUSH_ROUTE_IN = [[0, -17.5], [0, -20.2], [2.4, -20.2], [6.5, -20.2]];

/**
 * Quien va arriba: sube a la pila, deja un arma, un C4 y una Claymore, y se queda callado (como sin red) hasta que la
 * tumban y cae con ella.
 */
function* onTheStack(ctx, who, scene) {
  const { id, client, p } = who;
  for (const [x, z] of STACK_ROUTE) yield* climbTo(client, p, x, z);
  yield* takeOut(ctx, who, 'pistol');
  ctx.send(C2S.PLAYER_DROP_WEAPON, id);
  for (const type of [C4, CLAYMORE]) {
    yield* takeOut(ctx, who, 'throwable', type);
    useAt(ctx, who, { x: p.x + 0.4, y: p.y, z: p.z + 0.4 });
    yield;
  }
  scene.ready = true;
  while (p.alive && !(scene.fell && p.onGround)) {
    if (!p.onGround) scene.fell = true;
    if (p.resyncTicks > 0) scene.seen.resync = true;
    yield;
  }
  if (!p.alive) return;
  yield* takeOut(ctx, who, 'throwable', C4);
  ctx.send(C2S.PLAYER_DETONATE, id);
}

/** Quien va abajo: tumba esa pila a cohetazos y luego se mete debajo de otra, con un C4 suyo pegado afuera. */
function* underTheStack(ctx, who, scene) {
  const { id, client, p } = who;
  yield* climbTo(client, p, ...ROCKET_SPOT);
  yield* takeOut(ctx, who, 'rocket_launcher');
  while (!scene.ready) yield;
  while (p.alive && !scene.fell) {
    if (p.weapons.rocket_launcher.mag > 0) useAt(ctx, who, ROCKET_AIM);
    // Pedirla justo cuando termina la empezaría de nuevo
    else if (p.reloadingUntil + 100 < ctx.room.now()) ctx.send(C2S.PLAYER_RELOAD, id);
    yield;
  }
  for (const [x, z] of [[8, -39], ...CRUSH_ROUTE_OUT]) yield* climbTo(client, p, x, z);
  yield* takeOut(ctx, who, 'throwable', C4);
  useAt(ctx, who, CRUSH_AIM);
  yield;
  for (const [x, z] of CRUSH_ROUTE_IN) yield* climbTo(client, p, x, z);
  scene.seen.inside = true;
  ctx.send(C2S.PLAYER_DETONATE, id);
}

/** A qué apunta quien usa explosivos: un C4, a la puerta o la pared de al lado o al piso; lo demás, al enemigo o al frente. */
function blastAim(ctx, who, foe) {
  const { p, rng } = who;
  const door = nearest(p, ctx.room.map.doors ?? []);
  if (door && flat(door, p) < 2.5 && rng() < 0.7) return { x: door.x, y: door.y + 1.2, z: door.z };
  if (rng() < 0.15) return { x: p.x + Math.sin(who.yaw ?? 0) * 0.6, y: p.y, z: p.z + Math.cos(who.yaw ?? 0) * 0.6 };
  if (foe && rng() < 0.7) return { x: foe.x, y: foe.y + rng() * 1.6, z: foe.z };
  const yaw = rng() * 2 * Math.PI;
  return { x: p.x + Math.sin(yaw) * 20, y: p.y + rng() * 12 - 2, z: p.z + Math.cos(yaw) * 20 };
}

/** El blanco del Javelin: el enemigo que ve, a veces fijándolo, o el punto donde pega la vista. */
function lockOf(ctx, { p, rng }, foe, aim) {
  const eye = eyesOf(p);
  if (foe && hasLineOfSight(ctx.room.map, eye, eyesOf(foe), 0.12)) return { target: { x: foe.x, y: foe.y + 0.9, z: foe.z }, lockId: rng() < 0.7 ? foe.id : null };
  const d = { x: aim.x - eye.x, y: aim.y - eye.y, z: aim.z - eye.z };
  const len = Math.hypot(d.x, d.y, d.z);
  const hit = raycastVoxels(ctx.room.map, eye, { x: d.x / len, y: d.y / len, z: d.z / len }, 300);
  return hit.hit && hit.dist > 1 ? { target: hit.point } : {};
}

/** Lo que hace en un tick quien pelea con explosivos. */
export function blowUp(ctx, who, foe) {
  const { id, client, p, rng } = who;
  if (rng() < 0.03 || !isExplosive(p.equipped)) {
    const weapon = pick(rng, ['throwable', 'throwable', 'throwable', 'rocket_launcher', 'javelin'].filter((w) => p.weapons[w]?.unlocked));
    if (weapon) ctx.send(C2S.PLAYER_SWITCH_WEAPON, id, { weapon });
    ctx.send(C2S.PLAYER_SELECT_THROWABLE, id, { type: pick(rng, THROWABLE_TYPES) });
  }
  if (rng() < 0.03) ctx.send(C2S.PLAYER_DETONATE, id);
  if (rng() < 0.08) {
    const aim = blastAim(ctx, who, foe);
    const lock = p.equipped === 'javelin' ? lockOf(ctx, who, foe, aim) : {};
    useAt(ctx, who, lock.target ?? aim, { ...lock, cookMs: rng() < 0.4 ? rng() * 3600 : 0 });
    return;
  }
  const door = nearest(p, ctx.room.map.doors ?? []);
  if (door && flat(door, p) < 3 && rng() < 0.02) ctx.send(C2S.PLAYER_INTERACT_DOOR, id, { doorId: door.id });
  if (p.healingUntil > 0) client.steps(3, {});
  else walkTo(who, foe && flat(p, foe) < 40 && rng() < 0.9 ? foe : lootGoal(ctx, who), rng() < 0.05 ? B.JUMP : B.SPRINT);
}

/**
 * `estallidos`: todos los lanzables y las armas de proyectil. En el Carguero, además, h1 cae con una pila de tres y todo
 * lo que tenía encima, y h2 muere aplastada por otra.
 * @param {Record<string, any>} seen
 */
export const estallidos = (seen = {}, seed = 41) =>
  function* (ctx) {
    yield* startResurgence(ctx, { weapons: 'all' });
    const rng = createRNG(seed);
    const people = IDS.map((id) => ({ id, client: clientOf(ctx, id), p: ctx.room.players.get(id), rng, first: null }));
    if (ctx.mapId === 'carguero') {
      const scene = { seen, ready: false, fell: false };
      people[0].first = onTheStack(ctx, people[0], scene);
      people[1].first = underTheStack(ctx, people[1], scene);
    }
    for (;;) {
      const staged = people.some((who) => who.first);
      for (const who of people) {
        if (!who.p.alive) {
          who.first = null;
          continue;
        }
        if (who.first && !who.first.next().done) continue;
        who.first = null;
        // Mientras dura lo del Carguero, las de la otra escuadra no se acercan
        blowUp(ctx, who, staged ? null : foeOf(ctx, who.p));
      }
      yield;
    }
  };

/**
 * `despedida` (Carguero): h1 y h3 se ponen en las dos puntas de un pasillo lateral, a unos 90 m, y h1 dispara y se va en
 * el tick siguiente: su bala sigue en el aire y pega cuando ya no está en la sala.
 */
export const despedida = () =>
  function* (ctx) {
    yield* startResurgence(ctx);
    const [h1, h3] = ['h1', 'h3'].map((id) => ({ id, client: clientOf(ctx, id), p: ctx.room.players.get(id) }));
    yield* together(climbTo(h1.client, h1.p, 13.3, -44), climbTo(h3.client, h3.p, 13.3, 46));
    for (let i = 0; i < 20; i++) yield; // que se queden quietos
    useAt(ctx, h1, { x: h3.p.x, y: h3.p.y + 1.3, z: h3.p.z });
    yield;
    ctx.send(REMOVE, 'h1');
  };

/** Se va de la partida con una granada y un molotov suyos en el aire y un C4 pegado. */
function* leaveMidAir(ctx, who) {
  const { id, p } = who;
  const ahead = (d, y) => ({ x: p.x + Math.sin(p.yaw) * d, y: p.y + y, z: p.z + Math.cos(p.yaw) * d });
  for (const [type, d, y] of [[C4, 0.6, 0], ['v2:granada-fragmentacion', 9, 6], ['v2:molotov', 6, 5]]) {
    yield* takeOut(ctx, who, 'throwable', type);
    useAt(ctx, who, ahead(d, y));
    yield;
  }
  ctx.send(REMOVE, id);
}

/** Lo que pasa en la sala entre una partida y otra: charla, bailes, bots de relleno, cambios de bando y de anfitrión. */
function* betweenMatches({ send, room, mapId }, config) {
  const other = mapId === 'carguero' ? 'pueblo_atomico' : 'carguero';
  const host = () => room.hostId;
  const steps = [
    () => send(C2S.LOBBY_CHAT, 'h5', { text: 'otra' }),
    () => send(C2S.PLAYER_EMOTE, 'h4', { id: EMOTES[0].id }),
    () => send(C2S.CONFIGURE_BOTS, host(), { botCount: 2 }),
    () => send(C2S.ADD_BOT, host()),
    () => send(C2S.TRANSFER_HOST, host(), { targetId: 'h4' }),
    () => send(C2S.CONFIGURE_BOTS, host(), { mapId: other, botCount: 3 }),
    () => send(C2S.MOVE_TEAM, host(), { targetId: 'h5', team: 'A' }),
    () => send(C2S.SET_WEAPON_SKINS, 'h5', { skins: { pistol: 'glb:beretta' } }),
    () => send(AWAY, 'h4'),
    () => send(RESUME, 'h4', {}),
    () => send(C2S.CLEAR_BOTS, host()),
    () => send(C2S.SET_RESURGENCE_CONFIG, host(), { config: { teamSize: 3, durationSec: 300, weapons: 'assault_rifle', fillBots: false, ...config, mapId: other } }),
    () => send(C2S.START_GAME, host(), { resurgence: true })
  ];
  for (const step of steps) {
    step();
    yield;
    yield;
  }
}

/**
 * `completa`: una partida de cinco minutos hasta el final, la vuelta a la sala y otra en el otro mapa. h1 (el
 * anfitrión) se cae dos veces y vuelve, h2 se va con cosas en el aire y vuelve a entrar, h5 entra a mitad y h3 y h4
 * abandonan en el último tick. En el Carguero alguien pide volver a la sala; en el Pueblo se vuelve sola a los 30 s. Al final se van todas.
 * @param {Record<string, any>} seen
 * @param {number} seed
 * @param {object} [config] cambios a la configuración de las dos partidas (por ejemplo, bots de relleno)
 */
export const completa = (seen = {}, seed = 51, config = {}) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startResurgence(ctx, { weapons: 'all', ...config });
    const rng = createRNG(seed);
    const people = [...IDS, 'h5'].map((id, i) => ({
      id,
      client: clientOf(ctx, id),
      get p() {
        return room.players.get(id);
      },
      rng,
      first: null,
      blows: i % 2 === 1,
      canUse: i % 2 === 1 ? undefined : (w) => !isExplosive(w)
    }));
    const [h1, h2] = people;
    /** Un tick de partida: h2 y h4 pelean con explosivos y las demás con balas. */
    const play = () => {
      for (const who of people) {
        if (!who.p?.alive || who.p.spectating || who.p.away) {
          if (who.p && !who.p.alive && !who.p.away) who.client.steps(3, {}); // caída o mirando, su cliente sigue mandando
          who.first = null;
          continue;
        }
        if (who.first && !who.first.next().done) continue;
        who.first = null;
        if (!who.p) continue; // acaba de irse
        if (rng() < 0.002) send(C2S.PLAYER_EMOTE, who.id, { id: pick(rng, EMOTES).id });
        if (rng() < 0.002) send(C2S.LOBBY_CHAT, who.id, { text: 'cubran' });
        handleThings(ctx, who);
        if (who.blows) blowUp(ctx, who, foeOf(ctx, who.p));
        else fight(ctx, who, seen);
      }
    };

    for (let tick = 0; room.phase === GAME_PHASE.PLAYING; tick++) {
      const left = room.teamMatch.roundEndsAt - room.now();
      if (tick === 300) send(JOIN, 'h5', { name: 'h5' });
      if (tick === 500 || (left <= 4000 && !seen.awayAtEnd)) {
        send(AWAY, 'h1');
        if (left <= 4000) seen.awayAtEnd = true;
      }
      if (tick === 560) send(RESUME, 'h1', {});
      if (tick >= 1500 && !seen.leftMidAir && h2.p?.alive && !h2.first) h2.first = leaveMidAir(ctx, h2);
      if (!h2.p && !seen.leftMidAir) seen.leftMidAir = tick;
      if (seen.leftMidAir && tick === seen.leftMidAir + 200) send(JOIN, 'h2', { name: 'h2' });
      if (left <= 0) for (const id of ['h3', 'h4']) send(C2S.PLAYER_FORFEIT, id);
      else play();
      yield;
    }
    seen.ended = true;
    for (let i = 0; room.phase === GAME_PHASE.ENDED; i++) {
      if (i === 10) send(C2S.LOBBY_CHAT, 'h4', { text: 'buena' });
      if (i === 20) send(C2S.PLAYER_EMOTE, 'h4', { id: EMOTES[1].id });
      if (i === 30) send(RESUME, 'h1', {});
      if (i === 60 && ctx.mapId === 'carguero') send(C2S.RESET_LOBBY, room.hostId);
      yield;
    }
    yield* betweenMatches(ctx, config);
    send(C2S.MAP_LOADING, 'h5');
    for (let i = 0; i < 40; i++) yield;
    send(C2S.MAP_READY, 'h5');
    seen.second = room.mapId;
    for (let i = 0; i < 500; i++) {
      play();
      yield;
    }
    for (const id of ['h1', 'h2', 'h3', 'h4', 'h5']) {
      send(C2S.PLAYER_FORFEIT, id);
      for (let i = 0; i < 5; i++) yield;
    }
    seen.back = room.phase;
    for (const { id } of [h1, ...people.slice(1)]) {
      send(REMOVE, id);
      yield;
    }
    seen.empty = room.players.size === 0;
    for (;;) yield;
  };

/** Coordenadas que un cliente roto o tramposo podría mandar. */
const ODD_NUMBERS = [0, -0, 1e-9, -1, 1000, -9999.5, 1e6];

/**
 * Mensajes al azar, sin mirar si vienen al caso: con lo empuñado que no es, cosas que no están, a personas que ya no
 * están, de otros modos y a cualquier hora. Los que el saneador descarta no llegan a la sala, y aquí tampoco.
 */
export const STRAY = {
  [C2S.PLAYER_SHOOT]: ({ ctx, p, rng }) => {
    const n = () => (rng() < 0.05 ? pick(rng, ODD_NUMBERS) : (rng() - 0.5) * 2);
    const o = p ? eyesOf(p) : { x: 0, y: 0, z: 0 };
    const foe = rng() < 0.5 ? pick(rng, IDS) : 'veh_1';
    return {
      origin: { x: o.x + n(), y: o.y + n(), z: o.z + n() },
      dir: { x: n(), y: n() * 0.5 + 0.01, z: n() },
      viewTime: rng() < 0.2 ? null : ctx.room.now() + (rng() - 0.8) * 2000,
      cookMs: rng() * 6000,
      ...(rng() < 0.3 && { target: { x: o.x + n() * 40, y: o.y, z: o.z + n() * 40 }, lockId: foe }),
      sup: rng() < 0.5,
      alt: rng() < 0.5,
      ads: rng() < 0.5
    };
  },
  [C2S.PLAYER_SWITCH_WEAPON]: ({ rng }) => ({ weapon: pick(rng, ['fists', ...Object.keys(WEAPONS)]) }),
  [C2S.PLAYER_SELECT_THROWABLE]: ({ rng }) => ({ type: pick(rng, Object.keys(EXPLOSIVES)) }),
  [C2S.PLAYER_DETONATE]: () => ({}),
  [C2S.PLAYER_RELOAD]: () => null,
  [C2S.PLAYER_JUMP]: () => null,
  [C2S.PLAYER_SLIDE]: ({ rng }) => ({ active: rng() < 0.5 }),
  [C2S.PLAYER_HEAL]: ({ rng }) => ({ itemType: pick(rng, ['bandage', 'medkit']) }),
  [C2S.PLAYER_CANCEL_HEAL]: () => null,
  [C2S.PLAYER_DROP_WEAPON]: () => null,
  [C2S.PLAYER_EMOTE]: ({ who, rng }) => (rng() < 0.3 ? { id: null } : { id: rng() < 0.1 ? 'no-existe' : pick(rng, EMOTES).id, ...(rng() < 0.7 && { seq: Math.max(0, who.client.seq + Math.floor(rng() * 8) - 3) }) }),
  [C2S.PLAYER_PICKUP]: ({ ctx, rng }) => ({ lootId: rng() < 0.1 ? 'loot_999999' : (pick(rng, [...ctx.room.loot.keys()]) ?? 'loot_0') }),
  [C2S.CRATE_TAKE]: ({ ctx, rng }) => ({ lootId: pick(rng, [...ctx.room.loot.keys()]) ?? 'loot_0', index: rng() < 0.2 ? 'all' : Math.floor(rng() * 256) }),
  [C2S.PLAYER_INTERACT_DOOR]: ({ ctx, rng }) => ({ doorId: pick(rng, ctx.room.map?.doors ?? [])?.id ?? 'door_0' }),
  [C2S.PLAYER_BREAK_WINDOW]: ({ ctx, rng }) => ({ windowId: pick(rng, ctx.room.map?.windows ?? [])?.id ?? 'window_0' }),
  [C2S.PLAYER_PING]: ({ rng }) => ({ kind: pick(rng, ['go', 'enemy', 'clear']), x: pick(rng, ODD_NUMBERS), y: rng() * 9, z: rng() * 9, label: rng() < 0.5 ? 'aquí  ñ' : undefined }),
  [C2S.LOBBY_CHAT]: () => ({ text: '  hola   a todos ' }),
  [C2S.SET_WEAPON_SKINS]: ({ rng }) => ({ skins: { pistol: pick(rng, ['glb:makarov', 'no-existe']) } }),
  [C2S.SET_LOADOUT]: () => ({ character: 'auto', level: 7 }),
  [C2S.WORLD_RESYNC]: () => null,
  [C2S.MAP_READY]: () => null,
  [C2S.SET_TEAM]: ({ rng }) => ({ team: pick(rng, ['A', 'B', null]) }),
  [C2S.MOVE_TEAM]: ({ rng }) => ({ targetId: pick(rng, IDS), team: pick(rng, ['A', 'B']) }),
  [C2S.TRANSFER_HOST]: ({ rng }) => ({ targetId: pick(rng, [...IDS, 'nadie']) }),
  [C2S.CONFIGURE_BOTS]: ({ rng }) => ({ botCount: Math.floor(rng() * 9), timeOfDay: pick(rng, ['day', 'night']) }),
  [C2S.ADD_BOT]: () => null,
  [C2S.CLEAR_BOTS]: () => null,
  [C2S.START_GAME]: () => ({ resurgence: true }),
  [C2S.SET_TIME_OF_DAY]: ({ rng }) => ({ timeOfDay: pick(rng, ['day', 'night', 'tarde']) }),
  // De otros modos y de otros mapas: aquí no hacen nada
  [C2S.TEAM_REVIVE]: ({ rng }) => ({ targetId: pick(rng, IDS), active: rng() < 0.7 }),
  [C2S.VEHICLE_ENTER]: () => ({ vehicleId: 'veh_1' }),
  [C2S.VEHICLE_EXIT]: () => null,
  [C2S.VEHICLE_SEAT]: () => null,
  [C2S.VEHICLE_FLIP]: () => ({ vehicleId: 'veh_1' }),
  [C2S.DRONE_USE]: ({ rng }) => ({ type: pick(rng, ['atlas', 'halcon']) }),
  [C2S.DRONE_INPUT]: ({ rng }) => ({ mx: rng(), mz: rng(), up: 0, yaw: rng(), pitch: 0 }),
  [C2S.DRONE_FIRE]: () => ({ weapon: 'missile', dir: { x: 0, y: -1, z: 0 } }),
  [C2S.PLAYER_INTERACT_ATTRACTION]: () => ({ attraction: 'ferris', action: 'enter' }),
  [C2S.PICK_FRUIT]: () => ({ treeId: 3 }),
  [C2S.PRACTICE_DUMMIES_HERE]: () => null,
  [C2S.DEV_SPAWN_VEHICLE]: () => ({ type: 'jeep', ride: true }),
  [C2S.DEV_TELEPORT]: ({ rng }) => ({ x: rng() * 10, z: rng() * 10 }),
  [C2S.TEST_FIELD_CMD]: () => ({ cmd: TEST_FIELD_COMMANDS[0], args: [] })
};

/** Empezar un Resurgimiento, para `azar`. */
const RESURGENCE = {
  begin: startResurgence,
  again({ room, send, mapId }, config) {
    for (const id of IDS) send(C2S.SET_TEAM, id, { team: PEOPLE[id] });
    send(C2S.SET_RESURGENCE_CONFIG, room.hostId, { config: { durationSec: 300, fillBots: false, ...config, mapId } });
    send(C2S.START_GAME, room.hostId, { resurgence: true });
  }
};

/**
 * `azar`: cuatro personas que pelean, saquean y se mueven sin rumbo mientras mandan mensajes que no vienen al caso;
 * alguna se cae, vuelve, sale, abandona o devuelve a todas a la sala, y se empieza otra vez.
 * @param {Record<string, any>} seen
 * @param {number} seed
 * @param {object} [extra] configuración que no sale al azar (por ejemplo, bots de relleno)
 * @param {{ begin: (ctx: any, config: any) => Generator, again: (ctx: any, config: any) => void, stray?: Record<string, any>, moods?: ((ctx: any, who: any) => void)[] }} [mode]
 *   cómo entra la gente y empieza la primera partida, cómo se empieza cada una de las demás, y qué mensajes y ánimos son
 *   propios de ese modo
 */
export const azar = (seen = {}, seed = 61, extra = {}, mode = RESURGENCE) =>
  function* (ctx) {
    const { room, send } = ctx;
    const rng = createRNG(seed);
    const config = () => ({ teamSize: pick(rng, [2, 3, 4]), weapons: pick(rng, ['all', 'all', 'assault_rifle', 'shotgun', 'sniper']), ...extra });
    yield* mode.begin(ctx, config());
    seen.sent ??= new Set();
    const people = IDS.map((id) => ({
      id,
      client: clientOf(ctx, id),
      get p() {
        return room.players.get(id);
      },
      rng,
      mood: mode.moods ? 4 : 0, // el primero de los propios del modo, si tiene
      gone: 0
    }));
    const moods = [
      (who) => fight(ctx, who, seen),
      (who) => blowUp(ctx, who, foeOf(ctx, who.p)),
      (who) => walkTo(who, lootGoal(ctx, who)),
      (who) => {
        if (rng() < 0.1) who.yaw = rng() * 7 - 3.5;
        const yaw = who.yaw ?? 0;
        who.client.steps(Math.floor(rng() * 7), { moveX: Math.sin(yaw) * rng() * 1.5, moveZ: Math.cos(yaw) * rng() * 1.5, yaw, pitch: rng() * 3 - 1.5, buttons: Math.floor(rng() * 256) });
      },
      ...(mode.moods ?? []).map((mood) => (who) => mood(ctx, who))
    ];
    for (;;) {
      if (room.phase === GAME_PHASE.LOBBY) {
        const missing = people.filter((who) => !who.p);
        for (const { id } of missing) send(JOIN, id, { name: id });
        for (const { id, p } of people) if (p?.away) send(RESUME, id, {});
        yield;
        mode.again(ctx, config());
        seen.restarts = (seen.restarts ?? 0) + 1;
        yield;
        continue;
      }
      if (room.phase === GAME_PHASE.ENDED && rng() < 0.05) send(C2S.RESET_LOBBY, room.hostId);
      for (const who of people) {
        const { id } = who;
        if (who.gone > 0) {
          if (--who.gone === 0) send(who.p ? RESUME : JOIN, id, who.p ? {} : { name: id });
          continue;
        }
        const r = rng();
        if (r < 0.0003) send(C2S.PLAYER_FORFEIT, id);
        else if (r < 0.0007 && id === room.hostId) send(C2S.RESET_LOBBY, id);
        else if (r < 0.004) {
          send(r < 0.0014 ? REMOVE : AWAY, id);
          who.gone = 5 + Math.floor(rng() * 60);
          continue;
        }
        for (let n = rng() < 0.25 ? 1 + Math.floor(rng() * 3) : 0; n > 0; n--) {
          const ev = pick(rng, Object.keys(STRAY));
          const data = (mode.stray?.[ev] ?? STRAY[ev])({ ctx, who, p: who.p, rng });
          if (sanitizers[ev]?.(data) === null) continue;
          send(ev, id, data);
          seen.sent.add(ev);
        }
        if (!who.p?.alive || who.p.spectating || room.phase !== GAME_PHASE.PLAYING) continue;
        if (rng() < 0.01) who.mood = Math.floor(rng() * moods.length);
        if (rng() < 0.8) handleThings(ctx, who);
        if (rng() < 0.97) moods[who.mood](who); // a veces la red se atrasa
      }
      yield;
    }
  };
