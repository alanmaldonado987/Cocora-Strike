// test/maleconAttractions.test.js
// Atracciones del Gran Malecón que se usan: el puente levadizo manejado desde su caseta (sube con aviso, cierra el paso,
// baja solo o desde la caseta) y la rueda Luna del Río (subir abajo, dar la vuelta, bajar al llegar abajo).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/gameRoom.js';
import { PLAYER_STATE, MOVE_MODE, SIM_DT } from '../shared/config.js';
import { stepPlayer } from '../shared/physics/playerController.js';
import {
  getFerrisCabinPose,
  ferrisCabinBoardable,
  ferrisLocalToWorld,
  ferrisWorldToLocal,
  ferrisPhaseSec,
  ferrisRideDoorOpen,
  FERRIS_PLATFORM,
  FERRIS_RIDE
} from '../shared/mapData.js';
import { resimulateFromServer } from '../shared/physics/reconcile.js';
import { TICK_DT } from '../server/room/constants.js';
import { sanitizers } from '../server/validation.js';
import { C2S } from '../shared/protocol.js';
import * as L from '../shared/map/maleconSouthLayout.js';
import * as U from '../shared/map/maleconUnified.js';
import { MALECON_DATA } from '../shared/map/maleconData.data.js';

function createFakeIo() {
  const events = [];
  const io = {
    events,
    emit(name, data) {
      events.push({ name, data });
    },
    to() {
      return io;
    }
  };
  return io;
}

/** Una sola sala del Gran Malecón para todas las pruebas (armar el mapa unido tarda). */
let shared = null;
function maleconRoom() {
  if (!shared) shared = buildRoom(['h1', 'h2']);
  const { room, ps } = shared;
  for (const p of ps) {
    p.state = PLAYER_STATE.GROUND;
    p.alive = true;
    p.ridingAttraction = null;
  }
  room.map.southContext.bascule = L.createBasculeControl();
  room.map.southContext.basculeLastCmdAt = undefined;
  room.attractionClockSec = 0;
  room.map.updateSouthClock(0);
  return shared;
}

function buildRoom(ids) {
  const io = createFakeIo();
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  for (const id of ids) room.addHumanPlayer({ id, emit() {} }, id);
  room.startGame({ practice: true, mapId: 'malecon_rio' });
  const ps = ids.map((id) => {
    const p = room.players.get(id);
    p.state = PLAYER_STATE.GROUND;
    p.alive = true;
    return p;
  });
  return { io, room, p: ps[0], ps };
}

/** Avanza el reloj de atracciones como el tick (sin correr todo el tick). */
function advance(room, sec) {
  room.attractionClockSec += sec;
  room.map.updateSouthClock(room.attractionClockSec);
}

/** Centro del tablero del batiente (en mundo) en el mapa unido: el sector Sur va reflejado a lo largo de la avenida. */
function basculeDeckPoint() {
  const south = U.UNIFIED_SEGMENTS.find((sg) => sg.key === 'south');
  const bat = L.SOUTH_CANALS.find((c) => c.bascule);
  const gcx = U.segmentToGlobalCx(south, bat.cx);
  const cz = L.sampleRoadProfileCz(MALECON_DATA.sectors.south.roadProfile, bat.cx) + south.shift[1];
  return [(gcx - cz) * Math.SQRT1_2, (gcx + cz) * Math.SQRT1_2];
}

test('validación: el puente levadizo acepta subir/bajar desde la caseta y nada más', () => {
  const v = sanitizers[C2S.PLAYER_INTERACT_ATTRACTION];
  assert.deepEqual(v({ attraction: 'bascule', action: 'raise' }), { attraction: 'bascule', action: 'raise', cabinIndex: 1 });
  assert.equal(v({ attraction: 'bascule', action: 'enter' }), null);
  assert.equal(v({ attraction: 'ferris', action: 'raise' }), null);
});

