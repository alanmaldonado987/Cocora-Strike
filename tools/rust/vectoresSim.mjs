// tools/rust/vectoresSim.mjs
// Vectores del movimiento del jugador (rust/cocora-sim, fase 1e-1 de docs/MIGRACION_RUST.md): Node escribe lo
// esperado en rust/cocora-sim/tests/data/ y `cargo test -p cocora-sim` lo compara.
//
//   node tools/rust/vectoresSim.mjs [modos...] [mapas...] [--traza]
//
// Modos (sin modos, todos):
//   estado     sim_estado.txt: huella del estado y los eventos recién creados, del jugador en la Luna del Río, de un
//              vehículo de cada tipo y de sus eventos
//   mapas      sim_mapas.txt: lo que el movimiento le pregunta a cada mapa jugable (MapaFisico en Rust)
//   funciones  sim_funciones.txt: las funciones exportadas de collision.js, playerController.js y config.js que usa
//              el movimiento, con casos al azar en cada mapa
//   recorrido  sim_<mapId>.txt: el recorrido de recorridoSim.mjs (semilla 20261302) en cada mapa, o en los mapas
//              pedidos; con --traza, las hojas de cada paso en tests/data/trazas/sim_<mapId>.txt (fuera de git)
//   vehiculos  sim_veh_<mapId>.txt: el recorrido de recorridoVehiculos.mjs (semilla 20261308); con --traza, en
//              tests/data/trazas/sim_veh_<mapId>.txt

import { mkdirSync, writeFileSync } from 'node:fs';
import { recorridoSim, areaSim, SEMILLA_RECORRIDO } from './recorridoSim.mjs';
import { recorridoVehiculos, SEMILLA_VEHICULOS } from './recorridoVehiculos.mjs';
import { shaLineas } from './huellaValle.mjs';
import { fileURLToPath } from 'node:url';
import { createPlayerKinematicState, createStepEvents } from '../../shared/physics/playerController.js';
import { hojasPaso, hojasVehiculo } from './huellaSim.mjs';
import { createVehicleState, createVehicleEvents } from '../../shared/physics/vehicleController.js';
import {
  VEHICLE_TYPES,
  vehicleLocalToWorld,
  worldToVehicleLocal,
  seatWorldPos,
  seatCanShoot,
  findExitPosition
} from '../../shared/vehicles.js';
import { pushBodyOut } from '../../shared/physics/bodyPush.js';
import { startFerrisEnter } from '../../shared/map/ferrisRide.js';
import {
  getWaterDepthAt,
  isSwimmingAt,
  getSwimFloatY,
  stepCharacterPhysics
} from '../../shared/physics/collision.js';
import {
  hasCapsuleClearance,
  applyGroundFriction,
  applyAirFriction,
  accelerateHorizontal
} from '../../shared/physics/playerController.js';
import {
  computeTargetDescentSpeed,
  PLAYER_STATE,
  PLAYER_RADIUS,
  PLAYER_HEIGHT,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_PRONE_HEIGHT
} from '../../shared/config.js';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { createRNG } from '../../shared/math.js';
import { findVaultableObstacle } from '../../shared/physics/vault.js';
import { detectCover, readCoverInput, stepCover, COVER_CONFIG } from '../../shared/physics/cover.js';
import { bits } from './huellaValle.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-sim/tests/data/', import.meta.url));

/** @param {string} nombre @param {string[]} lineas */
function escribir(nombre, lineas) {
  mkdirSync(DATOS, { recursive: true });
  writeFileSync(DATOS + nombre, lineas.join('\n') + '\n');
  console.log(`${nombre}: ${lineas.length} líneas`);
}

/** Los mapas jugables y su semilla en los vectores. */
/**
 * Casos del modo `funciones` (por mapa, salvo `puras`). Van a git con sus entradas, así que pesan: el recorrido ya
 * prueba todo junto en 10.000 pasos por mapa, y aquí basta con que cada consulta tenga sus ramas cubiertas.
 */
