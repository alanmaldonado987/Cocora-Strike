// test/helpers/campoScripts.mjs
// Guiones del campo de pruebas para comparar la sala de Rust con la de Node (test/salaRustCampo.test.js): los comandos de
// la consola del anfitrión, cómo se reaparece en cada piso y la vuelta a una partida normal. Se graban con
// recordScriptedMatch (scriptedMatch.mjs), con los rayos de Rapier.

import { C2S } from '../../shared/protocol.js';
import { EXPLOSIVES, GAME_PHASE, LOOT_TYPES, PLAYER_INPUT_BUTTONS as B, WILDLIFE_TYPES } from '../../shared/config.js';
import { createRNG } from '../../shared/math.js';
import { TEST_FIELD_CLEAR, TEST_FIELD_COMMANDS, TEST_FIELD_GIVE } from '../../shared/testField.js';
import { TEST_FIELD_ZONES, testFieldZoneAt } from '../../shared/map/flatMap.js';
import { VEHICLE_TYPES } from '../../shared/vehicles.js';
import { azar, fight, flat, takeOut, useAt, walkTo } from './resurgenceScripts.mjs';
import { peopleOf, startRoyale } from './royaleScripts.mjs';
import { all, closestVehicle, joyride, wait } from './valleScripts.mjs';

const JOIN = 'op:join';
const AWAY = 'op:away';
const RESUME = 'op:resume';
const REMOVE = 'op:remove';

const FRAG = 'v2:granada-fragmentacion';
const TYPES = Object.keys(VEHICLE_TYPES);
const SPECIES = Object.keys(WILDLIFE_TYPES);
/** Lo que se tarda en reaparecer y en retirar un bot caído, en ticks y con margen. */
const RESPAWN_TICKS = 70;
const DEAD_BOT_TICKS = 110;

/** Escribe un comando en la consola: `at`, el punto al que apunta. */
const type = ({ send }, line, at, id = 'h1') => {
  const [cmd, ...args] = line.split(' ');
  send(C2S.TEST_FIELD_CMD, id, { cmd, args, ...(at && { at: { x: at.x, y: at.y ?? 20, z: at.z } }) });
};

const botsOf = ({ room }) => [...room.players.values()].filter((p) => p.isBot && !p.isDummy);
const dummiesOf = ({ room }) => [...room.players.values()].filter((p) => p.isDummy);

/** Quieto y mirando a `yaw` durante `n` ticks. */
function* stand({ client }, n, yaw = 0) {
  for (let i = 0; i < n; i++) {
    client.steps(3, { yaw });
    yield;
  }
}

/** Abre el campo con h1 a solas. Los bots de la sala se van. */
function* openField(ctx) {
  yield* startRoyale(ctx, { people: ['h1'], testField: true, botCount: 5 });
  yield* wait(2);
  if (!ctx.room.testField) throw new Error('guion: no se abrió el campo de pruebas');
}

