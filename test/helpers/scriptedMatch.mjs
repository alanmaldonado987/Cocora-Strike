// test/helpers/scriptedMatch.mjs
// Partidas guionizadas que se graban como las de verdad (server/recording): las usan las pruebas de tools/replay.
// Un guion es un generador: manda mensajes de jugador y cada `yield` deja correr un tick. Lee la sala para decidir (dónde
// está la puerta, si ya cayó), pero solo la cambia con mensajes, y por eso la repetición sale igual.
//
// server/ se importa al grabar y no arriba: replayWithRust.mjs tiene que registrar antes su gancho de módulos.

import { readFile } from 'node:fs/promises';
import { clearTimeout } from 'node:timers';
import { URL } from 'node:url';
import { C2S } from '../../shared/protocol.js';
import { GAME_PHASE, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE, SIM_DT, WATER_LEVEL, WORLD_HALF } from '../../shared/config.js';
import { isScenarioMapId } from '../../shared/maps.js';
import { BASCULE_CONTROL, BASCULE_PHASE, SOUTH_CANALS, corridorToWorldXZ, sampleRoadProfileCz } from '../../shared/map/maleconSouthLayout.js';
import { FERRIS_RIDE, ferrisCabinBoardable, ferrisLocalToWorld, getFerrisCabinPose } from '../../shared/map/ferrisRide.js';
import { UNIFIED_SEGMENTS, segmentToGlobalCx } from '../../shared/map/maleconUnified.js';
import { MALECON_DATA } from '../../shared/map/maleconData.data.js';

/** Operaciones de conexión (ROOM_OP de server/roomInputs.js, que aquí no se puede importar arriba). */
const JOIN = 'op:join';
const AWAY = 'op:away';
const RESUME = 'op:resume';

const TICK_MS = 50;
const TICKS_PER_SEC = 1000 / TICK_MS;
/** Pasos de 1/60 s que manda el cliente en cada tick de 50 ms. */
const STEPS_PER_TICK = Math.round(TICK_MS / 1000 / SIM_DT);
/** Ticks que se espera como mucho a que pase algo; si no pasa, el guion falla en vez de grabar otra cosa. */
const WAIT_TICKS = 420;
/** Distancia (m) al centro de la hoja desde la que se empieza y se termina de cruzar una puerta. */
const DOOR_STAND = 1.4;
/** Banda libre de la cubierta del Carguero, a cada lado de los contenedores (|x|, m). */
const SHIP_LANE_X = 13.2;
/** Segundos que la cabina de la Luna del Río debe seguir abajo al subirse. */
const FERRIS_VISIT_SEC = 9;

/**
 * @typedef {object} ScriptContext
 * @property {string} mapId
 * @property {any} room la sala que se graba (solo para leer)
 * @property {(ev: string, id: string, data?: any) => void} send manda un mensaje, saneado como en vivo
 * @property {(id: string, step?: { moveX?: number, moveZ?: number, yaw?: number, buttons?: number }) => void} move los
 *   pasos de un tick con la misma entrada
 */

/**
 * Graba una partida guionizada.
 * @param {string} dir
 * @param {{ mapId: string, ticks?: number, script?: (ctx: ScriptContext) => Generator<void, void, void>,
 *   physics?: 'legacy' | 'rapier', seed?: number, navFrom?: number, burst?: number,
 *   onEmit?: (tick: number, to: null | string[], ev: string, data: any) => void }} opts physics: rayos sin Rapier (rápido) o con él, como
 *   en vivo; seed: azar de la sala; navFrom: tick desde el que los bots tienen malla de navegación (sin él, nunca);
 *   burst: ticks seguidos en cada vuelta, como tras un atasco (el guion avanza una vez por vuelta y solo el último manda
 *   instantánea); onEmit: cada aviso, como en replayRecording
 * @returns {Promise<string>} ruta de la grabación
 */