test('puente levadizo: mando con aviso, sube, se queda arriba y baja solo tras un rato (o desde la caseta)', () => {
  const C = L.BASCULE_CONTROL;
  const ctrl = L.createBasculeControl();
  assert.equal(L.basculeControlState(ctrl, 500).passable, true, 'sin orden queda abajo para siempre');
  assert.equal(L.commandBascule(ctrl, 10, 'lower'), false, 'bajarlo abajo no hace nada');
  assert.equal(L.commandBascule(ctrl, 10, 'raise'), true);
  let st = L.basculeControlState(ctrl, 12);
  assert.equal(st.phase, L.BASCULE_PHASE.WARNING);
  assert.equal(st.barriersDown, true, 'las plumas bajan antes de subir');
  assert.equal(st.passable, true, 'durante el aviso aún se pasa');
  st = L.basculeControlState(ctrl, 10 + C.warning + C.raising / 2);
  assert.equal(st.phase, L.BASCULE_PHASE.RAISING);
  assert.ok(st.angle > 0.1 && st.angle < C.maxAngle);
  st = L.basculeControlState(ctrl, 10 + C.warning + C.raising + 1);
  assert.equal(st.phase, L.BASCULE_PHASE.OPEN);
  assert.equal(st.passable, false);
  // Nadie lo maneja: baja solo
  st = L.basculeControlState(ctrl, 10 + C.warning + C.raising + C.autoLowerSec + C.lowering + 0.5);
  assert.equal(st.phase, L.BASCULE_PHASE.CLOSED);
  assert.equal(st.passable, true);
  // Bajarlo a medio subir parte del ángulo actual (sin saltos)
  const c2 = L.createBasculeControl();
  L.commandBascule(c2, 0, 'raise');
  const t = C.warning + C.raising * 0.6;
  const before = L.basculeControlState(c2, t).angle;
  assert.equal(L.commandBascule(c2, t, 'lower'), true);
  assert.ok(Math.abs(L.basculeControlState(c2, t).angle - before) < 1e-9);
  assert.equal(L.basculeControlState(c2, t + C.lowering + 0.1).phase, L.BASCULE_PHASE.CLOSED);
  // Cancelar durante el aviso: vuelve abajo de una
  const c3 = L.createBasculeControl();
  L.commandBascule(c3, 0, 'raise');
  L.commandBascule(c3, 2, 'lower');
  assert.equal(L.basculeControlState(c3, 2.1).phase, L.BASCULE_PHASE.CLOSED);
});

test('puente levadizo en la partida: se maneja desde la caseta, cierra el paso, quien está encima cae y vuelve a bajar', () => {
  const { io, room, ps } = maleconRoom(['h1', 'h2']);
  const [op, walker] = ps;
  const cab = room.map.basculeCabinWorld;
  assert.ok(cab, 'el mapa unido trae la caseta del puente');
  const deck = basculeDeckPoint();
  assert.ok(Math.hypot(deck[0] - cab.x, deck[1] - cab.z) < 50, 'la caseta queda junto al batiente');
  assert.ok(room.map.getGroundHeightAt(deck[0], deck[1], 2) > 0, 'abajo se pasa');
  const groundAt = (x, z) => room.map.getTerrainHeightAt(x, z);

  // Lejos de la caseta: no hace nada
  op.x = cab.x + 30;
  op.z = cab.z;
  op.y = groundAt(op.x, op.z);
  room.handleInteractAttraction('h1', { attraction: 'bascule', action: 'raise' });
  assert.equal(room.map.southContext.bascule.phase, L.BASCULE_PHASE.CLOSED);

  // Junto a la caseta: arranca el aviso y lo sabe toda la sala (con el estado del mando)
  const [ux, uz] = L.corridorToWorldXZ(0, cab.hw + 1);
  op.x = cab.x + ux;
  op.z = cab.z + uz;
  op.y = groundAt(op.x, op.z);
  assert.ok(L.nearBasculeCabin(cab, op.x, op.z));
  io.events.length = 0;
  room.handleInteractAttraction('h1', { attraction: 'bascule', action: 'raise' });
  assert.equal(room.map.southContext.bascule.phase, L.BASCULE_PHASE.WARNING);
  const msg = io.events.find((e) => e.name === 'attraction_state');
  assert.ok(msg?.data?.bascule, 'se manda el mando del puente');
  assert.equal(msg.data.bascule.phase, L.BASCULE_PHASE.WARNING);

  // Alguien sobre el tablero: durante el aviso aún hay suelo
  walker.x = deck[0];
  walker.z = deck[1];
  walker.y = room.map.getGroundHeightAt(deck[0], deck[1], 2);
  advance(room, 1);
  assert.ok(room.map.getGroundHeightAt(deck[0], deck[1], 2) > 0);

  // Sube: el paso se cierra y el de encima queda sobre el agua del caño
  advance(room, L.BASCULE_CONTROL.warning + L.BASCULE_CONTROL.raising);
  assert.equal(room.map.southContext.basculeState().phase, L.BASCULE_PHASE.OPEN);
  assert.ok(room.map.getGroundHeightAt(deck[0], deck[1], 2) < -1.5, 'el tablero levantado deja el hueco');
  assert.equal(room.map.isInWater(deck[0], -1.5, deck[1]), true, 'cae al caño');

  // Quien entra a mitad de partida recibe el estado
  const snap = room.serializeAttractionState();
  assert.equal(L.basculeControlState(snap.bascule, snap.elapsedSec).phase, L.BASCULE_PHASE.OPEN);

  // Lo baja desde la caseta (pasado el medio segundo entre órdenes)
  advance(room, 1);
  room.handleInteractAttraction('h1', { attraction: 'bascule', action: 'lower' });
  assert.equal(room.map.southContext.basculeState().phase, L.BASCULE_PHASE.LOWERING);
  advance(room, L.BASCULE_CONTROL.lowering + 0.2);
  assert.equal(room.map.southContext.basculeState().passable, true);
  assert.ok(room.map.getGroundHeightAt(deck[0], deck[1], 2) > 0, 'vuelve el suelo');

  // Lo vuelven a subir y nadie lo baja: baja solo
  advance(room, 1);
  room.handleInteractAttraction('h1', { attraction: 'bascule', action: 'raise' });
  advance(room, L.BASCULE_CONTROL.warning + L.BASCULE_CONTROL.raising + L.BASCULE_CONTROL.autoLowerSec + L.BASCULE_CONTROL.lowering + 0.5);
  assert.equal(room.map.southContext.basculeState().phase, L.BASCULE_PHASE.CLOSED);
  assert.ok(room.map.getGroundHeightAt(deck[0], deck[1], 2) > 0);
});

