// test/wasmSim.test.js
// client/js/net/wasmSim.js: el paso del jugador con el WASM (SimCliente de rust/cocora-wasm) da lo mismo que stepPlayer,
// con el estado del cliente, el mapa cambiado, la reconciliación y la sombra. Fase 1f-1 de docs/MIGRACION_RUST.md.
// Sin el WASM compilado (`npm run wasm`), las pruebas se saltan.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import { SIM_DT, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE, MOVE_MODE, FLAT_TEST_MAP_SEED } from '../shared/config.js';
import { createRNG } from '../shared/math.js';
import { generateMap } from '../shared/map/mapRegistry.js';
import { destroyContainers } from '../shared/map/containers.js';
import { BRIDGE_SECTIONS, bridgeSectionCuts, resetBridgeDamage, setBridgeSectionBroken } from '../shared/map/bridges.js';
import { startFerrisEnter, getFerrisCabinPose } from '../shared/map/ferrisRide.js';
import { VEHICLE_TYPES } from '../shared/vehicles.js';
import { createPlayerKinematicState, createStepEvents, stepPlayer } from '../shared/physics/playerController.js';
import { createVehicleState } from '../shared/physics/vehicleController.js';
import { capturePredictionCarry, resimulateFromServer } from '../shared/physics/reconcile.js';
import { recorridoSim, SEMILLA_RECORRIDO } from '../tools/rust/recorridoSim.mjs';
import { recorridoVehiculos, SEMILLA_VEHICULOS } from '../tools/rust/recorridoVehiculos.mjs';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);
const { loadWasmSim, createWasmSim, ABSENT_AS_DEFAULT, SYNC_RADIUS } = await import('../client/js/net/wasmSim.js');
const { predictionMethods, simWasmModeFromUrl } = await import('../client/js/net/prediction.js');
const { createWasmReport } = await import('../client/js/net/wasmReport.js');

const URL_WASM = new URL('../shared/wasm/cocora_wasm.js', import.meta.url);
const hayWasm = existsSync(URL_WASM);
const SKIP = { skip: !hayWasm && 'sin WASM: npm run wasm' };

/** El módulo de wasmSim.js con los bytes del .wasm (en Node no hay `fetch` de archivos). */
async function cargar() {
  const bytes = await readFile(new URL('../shared/wasm/cocora_wasm_bg.wasm', import.meta.url));
  const wasm = await loadWasmSim(URL_WASM.href, bytes);
  assert.ok(wasm, 'el WASM carga');
  return wasm;
}

/** Mapas ya generados (el Valle y el Malecón tardan): las pruebas que los cambian usan uno propio. */
const mapas = new Map();
function mapa(id, seed) {
  const k = `${id} ${seed}`;
  if (!mapas.has(k)) mapas.set(k, generateMap(seed, id));
  return mapas.get(k);
}

/** Un tipo de vehículo de tierra (sin `flight`). */
const TIERRA = Object.keys(VEHICLE_TYPES).find((k) => !VEHICLE_TYPES[k].flight);

/** Entradas al azar, como las del teclado, para `n` pasos. */
function entradas(semilla, n) {
  const rng = createRNG(semilla);
  const lista = [];
  for (let i = 0; i < n; i++) {
    let buttons = 0;
    if (rng() < 0.2) buttons |= B.JUMP;
    if (rng() < 0.4) buttons |= B.SPRINT;
    if (rng() < 0.15) buttons |= B.CROUCH;
    if (rng() < 0.1) buttons |= B.PRONE;
    lista.push({ seq: i, buttons, moveX: rng() * 2 - 1, moveZ: rng() * 2 - 1, yaw: rng() * 6 - 3, pitch: rng() - 0.5 });
  }
  return lista;
}

test('wasmSim: el orden de los colisionadores de Rust es el de allColliders, con enabled, minY y maxY iguales bit a bit', SKIP, async () => {
  const wasm = await cargar();
  for (const [id, seed] of [['cocora', 202699], ['cocora', FLAT_TEST_MAP_SEED], ['malecon_rio', 202699], ['carguero', 7], ['pueblo_atomico', 7]]) {
    const map = mapa(id, seed);
    const sim = new wasm.SimCliente(id, seed);
    const rust = sim.colisionadores();
    sim.free();
    const todos = map.colliders.allColliders;
    assert.equal(rust.length, 3 * todos.length, `${id}: cantidad de colisionadores`);
    for (let i = 0; i < todos.length; i++) {
      const c = todos[i];
      const js = [c.enabled === false ? 0 : 1, c.minY, c.maxY];
      for (let k = 0; k < 3; k++) {
        assert.ok(Object.is(rust[3 * i + k], js[k]), `${id}: colisionador ${i} (${c.type} ${c.tag}), valor ${k}: Rust ${rust[3 * i + k]}, JS ${js[k]}`);
      }
    }
  }
});

test('wasmSim: los recorridos por el puente dan las mismas líneas que stepPlayer, sin pasos en JS', SKIP, async (t) => {
  const wasm = await cargar();
  for (const [id, seed] of [['cocora', 202699], ['cocora', FLAT_TEST_MAP_SEED], ['carguero', 7]]) {
    const map = mapa(id, seed);
    // (el tiempo de cada paso solo: el recorrido también calcula la huella de cada uno)
    let msJs = 0;
    const pasoJs = (...a) => {
      const t0 = performance.now();
      const ev = stepPlayer(...a);
      msJs += performance.now() - t0;
      return ev;
    };
    const js = recorridoSim(map, SEMILLA_RECORRIDO, false, { paso: pasoJs }).lineas;
    const sim = createWasmSim(wasm, map);
    assert.ok(sim, `${id}: se crea`);
    const rust = recorridoSim(map, SEMILLA_RECORRIDO, false, { paso: sim.step }).lineas;
    assert.deepEqual(rust, js, `${id}: líneas del recorrido`);
    assert.equal(sim.stats.fallbacks, 0, `${id}: pasos en JS`);
    assert.equal(sim.stats.failures, 0, `${id}: fallos`);
    assert.equal(sim.stats.steps, js.length, `${id}: pasos`);
    t.diagnostic(`${id}: ${js.length} pasos; stepPlayer ${(1000 * msJs / js.length).toFixed(1)} µs/paso, WASM con el puente ${(1000 * sim.stats.ms / js.length).toFixed(1)} µs/paso`);
    sim.free();
  }
  const map = mapa('malecon_rio', 202699);
  const js = recorridoVehiculos(map, SEMILLA_VEHICULOS).lineas;
  const sim = createWasmSim(wasm, map);
  const t0 = performance.now();
  const rust = recorridoVehiculos(map, SEMILLA_VEHICULOS, false, { paso: sim.step }).lineas;
  const msWasm = performance.now() - t0;
  assert.deepEqual(rust, js, 'malecon_rio: líneas del recorrido de vehículos');
  assert.equal(sim.stats.fallbacks, 0, 'malecon_rio: pasos en JS');
  assert.equal(sim.stats.failures, 0, 'malecon_rio: fallos');
  assert.ok(sim.stats.steps > 0);
  t.diagnostic(`malecon_rio vehículos: ${sim.stats.steps} pasos por el puente en ${msWasm.toFixed(0)} ms`);
  sim.free();
});