/** Lo que se hace aparecer: vehículos, bots, animales, botín, cajas y aviones. */
function* spawnThings(ctx, who, seen) {
  const { room } = ctx;
  const { p } = who;
  type(ctx, 'tp pista');
  yield* stand(who, 2);
  for (const [i, t] of TYPES.entries()) {
    const at = { x: 118 + (i % 4) * 18, z: 160 + Math.floor(i / 4) * 14 };
    type(ctx, i % 3 ? `vehiculo ${t}` : `vehiculo ${t} ${i * 45 - 90}`, i % 2 ? at : null);
    yield* stand(who, 2, i);
  }
  for (const line of ['vehiculo', 'vehiculo avion', 'vehiculo moto nada', 'vehiculo moto 1e2', 'vehiculo moto -.5', 'vehiculo moto 0x10', 'vehiculo moto 5.', 'vehiculo moto 1_0', 'vehiculo moto infinity']) {
    type(ctx, line);
    yield;
  }
  seen.vehicles = room.vehicles.size;
  // A sus pies (sin rumbo propio), fuera de su alcance y pasado el borde del mapa
  type(ctx, 'vehiculo bicycle', { x: p.x, y: p.y, z: p.z });
  type(ctx, 'vehiculo bicycle', { x: p.x - 230, y: p.y, z: p.z });
  type(ctx, 'vehiculo hummer', { x: 399, y: 0, z: p.z });
  yield* stand(who, 3);

  type(ctx, 'tp arena');
  yield* stand(who, 3, Math.PI);
  for (const line of ['bot', 'bot 3 pasivo', 'dificultad normal', 'bot quieto', 'dificultad facil', 'dificultad dificil', 'dificultad hard', 'dificultad imposible', 'dificultad', 'bot 0', 'bot 99 quieto']) {
    type(ctx, line);
    yield;
  }
  seen.bots = botsOf(ctx).length;
  type(ctx, 'bot 8');
  type(ctx, 'bot');
  seen.maxBots = botsOf(ctx).length;
  yield* stand(who, 20, 1);
  type(ctx, 'quitar bots');
  seen.noBots = botsOf(ctx).length;
  for (const s of SPECIES) {
    type(ctx, `animal ${s}`, s === 'condor' ? null : { x: p.x - 8, z: p.z - 8 });
    yield* stand(who, 2, 3);
  }
  type(ctx, 'animal vaca');
  type(ctx, 'animal');
  yield* stand(who, 30, 3);
  seen.animals = room.wildlife.size;

  type(ctx, 'tp vitrinas');
  yield* stand(who, 2);
  for (const [i, t] of Object.keys(LOOT_TYPES).entries()) {
    type(ctx, `botin ${t}`, i % 3 ? { x: p.x - 20 + (i % 13) * 3, z: p.z - 12 - Math.floor(i / 13) * 3 } : null);
    if (i % 5 === 0) yield* stand(who, 1, i);
  }
  for (const line of [...Object.keys(EXPLOSIVES).map((t) => `botin throwable ${t}`), 'botin throwable nada', 'botin pistol glb:makarov', 'botin nada', 'botin']) {
    type(ctx, line);
    yield;
  }
  seen.loot = room.loot.size;
  type(ctx, 'caja');
  type(ctx, 'caja', { x: p.x + 5, z: p.z - 5 });
  yield* stand(who, 3);
  type(ctx, 'airdrop');
  type(ctx, 'airdrop', { x: p.x - 9, z: p.z - 3 });
  yield* stand(who, 3);
}

/** Lo que se le hace a quien escribe: vida, dios, cosas, teletransporte y muñecos. */
function* changeMyself(ctx, who, seen) {
  const { room, send } = ctx;
  const { p } = who;
  for (const line of ['vida 250', 'vida 40', 'vida 1', 'vida 1000', 'vida 0', 'vida 1001', 'vida mucha', 'vida', 'vida 80.5', 'vida 1e2']) {
    type(ctx, line);
    yield;
  }
  seen.hp = [p.hp, p.maxHp];
  for (const line of ['dar', 'dar pistola', ...TEST_FIELD_GIVE.map((g) => `dar ${g}`)]) {
    type(ctx, line);
    yield;
  }
  seen.given = [p.armor, p.shield, p.droneItems.atlas, p.droneItems.halcon];
  for (const line of ['dios', 'dios', 'dios off', 'dios on', 'dios quizas', 'dios on']) {
    type(ctx, line);
    yield;
  }
  seen.god = p.godMode;
  for (const t of Object.keys(EXPLOSIVES)) {
    type(ctx, `explosion ${t}`, { x: p.x + 1, z: p.z + 1 });
    yield* stand(who, 4);
  }
  for (const line of ['explosion', 'explosion bomba']) {
    type(ctx, line);
    yield;
  }
  seen.unhurt = p.alive && p.hp === 100;

  type(ctx, 'munecos');
  yield* stand(who, 2, 2);
  seen.near = Math.min(...dummiesOf(ctx).map((d) => flat(d, p)));
  type(ctx, 'munecos tiro');
  yield;
  // Curándose y recargando, se va a otro piso: queda sin nada a medias
  send(C2S.PLAYER_HEAL, who.id, { itemType: 'medkit' });
  yield;
  for (const line of [...Object.keys(TEST_FIELD_ZONES), 'hangar', 'pb', '3', '9', 'azotea', ''].map((z) => `tp ${z}`.trim())) {
    type(ctx, line);
    yield* stand(who, 2, 1);
  }
  for (const line of ['tp -60 50', 'tp -60.4 50.5', 'tp 5000 -5000', 'tp 1e1 0x1f', 'tp 0 -.2', 'tp 3 nada', 'tp 12 a']) {
    type(ctx, line);
    yield* stand(who, 3, 1);
  }
  // En un vehículo: los muñecos no, y al irse a otro sitio se baja
  type(ctx, 'quitar vehiculos');
  type(ctx, 'tp pista');
  yield* stand(who, 2);
  for (const line of ['vehiculo helicopter', 'tp barrio', 'quitar vehiculos']) {
    type(ctx, 'tp pista');
    type(ctx, 'vehiculo hummer', { x: p.x + 3, z: p.z - 3 });
    yield* stand(who, 2);
    send(C2S.VEHICLE_ENTER, who.id, { vehicleId: closestVehicle(ctx, p)?.id });
    yield;
    (seen.rode ??= []).push(Boolean(p.vehicleId));
    type(ctx, 'munecos');
    for (let i = 0; i < 25; i++) {
      who.client.steps(3, { moveZ: 1 });
      yield;
    }
    type(ctx, line);
    yield* stand(who, 2);
  }
  seen.onFoot = !p.vehicleId && room.vehicles.size === 0;
}

