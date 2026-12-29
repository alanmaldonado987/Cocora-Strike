// tools/rust/vectoresReglas.mjs
// Vectores de las reglas de combate (rust/cocora-rules y rust/cocora-rayos, fase 2b de docs/MIGRACION_RUST.md): Node
// escribe lo esperado en rust/cocora-rules/tests/data/ y rust/cocora-rayos/tests/data/, y `cargo test` lo compara.
//
//   node tools/rust/vectoresReglas.mjs [modos...] [--traza]
//
// Modos (sin modos, todos): rayos, rayosValle, rayosMalecon, disparo, impacto, balas, lanzables, inventario, modos, drones, melee (MODOS, al final).
// Las granadas y el inventario van resumidos en un SHA-256 por lanzamiento o por secuencia. Con --traza, cada paso queda en
// tests/data/trazas/ (fuera de git), y la prueba dice cuál es el primero distinto.
//
// Cada línea es `<función> <entradas> = <resultado>`: las entradas, en decimal corto; los resultados, en los bits del
// double. Los mapas van con una sola semilla: los colisionadores de los escenarios pequeños no dependen de ella.

import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { createRNG } from '../../shared/math.js';
import { dcos, dsin } from '../../shared/detMath.js';
import { initPhysicsEngine, attachPhysicsWorld } from '../../shared/physics/rapierWorld.js';
import { raycastVoxels, hasLineOfSight } from '../../shared/physics/raycast.js';
import { destroyContainers } from '../../shared/map/containers.js';
import { setBridgeSectionBroken } from '../../shared/map/bridges.js';
import { WEAPONS, EXPLOSIVES, MOVE_MODE, PLAYER_STATE, STORM_STATE, computeFallDamage, healDurationMs } from '../../shared/config.js';
import { shotCadenceOk, noteShot, triangleDirs, shotRounds, isBurstWeapon } from '../../shared/fireModes.js';
import { shotSpread, decayBloom, bloomAfterShot, pelletOffset } from '../../shared/spread.js';
import { solveLobVelocity, lobPointAt, clampLobTarget, bulletGravityOf, bulletLaunchVelocity, bulletTimeOfFlight, damageFalloffMult, bulletDropAt } from '../../shared/ballistics.js';
import { canCookExplosive, fuseLeftAfterCook, stepGrenade } from '../../shared/grenade.js';
import { ROCKET_FLIGHT, rocketDistanceAt, rocketSpeedAt, stepFlight } from '../../shared/heavyFlight.js';
import { plantSpot, sensorEnd, segSegDist2, sensorCrossed, claymoreDamageFactor, plantedLimit, packPlaced } from '../../shared/placedExplosives.js';
import { syncPrimaries, primaryInSlot, weaponHeldInGroup, weaponGroupOf } from '../../shared/weaponGroups.js';
import { buildDeathCrateContents, takeFromCrate } from '../../shared/crate.js';
import { planReload } from '../../shared/reloadPlan.js';
import { compatibleSights } from '../../shared/sights.js';
import { createWeaponInventory } from '../../shared/weapons.js';
import { DEFAULT_WEAPON_SKINS, WEAPON_VARIANTS, WEAPON_VARIANT_SLOTS } from '../../shared/weaponVariants.js';
import * as equipos from '../../shared/teamMode.js';
import * as resurgimiento from '../../shared/resurgenceMode.js';
import * as carrera from '../../shared/gunGameMode.js';
import { reviveShiftFor, reviveChestXZ, reviveShiftGoal, stepReviveShiftToward, bodyXZ } from '../../shared/revive.js';
import * as melee from '../../shared/melee.js';
import * as balas from '../../shared/bulletSim.js';
import { isShotSuppressed } from '../../shared/suppressor.js';
import { HITBOX_POSES, zoneDamageMult, hitboxPoseOf, coverBodyDrop, rayCapsule, bodyPoint, rayHitsBody } from '../../shared/hitbox.js';
import { coverHitHeight, coverEyeHeight, coverPeekPart } from '../../shared/physics/cover.js';
import { isBulletSource, absorbWithArmor } from '../../shared/armor.js';
import { shieldWearOf, shieldRaisedWith, shieldPoseOf, shieldCoversZone, shieldStopsSource, shieldCovers, absorbWithShield } from '../../shared/shield.js';
import { DRONE_TYPES, droneSphereHit, halconOrbitPose, skipScenarioBounds, stepAtlasFlight } from '../../shared/drones.js';
import { bits, shaLineas } from './huellaValle.mjs';

const REGLAS = fileURLToPath(new URL('../../rust/cocora-rules/tests/data/', import.meta.url));
const RAYOS = fileURLToPath(new URL('../../rust/cocora-rayos/tests/data/', import.meta.url));

/** @param {string} carpeta @param {string} nombre @param {string[]} lineas */
function escribir(carpeta, nombre, lineas) {
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(carpeta + nombre, lineas.join('\n') + '\n');
  console.log(`${nombre}: ${lineas.length} líneas`);
}

/** Los escenarios donde corre la sala de la fase 2. */
export const ESCENARIOS = Object.freeze(['pueblo_atomico', 'carguero']);
const SEMILLA_MAPA = 7;

const hs = (/** @type {number[]} */ v) => v.map(bits).join(' ');
/** Número corto (4 decimales): en decimal, Rust lo lee al mismo double. */
const corto = (/** @type {number} */ x) => Math.round(x * 1e4) / 1e4 + 0;
const ds = (/** @type {number[]} */ v) => v.join(' ');
const b01 = (/** @type {unknown} */ x) => (x ? 1 : 0);

/** El motor se arma una sola vez: con las mallas de las edificaciones, que solo tiene el Valle. */
const motor = () => initPhysicsEngine({ loadAsset: (rel) => readFile(new URL(`../../client/assets/models/${rel}`, import.meta.url)) });

/** Un escenario con su mundo de Rapier. @param {string} id */
async function escenario(id) {
  await motor();
  const map = generateMap(SEMILLA_MAPA, id);
  attachPhysicsWorld(map);
  return /** @type {any} */ (map);
}

// ==================== RAYOS ====================

/** Un punto pegado a un colisionador al azar (a ±margen de una de sus caras). */
function juntoA(col, rng, margen) {
  const caja = col.type === 'box' ? col : { minX: col.x - col.r, maxX: col.x + col.r, minZ: col.z - col.r, maxZ: col.z + col.r, minY: col.minY, maxY: col.maxY };
  const p = [caja.minX + (caja.maxX - caja.minX) * rng(), caja.minY + (caja.maxY - caja.minY) * rng(), caja.minZ + (caja.maxZ - caja.minZ) * rng()];
  const eje = Math.floor(rng() * 3);
  const cara = rng() < 0.5 ? [caja.minX, caja.minY, caja.minZ][eje] : [caja.maxX, caja.maxY, caja.maxZ][eje];
  p[eje] = cara + (rng() - 0.5) * 2 * margen;
  return p.map(corto);
}

/** Dirección al azar: libre, a lo largo de un eje (empates entre cajas pegadas) o casi horizontal. */
function direccion(rng) {
  const t = rng();
  if (t < 0.2) {
    const d = [0, 0, 0];
    d[Math.floor(rng() * 3)] = rng() < 0.5 ? 1 : -1;
    return d;
  }
  const y = t < 0.6 ? (rng() - 0.5) * 0.2 : (rng() - 0.5) * 2;
  return [corto((rng() - 0.5) * 2), corto(y), corto((rng() - 0.5) * 2)];
}

/** `rayo`, `normal` y `vision` sobre el mapa tal como está. */
function lineasRayos(map, rng, nRayos, nVision) {
  const todos = map.colliders.allColliders;
  const indice = new Map(todos.map((c, i) => [c, i]));
  const especiales = todos.filter((c) => ['door', 'window', 'fence'].includes(c.tag) || c.meta?.container !== undefined);
  const a = map.playBounds;
  const punto = (i) => {
    if (i % 3 === 0) {
      const x = corto(a.minX + (a.maxX - a.minX) * rng());
      const z = corto(a.minZ + (a.maxZ - a.minZ) * rng());
      return [x, corto(map.getGroundHeightAt(x, z) + [1.64, 1.02, 0.42][i % 9 / 3]), z];
    }
    const lista = especiales.length && i % 2 ? especiales : todos;
    return juntoA(lista[Math.floor(rng() * lista.length)], rng, i % 5 === 0 ? 0 : 0.4);
  };
  const out = [];
  for (let i = 0; i < nRayos; i++) {
    const o = punto(i);
    let d = direccion(rng);
    if (i % 3 === 2 && i % 2) d = [corto(Math.sign(o[0]) || 1), 0.05, corto(rng() - 0.5)]; // hacia el borde del mapa
    if (!d[0] && !d[1] && !d[2]) d[1] = -1;
    const max = [540, 60, 4, 0.5][i % 4];
    const r = raycastVoxels(map, { x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }, max);
    out.push(`rayo ${ds(o)} ${ds(d)} ${max} = ${b01(r.hit)} ${bits(r.dist)} ${r.collider ? indice.get(r.collider) : '-'} ${hs([r.point.x, r.point.y, r.point.z])}`);
    const l = Math.hypot(d[0], d[1], d[2]);
    const h = map.physics.raycastNormal(o[0], o[1], o[2], d[0] / l, d[1] / l, d[2] / l, max);
    out.push(`normal ${ds(o)} ${ds(d)} ${max} = ${h ? hs([h.t, h.nx, h.ny, h.nz]) : '-'}`);
  }
  // Las armas del Halcón: de arriba hacia abajo, sin el techo ni las paredes invisibles (la mitad de las veces, por dentro)
  for (let i = 0; i < nRayos / 5; i++) {
    const p = punto(i);
    const o = i % 2 ? [p[0], corto(p[1] + 150), p[2]] : p;
    const d = i % 2 ? [corto(rng() - 0.5), -1, corto(rng() - 0.5)] : direccion(rng);
    if (!d[0] && !d[1] && !d[2]) d[1] = -1;
    const r = raycastVoxels(map, { x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }, 540, skipScenarioBounds);
    out.push(`sin_limites ${ds(o)} ${ds(d)} 540 = ${b01(r.hit)} ${bits(r.dist)} ${r.collider ? indice.get(r.collider) : '-'}`);
  }
  for (let i = 0; i < nVision; i++) {
    const p = punto(i * 3);
    const q = i % 2 ? punto(i) : p.map((v, k) => corto(v + (rng() - 0.5) * (k === 1 ? 2 : 12))); // la mitad, cerca
    const tol = i % 2 ? 0.12 : 0.5;
    out.push(`vision ${ds(p)} ${ds(q)} ${tol} = ${b01(hasLineOfSight(map, { x: p[0], y: p[1], z: p[2] }, { x: q[0], y: q[1], z: q[2] }, tol))}`);
  }
  return out;
}

