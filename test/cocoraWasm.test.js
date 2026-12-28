// El núcleo de Rust compilado a WASM (rust/cocora-wasm, `npm run wasm`) da lo mismo que shared/math.js en Node.
// Fases 1a a 1d de la migración a Rust (docs/MIGRACION_RUST.md). Sin el WASM compilado, las pruebas se saltan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRNG, valueNoise2D, fbm2D } from '../shared/math.js';
import { buildTerrain } from '../shared/map/terrain.js';
import { buildStructuresSteps } from '../shared/map/buildings.js';
import { generateMap } from '../shared/map/mapRegistry.js';
import {
  CLAVES_ESTRUCTURAS,
  consultasMapa,
  hashMapa,
  huellaPorSeccion,
  seccionesEstructuras,
  seccionesMapa,
  shaLineas
} from '../tools/rust/huellaValle.mjs';
import { ESCENARIOS, consultasEscenario, seccionesEscenario } from '../tools/rust/huellaEscenarios.mjs';
import { SECTORES, consultasSector, consultasUnido, seccionesSector, seccionesUnido } from '../tools/rust/huellaMalecon.mjs';
import { generateMaleconMap } from '../shared/map/maleconMap.js';
import { recorridoSim, SEMILLA_RECORRIDO } from '../tools/rust/recorridoSim.mjs';
import { recorridoVehiculos, SEMILLA_VEHICULOS } from '../tools/rust/recorridoVehiculos.mjs';
import { TABLAS, flatFromJs, mensajesProto } from '../tools/rust/huellaProto.mjs';

const URL_WASM = new URL('../shared/wasm/cocora_wasm.js', import.meta.url);
const hayWasm = existsSync(URL_WASM);

/** Carga e inicia el módulo (en Node, la inicialización recibe los bytes del .wasm). */
async function cargar() {
  const mod = await import(URL_WASM.href);
  const { readFile } = await import('node:fs/promises');
  await mod.default({ module_or_path: await readFile(new URL('../shared/wasm/cocora_wasm_bg.wasm', import.meta.url)) });
  return mod;
}

test('cocora-wasm: el generador con semilla da los mismos 1.000 valores que createRNG', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async () => {
  const w = await cargar();
  const rust = w.rng_values(42, 1000);
  const rng = createRNG(42);
  assert.equal(rust.length, 1000);
  for (let i = 0; i < 1000; i++) assert.ok(Object.is(rust[i], rng()), `valor ${i}`);
});

test('cocora-wasm: una rejilla de valueNoise2D de 321 × 321 es igual punto a punto', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  const [x0, z0, step, nx, nz, seed] = [-320, -320, 2, 321, 321, 7];
  let t0 = performance.now();
  const rust = w.value_noise_grid(x0, z0, step, nx, nz, seed);
  const msWasm = performance.now() - t0;
  t0 = performance.now();
  const js = new Float64Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) js[iz * nx + ix] = valueNoise2D(x0 + ix * step, z0 + iz * step, seed);
  const msJs = performance.now() - t0;
  assert.equal(rust.length, js.length);
  for (let i = 0; i < js.length; i++) assert.ok(Object.is(rust[i], js[i]), `punto ${i}: ${rust[i]} frente a ${js[i]}`);
  t.diagnostic(`rejilla ${nx}×${nz}: WASM ${msWasm.toFixed(2)} ms, JS ${msJs.toFixed(2)} ms`);
});

test('cocora-wasm: cargado dos veces, fbm_2d da siempre lo mismo que fbm2D', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async () => {
  const a = await cargar();
  const b = await cargar();
  const esperado = fbm2D(123.456, -78.9, 1337, 4);
  for (let i = 0; i < 100; i++) {
    assert.ok(Object.is(a.fbm_2d(123.456, -78.9, 1337, 4), esperado));
    assert.ok(Object.is(b.fbm_2d(123.456, -78.9, 1337, 4), esperado));
  }
});