test('wasmSim: los valores del cliente (downed en segundos, shield booleano, claves que faltan, paseo con más claves) dan lo mismo que stepPlayer', SKIP, async (t) => {
  const avisos = t.mock.method(console, 'warn', () => {});
  const wasm = await cargar();
  const map = mapa('pueblo_atomico', 7);
  const sim = createWasmSim(wasm, map);
  const y = map.getGroundHeightAt(0, 0);
  for (const conPaseo of [false, true]) {
    const a = createPlayerKinematicState({ x: 0, y, z: 0, onGround: true });
    a.downed = 12.5;
    a.shield = true;
    delete a.swimClimbT;
    if (conPaseo) {
      a.ridingAttraction = { ...startFerrisEnter(3, 1, { x: 0, y, z: 0 }, y, 0, 2), clock: 41.25, destructibleId: 'rueda_1' };
      a.ridingAttraction.phase = 'in';
    }
    const b = structuredClone(a);
    const paseo = a.ridingAttraction;
    const evA = createStepEvents();
    const evB = createStepEvents();
    for (const input of entradas(11, 50)) {
      sim.step(a, input, SIM_DT, map, { eventsOut: evA });
      stepPlayer(b, input, SIM_DT, map, { eventsOut: evB });
    }
    assert.deepEqual(a, b, `estado tras 50 pasos${conPaseo ? ' en la rueda' : ''}`);
    assert.deepEqual(evA, evB, 'eventos');
    if (conPaseo) {
      assert.equal(a.ridingAttraction, paseo, 'el mismo objeto del paseo');
      assert.equal(paseo.clock, 41.25);
      assert.equal(paseo.destructibleId, 'rueda_1');
    }
  }
  assert.equal(sim.stats.fallbacks, 0);
  // Un estado que no está en PLAYER_STATE: ese paso lo da stepPlayer
  const a = createPlayerKinematicState({ x: 0, y, z: 0, onGround: true, state: 'otro' });
  const b = structuredClone(a);
  const input = entradas(12, 1)[0];
  const evA = sim.step(a, input, SIM_DT, map);
  const evB = stepPlayer(b, input, SIM_DT, map);
  assert.equal(sim.stats.fallbacks, 1);
  assert.deepEqual(a, b);
  assert.deepEqual(evA, evB);
  assert.equal(avisos.mock.callCount(), 1, 'un aviso del paso por JS');
  assert.match(String(avisos.mock.calls[0].arguments.join(' ')), /state: valor desconocido/);
  sim.free();
});

test('wasmSim: el mapa cambiado antes y después de crearlo da lo mismo que stepPlayer', SKIP, async () => {
  const wasm = await cargar();
  const map = generateMap(7, 'carguero');
  const todos = map.colliders.allColliders;
  const rng = createRNG(5);
  const apagar = () => {
    for (let k = 0; k < 200; k++) todos[Math.floor(rng() * todos.length)].enabled = false;
  };
  destroyContainers(map, [0, 3]);
  apagar();
  const sim = createWasmSim(wasm, map);
  apagar();
  sim.syncMap(map);
  const rust = recorridoSim(map, SEMILLA_RECORRIDO, false, { paso: sim.step }).lineas;
  const js = recorridoSim(map, SEMILLA_RECORRIDO).lineas;
  assert.deepEqual(rust, js, 'carguero: líneas del recorrido');
  assert.equal(sim.stats.fallbacks + sim.stats.failures, 0);
  sim.free();

  // Malecón: el reloj de atracciones después de crearlo (el puente levadizo y la rueda se mueven)
  const malecon = mapa('malecon_rio', 202699);
  const simM = createWasmSim(wasm, malecon);
  const antes = simM.core.colisionadores();
  malecon.updateSouthClock(37.5);
  // El reloj ya movió las piezas en Rust, antes de copiar nada: las alturas y el encendido son los de JS
  const despues = simM.core.colisionadores();
  const todosM = malecon.colliders.allColliders;
  let movidos = 0;
  for (let i = 0; i < todosM.length; i++) {
    const c = todosM[i];
    const js = [c.enabled === false ? 0 : 1, c.minY, c.maxY];
    for (let k = 0; k < 3; k++) assert.ok(Object.is(despues[3 * i + k], js[k]), `colisionador ${i} (${c.tag}), valor ${k}, con el reloj en 37,5 s`);
    if (!Object.is(antes[3 * i + 1], despues[3 * i + 1])) movidos++;
  }
  assert.ok(movidos > 0, 'el reloj mueve piezas');
  simM.syncMap(malecon);
  const rustM = recorridoVehiculos(malecon, SEMILLA_VEHICULOS, false, { paso: simM.step }).lineas;
  const jsM = recorridoVehiculos(malecon, SEMILLA_VEHICULOS).lineas;
  assert.deepEqual(rustM, jsM, 'malecon_rio: líneas con el reloj en 37,5 s');
  assert.equal(simM.stats.fallbacks + simM.stats.failures, 0);
  simM.free();
});

