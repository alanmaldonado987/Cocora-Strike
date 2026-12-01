// test/elementosInteriores.test.js
// Regresión de integración de "Elementos 3D/" (13 modelos locales con pivote Y=0 y colisiones),
// interiores arquitectónicos del Valle de Cocora / Salento (1, 2 y 3 pisos con puertas/escaleras despejadas)
// y presupuesto de draw calls (< 300 en Baja, < 600 en Alta) sin fugas en dispose().

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { DEFAULT_MAP_SEED, generateCocoraMap } from '../shared/mapData.js';
import { readGlbTriangles, ensureGlbDecoder } from '../shared/physics/glbMesh.js';

register(new URL('../tools/perf/loader.mjs', import.meta.url).href);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const map = generateCocoraMap(DEFAULT_MAP_SEED);

const OPTIMIZED_GLBS = [
  'props/bench_rustic.glb',
  'props/bench_park.glb',
  'paths/equestrian_trail.glb',
  'paths/mossy_path.glb',
  'paths/stone_steps.glb',
  'structures/colonial_villa.glb',
  'structures/stone_cottage.glb',
  'structures/hacienda_courtyard.glb',
  'structures/terracotta_cottages.glb',
  'props/streetlight_mountain.glb',
  'props/streetlight_twin.glb',
  'props/streetlight_lantern.glb',
  'structures/colonial_park.glb',
  'furniture/school_desk.glb',
  'furniture/school_chalkboard.glb',
  'furniture/restaurant_table.glb',
  'furniture/cafe_bar.glb',
  'furniture/shop_shelf.glb',
  'furniture/colonial_sofa.glb'
];

test('Elementos 3D: los 13 GLB locales existen, decodifican en LAN y apoyan su base en Y = 0', async () => {
  await ensureGlbDecoder();
  for (const rel of OPTIMIZED_GLBS) {
    const full = path.join(ROOT, 'client', 'assets', 'models', rel);
    assert.ok(fs.existsSync(full), `falta ${rel}`);
    const bytes = fs.readFileSync(full);
    assert.ok(bytes.byteLength > 512 && bytes.byteLength < 4 * 1024 * 1024, `${rel}: tamaño fuera de rango`);
    const mesh = readGlbTriangles(bytes);
    assert.ok(mesh.indices.length >= 300, `${rel}: malla vacía`);
    assert.ok(Math.abs(mesh.min[1]) < 0.025, `${rel}: base Y=${mesh.min[1].toFixed(4)} debe ser ~0`);
    const cx = (mesh.min[0] + mesh.max[0]) * 0.5;
    const cz = (mesh.min[2] + mesh.max[2]) * 0.5;
    assert.ok(Math.abs(cx) < 0.05 && Math.abs(cz) < 0.05, `${rel}: descentrado en XZ (${cx.toFixed(3)}, ${cz.toFixed(3)})`);
  }
});

test('Elementos 3D: parque, ruinas, bancos, caminos, escalinatas y farolas quedan integrados con colisiones', () => {
  assert.ok(map.eraStructures.some((e) => e.key === 'colonial_park'), 'falta eraStructure colonial_park en el mapa');
  // Ningún cascarón cerrado no-transitable permanece en eraStructures
  const closedShells = new Set(['colonial_villa', 'stone_cottage', 'hacienda_courtyard', 'terracotta_cottages', 'tienda', 'rural_house']);
  for (const e of map.eraStructures) {
    assert.ok(!closedShells.has(e.key), `cascarón cerrado no accesible aún presente: ${e.key}`);
  }
  for (const propKey of [
    'parkBenchesRustic',
    'parkBenchesModern',
    'equestrianTrails',
    'mossyPaths',
    'stoneSteps',
    'streetlightsMountain',
    'streetlightsTwin',
    'streetlightsLantern'
  ]) {
    assert.ok(Array.isArray(map.props[propKey]) && map.props[propKey].length > 0, `lista vacía: props.${propKey}`);
  }
  const tags = new Set(map.colliders.allColliders.map((c) => c.tag));
  for (const tag of ['bench', 'streetlight', 'stone_steps', 'furniture']) {
    assert.ok(tags.has(tag), `falta colisionador '${tag}'`);
  }
});

test('Interiores Cocora: mobiliario rico (escuela, restaurante, café, tienda, hotel) y puertas/escaleras despejadas', () => {
  const it = map.interiorItems;
  for (const k of [
    'beds', 'tables', 'chairs', 'cabinets', 'benches', 'rugs', 'paintings', 'baskets', 'lamps',
    'schoolDesks', 'schoolChalkboards', 'restaurantTables', 'cafeBars', 'shopShelves', 'colonialSofas'
  ]) {
    assert.ok(Array.isArray(it[k]) && it[k].length > 0, `interiorItems.${k} debe tener elementos`);
  }
  const kinds = new Set(map.buildings.map((b) => b.kind));
  for (const req of ['school', 'restaurant', 'cafe', 'shop', 'hotel', 'church', 'finca', 'house']) {
    assert.ok(kinds.has(req), `falta edificio identificado con kind='${req}'`);
  }

  const furnitureCols = map.colliders.allColliders.filter((c) => c.tag === 'furniture' && c.type === 'box');
  assert.ok(furnitureCols.length >= 60, `pocas colisiones de muebles: ${furnitureCols.length}`);

  // Ningún mueble bloquea el vano de una puerta
  for (const d of map.doors) {
    const padX = d.axis === 'z' ? d.width * 0.5 : 0.75;
    const padZ = d.axis === 'x' ? d.width * 0.5 : 0.75;
    for (const c of furnitureCols) {
      if (c.maxY <= d.y + 0.05 || c.minY >= d.y + d.height) continue;
      const hit = c.minX < d.x + padX && c.maxX > d.x - padX && c.minZ < d.z + padZ && c.maxZ > d.z - padZ;
      assert.ok(!hit, `mueble invade puerta ${d.id} en (${d.x.toFixed(1)}, ${d.z.toFixed(1)})`);
    }
  }

  // Ningún mueble invade el hueco de ninguna escalera interior
  for (const b of map.buildings) {
    for (const st of b.stairs || []) {
      for (const c of furnitureCols) {
        if (c.maxY <= st.y0 + 0.02 || c.minY >= st.y1 + 1.8) continue;
        const hit =
          c.minX < st.hole.maxX &&
          c.maxX > st.hole.minX &&
          c.minZ < st.hole.maxZ &&
          c.maxZ > st.hole.minZ;
        assert.ok(!hit, `mueble invade escalera en edificio (${b.x.toFixed(1)}, ${b.z.toFixed(1)})`);
      }
    }
  }
});