/** Puertas abiertas, vidrios rotos y contenedores caídos: las líneas `apagar`, `mover` y `refrescar` lo repiten en Rust. */
function cambiarMapa(map, rng) {
  const todos = map.colliders.allColliders;
  const out = [];
  for (const tag of ['door', 'window']) {
    const lista = todos.filter((c) => c.tag === tag);
    for (let i = 0; i < Math.min(10, lista.length); i++) {
      const c = lista[Math.floor(rng() * lista.length)];
      c.enabled = false;
      out.push(`apagar ${todos.indexOf(c)}`);
    }
  }
  if (map.containers) {
    const { moveBox, refresh } = map.physics;
    map.physics.moveBox = (col) => {
      out.push(`mover ${todos.indexOf(col)} ${b01(col.enabled)} ${col.minY} ${col.maxY}`);
      moveBox(col);
    };
    map.physics.refresh = () => {
      out.push('refrescar');
      refresh();
    };
    const abajo = map.containers.filter((c) => c.tier === 0 && map.containers.some((k) => k.stack === c.stack && k.tier === 1));
    for (let i = 0; i < 3; i++) destroyContainers(map, [abajo[Math.floor(rng() * abajo.length)].id]);
    Object.assign(map.physics, { moveBox, refresh });
  }
  return out;
}

// ==================== RAYOS DEL VALLE ====================

const SEMILLAS_VALLE = [1, 7];
/** Rayos por línea de `rayos_valle_<semilla>.txt`: van resumidos, que son muchos. */
const BLOQUE = 200;

/** El Valle con su mundo de Rapier y las mallas de sus edificaciones. @param {number} semilla */
async function valle(semilla) {
  await motor();
  const map = /** @type {any} */ (generateMap(semilla, 'cocora'));
  attachPhysicsWorld(map);
  return map;
}

/** Escribe un rayo desde `o` hacia `d`: lo que da con y sin normal, y si hay vista hasta `o + d`. */
function rayosDe(map) {
  const indice = new Map(map.colliders.allColliders.map((/** @type {any} */ c, /** @type {number} */ i) => [c, i]));
  const contra = (/** @type {any} */ c) => {
    if (!c) return '-';
    if (c.type !== 'mesh') return indice.get(c);
    return c.meta.bridge === undefined ? `m${c.meta.era}` : `m${c.meta.era}.${c.meta.section}`;
  };
  return (/** @type {number[]} */ o, /** @type {number[]} */ d, /** @type {number} */ max) => {
    const [de, dir] = [{ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }];
    const r = raycastVoxels(map, de, dir, max);
    const l = Math.hypot(d[0], d[1], d[2]);
    const h = map.physics.raycastNormal(o[0], o[1], o[2], d[0] / l, d[1] / l, d[2] / l, max);
    const ve = hasLineOfSight(map, de, { x: o[0] + d[0], y: o[1] + d[1], z: o[2] + d[2] }, 0.12);
    return `${hs(o)} ${hs(d)} ${max} = ${b01(r.hit)} ${bits(r.dist)} ${contra(r.collider)} ${hs([r.point.x, r.point.y, r.point.z])} ${h ? hs([h.t, h.nx, h.ny, h.nz]) : '-'} ${b01(ve)}`;
  };
}

/**
 * `n` rayos con lo que dan. Rust repite la receta con el mismo generador (rust/cocora-rayos/tests/valle_paridad.rs): si
 * la cambias aquí, cámbiala allá. `cual(i)` dice a qué edificación apunta, o null si el rayo es libre.
 */
function lineasRayosValle(map, rng, n, cual) {
  const linea = rayosDe(map);
  const out = [];
  for (let i = 0; i < n; i++) {
    const max = [540, 60, 8][i % 3];
    const e = cual(i);
    let o;
    let d;
    if (e) {
      const lado = Math.max(e.w, e.d) * 2.4;
      o = [e.x + (rng() - 0.5) * lado, e.y + rng() * e.h * 1.3, e.z + (rng() - 0.5) * lado];
      const a = [e.x + (rng() - 0.5) * e.w, e.y + rng() * e.h, e.z + (rng() - 0.5) * e.d];
      d = [a[0] - o[0], a[1] - o[1], a[2] - o[2]];
    } else {
      const x = (rng() - 0.5) * 620;
      const z = (rng() - 0.5) * 620;
      o = [x, map.getGroundHeightAt(x, z) + [1.64, 1.02, 0.42, 12][i % 4], z];
      d = [(rng() - 0.5) * 2, (rng() - 0.5) * (i % 3 ? 2 : 0.2), (rng() - 0.5) * 2];
    }
    out.push(linea(o, d, max));
  }
  return out;
}

/** `n` rayos en el Gran Malecón: la mitad, hacia un choque cualquiera (también las piezas que se mueven, que Rapier no tiene); los demás, a lo largo del paseo. La receta se repite en rust/cocora-rayos/tests/malecon_paridad.rs. */
function lineasRayosMalecon(map, rng, n) {
  const linea = rayosDe(map);
  const todos = map.colliders.allColliders;
  const mueven = todos.filter((/** @type {any} */ c) => c.meta?.moving);
  const out = [];
  for (let i = 0; i < n; i++) {
    const max = [900, 60, 8][i % 3];
    if (i % 2) {
      const de = i % 8 === 1 ? mueven : todos;
      const c = de[Math.floor(rng() * de.length)];
      const a = c.type === 'box' ? [(c.minX + c.maxX) / 2, (c.minY + c.maxY) / 2, (c.minZ + c.maxZ) / 2] : [c.x, (c.minY + c.maxY) / 2, c.z];
      const o = a.map((v, k) => v + (rng() - 0.5) * (k === 1 ? 6 : 24));
      out.push(linea(o, [a[0] - o[0], a[1] - o[1], a[2] - o[2]], max));
      continue;
    }
    const cx = (rng() - 0.5) * 1700;
    const cz = (rng() - 0.5) * 300;
    const [x, z] = [(cx - cz) * Math.SQRT1_2, (cx + cz) * Math.SQRT1_2];
    const o = [x, map.getGroundHeightAt(x, z) + [1.64, 1.02, 0.42, 12][(i / 2) % 4], z];
    out.push(linea(o, [(rng() - 0.5) * 2, (rng() - 0.5) * (i % 3 ? 2 : 0.2), (rng() - 0.5) * 2], max));
  }
  return out;
}

/** Un SHA por cada `BLOQUE` líneas, y las líneas completas en `trazas/` con --traza. */
function escribirBloques(nombre, lineas) {
  const bloques = [];
  for (let i = 0; i < lineas.length; i += BLOQUE) bloques.push(`${i} ${shaLineas(lineas.slice(i, i + BLOQUE))}`);
  escribir(RAYOS, nombre, bloques);
  if (TRAZA) escribir(`${RAYOS}trazas/`, nombre, lineas);
}

// ==================== DISPARO ====================

/** Un número al azar en [a, b], corto. */
const entre = (rng, a, b) => corto(a + (b - a) * rng());
/** Una dirección unitaria: los tres números van en bits, porque no son cortos. */
function unitaria(rng) {
  const t = rng();
  const d = t < 0.1 ? [0, t < 0.05 ? 1 : -1, 0] : [rng() - 0.5, (rng() - 0.5) * (t < 0.6 ? 0.3 : 2), rng() - 0.5];
  const l = Math.hypot(d[0], d[1], d[2]);
  return d.map((x) => x / l);
}
const V = (/** @type {number[]} */ a) => ({ x: a[0], y: a[1], z: a[2] });
const L = (/** @type {{x:number,y:number,z:number}} */ v) => [v.x, v.y, v.z];
const uno = (/** @type {any[]} */ lista, rng) => lista[Math.floor(rng() * lista.length)];