/**
 * `comandos`: con otra persona en la sala no se abre; a solas, los 16 comandos, bien y mal usados.
 * @param {Record<string, any>} seen
 */
export const comandos = (seen = {}) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* startRoyale(ctx, { people: ['h1', 'h2'], testField: true });
    seen.withTwo = room.phase;
    type(ctx, 'bot'); // en la sala no hay campo
    send(REMOVE, 'h2');
    yield* openField(ctx);
    const [who] = peopleOf(ctx, ['h1'], 3);
    seen.start = [room.plane, room.loot.size, room.wildlife.size, room.vehicles.size, dummiesOf(ctx).length, botsOf(ctx).length];
    send(C2S.START_GAME, 'h1', { testField: true }); // ya se está jugando
    yield* stand(who, 5, Math.PI);
    yield* spawnThings(ctx, who, seen);
    yield* changeMyself(ctx, who, seen);
    for (const line of ['tormenta', 'tormenta quizas', 'tormenta on', 'tormenta off']) {
      type(ctx, line);
      yield* stand(who, 3);
    }
    for (const what of [...TEST_FIELD_CLEAR.filter((w) => w !== 'todo'), 'nada']) {
      type(ctx, 'explosion v2:molotov', { x: who.p.x + 20, z: who.p.z });
      type(ctx, `quitar ${what}`);
      yield;
    }
    type(ctx, 'vehiculo moto');
    type(ctx, 'botin ammo');
    type(ctx, 'quitar');
    seen.cleared = [room.vehicles.size, room.loot.size, room.wildlife.size, room.areaEffects.length];
    yield* stand(who, 5);
    type(ctx, 'bot 2');
    type(ctx, 'animal bear');
    type(ctx, 'botin ammo');
    yield* stand(who, 5);
    type(ctx, 'reiniciar');
    type(ctx, 'animal capybara');
    yield* stand(who, 5);
    seen.again = [room.vehicles.size, room.loot.size, [...room.wildlife.keys()].join(), dummiesOf(ctx).length, botsOf(ctx).length, who.p.godMode, testFieldZoneAt(who.p.x, who.p.z)];
    // Otra persona entra a mirar: no es la anfitriona, y con ella no se rehace
    send(JOIN, 'h2', { name: 'h2' });
    yield;
    type(ctx, 'dios off', null, 'h2');
    type(ctx, 'vehiculo moto');
    const before = room.vehicles.size;
    type(ctx, 'reiniciar');
    seen.notWithTwo = room.vehicles.size === before;
    yield* wait(20);
    seen.done = true;
  };