test('wasmSim: los tramos rotos de un puente del Valle, antes y después de crearlo, dan lo mismo que stepPlayer', SKIP, async () => {
  const wasm = await cargar();
  const map = generateMap(202699, 'cocora');
  const bi = 0;
  const br = map.bridges[bi];
  const cortes = bridgeSectionCuts(br.x, br.sectionLen);
  const centro = (/** @type {number} */ k) => (cortes[k] + cortes[k + 1]) / 2;
  const quieto = { buttons: 0, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 };
  /** Cae sobre el centro de cada tramo y luego cruza el puente; cada paso, igual a stepPlayer. */
  const recorrer = (/** @type {any} */ sim, /** @type {string} */ nombre) => {
    const salidas = [];
    for (let k = 0; k < BRIDGE_SECTIONS; k++) salidas.push({ x: centro(k), pasos: 60, input: quieto });
    salidas.push({ x: cortes[0] + 0.5, pasos: 150, input: { buttons: B.SPRINT, moveX: 1, moveZ: 0, yaw: -Math.PI / 2, pitch: 0 } });
    for (const { x, pasos, input } of salidas) {
      const a = createPlayerKinematicState({ x, y: br.deckY + 3, z: br.z, onGround: false });
      const b = structuredClone(a);
      const evA = createStepEvents();
      const evB = createStepEvents();
      for (let i = 0; i < pasos; i++) {
        sim.syncMap(map, a.x, a.z);
        sim.step(a, { ...input, seq: i }, SIM_DT, map, { eventsOut: evA });
        stepPlayer(b, { ...input, seq: i }, SIM_DT, map, { eventsOut: evB });
        assert.deepEqual(a, b, `${nombre}: desde x = ${x.toFixed(2)}, paso ${i}`);
        assert.deepEqual(evA, evB, `${nombre}: eventos desde x = ${x.toFixed(2)}, paso ${i}`);
      }
      if (input !== quieto) assert.ok(a.x > cortes[2], `${nombre}: el cruce pasa del tramo 1 (x = ${a.x})`);
    }
    assert.equal(sim.stats.fallbacks + sim.stats.failures, 0, `${nombre}: pasos en JS o fallos`);
  };
  const entero = map.getGroundHeightAt(centro(1), br.z, br.deckY + 3);

  // Roto antes de crearlo (quien entra con un puente ya volado)
  setBridgeSectionBroken(map, bi, 1, true);
  setBridgeSectionBroken(map, bi, 2, true);
  assert.ok(map.getGroundHeightAt(centro(1), br.z, br.deckY + 3) < entero - 1, 'el tramo roto no tiene tablero');
  const simA = createWasmSim(wasm, map);
  recorrer(simA, 'roto antes');
  simA.free();

  // Roto después, con syncMap; y luego repuesto
  resetBridgeDamage(map);
  const simB = createWasmSim(wasm, map);
  recorrer(simB, 'entero');
  setBridgeSectionBroken(map, bi, 0, true);
  setBridgeSectionBroken(map, bi, 3, true);
  recorrer(simB, 'roto después');
  resetBridgeDamage(map);
  setBridgeSectionBroken(map, bi, 2, true);
  recorrer(simB, 'repuesto');
  simB.free();
});

test('wasmSim: sin WASM o con un mapa que no es jugable no hay simulador, y no lanza', SKIP, async (t) => {
  const avisos = t.mock.method(console, 'warn', () => {});
  assert.equal(await loadWasmSim('/no/existe.js'), null);
  assert.equal(await loadWasmSim('/no/existe.js'), null);
  assert.equal(avisos.mock.callCount(), 1, 'un solo aviso de carga');
  assert.match(String(avisos.mock.calls[0].arguments[0]), /no se cargó el WASM/);
  const wasm = await cargar();
  assert.equal(createWasmSim(wasm, { mapId: 'no_existe' }), null);
  // Con todo lo que pide createWasmSim: lo rechaza el constructor de Rust
  assert.equal(createWasmSim(wasm, { mapId: 'no_existe', seed: 1, colliders: { allColliders: [] } }), null);
  assert.equal(avisos.mock.callCount(), 2, 'un aviso por el mapa no jugable');
  assert.match(String(avisos.mock.calls[1].arguments[0]), /no_existe no se puede simular/);
  assert.equal(createWasmSim(null, mapa('pueblo_atomico', 7)), null);
});

test('wasmSim: un pánico del WASM lo desactiva y el paso lo da stepPlayer, con su mismo TypeError', SKIP, async (t) => {
  const avisos = t.mock.method(console, 'warn', () => {});
  const wasm = await cargar();
  const map = mapa('pueblo_atomico', 7);
  const sim = createWasmSim(wasm, map);
  const y = map.getGroundHeightAt(0, 0);
  const crear = (tipo) => {
    const s = createPlayerKinematicState({ x: 0, y, z: 0, onGround: true });
    s.state = PLAYER_STATE.VEHICLE;
    s.vehicleId = 'v1';
    s.seat = 0;
    const v = createVehicleState(tipo, 0, y, 0, 0);
    v.id = 'v1';
    return { s, v };
  };
  const input = { seq: 1, buttons: B.SPRINT, moveX: 0, moveZ: 1, yaw: 0, pitch: 0 };
  const js = crear('ovni');
  let error = null;
  try {
    stepPlayer(js.s, input, SIM_DT, map, { vehicle: js.v });
  } catch (e) {
    error = e;
  }
  assert.ok(error instanceof TypeError, 'stepPlayer lanza un TypeError con un tipo desconocido');
  const w = crear('ovni');
  assert.throws(() => sim.step(w.s, input, SIM_DT, map, { vehicle: w.v }), { name: 'TypeError', message: error.message });
  assert.equal(sim.disabled, true);
  assert.equal(sim.stats.failures, 1);
  // El siguiente, ya con un tipo válido, lo da stepPlayer
  const a = crear(TIERRA);
  const b = crear(TIERRA);
  sim.step(a.s, input, SIM_DT, map, { vehicle: a.v });
  stepPlayer(b.s, input, SIM_DT, map, { vehicle: b.v });
  assert.deepEqual(a, b);
  assert.equal(sim.stats.failures, 1);
  assert.equal(avisos.mock.callCount(), 1, 'un aviso del fallo');
  assert.match(String(avisos.mock.calls[0].arguments[0]), /el WASM falló/);
  sim.free();
});

