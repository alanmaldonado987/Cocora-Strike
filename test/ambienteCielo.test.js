// test/ambienteCielo.test.js
// Astros 3D (sol_pintura_3d.glb de Día, luna_pintura_3d.glb de Noche) y nubes 3D siempre visibles con nubosidad
// variable (nube_niebla_3d.glb: 'auto', 'clear', 'partly', 'cloudy') sincronizada en sala y en todos los mapas/modos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_DIR = path.join(ROOT, 'client', 'assets', 'models', 'environment');

// Entorno mínimo de navegador para que GLTFLoader + ImageBitmapLoader + VoxelWorld carguen los GLB reales en Node
const noop = () => {};
const ctx2d = new Proxy(
  {},
  {
    get: (_t, k) =>
      k === 'createLinearGradient' || k === 'createRadialGradient'
        ? () => ({ addColorStop: noop })
        : k === 'getImageData' || k === 'createImageData'
          ? (_x, _y, w = 1, h = 1) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h })
          : k === 'measureText'
            ? () => ({ width: 10 })
            : noop,
    set: () => true
  }
);
const mkCanvas = () => ({
  width: 64,
  height: 64,
  style: {},
  getContext: () => ctx2d,
  addEventListener: noop,
  toDataURL: () => ''
});
globalThis.self ??= globalThis;
if (!globalThis.navigator) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'NodeTest/1.0' },
    configurable: true
  });
}
globalThis.window ??= /** @type {any} */ ({
  location: { search: '' },
  devicePixelRatio: 1,
  innerWidth: 1280,
  innerHeight: 720,
  localStorage: { getItem: () => null, setItem: noop },
  addEventListener: noop
});
globalThis.document ??= /** @type {any} */ ({
  createElement: (t) => (t === 'canvas' ? mkCanvas() : { style: {}, appendChild: noop, getContext: () => ctx2d }),
  createElementNS: () => mkCanvas(),
  body: { appendChild: noop }
});
globalThis.createImageBitmap ??= async () => /** @type {any} */ ({ width: 4, height: 4, close: noop });

const prevFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const s = String(url);
  const idx = s.indexOf('/assets/models/');
  if (idx >= 0) {
    const rel = decodeURIComponent(s.slice(idx + '/assets/models/'.length).split('?')[0]);
    const diskPath = path.join(ROOT, 'client', 'assets', 'models', rel);
    if (fs.existsSync(diskPath)) {
      const buf = fs.readFileSync(diskPath);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      return /** @type {any} */ ({
        ok: true,
        status: 200,
        arrayBuffer: async () => ab,
        blob: async () => new Blob([ab])
      });
    }
  }
  if (prevFetch) return prevFetch(url, init);
  throw new Error(`URL no simulada en test: ${s}`);
};

const THREE = await import('three');
const {
  CLOUDINESS_MODES,
  CLOUDINESS_PRESETS,
  sanitizeCloudiness,
  resolveCloudiness
} = await import('../shared/mapData.js');
const { sanitizers } = await import('../server/validation.js');
const { GameRoom } = await import('../server/gameRoom.js');
const { C2S, S2C } = await import('../shared/protocol.js');
const { preloadEnvironmentSkyModels, has3dEnvironmentClouds } = await import('../client/js/world/skyBodies.js');
const { VoxelWorld } = await import('../client/js/world/world.js');

test('archivos GLB horneados de Sol, Luna y Nube existen, son glTF válidos y compactos (< 900 KB)', () => {
  const expected = [
    { file: 'sol_pintura_3d.glb', maxKb: 900, nodes: ['Sol_Nucleo', 'Sol_Rayos_Interior', 'Sol_Rayos_Exterior', 'Sol_Halos'] },
    { file: 'luna_pintura_3d.glb', maxKb: 300, nodes: ['Luna_Cuerpo', 'Luna_Estrellas'] },
    { file: 'nube_niebla_3d.glb', maxKb: 200, nodes: ['Nube_Capa_01_Nucleo', 'Nube_Capa_02_Media', 'Nube_Capa_03_Exterior'] }
  ];
  for (const spec of expected) {
    const full = path.join(ENV_DIR, spec.file);
    assert.ok(fs.existsSync(full), `falta ${spec.file} en client/assets/models/environment/`);
    const buf = fs.readFileSync(full);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'glTF', `${spec.file}: cabecera binaria glTF inválida`);
    assert.equal(buf.readUInt32LE(4), 2, `${spec.file}: versión glTF != 2`);
    const sizeKb = buf.byteLength / 1024;
    assert.ok(sizeKb < spec.maxKb, `${spec.file} pesa ${sizeKb.toFixed(1)} KB (> ${spec.maxKb} KB)`);
    const jsonLen = buf.readUInt32LE(12);
    const gltfJson = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const nodeNames = new Set((gltfJson.nodes || []).map((n) => n.name));
    for (const n of spec.nodes) {
      assert.ok(nodeNames.has(n), `${spec.file}: falta nodo fusionado ${n}`);
    }
  }
});