export async function recordScriptedMatch(dir, { mapId, ticks = 800, script = tourScript(), physics = 'legacy', seed = 77, navFrom, burst = 1, onEmit }) {
  const { GameRoom } = await import('../../server/gameRoom.js');
  const { applyRoomInput } = await import('../../server/roomInputs.js');
  const { sanitizers } = await import('../../server/validation.js');
  const { createReplayNav, offlineIo, replaySocket } = await import('../../tools/replay/replayMatch.mjs');
  if (physics === 'rapier') {
    const { initPhysicsEngine } = await import('../../shared/physics/rapierWorld.js');
    await initPhysicsEngine({ loadAsset: (rel) => readFile(new URL(`../../client/assets/models/${rel}`, import.meta.url)) });
  }
  let ms = 1_700_000_000_000;
  let done = 0;
  const note = onEmit && ((to, ev, data) => onEmit(done + 1, to, ev, data));
  const io = offlineIo(note);
  const room = new GameRoom(io, { randomSeed: seed, clock: () => ms });
  clearTimeout(room.tickInterval);
  // En vivo, el fallo de un bot se registra y la partida sigue; una partida de guion no debe tener ninguno
  room.logTickError = (err) => {
    throw err;
  };
  const hasNav = navFrom !== undefined;
  const nav = hasNav ? await createReplayNav() : null;
  if (nav) room.enableNavigation(nav);
  room.startRecording(dir, { header: { physics, nav: hasNav } });

  const seqs = new Map();
  const send = (ev, id, data = null) => {
    const clean = sanitizers[ev] ? sanitizers[ev](data) : data;
    if (sanitizers[ev] && clean === null) throw new Error(`guion: mensaje inválido ${ev}`);
    room.input(ev, id, clean, () => applyRoomInput(room, ev, id, clean, replaySocket(id, note)));
  };
  const move = (id, { moveX = 0, moveZ = 0, yaw = 0, buttons = 0 } = {}) => {
    const steps = [];
    for (let k = 0; k < STEPS_PER_TICK; k++) {
      const seq = (seqs.get(id) ?? 0) + 1;
      seqs.set(id, seq);
      steps.push({ seq, moveX, moveZ, yaw, pitch: 0, buttons });
    }
    send(C2S.PLAYER_INPUT, id, { yaw, pitch: 0, steps });
  };

  const run = script({ mapId, room, send, move });
  try {
    for (let i = 0; i < ticks; i++) {
      ms += TICK_MS;
      if (i % burst === 0) run.next();
      room._emitWorldTick = i % burst === burst - 1;
      await nav?.deliver(room, room.phase === GAME_PHASE.PLAYING && i + 1 >= navFrom);
      room.tick();
      done++;
    }
  } finally {
    nav?.dispose();
  }
  const file = await room.stopRecording();
  if (!file) throw new Error('la grabación falló');
  return file;
}

// ---------- Piezas de los guiones ----------

/** Corre varios guiones a la vez, uno por persona, hasta que acaben todos. */
export function* together(...parts) {
  const running = new Set(parts);
  for (;;) {
    for (const part of running) if (part.next().done) running.delete(part);
    if (running.size === 0) return;
    yield;
  }
}

/** Entran las personas, la primera empieza la partida y cada una avisa que ya armó el mapa. */
export function* startMatch({ mapId, send }, ids, options = {}) {
  for (const id of ids) send(JOIN, id, { name: id });
  send(C2S.START_GAME, ids[0], { mapId, botCount: 0, ...options });
  yield;
  for (const id of ids) send(C2S.MAP_READY, id);
  yield;
}

/** La misma entrada durante `ticks` ticks. */
export function* hold({ move }, id, ticks, step) {
  for (let i = 0; i < ticks; i++) {
    move(id, step);
    yield;
  }
}

/** Manda `step` hasta que se cumpla la condición; falla si no se cumple a tiempo. */
export function* until({ move }, id, what, isDone, step) {
  for (let i = 0; !isDone(); i++) {
    if (i === WAIT_TICKS) throw new Error(`guion: no pasó «${what}»`);
    move(id, step);
    yield;
  }
}

/** Camina por los puntos [x, z]; falla si no llega a alguno. */
export function* walk(ctx, id, points, buttons = 0) {
  const p = ctx.room.players.get(id);
  for (const [x, z] of points) {
    for (let i = 0; Math.hypot(x - p.x, z - p.z) > 0.45; i++) {
      if (i === WAIT_TICKS) throw new Error(`guion: ${id} no llegó a ${x}, ${z}: quedó en ${p.x}, ${p.y}, ${p.z}`);
      const yaw = Math.atan2(x - p.x, z - p.z);
      ctx.move(id, { moveX: Math.sin(yaw), moveZ: Math.cos(yaw), yaw, buttons });
      yield;
    }
  }
}

/** Dónde pararse en el lado `side` (1 o -1) de la puerta: [x, z]. */
export function doorSide(door, side) {
  const d = side * DOOR_STAND;
  return door.axis === 'z' ? [door.x, door.z + d] : [door.x + d, door.z];
}