test('wasmSim: el puente levadizo manejado como en el cliente (aviso, subida, arriba, bajada y otra subida) da lo mismo que en JS', SKIP, async () => {
  const wasm = await cargar();
  const map = mapa('malecon_rio', 202699);
  const sim = createWasmSim(wasm, map);
  const south = map.southContext;
  const todos = map.colliders.allColliders;
  /** Los colisionadores de Rust tras mover el reloj, antes de copiar nada desde JS. */
  const comparar = (t) => {
    const rust = sim.core.colisionadores();
    for (let i = 0; i < todos.length; i++) {
      const c = todos[i];
      const js = [c.enabled === false ? 0 : 1, c.minY, c.maxY];
      for (let k = 0; k < 3; k++) assert.ok(Object.is(rust[3 * i + k], js[k]), `t = ${t}: colisionador ${i} (${c.tag}), valor ${k}: Rust ${rust[3 * i + k]}, JS ${js[k]}`);
    }
  };
  // Jugadores que arrancan sobre el tablero (o al lado) y caminan mientras el puente sube, queda arriba y baja
  const hojas = todos.filter((c) => c.tag === 'bascule_leaf');
  const rng = createRNG(31);
  const jugadores = [];
  for (let k = 0; k < 6; k++) {
    const h = hojas[Math.floor(rng() * hojas.length)];
    const x = (h.minX + h.maxX) / 2 + (rng() - 0.5) * 6;
    const z = (h.minZ + h.maxZ) / 2 + (rng() - 0.5) * 6;
    const s = createPlayerKinematicState({ x, y: map.getGroundHeightAt(x, z), z, yaw: rng() * 6 - 3, onGround: true });
    jugadores.push({ js: s, wasm: structuredClone(s), evJs: createStepEvents(), evWasm: createStepEvents(), entradas: entradas(40 + k, 400) });
  }
  const t0 = 200;
  // Como maleconLoader.js: el mando del servidor y luego el reloj
  Object.assign(south.bascule, { phase: 'warning', since: t0, from: 0 });
  const fases = new Set();
  let resubido = false;
  for (let f = 0; f < 400; f++) {
    const t = t0 + f * 0.25;
    const st = south.basculeState();
    if (!resubido && st.phase === 'lowering' && st.angle < 0.6) {
      // Se vuelve a subir a medio bajar: parte del ángulo de ese momento
      Object.assign(south.bascule, { phase: 'raising', since: t, from: st.angle });
      resubido = true;
    }
    map.updateSouthClock(t);
    fases.add(south.basculeState().phase);
    if (f % 25 === 0) comparar(t);
    sim.syncMap(map);
    for (const j of jugadores) {
      const input = j.entradas[f];
      stepPlayer(j.js, input, SIM_DT, map, { eventsOut: j.evJs });
      sim.step(j.wasm, input, SIM_DT, map, { eventsOut: j.evWasm });
      assert.deepEqual(j.wasm, j.js, `t = ${t}`);
      assert.deepEqual(j.evWasm, j.evJs, `t = ${t}: eventos`);
    }
  }
  assert.ok(resubido, 'se volvió a subir a medio bajar');
  for (const fase of ['warning', 'raising', 'open', 'lowering']) assert.ok(fases.has(fase), `pasó por ${fase}`);
  assert.equal(sim.stats.fallbacks + sim.stats.failures, 0);
  Object.assign(south.bascule, { phase: 'closed', since: 0, from: 0 });
  map.updateSouthClock(0);
  sim.free();
});

/** Los colisionadores de Rust (`enabled`, `minY`, `maxY`) son los de JS, bit a bit. */
function colisionadoresIguales(sim, map, donde) {
  const rust = sim.core.colisionadores();
  const todos = map.colliders.allColliders;
  for (let i = 0; i < todos.length; i++) {
    const c = todos[i];
    const js = [c.enabled === false ? 0 : 1, c.minY, c.maxY];
    for (let k = 0; k < 3; k++) assert.ok(Object.is(rust[3 * i + k], js[k]), `${donde}: colisionador ${i} (${c.tag}), valor ${k}: Rust ${rust[3 * i + k]}, JS ${js[k]}`);
  }
}

test('wasmSim: tras el reloj no se reenvían los colisionadores del reloj', SKIP, async () => {
  const wasm = await cargar();
  const map = mapa('malecon_rio', 202699);
  const sim = createWasmSim(wasm, map);
  const south = map.southContext;
  const ajustar = sim.core.ajustar_colisionadores;
  let mandados = 0;
  sim.core.ajustar_colisionadores = function (ids, datos) {
    mandados += ids.length;
    return ajustar.call(this, ids, datos);
  };
  const t0 = 200;
  Object.assign(south.bascule, { phase: 'warning', since: t0, from: 0 });
  const fases = new Set();
  // Aviso, subida, arriba y bajada
  for (let t = t0; t < t0 + 60; t += 0.7) {
    map.updateSouthClock(t);
    fases.add(south.basculeState().phase);
    sim.syncMap(map);
    colisionadoresIguales(sim, map, `t = ${t}`);
  }
  for (const fase of ['warning', 'raising', 'open', 'lowering']) assert.ok(fases.has(fase), `pasó por ${fase}`);
  assert.equal(mandados, 0, 'colisionadores mandados desde JS');
  assert.equal(sim.stats.failures, 0);
  Object.assign(south.bascule, { phase: 'closed', since: 0, from: 0 });
  map.updateSouthClock(0);
  sim.free();
});

test('wasmSim: un cambio ajeno al reloj sobre un colisionador del reloj llega a Rust aunque el reloj corra antes del syncMap', SKIP, async () => {
  const wasm = await cargar();
  const map = mapa('malecon_rio', 202699);
  const sim = createWasmSim(wasm, map);
  // Una pieza móvil: el reloj le pone minY y maxY, pero no `enabled` (como una destrucción)
  const id = sim.clockIds.find((i) => map.colliders.allColliders[i].tag === 'malecon_moving');
  assert.notEqual(id, undefined, 'hay piezas móviles en clockIds');
  const c = map.colliders.allColliders[id];
  const antes = c.enabled;
  c.enabled = false;
  map.updateSouthClock(321.5);
  assert.equal(c.enabled, false, 'el reloj no toca enabled');
  sim.syncMap(map);
  colisionadoresIguales(sim, map, 'apagado antes del reloj');
  // Sigue apagado en los relojes siguientes (el de Rust copia `enabled` del sector)
  map.updateSouthClock(322);
  sim.syncMap(map);
  colisionadoresIguales(sim, map, 'apagado, otro reloj');
  c.enabled = antes;
  map.updateSouthClock(322.5);
  sim.syncMap(map);
  colisionadoresIguales(sim, map, 'restaurado');
  // Apagado después del reloj (ya mandado por syncMap): el reloj siguiente tampoco lo puede perder
  c.enabled = false;
  sim.syncMap(map);
  map.updateSouthClock(323);
  sim.syncMap(map);
  colisionadoresIguales(sim, map, 'apagado tras el syncMap');
  c.enabled = antes;
  map.updateSouthClock(0);
  sim.syncMap(map);
  assert.equal(sim.stats.failures, 0);
  sim.free();
});