test('nubosidad determinista: sanitizeCloudiness, resolveCloudiness("auto") y progresión de presets', () => {
  assert.deepEqual(CLOUDINESS_MODES, ['auto', 'clear', 'partly', 'cloudy']);
  assert.equal(sanitizeCloudiness('cloudy'), 'cloudy');
  assert.equal(sanitizeCloudiness('clear'), 'clear');
  assert.equal(sanitizeCloudiness('partly'), 'partly');
  assert.equal(sanitizeCloudiness('invalido'), 'auto');
  assert.equal(sanitizeCloudiness(null), 'auto');

  const seen = new Set();
  for (let seed = 1000; seed < 1120; seed++) {
    const r1 = resolveCloudiness('auto', seed);
    const r2 = resolveCloudiness('auto', seed);
    assert.equal(r1, r2, 'resolveCloudiness debe ser determinista por semilla');
    assert.ok(r1 === 'clear' || r1 === 'partly' || r1 === 'cloudy');
    seen.add(r1);
  }
  assert.equal(seen.size, 3, 'el modo "auto" debe producir partidas poco nubladas, parciales y nubladas');

  const { clear, partly, cloudy } = CLOUDINESS_PRESETS;
  assert.ok(clear.count < partly.count && partly.count < cloudy.count, 'conteo de nubes creciente');
  assert.ok(clear.fogMul < partly.fogMul && partly.fogMul < cloudy.fogMul, 'neblina creciente');
  assert.ok(clear.sunMul > partly.sunMul && partly.sunMul > cloudy.sunMul, 'atenuación solar creciente');
  assert.ok(clear.overcastMix < partly.overcastMix && partly.overcastMix < cloudy.overcastMix);
});

test('VoxelWorld muestra Sol de Día, Luna de Noche y Nubes 3D SIEMPRE con capas concéntricas y nubosidad variable', async () => {
  const loaded = await preloadEnvironmentSkyModels();
  assert.equal(loaded, true, 'preloadEnvironmentSkyModels debe cargar los 3 GLB horneados');
  assert.equal(has3dEnvironmentClouds(), true);

  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene);
  assert.ok(world.skyBodies, 'skyBodies inicializado en VoxelWorld');
  assert.equal(world.skyBodies.cloudMeshes.length, 3, '3 capas InstancedMesh de nube_niebla_3d.glb');
  assert.equal(world.cloudInstancedMesh.visible, false, 'nubes procedurales viejas apagadas con nube_niebla_3d activa');

  // Verificar que las 3 capas tengan sus escalas concéntricas reales aplicadas en las matrices de instancia (Núcleo < Media < Exterior)
  const instMat = new THREE.Matrix4();
  const widths = world.skyBodies.cloudMeshes.map((inst) => {
    inst.geometry.computeBoundingBox();
    inst.getMatrixAt(0, instMat);
    const bb = inst.geometry.boundingBox.clone().applyMatrix4(instMat);
    return Math.hypot(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
  });
  assert.ok(widths[0] < widths[1] && widths[1] < widths[2], `capas concéntricas esperadas, medidas: ${widths.join(' < ')}`);
  assert.ok(widths[2] > 35, `capa exterior en escala métrica real (> 35 m), medida: ${widths[2].toFixed(2)}`);

  // Probar en distintos mapas (Cocora, Pueblo Atómico y Carguero)
  for (const mapId of ['cocora', 'pueblo_atomico', 'carguero']) {
    world.buildFromSeed(202612, mapId);

    // 1. Modo Día + Poco nublado ('clear')
    world.timeOfDay = 'day';
    world.applyCloudiness('clear', 202612);
    assert.equal(world.skyBodies.sunRoot.visible, true, `${mapId} Día: Sol visible`);
    assert.equal(world.skyBodies.moonRoot.visible, false, `${mapId} Día: Luna oculta`);
    for (const inst of world.skyBodies.cloudMeshes) {
      assert.equal(inst.visible, true, `${mapId} Día: Nubes visibles`);
      assert.equal(inst.count, CLOUDINESS_PRESETS.clear.count);
    }
    const sunClear = world.baseSunIntensity;

    // 2. Modo Día + Nublado ('cloudy'): más nubes, más bruma y luz solar atenuada
    world.applyCloudiness('cloudy', 202612);
    for (const inst of world.skyBodies.cloudMeshes) {
      assert.equal(inst.visible, true);
      assert.equal(inst.count, CLOUDINESS_PRESETS.cloudy.count);
    }
    assert.ok(world.baseSunIntensity < sunClear, `${mapId}: cielo nublado atenúa intensidad solar`);
    assert.ok(world.cloudFogMul > CLOUDINESS_PRESETS.clear.fogMul);

    // 3. Modo Noche: Luna visible, Sol oculto y Nubes 3D SIEMPRE visibles iluminadas por la luna
    world.applyTimeOfDay('night');
    assert.equal(world.skyBodies.sunRoot.visible, false, `${mapId} Noche: Sol oculto`);
    assert.equal(world.skyBodies.moonRoot.visible, true, `${mapId} Noche: Luna visible`);
    for (const inst of world.skyBodies.cloudMeshes) {
      assert.equal(inst.visible, true, `${mapId} Noche: Nubes siguen visibles`);
      assert.equal(inst.count, CLOUDINESS_PRESETS.cloudy.count);
    }

    // 4. Animación por fotograma (solo derivan las nubes: el sol y la luna van quietos)
    const x0 = world.skyBodies.clouds[0].x;
    world.updateSkyBodies(0.5, 10.0, { x: 15, y: 8, z: -20 }, { active: true });
    assert.notEqual(world.skyBodies.clouds[0].x, x0, 'las nubes 3D derivan con el viento');
    assert.ok(world.skyBodies.moonRoot.position.y >= 255, 'la Luna se mantiene alta en la bóveda celeste');

    // 5. Bajo el agua se ocultan los astros y nubes, y al salir reaparecen
    world.isUnderwater = true;
    world.syncSkyBodiesDayNight();
    assert.equal(world.skyBodies.moonRoot.visible, false);
    assert.equal(world.skyBodies.cloudMeshes[0].visible, false);
    world.isUnderwater = false;
    world.syncSkyBodiesDayNight();
    assert.equal(world.skyBodies.moonRoot.visible, true);
    assert.equal(world.skyBodies.cloudMeshes[0].visible, true);
  }
});

