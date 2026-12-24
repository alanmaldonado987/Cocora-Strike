// test/replayRust.test.js
// Las partidas grabadas pasan por el WASM (tools/replay/replayWithRust.mjs): cada paso que da el servidor con stepPlayer
// se repite en Rust sobre una copia y se comparan el estado, los eventos y el vehículo. Fase 1 de docs/MIGRACION_RUST.md.
// Sin el WASM compilado (`npm run wasm`), las que lo usan se saltan.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
// Antes que nada de server/: registra el gancho que cambia el stepPlayer del servidor
import { diffStep, mapHash, replayWithRust } from '../tools/replay/replayWithRust.mjs';
import { findCargo, loggedSimCliente } from '../tools/replay/simLog.mjs';
import { stepPlayer as serverStepPlayer } from '../tools/replay/stepSpy.mjs';
import { generateMap } from '../shared/map/mapRegistry.js';
import { startFerrisEnter } from '../shared/map/ferrisRide.js';
import { createPlayerKinematicState, createStepEvents } from '../shared/physics/playerController.js';
import { createVehicleState } from '../shared/physics/vehicleController.js';
import { PLAYER_INPUT_BUTTONS as B, PLAYER_STATE, SIM_DT } from '../shared/config.js';
import {
  deckRoute,
  doorOffset,
  doorSide,
  openDoor,
  recordScriptedMatch,
  shipTowerDoor,
  startMatch,
  together,
  tourScript,
  until,
  walk
} from './helpers/scriptedMatch.mjs';

const { SYNC_RADIUS } = await import('../client/js/net/wasmSim.js');
const WASM_JS = new URL('../shared/wasm/cocora_wasm.js', import.meta.url);
const CLI = fileURLToPath(new URL('../tools/replay/replayWithRust.mjs', import.meta.url));
const hayWasm = existsSync(WASM_JS);
const SKIP = { skip: !hayWasm && 'sin WASM: npm run wasm' };
const SKIP_NATIVE = { skip: SKIP.skip || (!findCargo() && 'sin cargo en el PATH ni en ~/.cargo/bin') };

/** Graba en una carpeta propia: dos grabaciones del mismo segundo tendrían el mismo nombre. */
const record = (opts) => recordScriptedMatch(mkdtempSync(join(tmpdir(), 'cocorarec-')), opts);

/** Todo igual y todo probado: ningún paso por JS, ningún fallo del WASM y los mapas de Rust y de JS iguales. */
function assertClean(r) {
  assert.equal(r.replay.firstDivergence, null);
  assert.deepEqual([r.replay.inputErrors, r.replay.tickErrors], [0, 0]);
  assert.deepEqual([r.fallbacks, r.failures, r.mismatches, r.first], [0, 0, 0, null]);
  assert.ok(r.maps.length === 1 && r.maps[0].equal);
  assert.equal(r.ok, true);
}

/** Lo que hace el guion en cada mapa, además de caminar, conducir y perder la red. */
const TOURS = {
  cocora: { what: 'a pie, paracaídas, puerta, vehículo y corte de red', plane: true, door: true },
  malecon_rio: { what: 'a pie, paracaídas, puente levadizo, Luna del Río, carro, helicóptero y corte de red', plane: true, malecon: true, ticks: 1120 },
  pueblo_atomico: { what: 'a pie, vehículo y corte de red' },
  carguero: { what: 'a pie, puerta, vehículo y corte de red', door: true }
};