/** Distancia en planta de (x, z) a la huella de un colisionador. */
function distancia(c, x, z) {
  if (c.type === 'cylinder') return Math.max(0, Math.hypot(c.x - x, c.z - z) - c.r);
  return Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ));
}

/** Rust es como JS, bit a bit, en todo colisionador a `SYNC_RADIUS` o menos de (x, z). */
function cercanosIguales(sim, map, x, z, donde) {
  const rust = sim.core.colisionadores();
  const todos = map.colliders.allColliders;
  let vistos = 0;
  for (let i = 0; i < todos.length; i++) {
    const c = todos[i];
    if (distancia(c, x, z) > SYNC_RADIUS) continue;
    vistos++;
    const js = [c.enabled === false ? 0 : 1, c.minY, c.maxY];
    for (let k = 0; k < 3; k++) assert.ok(Object.is(rust[3 * i + k], js[k]), `${donde}: colisionador ${i} (${c.tag}), valor ${k}: Rust ${rust[3 * i + k]}, JS ${js[k]}`);
  }
  assert.ok(vistos > 0, `${donde}: hay colisionadores cerca`);
}

test('wasmSim: syncMap con (x, z) solo manda lo que está cerca, y lo lejano cuando el jugador llega', SKIP, async () => {
  const wasm = await cargar();
  for (const id of ['cocora', 'malecon_rio']) {
    const map = generateMap(202699, id);
    const sim = createWasmSim(wasm, map);
    const todos = map.colliders.allColliders;
    const enReloj = new Set(sim.clockIds);
    const sirve = (c, i) => c.enabled !== false && !enReloj.has(i);
    const centro = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);
    const cerca = todos.find(sirve);
    const [px, pz] = centro(cerca);
    // Uno lejano de la rejilla general y, si el mapa tiene rejilla fina, uno de ella
    const finos = new Set([...map.colliders.fineBuckets.values()].flat());
    const lejanos = [todos.findIndex((c, i) => sirve(c, i) && !finos.has(i) && distancia(c, px, pz) > SYNC_RADIUS + 60)];
    const fino = todos.findIndex((c, i) => sirve(c, i) && finos.has(i) && distancia(c, px, pz) > SYNC_RADIUS + 60);
    if (id === 'cocora') assert.ok(fino >= 0, 'el Valle tiene cajas finas lejos');
    if (fino >= 0) lejanos.push(fino);
    let mandados = [];
    const ajustar = sim.core.ajustar_colisionadores;
    sim.core.ajustar_colisionadores = function (ids, datos) {
      mandados.push(...ids);
      return ajustar.call(this, ids, datos);
    };
    cerca.enabled = false;
    for (const i of lejanos) todos[i].enabled = false;
    sim.syncMap(map, px, pz);
    assert.deepEqual(mandados, [todos.indexOf(cerca)], `${id}: solo el cercano`);
    cercanosIguales(sim, map, px, pz, id);
    for (const i of lejanos) {
      assert.equal(sim.core.colisionadores()[3 * i], 1, `${id}: el lejano sigue como estaba en Rust`);
      const [x, z] = centro(todos[i]);
      mandados = [];
      sim.syncMap(map, x + 3, z - 3);
      assert.ok(mandados.includes(i), `${id}: el lejano ${i} se manda al llegar`);
      cercanosIguales(sim, map, x + 3, z - 3, id);
    }
    assert.equal(sim.stats.failures, 0);
    sim.free();
  }
});

test('wasmSim: caminando junto a colisionadores apagados, syncMap(x, z) da lo mismo que stepPlayer', SKIP, async () => {
  const wasm = await cargar();
  const map = generateMap(202699, 'cocora');
  const sim = createWasmSim(wasm, map);
  const todos = map.colliders.allColliders;
  const rng = createRNG(17);
  // Paredes altas repartidas: cada jugador arranca junto a una ya apagada
  const paredes = todos.filter((c) => c.type === 'box' && c.enabled !== false && c.maxY - c.minY > 1.5);
  for (let k = 0; k < 8; k++) {
    const p = paredes[Math.floor(rng() * paredes.length)];
    const px = (p.minX + p.maxX) / 2;
    const pz = (p.minZ + p.maxZ) / 2;
    for (const c of paredes) if (distancia(c, px, pz) < 8) c.enabled = false;
    const x = p.minX - 0.8;
    const z = pz;
    const s = createPlayerKinematicState({ x, y: map.getGroundHeightAt(x, z, p.minY + 1), z, yaw: rng() * 6 - 3, onGround: true });
    const js = s;
    const conWasm = structuredClone(s);
    const evJs = createStepEvents();
    const evWasm = createStepEvents();
    const pasos = entradas(70 + k, 300);
    for (let f = 0; f < pasos.length; f++) {
      sim.syncMap(map, conWasm.x, conWasm.z);
      stepPlayer(js, pasos[f], SIM_DT, map, { eventsOut: evJs });
      sim.step(conWasm, pasos[f], SIM_DT, map, { eventsOut: evWasm });
      assert.deepEqual(conWasm, js, `jugador ${k}, paso ${f}`);
      assert.deepEqual(evWasm, evJs, `jugador ${k}, paso ${f}: eventos`);
    }
  }
  assert.equal(sim.stats.fallbacks + sim.stats.failures, 0);
  sim.free();
});

