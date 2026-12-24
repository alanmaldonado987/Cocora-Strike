// tools/rust/escenaRecast.mjs
// Exporta la navegación de los bots en un mapa (geometría y malla de server/nav/, rutas y una multitud de 14 agentes) con
// lo que dio el WASM de Recast del juego, para que rust/cocora-recast-paridad la repita con Recast nativo y compare bit
// a bit (fase 2a de la migración).
//
//   node tools/rust/escenaRecast.mjs <mapId> [--semilla 12345] [--pasos 2000] [--rutas 500] [--salida <archivo>]
//        → rust/cocora-recast-paridad/escenas/<mapId>.bin.gz
//
// Formato (little-endian, con gzip): «CRNV» u32 versión=1; configuración, 15 f64 en el orden de CONFIG_KEYS; u32 n,
// f32×n vértices; u32 n, u32×n índices; u32 n, u8×n malla exportada (exportNavMesh). Rutas: u32 n y por cada una f32×3
// desde, f32×3 hasta, i32 puntos (−1 sin ruta), f32×3 por punto. Multitud: u32 puestos, f32 dt, u32 pasos y por cada paso
// u32 órdenes (u8 clase, u8 puesto, f32×4: ver OP) y luego, por puesto, u8 activo, u8 estado, u8 estado del objetivo,
// f32×3 posición y f32×3 velocidad (ceros si no está activo).

import fs from 'node:fs/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { init as initRecast, exportNavMesh, importNavMesh, Crowd, NavMeshQuery } from '@recast-navigation/core';
import { generateTiledNavMesh } from '@recast-navigation/generators';
import { generateMap, initPhysicsEngine } from '../../shared/mapData.js';
import { PLAYER_RADIUS, SIM_DT } from '../../shared/config.js';
import { createRNG } from '../../shared/math.js';
import { buildNavConfig, buildNavGeometry, navAgentFor } from '../../server/nav/navGeometry.js';
import { computeNavPath } from '../../server/nav/navService.js';
import { CROWD_MAX_AGENTS } from '../../server/nav/botCrowd.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BOTS = 14;
const CONFIG_KEYS = ['cs', 'ch', 'tileSize', 'walkableSlopeAngle', 'walkableHeight', 'walkableClimb', 'walkableRadius',
  'maxEdgeLen', 'maxSimplificationError', 'minRegionArea', 'mergeRegionArea', 'maxVertsPerPoly', 'detailSampleDist',
  'detailSampleMaxError'];
/** Trozos de malla por baldosa que usa generateTiledNavMesh si no se le dice otra cosa. */
const TRIS_PER_CHUNK = 256;
/** Clases de orden, las que da server/nav/botCrowd.js: agregar (x, y, z, velocidad), objetivo, teletransporte, velocidad y quitar. */
const OP = Object.freeze({ add: 0, goal: 1, teleport: 2, maxSpeed: 3, remove: 4 });
/** Los de AGENT_PARAMS en server/nav/botCrowd.js; en Rust, `agregar` de puente.cpp. */
const AGENT_PARAMS = Object.freeze({
  radius: PLAYER_RADIUS, height: 1.8, maxAcceleration: 30, collisionQueryRange: 3, pathOptimizationRange: 12, separationWeight: 2
});
const EXTENTS = { x: 3, y: 6, z: 3 };
/** Cada cuántos pasos pide el bot otra vez su objetivo (CROWD_RETARGET_MS) y cada cuántos lo cambia. */
const RETARGET_STEPS = 180;
const NEW_GOAL_STEPS = 420;

/** Subir o bajar esto (m) andando es cambiar de piso. */
const FLOOR_M = 2.2;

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
  /** @param {number} v */ u8(v) { this.room(1); this.at = this.buf.writeUInt8(v, this.at); }
  /** @param {number} v */ u32(v) { this.room(4); this.at = this.buf.writeUInt32LE(v, this.at); }
  /** @param {number} v */ i32(v) { this.room(4); this.at = this.buf.writeInt32LE(v, this.at); }
  /** @param {number} v */ f32(v) { this.room(4); this.at = this.buf.writeFloatLE(v, this.at); }
  /** @param {number} v */ f64(v) { this.room(8); this.at = this.buf.writeDoubleLE(v, this.at); }
  /** @param {{ x: number, y: number, z: number }} p */ vec(p) { this.f32(p.x); this.f32(p.y); this.f32(p.z); }
  /** @param {ArrayBufferView} a */
  raw(a) {
    const bytes = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
    this.room(bytes.length);
    bytes.copy(this.buf, this.at);
    this.at += bytes.length;
  }
  bytes() { return this.buf.subarray(0, this.at); }
}