for (const [mapId, tour] of Object.entries(TOURS)) {
  test(`repetir en Rust ${mapId}: ${tour.what}`, SKIP, async () => {
    const seen = {};
    const r = await replayWithRust(await record({ mapId, ticks: tour.ticks, script: tourScript(seen) }));
    // El guion hizo lo que dice el nombre
    assert.equal(seen.finished, true, 'el guion llegó al final');
    assert.ok(seen.jumped && seen.prone, 'saltó y se tumbó');
    assert.ok(seen.vehicleSteps > 200 && seen.vehicleMoved > 2 && seen.leftVehicle, `condujo: ${JSON.stringify(seen)}`);
    assert.ok(seen.movedWhileAway > 1, 'sin red siguió moviéndose con los pasos neutros');
    if (tour.plane) assert.equal(seen.parachuted, true, 'saltó del avión y abrió el paracaídas');
    if (tour.door) assert.ok(seen.doorCrossed && seen.doorOpen, 'cruzó la puerta y quedó abierta');
    if (tour.malecon) {
      assert.deepEqual(seen.basculePhases, ['closed', 'warning', 'raising']);
      assert.ok(seen.stepsWhileRaising > 100 && seen.basculeDistance < 15, 'caminó junto al puente mientras subía');
      assert.deepEqual(seen.ferrisPhases, ['enter', 'in', 'exit'], 'subió a la rueda y se bajó');
      assert.ok(seen.ferrisSteps > 100 && seen.ferrisTravel > 1, `viajó en la cabina: ${seen.ferrisTravel} m`);
      assert.ok(seen.walkedInCabin > 0.3 && seen.satInCabin && seen.stoodInCabin, 'anduvo, se sentó y se levantó');
      assert.ok(seen.flightSteps > 300 && seen.flightHeight > 10 && seen.flightDistance > 5, `voló: ${JSON.stringify(seen)}`);
      assert.equal(seen.jumpedFromHelicopter, true, 'saltó del helicóptero en el aire');
    }

    assertClean(r);
    assert.ok(r.steps > 1500, `${r.steps} pasos`);
    assert.equal(r.maps[0].mapId, mapId);
  });
}

test('dos personas lejos en el carguero: la puerta que abre una está abierta para la otra', SKIP, async () => {
  const seen = {};
  const file = await record({
    mapId: 'carguero',
    ticks: 640,
    *script(ctx) {
      yield* startMatch(ctx, ['A', 'B']);
      const { room } = ctx;
      const [a, b] = ['A', 'B'].map((id) => room.players.get(id));
      const door = shipTowerDoor(room.map, Math.sign(a.x));
      const lane = deckRoute(b, door)[0][0];
      const inside = doorSide(door, 1);
      let isBFar = false;
      yield* together(
        (function* () {
          yield* walk(ctx, 'A', deckRoute(a, door), B.SPRINT);
          yield* until(ctx, 'A', 'B llega a la proa', () => isBFar);
          assert.ok(Math.sign(doorOffset(door, a)) === -1 && door.collider.enabled);
          openDoor(ctx, 'A', door);
          seen.distanceAtOpen = Math.hypot(b.x - door.x, b.z - door.z);
          seen.stepsBeforeOpen = b.lastProcessedSeq;
          // Se aparta sin cruzar: por el vano solo pasa B
          yield* walk(ctx, 'A', [[door.x + 3 * Math.sign(door.x), door.z - 3]]);
        })(),
        (function* () {
          yield* walk(ctx, 'B', [[lane, b.z], [lane, -32]], B.SPRINT);
          isBFar = true;
          yield* until(ctx, 'B', 'A abre la puerta', () => door.isOpen);
          yield* walk(ctx, 'B', deckRoute(b, door), B.SPRINT);
          seen.offsetBefore = doorOffset(door, b);
          yield* walk(ctx, 'B', [inside]);
          seen.offsetAfter = doorOffset(door, b);
        })()
      );
      seen.doorOpen = door.isOpen && door.collider.enabled === false;
      seen.finished = true;
    }
  });
  assert.equal(seen.finished, true, 'el guion llegó al final');
  assert.ok(seen.distanceAtOpen > SYNC_RADIUS, `B estaba a ${seen.distanceAtOpen} m de la puerta`);
  assert.ok(seen.stepsBeforeOpen > 0, 'B ya había dado pasos');
  assert.ok(seen.offsetBefore < -1 && seen.offsetAfter > 0.9, `B cruzó el vano: de ${seen.offsetBefore} a ${seen.offsetAfter}`);
  assert.equal(seen.doorOpen, true);

  const r = await replayWithRust(file);
  assertClean(r);
  assert.ok(r.steps > 1000, `${r.steps} pasos`);

  // Si a Rust no le llega la puerta abierta, B choca con ella allá y se ve: el cruce de arriba sí la prueba
  const deaf = await replayWithRust(file, {
    wrapCore: (SimCliente) => class extends SimCliente {
      ajustar_colisionadores() {}
    }
  });
  assert.ok(deaf.mismatches > 0);
  assert.equal(deaf.first.playerId, 'B');
  assert.equal(deaf.ok, false);
});