function lineasDisparo() {
  const rng = createRNG(20261402);
  const out = [];
  for (const [id, w] of Object.entries(WEAPONS)) {
    // Cadencia: una secuencia de disparos aceptados y rechazados, con pausas en los límites justos
    const reloj = { lastShotAt: 0, burstLeft: 0 };
    let now = 1000;
    for (let i = 0; i < 60; i++) {
      const alt = rng() < 0.3;
      const base = alt && w.altFire ? w.altFire.fireRateMs : isBurstWeapon(w) && rng() < 0.7 ? w.burstIntervalMs : w.fireRateMs;
      now = corto(now + base * uno([0.8, 0.815, 0.82, 0.825, 0.9, 1, 1.1, 2.9, 3.1], rng));
      const antes = `${reloj.lastShotAt} ${reloj.burstLeft}`;
      const ok = shotCadenceOk(w, reloj, now, alt);
      if (ok) noteShot(w, reloj, now, alt);
      out.push(`cadencia ${id} ${antes} ${now} ${b01(alt)} = ${b01(ok)} ${hs([reloj.lastShotAt, reloj.burstLeft])}`);
    }
    for (const mag of [0, 1, 2, 3, 20]) for (const alt of [false, true]) {
      const g = shotRounds(w, alt, mag);
      out.push(`gasto ${id} ${b01(alt)} ${mag} = ${hs([g.rounds, g.pellets])}`);
    }
    for (let i = 0; i < 60; i++) {
      const [ads, scoped, airborne, sliding, crouching, prone] = [0.4, 0.3, 0.2, 0.15, 0.3, 0.15].map((p) => rng() < p);
      const speed = uno([0, 0.5, entre(rng, 0, 12)], rng);
      const bloom = uno([0, entre(rng, 0, 0.04)], rng);
      out.push(`dispersion ${id} ${[ads, scoped, airborne, sliding, crouching, prone].map(b01).join(' ')} ${speed} ${bloom} = ${bits(shotSpread(id, w, { ads, scoped, speed, airborne, sliding, crouching, prone, bloom }))}`);
    }
    for (let i = 0; i < 12; i++) {
      const bloom = uno([0, 0.0000005, entre(rng, 0, 0.04)], rng);
      const dt = entre(rng, -0.1, 1.5);
      out.push(`bloom ${id} ${bloom} ${dt} = ${hs([bloomAfterShot(id, bloom, dt), decayBloom(bloom, dt)])}`);
    }
    for (let i = 0; i < 20; i++) {
      const d = unitaria(rng);
      const dist = uno([entre(rng, 0, 700), w.falloffStart ?? 1, w.falloffEnd ?? 2, 0], rng);
      out.push(`salida ${id} ${hs(d)} = ${hs([...L(bulletLaunchVelocity(w, d[0], d[1], d[2], { x: 0, y: 0, z: 0 })), bulletGravityOf(w)])}`);
      out.push(`distancia ${id} ${dist} = ${hs([bulletTimeOfFlight(w, dist), damageFalloffMult(w, dist), bulletDropAt(w, dist)])}`);
    }
    for (const a of [null, {}, { suppressor: false }, { suppressor: true }]) for (const puesto of [true, false]) {
      out.push(`silenciado ${id} ${b01(a?.suppressor)} ${b01(puesto)} = ${b01(isShotSuppressed(a, id, puesto))}`);
    }
  }
  for (let i = 0; i < 300; i++) {
    const d = unitaria(rng);
    const ancho = uno([0.045, entre(rng, 0, 0.3)], rng);
    out.push(`triangulo ${hs(d)} ${ancho} = ${hs(triangleDirs(V(d), ancho).flatMap(L))}`);
  }
  for (const count of [1, 2, 3, 4, 8, 9, 10]) for (let i = 0; i < count; i++) for (let k = 0; k < 6; k++) {
    const a = [entre(rng, 0, 0.3), entre(rng, 0, 6.3), entre(rng, -1, 1), entre(rng, -1, 1)];
    const o = pelletOffset(i, count, a[0], a[1], a[2], a[3], { u: 0, v: 0 });
    out.push(`perdigon ${i} ${count} ${ds(a)} = ${hs([o.u, o.v])}`);
  }
  for (let i = 0; i < 400; i++) {
    const de = [entre(rng, -300, 300), entre(rng, -5, 40), entre(rng, -300, 300)];
    const lejos = uno([0.2, 2, 30, 200], rng);
    const a = [corto(de[0] + (rng() - 0.5) * lejos), corto(de[1] + (rng() - 0.5) * uno([1, 60, 300], rng)), corto(de[2] + (rng() - 0.5) * lejos)];
    const ang = uno([20, 45, 60, 80, entre(rng, 5, 85)], rng);
    const g = uno([16, 9.81, 1.5], rng);
    const v = solveLobVelocity(V(de), V(a), ang, g);
    const t = entre(rng, 0, 6);
    out.push(`lanzar ${ds(de)} ${ds(a)} ${ang} ${g} ${t} = ${hs([...L(v), ...L(lobPointAt(V(de), v, t, g))])}`);
    const [min, max] = uno([[5, 40], [18, 320], [0, 1]], rng);
    const hasta = i % 20 === 0 ? de : a;
    const c = clampLobTarget(V(de), V(hasta), min, max);
    out.push(`alcance ${ds(de)} ${ds(hasta)} ${min} ${max} = ${hs([c.x, c.z, c.dist])} ${b01(c.clamped)}`);
  }
  for (const h of [-1, 0, 4.5, 4.5001, 5, 9.99, 12.345, 16, 16.0001, 40, NaN, Infinity]) out.push(`caida ${h} = ${bits(computeFallDamage(h))}`);
  for (let i = 0; i < 60; i++) {
    const h = entre(rng, 4, 17);
    out.push(`caida ${h} = ${bits(computeFallDamage(h))}`);
  }
  for (const item of ['bandage', 'medkit', 'otro']) out.push(`cura ${item} = ${bits(healDurationMs(item))}`);
  return out;
}

// ==================== IMPACTO ====================

const ZONAS = ['head', 'chest', 'stomach', 'arm', 'leg'];
/** Causas de daño: cada arma y las que no son armas. */
const CAUSAS = [...Object.keys(WEAPONS), 'melee', 'storm', 'rocket', '-'];
const o = (/** @type {string} */ t) => (t === '-' ? null : t);