test('sala, validación e HTML sincronizan timeOfDay y cloudiness en todos los modos de juego', () => {
  const html = fs.readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  assert.ok(html.includes('id="cloudiness-select"'), 'client/index.html incluye selector #cloudiness-select');
  for (const val of ['auto', 'clear', 'partly', 'cloudy']) {
    assert.ok(html.includes(`value="${val}"`), `opción ${val} presente en #cloudiness-select`);
  }

  assert.equal(sanitizers[C2S.CONFIGURE_BOTS]({ cloudiness: 'cloudy', timeOfDay: 'night' }).cloudiness, 'cloudy');
  assert.equal(sanitizers[C2S.CONFIGURE_BOTS]({ cloudiness: 'hack' }).cloudiness, undefined);
  assert.equal(sanitizers[C2S.START_GAME]({ cloudiness: 'clear', timeOfDay: 'day' }).cloudiness, 'clear');

  const events = [];
  const io = { emit: (name, data) => events.push({ name, data }), to: () => io };
  const room = new GameRoom(io);
  try {
    room.addHumanPlayer({ id: 'h1', emit() {} }, 'Host');
    room.addHumanPlayer({ id: 'h2', emit() {} }, 'Parce');

    room.configureBots({ timeOfDay: 'night', cloudiness: 'cloudy', mapId: 'cocora' });
    assert.equal(room.lobbyState().timeOfDay, 'night');
    assert.equal(room.lobbyState().cloudiness, 'cloudy');

    // Battle Royale / Práctica
    room.startGame({ practice: true, timeOfDay: 'night', cloudiness: 'cloudy', mapId: 'cocora' });
    let started = events.filter((e) => e.name === S2C.GAME_STARTED).at(-1)?.data;
    assert.equal(started.timeOfDay, 'night');
    assert.equal(started.cloudiness, 'cloudy');

    // Quien entra a mitad de partida recibe timeOfDay + cloudiness
    const midEvents = [];
    room.addHumanPlayer({ id: 'h3', emit: (n, d) => midEvents.push({ n, d }) }, 'Tarde');
    const mid = midEvents.find((e) => e.n === S2C.JOINED_MIDGAME)?.d;
    assert.equal(mid.timeOfDay, 'night');
    assert.equal(mid.cloudiness, 'cloudy');

    // Resurgimiento hereda también timeOfDay + cloudiness
    room.resetToLobby();
    room.startGame({ resurgence: true, timeOfDay: 'day', cloudiness: 'clear' });
    started = events.filter((e) => e.name === S2C.GAME_STARTED).at(-1)?.data;
    assert.equal(started.timeOfDay, 'day');
    assert.equal(started.cloudiness, 'clear');
  } finally {
    clearInterval(room.tickInterval);
  }
});

test('en calidades bajas el cielo dibuja menos nubes y sin la capa exterior', async () => {
  await preloadEnvironmentSkyModels();
  const world = new VoxelWorld(new THREE.Scene());
  const sb = world.skyBodies;
  world.applyCloudiness('cloudy', 7);
  assert.equal(sb.activeCount, CLOUDINESS_PRESETS.cloudy.count);
  assert.deepEqual(sb.cloudMeshes.map((m) => m.visible), [true, true, true]);
  world.qualityPreset = { lowDetail: true };
  world.applyCloudiness('cloudy', 7);
  assert.ok(sb.activeCount < CLOUDINESS_PRESETS.cloudy.count);
  assert.deepEqual(sb.cloudMeshes.map((m) => m.visible), [true, true, false]);
});