test('cocora-wasm: el terreno del Valle es igual al de buildTerrain', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  for (const seed of [202699, 4294967295]) {
    let t0 = performance.now();
    const alturas = w.valle_alturas(seed);
    const superficies = w.valle_superficies(seed);
    const msWasm = performance.now() - t0;
    t0 = performance.now();
    const js = buildTerrain(seed);
    const msJs = performance.now() - t0;
    assert.ok(alturas instanceof Float32Array && superficies instanceof Uint8Array);
    assert.equal(alturas.length, js.heightGrid.length);
    assert.equal(superficies.length, js.surfaceGrid.length);
    for (let i = 0; i < alturas.length; i++) {
      assert.ok(Object.is(alturas[i], js.heightGrid[i]), `semilla ${seed}, vértice ${i}: ${alturas[i]} frente a ${js.heightGrid[i]}`);
      assert.equal(superficies[i], js.surfaceGrid[i], `semilla ${seed}, superficie del vértice ${i}`);
    }
    t.diagnostic(`Valle ${seed}: WASM ${msWasm.toFixed(1)} ms (alturas y superficies), JS ${msJs.toFixed(1)} ms`);
  }
});

test('cocora-wasm: las estructuras del Valle son iguales a las de buildStructuresSteps', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  for (const seed of [202699, 4294967295]) {
    let t0 = performance.now();
    const rust = JSON.parse(w.valle_huella_estructuras(seed));
    const msWasm = performance.now() - t0;
    t0 = performance.now();
    const ctx = { seed, ...buildTerrain(seed) };
    const pasos = buildStructuresSteps(ctx);
    let r = pasos.next();
    while (!r.done) r = pasos.next();
    Object.assign(ctx, r.value);
    const msJs = performance.now() - t0;
    const js = huellaPorSeccion(seccionesEstructuras(ctx), CLAVES_ESTRUCTURAS);
    assert.deepEqual(Object.keys(rust).sort(), Object.keys(js).sort(), `semilla ${seed}: secciones`);
    for (const k of Object.keys(js)) assert.equal(rust[k], js[k], `semilla ${seed}, sección ${k}`);
    t.diagnostic(`Valle ${seed}: WASM ${msWasm.toFixed(1)} ms (terreno, estructuras y huella), JS ${msJs.toFixed(1)} ms (terreno y estructuras)`);
  }
});

test('cocora-wasm: el mapa completo del Valle es igual al de generateMap', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  for (const seed of [202699, 4294967295]) {
    let t0 = performance.now();
    const rust = JSON.parse(w.valle_huella_mapa(seed));
    const msWasm = performance.now() - t0;
    t0 = performance.now();
    const map = generateMap(seed, 'cocora');
    const msJs = performance.now() - t0;
    const js = { ...huellaPorSeccion(seccionesMapa(map)), consultas: shaLineas(consultasMapa(map)) };
    const { mapa, ...secciones } = rust;
    assert.deepEqual(Object.keys(secciones).sort(), Object.keys(js).sort(), `semilla ${seed}: secciones`);
    for (const k of Object.keys(js)) assert.equal(secciones[k], js[k], `semilla ${seed}, sección ${k}`);
    assert.equal(mapa, hashMapa(js), `semilla ${seed}: hash del mapa`);
    t.diagnostic(`Valle ${seed}: WASM ${msWasm.toFixed(1)} ms (mapa, consultas y huella), JS ${msJs.toFixed(1)} ms (generateMap)`);
  }
});

test('cocora-wasm: los escenarios son iguales a los de generateMap', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  for (const id of ESCENARIOS) {
    for (const seed of [202699, 4294967295]) {
      let t0 = performance.now();
      const rust = JSON.parse(w.escenario_huella_mapa(seed, id));
      const msWasm = performance.now() - t0;
      t0 = performance.now();
      const map = generateMap(seed, id);
      const msJs = performance.now() - t0;
      const js = { ...huellaPorSeccion(seccionesEscenario(map)), consultas: shaLineas(consultasEscenario(map)) };
      const { mapa, ...secciones } = rust;
      assert.deepEqual(Object.keys(secciones).sort(), Object.keys(js).sort(), `${id} ${seed}: secciones`);
      for (const k of Object.keys(js)) assert.equal(secciones[k], js[k], `${id} ${seed}, sección ${k}`);
      assert.equal(mapa, hashMapa(js), `${id} ${seed}: hash del mapa`);
      t.diagnostic(`${id} ${seed}: WASM ${msWasm.toFixed(1)} ms (mapa, consultas y huella), JS ${msJs.toFixed(1)} ms (generateMap)`);
    }
  }
  assert.equal(w.escenario_huella_mapa(7, 'cocora'), '{}', 'un mapId que no es escenario');
});