function lineasImpacto() {
  const rng = createRNG(20261403);
  const out = [];
  const posturas = Object.keys(HITBOX_POSES);
  for (const id of Object.keys(WEAPONS)) for (const z of ZONAS) out.push(`dano_zona ${id} ${z} = ${bits(zoneDamageMult(/** @type {any} */ (z), WEAPONS[id]))}`);

  // Postura y cuerpo: cada estado y modo de movimiento, y luego mezclas de banderas
  const estados = Object.values(PLAYER_STATE);
  const modos = Object.values(MOVE_MODE);
  const n = estados.length * modos.length;
  for (let i = 0; i < n + 700; i++) {
    const mezcla = i >= n;
    const si = (p) => mezcla && rng() < p;
    const p = {
      state: mezcla ? uno(['ground', 'ground', 'ground', ...estados], rng) : estados[Math.floor(i / modos.length)],
      moveMode: mezcla ? uno(modos, rng) : modos[i % modos.length],
      isSwimming: si(0.08), downed: si(0.08) ? 1 : 0, isProne: si(0.1), isDiving: si(0.05), isSliding: si(0.08), reviving: si(0.05),
      isCrouching: si(0.4), coverMode: mezcla ? uno([0, 1, 1, 2], rng) : 0, coverPeek: mezcla ? uno([0, 1, 2], rng) : 0,
      coverSide: mezcla ? uno([-1, 0, 1], rng) : 0, coverTop: mezcla ? uno([0, 0.72, 1.48, entre(rng, 0.7, 1.5)], rng) : 0,
      coverNx: entre(rng, -1, 1), coverNz: entre(rng, -1, 1), x: entre(rng, -90, 90), y: entre(rng, 0, 20), z: entre(rng, -90, 90), yaw: entre(rng, -7, 7),
      vx: uno([0, entre(rng, -8, 8), entre(rng, -24, 24)], rng), vz: uno([0, entre(rng, -8, 8), entre(rng, -24, 24)], rng),
      pitch: uno([0, entre(rng, -1.5, 1)], rng)
    };
    const zona = /** @type {any} */ (uno(ZONAS, rng));
    const pose = hitboxPoseOf(p);
    const alto = coverHitHeight(p);
    const ojos = coverEyeHeight(p);
    const asoma = coverPeekPart(p);
    out.push(
      `cuerpo ${p.state} ${p.moveMode} ${[p.isSwimming, p.downed, p.isProne, p.isDiving, p.isSliding, p.reviving, p.isCrouching].map(b01).join(' ')} ` +
        `${ds([p.coverMode, p.coverPeek, p.coverSide, p.coverTop, p.coverNx, p.coverNz, p.x, p.y, p.z, p.yaw])} ${zona} ${p.vx} ${p.vz} ${p.pitch} = ${pose} ${bits(coverBodyDrop(p))} ` +
        `${alto === null ? '-' : bits(alto)} ${ojos === null ? '-' : bits(ojos)} ${asoma ? hs([asoma.dx, asoma.dz, asoma.minY, asoma.maxY, asoma.r]) : '-'} ${hs(L(bodyPoint(p, zona, { x: 0, y: 0, z: 0 })))}`
    );
  }

  // Cápsula suelta: de lado, por las puntas, a lo largo y desde dentro
  for (let i = 0; i < 1500; i++) {
    const a = [entre(rng, -1, 1), entre(rng, -1, 1), entre(rng, -1, 1)];
    const b = i % 6 === 0 ? [a[0], corto(a[1] + 0.5), a[2]] : [entre(rng, -1, 1), entre(rng, -1, 1), entre(rng, -1, 1)];
    const r = entre(rng, 0.05, 0.3);
    const org = i % 9 === 0 ? a : [entre(rng, -3, 3), entre(rng, -3, 3), entre(rng, -3, 3)];
    const hacia = [0, 1, 2].map((k) => (a[k] + b[k]) / 2 + (rng() - 0.5) * r * 3 - org[k]);
    const l = Math.hypot(...hacia) || 1;
    const d = i % 6 === 0 ? [0, rng() < 0.5 ? 1 : -1, 0] : hacia.map((x) => x / l);
    out.push(`capsula ${ds(org)} ${hs(d)} ${ds(a)} ${ds(b)} ${r} = ${bits(rayCapsule(org[0], org[1], org[2], d[0], d[1], d[2], a[0], a[1], a[2], b[0], b[1], b[2], r))}`);
  }

  // Tiros a un cuerpo en cada postura, apuntando cerca de una de sus cápsulas
  for (const pose of posturas) for (let i = 0; i < 260; i++) {
    const body = { x: entre(rng, -80, 80), y: entre(rng, 0, 12), z: entre(rng, -80, 80), yaw: entre(rng, -7, 7), pitch: uno([0, entre(rng, -1.5, 1.5)], rng), pose };
    const k = uno(HITBOX_POSES[pose], rng);
    const lejos = uno([1.2, 8, 60], rng);
    const org = [corto(body.x + (rng() - 0.5) * 2 * lejos), corto(body.y + rng() * 3), corto(body.z + (rng() - 0.5) * 2 * lejos)];
    const c = dcos(body.yaw), s = dsin(body.yaw);
    const lx = (k[1] + k[4]) / 2, lz = (k[3] + k[6]) / 2;
    const blanco = [body.x + lx * c + lz * s, body.y + (k[2] + k[5]) / 2, body.z - lx * s + lz * c].map((x) => x + (rng() - 0.5) * uno([0.1, 0.5, 6], rng));
    const v = blanco.map((x, j) => x - org[j]);
    const l = Math.hypot(...v);
    const d = v.map((x) => x / l);
    const max = uno([540, 60, 2.7], rng);
    const mas = uno([0, 0, 0.2], rng);
    const h = rayHitsBody(V(org), V(d), body, max, mas);
    out.push(`tiro ${ds(org)} ${hs(d)} ${ds([body.x, body.y, body.z, body.yaw, body.pitch])} ${pose} ${max} ${mas} = ${h ? `${bits(h.dist)} ${h.zone}` : '-'}`);
  }

  // Chaleco y escudo
  for (const causa of CAUSAS) {
    out.push(`causa ${causa} = ${b01(isBulletSource(o(causa)))} ${b01(shieldStopsSource(o(causa)))} ${bits(shieldWearOf(o(causa)))}`);
    for (let i = 0; i < 14; i++) {
      const zona = uno([...ZONAS, '-'], rng);
      const chaleco = uno([0, 100, 3, entre(rng, 0, 100)], rng);
      const golpe = uno([0, 27, entre(rng, 0, 160)], rng);
      const cabeza = zona === 'head' || rng() < 0.1;
      const a = absorbWithArmor(chaleco, golpe, o(causa), cabeza, o(zona));
      out.push(`chaleco ${chaleco} ${golpe} ${causa} ${b01(cabeza)} ${zona} = ${hs([a.armor, a.damage, a.absorbed])}`);
    }
  }
  for (const equipped of [...Object.keys(WEAPONS), 'melee']) for (const state of ['-', ...estados]) for (let i = 0; i < 3; i++) {
    const [prone, swimming, healing, reviving, emote, drone] = [0, 0, 0, 0, 0, 0].map(() => i > 0 && rng() < 0.12);
    const s = { equipped, state: o(state) ?? undefined, prone, swimming, healing, reviving, emote, drone };
    out.push(`escudo_postura ${equipped} ${state} ${b01(prone || swimming || healing || reviving || emote || drone)} = ${shieldPoseOf(s)} ${b01(shieldRaisedWith(equipped))}`);
  }
  for (const pose of ['front', 'back', 'none']) {
    for (const zona of [...ZONAS, '-']) for (const bajo of [false, true]) out.push(`escudo_zona ${pose} ${zona} ${b01(bajo)} = ${b01(shieldCoversZone(/** @type {any} */ (pose), o(zona), bajo))}`);
    for (let i = 0; i < 200; i++) {
      const p = { x: entre(rng, -50, 50), z: entre(rng, -50, 50), yaw: entre(rng, -7, 7) };
      const de = i % 40 === 0 ? [p.x, p.z] : [corto(p.x + (rng() - 0.5) * 60), corto(p.z + (rng() - 0.5) * 60)];
      out.push(`escudo_cubre ${ds([p.x, p.z, p.yaw])} ${ds(de)} ${pose} = ${b01(shieldCovers(p, de[0], de[1], /** @type {any} */ (pose)))}`);
    }
  }
  for (let i = 0; i < 300; i++) {
    const [aguante, golpe] = [uno([0, 150, entre(rng, 0, 150)], rng), uno([0, 40, entre(rng, 0, 200)], rng)];
    const cubre = rng() < 0.8;
    const gasto = uno([1, 2], rng);
    const e = absorbWithShield(aguante, golpe, cubre, gasto);
    out.push(`escudo_absorbe ${aguante} ${golpe} ${b01(cubre)} ${gasto} = ${hs([e.shield, e.damage, e.absorbed])} ${b01(e.broke)}`);
  }
  return out;
}

// ==================== BALAS ====================

const CAMPOS_BALA = ['ox', 'oy', 'oz', 'vx', 'vy', 'vz', 'g', 't', 'age', 'maxAge', 'travelled', 'dmgScale', 'speedNext', 'pierces'];
const bala = (pool, i) => hs(CAMPOS_BALA.map((k) => pool[k][i]));

function lineasBalas() {
  const rng = createRNG(20261404);
  const out = [];
  for (const tag of ['window', 'door', 'fence', 'balcony_rail', 'rock', '-']) for (const contraventana of [false, true]) for (const pen of [0, 1, 1.5, 2, 3, 5, 7]) {
    const r = balas.pierceRuleFor(o(tag) ?? undefined, contraventana);
    out.push(`material ${tag} ${b01(contraventana)} ${pen} = ${r ? hs([r.minPen, r.dmgLo, r.dmgHi, r.speedMult, balas.pierceDamageMult(r, pen)]) : '-'}`);
  }
  for (let i = 0; i < 300; i++) {
    const min = [entre(rng, -5, 5), entre(rng, 0, 3), entre(rng, -5, 5)];
    const max = min.map((x) => corto(x + entre(rng, 0.05, 2.5)));
    const p = min.map((x, k) => corto(x + (max[k] - x) * rng()));
    const eje = Math.floor(rng() * 3);
    p[eje] = min[eje];
    const d = i % 10 === 0 ? [0, 0, 0] : unitaria(rng);
    const col = i % 15 === 1 ? { type: 'cylinder' } : { type: 'box', minX: min[0], minY: min[1], minZ: min[2], maxX: max[0], maxY: max[1], maxZ: max[2] };
    out.push(`salida_caja ${col.type} ${ds(min)} ${ds(max)} ${ds(p)} ${hs(d)} = ${bits(balas.boxExitDistance(col, p[0], p[1], p[2], d[0], d[1], d[2]))}`);
  }
  // Un pool pequeño para que se llene y se compacte. Trazador de mentira: el tramo choca cada `cada` m de recorrido, en
  // un material que se puede atravesar o no
  const pool = balas.createBulletPool(24);
  out.push('pool 24 = 0');
  const armas = Object.keys(WEAPONS);
  for (let paso = 0; paso < 700; paso++) {
    for (let k = paso % 50 === 0 ? 30 : Math.floor(rng() * 3); k > 0; k--) {
      const id = uno(armas, rng);
      const p = [entre(rng, -100, 100), entre(rng, 0, 30), entre(rng, -100, 100)];
      const d = unitaria(rng);
      const alcance = rng() < 0.3 ? entre(rng, 1, 90) : WEAPONS[id].range;
      const i = balas.spawnWeaponBullet(pool, p[0], p[1], p[2], d[0], d[1], d[2], WEAPONS[id], alcance);
      if (i >= 0) pool.refs[i].weaponId = id;
      out.push(`lanzar ${id} ${ds(p)} ${hs(d)} ${alcance} = ${i} ${i >= 0 ? bala(pool, i) : '-'}`);
    }
    for (let i = pool.count - 1; i >= 0; i--) {
      const dt = uno([0.05, 0.05, 0.016, entre(rng, 0, 0.12)], rng);
      const cada = uno([0, 0, 0.3, 7, entre(rng, 0.01, 60)], rng);
      const tag = uno(['window', 'door', 'fence', 'rock'], rng);
      const pen = WEAPONS[pool.refs[i].weaponId].penPower ?? 0;
      const grosor = entre(rng, 0, 0.6);
      const t = entre(rng, 0, 0.2);
      const q = balas.bulletPointAt(pool, i, t, { x: 0, y: 0, z: 0 });
      const golpes = [];
      const estado = balas.sweepBullet(pool, i, dt, {
        cast: (_x, _y, _z, _dx, _dy, _dz, len) => (cada > 0 && cada <= len ? cada : -1),
        hit(j, x, y, z, dx, dy, dz) {
          golpes.push(x, y, z, dx, dy, dz);
          const regla = balas.pierceRuleFor(tag);
          if (!balas.canPierce(pool, j, regla, pen)) return -1;
          balas.pierceBullet(pool, j, /** @type {any} */ (regla), pen);
          return grosor;
        }
      });
      out.push(`avanzar ${i} ${dt} ${cada} ${tag} ${pen} ${grosor} ${t} = ${estado} ${hs(L(q))} ${bala(pool, i)}${golpes.length ? ' ' + hs(golpes) : ''}`);
      if (estado !== balas.BULLET_FLYING) {
        balas.removeBullet(pool, i);
        out.push(`soltar ${i} = ${pool.count} ${pool.refs.slice(0, pool.count).map((r) => r.weaponId).join(',')}`);
      }
    }
  }
  return out;
}

// ==================== LANZABLES ====================

