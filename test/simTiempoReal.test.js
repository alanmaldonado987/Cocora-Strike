// test/simTiempoReal.test.js
// Por debajo de 20 FPS el jugador local ya no va en cámara lenta (auditoría B7): la simulación local avanza con el tiempo
// real del fotograma (hasta 0.25 s) en pasos fijos de SIM_DT, los efectos siguen con el tope de 0.05 s, y los pasos de
// un fotograma lento llegan todos al servidor (en varios paquetes de 12 como máximo).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { SIM_DT, PLAYER_INPUT_BUTTONS } from '../shared/config.js';
import { MAX_FRAME_DT, MAX_SIM_FRAME_DT, frameDeltas, addSimTime } from '../client/js/core/loop.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { NetworkManager, MAX_INPUT_PACKETS_PER_SEND } = await import('../client/js/net/network.js');
const { predictionMethods } = await import('../client/js/net/prediction.js');
const { sanitizers } = await import('../server/validation.js');
const { C2S } = await import('../shared/protocol.js');
const { stepPlayer } = await import('../shared/physics/playerController.js');

/** Pasos de simulación que da el controlador en `seconds` de juego a `fps` (mismo bucle que controller.update). */
function simulatedSteps(fps, seconds) {
  let accum = 0;
  let steps = 0;
  const frames = Math.round(fps * seconds);
  for (let f = 0; f < frames; f++) {
    const { simDt } = frameDeltas(1 / fps);
    accum = addSimTime(accum, simDt, SIM_DT);
    while (accum >= SIM_DT) {
      accum -= SIM_DT;
      steps++;
    }
  }
  return steps;
}

test('frameDeltas: efectos con el tope de 0.05 s, simulación con el tiempo real hasta 0.25 s', () => {
  assert.deepEqual(frameDeltas(1 / 60), { dt: 1 / 60, simDt: 1 / 60 });
  assert.deepEqual(frameDeltas(0.1), { dt: MAX_FRAME_DT, simDt: 0.1 });
  assert.deepEqual(frameDeltas(0.2), { dt: MAX_FRAME_DT, simDt: 0.2 });
  assert.deepEqual(frameDeltas(3), { dt: MAX_FRAME_DT, simDt: MAX_SIM_FRAME_DT }, 'pestaña en segundo plano: sin espiral');
  assert.deepEqual(frameDeltas(NaN), { dt: 0, simDt: 0 });
  assert.deepEqual(frameDeltas(-1), { dt: 0, simDt: 0 });
});

test('a 60, 30, 20, 10, 5 y 4 FPS el jugador simula 60 pasos por segundo (antes, a 10 FPS solo 30)', () => {
  for (const fps of [60, 30, 20, 10, 5, 4]) {
    const steps = simulatedSteps(fps, 4);
    assert.ok(Math.abs(steps - 240) <= 1, `${fps} FPS: ${steps} pasos en 4 s`);
  }
  // Por debajo de 4 FPS (congelones) se acota: no se recupera el tiempo perdido de golpe
  assert.ok(simulatedSteps(2, 4) <= 8 * 16, 'a 2 FPS, como mucho 15-16 pasos por fotograma');
});

test('el acumulador se acota: un fotograma enorme no encadena una avalancha de pasos', () => {
  let accum = 0;
  accum = addSimTime(accum, 10, SIM_DT);
  assert.ok(accum <= MAX_SIM_FRAME_DT + SIM_DT + 1e-9);
  assert.ok(Math.floor(accum / SIM_DT) <= 16);
  assert.equal(addSimTime(0.01, -5, SIM_DT), 0.01, 'tiempo negativo no resta');
});

test('frameDeltas reutiliza su objeto (se llama en cada fotograma: sin basura)', () => {
  const a = frameDeltas(0.1);
  const b = frameDeltas(0.02);
  assert.equal(a, b);
  assert.deepEqual(b, { dt: 0.02, simDt: 0.02 });
  const own = { dt: 0, simDt: 0 };
  assert.equal(frameDeltas(0.3, own), own);
  assert.deepEqual(own, { dt: MAX_FRAME_DT, simDt: MAX_SIM_FRAME_DT });
});

