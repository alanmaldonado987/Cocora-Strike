// tools/rust/recorridoSim.mjs
// Recorrido con semilla del movimiento del jugador (fase 1e-1 de docs/MIGRACION_RUST.md): 40 corridas de 250 pasos
// desde inicios distintos, con entradas al azar, y la huella del estado y los eventos tras cada paso. La misma función
// está en rust/cocora-sim/src/recorrido.rs, con las mismas llamadas al generador en el mismo orden: si cambias una,
// cambia la otra.

import { createRNG } from '../../shared/math.js';
import { dcos, dsin, datan2 } from '../../shared/detMath.js';
import { isMaleconMapId } from '../../shared/maps.js';
import { SIM_DT, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE, WORLD_HALF } from '../../shared/config.js';
import { createPlayerKinematicState, createStepEvents, stepPlayer } from '../../shared/physics/playerController.js';
import { getWaterDepthAt, getSwimFloatY } from '../../shared/physics/collision.js';
import { findVaultableObstacle } from '../../shared/physics/vault.js';
import { hojasPaso, sha16 } from './huellaSim.mjs';

/** Armas de cada corrida (`r % 10`); `sin_arma` no está en WEAPONS. */
export const ARMAS_RECORRIDO = Object.freeze([
  'fists',
  'pistol',
  'smg',
  'rifle',
  'lmg_m60',
  'hmg_m2',
  'mortar_60mm',
  'tatuco',
  'throwable',
  'sin_arma'
]);
/** Probabilidad de mantener cada botón en una intención, en este orden. */
const PROB = Object.freeze([
  [B.JUMP, 0.12],
  [B.SPRINT, 0.45],
  [B.CROUCH, 0.12],
  [B.SLIDE, 0.08],
  [B.ADS, 0.2],
  [B.PARACHUTE, 0.05],
  [B.PRONE, 0.06],
  [B.COVER, 0.25],
  [B.FIRE_HOLD, 0.15]
]);
const PASOS_X = Object.freeze([-1, -0.5, 0, 0.5, 1]);
/** Semilla del recorrido de los vectores, de `cargo test` y de `sim_huella` del WASM. */
export const SEMILLA_RECORRIDO = 20261302;
export const CORRIDAS = 40;
export const PASOS = 250;
/** Estados de los que el movimiento a pie no sale; llegar a uno es un error del recorrido. */
const PROHIBIDOS = new Set([PLAYER_STATE.VEHICLE, PLAYER_STATE.PLANE, PLAYER_STATE.LOBBY, PLAYER_STATE.DEAD]);

/** Área donde se toman puntos: `playBounds` o ±0,9 · (worldHalf ?? WORLD_HALF). @param {any} map */
export function areaSim(map) {
  if (map.playBounds) return map.playBounds;
  const h = 0.9 * (map.worldHalf ?? WORLD_HALF);
  return { minX: -h, maxX: h, minZ: -h, maxZ: h };
}

const esContenedor = (/** @type {any} */ c) => c.walkableTop && c.meta?.container !== undefined;
/** Centro XZ de un colisionador. @param {any} c */
const centro = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);
/** Un número en [a, b). @param {() => number} rng */
const u = (rng, a, b) => a + (b - a) * rng();
/** Un lado al azar (−1 o 1) por una distancia en [0,6, 2). @param {() => number} rng */
function lado(rng) {
  const s = rng() < 0.5 ? -1 : 1;
  return s * u(rng, 0.6, 2);
}

/**
 * Dónde empieza una corrida. `yaw` y `dir` (la primera intención de movimiento, en el mundo) solo junto a un obstáculo
 * (inicios 1 y 5).
 * @param {any} map @param {() => number} rng @param {number} inicio
 * @returns {{ x: number, y: number, z: number, yaw?: number, dir?: number[], caida?: boolean }}
 */
