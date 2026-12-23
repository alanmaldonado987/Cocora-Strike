// tools/rust/recorridoVehiculos.mjs
// Recorrido con semilla de los vehículos y la Luna del Río (fase 1e-2 de docs/MIGRACION_RUST.md). Conducción: una corrida
// de PASOS_CONDUCCION pasos de stepVehicle por cada tipo de VEHICLE_TYPES, con y sin conductor. Jugador: CORRIDAS_JUGADOR
// corridas de PASOS_JUGADOR pasos de stepPlayer al volante, de pasajero, a pie junto a carros parados y en la rueda. Tras
// cada paso, la huella de lo que cambió (`<cabeza> <i> <sha16>`); cada corrida da una línea con el SHA de las de sus
// pasos, para que los vectores pesen poco. La traza sí va paso a paso. La misma función está en rust/cocora-sim/src/recorrido_vehiculos.rs, con las mismas
// llamadas al generador en el mismo orden: si cambias una, cambia la otra.

import { createRNG } from '../../shared/math.js';
import { datan2, dcos, dsin } from '../../shared/detMath.js';
import { SIM_DT, PLAYER_INPUT_BUTTONS as B, PLAYER_STATE, MOVE_MODE } from '../../shared/config.js';
import { VEHICLE_TYPES } from '../../shared/vehicles.js';
import { createVehicleState, createVehicleEvents, stepVehicle } from '../../shared/physics/vehicleController.js';
import { getWaterDepthAt } from '../../shared/physics/collision.js';
import { createPlayerKinematicState, createStepEvents, stepPlayer } from '../../shared/physics/playerController.js';
import { findVaultableObstacle } from '../../shared/physics/vault.js';
import { startFerrisEnter } from '../../shared/map/ferrisRide.js';
import { huella, shaLineas } from './huellaValle.mjs';
import { hojasPaso, hojasVehiculo, valorEstado, valorEventos, valorVehiculo } from './huellaSim.mjs';
import { areaSim } from './recorridoSim.mjs';

/** Semilla del recorrido de los vectores, de `cargo test` y de `sim_vehiculos_huella` del WASM. */
export const SEMILLA_VEHICULOS = 20261308;
export const PASOS_CONDUCCION = 200;
export const CORRIDAS_JUGADOR = 40;
export const PASOS_JUGADOR = 250;

/** Un número en [a, b). @param {() => number} rng */
const u = (rng, a, b) => a + (b - a) * rng();
const sha16 = (/** @type {string[]} */ hojas) => shaLineas(hojas).slice(0, 16);

/**
 * Conducción: una corrida por tipo. Según `r % 5`, empieza en un punto al azar (0, 3 y 4), en agua honda si la hay (1)
 * o en reversa con rumbo ±π (2). Los helicópteros empiezan con el rotor en marcha (si no, pasarían la corrida
 * arrancándolo); el que cae en `r % 5 === 3`, en la esquina del área y a 2 m del techo de vuelo, para que llegue al
 * límite del mapa (`limitPosition` en el Malecón) y al techo. Intenciones cada 5 a 40 pasos; una de cada cinco sin conductor; un 2 % de pasos sin `moveX`, `moveZ`
 * o `buttons`.
 * @param {any} map @param {() => number} rng @param {string[]} lineas @param {string[]} trazas @param {boolean} traza
 */