/** Cae por una explosión a sus pies y espera a reaparecer; mientras tanto, no puede ni curarse ni irse. */
function* fall(ctx, who) {
  const { room } = ctx;
  for (let i = 0; i < 20 && who.p.alive; i++) {
    type(ctx, `explosion ${FRAG}`, who.p);
    yield* stand(who, 2);
  }
  if (who.p.alive) throw new Error('guion: no cayó');
  for (const line of ['vida 100', 'tp arena', 'munecos']) type(ctx, line);
  if (room.phase !== GAME_PHASE.PLAYING) throw new Error('guion: la partida se acabó');
  for (let i = 0; i < RESPAWN_TICKS && !who.p.alive; i++) yield* stand(who, 1);
  if (!who.p.alive) throw new Error('guion: no reapareció');
}

/**
 * `reaparecer`: en cada piso, una explosión con «dios» (nada) y otra sin él (cae y vuelve a la salida de su ascensor); y
 * al aire libre, manejando y con la red caída. Después, los bots: los quietos caen y se retiran, y los demás pelean.
 * @param {Record<string, any>} seen
 */
export const reaparecer = (seen = {}) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* openField(ctx);
    const [h1, h2] = peopleOf(ctx, ['h1', 'h2'], 5);
    seen.floors = {};
    for (const key of Object.keys(TEST_FIELD_ZONES)) {
      type(ctx, `tp ${key}`);
      yield* stand(h1, 2);
      type(ctx, 'dios on');
      type(ctx, `explosion ${FRAG}`, h1.p);
      yield* stand(h1, 2);
      const safe = h1.p.alive && h1.p.hp === 100;
      type(ctx, 'dios off');
      // Unos pasos, para no caer donde se reaparece
      for (let i = 0; i < 25; i++) {
        h1.client.steps(3, { moveX: Math.sin(h1.p.yaw), moveZ: Math.cos(h1.p.yaw), yaw: h1.p.yaw, buttons: B.SPRINT });
        yield;
      }
      yield* fall(ctx, h1);
      const { arrive } = TEST_FIELD_ZONES[key];
      seen.floors[key] = safe && flat(h1.p, arrive) < 0.01 && !h1.p.godMode;
    }
    // Entre las salas no hay piso: a la plaza
    type(ctx, 'tp -160 -60');
    yield* stand(h1, 3);
    yield* fall(ctx, h1);
    seen.outside = testFieldZoneAt(h1.p.x, h1.p.z);
    // Manejando
    type(ctx, 'tp pista');
    type(ctx, 'vehiculo bicycle', { x: h1.p.x + 1.5, z: h1.p.z - 1.5 });
    yield* stand(h1, 2);
    send(C2S.VEHICLE_ENTER, 'h1', { vehicleId: closestVehicle(ctx, h1.p).id });
    yield;
    seen.rode = Boolean(h1.p.vehicleId);
    yield* fall(ctx, h1);
    // Sin red no reaparece hasta que vuelve
    for (let i = 0; i < 20 && h1.p.alive; i++) type(ctx, `explosion ${FRAG}`, h1.p);
    send(AWAY, 'h1');
    yield* wait(RESPAWN_TICKS);
    seen.waits = !h1.p.alive;
    send(RESUME, 'h1', {});
    yield* wait(3);
    seen.back = h1.p.alive;

    type(ctx, 'tp arena');
    yield* stand(h1, 2, Math.PI);
    type(ctx, 'bot 3 quieto', { x: h1.p.x, z: h1.p.z - 9 });
    yield* stand(h1, 10, Math.PI);
    seen.still = botsOf(ctx).every((b) => b.vx === 0 && b.vz === 0);
    yield* takeOut(ctx, h1, 'assault_rifle');
    for (let i = 0; i < 900 && botsOf(ctx).some((b) => b.alive); i++) {
      const b = botsOf(ctx).find((o) => o.alive);
      if (h1.p.weapons.assault_rifle.mag > 0) useAt(ctx, h1, { x: b.x, y: b.y + 1.1, z: b.z });
      else {
        send(C2S.PLAYER_RELOAD, 'h1');
        h1.client.steps(3, {});
      }
      yield;
    }
    seen.kills = h1.p.kills;
    seen.crates = [...room.loot.values()].filter((l) => l.type === 'crate').length;
    yield* wait(DEAD_BOT_TICKS);
    seen.removed = botsOf(ctx).length;
    seen.phase = room.phase;

    // Quien entra a mirar también aparece, a los tres segundos
    send(JOIN, 'h2', { name: 'h2' });
    yield* wait(RESPAWN_TICKS);
    seen.joined = Boolean(h2.p.alive && !h2.p.spectating);
    type(ctx, 'dificultad dificil');
    type(ctx, 'bot 4', { x: 260, z: 0 });
    for (let i = 0; i < 700; i++) {
      for (const who of [h1, h2]) if (who.p.alive) fight(ctx, who, seen);
      yield;
    }
    send(REMOVE, 'h1');
    yield* wait(20);
    seen.newHost = room.hostId;
    type(ctx, 'dios on', null, 'h2');
    yield* wait(20);
    seen.done = true;
  };