/** Puntos al azar sobre la malla, en cualquier piso. */
function pointPicker(query, positions, rng) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], positions[i]);
    hi[i % 3] = Math.max(hi[i % 3], positions[i]);
  }
  return () => {
    for (let tries = 0; tries < 10000; tries++) {
      const [x, y, z] = lo.map((v, i) => v + rng() * (hi[i] - v));
      const r = query.findNearestPoly({ x, y, z }, { halfExtents: { x: 2, y: 2, z: 2 } });
      if (r.success && r.nearestRef) return { x: r.nearestPoint.x, y: r.nearestPoint.y, z: r.nearestPoint.z };
    }
    throw new Error('la malla no tiene dónde pararse');
  };
}

/** Órdenes de un paso: las de una partida (entrar, objetivo, retomarlo, empujones, cambio de velocidad, salir). */
function stepOps(step, slots, pick, rng) {
  const ops = [];
  for (let s = 0; s < BOTS; s++) {
    const slot = slots[s];
    const t = step + s * 29;
    if (!slot.agent) {
      if (step >= slot.backAt) {
        slot.goal = pick();
        ops.push([OP.add, s, pick(), rng() < 0.5 ? 6 : 4.2], [OP.goal, s, slot.goal]);
      }
      continue;
    }
    if (t % 701 === 700) {
      slot.backAt = step + 40;
      ops.push([OP.remove, s]);
      continue;
    }
    if (t % 311 === 310) {
      const p = slot.agent.position();
      ops.push([OP.teleport, s, { x: p.x + rng() * 3 - 1.5, y: p.y, z: p.z + rng() * 3 - 1.5 }], [OP.goal, s, slot.goal]);
    } else if (t % NEW_GOAL_STEPS === 0) {
      slot.goal = pick();
      ops.push([OP.goal, s, slot.goal]);
    } else if (t % RETARGET_STEPS === 0) ops.push([OP.goal, s, slot.goal]);
    if (t % 97 === 0) ops.push([OP.maxSpeed, s, { x: 1.5 + rng() * 5, y: 0, z: 0 }]);
  }
  return ops;
}

function applyOp(crowd, slots, [kind, s, p, speed]) {
  const slot = slots[s];
  if (kind === OP.add) slot.agent = crowd.addAgent(p, { ...AGENT_PARAMS, maxSpeed: speed });
  else if (kind === OP.goal) slot.agent.requestMoveTarget(p);
  else if (kind === OP.teleport) slot.agent.teleport(p);
  else if (kind === OP.maxSpeed) slot.agent.updateParameters({ maxSpeed: p.x });
  else {
    crowd.removeAgent(slot.agent);
    slot.agent = null;
  }
}