function conduccion(map, rng, lineas, trazas, traza) {
  const cuenta = { volcados: 0, ahogados: 0, aire: 0, choques: 0 };
  const a = areaSim(map);
  const tipos = Object.keys(VEHICLE_TYPES);
  const ev = createVehicleEvents();
  for (let r = 0; r < tipos.length; r++) {
    const tipo = tipos[r];
    const vuela = Boolean(VEHICLE_TYPES[tipo].flight);
    let x = u(rng, a.minX, a.maxX);
    let z = u(rng, a.minZ, a.maxZ);
    if (r % 5 === 1) {
      for (let k = 0; k < 60 && !(getWaterDepthAt(map, x, z) > 1.2); k++) {
        x = u(rng, a.minX, a.maxX);
        z = u(rng, a.minZ, a.maxZ);
      }
    }
    const alto = vuela && r % 5 === 3;
    if (alto) {
      x = a.maxX;
      z = a.maxZ;
    }
    const reversa = r % 5 === 2;
    const heading = reversa ? (rng() < 0.5 ? Math.PI : -Math.PI) : u(rng, -Math.PI, Math.PI);
    const veh = createVehicleState(tipo, x, map.getGroundHeightAt(x, z), z, heading);
    if (reversa) {
      veh.vx = -dsin(heading) * 8;
      veh.vz = -dcos(heading) * 8;
      veh.speed = -8;
    }
    if (vuela) veh.rotor = 1;
    if (alto) veh.y = map.getTerrainHeightAt(x, z) + /** @type {any} */ (VEHICLE_TYPES[tipo].flight).ceiling - 2;
    let restante = 0;
    let conductor = true;
    let mx = 0;
    let mz = 0;
    let held = 0;
    /** @type {string[]} */
    const pasos = [];
    for (let i = 0; i < PASOS_CONDUCCION; i++) {
      if (restante === 0) {
        restante = 5 + Math.floor(rng() * 36);
        conductor = rng() >= 0.2;
        mx = u(rng, -1, 1);
        mz = reversa && i === 0 ? -1 : u(rng, -1, 1);
        held = 0;
        if (rng() < (vuela ? 0.5 : 0.15)) held |= B.JUMP;
        if (rng() < 0.3) held |= B.SPRINT;
        if (vuela && rng() < 0.3) held |= B.CROUCH;
      }
      /** @type {{ moveX?: number, moveZ?: number, buttons?: number } | null} */
      let input = null;
      if (conductor) {
        input = { moveX: mx, moveZ: mz, buttons: held };
        if (rng() < 0.02) delete input[/** @type {'moveX' | 'moveZ' | 'buttons'} */ (['moveX', 'moveZ', 'buttons'][Math.floor(rng() * 3)])];
      }
      stepVehicle(veh, input, SIM_DT, map, ev);
      restante -= 1;
      const hojas = hojasVehiculo(veh, ev);
      pasos.push(`conduce ${tipo} ${i} ${sha16(hojas)}`);
      if (traza) trazas.push(`conduce ${tipo} ${i}`, ...hojas);
      if (ev.flippedNow) cuenta.volcados++;
      if (ev.drowned) cuenta.ahogados++;
      if (!veh.onGround) cuenta.aire++;
      if (ev.crashSpeed > 0) cuenta.choques++;
    }
    lineas.push(`conduce ${tipo} ${sha16(pasos)}`);
  }
  return `# tipos ${tipos.length} volcados ${cuenta.volcados} ahogados ${cuenta.ahogados} aire ${cuenta.aire} choques ${cuenta.choques}`;
}

/** Tipos de tierra (sin `flight`), en su orden. */
const TIERRA = Object.keys(VEHICLE_TYPES).filter((k) => !VEHICLE_TYPES[k].flight);

/**
 * Un carro parado al lado del jugador, que lo mira de costado a través de la carrocería (capó, techo o maletero).
 * @param {any} map @param {() => number} rng @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} a
 */
function carroAlLado(map, rng, a) {
  const tipo = TIERRA[Math.floor(rng() * TIERRA.length)];
  const t = VEHICLE_TYPES[tipo];
  const cx = u(rng, a.minX, a.maxX);
  const cz = u(rng, a.minZ, a.maxZ);
  const h = u(rng, -Math.PI, Math.PI);
  const veh = createVehicleState(tipo, cx, map.getGroundHeightAt(cx, cz), cz, h);
  // Costado del carro: izquierda (cos h, −sin h) o derecha, a lo largo del eje ±30 % del largo
  const lado = rng() < 0.5 ? 1 : -1;
  const sx = dcos(h) * lado;
  const sz = -dsin(h) * lado;
  const sep = t.width / 2 + u(rng, 0.45, 1.05);
  const along = u(rng, -0.3, 0.3) * t.length;
  const x = cx + sx * sep + dsin(h) * along;
  const z = cz + sz * sep + dcos(h) * along;
  return { veh, x, z, dir: [-sx, -sz] };
}