function inicioRecorrido(map, rng, inicio) {
  const a = areaSim(map);
  const todos = map.colliders.allColliders;
  const punto = () => {
    const x = u(rng, a.minX, a.maxX);
    const z = u(rng, a.minZ, a.maxZ);
    return [x, z];
  };
  // Junto a un obstáculo bajo (0,45–2,2 m de alto: cercas, muros, barandas, barriles), mirándolo. Primero una etiqueta
  // al azar (en el orden en que aparecen) y luego uno de los suyos: si no, casi todos serían trozos de casa
  const bajos = todos.filter((c) => c.maxY - c.minY >= 0.45 && c.maxY - c.minY <= 2.2);
  const etiquetas = [...new Set(bajos.map((c) => c.tag))];
  const juntoUno = () => {
    let lista = todos;
    if (etiquetas.length) {
      const tag = etiquetas[Math.floor(rng() * etiquetas.length)];
      lista = bajos.filter((c) => c.tag === tag);
    }
    const c = lista[Math.floor(rng() * lista.length)];
    const [cx, cz] = centro(c);
    const x = cx + lado(rng);
    const z = cz + lado(rng);
    const l = Math.hypot(cx - x, cz - z);
    const dir = [(cx - x) / l, (cz - z) / l];
    return { x, y: map.getGroundHeightAt(x, z, c.maxY + 0.5), z, yaw: datan2(dir[0], dir[1]), dir };
  };
  // Hasta 20 intentos de quedar frente a algo que se pueda saltar (si no, el último)
  const junto = () => {
    let p = juntoUno();
    for (let k = 1; k < 20 && !findVaultableObstacle(map, p.x, p.y, p.z, p.yaw); k++) p = juntoUno();
    return p;
  };
  if (inicio === 0) {
    const [x, z] = punto();
    return { x, y: map.getGroundHeightAt(x, z), z };
  }
  if (inicio === 1) return junto();
  if (inicio === 2) {
    let x = 0;
    let z = 0;
    for (let k = 0; k < 60; k++) {
      [x, z] = punto();
      if (getWaterDepthAt(map, x, z) > 1.2) return { x, y: getSwimFloatY(map, x, z), z };
    }
    return { x, y: map.getGroundHeightAt(x, z), z };
  }
  if (inicio === 3) {
    const [x, z] = punto();
    const y = map.getTerrainHeightAt(x, z) + 300 + rng() * 300;
    return { x, y, z, caida: true };
  }
  if (inicio === 4) {
    const c = todos[Math.floor(rng() * todos.length)];
    const [x, z] = centro(c);
    return { x, y: c.maxY, z };
  }
  // 5: dirigido
  if (map.mapId === 'carguero') {
    // A 1 m de un costado de una ventana o un contenedor, mirándolo; hasta 20 intentos de poder trepar
    const lista = [...(map.windows || []).map((w) => w.collider).filter(Boolean), ...todos.filter(esContenedor)];
    const frente = () => {
      const c = lista[Math.floor(rng() * lista.length)];
      const [cx, cz] = centro(c);
      const s = Math.floor(rng() * 4);
      const dir = s === 0 ? [1, 0] : s === 1 ? [-1, 0] : s === 2 ? [0, 1] : [0, -1];
      const x = s === 0 ? c.minX - 1 : s === 1 ? c.maxX + 1 : cx;
      const z = s === 2 ? c.minZ - 1 : s === 3 ? c.maxZ + 1 : cz;
      return { x, y: map.getFloorBelowY(x, c.minY + 0.5, z), z, yaw: datan2(dir[0], dir[1]), dir };
    };
    let p = frente();
    for (let k = 1; k < 20 && !findVaultableObstacle(map, p.x, p.y, p.z, p.yaw); k++) p = frente();
    return p;
  }
  if (isMaleconMapId(map.mapId)) {
    // En el río, a 3 m de la orilla y mirándola
    for (let k = 0; k < 200; k++) {
      const [x, z] = punto();
      if (getWaterDepthAt(map, x, z) <= 1.2) continue;
      const ang = rng() * 2 * Math.PI;
      const dx = dsin(ang);
      const dz = dcos(ang);
      for (let d = 1; d <= 60; d++) {
        if (getWaterDepthAt(map, x + dx * d, z + dz * d) !== 0) continue;
        const sx = x + dx * (d - 3);
        const sz = z + dz * (d - 3);
        if (getWaterDepthAt(map, sx, sz) > 1.2) return { x: sx, y: getSwimFloatY(map, sx, sz), z: sz, yaw: ang, dir: [dx, dz] };
        break;
      }
    }
  }
  return junto();
}

/**
 * El recorrido de un mapa: una línea `paso <r> <i> <sha16>` por paso y, con traza, las hojas de cada paso.
 * @param {any} map
 * @param {number} semilla
 * @param {boolean} [traza]
 * @param {{ paso?: typeof stepPlayer }} [opciones] paso: el paso del jugador (por defecto stepPlayer; las pruebas pasan
 *   el del WASM, client/js/net/wasmSim.js). No cambia las llamadas al generador ni los vectores.
 */