/**
 * `tormentaYSalida`: la tormenta se cierra y alcanza a quien se queda afuera; al rehacer el campo se apaga. Al abandonar
 * se vuelve a la sala, y la partida siguiente es un Battle Royale normal, sin nada del campo.
 * @param {Record<string, any>} seen
 */
export const tormentaYSalida = (seen = {}) =>
  function* (ctx) {
    const { room, send } = ctx;
    yield* openField(ctx);
    const [who] = peopleOf(ctx, ['h1'], 7);
    yield* stand(who, 30);
    seen.stillAt = room.storm.timer;
    type(ctx, 'tormenta on');
    type(ctx, 'tp -316 -316');
    seen.startsAt = room.storm.timer;
    for (let i = 0; i < 2400 && who.p.alive; i++) yield* stand(who, 1);
    seen.caught = !who.p.alive;
    yield* wait(RESPAWN_TICKS);
    seen.returned = who.p.alive;
    type(ctx, 'dios on');
    type(ctx, 'reiniciar');
    yield* stand(who, 30);
    seen.quiet = room.storm.timer === seen.stillAt;
    seen.god = who.p.godMode;
    // Con alguien mirando, irse no la termina: el campo sigue, y la nueva anfitriona manda
    send(JOIN, 'h2', { name: 'h2' });
    yield;
    send(REMOVE, 'h1');
    type(ctx, 'munecos tiro', null, 'h2');
    yield* wait(3);
    seen.inherited = [room.phase, room.hostId];
    send(JOIN, 'h1', { name: 'h1' });
    send(REMOVE, 'h2');
    yield* wait(RESPAWN_TICKS);
    type(ctx, 'dios on');
    send(C2S.PLAYER_FORFEIT, 'h1');
    yield* wait(5);
    seen.lobby = [room.phase, room.testField, who.p.godMode, dummiesOf(ctx).length, room.nextMapId];
    type(ctx, 'dios on');
    yield* startRoyale(ctx, { people: ['h1'], botCount: 2 });
    seen.next = [room.testField, room.practice, room.map.kind ?? null, Boolean(room.plane), botsOf(ctx).length];
    send(C2S.DEV_TELEPORT, 'h1', { x: 0, z: 0 });
    yield* wait(100);
    // Y del campo directo a la sala, con el botón del anfitrión
    send(C2S.RESET_LOBBY, 'h1');
    yield;
    yield* openField(ctx);
    yield* stand(who, 10);
    send(C2S.RESET_LOBBY, 'h1');
    yield* wait(2);
    seen.done = room.phase === GAME_PHASE.LOBBY && !room.testField;
  };

/**
 * `botsDelCampo`: con la malla de navegación del mapa plano, los bots pelean en la arena, en el barrio y en la pista.
 * @param {Record<string, any>} seen
 */