/** Cada lanzamiento, paso a paso hasta 6 s: en el archivo va el SHA-256 de sus estados; con --traza, todos. */
function lineasGranadas(map) {
  const rng = createRNG(20261405);
  const a = map.playBounds;
  const todos = map.colliders.allColliders;
  const out = [];
  const traza = [];
  for (let n = 0; n < 220; n++) {
    let p;
    if (n % 3 === 0) p = juntoA(uno(todos, rng), rng, 0.5);
    else {
      const x = entre(rng, a.minX, a.maxX);
      const z = entre(rng, a.minZ, a.maxZ);
      p = [x, corto(map.getGroundHeightAt(x, z) + entre(rng, 0.05, 6)), z];
    }
    // Unas pocas caen al agua o salen por el borde del mapa
    if (n % 20 === 7) p = [entre(rng, -300, 300), entre(rng, 6, 14), entre(rng, -300, 300)];
    if (n % 40 === 9) p = [319, entre(rng, 20, 40), entre(rng, -300, 300)];
    const v = n % 40 === 9 ? [25, 3, 2] : [entre(rng, -16, 16), entre(rng, -8, 14), entre(rng, -16, 16)];
    const gravity = uno([undefined, undefined, 16], rng);
    const g = { x: p[0], y: p[1], z: p[2], vx: v[0], vy: v[1], vz: v[2], resting: false, gravity };
    const pasos = [];
    for (let i = 0; i < 360 && !g.resting; i++) {
      stepGrenade(map, g);
      pasos.push(`${hs([g.x, g.y, g.z, g.vx, g.vy, g.vz])} ${b01(g.resting)}`);
    }
    pasos.forEach((t, i) => traza.push(`${n} ${i} ${t}`));
    out.push(`granada ${ds(p)} ${ds(v)} ${gravity ?? '-'} = ${pasos.length} ${shaLineas(pasos)} ${pasos[pasos.length - 1]}`);
  }
  return { out, traza };
}

function lineasLanzables() {
  const rng = createRNG(20261406);
  const out = [];
  for (const [id, cfg] of Object.entries(EXPLOSIVES)) {
    out.push(`se_cocina ${id} = ${b01(canCookExplosive(cfg))}`);
    for (const practica of [false, true]) out.push(`limite ${id} ${b01(practica)} = ${bits(plantedLimit(cfg, practica))}`);
  }
  for (const [mecha, cocina] of [[3000, 0], [3000, 1234.5], [3000, 3000], [3000, 9000], [5000, -5], [5000, NaN], [1800, Infinity]]) out.push(`mecha ${mecha} ${cocina} = ${bits(fuseLeftAfterCook(mecha, cocina))}`);
  const P = ROCKET_FLIGHT.rocket;
  for (let i = 0; i < 120; i++) {
    const t = uno([0, -0.1, P.igniteS, entre(rng, 0, 0.6), entre(rng, 0, 6)], rng);
    out.push(`cohete rocket ${t} = ${hs([rocketDistanceAt(P, t), rocketSpeedAt(P, t)])}`);
  }
  for (let i = 0; i < 24; i++) {
    const d = unitaria(rng);
    const motor = i % 2 ? P : null;
    const v = [entre(rng, -20, 20), entre(rng, -5, 25), entre(rng, -20, 20)];
    const gravity = uno([0, 1.5, 9.81, 16], rng);
    const pr = { x: 0, y: 0, z: 0, vx: v[0], vy: v[1], vz: v[2], gravity, motor, dx: d[0], dy: d[1], dz: d[2], flightT: 0 };
    out.push(`vuelo_nuevo ${motor ? 'rocket' : '-'} ${ds(v)} ${gravity} ${hs(d)} = 0`);
    for (let k = 0; k < 40; k++) {
      const dt = uno([0.05, 0.05, 1 / 60, entre(rng, 0.001, 0.2)], rng);
      const m = stepFlight(pr, dt, { x: 0, y: 0, z: 0 });
      out.push(`vuelo ${dt} = ${hs([...L(m), pr.vx, pr.vy, pr.vz, pr.flightT])}`);
    }
  }
  // Plantar: un piso inclinado de mentira, con un escalón, un hueco, agua y una pared
  for (let i = 0; i < 320; i++) {
    const pies = [entre(rng, -5, 5), entre(rng, 0, 3), entre(rng, -5, 5)];
    const yaw = entre(rng, -7, 7);
    const [cuestaX, cuestaZ] = [0, 0].map(() => uno([0, 0.2, -0.4, entre(rng, -1.3, 1.3)], rng));
    const [escalonX, huecoZ, aguaX, paredZ] = [0, 0, 0, 0].map((_, k) => (rng() < [0.3, 0.12, 0.12, 0.2][k] ? entre(rng, -5, 5) : 99));
    const probe = {
      floorAt: (x, _y, z) => (z > huecoZ ? -Infinity : pies[1] + (x - pies[0]) * cuestaX + (z - pies[2]) * cuestaZ + (x > escalonX ? 0.7 : 0)),
      water: (x) => x > aguaX,
      clear: (_ax, _ay, _az, _bx, by, bz) => bz + by * 0.1 < paredZ
    };
    const s = plantSpot(V(pies), yaw, probe);
    out.push(`plantar ${ds(pies)} ${yaw} ${ds([cuestaX, cuestaZ, escalonX, huecoZ, aguaX, paredZ])} = ${hs([s.x, s.y, s.z, s.dist])} ${b01(s.fallback)}`);
  }
  for (let i = 0; i < 500; i++) {
    const m = { x: entre(rng, -5, 5), y: entre(rng, 0, 2), z: entre(rng, -5, 5), yaw: entre(rng, -7, 7), sensorSlope: uno([0, entre(rng, -0.45, 0.45)], rng) };
    const [largo, alto] = uno([[3.5, 0.17], [entre(rng, 0, 3.5), 0.17], [0, 0.17]], rng);
    const s = sensorEnd(m, largo, alto, { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 });
    const cerca = (k) => corto((k ? s.az + (s.bz - s.az) * rng() : s.ax + (s.bx - s.ax) * rng()) + (rng() - 0.5) * 1.6);
    const de = [cerca(0), cerca(1)];
    const a = i % 7 === 0 ? de : [cerca(0), cerca(1)];
    const piesY = corto(m.y + uno([0, 0, -1.7, 0.4], rng) + rng() * 0.2);
    const cuerpo = uno([1.8, 1.15, 0.5], rng);
    out.push(`sensor ${ds([m.x, m.y, m.z, m.yaw, m.sensorSlope, largo, alto])} ${ds(de)} ${ds(a)} ${piesY} ${cuerpo} = ${hs([s.ax, s.ay, s.az, s.bx, s.by, s.bz])} ${b01(sensorCrossed(s, de[0], de[1], a[0], a[1], piesY, cuerpo))}`);
    const seg = Array.from({ length: 8 }, () => uno([0, 1, entre(rng, -3, 3)], rng));
    if (i % 4 === 0) [seg[6], seg[7]] = [corto(seg[4] + seg[2] - seg[0]), corto(seg[5] + seg[3] - seg[1])]; // paralelos
    out.push(`segmentos ${ds(seg)} = ${bits(segSegDist2(...seg))}`);
  }
  for (const id of ['glb:landmine', 'v2:bomba-mochila']) for (let i = 0; i < 200; i++) {
    const a = [entre(rng, -7, 7), entre(rng, -7, 7), entre(rng, -7, 7)];
    if (i % 25 === 0) a[1] = a[2] = 0;
    const d = corto(Math.hypot(a[1], a[2], rng()));
    out.push(`claymore ${id} ${ds(a)} ${d} = ${bits(claymoreDamageFactor(EXPLOSIVES[id], a[0], a[1], a[2], d))}`);
  }
  for (let i = 0; i < 60; i++) {
    const n = Array.from({ length: 14 }, () => corto(entre(rng, -60, 60) / 7));
    const [vehicleId, owner, mina] = [uno(['-', 'veh_3'], rng), uno(['-', 'p1'], rng), rng() < 0.5];
    const pr = {
      id: `ex_${i}`, type: mina ? 'glb:landmine' : 'v2:bomba-mochila', x: n[0], y: n[1], z: n[2], nx: n[3], ny: n[4], nz: n[5], yaw: n[6],
      lx: n[7], ly: n[8], lz: n[9], lnx: n[10], lny: n[11], lnz: n[12], sensorSlope: n[13], sensorLen: mina ? 3.456 : undefined,
      mine: mina, armedAt: 1000, owner: o(owner), vehicleId: o(vehicleId)
    };
    if (i % 5 === 0) for (const k of ['nx', 'ny', 'nz', 'sensorSlope']) delete pr[k];
    const now = uno([999, 1000, 5000], rng);
    out.push(`empacar ${pr.id} ${b01(mina)} ${ds(n)} ${b01(i % 5 === 0)} ${owner} ${vehicleId} ${now} = ${packPlaced(pr, now).map((x) => (typeof x === 'number' ? bits(x) : `"${x}"`)).join(' ')}`);
  }
  return out;
}

// ==================== INVENTARIO ====================

const nuevoPortador = () => ({
  equipped: 'fists',
  weapons: createWeaponInventory(),
  primaries: [null, null],
  fullArsenal: false,
  reserveAmmo: 0,
  medkits: 0,
  bandages: 0,
  shield: 0,
  /** @type {Record<string, number>} */
  throwables: {},
  weaponSkins: { ...DEFAULT_WEAPON_SKINS }
});

/** Una entrada de caja en el orden de sus campos; lo que no tiene, `-`. */
const entradaTexto = (/** @type {any} */ e) =>
  [e.kind, e.type || '-', e.variant || '-', ...[e.mag, e.reserve, e.amount, e.count, e.hp].map((x) => (x === undefined ? '-' : bits(x)))].join(':');