/** Cabina más cercana a abordar (la que está abajo) en el reloj actual. */
function boardableCabin(room) {
  const ferris = room.map.attractions.ferris;
  for (let i = 1; i <= ferris.cabins.length; i++) {
    if (ferrisCabinBoardable(ferris, i, room.attractionClockSec)) return i;
  }
  return null;
}

/** Deja a p en la losa, frente a la puerta de una cabina de abajo; devuelve su número. */
function atCabinDoor(room, p, lx = 0.4, lz = 1.9) {
  const ferris = room.map.attractions.ferris;
  let idx = 0;
  for (let k = 0; k < 40 && !idx; k++) {
    // Recién llegada a la losa: da tiempo de subir y volver a bajar
    for (let i = 1; i <= ferris.cabins.length; i++) if (ferrisCabinBoardable(ferris, i, room.attractionClockSec) && ferrisCabinBoardable(ferris, i, room.attractionClockSec + 9)) idx = i;
    if (!idx) advance(room, 0.5);
  }
  assert.ok(idx, 'siempre llega una cabina abajo');
  const at = ferrisLocalToWorld(ferris, getFerrisCabinPose(ferris, idx, room.attractionClockSec), lx, lz);
  p.x = at.x;
  p.z = at.z;
  p.y = room.map.getGroundHeightAt(at.x, at.z, 1);
  p.vx = p.vy = p.vz = 0;
  p.onGround = true;
  p.prevJumpHeld = false;
  return idx;
}

let seq = 1;
/** Un tick del servidor con las teclas puestas (3 pasos y la atracción). */
function tick(room, p, move = [0, 0], buttons = 0) {
  advance(room, TICK_DT);
  for (let k = 0; k < Math.round(TICK_DT / SIM_DT); k++) stepPlayer(p, { seq: seq++, moveX: move[0], moveZ: move[1], yaw: 0, pitch: 0, buttons }, SIM_DT, room.map);
  room.updatePlayerAttractionRide(p, TICK_DT);
}

function board(room, p, id = 'h1') {
  const idx = atCabinDoor(room, p);
  room.handleInteractAttraction(id, { attraction: 'ferris', action: 'enter', cabinIndex: idx });
  assert.equal(p.ridingAttraction?.phase, 'enter');
  for (let k = 0; k < 100 && p.ridingAttraction?.phase === 'enter'; k++) tick(room, p);
  assert.equal(p.ridingAttraction?.phase, 'in');
  return idx;
}

const localOf = (room, p) => {
  const f = room.map.attractions.ferris;
  return ferrisWorldToLocal(f, getFerrisCabinPose(f, p.ridingAttraction.cabinIndex, room.attractionClockSec), p.x, p.z);
};