test('wasmSim: resimulateFromServer con paso: sim.step deja el mismo probe que con stepPlayer (rueda y vehículo)', SKIP, async () => {
  const wasm = await cargar();
  const map = mapa('malecon_rio', 202699);
  const sim = createWasmSim(wasm, map);
  const ferris = map.attractions.ferris;
  // (las opciones del vehículo que guarda el probe llevan el paso que se usó)
  const sinOpciones = (p) => {
    const resto = { ...p };
    delete resto._vehicleStepOptions;
    return resto;
  };

  // Pasajero de la rueda en la fase `in`, con el reloj en el paseo
  const pose = getFerrisCabinPose(ferris, 4, 12);
  const local = createPlayerKinematicState({ x: pose.x + 0.2, y: pose.floorY, z: pose.z - 0.1, onGround: true });
  local.ridingAttraction = { ...startFerrisEnter(4, 0, { x: pose.x, y: pose.floorY, z: pose.z }, pose.floorY, 0, 2), phase: 'in', clock: 12 };
  local.downed = 0;
  const snapR = { x: pose.x + 0.25, y: pose.floorY, z: pose.z - 0.05, vx: 0, vy: 0, vz: 0, yaw: 0.3, state: PLAYER_STATE.GROUND, moveMode: MOVE_MODE.IDLE, onGround: true, lastSeq: 3 };
  const pasosR = entradas(21, 12);
  const carryR = capturePredictionCarry(local);
  const conJs = resimulateFromServer({}, snapR, carryR, local, pasosR, map);
  const conWasm = resimulateFromServer({}, snapR, carryR, local, pasosR, map, { paso: sim.step });
  assert.deepEqual(conWasm, conJs, 'rueda');
  assert.equal(conWasm.ridingAttraction.clock, 12);

  // Conductor, con el vehículo de la fila del servidor
  const x = 40;
  const z = -30;
  const yv = map.getGroundHeightAt(x, z);
  const conductor = createPlayerKinematicState({ x, y: yv, z, onGround: true });
  conductor.state = PLAYER_STATE.VEHICLE;
  conductor.vehicleId = 'v7';
  conductor.seat = 0;
  conductor.downed = 0;
  const vehicleSnap = { ...createVehicleState(TIERRA, x, yv, z, 0.5), id: 'v7', vx: 3, vz: 4, speed: 5 };
  const carryV = capturePredictionCarry(conductor, { ...vehicleSnap, steer: 0.2, boostT: 0, boostCd: 0, flipT: 0, yawRate: 0.1 });
  const snapV = { x, y: yv, z, vx: 3, vy: 0, vz: 4, yaw: 0.5, state: PLAYER_STATE.VEHICLE, moveMode: MOVE_MODE.VEHICLE, onGround: true, seat: 0, vehicleId: 'v7', lastSeq: 9 };
  const pasosV = entradas(22, 15);
  const vJs = resimulateFromServer({}, snapV, carryV, conductor, pasosV, map, { vehicleSnap });
  const vWasm = resimulateFromServer({}, snapV, carryV, conductor, pasosV, map, { vehicleSnap, paso: sim.step });
  assert.deepEqual(sinOpciones(vWasm), sinOpciones(vJs), 'conductor');
  assert.ok(vWasm.vehicle.x !== x || vWasm.vehicle.z !== z, 'el vehículo se movió');
  assert.equal(sim.stats.fallbacks + sim.stats.failures, 0, 'todos los pasos por el WASM');
  assert.equal(sim.stats.steps, pasosR.length + pasosV.length);
  sim.free();
});

test('wasmSim: la sombra predice con stepPlayer y cuenta las diferencias con el WASM', SKIP, async (t) => {
  const wasm = await cargar();
  const map = generateMap(7, 'carguero');
  const sim = createWasmSim(wasm, map, { shadow: true });
  const js = recorridoSim(map, SEMILLA_RECORRIDO).lineas;
  const sombra = recorridoSim(map, SEMILLA_RECORRIDO, false, { paso: sim.step }).lineas;
  assert.deepEqual(sombra, js);
  assert.equal(sim.stats.mismatches, 0, 'sin diferencias con el mismo mapa');
  assert.equal(sim.stats.fallbacks + sim.stats.failures, 0);
  // Se apagan colisionadores en JS sin copiarlos al WASM: el mapa de Rust ya es otro
  for (const c of map.colliders.allColliders) if (c.walkableTop) c.enabled = false;
  const avisos = t.mock.method(console, 'warn', () => {});
  const jsCambiado = recorridoSim(map, SEMILLA_RECORRIDO).lineas;
  const sombraCambiada = recorridoSim(map, SEMILLA_RECORRIDO, false, { paso: sim.step }).lineas;
  assert.deepEqual(sombraCambiada, jsCambiado, 'el estado real es el de stepPlayer');
  assert.ok(sim.stats.mismatches > 0, 'cuenta las diferencias');
  const texto = avisos.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  assert.match(texto, /campo \S+/, 'la primera diferencia nombra el campo');
  t.diagnostic(`${sim.stats.mismatches} pasos distintos de ${sim.stats.steps}; ${texto.split('\n')[0]}`);
  sim.free();
});

test('wasmSim: free devuelve el reloj de atracciones del mapa y se puede llamar dos veces', SKIP, async () => {
  const wasm = await cargar();
  const map = mapa('malecon_rio', 202699);
  const original = map.updateSouthClock;
  const sim = createWasmSim(wasm, map);
  assert.notEqual(map.updateSouthClock, original, 'mientras vive, el reloj avisa a Rust');
  sim.free();
  assert.equal(map.updateSouthClock, original, 'free lo devuelve');
  assert.equal(sim.disabled, true);
  sim.free();
  map.updateSouthClock(12); // (sin la envoltura: no toca la instancia liberada)
});

test('predicción: el modo sale de la URL; sin ?simwasm es null', () => {
  assert.equal(simWasmModeFromUrl(new URLSearchParams('')), null);
  assert.equal(simWasmModeFromUrl(new URLSearchParams('?debug')), null);
  assert.equal(simWasmModeFromUrl(new URLSearchParams('?simwasm')), 'wasm');
  assert.equal(simWasmModeFromUrl(new URLSearchParams('?simwasm=1&debug')), 'wasm');
  assert.equal(simWasmModeFromUrl(new URLSearchParams('?debug&simwasm=sombra')), 'sombra');
});