const CASOS = Object.freeze({ punto: 500, salto: 1000, cober: 600, secuencias: 40, pasosSecuencia: 20, puras: 1000, carro: 150, limite: 50, salidas: 4000 });

export const MAPAS_SIM = Object.freeze([
  ['cocora', 202699],
  ['malecon_rio', 202699],
  ['pueblo_atomico', 7],
  ['carguero', 7]
]);

/** @type {Map<string, any>} */
const cache = new Map();
/** El mapa de `id` (uno por corrida: el recorrido no lo cambia). @param {string} id @param {number} seed */
export function mapaSim(id, seed) {
  const k = `${id} ${seed}`;
  if (!cache.has(k)) cache.set(k, generateMap(seed, id));
  return cache.get(k);
}

/** Un número o `undefined` en hex. @param {number|undefined} v */
const nu = (v) => (v === undefined ? 'undefined' : bits(v));


/**
 * Un punto al azar del mapa: la mitad junto a un colisionador al azar (±2 m de su centro, cerca de su cima), la otra
 * mitad suelta en el área, cerca del terreno.
 * @param {any} map @param {() => number} rng @param {number} i
 */
export function puntoSim(map, rng, i) {
  const todos = map.colliders.allColliders;
  if (i % 2 === 0) {
    const c = todos[Math.floor(rng() * todos.length)];
    const cx = c.type === 'cylinder' ? c.x : (c.minX + c.maxX) / 2;
    const cz = c.type === 'cylinder' ? c.z : (c.minZ + c.maxZ) / 2;
    return { x: cx + (rng() - 0.5) * 4, y: c.maxY + (rng() - 0.7) * 3, z: cz + (rng() - 0.5) * 4 };
  }
  const a = areaSim(map);
  const x = a.minX + (a.maxX - a.minX) * rng();
  const z = a.minZ + (a.maxZ - a.minZ) * rng();
  return { x, y: map.getTerrainHeightAt(x, z) + (rng() - 0.3) * 6, z };
}

/** Un número al azar en [a, b), a veces NaN (`pNan`). @param {() => number} rng */
const azar = (rng, a, b, pNan = 0) => (rng() < pNan ? NaN : a + (b - a) * rng());
const hs = (/** @type {number[]} */ v) => v.map(bits).join(' ');
const ALTOS = [PLAYER_HEIGHT, PLAYER_CROUCH_HEIGHT, PLAYER_PRONE_HEIGHT];

/** Colisionadores donde se prueban saltos y cobertura: en el Carguero, la mitad entre ventanas y contenedores. */
function blancosSim(map) {
  const todos = map.colliders.allColliders;
  const especiales = [
    ...(map.windows || []).map((w) => w.collider).filter(Boolean),
    ...todos.filter((c) => c.walkableTop && c.meta?.container !== undefined)
  ];
  return { todos, especiales };
}

/**
 * Un jugador a 0,3–1,5 m del borde de un colisionador al azar, mirándolo (±0,6 rad), con los pies en el piso bajo la base del colisionador
 * (a veces un poco más arriba o más abajo).
 * @param {any} map @param {() => number} rng @param {{ todos: any[], especiales: any[] }} b
 */