/** Multitud completa: órdenes y estado en cada paso. Devuelve cuánto tardó cada paso (ms) y los cambios de piso. */
function writeCrowd(w, navMesh, pick, rng, steps) {
  const crowd = new Crowd(navMesh, { maxAgents: CROWD_MAX_AGENTS, maxAgentRadius: 0.6 });
  crowd.navMeshQuery.defaultQueryHalfExtents = EXTENTS;
  const slots = Array.from({ length: BOTS }, () => ({ agent: null, goal: null, backAt: 0 }));
  // Altura mínima y máxima de cada bot desde que entró o lo empujaron, y lo más que subió o bajó andando
  const span = Array.from({ length: BOTS }, () => ({ low: Infinity, high: -Infinity, most: 0 }));
  const ms = [];
  let moving = 0;
  w.u32(BOTS);
  w.f32(SIM_DT);
  w.u32(steps);
  for (let step = 0; step < steps; step++) {
    const ops = stepOps(step, slots, pick, rng);
    w.u32(ops.length);
    for (const [kind, s, p = { x: 0, y: 0, z: 0 }, speed = 0] of ops) {
      w.u8(kind);
      w.u8(s);
      w.vec(p);
      w.f32(speed);
    }
    const t0 = performance.now();
    for (const op of ops) applyOp(crowd, slots, op);
    crowd.update(SIM_DT);
    ms.push(performance.now() - t0);
    for (const [kind, s] of ops) if (kind === OP.add || kind === OP.teleport) Object.assign(span[s], { low: Infinity, high: -Infinity });
    slots.forEach(({ agent }, s) => {
      const p = agent?.position() ?? { x: 0, y: 0, z: 0 };
      const v = agent?.velocity() ?? { x: 0, y: 0, z: 0 };
      w.u8(agent ? 1 : 0);
      w.u8(agent?.state() ?? 0);
      w.u8(agent?.raw.targetState ?? 0);
      w.vec(p);
      w.vec(v);
      if (!agent) return;
      if (Math.hypot(v.x, v.z) > 0.5) moving++;
      const h = span[s];
      h.low = Math.min(h.low, p.y);
      h.high = Math.max(h.high, p.y);
      h.most = Math.max(h.most, h.high - h.low);
    });
  }
  crowd.destroy();
  return { ms, moving: moving / (steps * BOTS), climbed: span.filter((h) => h.most > FLOOR_M).length };
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    semilla: { type: 'string', default: '12345' },
    pasos: { type: 'string', default: '2000' },
    rutas: { type: 'string', default: '500' },
    salida: { type: 'string' }
  }
});
const mapId = positionals[0];
if (!mapId) {
  console.error('uso: node tools/rust/escenaRecast.mjs <mapId> [--semilla n] [--pasos n] [--rutas n] [--salida archivo]');
  process.exit(2);
}
await Promise.all([
  initRecast(),
  initPhysicsEngine({ loadAsset: (rel) => fs.readFile(path.join(ROOT, 'client', 'assets', 'models', rel)) })
]);
const seed = Number(values.semilla);
const map = generateMap(seed, mapId);
const geo = buildNavGeometry(map);
const config = buildNavConfig(navAgentFor(map));
const t0 = performance.now();
const built = generateTiledNavMesh(geo.positions, geo.indices, config);
const buildMs = performance.now() - t0;
if (!built.success) throw new Error(built.error);
const mesh = exportNavMesh(built.navMesh);

const w = new Writer();
w.raw(Buffer.from('CRNV'));
w.u32(1);
for (const key of CONFIG_KEYS) w.f64(config[key]);
w.f64(TRIS_PER_CHUNK);
w.u32(geo.positions.length);
w.raw(geo.positions);
w.u32(geo.indices.length);
w.raw(geo.indices);
w.u32(mesh.length);
w.raw(mesh);

// Como el servidor: la malla del hilo se importa y sobre ella van las consultas y la multitud
const { navMesh } = importNavMesh(mesh);
const nav = { navMesh, query: new NavMeshQuery(navMesh) };
const rng = createRNG(seed + 7);
const pick = pointPicker(nav.query, geo.positions, rng);
const routes = Number(values.rutas);
let found = 0;
w.u32(routes);
for (let i = 0; i < routes; i++) {
  const from = pick();
  const to = pick();
  w.vec(from);
  w.vec(to);
  const points = computeNavPath(nav, from, to);
  w.i32(points ? points.length : -1);
  for (const p of points ?? []) w.vec(p);
  if (points) found++;
}
const crowd = writeCrowd(w, navMesh, pick, rng, Number(values.pasos));

const out = values.salida ?? path.join(ROOT, 'rust/cocora-recast-paridad/escenas', `${mapId}.bin.gz`);
mkdirSync(path.dirname(out), { recursive: true });
const gz = gzipSync(w.bytes(), { level: 9 });
writeFileSync(out, gz);
const sorted = [...crowd.ms].sort((a, b) => a - b);
const at = (q) => sorted[Math.floor(q * (sorted.length - 1))].toFixed(3);
console.log(`${mapId}: ${geo.indices.length / 3} triángulos, malla de ${mesh.length} bytes en ${Math.round(buildMs)} ms, ${found} de ` +
  `${routes} rutas; multitud: ${crowd.ms.length} pasos, ${Math.round(crowd.moving * 100)} % andando, ${crowd.climbed} de ${BOTS} ` +
  `cambiaron de piso, mediana ${at(0.5)} ms, p99 ${at(0.99)} ms; ${(gz.length / 1e6).toFixed(2)} MB en ${out}`);
process.exit(0);