export function recorridoSim(map, semilla, traza = false, { paso = stepPlayer } = {}) {
  const rng = createRNG(semilla);
  /** @type {string[]} */
  const lineas = [];
  /** @type {string[]} */
  const trazas = [];
  const cuenta = { estados: new Map(), modos: new Map(), nadando: 0, saltos: 0, coberturas: 0, abatidos: 0 };
  const sumar = (/** @type {Map<string, number>} */ m, /** @type {string} */ k) => m.set(k, (m.get(k) || 0) + 1);
  for (let r = 0; r < CORRIDAS; r++) {
    const ini = inicioRecorrido(map, rng, r % 6);
    const yaw0 = u(rng, -Math.PI, Math.PI);
    const state = createPlayerKinematicState({
      x: ini.x,
      y: ini.y,
      z: ini.z,
      yaw: ini.yaw ?? yaw0,
      equipped: ARMAS_RECORRIDO[r % 10],
      downed: r % 9 === 8,
      shield: r % 3 === 0 ? 50 : 0,
      // (los de tierra empiezan apoyados: si no, el primer paso cae y no hay cobertura ni salto en él)
      ...(ini.caida ? { state: PLAYER_STATE.SKYDIVING, jumpStartAltitude: ini.y } : { onGround: true })
    });
    const ev = createStepEvents();
    let reloading = false;
    let held = 0;
    // Intención en ejes de la vista (lado, adelante), como el teclado; los inicios dirigidos la dan en el mundo
    let lx = 0;
    let lz = 0;
    /** @type {number[] | null} */
    let dirMundo = null;
    let giro = 0;
    let pitch = 0;
    let restante = 0;
    let yaw = state.yaw;
    for (let i = 0; i < PASOS; i++) {
      if (restante === 0) {
        restante = 5 + Math.floor(rng() * 36);
        lx = PASOS_X[Math.floor(rng() * 5)];
        lz = PASOS_X[Math.floor(rng() * 5)];
        dirMundo = null;
        held = 0;
        for (const [b, p] of PROB) if (rng() < p) held |= b;
        giro = (rng() - 0.5) * 0.12;
        pitch = (rng() - 0.5) * 2.4;
        if (rng() < 0.08) state.isHealing = !state.isHealing;
        if (rng() < 0.05) reloading = !reloading;
        if (i === 0 && ini.dir) dirMundo = ini.dir;
        // Los que empiezan junto a un obstáculo (o la orilla) arrancan saltando hacia él
        if (i === 0 && ini.dir) held |= B.JUMP;
      }
      let buttons = held;
      if (rng() < 0.02) buttons ^= B.JUMP;
      if (rng() < 0.03) buttons ^= B.COVER;
      if (rng() < 0.01) buttons ^= B.PRONE;
      if (rng() < 0.05) buttons ^= B.CROUCH;
      yaw += giro;
      const yawIn = rng() < 0.01 ? NaN : yaw;
      // adelante = (sen, cos) de la vista; derecha = (−cos, sen)
      const moveX = dirMundo ? dirMundo[0] : lz * dsin(yaw) - lx * dcos(yaw);
      const moveZ = dirMundo ? dirMundo[1] : lz * dcos(yaw) + lx * dsin(yaw);
      paso(state, { seq: i, buttons, moveX, moveZ, yaw: yawIn, pitch, equipped: state.equipped }, SIM_DT, map, {
        eventsOut: ev,
        reloading
      });
      restante -= 1;
      if (PROHIBIDOS.has(state.state) || state.ridingAttraction) throw new Error(`recorrido: estado ${state.state} en ${r} ${i}`);
      lineas.push(`paso ${r} ${i} ${sha16(state, ev)}`);
      if (traza) trazas.push(`paso ${r} ${i}`, ...hojasPaso(state, ev));
      sumar(cuenta.estados, state.state);
      sumar(cuenta.modos, state.moveMode);
      if (state.isSwimming) cuenta.nadando++;
      if (ev.vaultStarted) cuenta.saltos++;
      if (state.coverMode > 0) cuenta.coberturas++;
      if (state.downed) cuenta.abatidos++;
    }
  }
  const lista = (/** @type {Map<string, number>} */ m) => [...m].map(([k, n]) => `${k}=${n}`).join(' ');
  const cabecera = [
    `# estados ${lista(cuenta.estados)}`,
    `# modos ${lista(cuenta.modos)}`,
    `# nadando ${cuenta.nadando} saltos ${cuenta.saltos} coberturas ${cuenta.coberturas} abatidos ${cuenta.abatidos}`
  ];
  return { lineas, trazas, cabecera };
}
