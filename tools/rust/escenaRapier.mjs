// tools/rust/escenaRapier.mjs
// Exporta el mundo de colisión Rapier de un mapa (el mismo que arma shared/physics/rapierWorld.js) y el resultado de
// 50.000 rayos lanzados en el WASM del juego, para que rust/cocora-rapier-paridad lo reconstruya en Rapier nativo y
// compare rayo a rayo.
//
//   node tools/rust/escenaRapier.mjs <mapId> [semilla]      → rust/cocora-rapier-paridad/escenas/<mapId>.bin.gz
//   node tools/rust/escenaRapier.mjs --minima <salida>       → escena pequeña de prueba (heightfield 8×8, trimesh,
//                                                              cuboid, cilindro y 500 rayos)
//
// Formato (little-endian, comprimido con gzip): «CRPS» u32 versión=2, u32 colliders y por cada uno: u8 tipo
// (0 heightfield, 1 trimesh, 2 cuboid, 3 cylinder), f32×3 traslación, f32×4 rotación (x, y, z, w) y su forma
// (heightfield: u32 filas, u32 columnas, f32×3 escala, u32 banderas, u32 n, f32×n alturas en columnas; trimesh:
// u32 banderas, u32 nv, f32×nv, u32 ni, u32×ni; cuboid: f32×3 semiejes; cylinder: f32 media altura, f32 radio). Luego u32 rayos y por cada uno:
// f32×3 origen, f32×3 dirección, f32 distancia máxima, i32 collider de castRay (−1 sin impacto), f32 distancia,
// i32 collider de castRayAndGetNormal, f32 distancia, f32×3 normal. Todo número es f32, como dentro de Rapier.

import fs from 'node:fs/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRNG } from '../../shared/math.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RAYS = 50000;
const MAX_TOI = 500;

/** Escritor binario que crece solo. */
class Writer {
  constructor() {
    this.buf = Buffer.alloc(1 << 20);
    this.at = 0;
  }
  /** @param {number} n */
  room(n) {
    if (this.at + n <= this.buf.length) return;
    const next = Buffer.alloc(Math.max(this.buf.length * 2, this.at + n));
    this.buf.copy(next, 0, 0, this.at);
    this.buf = next;
  }
  /** @param {number} v */ u8(v) { this.room(1); this.buf.writeUInt8(v, this.at); this.at += 1; }
  /** @param {number} v */ u32(v) { this.room(4); this.buf.writeUInt32LE(v, this.at); this.at += 4; }
  /** @param {number} v */ i32(v) { this.room(4); this.buf.writeInt32LE(v, this.at); this.at += 4; }
  /** @param {number} v */ f32(v) { this.room(4); this.buf.writeFloatLE(v, this.at); this.at += 4; }
  /** @param {ArrayLike<number>} a */ f32s(a) { this.u32(a.length); for (let i = 0; i < a.length; i++) this.f32(a[i]); }
  /** @param {ArrayLike<number>} a */ u32s(a) { this.u32(a.length); for (let i = 0; i < a.length; i++) this.u32(a[i]); }
  bytes() { return this.buf.subarray(0, this.at); }
}

/**
 * Escribe colliders y rayos del mundo.
 * @param {any} R módulo de Rapier ya iniciado
 * @param {any} world
 * @param {number} half media anchura donde caen los orígenes de los rayos
 * @param {number} rays
 * @param {number} [top] altura máxima de los orígenes
 */