/** Todo lo que lleva el jugador y lo que hay en la caja. */
function estadoInventario(p, caja) {
  const armas = Object.entries(p.weapons).filter(([, w]) => w.unlocked || w.mag || w.reserve);
  return [
    p.equipped,
    p.primaries.map((x) => x ?? '-').join(),
    armas.map(([id, w]) => `${id}:${b01(w.unlocked)}:${bits(w.mag)}:${bits(w.reserve)}`).join(),
    [p.reserveAmmo, p.medkits, p.bandages, p.shield].map(bits).join(),
    Object.entries(p.throwables).map(([k, n]) => `${k}:${bits(n)}`).join(),
    Object.entries(p.weaponSkins).map(([k, v]) => `${k}:${v}`).join(),
    caja.map(entradaTexto).join()
  ].join('|');
}

/** Una acción al azar: su texto para la prueba de Rust (campos con coma, sin espacios). */
function accionInventario(rng, caja) {
  const armas = Object.keys(WEAPONS);
  const id = uno(armas, rng);
  // Casi todas las armas tienen una sola variante: a veces va la de otra, para que haya cambios de arma por variante
  const variante = (/** @type {string} */ slot) =>
    rng() < 0.25 || !WEAPON_VARIANTS[slot] ? '-' : uno(WEAPON_VARIANTS[rng() < 0.4 ? uno(armas, rng) : slot], rng).id;
  const n = uno([0, 1, 2, 3, 5, 12, 30, 2.7], rng);
  const r = rng();
  if (r < 0.14) return `da,${id},${n},${uno([0, 0, 1, 4], rng)}`;
  if (r < 0.18) return `quita,${id}`;
  if (r < 0.26) return `equipa,${id}`;
  if (r < 0.28) return `arsenal,${b01(rng() < 0.4)}`;
  if (r < 0.34) return `lleva,${uno(['reserveAmmo', 'medkits', 'bandages', 'shield'], rng)},${uno([0, 1, 2, 3, 5, 40.5, 250], rng)}`;
  if (r < 0.38) return `tecla,${Math.floor(rng() * 2)}`;
  if (r < 0.44) return `grupo,${uno([...armas, 'melee', 'medkit'], rng)}`;
  if (r < 0.52) return 'muere';
  if (r < 0.6 || caja.length === 0) {
    const tipo = rng() < 0.03 ? 'nada' : id;
    return `pon,weapon,${tipo},${variante(tipo)},${n},${uno([0, 0, 2, 6], rng)}`;
  }
  if (r < 0.63) return `pon,ammo,${n}`;
  if (r < 0.69) return `pon,${uno(['medkit', 'bandage'], rng)},${uno([0, 1, 2, 4, 7], rng)}`;
  if (r < 0.72) return `pon,shield,${uno([0, 40, 250, 300, 9999], rng)}`;
  if (r < 0.8) return `pon,throwable,${rng() < 0.05 ? 'v2:nada' : uno(Object.keys(EXPLOSIVES), rng)},${uno([0, 1, 2, 4], rng)}`;
  return `toma,${rng() < 0.4 ? 'all' : Math.floor(rng() * (caja.length + 1))}`;
}

/** Aplica una acción a `s` ({ p, caja }) y devuelve su respuesta, si tiene. */
function aplicarInventario(s, accion) {
  const [que, a, b, c, d, e] = accion.split(',');
  const { p } = s;
  switch (que) {
    case 'da':
      Object.assign(p.weapons[a], { unlocked: true, mag: Number(b), reserve: Number(c) });
      return '';
    case 'quita':
      p.weapons[a].unlocked = false;
      return '';
    case 'equipa':
      p.equipped = a;
      return '';
    case 'arsenal':
      p.fullArsenal = a === '1';
      return '';
    case 'lleva':
      p[a] = Number(b);
      return '';
    case 'tecla':
      return primaryInSlot(p, Number(a)) ?? '-';
    case 'grupo':
      return `${weaponGroupOf(a) ?? '-'} ${weaponHeldInGroup(p, a) ?? '-'}`;
    case 'muere':
      s.caja = buildDeathCrateContents(p);
      s.p = nuevoPortador();
      return '';
    case 'toma': {
      const r = takeFromCrate(p, s.caja, a === 'all' ? 'all' : Number(a));
      s.caja = r.contents;
      return String(b01(r.tookAny));
    }
    default: {
      const nueva = {
        weapon: () => ({ kind: a, type: b, ...(c === '-' ? {} : { variant: c }), mag: Number(d), reserve: Number(e) }),
        ammo: () => ({ kind: a, amount: Number(b) }),
        shield: () => ({ kind: a, hp: Number(b) }),
        throwable: () => ({ kind: a, variant: b, count: Number(c) })
      }[a];
      s.caja = [...s.caja, nueva ? nueva() : { kind: a, count: Number(b) }];
      return '';
    }
  }
}

function lineasInventario() {
  const rng = createRNG(20261407);
  const out = [];
  const traza = [];
  for (let i = 0; i < 2000; i++) {
    const s = { p: nuevoPortador(), caja: /** @type {any[]} */ ([]) };
    const acciones = [];
    const pasos = [];
    for (let k = 0; k < 12; k++) {
      const accion = accionInventario(rng, s.caja);
      acciones.push(accion);
      const dio = aplicarInventario(s, accion);
      syncPrimaries(s.p); // como la sala en cada instantánea
      pasos.push(`${dio}|${estadoInventario(s.p, s.caja)}`);
    }
    pasos.forEach((t, k) => traza.push(`${i} ${k} ${t}`));
    out.push(`secuencia ${acciones.join(' ')} = ${shaLineas(pasos)}`);
  }
  for (const id of [...Object.keys(WEAPONS), 'nada']) {
    out.push(`miras ${id} = ${compatibleSights(id).join() || '-'}`);
    out.push(`variantes ${id} = ${WEAPON_VARIANT_SLOTS.includes(id) ? DEFAULT_WEAPON_SKINS[id] : '-'}`);
    const lleno = WEAPONS[id]?.magSize ?? 6;
    for (const mag of [0, -1, 0.5, 1, lleno]) for (const falta of [0, 1, 2, 7, 2.7, -3, NaN, lleno]) {
      const r = planReload(id, mag, falta);
      out.push(`recarga ${id} ${mag} ${falta} = ${r.kind} ${hs([r.durationMs, r.shells, r.startFrac, r.endFrac])} ${b01(r.pump)} ${r.inserts.map((x) => hs([x.at, x.rounds])).join(' ')}`);
    }
  }
  return { out, traza };
}

// ==================== MODOS ====================

/** Los campos de una configuración, en su orden. Un id pudo quedar como llegó (`['2v2']` vale por '2v2'): va su texto. */
const configTexto = (/** @type {object} */ c) =>
  Object.values(c).map((v) => (typeof v === 'number' ? bits(v) : typeof v === 'boolean' ? b01(v) : String(v))).join(' ');

/** Valores que un cliente roto o tramposo podría mandar en cualquier campo. */
const RAROS = [null, '', 'nada', 'toString', '__proto__', '3', 3.5, -1, 0, 1e9, true, false, [], [4], ['2v2'], [['tiny']], ['hard'], [null], {}, { a: 1 }];

/** Una configuración al azar: cada campo falta, es válido o es cualquier cosa. */
function configAlAzar(rng, /** @type {Record<string, any[]>} */ validos, pMala) {
  /** @type {Record<string, any>} */
  const c = {};
  for (const [k, lista] of Object.entries(validos)) {
    const r = rng();
    if (r < 0.15) continue;
    c[k] = r < 0.15 + pMala ? uno(RAROS, rng) : uno(lista, rng);
  }
  if (rng() < 0.2) c.sobra = uno(RAROS, rng);
  return c;
}

const SI_NO = [true, false];
const VALIDOS_EQUIPOS = {
  preset: Object.keys(equipos.TEAM_PRESETS), teamSize: [1, 2, 3, 5, 8, 9, 0, -4], planeDrop: SI_NO,
  roundsToWin: [...equipos.ROUNDS_TO_WIN_OPTIONS], roundTimeSec: [...equipos.ROUND_TIME_OPTIONS], friendlyFire: SI_NO, revive: SI_NO,
  reviveSec: [...equipos.REVIVE_SEC_OPTIONS], reviveHp: [...equipos.REVIVE_HP_OPTIONS], weapons: [...equipos.TEAM_WEAPON_MODES], loot: SI_NO,
  startHp: [...equipos.START_HP_OPTIONS], fillBots: SI_NO, botDifficulty: ['easy', 'normal', 'hard'], zone: Object.keys(equipos.ZONE_SIZES),
  stormDelaySec: [...equipos.STORM_DELAY_OPTIONS], stormCloseSec: [...equipos.STORM_CLOSE_OPTIONS],
  stormFinalRadius: [...equipos.STORM_FINAL_RADIUS_OPTIONS], wildlife: SI_NO
};
const VALIDOS_RESURGIMIENTO = {
  teamSize: [...resurgimiento.RESURGENCE_TEAM_SIZES], durationSec: [...resurgimiento.RESURGENCE_DURATIONS], weapons: [...resurgimiento.RESURGENCE_WEAPON_MODES, 'loot'],
  fillBots: SI_NO, botDifficulty: ['easy', 'normal', 'hard'], mapId: [...resurgimiento.RESURGENCE_MAP_IDS, 'cocora']
};

const VALIDOS_CARRERA = {
  players: [...carrera.GUN_GAME_PLAYER_COUNTS], durationSec: [...carrera.GUN_GAME_DURATIONS], fillBots: SI_NO, botDifficulty: ['easy', 'normal', 'hard'],
  mapId: [...carrera.GUN_GAME_MAP_IDS, 'cocora']
};