/** Una partida de 20 ticks sin entradas. */
const recordIdle = () => record({
  mapId: 'pueblo_atomico',
  ticks: 20,
  *script(ctx) {
    yield* startMatch(ctx, ['h1'], { practice: true });
  }
});

test('sin pasos no aprueba', SKIP, async () => {
  const r = await replayWithRust(await recordIdle());
  assert.equal(r.replay.ticks, 20);
  assert.equal(r.replay.firstDivergence, null);
  assert.deepEqual([r.steps, r.mismatches, r.failures], [0, 0, 0]);
  assert.equal(r.ok, false);
});

test('un paso distinto, un paso que Rust no da y un fallo del WASM no aprueban, y se dice en qué tick', SKIP, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const file = await record({ mapId: 'pueblo_atomico', ticks: 60 });
  /** Repite con un SimCliente que en el paso 57 hace `onStep57`; anota en qué tick fue. */
  const replayTampered = async (onStep57) => {
    let ticksDone = 0;
    let tamperedTick = 0;
    let calls = 0;
    const r = await replayWithRust(file, {
      onTick: (tick) => { ticksDone = tick; },
      wrapCore: (SimCliente) => class extends SimCliente {
        paso(tipos, nums, textos, dt) {
          if (++calls !== 57) return super.paso(tipos, nums, textos, dt);
          tamperedTick = ticksDone + 1;
          return onStep57(() => super.paso(tipos, nums, textos, dt * 1.5));
        }
      }
    });
    return { r, calls, tamperedTick };
  };

  const longer = await replayTampered((step) => step());
  assert.equal(longer.r.replay.firstDivergence, null, 'el jugador de verdad no se altera');
  assert.equal(longer.calls, longer.r.steps, 'todos los pasos pasan por SimCliente');
  assert.deepEqual([longer.r.mismatches, longer.r.fallbacks, longer.r.failures], [1, 0, 0]);
  assert.equal(longer.r.first.tick, longer.tamperedTick);
  assert.equal(longer.r.first.playerId, 'h1');
  assert.match(longer.r.first.path, /^state\./);
  assert.notEqual(longer.r.first.js, longer.r.first.rust);
  assert.equal(longer.r.ok, false);

  const refused = await replayTampered(() => { throw new Error('campo sin puerto'); });
  assert.deepEqual([refused.r.fallbacks, refused.r.failures, refused.r.ok], [1, 0, false]);

  const crashed = await replayTampered(() => { throw new WebAssembly.RuntimeError('unreachable'); });
  assert.deepEqual([crashed.r.failures, crashed.r.ok], [1, false]);
});

// ---------- Lo que devuelve Rust ----------

/** Tipos del registro de salida (T_* de rust/cocora-sim/src/puente.rs). */
const T_AUSENTE = 0;
const T_NULO = 1;
const T_NUM = 2;
const T_BOOL = 3;
/** Los únicos campos que Rust nunca devuelve. */
const NEVER_RETURNED = ['downed', 'shield'];

/** Un paso con todos los campos del puente puestos: conduce, con un paseo en la rueda y los eventos pegajosos. */
function fullStep(map) {
  const y = map.getGroundHeightAt(0, 0);
  const vehicle = { ...createVehicleState('moto', 0, y, 0, 0), id: 'v1', destroyedAt: 0, burnt: false };
  const state = {
    ...createPlayerKinematicState({ x: 0, y, z: 0, state: PLAYER_STATE.VEHICLE, vehicleId: 'v1', seat: 0 }),
    id: 'h1',
    prevParachuteHeld: true,
    parachuteToggleCooldown: 0.5,
    swimClimbT: 0.25,
    ridingAttraction: { ...startFerrisEnter(3, 1, { x: 0, y, z: 0 }, y, 0, 2), destructibleId: 'rueda_1' }
  };
  const eventsOut = { ...createStepEvents(), diveStarted: true, diveLanded: true, climbedOutOfWater: true };
  return [state, { moveX: 0.2, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 }, SIM_DT, map, { reloading: false, eventsOut, vehicle, vaultVehicles: null }];
}

/**
 * Repite una partida sin entradas y da, como si fuera el servidor, un `fullStep` por cada campo de `fields`, con
 * `tamper(tipos, nums, i)` sobre la salida de Rust en la posición de ese campo.
 */