export const botsDelCampo = (seen = {}, seed = 9) =>
  function* (ctx) {
    yield* openField(ctx);
    const [who] = peopleOf(ctx, ['h1'], seed);
    for (const [floor, level] of [['arena', 'dificil'], ['barrio', 'normal'], ['pista', 'dificil'], ['obstaculos', 'facil']]) {
      // Al rehacerlo, la malla y la multitud de Detour son las mismas, con lo que tuvieran a medias
      type(ctx, floor === 'pista' ? 'reiniciar' : 'quitar bots');
      type(ctx, `tp ${floor}`);
      type(ctx, `dificultad ${level}`);
      type(ctx, 'bot 5');
      type(ctx, 'animal jaguar');
      for (let i = 0; i < 350; i++) {
        if (who.p.alive) fight(ctx, who, seen);
        yield;
      }
      seen.fought = Math.max(seen.fought ?? 0, who.p.kills);
    }
    seen.done = true;
  };

// ---------- Azar ----------

const pick = (rng, list) => list[Math.floor(rng() * list.length)];

/** Lo que se le puede poner a cada comando, bien o mal. */
const WORDS = {
  vehiculo: TYPES,
  bot: ['1', '2', '4', 'pasivo', 'quieto'],
  dificultad: ['facil', 'normal', 'dificil'],
  animal: SPECIES,
  botin: Object.keys(LOOT_TYPES),
  explosion: Object.keys(EXPLOSIVES),
  munecos: ['tiro', ''],
  dios: ['on', 'off', ''],
  vida: ['50', '100', '400', '1'],
  dar: TEST_FIELD_GIVE,
  tp: Object.keys(TEST_FIELD_ZONES),
  tormenta: ['on', 'off'],
  quitar: TEST_FIELD_CLEAR
};

/** Un comando cualquiera; de vez en cuando, con palabras de otro. */
function randomCommand({ p, rng }) {
  const r = rng();
  const cmd = r < 0.02 ? 'reiniciar' : pick(rng, TEST_FIELD_COMMANDS.filter((c) => c !== 'reiniciar'));
  const words = rng() < 0.1 ? pick(rng, Object.values(WORDS)) : (WORDS[cmd] ?? []);
  const args = [pick(rng, words), rng() < 0.3 ? pick(rng, ['1', '90', '-45', 'pasivo', FRAG]) : ''].filter(Boolean);
  const near = p && rng() < 0.7 && { x: Math.max(-399, Math.min(399, p.x + (rng() - 0.5) * 60)), y: p.y + rng() * 3, z: Math.max(-399, Math.min(399, p.z + (rng() - 0.5) * 60)) };
  return { cmd, args, ...(near && { at: near }) };
}

/** Corre hacia un sitio cualquiera del mapa. */
function wander(ctx, who) {
  if (!who.goal || flat(who.goal, who.p) < 3 || who.rng() < 0.01) who.goal = { x: (who.rng() - 0.5) * 600, z: (who.rng() - 0.5) * 600 };
  walkTo(who, who.goal);
}

const FIELD = {
  begin: openField,
  // Solo se abre a solas: las demás salen de la sala
  again: ({ room, send, mapId }) => {
    for (const id of ['h2', 'h3', 'h4']) if (room.players.has(id)) send(REMOVE, id);
    send(C2S.START_GAME, room.hostId ?? 'h1', { mapId, testField: true });
  },
  stray: {
    [C2S.TEST_FIELD_CMD]: randomCommand,
    [C2S.VEHICLE_ENTER]: ({ ctx, p }) => ({ vehicleId: (p && closestVehicle(ctx, p)?.id) ?? 'veh_1' })
  },
  moods: [wander, joyride, joyride]
};

/** `azarCampo`: el `azar` del Resurgimiento (resurgenceScripts.mjs) en el campo, y el anfitrión escribiendo sin parar. */
export const azarCampo = (seen = {}, seed = 1) =>
  function* (ctx) {
    const rng = createRNG(seed + 7001);
    yield* all(
      azar(seen, seed, {}, FIELD)(ctx),
      (function* () {
        for (;;) {
          yield;
          const { room, send } = ctx;
          if (rng() > 0.06 || !room.testField) continue;
          send(C2S.TEST_FIELD_CMD, room.hostId, randomCommand({ p: room.players.get(room.hostId), rng }));
          seen.typed = (seen.typed ?? 0) + 1;
        }
      })()
    );
  };