function junto(map, rng, b) {
  const lista = b.especiales.length && rng() < 0.5 ? b.especiales : b.todos;
  const c = lista[Math.floor(rng() * lista.length)];
  const box = c.type === 'cylinder' ? { minX: c.x, maxX: c.x, minZ: c.z, maxZ: c.z } : c;
  const r0 = c.type === 'cylinder' ? c.r : 0;
  const qx = box.minX - 2 - r0 + (box.maxX - box.minX + 4 + 2 * r0) * rng();
  const qz = box.minZ - 2 - r0 + (box.maxZ - box.minZ + 4 + 2 * r0) * rng();
  const bx = Math.max(box.minX, Math.min(box.maxX, qx));
  const bz = Math.max(box.minZ, Math.min(box.maxZ, qz));
  let nx = qx - bx;
  let nz = qz - bz;
  const l = Math.hypot(nx, nz);
  if (l < 1e-6) {
    const a = rng() * 2 * Math.PI;
    nx = Math.sin(a);
    nz = Math.cos(a);
  } else {
    nx /= l;
    nz /= l;
  }
  const d = r0 + 0.3 + 1.2 * rng();
  const x = bx + nx * d;
  const z = bz + nz * d;
  const yaw = Math.atan2(-nx, -nz) + (rng() - 0.5) * 1.2;
  let y = map.getFloorBelowY(x, c.minY + 0.5, z);
  if (rng() < 0.2) y += (rng() - 0.5) * 1.2;
  return { x, y, z, yaw };
}

/** Las banderas que mira canCover, como texto de 0 y 1. */
const BANDERAS_COB = ['onGround', 'isSwimming', 'isSliding', 'isVaulting', 'isProne', 'isDiving', 'isCrouching'];
const bandCob = (st) => BANDERAS_COB.map((k) => (st[k] ? 1 : 0)).join('');
/** Lo que cambia stepCover. */
const salidaCob = (st) => `${hs([st.coverMode, st.coverNx, st.coverNz, st.coverTop, st.coverSide, st.coverPeek, st.vx, st.vz])} ${st.isCrouching ? 1 : 0}`;