async function replayTamperingFields(file, fields, tamper) {
  const { default: init, SimCliente } = await import(WASM_JS.href);
  const { memory } = await init({ module_or_path: await readFile(new URL('../shared/wasm/cocora_wasm_bg.wasm', import.meta.url)) });
  const names = ['estado', 'eventos', 'vehiculo'].flatMap((group) => SimCliente.campos(group).split(','));
  // (`x` y otros están en el estado y en el vehículo: se piden por posición)
  const targets = fields === 'all' ? names.map((_, i) => i) : fields.map((name) => names.indexOf(name));
  assert.ok(!targets.includes(-1), 'los campos existen');
  const map = generateMap(7, 'pueblo_atomico');
  let target = 0;
  const r = await replayWithRust(file, {
    onTick(tick) {
      if (tick !== 20) return;
      for (target of targets) {
        const step = fullStep(map);
        serverStepPlayer(...step);
        // La sala sigue con el mismo objeto: lo que se anotó no puede cambiar con él
        step[0].ridingAttraction.phase = 'exit';
      }
    },
    wrapCore: (Core) => class extends Core {
      paso(...args) {
        super.paso(...args);
        const size = this.salida_largo();
        assert.equal(size, names.length);
        tamper(new Uint8Array(memory.buffer, this.salida_ptr_tipos(), size), new Float64Array(memory.buffer, this.salida_ptr_nums(), size), target);
      }
    }
  });
  assert.equal(r.steps, targets.length);
  assert.deepEqual([r.fallbacks, r.failures], [0, 0]);
  return { r, names, targets };
}

test('lo que Rust devuelve mal se ve en cualquier campo: ausente o con otro valor', SKIP, async () => {
  const file = await recordIdle();
  const setMissing = (tipos, nums, i) => { tipos[i] = T_AUSENTE; };
  const setOther = (tipos, nums, i) => {
    if (tipos[i] === T_NUM) nums[i] += 1;
    else if (tipos[i] === T_BOOL) nums[i] = 1 - nums[i];
    else tipos[i] = tipos[i] === T_NULO || tipos[i] === T_AUSENTE ? T_NUM : T_NULO;
  };

  const untouched = await replayTamperingFields(file, 'all', () => {});
  assert.equal(untouched.r.first, null);
  assert.equal(untouched.r.ok, true);

  const other = await replayTamperingFields(file, 'all', setOther);
  assert.equal(other.r.mismatches, other.names.length);
  const missing = await replayTamperingFields(file, 'all', setMissing);
  assert.equal(missing.r.mismatches, missing.names.length - NEVER_RETURNED.length);

  // La Luna del Río, que wasmSim.js casi no copia de vuelta
  const phase = await replayTamperingFields(file, ['ridingAttraction.phase'], setOther);
  assert.deepEqual([phase.r.ok, phase.r.first.path, phase.r.first.js], [false, 'state.ridingAttraction.phase', 'enter']);
  const noRide = await replayTamperingFields(file, ['ridingAttraction'], (tipos, nums, i) => {
    for (let k = i; missing.names[k].startsWith('ridingAttraction'); k++) tipos[k] = T_AUSENTE;
  });
  assert.deepEqual([noRide.r.ok, noRide.r.first.path, noRide.r.first.rust], [false, 'state.ridingAttraction', undefined]);
  assert.equal(noRide.r.first.js.phase, 'enter', 'el valor es el de ese paso');
});

test('un error del comparador cuenta como fallo y no llega a la sala', SKIP, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const map = generateMap(7, 'pueblo_atomico');
  let events = null;
  const r = await replayWithRust(await recordIdle(), {
    onTick(tick) {
      if (tick !== 20) return;
      const [state, ...rest] = fullStep(map);
      // Se deja leer al copiar el jugador y falla al comparar
      let reads = 0;
      Object.defineProperty(state, 'trampa', {
        enumerable: true,
        get() {
          if (++reads > 1) throw new Error('no se puede leer');
          return 0;
        }
      });
      events = serverStepPlayer(state, ...rest);
    }
  });
  assert.ok(events, 'el paso de verdad se dio');
  assert.deepEqual([r.steps, r.failures, r.ok], [1, 1, false]);
});