/** Distancia con signo de `p` al plano de la hoja: el signo dice de qué lado está. */
export function doorOffset(door, p) {
  return door.axis === 'z' ? p.z - door.z : p.x - door.x;
}

/** Abre la puerta con su mensaje; falla si el servidor no la abrió. */
export function openDoor({ send }, id, door) {
  if (door.isOpen) throw new Error(`guion: ${door.id} ya estaba abierta`);
  send(C2S.PLAYER_INTERACT_DOOR, id, { doorId: door.id });
  if (!door.isOpen) throw new Error(`guion: ${id} no abrió ${door.id}`);
}

/** La puerta de la torre del Carguero que da a la cubierta por la banda `side` (1 o -1). */
export function shipTowerDoor(map, side) {
  const door = map.doors.find((d) => d.axis === 'z' && d.y === map.ship.deckY && d.z < 60 && Math.sign(d.x) === side);
  if (!door) throw new Error('guion: el barco no tiene la puerta de la torre');
  return door;
}

/** Avión, caída libre y paracaídas hasta quedar de pie. */
function* parachute(ctx, id, seen) {
  const p = ctx.room.players.get(id);
  ctx.send(C2S.PLAYER_JUMP, id);
  yield* until(ctx, id, 'salir del avión', () => p.state === PLAYER_STATE.SKYDIVING);
  yield* until(ctx, id, 'abrir el paracaídas', () => p.state === PLAYER_STATE.PARACHUTING, { moveX: 0.4, moveZ: -1, yaw: 0.3 });
  yield* until(ctx, id, 'aterrizar', () => p.state === PLAYER_STATE.GROUND, { moveX: -0.6, moveZ: 0.8, yaw: 1 });
  seen.parachuted = true;
}

/** A pie: correr, saltar, deslizarse, agacharse, apuntar, tumbarse, arrastrarse y cubrirse. Anota las posturas. */
function* gestures(ctx, id, seen) {
  const p = ctx.room.players.get(id);
  const there = { moveX: 0.3, moveZ: 0.9, yaw: 0.32 };
  const back = { moveX: -0.3, moveZ: -0.9, yaw: -2.8 };
  const parts = [
    [8, { ...there, buttons: B.SPRINT }],
    [2, { ...there, buttons: B.SPRINT | B.JUMP }],
    [14, { ...back, buttons: B.SPRINT }],
    [2, { ...back, buttons: B.SPRINT | B.SLIDE }],
    [14, back],
    [2, { ...there, buttons: B.CROUCH }],
    [6, { ...there, buttons: B.ADS }],
    [2, { buttons: B.PRONE }],
    [16, there],
    [2, { buttons: B.PRONE }],
    [14, back],
    [2, { ...back, buttons: B.COVER }],
    [4, back]
  ];
  for (const [ticks, step] of parts) {
    for (let i = 0; i < ticks; i++) {
      ctx.move(id, step);
      yield;
      if (!p.onGround) seen.jumped = true;
      if (p.isProne) seen.prone = true;
    }
  }
}

/** Un sitio seco, parejo y despejado, buscado en anillos desde (x, z). */
export function openSpot(map, x, z) {
  const clear = 9;
  const heightAt = (dx, dz) => map.getTerrainHeightAt(dx, dz);
  for (let r = 0; r < 260; r += 10) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const sx = Math.round(x + r * Math.cos(a));
      const sz = Math.round(z + r * Math.sin(a));
      if (Math.max(Math.abs(sx), Math.abs(sz)) > (map.worldHalf ?? WORLD_HALF) - 60) continue;
      const h = heightAt(sx, sz);
      if (h < (map.waterLevel ?? WATER_LEVEL) + 0.5) continue;
      const sides = [heightAt(sx + clear, sz), heightAt(sx - clear, sz), heightAt(sx, sz + clear), heightAt(sx, sz - clear)];
      if (sides.some((s) => Math.abs(s - h) > 0.8)) continue;
      if (map.colliders.queryNear(sx, sz, clear).some((c) => c.enabled !== false && c.maxY > h + 0.3)) continue;
      return { x: sx, z: sz };
    }
  }
  throw new Error('guion: no hay un sitio despejado');
}