test('Luna del Río: las cabinas pasan por encima de la losa y la losa es piso', () => {
  const { room } = maleconRoom();
  const ferris = room.map.attractions.ferris;
  const bottom = ferris.pivotWorld[1] - ferris.radius - 2.51; // fondo del marco del piso en el GLB
  assert.ok(bottom > FERRIS_PLATFORM.top + 0.03, `el fondo de la cabina (${bottom.toFixed(2)}) no toca la losa`);
  const c = { x: ferris.pivotWorld[0], z: ferris.pivotWorld[2] };
  for (const [a, b] of [[0, 0], [2.4, 1.9], [-2.4, 1.9], [2.4, -1.9], [0, 1.75]]) {
    const w = ferrisLocalToWorld(ferris, c, a, b);
    assert.equal(room.map.getGroundHeightAt(w.x, w.z, 1), FERRIS_PLATFORM.top, `losa en ${a}, ${b}`);
  }
  for (const [a, b] of [[0, 2.9], [3.4, 0], [-2.9, -2.6]]) {
    const w = ferrisLocalToWorld(ferris, c, a, b);
    assert.ok(room.map.getGroundHeightAt(w.x, w.z, 1) < 0.3, 'fuera de la losa no hay piso invisible');
  }
});

test('Luna del Río: camina hasta la puerta, entra sin saltos y la puerta se abre y se cierra', () => {
  const { room, p } = maleconRoom();
  const ferris = room.map.attractions.ferris;
  const high = ((boardableCabin(room) || 1) + 11) % ferris.cabins.length + 1;
  atCabinDoor(room, p);
  room.handleInteractAttraction('h1', { attraction: 'ferris', action: 'enter', cabinIndex: high });
  assert.ok(!p.ridingAttraction, 'no se sube a una cabina en lo alto');
  const back = atCabinDoor(room, p, 0, -1.6);
  room.handleInteractAttraction('h1', { attraction: 'ferris', action: 'enter', cabinIndex: back });
  assert.ok(!p.ridingAttraction, 'por detrás no hay puerta');

  const idx = atCabinDoor(room, p);
  room.handleInteractAttraction('h1', { attraction: 'ferris', action: 'enter', cabinIndex: idx });
  const ride = p.ridingAttraction;
  let opened = false;
  let maxStep = 0;
  while (ride.phase === 'enter') {
    const b = { x: p.x, y: p.y, z: p.z };
    tick(room, p);
    maxStep = Math.max(maxStep, Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z));
    const open = ferrisRideDoorOpen(ride, room.attractionClockSec);
    opened ||= open;
    if (ride.phase === 'enter' && Math.abs(localOf(room, p).lz - 0.6) < 0.3) assert.ok(open, 'cruza el umbral con la puerta abierta');
  }
  assert.ok(opened && !ferrisRideDoorOpen(ride, room.attractionClockSec), 'se abre al entrar y queda cerrada');
  assert.ok(maxStep < 0.3, `entra caminando, sin aparecer adentro (${maxStep.toFixed(2)} m en un tick)`);
});

test('Luna del Río: adentro se mueve entre las paredes, se sienta, se levanta y no cae', () => {
  const { room, p } = maleconRoom();
  const ferris = room.map.attractions.ferris;
  const idx = board(room, p);
  const R = FERRIS_RIDE;
  for (const move of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const b = localOf(room, p);
    for (let k = 0; k < 40; k++) {
      tick(room, p, move);
      const l = localOf(room, p);
      assert.ok(Math.abs(l.lx) <= R.limX + 1e-6 && l.lz >= R.minZ - 1e-6 && l.lz <= R.maxZ + 1e-6, 'no atraviesa el vidrio');
      assert.ok(Math.abs(p.y - getFerrisCabinPose(ferris, idx, room.attractionClockSec).riderY) < 1e-6, 'sobre el piso de la cabina');
    }
    const a = localOf(room, p);
    assert.ok(Math.hypot(a.lx - b.lx, a.lz - b.lz) > 0.1, 'se mueve');
    assert.ok([MOVE_MODE.WALK, MOVE_MODE.IDLE].includes(p.moveMode), p.moveMode);
  }
  tick(room, p, [0, 0], 1);
  for (let k = 0; k < 20; k++) tick(room, p, [1, 0], 1); // mantener la tecla no lo levanta; sentado no camina
  assert.equal(p.moveMode, MOVE_MODE.SEATED);
  assert.ok(Math.abs(localOf(room, p).lz - R.seatZ) < 1e-6, 'en la banca');
  tick(room, p);
  for (let k = 0; k < 20; k++) tick(room, p, [0, 0], k ? 0 : 1);
  assert.equal(p.moveMode, MOVE_MODE.IDLE, 'de pie');
  assert.ok(localOf(room, p).lz >= R.minZ - 1e-6);
});