/**
 * Las corridas de stepPlayer, según `r % 4`: 0 al volante; 1 al volante con un pasajero en el asiento 1; 2 a pie junto
 * a 1–3 carros parados (uno de cada cinco quemado o destruido), saltando hacia el primero; 3 en la Luna del Río (en el
 * Malecón en las fases `in`, `enter` y `exit`; en los otros mapas, `in`, sin rueda en el mapa).
 * @param {any} map @param {() => number} rng @param {string[]} lineas @param {string[]} trazas @param {boolean} traza
 * @param {typeof stepPlayer} paso
 */
function jugador(map, rng, lineas, trazas, traza, paso) {
  const cuenta = { conducidos: 0, pasajeros: 0, capos: 0, rueda: 0 };
  const a = areaSim(map);
  const conRueda = Boolean(map.attractions?.ferris);
  for (let r = 0; r < CORRIDAS_JUGADOR; r++) {
    const clase = r % 4;
    let x = u(rng, a.minX, a.maxX);
    let z = u(rng, a.minZ, a.maxZ);
    const yaw0 = u(rng, -Math.PI, Math.PI);
    const state = createPlayerKinematicState({ x, y: map.getGroundHeightAt(x, z), z, yaw: yaw0 });
    state.onGround = true;
    const ev = createStepEvents();
    /** @type {any} */
    let veh = null;
    /** @type {any} */
    let pas = null;
    const evPas = createStepEvents();
    /** @type {any[]} */
    let parados = [];
    /** @type {number[] | null} */
    let dir = null;
    if (clase === 0 || clase === 1) {
      const tipo = TIERRA[Math.floor(rng() * TIERRA.length)];
      veh = createVehicleState(tipo, x, state.y, z, yaw0);
      veh.id = `v${r}`;
      state.state = PLAYER_STATE.VEHICLE;
      state.vehicleId = veh.id;
      state.seat = 0;
      if (clase === 1) {
        pas = createPlayerKinematicState({ x, y: state.y, z, yaw: yaw0 });
        pas.state = PLAYER_STATE.VEHICLE;
        pas.vehicleId = veh.id;
        pas.seat = 1;
      }
    } else if (clase === 2) {
      // Hasta 10 intentos de quedar frente a un capó que se pueda saltar (si no, el último)
      let c = carroAlLado(map, rng, a);
      const n = 1 + Math.floor(rng() * 3);
      const lista = () => [c.veh, ...parados];
      for (let k = 1; k < n; k++) {
        const otro = carroAlLado(map, rng, a);
        otro.veh.x = c.veh.x + u(rng, -6, 6);
        otro.veh.z = c.veh.z + u(rng, -6, 6);
        parados.push(otro.veh);
      }
      const frente = (/** @type {any} */ q) =>
        findVaultableObstacle(map, q.x, map.getGroundHeightAt(q.x, q.z), q.z, datan2(q.dir[0], q.dir[1]), lista());
      for (let k = 1; k < 10 && frente(c)?.kind !== 'hood'; k++) c = carroAlLado(map, rng, a);
      for (const [k, v] of lista().entries()) {
        v.id = `c${r}_${k}`;
        if (rng() < 0.2) {
          if (rng() < 0.5) v.burnt = true;
          else v.destroyedAt = 1;
        }
      }
      // Uno de cada tres va rodando justo en el límite para saltarlo (HOOD_MAX_SPEED, 1,5 m/s)
      if (rng() < 1 / 3) {
        const s = u(rng, 1.49, 1.51);
        c.veh.vx = dsin(c.veh.heading) * s;
        c.veh.vz = dcos(c.veh.heading) * s;
      }
      parados = lista();
      x = c.x;
      z = c.z;
      state.x = x;
      state.y = map.getGroundHeightAt(x, z);
      state.z = z;
      dir = c.dir;
      state.yaw = datan2(dir[0], dir[1]);
    } else {
      const fases = ['in', 'in', 'in', 'in', 'in', 'in', 'in', 'enter', 'exit', 'exit'];
      const ride = startFerrisEnter(Math.floor(rng() * 16), rng() < 0.5 ? 0 : 1, { x, y: state.y, z }, state.y, 0, u(rng, 0, 4));
      ride.phase = conRueda ? fases[Math.floor(rng() * fases.length)] : 'in';
      ride.seated = rng() < 0.3;
      ride.lx = u(rng, -0.6, 0.6);
      ride.lz = u(rng, -0.4, 0.4);
      state.ridingAttraction = ride;
      state.vx = u(rng, -2, 2);
      state.vz = u(rng, -2, 2);
    }
    let restante = 0;
    let mx = 0;
    let mz = 0;
    let held = 0;
    let giro = 0;
    let pitch = 0;
    let yaw = state.yaw;
    /** @type {string[]} */
    const pasos = [];
    for (let i = 0; i < PASOS_JUGADOR; i++) {
      if (restante === 0) {
        restante = 5 + Math.floor(rng() * 36);
        mx = u(rng, -1.5, 1.5);
        mz = u(rng, -1.5, 1.5);
        held = 0;
        if (rng() < 0.15) held |= B.JUMP;
        if (rng() < 0.3) held |= B.SPRINT;
        if (rng() < 0.15) held |= B.CROUCH;
        if (rng() < 0.2) held |= B.COVER;
        if (rng() < 0.2) held |= B.ADS;
        giro = (rng() - 0.5) * 0.12;
        pitch = (rng() - 0.5) * 2.4;
        // Junto a los carros arranca saltando hacia el primero
        if (i === 0 && dir) held |= B.JUMP;
      }
      let buttons = held;
      if (rng() < 0.05) buttons ^= B.JUMP;
      yaw += giro;
      const moveX = i === 0 && dir ? dir[0] : rng() < 0.03 ? NaN : mx;
      const moveZ = i === 0 && dir ? dir[1] : mz;
      const input = { seq: i, buttons, moveX, moveZ, yaw, pitch, equipped: state.equipped };
      paso(state, input, SIM_DT, map, { eventsOut: ev, vehicle: veh ?? undefined, vaultVehicles: clase === 2 ? parados : undefined });
      let hojas = hojasPaso(state, ev);
      if (pas) {
        const entradaPas = { seq: i, buttons: held ^ B.JUMP, moveX: -mx, moveZ: -mz, yaw: -yaw, pitch, equipped: pas.equipped };
        paso(pas, entradaPas, SIM_DT, map, { eventsOut: evPas, vehicle: veh });
        hojas = [...hojas, ...huella(valorEstado(pas), 'p'), ...huella(valorEventos(evPas), 'q')];
        cuenta.pasajeros++;
      }
      if (veh) hojas = [...hojas, ...huella(valorVehiculo(veh), 'c')];
      restante -= 1;
      pasos.push(`jugador ${r} ${i} ${sha16(hojas)}`);
      if (traza) trazas.push(`jugador ${r} ${i}`, ...hojas);
      if (state.state === PLAYER_STATE.VEHICLE && state.seat === 0) cuenta.conducidos++;
      if (ev.vaultStarted && state.vaultMode === MOVE_MODE.VAULT_HOOD) cuenta.capos++;
      if (state.ridingAttraction?.phase === 'in') cuenta.rueda++;
    }
    lineas.push(`jugador ${r} ${sha16(pasos)}`);
  }
  return `# conducidos ${cuenta.conducidos} pasajeros ${cuenta.pasajeros} capos ${cuenta.capos} rueda ${cuenta.rueda}`;
}

/**
 * El recorrido de los vehículos en un mapa: una línea por paso y, con traza, las hojas de cada paso.
 * @param {any} map
 * @param {number} semilla
 * @param {boolean} [traza]
 * @param {{ paso?: typeof stepPlayer }} [opciones] paso: el paso del jugador (por defecto stepPlayer; las pruebas pasan
 *   el del WASM, client/js/net/wasmSim.js). No cambia las llamadas al generador ni los vectores.
 */
export function recorridoVehiculos(map, semilla, traza = false, { paso = stepPlayer } = {}) {
  const rng = createRNG(semilla);
  /** @type {string[]} */
  const lineas = [];
  /** @type {string[]} */
  const trazas = [];
  const cabecera = [conduccion(map, rng, lineas, trazas, traza), jugador(map, rng, lineas, trazas, traza, paso)];
  return { lineas, trazas, cabecera };
}