test('si la huella de Rust no se puede leer, el mapa cuenta como distinto', SKIP, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const file = await record({ mapId: 'pueblo_atomico', ticks: 20 });
  const { parse } = JSON;
  t.mock.method(JSON, 'parse', (text, ...rest) => {
    if (text.includes('"mapa":"')) throw new SyntaxError('texto cortado');
    return parse(text, ...rest);
  });
  const r = await replayWithRust(file);
  assert.ok(r.steps > 0);
  assert.equal(r.mismatches, 0);
  assert.equal(r.maps[0].equal, false);
  assert.equal(r.ok, false);
});

test('consola: una grabación dañada sale con 1 y un WASM que no carga con 2, sin traza', SKIP, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cocorarec-'));
  const run = (file, nodeArgs = []) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [...nodeArgs, CLI, file], { encoding: 'utf8' });
    return { status, stdout, stderr };
  };
  const notGzip = join(dir, 'no_es_gzip.cocorarec.gz');
  writeFileSync(notGzip, 'esto no es una grabación');
  const noHeader = join(dir, 'sin_cabecera.cocorarec.gz');
  writeFileSync(noHeader, gzipSync('{"k":"t","t":1}\n'));
  for (const file of [notGzip, noHeader]) {
    const r = run(file);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^FALLA: no se pudo repetir .+\n$/);
  }

  // Un gancho que cambia el WASM por un módulo que no arranca
  const broken = 'data:text/javascript,export default async () => { throw new Error("dañado"); }';
  const hook = `export async function resolve(s, c, next) { const r = await next(s, c); return r.url.endsWith("/shared/wasm/cocora_wasm.js") ? { ...r, url: ${JSON.stringify(broken)}, format: "module" } : r; }`;
  const preload = `import { register } from "node:module"; register(${JSON.stringify(`data:text/javascript,${encodeURIComponent(hook)}`)});`;
  const r = run(notGzip, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`]);
  assert.equal(r.status, 2, r.stderr);
  assert.doesNotMatch(r.stderr, /^\s+at /m, 'sin traza');
});

test('un tick que falla al repetir no aprueba: pudo dejar pasos sin dar', SKIP, async (t) => {
  const file = await record({ mapId: 'pueblo_atomico', ticks: 20 });
  const { GameRoom } = await import('../server/gameRoom.js');
  const { tick } = GameRoom.prototype;
  let calls = 0;
  t.mock.method(GameRoom.prototype, 'tick', function () {
    tick.call(this);
    // (ya terminado: el estado sale igual y solo se nota en la cuenta)
    if (++calls === 10) throw new Error('tick roto');
  });
  const r = await replayWithRust(file);
  assert.deepEqual([r.replay.firstDivergence, r.replay.tickErrors, r.mismatches, r.failures], [null, 1, 0, 0]);
  assert.ok(r.steps > 0);
  assert.equal(r.ok, false);
});

test('una grabación cortada no aprueba: INCOMPLETA, con los ticks que se repitieron', SKIP, async () => {
  const file = await record({ mapId: 'pueblo_atomico', ticks: 40 });
  assert.equal((await replayWithRust(file)).replay.truncated, false);
  const gz = await readFile(file);
  const cut = join(mkdtempSync(join(tmpdir(), 'cocorarec-')), 'cortada.cocorarec.gz');
  writeFileSync(cut, gz.subarray(0, gz.length - 8));
  const r = await replayWithRust(cut);
  // Lo que hay es igual, pero lo que falta no se probó
  assert.deepEqual([r.replay.truncated, r.replay.ticks, r.isEqual, r.ok], [true, 40, true, false]);
  const { status, stdout } = spawnSync(process.execPath, [CLI, cut], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stdout, /^INCOMPLETA: solo se repitieron 40 ticks/m);
  assert.doesNotMatch(stdout, /OK|FALLA/);

  // Casi al principio, como la que deja un servidor que se cierra de golpe; y con una falla, que no se tapa
  const lines = gunzipSync(gz).toString('utf8').trim().split('\n');
  const early = lines.slice(0, lines.findIndex((l) => l.startsWith('{"k":"t","t":11,')));
  writeFileSync(cut, gzipSync(`${early.join('\n')}\n{"k":"t","t"`));
  const short = spawnSync(process.execPath, [CLI, cut], { encoding: 'utf8' });
  assert.equal(short.status, 1);
  assert.match(short.stdout, /^INCOMPLETA: solo se repitieron 10 ticks/m);
  const tampered = early.map((l) => (l.startsWith('{"k":"t","t":5,') ? JSON.stringify({ ...JSON.parse(l), dg: 'otro' }) : l));
  writeFileSync(cut, gzipSync(`${tampered.join('\n')}\n{"k":"t","t"`));
  const bad = spawnSync(process.execPath, [CLI, cut], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^INCOMPLETA y FALLA: /m);
});

// ---------- Rust nativo (--nativo) ----------

test('nativo: el Malecón entero da los mismos pasos en Rust nativo', SKIP_NATIVE, async () => {
  const seen = {};
  const file = await record({ mapId: 'malecon_rio', ticks: 1120, script: tourScript(seen) });
  assert.equal(seen.finished, true, 'el guion llegó al final');
  const r = await replayWithRust(file, { native: true });
  assertClean(r);
  assert.ok(r.steps > 1500, `${r.steps} pasos`);
  assert.deepEqual(r.native, { steps: r.steps, maps: 1, error: null });
});

test('nativo: una salida distinta de la grabada no aprueba, y se dice el paso y el campo', SKIP_NATIVE, async () => {
  const file = await record({ mapId: 'pueblo_atomico', ticks: 60 });
  let calls = 0;
  // La bitácora va por fuera de wrapCore: anota el paso que se pidió y la salida alterada
  const r = await replayWithRust(file, {
    native: true,
    wrapCore: (SimCliente) => class extends SimCliente {
      paso(tipos, nums, textos, dt) {
        super.paso(tipos, nums, textos, ++calls === 57 ? dt * 1.5 : dt);
      }
    }
  });
  assert.match(r.native.error, /paso 57, campo \w+: grabado .+, nativo .+/);
  assert.equal(r.ok, false);
});

test('nativo: un paso que Rust rechaza va en la bitácora, y el nativo también lo rechaza', SKIP_NATIVE, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const map = generateMap(7, 'pueblo_atomico');
  const r = await replayWithRust(await recordIdle(), {
    native: true,
    onTick(tick) {
      if (tick !== 20) return;
      for (const vehicleId of ['v1', {}, 'v1']) {
        const [state, ...rest] = fullStep(map);
        serverStepPlayer({ ...state, vehicleId }, ...rest);
      }
    }
  });
  assert.deepEqual([r.steps, r.fallbacks, r.failures], [3, 1, 0]);
  assert.deepEqual(r.native, { steps: 3, maps: 1, error: null });
  assert.equal(r.ok, false, 'el paso que cayó a JS sigue sin estar probado');
});

/** Un programa de Node que hace de Rust nativo. */
const fakeNative = (code, ...args) => ({ command: process.execPath, args: ['-e', code, ...args] });

test('nativo: si el proceso no arranca, muere, cierra la tubería o responde mal, no aprueba ni se cuelga', { ...SKIP, timeout: 60_000 }, async () => {
  // (varias veces lo que cabe en una tubería)
  const file = await record({ mapId: 'pueblo_atomico', ticks: 120 });
  const readAll = 'process.stdin.resume().on("end", () => {';
  const cases = {
    'no arranca': [{ command: join(tmpdir(), 'no_existe', 'cargo'), args: [] }, /no arrancó/],
    'muere al empezar': [fakeNative('console.error("error: no compila"); process.exit(3)'), /código 3.*no compila/],
    'muere a mitad': [fakeNative('process.stdin.once("data", () => { console.error("se rompió"); process.exit(101); })'), /código 101.*se rompió/],
    'cierra la tubería y sigue vivo': [{ ...fakeNative('require("node:fs").closeSync(0); setInterval(() => {}, 1000)'), stallMs: 1500 }, /tubería/],
    'lee todo y no termina': [{ ...fakeNative('process.stdin.resume(); setInterval(() => {}, 1000)'), stallMs: 1500 }, /1.5 s sin/],
    'sale con 0 sin leer': [fakeNative('process.exit(0)'), /tubería|no dio la cuenta/],
    'otra cuenta': [fakeNative(`${readAll} console.log(JSON.stringify({ mapas: 1, pasos: 5 })); })`), /5 pasos/],
    'no da la cuenta': [fakeNative(`${readAll} console.log("listo"); })`), /listo/]
  };
  for (const [what, [native, message]] of Object.entries(cases)) {
    const r = await replayWithRust(file, { native });
    assertCleanExceptNative(r);
    assert.match(r.native.error ?? 'sin error', message, what);
    assert.equal(r.ok, false, what);
  }
});

/** El WASM no tuvo nada que ver: lo único que impide aprobar es el nativo. */
function assertCleanExceptNative(r) {
  assert.deepEqual([r.replay.firstDivergence, r.fallbacks, r.failures, r.mismatches, r.maps[0].equal], [null, 0, 0, 0, true]);
}

test('nativo: si la repetición lanza a mitad, el proceso no queda vivo', { ...SKIP, timeout: 60_000 }, async () => {
  const file = await record({ mapId: 'pueblo_atomico', ticks: 20 });
  const pidFile = join(mkdtempSync(join(tmpdir(), 'cocorarec-')), 'pid');
  const native = fakeNative('require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)', pidFile);
  const onTick = async (tick) => {
    if (tick !== 10) return;
    while (!existsSync(pidFile) || !readFileSync(pidFile, 'utf8')) await new Promise((resolve) => setTimeout(resolve, 20));
    throw new Error('a mitad');
  };
  await assert.rejects(replayWithRust(file, { native, onTick }), /a mitad/);
  assert.throws(() => process.kill(Number(readFileSync(pidFile, 'utf8')), 0), { code: 'ESRCH' });
});

test('la bitácora anota cada llamada con su formato, en copias propias', () => {
  const calls = [];
  class Core {
    constructor(...args) { calls.push(['new', ...args]); }
    ajustar_colisionadores(...args) { calls.push(['ajustar', ...args]); }
    reloj(...args) { calls.push(['reloj', ...args]); }
    levadizo(...args) { calls.push(['levadizo', ...args]); }
    puente_roto(...args) { calls.push(['puente', ...args]); }
    paso(tipos, nums, textos, dt) {
      calls.push(['paso', dt]);
      if (dt === 0) throw new Error('campo sin puerto');
    }
    salida_tipos() { return Uint8Array.of(2, 4); }
    salida_nums() { return Float64Array.of(-0, 0); }
    salida_textos() { return 'ñ'; }
  }
  const records = [];
  const sim = new (loggedSimCliente(Core, (bytes) => records.push(bytes)))('carguero', 7);
  // Como los de wasmSim.js: vistas de un búfer más grande que se reutiliza
  const ids = new Uint32Array([9, 5, 6, 9]);
  const data = new Float64Array([9, 1, -0, 2.5, 0, 3, 4, 9]);
  sim.ajustar_colisionadores(ids.subarray(1, 3), data.subarray(1, 7));
  sim.reloj(12.5);
  sim.levadizo('raising', NaN, 0.5);
  sim.puente_roto(1, 3, true);
  const tipos = new Uint8Array([9, 2, 4]);
  const nums = new Float64Array([9, 1.5, 0]);
  sim.paso(tipos.subarray(1), nums.subarray(1), 'a\u0001b', 0.5);
  assert.throws(() => sim.paso(tipos.subarray(1), nums.subarray(1), '', 0), /campo sin puerto/);
  for (const buffer of [ids, data, tipos, nums]) buffer.fill(7);

  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const f64 = (...v) => Buffer.concat(v.map((n) => { const b = Buffer.alloc(8); b.writeDoubleLE(n); return b; }));
  const text = (s) => Buffer.concat([u32(Buffer.byteLength(s)), Buffer.from(s)]);
  const expected = [
    [[1], text('carguero'), f64(7), text(mapHash('carguero', 7))],
    [[2], u32(2), u32(5), u32(6), f64(1, -0, 2.5, 0, 3, 4)],
    [[3], f64(12.5)],
    [[4], text('raising'), f64(NaN, 0.5)],
    [[5], u32(1), u32(3), [1]],
    [[6], f64(0.5), u32(2), [2, 4], u32(2), f64(1.5, 0), text('a\u0001b'), [1], u32(2), [2, 4], u32(2), f64(-0, 0), text('ñ')],
    [[6], f64(0), u32(2), [2, 4], u32(2), f64(1.5, 0), text(''), [0]]
  ].map((parts) => Buffer.concat(parts.map((part) => Buffer.from(part))).toString('hex'));
  assert.deepEqual(records.map((bytes) => Buffer.from(bytes).toString('hex')), expected);
  assert.deepEqual(calls.map(([name]) => name), ['new', 'ajustar', 'reloj', 'levadizo', 'puente', 'paso', 'paso'], 'todas llegan al original');
});

test('consola: --nativo se dice en el resumen, y un argumento de más no se ignora', SKIP, async () => {
  const file = await record({ mapId: 'pueblo_atomico', ticks: 20 });
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  const without = run(file);
  assert.equal(without.status, 0, without.stderr);
  assert.match(without.stdout, /^OK: .*Rust nativo sin probar/m);
  assert.equal(run(file, '--natibo').status, 2);
  if (SKIP_NATIVE.skip) return;
  const native = run('--nativo', file);
  assert.equal(native.status, 0, native.stderr);
  assert.match(native.stdout, /^OK: .*Rust nativo: \d+ pasos iguales/m);
});

test('diffStep señala el primer campo distinto', () => {
  const make = () => ({ state: { ...createPlayerKinematicState(), y: 0 }, events: createStepEvents(), vehicle: createVehicleState('moto', 1, 2, 3, 0) });
  /** Un paso igual a `make()` salvo por `change`. */
  const changed = (change) => {
    const b = make();
    change(b);
    return b;
  };
  const a = make();
  assert.equal(diffStep(a, structuredClone(a)), null);
  assert.deepEqual(diffStep(a, changed((b) => { b.state.y = -0; })), { path: 'state.y', js: 0, rust: -0 });
  assert.equal(diffStep(a, changed((b) => { b.state.x = NaN; b.state.vy = 1; })).path, 'state.x');
  assert.equal(diffStep(a, changed((b) => { b.events.landed = true; })).path, 'events.landed');
  assert.equal(diffStep(a, changed((b) => { b.events.vehicle.drowned = true; })).path, 'events.vehicle.drowned');
  assert.equal(diffStep(a, changed((b) => { b.events.diveStarted = true; })).path, 'events.diveStarted');
  assert.equal(diffStep(a, changed((b) => { b.vehicle.steer = 1e-300; })).path, 'vehicle.steer');
  assert.equal(diffStep(a, changed((b) => { b.vehicle = null; })).path, 'vehicle');
  assert.equal(diffStep(a, changed((b) => { b.state.ridingAttraction = { lx: 1 }; })).path, 'state.ridingAttraction');
  // Un campo que stepPlayer escribiera y nadie hubiera llevado a Rust también es una diferencia
  assert.equal(diffStep({ ...a, state: { ...a.state, nuevo: 1 } }, make()).path, 'state.nuevo');
  // Lo que el servidor aún no creó equivale al valor con que nace, y solo a ese
  const { slideTimer, ...withoutSlideTimer } = a.state;
  assert.equal(slideTimer, 0);
  assert.equal(diffStep({ ...a, state: withoutSlideTimer }, make()), null);
  assert.equal(diffStep({ ...a, state: withoutSlideTimer }, changed((b) => { b.state.slideTimer = 0.1; })).path, 'state.slideTimer');
});

test('diffStep compara por dentro el paseo de la Luna del Río', () => {
  const make = (lx) => ({ state: { ...createPlayerKinematicState(), ridingAttraction: { type: 'ferris', lx, lz: 0 } }, events: createStepEvents(), vehicle: null });
  assert.equal(diffStep(make(0.5), make(0.5)), null);
  assert.deepEqual(diffStep(make(0.5), make(0.25)), { path: 'state.ridingAttraction.lx', js: 0.5, rust: 0.25 });
});

test('mapHash cambia con la semilla y con el mapa, y no acepta un mapa que Rust no juega', () => {
  assert.match(mapHash('carguero', 7), /^[0-9a-f]{64}$/);
  assert.equal(mapHash('carguero', 7), mapHash('carguero', 7));
  assert.notEqual(mapHash('carguero', 7), mapHash('carguero', 8));
  assert.throws(() => mapHash('malecon_sur', 7), /malecon_sur/);
});