/** Pide un vehículo ya montado, lo conduce y se baja. */
function* ride(ctx, id, type, seen) {
  const p = ctx.room.players.get(id);
  ctx.send(C2S.DEV_SPAWN_VEHICLE, id, { type, ride: true });
  const veh = ctx.room.vehicles.get(p.vehicleId);
  if (!veh) throw new Error('guion: no se subió al vehículo');
  const from = { x: veh.x, z: veh.z };
  const firstSeq = p.lastProcessedSeq;
  yield* hold(ctx, id, 30, { moveZ: 1, moveX: 0.4 });
  yield* hold(ctx, id, 15, { moveZ: 1, moveX: -0.6, buttons: B.SPRINT });
  yield* hold(ctx, id, 25, { moveZ: -1 });
  yield* hold(ctx, id, 20, {});
  if (p.state !== PLAYER_STATE.VEHICLE) throw new Error('guion: se cayó del vehículo');
  seen.vehicleSteps = p.lastProcessedSeq - firstSeq;
  seen.vehicleMoved = Math.hypot(veh.x - from.x, veh.z - from.z);
  ctx.send(C2S.VEHICLE_EXIT, id);
  yield* hold(ctx, id, 10, {});
  seen.leftVehicle = p.state === PLAYER_STATE.GROUND;
}

/** Corte de red en pleno salto: el servidor da pasos neutros hasta que la persona vuelve. */
function* networkCut(ctx, id, seen) {
  const p = ctx.room.players.get(id);
  yield* hold(ctx, id, 4, { moveX: 1, yaw: 1.5, buttons: B.SPRINT });
  yield* hold(ctx, id, 1, { moveX: 1, yaw: 1.5, buttons: B.SPRINT | B.JUMP });
  ctx.send(AWAY, id);
  const from = { x: p.x, y: p.y, z: p.z };
  for (let i = 0; i < 25; i++) yield;
  seen.movedWhileAway = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
  ctx.send(RESUME, id, {});
}

/** Abre una puerta, la cruza y vuelve. */
function* crossDoor(ctx, id, door, seen) {
  const p = ctx.room.players.get(id);
  const side = Math.sign(doorOffset(door, p));
  openDoor(ctx, id, door);
  yield* walk(ctx, id, [doorSide(door, -side)]);
  seen.doorCrossed = Math.sign(doorOffset(door, p)) === -side;
  yield* walk(ctx, id, [doorSide(door, side)]);
  seen.doorOpen = door.isOpen && door.collider.enabled === false;
}

/** ¿Cabe alguien de pie en (x, z), con los pies en `y`? */
function isFree(map, x, y, z) {
  const r = 0.4;
  return !map.colliders.queryNear(x, z, r).some((c) => {
    if (c.enabled === false || c.maxY < y + 0.4 || c.minY > y + 1.7) return false;
    const dx = Math.max(c.minX ?? c.x - c.r, Math.min(c.maxX ?? c.x + c.r, x)) - x;
    const dz = Math.max(c.minZ ?? c.z - c.r, Math.min(c.maxZ ?? c.z + c.r, z)) - z;
    return Math.hypot(dx, dz) < r;
  });
}

/** Valle: la puerta de una casa a ras de piso, con sitio a los dos lados. */
function* houseDoor(ctx, id, seen) {
  const { map } = ctx.room;
  const door = map.doors.find((d) => !d.shutter && !d.isBalcony && [1, -1].every((side) => {
    const [x, z] = doorSide(d, side);
    const floor = map.getGroundHeightAt(x, z, map.getTerrainHeightAt(x, z) + 0.6);
    return Math.abs(floor - d.y) < 0.1 && isFree(map, x, d.y, z);
  }));
  if (!door) throw new Error('guion: ninguna casa tiene una puerta a ras de piso');
  const [x, z] = doorSide(door, 1);
  ctx.send(C2S.DEV_TELEPORT, id, { x, z });
  yield* hold(ctx, id, 4, {});
  yield* crossDoor(ctx, id, door, seen);
}

/** Carguero: por la banda hasta la puerta de la torre (el teletransporte de práctica no conoce la cubierta). */
function* towerDoor(ctx, id, seen) {
  const p = ctx.room.players.get(id);
  const door = shipTowerDoor(ctx.room.map, Math.sign(p.x));
  yield* walk(ctx, id, deckRoute(p, door), B.SPRINT);
  yield* crossDoor(ctx, id, door, seen);
}