function exportWorld(R, world, half, rays, top = 200) {
  const w = new Writer();
  w.buf.write('CRPS', 0, 'ascii');
  w.at = 4;
  w.u32(2);
  /** @type {any[]} */
  const colliders = [];
  world.forEachCollider((/** @type {any} */ c) => colliders.push(c));
  /** @type {Map<number, number>} handle → índice en orden de creación */
  const indexOf = new Map(colliders.map((c, i) => [c.handle, i]));
  w.u32(colliders.length);
  for (const c of colliders) {
    const s = c.shape;
    const type = { [R.ShapeType.HeightField]: 0, [R.ShapeType.TriMesh]: 1, [R.ShapeType.Cuboid]: 2, [R.ShapeType.Cylinder]: 3 }[s.type];
    if (type === undefined) throw new Error(`forma sin exportar: ${s.type}`);
    w.u8(type);
    const t = c.translation();
    const q = c.rotation();
    for (const v of [t.x, t.y, t.z, q.x, q.y, q.z, q.w]) w.f32(v);
    if (type === 0) {
      w.u32(s.nrows);
      w.u32(s.ncols);
      for (const v of [s.scale.x, s.scale.y, s.scale.z]) w.f32(v);
      w.u32(s.flags ?? 0);
      w.f32s(s.heights);
    } else if (type === 1) {
      w.u32(s.flags ?? 0);
      w.f32s(s.vertices);
      w.u32s(s.indices);
    } else if (type === 2) {
      for (const v of [s.halfExtents.x, s.halfExtents.y, s.halfExtents.z]) w.f32(v);
    } else {
      w.f32(s.halfHeight);
      w.f32(s.radius);
    }
  }

  const rng = createRNG(20261219);
  const f = Math.fround;
  const uniform = (/** @type {number} */ a, /** @type {number} */ b) => a + (b - a) * rng();
  const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  w.u32(rays);
  for (let i = 0; i < rays; i++) {
    let dx = uniform(-1, 1);
    let dy = rng() < 0.6 ? -uniform(0.2, 1) : uniform(-1, 1);
    let dz = uniform(-1, 1);
    const len = Math.hypot(dx, dy, dz) || 1;
    // Los mismos f32 en Rapier JS y en el de Rust
    const o = [f(uniform(-half, half)), f(uniform(0, top)), f(uniform(-half, half))];
    const d = [f(dx / len), f(dy / len), f(dz / len)];
    [ray.origin.x, ray.origin.y, ray.origin.z] = o;
    [ray.dir.x, ray.dir.y, ray.dir.z] = d;
    for (const v of [...o, ...d, MAX_TOI]) w.f32(v);
    const hit = world.castRay(ray, MAX_TOI, true);
    w.i32(hit ? /** @type {number} */ (indexOf.get(hit.collider.handle)) : -1);
    w.f32(hit ? hit.timeOfImpact : 0);
    const hn = world.castRayAndGetNormal(ray, MAX_TOI, true);
    w.i32(hn ? /** @type {number} */ (indexOf.get(hn.collider.handle)) : -1);
    w.f32(hn ? hn.timeOfImpact : 0);
    for (const v of hn ? [hn.normal.x, hn.normal.y, hn.normal.z] : [0, 0, 0]) w.f32(v);
  }
  return { bytes: gzipSync(w.bytes()), colliders: colliders.length };
}

/** Escena pequeña para la prueba automática de Rust (tests/escena_minima.rs). */
async function minima() {
  const mod = await import('@dimforge/rapier3d-deterministic-compat');
  const R = mod.default ?? mod;
  await R.init();
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  const rng = createRNG(7);
  const heights = new Float32Array(9 * 9).map(() => rng() * 6);
  world.createCollider(R.ColliderDesc.heightfield(8, 8, heights, { x: 40, y: 1, z: 40 }));
  const verts = new Float32Array([0, 0, 0, 4, 0, 0, 0, 4, 0, 4, 4, 2]);
  world.createCollider(R.ColliderDesc.trimesh(verts, new Uint32Array([0, 1, 2, 1, 3, 2])).setTranslation(-6, 5, 3).setRotation({ x: 0, y: Math.sin(0.3), z: 0, w: Math.cos(0.3) }));
  world.createCollider(R.ColliderDesc.cuboid(2, 3, 1.5).setTranslation(5, 4, -5));
  world.createCollider(R.ColliderDesc.cylinder(2.5, 1.2).setTranslation(-8, 6, -8));
  world.step();
  const out = exportWorld(R, world, 20, 500, 12);
  world.free();
  return out;
}

/** Mundo real del mapa, armado como en el juego (test/rapierWorld.test.js). */
async function mapa(/** @type {string} */ mapId, /** @type {number | undefined} */ seed) {
  const { generateMap } = await import('../../shared/map/mapRegistry.js');
  const { initPhysicsEngine, attachPhysicsWorld } = await import('../../shared/physics/rapierWorld.js');
  const { DEFAULT_MAP_SEED, WORLD_HALF } = await import('../../shared/config.js');
  await initPhysicsEngine({ loadAsset: (rel) => fs.readFile(path.join(ROOT, 'client/assets/models', rel)) });
  const mod = await import('@dimforge/rapier3d-deterministic-compat');
  const R = mod.default ?? mod;
  const map = generateMap(seed ?? DEFAULT_MAP_SEED, mapId);
  const physics = attachPhysicsWorld(map);
  if (!physics) throw new Error('no se armó el mundo de Rapier');
  return exportWorld(R, physics.world, map.worldHalf ?? WORLD_HALF, RAYS);
}

const args = process.argv.slice(2);
const t0 = performance.now();
let out;
let file;
if (args[0] === '--minima') {
  file = path.resolve(args[1]);
  out = await minima();
} else {
  if (!args[0]) throw new Error('uso: node tools/rust/escenaRapier.mjs <mapId> [semilla] | --minima <salida>');
  const dir = path.join(ROOT, 'rust/cocora-rapier-paridad/escenas');
  mkdirSync(dir, { recursive: true });
  file = path.join(dir, `${args[0]}.bin.gz`);
  out = await mapa(args[0], args[1] === undefined ? undefined : Number(args[1]));
}
writeFileSync(file, out.bytes);
console.log(`${out.colliders} colliders, ${(out.bytes.length / 1e6).toFixed(2)} MB → ${file} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