function lineasConfig(rng) {
  const out = [];
  for (const [nombre, limpiar, validos] of /** @type {[string, (raw: any, base?: any) => object, Record<string, any[]>][]} */ ([
    ['equipos', equipos.sanitizeTeamConfig, VALIDOS_EQUIPOS],
    ['resurgimiento', resurgimiento.sanitizeResurgenceConfig, VALIDOS_RESURGIMIENTO],
    ['carrera', carrera.sanitizeGunGameConfig, VALIDOS_CARRERA]
  ])) {
    for (let i = 0; i < 500; i++) {
      const base = i % 3 === 0 ? configAlAzar(rng, validos, 0) : null;
      const cruda = i < RAROS.length ? RAROS[i] : configAlAzar(rng, validos, i % 2 ? 0.5 : 0);
      const c = base ? limpiar(cruda, limpiar(base)) : limpiar(cruda);
      out.push(`${nombre} ${JSON.stringify(base)} ${JSON.stringify(cruda)} = ${configTexto(c)}`);
    }
    // -0 cuenta como 0 en la lista, y se queda -0
    const cero = '{"stormDelaySec":-0,"roundTimeSec":-0,"teamSize":-0}';
    out.push(`${nombre} null ${cero} = ${configTexto(limpiar(JSON.parse(cero)))}`);
  }
  return out;
}

const TORMENTA = ['radius', 'startRadius', 'targetRadius', 'phaseIndex', 'timer', 'dps'];
const tormentaTexto = (s) => `${s.state} ${hs(TORMENTA.map((k) => s[k]))}`;

/** Rondas completas a 20 Hz (y a pasos sueltos): un SHA-256 cada 200 pasos y el estado final. */
function lineasTormenta(rng) {
  const out = [];
  for (let i = 0; i < 60; i++) {
    const cfg = {
      stormDelaySec: uno(equipos.STORM_DELAY_OPTIONS, rng),
      stormCloseSec: i === 0 ? 0 : uno(equipos.STORM_CLOSE_OPTIONS, rng),
      stormFinalRadius: uno(equipos.STORM_FINAL_RADIUS_OPTIONS, rng)
    };
    const radius = uno([...Object.values(equipos.ZONE_SIZES).map((z) => z.radius), 5], rng);
    const dt = i % 4 === 3 ? uno([0.31, 17, 200], rng) : 0.05;
    const fases = equipos.teamStormPhases(cfg, { radius });
    out.push(`fases ${ds(Object.values(cfg))} ${radius} = ${fases.map((f) => hs([f.waitSec, f.shrinkSec, f.targetRadius, f.dps])).join(' ') || '-'}`);
    const s = { radius, startRadius: radius, targetRadius: radius, phaseIndex: 0, state: STORM_STATE.WAITING, timer: fases[0]?.waitSec ?? 0, dps: equipos.TEAM_ZONE_DPS };
    const bloques = [];
    let bloque = [];
    for (let k = 0; k < 12000 && s.state !== STORM_STATE.CLOSED; k++) {
      equipos.advanceTeamStorm(s, fases, dt, STORM_STATE);
      bloque.push(tormentaTexto(s));
      if (bloque.length === 200) bloque = (bloques.push(shaLineas(bloque)), []);
    }
    out.push(`tormenta ${ds(Object.values(cfg))} ${radius} ${dt} = ${[...bloques, shaLineas(bloque)].join(' ')} ${tormentaTexto(s)}`);
  }
  return out;
}

function lineasBandos(rng) {
  const out = [];
  const BANDOS = ['A', 'B', '-', 'C'];
  for (let i = 0; i < 300; i++) {
    const gente = Array.from({ length: Math.floor(rng() * 9) }, () => ({
      team: o(uno(i % 3 ? ['A', 'B'] : BANDOS, rng)), alive: rng() < 0.8, downed: rng() < 0.2, hp: uno([100, 100, 40, 0, -3, 33.3], rng)
    }));
    const texto = gente.map((p) => ` ${p.team ?? '-'},${b01(p.alive)},${b01(p.downed)},${p.hp}`).join('');
    out.push(`por_tiempo${texto} = ${equipos.timeoutRoundWinner(gente) ?? '-'}`);
    const c = equipos.assignMissingTeams(gente);
    out.push(`repartir${texto} = ${c.A} ${c.B} ${gente.map((p) => p.team).join('') || '-'}`);
    const [sa, sb, da, db] = [0, 0, 0, 0].map(() => Math.floor(rng() * 4));
    out.push(`resurge ${sa} ${sb} ${da} ${db} = ${resurgimiento.resurgenceWinner({ A: sa, B: sb }, { A: da, B: db }) ?? '-'}`);
  }
  for (const a of ['A', 'B', '-']) for (const b of ['A', 'B', '-']) for (const id of ['p1', 'p2']) {
    out.push(`aliados ${a} p1 ${b} ${id} = ${b01(equipos.isAlly({ id: 'p1', team: o(a) }, { id, team: o(b) }))}`);
  }
  return out;
}

const xz = (/** @type {{x:number,z:number}} */ p) => `${p.x},${p.z}`;

function lineasReaparicion(rng) {
  const out = [];
  for (let i = 0; i < 1000; i++) {
    // En una cuadrícula de 5 m hay empates de distancia
    const paso = i % 2 ? 5 : 0.01;
    const punto = () => ({ x: corto(Math.round(entre(rng, -30, 30) / paso) * paso), z: corto(Math.round(entre(rng, -30, 30) / paso) * paso) });
    const lista = (/** @type {number} */ n) => Array.from({ length: n }, punto);
    const puntos = lista(1 + Math.floor(rng() * 10));
    const enemigos = lista(Math.floor(rng() * 9) * b01(rng() < 0.8));
    const aliados = lista(Math.floor(rng() * 9) * b01(rng() < 0.7));
    // La visión: una tabla de unos y ceros por punto y enemigo, o ninguna
    const pVe = uno([0.1, 0.5, 1], rng);
    const ve = rng() < 0.2 ? null : puntos.map(() => enemigos.map(() => b01(rng() < pVe)));
    let preguntas = 0;
    const p = resurgimiento.pickRespawnPoint(puntos, enemigos, aliados, ve && ((a, b) => (preguntas++, Boolean(ve[puntos.indexOf(a)][enemigos.indexOf(b)]))));
    const l = (/** @type {any[]} */ v) => v.map(xz).join(';') || '-';
    out.push(`reaparecer ${l(puntos)} ${l(enemigos)} ${l(aliados)} ${ve ? ve.map((f) => f.join('')).join(';') || '-' : 'no'} = ${puntos.indexOf(p)} ${preguntas}`);
  }
  return out;
}

function lineasRevivir(rng) {
  const out = [];
  for (let i = 0; i < 400; i++) {
    const de = [entre(rng, -50, 50), entre(rng, -50, 50)];
    const lejos = uno([0, 0.3, 0.8, 1.2, 1.7, 3], rng);
    const caido = i % 20 === 0 ? de : [corto(de[0] + (rng() - 0.5) * 2 * lejos), corto(de[1] + (rng() - 0.5) * 2 * lejos)];
    const yaw = uno([0, NaN, entre(rng, -7, 7)], rng);
    const d = uno([0.8, entre(rng, 0, 3), NaN], rng);
    out.push(`acercar ${d} = ${bits(reviveShiftFor(d))}`);
    const pecho = reviveChestXZ({ x: caido[0], z: caido[1] }, yaw, { x: 0, z: 0 });
    out.push(`pecho ${ds(caido)} ${yaw} = ${hs(Object.values(pecho))}`);
    const meta = reviveShiftGoal(de[0], de[1], pecho.x, pecho.z, { x: 0, z: 0 });
    out.push(`meta ${ds(de)} ${hs(Object.values(pecho))} = ${hs(Object.values(meta))}`);
    const cur = { x: entre(rng, -0.9, 0.9), z: entre(rng, -0.9, 0.9) };
    const vuelve = rng() < 0.4 ? { x: 0, z: 0 } : meta;
    const [dt, enSuelo] = [uno([0.05, 0.05, 0.3, -1], rng), rng() < 0.9];
    const entrada = `${ds(Object.values(cur))} ${hs(Object.values(vuelve))} ${dt} ${b01(enSuelo)}`;
    const pasos = [];
    for (let k = 0; k < 50; k++) {
      stepReviveShiftToward(cur, vuelve, dt, enSuelo);
      if (k % 10 === 0 || k > 45) pasos.push(hs([cur.x, cur.z]));
    }
    out.push(`paso_revivir ${entrada} = ${pasos.join(' ')}`);
    out.push(`cuerpo ${ds(de)} ${hs([cur.x, cur.z])} = ${hs(Object.values(bodyXZ({ x: de[0], z: de[1], reviveShiftX: cur.x, reviveShiftZ: cur.z }, { x: 0, z: 0 })))}`);
  }
  return out;
}

function lineasCarrera(rng) {
  const out = [];
  for (let i = 0; i < 200; i++) {
    const semilla = Math.floor(rng() * 2 ** 32);
    const orden = carrera.buildGunGameOrder(createRNG(semilla));
    out.push(`orden_carrera ${semilla} = ${orden.join(' ')}`);
    const nivel = Math.floor(rng() * (orden.length + 2));
    out.push(`arma_carrera ${semilla} ${nivel} = ${carrera.gunGameWeaponAt(orden, nivel)}`);
    const causa = uno(['fists', 'fists', 'rifle', 'fall'], rng);
    const cerca = uno([orden.length - 2, orden.length - 1, orden.length, nivel], rng);
    out.push(`gana_carrera ${semilla} ${cerca} ${causa} = ${b01(carrera.isGunGameWinningKill(orden, cerca, causa))}`);
    // Con pocos valores hay empates en cada criterio, y en los tres
    const gente = Array.from({ length: Math.floor(rng() * 13) }, (_, id) => ({ id, level: Math.floor(rng() * 3), kills: Math.floor(rng() * 3), deaths: Math.floor(rng() * 3) }));
    const texto = gente.map((p) => ` ${p.level},${p.kills},${p.deaths}`).join('');
    out.push(`puestos_carrera${texto} = ${carrera.gunGameStandings(gente).map((p) => p.id).join(' ') || '-'}`);
  }
  return out;
}