const MODOS = {
  estado() {
    const lineas = hojasPaso(createPlayerKinematicState(), createStepEvents());
    const enRueda = { ...createPlayerKinematicState(), ridingAttraction: startFerrisEnter(3, 1, { x: 1, y: 2, z: 3 }, 4, 5, 2) };
    lineas.push(...hojasPaso(enRueda, createStepEvents()));
    for (const tipo of Object.keys(VEHICLE_TYPES)) lineas.push(...hojasVehiculo(createVehicleState(tipo, 1, 2, 3, 0.5), createVehicleEvents()));
    escribir('sim_estado.txt', lineas);
  },
  mapas() {
    const lineas = [];
    const out = { x: 0, z: 0 };
    for (const [id, seed] of MAPAS_SIM) {
      const map = mapaSim(id, seed);
      const pb = map.playBounds;
      lineas.push(
        `info ${id} ${map.mapId} ${nu(map.waterLevel)} ${nu(map.worldHalf)} ${nu(map.riverCurrentSpeed)} ${nu(map.attractions?.ferris?.corridorRotY)} ${pb ? [pb.minX, pb.maxX, pb.minZ, pb.maxZ].map(bits).join(' ') : 'undefined'}`
      );
      const todos = map.colliders.allColliders;
      for (const w of map.windows || []) lineas.push(`ventana ${id} ${w.id} = ${w.collider ? todos.indexOf(w.collider) : -1}`);
      const rng = createRNG(20261301);
      const a = areaSim(map);
      for (let i = 0; i < 300; i++) {
        let x, z, y;
        if (i % 2 === 0) {
          const c = todos[Math.floor(rng() * todos.length)];
          const cx = c.type === 'cylinder' ? c.x : (c.minX + c.maxX) / 2;
          const cz = c.type === 'cylinder' ? c.z : (c.minZ + c.maxZ) / 2;
          x = cx + (rng() - 0.5) * 4;
          z = cz + (rng() - 0.5) * 4;
          y = c.maxY + (rng() - 0.7) * 3;
        } else {
          x = a.minX + (a.maxX - a.minX) * rng();
          z = a.minZ + (a.maxZ - a.minZ) * rng();
          y = map.getTerrainHeightAt(x, z) + (rng() - 0.3) * 6;
        }
        let flujo = '-';
        if (typeof map.getWaterFlowAt === 'function') {
          map.getWaterFlowAt(x, z, out);
          flujo = `${bits(out.x)} ${bits(out.z)}`;
        }
        const r = [
          map.getGroundHeightAt(x, z),
          map.getGroundHeightAt(x, z, y),
          map.getTerrainHeightAt(x, z),
          map.getFloorBelowY(x, y, z)
        ];
        lineas.push(
          `mapa ${id} ${[x, y, z].map(bits).join(' ')} = ${r.map(bits).join(' ')} ${map.isInWater(x, y, z) ? 1 : 0} ${flujo}`
        );
      }
    }
    // map.limitPosition (solo el Malecón): puntos dentro y fuera del área, con los márgenes que usan los vehículos
    for (const [id, seed] of MAPAS_SIM) {
      const map = mapaSim(id, seed);
      const rng = createRNG(20261306);
      const a = areaSim(map);
      const ax = (a.maxX - a.minX) * 0.2;
      const az = (a.maxZ - a.minZ) * 0.2;
      for (let i = 0; i < CASOS.limite; i++) {
        const x = a.minX - ax + (a.maxX - a.minX + 2 * ax) * rng();
        const z = a.minZ - az + (a.maxZ - a.minZ + 2 * az) * rng();
        const margen = [0, 2, 3.5][i % 3];
        const r = typeof map.limitPosition === 'function' ? map.limitPosition(x, z, margen) : null;
        lineas.push(`limite ${id} ${hs([x, z, margen])} = ${r ? hs([r.x, r.z]) : '-'}`);
      }
    }
    escribir('sim_mapas.txt', lineas);
  },
  funciones() {
    const lineas = [];
    for (const [id, seed] of MAPAS_SIM) {
      const map = mapaSim(id, seed);
      const rng = createRNG(20261302);
      for (let i = 0; i < CASOS.punto; i++) {
        const p = puntoSim(map, rng, i);
        lineas.push(`prof ${id} ${hs([p.x, p.z])} = ${bits(getWaterDepthAt(map, p.x, p.z))}`);
        lineas.push(`nada ${id} ${hs([p.x, p.y, p.z])} = ${isSwimmingAt(map, p.x, p.y, p.z) ? 1 : 0}`);
        lineas.push(`flote ${id} ${hs([p.x, p.z])} = ${bits(getSwimFloatY(map, p.x, p.z))}`);
        const alto = ALTOS[i % 3];
        const radio = i % 5 === 0 ? PLAYER_RADIUS * 0.9 : PLAYER_RADIUS;
        lineas.push(`cabe ${id} ${hs([p.x, p.y, p.z, radio, alto])} = ${hasCapsuleClearance(map, p.x, p.y, p.z, radio, alto) ? 1 : 0}`);
        const e = {
          x: p.x,
          y: map.getGroundHeightAt(p.x, p.z, p.y) + azar(rng, -0.3, 1.5),
          z: p.z,
          vy: azar(rng, -12, 8, 0.03),
          onGround: rng() < 0.6
        };
        const mx = azar(rng, -9, 9);
        const mz = azar(rng, -9, 9);
        const dt = i % 7 === 0 ? 0.05 : 1 / 60;
        const g = i % 4 === 0 ? 0 : 22;
        const antes = [e.x, e.y, e.z, e.vy];
        const og = e.onGround;
        stepCharacterPhysics(map, e, mx, mz, dt, g, radio, alto);
        lineas.push(
          `fisico ${id} ${hs(antes)} ${og ? 1 : 0} ${hs([mx, mz, dt, g, radio, alto])} = ${hs([e.x, e.y, e.z, e.vy])} ${e.onGround ? 1 : 0}`
        );
      }
    }
    for (const [id, seed] of MAPAS_SIM) {
      const map = mapaSim(id, seed);
      const b = blancosSim(map);
      const rng = createRNG(20261304);
      for (let i = 0; i < CASOS.salto; i++) {
        const p = junto(map, rng, b);
        const v = findVaultableObstacle(map, p.x, p.y, p.z, p.yaw);
        const res = v
          ? `${hs([v.endX, v.endY, v.endZ, v.apexY])} ${v.obstacleTag} ${hs([v.obstacleTopY])} ${v.kind} ${hs([v.duration, v.dist])} ${v.breakWindowId ?? 'null'}`
          : '-';
        lineas.push(`salto ${id} ${hs([p.x, p.y, p.z, p.yaw])} = ${res}`);
      }
      for (let i = 0; i < CASOS.cober; i++) {
        const p = junto(map, rng, b);
        const reach = i % 2 === 0 ? COVER_CONFIG.reach : COVER_CONFIG.keepReach;
        const h = detectCover(map, p.x, p.y, p.z, p.yaw, undefined, reach);
        lineas.push(`cober ${id} ${hs([p.x, p.y, p.z, p.yaw, reach])} = ${hs([h.mode, h.nx, h.nz, h.top, h.side, h.dist])}`);
      }
      // Secuencias de stepCover: el estado de cobertura pasa de un paso al siguiente; cada línea lleva el de antes
      for (let sq = 0; sq < CASOS.secuencias; sq++) {
        const p = junto(map, rng, b);
        const st = createPlayerKinematicState({ x: p.x, y: p.y, z: p.z, yaw: p.yaw });
        st.onGround = rng() < 0.9;
        st.isSwimming = rng() < 0.03;
        st.isSliding = rng() < 0.03;
        st.isProne = rng() < 0.03;
        if (rng() < 0.03) st.state = PLAYER_STATE.SKYDIVING;
        if (rng() < 0.03) st.deployTimer = 0.4;
        for (let k = 0; k < CASOS.pasosSecuencia; k++) {
          st.x += (rng() - 0.5) * 0.3;
          st.z += (rng() - 0.5) * 0.3;
          st.yaw = rng() < 0.02 ? NaN : p.yaw + (rng() - 0.5) * 2;
          st.vx = (rng() - 0.5) * 8;
          st.vz = (rng() - 0.5) * 8;
          if (rng() < 0.1) st.isCrouching = !st.isCrouching;
          let bits = 0;
          if (rng() < 0.3) bits |= 1;
          if (rng() < 0.05) bits |= 2;
          if (rng() < 0.4) bits |= 4;
          if (rng() < 0.05) bits |= 8;
          const antes = `${hs([st.x, st.y, st.z, st.yaw, st.deployTimer])} ${st.state} ${bandCob(st)} ${salidaCob(st)}`;
          stepCover(st, bits, map);
          lineas.push(`pcob ${id} ${antes} ${bits} = ${salidaCob(st)}`);
        }
      }
    }
    // pushBodyOut con la base de los vehículos de tierra, junto a un colisionador de cada mapa
    const tipos = Object.keys(VEHICLE_TYPES);
    for (const [id, seed] of MAPAS_SIM) {
      const map = mapaSim(id, seed);
      const rng = createRNG(20261305);
      const todos = map.colliders.allColliders;
      for (let i = 0; i < CASOS.carro; i++) {
        const tipo = tipos[Math.floor(rng() * tipos.length)];
        const t = VEHICLE_TYPES[tipo];
        const c = todos[Math.floor(rng() * todos.length)];
        const cx = c.type === 'cylinder' ? c.x : (c.minX + c.maxX) / 2;
        const cz = c.type === 'cylinder' ? c.z : (c.minZ + c.maxZ) / 2;
        const x = cx + (rng() - 0.5) * 6;
        const z = cz + (rng() - 0.5) * 6;
        const veh = {
          x,
          y: map.getTerrainHeightAt(x, z) + (rng() - 0.3) * 1.5,
          z,
          heading: azar(rng, -Math.PI, Math.PI),
          vx: azar(rng, -20, 20),
          vz: azar(rng, -20, 20),
          speed: 0
        };
        veh.speed = azar(rng, -20, 20);
        const antes = hs([veh.x, veh.y, veh.z, veh.heading, veh.vx, veh.vz, veh.speed]);
        let golpe = 0;
        let contactos = 0;
        const STEP = 0.45; // STEP_UP de vehicleController.js
        pushBodyOut(
          veh,
          t.bodyCircles,
          map,
          t.height - (STEP - 0.38),
          (qx, qz) => Math.max(veh.y, map.getGroundHeightAt(qx, qz, veh.y + STEP)) + STEP - 0.38,
          (imp) => {
            contactos++;
            if (imp > golpe) golpe = imp;
          }
        );
        lineas.push(`empuje ${id} ${tipo} ${antes} = ${hs([veh.x, veh.z, veh.vx, veh.vz, veh.speed, golpe])} ${contactos}`);
      }
    }
    const rngC = createRNG(20261307);
    // Ejes del vehículo (vehicleLocalToWorld, worldToVehicleLocal) y asientos (seatWorldPos); un 5 % con cabeceo o
    // alabeo NaN (`veh.pitch || 0`)
    const out = { x: 0, y: 0, z: 0 };
    const vehAzar = () => ({
      x: azar(rngC, -300, 300),
      y: azar(rngC, -5, 60),
      z: azar(rngC, -300, 300),
      heading: azar(rngC, -4, 4),
      pitch: azar(rngC, -0.6, 0.6, 0.05),
      roll: azar(rngC, -1.2, 1.2, 0.05)
    });
    const ejes = (v) => hs([v.x, v.y, v.z, v.heading, v.pitch, v.roll]);
    for (let i = 0; i < CASOS.carro * 4; i++) {
      let v = vehAzar();
      const l = [azar(rngC, -3, 3), azar(rngC, -1, 3), azar(rngC, -5, 5)];
      vehicleLocalToWorld(v, l[0], l[1], l[2], out);
      lineas.push(`vmundo ${ejes(v)} ${hs(l)} = ${hs([out.x, out.y, out.z])}`);
      v = vehAzar();
      const dir = i % 2 === 1;
      const w = dir ? [azar(rngC, -1, 1), azar(rngC, -1, 1), azar(rngC, -1, 1)] : [v.x + azar(rngC, -6, 6), v.y + azar(rngC, -2, 4), v.z + azar(rngC, -6, 6)];
      worldToVehicleLocal(v, w[0], w[1], w[2], out, dir);
      lineas.push(`vlocal ${ejes(v)} ${hs(w)} ${dir ? 1 : 0} = ${hs([out.x, out.y, out.z])}`);
      v = vehAzar();
      const tipo = tipos[Math.floor(rngC() * tipos.length)];
      const n = VEHICLE_TYPES[tipo].seats.length;
      const seat = rngC() < 0.05 ? 0.5 : Math.floor(rngC() * (n + 2)) - 1;
      seatWorldPos(v, VEHICLE_TYPES[tipo], seat, out);
      lineas.push(`asiento ${tipo} ${bits(seat)} ${ejes(v)} = ${hs([out.x, out.y, out.z])}`);
    }
    const rng = createRNG(20261303);
    for (let i = 0; i < CASOS.puras; i++) {
      const st = { prevCoverHeld: rng() < 0.5, prevCrouchHeld: rng() < 0.5 };
      const botones = Math.floor(rng() * 256);
      const wx = rng() < 0.3 ? 0 : azar(rng, -1, 1, 0.02);
      const wz = rng() < 0.3 ? 0 : azar(rng, -1, 1, 0.02);
      const antes = `${st.prevCoverHeld ? 1 : 0}${st.prevCrouchHeld ? 1 : 0}`;
      const bits = readCoverInput(st, botones, wx, wz);
      lineas.push(`leer ${antes} ${botones} ${hs([wx, wz])} = ${bits} ${st.prevCoverHeld ? 1 : 0}`);
    }
    for (let i = 0; i < CASOS.puras; i++) {
      const dt = i % 9 === 0 ? 0 : azar(rng, 0.001, 0.06);
      const s = { vx: azar(rng, -15, 15, 0.02), vz: azar(rng, -15, 15, 0.02) };
      if (i % 11 === 0) s.vx = 0;
      let a = [s.vx, s.vz];
      applyGroundFriction(s, dt);
      lineas.push(`fricS ${hs([...a, dt])} = ${hs([s.vx, s.vz])}`);
      a = [s.vx, s.vz];
      applyAirFriction(s, dt);
      lineas.push(`fricA ${hs([...a, dt])} = ${hs([s.vx, s.vz])}`);
      const ang = azar(rng, -Math.PI, Math.PI);
      const wx = i % 13 === 0 ? 0 : Math.cos(ang);
      const wz = i % 13 === 0 ? 0 : Math.sin(ang);
      const ws = i % 17 === 0 ? 0 : azar(rng, 0, 12);
      const ac = azar(rng, 5, 80);
      a = [s.vx, s.vz];
      accelerateHorizontal(s, wx, wz, ws, ac, dt);
      lineas.push(`acel ${hs([...a, wx, wz, ws, ac, dt])} = ${hs([s.vx, s.vz])}`);
      const alt = azar(rng, -20, 260);
      const est = i % 2 === 0 ? PLAYER_STATE.SKYDIVING : PLAYER_STATE.PARACHUTING;
      const pitch = azar(rng, -1.6, 1.6);
      lineas.push(`desc ${bits(alt)} ${est} ${bits(pitch)} = ${bits(computeTargetDescentSpeed(alt, est, pitch))}`);
    }
    // Desde qué asiento se dispara (seatCanShoot): cada asiento de cada tipo, con el cabeceo y la mirada cerca de los
    // bordes de su arco la mitad de las veces
    const rngA = createRNG(20261309);
    for (const tipo of tipos) {
      for (let seat = 0; seat < VEHICLE_TYPES[tipo].seats.length; seat++) {
        const lado = VEHICLE_TYPES[tipo].seats[seat].exitSide;
        for (let i = 0; i < CASOS.limite; i++) {
          const rumbo = azar(rngA, -4, 4);
          const borde = i % 2 === 0;
          const yaw = borde ? rumbo + (lado * Math.PI) / 2 + (rngA() < 0.5 ? -1 : 1) * azar(rngA, 1.7, 1.8) : azar(rngA, -7, 7);
          const pitch = borde ? azar(rngA, -0.6, 0.7) : azar(rngA, -1.4, 1.4);
          lineas.push(`dispara ${tipo} ${seat} ${hs([rumbo, yaw, pitch])} = ${seatCanShoot(VEHICLE_TYPES[tipo], seat, rumbo, yaw, pitch) ? 1 : 0}`);
        }
      }
    }
    // Dónde se baja cada quien (findExitPosition) en el Valle: la mitad junto a un colisionador o a la orilla del río
    {
      const map = mapaSim('cocora', MAPAS_SIM.find(([id]) => id === 'cocora')[1]);
      const rngS = createRNG(20261310);
      const todos = map.colliders.allColliders;
      const asientos = tipos.flatMap((t) => VEHICLE_TYPES[t].seats.map((_, s) => [t, s]));
      const cuenta = { suelo: 0, arriba: 0 };
      for (let i = 0; i < CASOS.salidas; i++) {
        const [tipo, seat] = asientos[i % asientos.length];
        let x = azar(rngS, -300, 300);
        let z = azar(rngS, -300, 300);
        if (i % 4 === 1) {
          const c = todos[Math.floor(rngS() * todos.length)];
          x = (c.type === 'cylinder' ? c.x : (c.minX + c.maxX) / 2) + azar(rngS, -3, 3);
          z = (c.type === 'cylinder' ? c.z : (c.minZ + c.maxZ) / 2) + azar(rngS, -3, 3);
        } else if (i % 4 === 3) {
          // Se camina en x hasta la orilla: el primer punto con agua a menos de 1 m
          for (let k = 0; k < 600 && getWaterDepthAt(map, x, z) <= 0; k++) x = x >= 300 ? -300 : x + 1;
          x += azar(rngS, -3, 3);
        }
        const v = {
          x,
          y: map.getGroundHeightAt(x, z, 100) + (rngS() < 0.2 ? azar(rngS, 0, 9) : 0),
          z,
          heading: azar(rngS, -4, 4),
          pitch: azar(rngS, -0.6, 0.6),
          roll: azar(rngS, -1.2, 1.2)
        };
        const libre = findExitPosition(map, v, VEHICLE_TYPES[tipo], seat, out);
        cuenta[libre ? 'suelo' : 'arriba']++;
        lineas.push(`salida cocora ${tipo} ${seat} ${ejes(v)} = ${hs([out.x, out.y, out.z])} ${libre ? 1 : 0}`);
      }
      console.log(`  salidas: ${cuenta.suelo} al suelo y ${cuenta.arriba} por arriba`);
    }
    escribir('sim_funciones.txt', lineas);
  }
};