test('predicción: main.js solo importa wasmSim.js con el interruptor (import() dentro de prepareWasmSim)', async () => {
  const src = await readFile(new URL('../client/js/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^import[^;]*wasmSim\.js/m, 'sin import estático');
  const dinamicos = src.match(/import\(['"][^'"]*wasmSim\.js['"]\)/g) ?? [];
  assert.equal(dinamicos.length, 1);
  assert.match(src, /if \(simWasmMode\) \{[^}]*Preparando la simulación…[^}]*prepareWasmSim\(built\)/);
});

test('predicción: wasmStep elige el paso del simulador y reconcileWithServer lo usa y cuenta las correcciones', () => {
  const step = () => {};
  const elegir = (wasmSim) => predictionMethods.wasmStep.call({ wasmSim });
  assert.equal(elegir(null), undefined, 'sin simulador, stepPlayer');
  assert.equal(elegir({ shadow: false, disabled: false, step }), step);
  assert.equal(elegir({ shadow: false, disabled: true, step }), step, 'tras un fallo también: el simulador da stepPlayer y lo cuenta');
  assert.equal(elegir({ shadow: true, disabled: true, step }), step, 'la sombra siempre (ya da el resultado de JS)');

  // Un simulador falso que avanza 1 m en x por paso, y un mapa sin nada (el paso falso no lo lee)
  const map = {};
  const llamadas = [];
  const sincronizados = [];
  const wasmSim = {
    shadow: false,
    disabled: false,
    step: (state, input, dt, m, options) => {
      llamadas.push({ seq: input.seq, m, options });
      state.x += 1;
      return options.eventsOut;
    },
    syncMap: (m) => sincronizados.push(m)
  };
  const jugador = {
    ...predictionMethods,
    wasmSim,
    predStats: { corrections: 0 },
    alive: true,
    state: PLAYER_STATE.GROUND,
    moveMode: MOVE_MODE.IDLE,
    x: 1,
    y: 10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    reconcileOffsetX: 0,
    reconcileOffsetY: 0,
    reconcileOffsetZ: 0,
    unackedSteps: [{ seq: 4, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }],
    _lastAckCarry: null,
    _reconcileProbe: {},
    _reconcileEvents: createStepEvents()
  };
  const snap = { x: 0, y: 10, z: 0, vx: 0, vy: 0, vz: 0, state: PLAYER_STATE.GROUND, moveMode: MOVE_MODE.IDLE, onGround: true, lastSeq: 3 };
  jugador.reconcileWithServer(snap, map);
  assert.equal(llamadas.length, 1, 'el paso sin confirmar se re-simula con el simulador');
  assert.equal(llamadas[0].m, map);
  assert.deepEqual(sincronizados, [map], 'los cambios del mapa se copian antes de re-simular');
  assert.equal(jugador.predStats.corrections, 0, 'sin error, sin corrección');

  jugador.x = 5; // 4 m por delante de lo que da el servidor más el paso
  jugador.reconcileWithServer(snap, map);
  assert.equal(jugador.predStats.corrections, 1);
  assert.equal(jugador.x, 1, 'se corrige a la re-simulación');
});

// ---------- Campos que el jugador del cliente no tiene (controller.js no los crea) ----------

const POR_DEFECTO = createPlayerKinematicState();

/**
 * El recorrido del Valle con `campos` borrados del estado al empezar cada corrida. El estado del recorrido lo da
 * `pasos[0]` y cada paso siguiente de la lista da una copia borrada igual. En cada paso todos se comparan con un gemelo
 * que no los borró, dado con stepPlayer: todos los campos bit a bit (uno de `campos` ausente cuenta como su valor de
 * createPlayerKinematicState) y los eventos.
 * @param {string[]} campos
 * @param {Function[]} pasos
 * @returns {number} pasos comparados
 */
function recorridoSinCampos(campos, pasos) {
  const map = mapa('cocora', 202699);
  let gemelo = null;
  let evGemelo = null;
  let copias = [];
  let dejado = null;
  let corrida = -1;
  let n = 0;
  const comparar = (state, ev, cual, seq) => {
    const revisar = (k) => {
      const v = state[k] === undefined && campos.includes(k) ? POR_DEFECTO[k] : state[k];
      if (!Object.is(v, gemelo[k]) && !(typeof v === 'object' && v !== null)) {
        assert.fail(`sin ${campos.join(', ')} (${cual}): ${k} es ${v} y con el valor por defecto ${gemelo[k]} (corrida ${corrida}, paso ${seq})`);
      }
    };
    for (const k in gemelo) revisar(k);
    for (const k in state) if (!(k in gemelo)) revisar(k);
    // (deepEqual solo si algo difiere: en cada paso es lo que más tarda)
    let igual = Object.keys(ev).length === Object.keys(evGemelo).length;
    for (const k in evGemelo) if (k !== 'vehicle' && !Object.is(ev[k], evGemelo[k])) igual = false;
    for (const k in evGemelo.vehicle) if (!Object.is(ev.vehicle[k], evGemelo.vehicle[k])) igual = false;
    if (!igual) assert.deepEqual(ev, evGemelo, `sin ${campos.join(', ')} (${cual}): eventos (corrida ${corrida}, paso ${seq})`);
  };
  const paso = (state, input, dt, m, options) => {
    if (input.seq === 0) {
      corrida++;
      gemelo = { ...state };
      const evCopia = () => ({ ...options.eventsOut, vehicle: { ...options.eventsOut.vehicle } });
      evGemelo = evCopia();
      for (const k of campos) delete state[k];
      copias = pasos.slice(1).map((p) => ({ paso: p, state: { ...state }, ev: evCopia() }));
    } else {
      // Lo que el recorrido cambia entre pasos (isHealing) pasa también al gemelo y a las copias
      for (const k of Object.keys(state)) {
        if (Object.is(state[k], dejado[k])) continue;
        gemelo[k] = state[k];
        for (const c of copias) c.state[k] = state[k];
      }
    }
    stepPlayer(gemelo, input, dt, m, { ...options, eventsOut: evGemelo });
    for (let i = 0; i < copias.length; i++) {
      const c = copias[i];
      comparar(c.state, c.paso(c.state, input, dt, m, { ...options, eventsOut: c.ev }), `paso ${i + 1}`, input.seq);
    }
    const ev = pasos[0](state, input, dt, m, options);
    comparar(state, ev, 'paso 0', input.seq);
    dejado = { ...state };
    n++;
    return ev;
  };
  recorridoSim(map, SEMILLA_RECORRIDO, false, { paso });
  return n;
}

test('wasmSim: cada campo de ABSENT_AS_DEFAULT, ausente, da en stepPlayer y en el WASM (sin pasos en JS) lo mismo que con su valor por defecto', async () => {
  const wasm = hayWasm ? await cargar() : null;
  const map = mapa('cocora', 202699);
  for (const k of ABSENT_AS_DEFAULT) {
    assert.notEqual(POR_DEFECTO[k], undefined, `${k} tiene valor en createPlayerKinematicState`);
    // (sin WASM compilado, solo stepPlayer)
    const sim = wasm && createWasmSim(wasm, map);
    assert.ok(recorridoSinCampos([k], sim ? [sim.step, stepPlayer] : [stepPlayer]) > 0);
    if (!sim) continue;
    assert.equal(sim.stats.fallbacks, 0, `sin ${k}: pasos en JS`);
    assert.equal(sim.stats.failures, 0, `sin ${k}: fallos`);
    sim.free();
  }
  // proneLockTimer no está en la lista: ausente no se lee como 0 (`undefined <= 0` es false)
  assert.ok(!ABSENT_AS_DEFAULT.includes('proneLockTimer'));
  assert.throws(() => recorridoSinCampos(['proneLockTimer'], [stepPlayer]), /sin proneLockTimer/);
});

test('wasmSim: un jugador como el del cliente (sin esos campos) predice por el WASM y la sombra no ve diferencias', SKIP, async (t) => {
  const wasm = await cargar();
  const map = mapa('cocora', 202699);
  const sim = createWasmSim(wasm, map);
  recorridoSinCampos([...ABSENT_AS_DEFAULT], [sim.step]);
  assert.equal(sim.stats.fallbacks + sim.stats.failures, 0, 'sin pasos en JS');
  sim.free();

  // Sombra: el estado sigue siendo el de stepPlayer (con los campos ausentes mientras JS no los escriba)
  const sombra = createWasmSim(wasm, map, { shadow: true });
  const borrar = (state, input, ...resto) => {
    if (input.seq === 0) for (const k of ABSENT_AS_DEFAULT) delete state[k];
    return sombra.step(state, input, ...resto);
  };
  const avisos = t.mock.method(console, 'warn', () => {});
  recorridoSim(map, SEMILLA_RECORRIDO, false, { paso: borrar });
  assert.equal(avisos.mock.callCount(), 0, String(avisos.mock.calls[0]?.arguments.join(' ')));
  assert.equal(sombra.stats.mismatches, 0, 'ausente cuenta como el valor por defecto');
  assert.equal(sombra.stats.fallbacks + sombra.stats.failures, 0);
  sombra.free();

  // proneLockTimer ausente sí va por JS (no está en la lista), con el mismo resultado que stepPlayer
  const otro = createWasmSim(wasm, map);
  const y = map.getGroundHeightAt(0, 0);
  const a = createPlayerKinematicState({ x: 0, y, z: 0, onGround: true });
  delete a.proneLockTimer;
  const b = { ...a };
  const entrada = { seq: 1, buttons: B.PRONE, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 };
  t.mock.method(console, 'warn', () => {});
  assert.deepEqual(otro.step(a, entrada, SIM_DT, map), stepPlayer(b, entrada, SIM_DT, map));
  assert.deepEqual(a, b);
  assert.equal(otro.stats.fallbacks, 1);
  otro.free();
});

/** Un paso a pie en el Pueblo atómico, para contar. */
function pasoSuelto(map) {
  const y = map.getGroundHeightAt(0, 0);
  const state = createPlayerKinematicState({ x: 0, y, z: 0, onGround: true });
  return [state, { seq: 1, buttons: 0, moveX: 0, moveZ: 1, yaw: 0, pitch: 0 }, SIM_DT, map];
}

test('wasmSim: todo paso que no dio el WASM (o que la sombra no comparó) suma una vez en fallbacks', SKIP, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const wasm = await cargar();
  const map = mapa('pueblo_atomico', 7);
  for (const shadow of [false, true]) {
    for (const [nombre, error] of [['pánico', new WebAssembly.RuntimeError('unreachable')], ['Err del puente', new Error('no cuadra')]]) {
      const sim = createWasmSim(wasm, map, { shadow });
      sim.core.paso = () => { throw error; };
      const caso = `${nombre}, ${shadow ? 'sombra' : 'wasm'}`;
      sim.step(...pasoSuelto(map));
      assert.equal(sim.stats.fallbacks, 1, `${caso}: el paso que falla`);
      sim.step(...pasoSuelto(map));
      sim.step(...pasoSuelto(map));
      assert.equal(sim.stats.fallbacks, 3, `${caso}: los siguientes`);
      assert.equal(sim.stats.steps, 3, caso);
      sim.free();
    }
  }
});