function lineasModos() {
  const rng = createRNG(20261408);
  return [lineasConfig, lineasTormenta, lineasBandos, lineasReaparicion, lineasRevivir, lineasCarrera].flatMap((f) => f(rng));
}

// ==================== DRONES ====================

/** El vuelo del Atlas (2.000 pasos seguidos, con el mando cambiando y a veces sin él) y la órbita del Halcón. */
function lineasDrones() {
  const rng = createRNG(20261409);
  const out = [];
  let d;
  let mando = null;
  for (let i = 0; i < 2000; i++) {
    if (i % 200 === 0) {
      d = { x: entre(rng, -300, 300), y: entre(rng, 0, 80), z: entre(rng, -300, 300), vx: 0, vy: 0, vz: 0, yaw: entre(rng, -4, 4), pitch: -0.2 };
      out.push(`atlas_nuevo ${ds(Object.values(d))} = 0`);
    }
    if (rng() < 0.15) {
      const eje = () => uno([0, 1, -1, 1.7, entre(rng, -1, 1)], rng);
      mando = rng() < 0.2 ? null : { mx: eje(), mz: eje(), up: eje(), yaw: entre(rng, -7, 7), pitch: entre(rng, -2, 2) };
    }
    const dt = i % 50 === 9 ? entre(rng, 0.01, 0.5) : 0.05;
    stepAtlasFlight(d, mando, dt);
    out.push(`atlas ${mando ? ds(Object.values(mando)) : '- 0 0 0 0'} ${dt} = ${hs([d.x, d.y, d.z, d.vx, d.vy, d.vz, d.yaw, d.pitch])}`);
  }
  for (let i = 0; i < 500; i++) {
    const [cx, cz, alto, ang] = [entre(rng, -300, 300), entre(rng, -300, 300), entre(rng, 90, 200), entre(rng, 0, 60)];
    const p = halconOrbitPose(cx, cz, alto, ang, { x: 0, y: 0, z: 0, yaw: 0 });
    out.push(`halcon ${cx} ${cz} ${alto} ${ang} = ${hs([p.x, p.y, p.z, p.yaw])}`);
  }
  return out;
}

/** Contra qué toca un dron: junto a los colisionadores (dos de cada tres) o en cualquier sitio cerca del piso. */
function lineasChoquesDron(map) {
  const rng = createRNG(20261410);
  const a = map.playBounds;
  const todos = map.colliders.allColliders;
  const out = [];
  for (let i = 0; i < 500; i++) {
    const x = entre(rng, a.minX, a.maxX);
    const z = entre(rng, a.minZ, a.maxZ);
    const p = i % 3 ? juntoA(uno(todos, rng), rng, 1) : [x, corto(map.getTerrainHeightAt(x, z) + entre(rng, 0, 8)), z];
    const r = uno([DRONE_TYPES.atlas.radius, DRONE_TYPES.atlas.radius, DRONE_TYPES.halcon.radius], rng);
    const h = droneSphereHit(map, p[0], p[1], p[2], r);
    out.push(`choque ${ds(p)} ${r} = ${h ? `${h.kind === 'terrain' ? 'piso' : todos.indexOf(h.collider)} ${bits(h.ground)}` : '-'}`);
  }
  return out;
}

// ==================== CUERPO A CUERPO ====================

/** La cadena de golpes (con y sin hoja, con relojes vacíos, dentro y fuera de la ventana) y el vuelo del arma lanzada. */
function lineasMelee() {
  const rng = createRNG(20261411);
  const out = [];
  const variantes = [...WEAPON_VARIANTS.fists.map((v) => v.id), melee.MELEE_HANDS, null];
  for (let i = 0; i < 1500; i++) {
    const variante = uno(variantes, rng);
    const now = entre(rng, 0, 5000);
    const s = {
      comboStep: uno([null, undefined, -1, 0, 0, 1, 1, 2, 3, 0.5], rng),
      comboAt: uno([null, now, corto(now - 1000), corto(now - 1000.0001), entre(rng, -2000, 5000)], rng)
    };
    const g = melee.meleeSwing(variante, s, now);
    out.push(
      `golpe ${variante ?? '-'} ${s.comboStep ?? '-'} ${s.comboAt ?? '-'} ${now} = ${g.profile.kind} ${g.step} ${bits(g.mult)} ${b01(g.finisher)} ${bits(g.knockback)} ${bits(g.recoverMs)} ` +
        hs([g.spec.damage, g.spec.range, g.spec.headshotMult, g.spec.fireRateMs])
    );
  }
  for (const v of variantes) out.push(`dano_lanzada ${v ?? '-'} = ${bits(melee.thrownDamage(v))}`);
  for (let i = 0; i < 1000; i++) {
    const d = i % 50 === 0 ? [0, -melee.MELEE_THROW.lift, 0] : [entre(rng, -1, 1), entre(rng, -1, 1), entre(rng, -1, 1)];
    const [pvx, pvz] = i % 3 ? [entre(rng, -9, 9), entre(rng, -9, 9)] : [0, 0];
    const v = melee.thrownBladeVelocity({ x: d[0], y: d[1], z: d[2] }, pvx, pvz);
    const o = [entre(rng, -300, 300), entre(rng, 0, 60), entre(rng, -300, 300)];
    const t = entre(rng, 0, 4);
    const p = melee.thrownBladeAt({ x: o[0], y: o[1], z: o[2], vx: v.x, vy: v.y, vz: v.z }, t, { x: 0, y: 0, z: 0 });
    out.push(`lanzada ${ds(d)} ${pvx} ${pvz} ${ds(o)} ${t} = ${hs([v.x, v.y, v.z, p.x, p.y, p.z])}`);
  }
  return out;
}

const MODOS = {
  async rayos() {
    for (const id of ESCENARIOS) {
      const map = await escenario(id);
      const rng = createRNG(20261401);
      const lineas = lineasRayos(map, rng, 2500, 700);
      lineas.push(...cambiarMapa(map, rng), ...lineasRayos(map, rng, 1500, 300));
      escribir(RAYOS, `rayos_${id}.txt`, lineas);
    }
  },
  async rayosValle() {
    for (const semilla of SEMILLAS_VALLE) {
      const map = await valle(semilla);
      const rng = createRNG(20261402);
      const eras = map.eraStructures;
      const arbol = eras.find((/** @type {any} */ e) => e.key === 'arbol_navidad');
      const puentes = eras.filter((/** @type {any} */ e) => e.bridge !== undefined);
      // La mitad, a las edificaciones; de esas, la mitad al árbol, que es la malla más grande
      const lineas = lineasRayosValle(map, rng, 20000, (i) => (i % 2 ? null : i % 4 ? arbol : eras[(i / 4) % eras.length]));
      for (const [bi, k] of [[0, 1], [1, 2]]) setBridgeSectionBroken(map, bi, k, true);
      lineas.push(...lineasRayosValle(map, rng, 2000, (i) => puentes[i % 2]));
      for (const [bi, k] of [[0, 1], [1, 2]]) setBridgeSectionBroken(map, bi, k, false);
      lineas.push(...lineasRayosValle(map, rng, 400, (i) => puentes[i % 2]));
      escribirBloques(`rayos_valle_${semilla}.txt`, lineas);
    }
  },
  async rayosMalecon() {
    const map = await escenario('malecon_rio');
    escribirBloques('rayos_malecon.txt', lineasRayosMalecon(map, createRNG(20261403), 20000));
  },
  disparo() {
    escribir(REGLAS, 'disparo.txt', lineasDisparo());
  },
  impacto() {
    escribir(REGLAS, 'impacto.txt', lineasImpacto());
  },
  balas() {
    escribir(REGLAS, 'balas.txt', lineasBalas());
  },
  async lanzables() {
    escribir(REGLAS, 'lanzables.txt', lineasLanzables());
    for (const id of ESCENARIOS) {
      const { out, traza } = lineasGranadas(await escenario(id));
      escribir(RAYOS, `granadas_${id}.txt`, out);
      if (TRAZA) escribir(`${RAYOS}trazas/`, `granadas_${id}.txt`, traza);
    }
  },
  inventario() {
    const { out, traza } = lineasInventario();
    escribir(REGLAS, 'inventario.txt', out);
    if (TRAZA) escribir(`${REGLAS}trazas/`, 'inventario.txt', traza);
  },
  modos() {
    escribir(REGLAS, 'modos.txt', lineasModos());
  },
  melee() {
    escribir(REGLAS, 'melee.txt', lineasMelee());
  },
  async drones() {
    escribir(REGLAS, 'drones.txt', lineasDrones());
    for (const id of ESCENARIOS) escribir(RAYOS, `drones_${id}.txt`, lineasChoquesDron(await escenario(id)));
  }
};

const args = process.argv.slice(2);
const TRAZA = args.includes('--traza');
const pedidos = args.filter((a) => !a.startsWith('--'));
for (const m of pedidos) if (!Object.hasOwn(MODOS, m)) throw new Error(`modo desconocido: ${m}`);
for (const m of pedidos.length ? pedidos : Object.keys(MODOS)) await MODOS[/** @type {keyof typeof MODOS} */ (m)]();