/** Semilla del recorrido (vive en recorridoSim.mjs, que se puede importar sin correr este programa). */
export { SEMILLA_RECORRIDO };

const args = process.argv.slice(2);
const TRAZA = args.includes('--traza');
const ids = new Set(MAPAS_SIM.map(([id]) => id));
const mapasPedidos = args.filter((a) => ids.has(a));
const pedidos = args.filter((a) => !a.startsWith('--') && !ids.has(a));

/** @type {Record<string, () => void>} */ (/** @type {unknown} */ (MODOS)).recorrido = () => {
  for (const [id, seed] of MAPAS_SIM) {
    if (mapasPedidos.length && !mapasPedidos.includes(id)) continue;
    const t0 = Date.now();
    const { lineas, trazas, cabecera } = recorridoSim(mapaSim(id, seed), SEMILLA_RECORRIDO, TRAZA);
    escribir(`sim_${id}.txt`, [...cabecera, ...lineas, `mapa ${id} ${seed} ${shaLineas(lineas)}`]);
    console.log(`  ${Date.now() - t0} ms; ${cabecera.join('\n  ')}`);
    if (TRAZA) {
      mkdirSync(DATOS + 'trazas', { recursive: true });
      writeFileSync(DATOS + `trazas/sim_${id}.txt`, trazas.join('\n') + '\n');
    }
  }
};

/** @type {Record<string, () => void>} */ (/** @type {unknown} */ (MODOS)).vehiculos = () => {
  for (const [id, seed] of MAPAS_SIM) {
    if (mapasPedidos.length && !mapasPedidos.includes(id)) continue;
    const t0 = Date.now();
    const { lineas, trazas, cabecera } = recorridoVehiculos(mapaSim(id, seed), SEMILLA_VEHICULOS, TRAZA);
    escribir(`sim_veh_${id}.txt`, [...cabecera, ...lineas, `mapa ${id} ${seed} ${shaLineas(lineas)}`]);
    console.log(`  ${Date.now() - t0} ms; ${cabecera.join('\n  ')}`);
    if (TRAZA) {
      mkdirSync(DATOS + 'trazas', { recursive: true });
      writeFileSync(DATOS + `trazas/sim_veh_${id}.txt`, trazas.join('\n') + '\n');
    }
  }
};

for (const m of pedidos.length ? pedidos : Object.keys(MODOS)) {
  if (!(m in MODOS)) throw new Error(`modo desconocido: ${m}`);
  MODOS[/** @type {keyof typeof MODOS} */ (m)]();
}