/** Jugador local de verdad (LocalPlayerController) en el mapa del servidor, con el DOM mínimo que pide al crearse. */
let _room = null;
async function createLocalPlayer() {
  const any = () => new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()),
    apply: () => any(),
    set: () => true,
    construct: () => any()
  });
  globalThis.window ??= { addEventListener() {}, removeEventListener() {}, location: { search: '' }, devicePixelRatio: 1 };
  globalThis.document ??= {
    addEventListener() {},
    removeEventListener() {},
    createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => any() }),
    pointerLockElement: null,
    hidden: false
  };
  const THREE = await import('three');
  const { LocalPlayerController } = await import('../client/js/player/controller.js');
  if (!_room) {
    const { GameRoom } = await import('../server/gameRoom.js');
    const io = { emit() {}, to() { return io; } };
    _room = new GameRoom(io);
    clearInterval(_room.tickInterval);
  }
  const room = _room;
  const el = { addEventListener() {}, removeEventListener() {}, requestPointerLock() {} };
  const c = new LocalPlayerController(new THREE.Scene(), new THREE.PerspectiveCamera(), el, { play() {} });
  Object.assign(c, { active: true, alive: true, state: 'ground', x: 40, z: 10, y: room.map.getFloorBelowY(40, 200, 10), onGround: true });
  return { c, map: room.map, THREE };
}

test('LocalPlayerController: un fotograma lento simula su tiempo real (12 pasos en 0.2 s), el normal lo de siempre', async () => {
  const { c, map } = await createLocalPlayer();
  c.keys.KeyW = true;
  c.update(0.05, map, null, null, [], 0.05);
  assert.equal(c.pendingNetSteps.length, 3, '0.05 s = 3 pasos');
  c.pendingNetSteps.length = 0;
  const z0 = c.z;
  c.update(0.05, map, null, null, [], 0.2); // 5 FPS: dt acotado para efectos, simDt real
  assert.equal(c.pendingNetSteps.length, 12, '0.2 s = 12 pasos (antes, con el tope de 0.05 s, 3)');
  assert.ok(c.z - z0 > 0.5, 'avanza lo que corresponde a 0.2 s');
  c.pendingNetSteps.length = 0;
  c.update(0.05, map, null, null, []); // sin simDt: como antes (dt)
  assert.equal(c.pendingNetSteps.length, 3);
});

test('LocalPlayerController: la corrección de la reconciliación se desvanece con el tiempo real', async () => {
  const { c, map } = await createLocalPlayer();
  c.reconcileOffsetX = 1;
  c.update(0.05, map, null, null, [], 0.2);
  assert.ok(Math.abs(c.reconcileOffsetX - Math.exp(-20 * 0.2)) < 1e-9, `${c.reconcileOffsetX}`);
});

test('LocalPlayerController: puede echarse antes de la primera corrección del servidor', async () => {
  const { c, map } = await createLocalPlayer();
  assert.equal(c.proneLockTimer, 0);
  const input = { seq: 1, buttons: PLAYER_INPUT_BUTTONS.PRONE, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 };
  stepPlayer(c, input, SIM_DT, map, {});
  assert.equal(c.isProne, true);
});

test('LocalPlayerController: la bajada por la rampa del avión cuenta tiempo real', async () => {
  const { c, map, THREE } = await createLocalPlayer();
  const bay = new THREE.Group();
  const base = {
    getActiveCabinBayGroup: () => bay,
    sampleCabinDisembarkLocalPose: () => ({ x: 0, y: 0, z: 0, yaw: 0, phase: 'walk', walkCycle: 0 }),
    getPlaneSmoothAnchor: (x, y, z, out) => (out ?? new THREE.Vector3()).set(0, 200, 0)
  };
  // Lo demás del mundo (cámara del avión): métodos vacíos
  const world = new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => null) });
  Object.assign(c, { state: 'plane', isCabinDisembarking: true, cabinDisembarkTimer: 0, cabinDisembarkDuration: 5 });
  c.update(0.05, map, { x: 0, y: 200, z: 0, yaw: 0 }, world, [], 0.2);
  assert.ok(Math.abs(c.cabinDisembarkTimer - 0.2) < 1e-9, `${c.cabinDisembarkTimer}`);
});