/** Puntos por la cubierta desde `p` hasta el lado de afuera de la puerta de la torre: sale a la banda y sigue derecho. */
export function deckRoute(p, door) {
  const x = Math.sign(door.x) * SHIP_LANE_X;
  return [[x, p.z], [x, door.z - 3], [door.x, door.z - 3], doorSide(door, -1)];
}

/** Sube el puente levadizo desde su caseta y camina por el tablero mientras se mueve. */
function* raiseBascule(ctx, id, seen) {
  const { room, send } = ctx;
  const p = room.players.get(id);
  const south = room.map.southContext;
  const cabin = room.map.basculeCabinWorld;
  const [ux, uz] = corridorToWorldXZ(0, cabin.hw + 1);
  send(C2S.DEV_TELEPORT, id, { x: cabin.x + ux, z: cabin.z + uz });
  yield* hold(ctx, id, 3, {});
  seen.basculePhases = [south.basculeState().phase];
  send(C2S.PLAYER_INTERACT_ATTRACTION, id, { attraction: 'bascule', action: 'raise' });
  // Camina junto a la caseta durante el aviso y pasa al tablero poco antes de que suba
  yield* hold(ctx, id, BASCULE_CONTROL.warning * TICKS_PER_SEC - 15, { moveX: 0.1, moveZ: 0.1 });
  const [x, z] = basculeDeckPoint();
  send(C2S.DEV_TELEPORT, id, { x, z });
  seen.stepsWhileRaising = 0;
  seen.basculeDistance = 0;
  for (let i = 0; i < 100; i++) {
    const seq = p.lastProcessedSeq;
    ctx.move(id, i % 40 < 20 ? { moveX: 0.7, moveZ: 0.7 } : { moveX: -0.7, moveZ: -0.7 });
    yield;
    const { phase } = south.basculeState();
    if (phase !== seen.basculePhases.at(-1)) seen.basculePhases.push(phase);
    if (phase !== BASCULE_PHASE.RAISING) continue;
    seen.stepsWhileRaising += p.lastProcessedSeq - seq;
    seen.basculeDistance = Math.max(seen.basculeDistance, Math.hypot(p.x - x, p.z - z));
  }
}

/** Luna del Río: sube a una cabina que acaba de bajar, camina adentro, se sienta, se levanta y se baja. */
function* rideFerris(ctx, id, seen) {
  const { room, send } = ctx;
  const p = room.players.get(id);
  const { ferris } = room.map.attractions;
  const isDown = (cabin, later) => ferrisCabinBoardable(ferris, cabin, room.attractionClockSec + later);
  const cabins = ferris.cabins.map((_, i) => i + 1);
  // Con tiempo para subir, andar y bajarse antes de que se vaya
  const findCabin = () => cabins.find((cabin) => isDown(cabin, 0) && isDown(cabin, FERRIS_VISIT_SEC));
  yield* until(ctx, id, 'baja una cabina', () => findCabin() !== undefined);
  const cabinIndex = findCabin();
  const front = ferrisLocalToWorld(ferris, getFerrisCabinPose(ferris, cabinIndex, room.attractionClockSec), 0.4, FERRIS_RIDE.outZ);
  send(C2S.DEV_TELEPORT, id, { x: front.x, z: front.z });
  send(C2S.PLAYER_INTERACT_ATTRACTION, id, { attraction: 'ferris', action: 'enter', cabinIndex });
  const ride = p.ridingAttraction;
  if (!ride) throw new Error('guion: no se subió a la Luna del Río');
  seen.ferrisPhases = [ride.phase];
  const notePhase = () => {
    if (ride.phase !== seen.ferrisPhases.at(-1)) seen.ferrisPhases.push(ride.phase);
    return ride.phase;
  };
  yield* until(ctx, id, 'entrar a la cabina', () => notePhase() === 'in');
  const from = { x: p.x, y: p.y, z: p.z };
  const firstSeq = p.lastProcessedSeq;
  const inside = { lx: ride.lx, lz: ride.lz };
  yield* hold(ctx, id, 12, { moveX: 0.8, moveZ: 0.5 });
  seen.walkedInCabin = Math.hypot(ride.lx - inside.lx, ride.lz - inside.lz);
  yield* hold(ctx, id, 2, { buttons: B.JUMP });
  yield* hold(ctx, id, 20, {});
  seen.satInCabin = ride.seated;
  yield* hold(ctx, id, 2, { buttons: B.JUMP });
  yield* hold(ctx, id, 20, { moveX: -0.5, moveZ: -0.8 });
  seen.stoodInCabin = !ride.seated;
  seen.ferrisSteps = p.lastProcessedSeq - firstSeq;
  seen.ferrisTravel = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
  send(C2S.PLAYER_INTERACT_ATTRACTION, id, { attraction: 'ferris', action: 'exit', cabinIndex });
  yield* until(ctx, id, 'bajarse de la cabina', () => notePhase() === 'exit' && !p.ridingAttraction);
}