test('Presupuesto de renderizado: < 300 draw calls en Baja, < 600 en Alta y cero fugas de geometrías compartidas', async () => {
  const noop = () => {};
  const ctx = new Proxy(
    {},
    {
      get: (t, k) =>
        k === 'createLinearGradient' || k === 'createRadialGradient'
          ? () => ({ addColorStop: noop })
          : k === 'getImageData' || k === 'createImageData'
            ? (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h })
            : k === 'measureText'
              ? () => ({ width: 10 })
              : noop,
      set: () => true
    }
  );
  const mkCanvas = () => ({ width: 64, height: 64, style: {}, getContext: () => ctx, addEventListener: noop, toDataURL: () => '' });
  globalThis.window ??= /** @type {any} */ ({
    location: { search: '' },
    devicePixelRatio: 1,
    innerWidth: 1920,
    innerHeight: 1080,
    localStorage: { getItem: () => null, setItem: noop },
    addEventListener: noop
  });
  globalThis.document ??= /** @type {any} */ ({
    createElement: (t) => (t === 'canvas' ? mkCanvas() : { style: {}, appendChild: noop, getContext: () => ctx }),
    createElementNS: () => mkCanvas(),
    body: { appendChild: noop }
  });
  globalThis.self ??= globalThis;

  const { VoxelWorld } = await import('../client/js/world/world.js');
  const { QUALITY_PRESETS } = await import('../client/js/core/quality.js');

  const measureMaxCalls = (preset) => {
    const scene = new THREE.Scene();
    const world = new VoxelWorld(scene);
    world.applyQualityPreset(preset);
    const m = world.buildFromSeed(DEFAULT_MAP_SEED);
    world.applyQualityPreset(preset);

    const cam = new THREE.PerspectiveCamera(72, 1920 / 1080, 0.06, 1150);
    const frustum = new THREE.Frustum();
    const pv = new THREE.Matrix4();
    const sph = new THREE.Sphere();
    const b = m.buildings[0];

    let maxCalls = 0;
    for (const [vx, vz, agl, lx, lz, pitch] of [
      [b.x - 18, b.z, 1.7, 1, 0, 0],
      [0, 0, 1.7, 1, 0.3, 0],
      [40, 40, 120, 1, 1, -60]
    ]) {
      const gy = m.getTerrainHeightAt(vx, vz);
      const viewer = { x: vx, y: gy + agl, z: vz };
      cam.position.set(vx, gy + agl, vz);
      cam.lookAt(vx + lx, gy + agl + pitch, vz + lz);
      for (let i = 0; i < 2; i++) {
        world.update(0.016, 1 + i * 0.016, null, null, viewer);
        world.updateRenderBudget(viewer, cam, 0.3);
      }
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      scene.updateMatrixWorld(true);

      let calls = 0;
      scene.traverseVisible((o) => {
        if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
        if (o.isInstancedMesh && o.count === 0) return;
        if (o.material && !Array.isArray(o.material) && o.material.visible === false) return;
        if (o.frustumCulled && !o.isSprite) {
          if (o.isInstancedMesh) {
            if (!o.boundingSphere) o.computeBoundingSphere();
            sph.copy(o.boundingSphere);
          } else {
            const g = o.geometry;
            if (!g.boundingSphere) g.computeBoundingSphere();
            sph.copy(g.boundingSphere);
          }
          sph.applyMatrix4(o.matrixWorld);
          if (!frustum.intersectsSphere(sph)) return;
        }
        calls++;
      });
      maxCalls = Math.max(maxCalls, calls);
    }

    // Verificar que al reconstruir/limpiar no se destruyen los prototipos ni materiales compartidos
    const sharedGeoCount = world.sharedGeometries.size;
    const sharedMatCount = world.sharedMaterials.size;
    world.clearGroup(world.structuresGroup);
    world.clearGroup(world.foliageGroup);
    assert.equal(world.sharedGeometries.size, sharedGeoCount);
    assert.equal(world.sharedMaterials.size, sharedMatCount);
    return maxCalls;
  };

  const lowMax = measureMaxCalls(QUALITY_PRESETS.baja);
  const highMax = measureMaxCalls(QUALITY_PRESETS.alta);
  assert.ok(lowMax < 300, `Calidad Baja excede presupuesto: ${lowMax} >= 300`);
  assert.ok(highMax < 600, `Calidad Alta excede presupuesto: ${highMax} >= 600`);
});