test('cocora-wasm: los sectores del Malecón y el mapa unido son iguales a los de generateMaleconMap y generateMap', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  for (const id of [...SECTORES, 'malecon_rio']) {
    const unido = id === 'malecon_rio';
    for (const seed of [202699, 4294967295]) {
      let t0 = performance.now();
      const rust = JSON.parse(w.malecon_sector_huella(seed, id));
      const msWasm = performance.now() - t0;
      t0 = performance.now();
      const map = unido ? generateMap(seed, id) : generateMaleconMap(seed, id);
      const msJs = performance.now() - t0;
      // (las secciones antes que las consultas: el reloj de atracciones mueve colisionadores)
      const shas = huellaPorSeccion(unido ? seccionesUnido(map) : seccionesSector(map));
      const js = { ...shas, consultas: shaLineas(unido ? consultasUnido(map) : consultasSector(map)) };
      const { mapa, ...secciones } = rust;
      assert.deepEqual(Object.keys(secciones).sort(), Object.keys(js).sort(), `${id} ${seed}: secciones`);
      for (const k of Object.keys(js)) assert.equal(secciones[k], js[k], `${id} ${seed}, sección ${k}`);
      assert.equal(mapa, hashMapa(js), `${id} ${seed}: hash del mapa`);
      t.diagnostic(`${id} ${seed}: WASM ${msWasm.toFixed(1)} ms (mapa, consultas y huella), JS ${msJs.toFixed(1)} ms (generar el mapa)`);
    }
  }
  assert.equal(w.malecon_sector_huella(7, 'cocora'), '{}', 'un mapId que no es del Malecón');
});

test('cocora-wasm: el recorrido del movimiento a pie da la misma huella que stepPlayer', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  for (const [id, seed] of [['cocora', 202699], ['carguero', 7]]) {
    let t0 = performance.now();
    const rust = JSON.parse(w.sim_huella(id, seed));
    const msWasm = performance.now() - t0;
    t0 = performance.now();
    const { lineas } = recorridoSim(generateMap(seed, id), SEMILLA_RECORRIDO);
    const msJs = performance.now() - t0;
    assert.equal(rust.pasos, lineas.length, `${id} ${seed}: pasos`);
    assert.equal(rust.mapa, shaLineas(lineas), `${id} ${seed}: huella del recorrido`);
    t.diagnostic(`${id} ${seed}: WASM ${msWasm.toFixed(1)} ms, JS ${msJs.toFixed(1)} ms (mapa, ${lineas.length} pasos y huella)`);
  }
  assert.equal(w.sim_huella('no_existe', 7), '{}', 'un mapId que no es jugable');
});

test('cocora-wasm: el recorrido de los vehículos y la rueda da la misma huella que stepVehicle y stepPlayer', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  for (const [id, seed] of [['cocora', 202699], ['malecon_rio', 202699]]) {
    let t0 = performance.now();
    const rust = JSON.parse(w.sim_vehiculos_huella(id, seed));
    const msWasm = performance.now() - t0;
    t0 = performance.now();
    const { lineas } = recorridoVehiculos(generateMap(seed, id), SEMILLA_VEHICULOS);
    const msJs = performance.now() - t0;
    assert.equal(rust.pasos, lineas.length, `${id} ${seed}: corridas`);
    assert.equal(rust.mapa, shaLineas(lineas), `${id} ${seed}: huella del recorrido`);
    t.diagnostic(`${id} ${seed}: WASM ${msWasm.toFixed(1)} ms, JS ${msJs.toFixed(1)} ms (mapa, ${lineas.length} corridas y huella)`);
  }
  assert.equal(w.sim_vehiculos_huella('no_existe', 7), '{}', 'un mapId que no es jugable');
});