/** Despega en helicóptero, vuela, salta en el aire y baja en paracaídas. */
function* flyHelicopter(ctx, id, seen) {
  const p = ctx.room.players.get(id);
  ctx.send(C2S.DEV_SPAWN_VEHICLE, id, { type: 'helicopter', ride: true });
  const veh = ctx.room.vehicles.get(p.vehicleId);
  if (!veh) throw new Error('guion: no se subió al helicóptero');
  const from = { x: veh.x, y: veh.y, z: veh.z };
  const firstSeq = p.lastProcessedSeq;
  yield* hold(ctx, id, 90, { buttons: B.JUMP });
  yield* hold(ctx, id, 25, { moveZ: 1, moveX: 0.6, buttons: B.SPRINT });
  yield* hold(ctx, id, 8, { moveZ: -1, buttons: B.CROUCH });
  seen.flightSteps = p.lastProcessedSeq - firstSeq;
  seen.flightHeight = veh.y - from.y;
  seen.flightDistance = Math.hypot(veh.x - from.x, veh.z - from.z);
  ctx.send(C2S.VEHICLE_EXIT, id);
  seen.jumpedFromHelicopter = p.state === PLAYER_STATE.SKYDIVING;
  yield* until(ctx, id, 'aterrizar tras el helicóptero', () => p.state === PLAYER_STATE.GROUND, { moveX: 0.2 });
}

/** Centro del tablero del levadizo en el mapa unido: [x, z]. */
export function basculeDeckPoint() {
  const south = UNIFIED_SEGMENTS.find((s) => s.key === 'south');
  const canal = SOUTH_CANALS.find((c) => c.bascule);
  const cx = segmentToGlobalCx(south, canal.cx);
  const cz = sampleRoadProfileCz(MALECON_DATA.sectors.south.roadProfile, canal.cx) + south.shift[1];
  return [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
}

/**
 * El guion de una persona en Práctica: (avión y paracaídas), a pie, lo que se mueve en ese mapa (una puerta o el puente
 * levadizo y la Luna del Río), vehículo (en el Malecón, también el helicóptero) y corte de red. Lo que pasó queda en `seen`, para que la prueba compruebe que el guion lo hizo.
 * @param {Record<string, any>} [seen]
 */
export function tourScript(seen = {}) {
  return function* (ctx) {
    const id = 'h1';
    yield* startMatch(ctx, [id], { practice: true });
    const { map } = ctx.room;
    const p = ctx.room.players.get(id);
    const isScenario = isScenarioMapId(ctx.mapId);
    if (p.state === PLAYER_STATE.PLANE) {
      yield* parachute(ctx, id, seen);
      ctx.send(C2S.DEV_TELEPORT, id, openSpot(map, p.x, p.z));
    }
    yield* gestures(ctx, id, seen);
    if (ctx.mapId === 'malecon_rio') {
      yield* raiseBascule(ctx, id, seen);
      yield* rideFerris(ctx, id, seen);
    } else if (ctx.mapId === 'cocora') yield* houseDoor(ctx, id, seen);
    else if (ctx.mapId === 'carguero') yield* towerDoor(ctx, id, seen);
    if (!isScenario) ctx.send(C2S.DEV_TELEPORT, id, openSpot(map, p.x, p.z));
    yield* hold(ctx, id, 4, {});
    yield* ride(ctx, id, isScenario ? 'moto' : 'tesla_m3', seen);
    if (ctx.mapId === 'malecon_rio') {
      yield* flyHelicopter(ctx, id, seen);
      ctx.send(C2S.DEV_TELEPORT, id, openSpot(map, p.x, p.z));
    }
    yield* networkCut(ctx, id, seen);
    seen.finished = true;
    // Hasta el final de la grabación, dando vueltas
    for (let i = 0; ; i++) {
      ctx.move(id, { moveX: Math.sin(i / 15), moveZ: Math.cos(i / 15), yaw: i / 15, buttons: i % 30 === 0 ? B.JUMP : 0 });
      yield;
    }
  };
}