test('informe: una partida nueva con un simulador ya fallado sale con todos los pasos en JS', SKIP, async (t) => {
  t.mock.method(console, 'warn', () => {});
  const wasm = await cargar();
  const map = mapa('pueblo_atomico', 7);
  for (const shadow of [false, true]) {
    const sim = createWasmSim(wasm, map, { shadow });
    sim.core.paso = () => { throw new WebAssembly.RuntimeError('unreachable'); };
    sim.step(...pasoSuelto(map)); // falla en la partida anterior
    const sent = [];
    let now = 0;
    const report = createWasmReport({ send: (fields) => sent.push(fields), now: () => now });
    const totals = () => ({ sim, steps: sim.stats.steps, fallbacks: sim.stats.fallbacks, failures: sim.stats.failures, mismatches: sim.stats.mismatches, corrections: 0 });
    report.begin(totals(), 2);
    // Como el cliente: el paso que elige la predicción
    const paso = predictionMethods.wasmStep.call({ wasmSim: sim }) ?? stepPlayer;
    for (let i = 0; i < 4; i++) paso(...pasoSuelto(map));
    now = 90_000;
    report.finish(totals(), { modo: shadow ? 'sombra' : 'wasm', proto: 'js' });
    assert.equal(sent[0].pasos, 4);
    assert.equal(sent[0].fallbacks, 4);
    assert.equal(sent[0].fallas, 0);
    assert.equal('distintos' in sent[0], false, 'no se comparó nada');
    sim.free();
  }
});