test('Luna del Río: la repetición del cliente da el mismo lugar dentro de la cabina', () => {
  const { room, p } = maleconRoom();
  board(room, p);
  const local = { ...p, ridingAttraction: { ...p.ridingAttraction, clock: room.attractionClockSec } };
  const snap = { ...p };
  const steps = Array.from({ length: 12 }, (_, i) => ({ seq: 9000 + i, moveX: 1, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }));
  for (const s of steps) stepPlayer(local, s, SIM_DT, room.map);
  const before = { ...local.ridingAttraction };
  const probe = resimulateFromServer({}, snap, null, local, steps, room.map);
  assert.ok(Math.hypot(probe.ridingAttraction.lx - before.lx, probe.ridingAttraction.lz - before.lz) < 1e-6);
  assert.deepEqual(local.ridingAttraction, before, 'la repetición no toca el viaje de verdad');
});

test('Luna del Río: da la vuelta, en lo alto no se baja y abajo sale caminando a la losa', () => {
  const { room, p } = maleconRoom();
  const ferris = room.map.attractions.ferris;
  const idx = board(room, p);
  const half = Math.PI / ferris.angularSpeed;
  for (let t = 0; t < half; t += TICK_DT * 20) {
    advance(room, TICK_DT * 19);
    tick(room, p);
  }
  assert.ok(p.y > 18, `arriba se ve el malecón (y=${p.y.toFixed(1)})`);
  room.handleInteractAttraction('h1', { attraction: 'ferris', action: 'exit' });
  assert.equal(p.ridingAttraction?.phase, 'in', 'en lo alto no se baja');
  for (let k = 0; k < 400 && !ferrisCabinBoardable(ferris, idx, room.attractionClockSec); k++) {
    advance(room, 0.45);
    tick(room, p);
  }
  room.handleInteractAttraction('h1', { attraction: 'ferris', action: 'exit' });
  assert.equal(p.ridingAttraction?.phase, 'exit');
  assert.ok(ferrisPhaseSec(p.ridingAttraction) < 2);
  let maxStep = 0;
  for (let k = 0; k < 100 && p.ridingAttraction; k++) {
    const b = { x: p.x, y: p.y, z: p.z };
    tick(room, p);
    maxStep = Math.max(maxStep, Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z));
  }
  assert.ok(!p.ridingAttraction, 'se bajó');
  assert.ok(maxStep < 0.3, `sale caminando (${maxStep.toFixed(2)})`);
  assert.ok(Math.abs(p.y - room.map.getGroundHeightAt(p.x, p.z, p.y + 0.3)) < 0.02, 'de pie en el suelo');
});

test('Luna del Río: caben dos por cabina, cada uno en su puesto', () => {
  const { room, p } = maleconRoom();
  const p2 = room.players.get('h2');
  const idx = atCabinDoor(room, p);
  atCabinDoor(room, p2, -0.4);
  room.handleInteractAttraction('h1', { attraction: 'ferris', action: 'enter', cabinIndex: idx });
  room.handleInteractAttraction('h2', { attraction: 'ferris', action: 'enter', cabinIndex: idx });
  assert.equal(p2.ridingAttraction?.cabinIndex, idx);
  assert.notEqual(p.ridingAttraction.slot, p2.ridingAttraction.slot);
  const riders = room.serializeAttractionState().riders;
  assert.equal(riders.h2.phase, 'enter', 'los demás lo reciben');
});

test('Luna del Río: al morir o reaparecer ya no sigue pegado a la cabina', () => {
  const { room, p } = maleconRoom();
  const ferris = room.map.attractions.ferris;
  p.ridingAttraction = { type: 'ferris', cabinIndex: 1, destructibleId: ferris.parentDestructibleId };
  p.alive = false;
  room.updatePlayerAttractionRide(p, TICK_DT);
  assert.equal(p.ridingAttraction, null);
});