test('main.js pasa el tiempo real del bucle al jugador local', () => {
  // main.js no se puede cargar en Node (arranca el juego entero): se comprueba el cableado en el código
  const main = fs.readFileSync(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.match(main, /localPlayer\.update\(dt, currentMap, planeState, world, net\.getRemoteEntityList\(\), simDt\)/);
  assert.match(main, /createFrameLoop\(\(dt, elapsed, simDt\) =>/);
});

test('un fotograma de 0.25 s (15 pasos) llega entero al servidor, en paquetes válidos de 12 como máximo', () => {
  const sent = [];
  const fakeNet = { channel: { open: false }, lastSendTime: -1e9, socket: { emit: (ev, data) => sent.push([ev, data]) } };
  const player = Object.assign(Object.create(predictionMethods), {
    active: true,
    alive: true,
    state: 'ground',
    yaw: 0.5,
    pitch: 0,
    pendingNetSteps: []
  });
  for (let seq = 1; seq <= 15; seq++) player.pendingNetSteps.push({ seq, moveX: 0, moveZ: 1, yaw: 0.5, pitch: 0, buttons: 0, equipped: 'fists' });
  NetworkManager.prototype.sendPlayerState.call(fakeNet, player);
  assert.equal(sent.length, 2);
  assert.ok(MAX_INPUT_PACKETS_PER_SEND >= 2);
  const seqs = [];
  for (const [ev, data] of sent) {
    assert.equal(ev, C2S.PLAYER_INPUT);
    const clean = sanitizers[C2S.PLAYER_INPUT](data);
    assert.ok(clean.steps, 'el servidor acepta el paquete');
    seqs.push(...clean.steps.map((s) => s.seq));
  }
  assert.deepEqual(seqs, Array.from({ length: 15 }, (_, i) => i + 1));
  assert.equal(player.pendingNetSteps.length, 0);

  // A ritmo normal (2 pasos cada 33 ms) sigue saliendo un solo paquete
  sent.length = 0;
  fakeNet.lastSendTime = -1e9;
  player.pendingNetSteps.push({ seq: 16, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 }, { seq: 17, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 });
  NetworkManager.prototype.sendPlayerState.call(fakeNet, player);
  assert.equal(sent.length, 1);

  // En el avión (sin pasos) se manda la mirada una vez
  sent.length = 0;
  fakeNet.lastSendTime = -1e9;
  player.state = 'plane';
  NetworkManager.prototype.sendPlayerState.call(fakeNet, player);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1].steps, undefined);
});

test('predicción y servidor coinciden tras un fotograma de 0.25 s: el servidor simula los 15 pasos (sin corrección)', async () => {
  const { GameRoom } = await import('../server/gameRoom.js');
  const { stepPlayer } = await import('../shared/physics/playerController.js');
  const io = { emit() {}, to() { return io; } };
  const room = new GameRoom(io);
  clearInterval(room.tickInterval);
  room.phase = 'playing';
  const p = room.createFreshParticipant('p1', 'Lento');
  const x = 40;
  const z = 10;
  Object.assign(p, { alive: true, state: 'ground', x, z, y: room.map.getFloorBelowY(x, 200, z), onGround: true });
  room.players.set('p1', p);

  // Cliente: un fotograma de 0.25 s = 15 pasos predichos con la misma física
  const client = Object.assign(Object.create(predictionMethods), { ...p, active: true, pendingNetSteps: [] });
  let accum = addSimTime(0, frameDeltas(0.25).simDt, SIM_DT);
  let seq = 0;
  while (accum >= SIM_DT - 1e-9) {
    accum -= SIM_DT;
    const cmd = { seq: ++seq, moveX: 0, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 };
    stepPlayer(client, cmd, SIM_DT, room.map, {});
    client.pendingNetSteps.push(cmd);
  }
  assert.equal(seq, 15);

  // Red: los paquetes que manda sendPlayerState, por el saneado del servidor
  const fakeNet = { channel: { open: false }, lastSendTime: -1e9, socket: { emit: (ev, data) => room.handlePlayerInput('p1', sanitizers[ev](data)) } };
  NetworkManager.prototype.sendPlayerState.call(fakeNet, client);
  assert.equal(p.inputQueue.length, 15, 'ningún paso se pierde');

  // Servidor: consume a ritmo de tiempo real (3 por tick más el crédito)
  for (let tick = 0; tick < 8 && (p.lastProcessedSeq || 0) < 15; tick++) room.runQueuedInputSteps(p);
  assert.equal(p.lastProcessedSeq, 15);
  assert.ok(Math.hypot(p.x - client.x, p.z - client.z) < 1e-6, `misma posición (servidor ${p.x},${p.z} / cliente ${client.x},${client.z})`);
  assert.ok(Math.hypot(p.x - x, p.z - z) > 0.5, 'se movió de verdad');
});