test('cocora-wasm: SimCliente deja la salida del paso en la memoria del WASM, sin copias', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async () => {
  const mod = await import(URL_WASM.href);
  const { readFile } = await import('node:fs/promises');
  // `init` devuelve las exportaciones del WASM, con `memory`
  const { memory } = await mod.default({ module_or_path: await readFile(new URL('../shared/wasm/cocora_wasm_bg.wasm', import.meta.url)) });
  const sim = new mod.SimCliente('pueblo_atomico', 7);
  const T_AUSENTE = 0, T_NULO = 1, T_NUM = 2, T_BOOL = 3, T_TEXTO = 4;
  const textos = [];
  const tipos = [];
  const nums = [];
  const poner = (t, n = 0) => { tipos.push(t); nums.push(n); };
  const texto = (s) => { poner(T_TEXTO, textos.length); textos.push(s); };
  const bools = new Set(['onGround', 'isCrouching', 'isProne', 'isDiving', 'isSliding', 'isSwimming', 'isVaulting', 'isHealing', 'airJumpUsed', 'prevJumpHeld', 'prevCrouchHeld', 'prevSlideHeld', 'prevProneHeld', 'prevCoverHeld',
    'jumped', 'airJumped', 'landed', 'fromParachute', 'wasUnprotectedSkydive', 'landedInDeepWater', 'enteredWater', 'exitedWater', 'vaultStarted', 'slideStarted', 'slideEnded', 'slideEndedToCrouch', 'parachuteOpened', 'parachuteClosed', 'cancelHeal', 'vehicle.drowned', 'vehicle.flippedNow']);
  const texts = { state: 'ground', moveMode: 'idle', vaultMode: 'idle', equipped: 'fists' };
  const ausentes = new Set(['prevParachuteHeld', 'parachuteToggleCooldown', 'swimClimbT', 'downed', 'shield', 'diveStarted', 'diveLanded', 'climbedOutOfWater']);
  for (const grupo of ['estado', 'entrada', 'eventos']) {
    for (const c of sim.constructor.campos(grupo).split(',')) {
      if (c in texts) texto(texts[c]);
      else if (c === 'vehicleId' || c === 'vaultBreakWindowId') poner(T_NULO);
      else if (bools.has(c)) poner(T_BOOL, 0);
      else if (ausentes.has(c) || c.startsWith('ridingAttraction')) poner(T_AUSENTE);
      else poner(T_NUM, c === 'y' ? 50 : 0);
    }
  }
  poner(T_BOOL, 0); // reloading
  poner(T_BOOL, 0); // hayVehiculo
  poner(T_NUM, 0); // nSaltables
  sim.paso(new Uint8Array(tipos), new Float64Array(nums), textos.join('\u0001'), 1 / 60);

  const largo = sim.salida_largo();
  assert.ok(largo > 0);
  const copiaTipos = sim.salida_tipos();
  const copiaNums = sim.salida_nums();
  assert.equal(copiaTipos.length, largo);
  const vistaTipos = new Uint8Array(memory.buffer, sim.salida_ptr_tipos(), largo);
  const vistaNums = new Float64Array(memory.buffer, sim.salida_ptr_nums(), largo);
  for (let i = 0; i < largo; i++) {
    assert.equal(vistaTipos[i], copiaTipos[i], `tipo ${i}`);
    assert.ok(Object.is(vistaNums[i], copiaNums[i]), `número ${i}`);
  }
  // Un paso fallido deja la salida vacía
  tipos[0] = T_TEXTO;
  assert.throws(() => sim.paso(new Uint8Array(tipos), new Float64Array(nums), textos.join('\u0001'), 1 / 60));
  assert.equal(sim.salida_largo(), 0);
  // Datos de más o de menos al ajustar colisionadores
  assert.throws(() => sim.ajustar_colisionadores(new Uint32Array([0]), new Float64Array([1, 0])));
  sim.free();
});

test('cocora-wasm: las tablas del world_tick dan lo mismo que snapshotBinary.js', { skip: !hayWasm && 'sin WASM: npm run wasm' }, async (t) => {
  const w = await cargar();
  // 52 ticks nuevos (otra semilla que la de los vectores de Rust): 13 con cada número de jugadores
  const mensajes = mensajesProto(20261222, 13);
  const vistas = new Set();
  for (const [n, { tableId, data }] of mensajes.entries()) {
    const rust = w.proto_leer_tabla(tableId, new Uint8Array(data));
    const js = flatFromJs(tableId, data);
    assert.ok(rust instanceof Float64Array);
    assert.equal(rust.length, js.length, `mensaje ${n}, tabla ${TABLAS[tableId].nombre}`);
    for (let i = 0; i < js.length; i++) {
      assert.ok(Object.is(rust[i], js[i]), `mensaje ${n}, tabla ${TABLAS[tableId].nombre}, valor ${i}: ${rust[i]} frente a ${js[i]}`);
    }
    vistas.add(tableId);
  }
  assert.equal(vistas.size, TABLAS.length, 'las cuatro tablas');
  t.diagnostic(`${mensajes.length} tablas`);
  // Un mensaje cortado o una tabla que no existe lanzan, con el ErrorProto en el mensaje
  assert.throws(() => w.proto_leer_tabla(1, new Uint8Array([1, 0])), /mensaje corto, en el byte 2 faltan 2/);
  assert.throws(() => w.proto_leer_tabla(4, new Uint8Array([0, 0])), /tabla desconocida 4/);
});
