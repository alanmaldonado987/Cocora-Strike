// tools/rust/hornearSim.mjs
// Hornea a Rust las constantes que lee el movimiento del jugador (shared/physics/playerController.js, collision.js,
// vault.js y cover.js): medidas del jugador, botones, modos y estados, y los objetos de configuración de
// shared/config.js, más las de shared/shield.js, shared/downed.js, shared/weaponGroups.js, shared/map/eraStructures.js
// y shared/physics/cover.js (fase 1e-1); y de los vehículos y la Luna del Río, VEHICLE_TYPES, SEATED_FEET_BELOW_SEAT
// (shared/vehicles.js) y FERRIS_RIDE (shared/map/ferrisRide.js) (fase 1e-2). Ver docs/MIGRACION_RUST.md.
//
//   node tools/rust/hornearSim.mjs              escribe rust/cocora-sim/src/config_datos.rs
//   node tools/rust/hornearSim.mjs --comprobar  no escribe: sale con código 1 si no está al día
//
// Cada número se escribe con su representación más corta de JavaScript, que Rust lee al mismo double.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as config from '../../shared/config.js';
import { SHIELD_FRONT_SPEED } from '../../shared/shield.js';
import { DOWNED_CRAWL_SPEED } from '../../shared/downed.js';
import { ONE_HAND_WEAPON_IDS } from '../../shared/weaponGroups.js';
import { CLIMBABLE_ERA_KEYS } from '../../shared/map/eraStructures.js';
import { COVER_CONFIG, COVER_MODE, COVER_PEEK, COVER_IN } from '../../shared/physics/cover.js';
import {
  VAULT_KIND,
  VAULT_LOW_MAX,
  VAULT_CLIMB_MAX,
  SILL_CLIMB_MAX,
  VAULT_DURATION,
  CONTAINER_CLIMB_MAX
} from '../../shared/physics/vault.js';
import { VEHICLE_TYPES, VEHICLE_SPAWNS, ROTOR_BYTE, SEATED_FEET_BELOW_SEAT, SEATED_EYE_HEIGHT, SEATED_HEIGHT, SEAT_FIRE_ARC } from '../../shared/vehicles.js';
import { FERRIS_RIDE } from '../../shared/map/ferrisRide.js';

const DESTINO = fileURLToPath(new URL('../../rust/cocora-sim/src/config_datos.rs', import.meta.url));

/** Número de JS → literal f64 de Rust que se lee al mismo double. @param {number} n */
function f(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`valor no finito: ${n}`);
  if (Object.is(n, -0)) return '-0.0';
  const s = String(n);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/** camelCase → SCREAMING_SNAKE_CASE @param {string} s */
const constante = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
/** SCREAMING o camel → snake @param {string} s */
const modulo = (s) => constante(s).toLowerCase();
/** @param {string} s */
const texto = (s) => JSON.stringify(s);

/**
 * Un objeto de configuración como módulo de constantes: números, textos, booleanos y arreglos de números. Los objetos
 * anidados no se hornean (el movimiento no los lee).
 * Con `entero`, los números son máscaras de bits (`u32`).
 * @param {string} nombre @param {Record<string, any>} obj @param {boolean} [entero]
 */
function moduloDe(nombre, obj, entero = false) {
  const lineas = [`/// \`${nombre}\`\npub mod ${modulo(nombre)} {\n`];
  for (const [k, v] of Object.entries(obj)) {
    const c = constante(k);
    if (typeof v === 'number' && entero) lineas.push(`    pub const ${c}: u32 = ${v >>> 0};\n`);
    else if (typeof v === 'number') lineas.push(`    pub const ${c}: f64 = ${f(v)};\n`);
    else if (typeof v === 'string') lineas.push(`    pub const ${c}: &str = ${texto(v)};\n`);
    else if (typeof v === 'boolean') lineas.push(`    pub const ${c}: bool = ${v};\n`);
    else if (Array.isArray(v) && v.every((x) => typeof x === 'number')) {
      lineas.push(`    pub const ${c}: [f64; ${v.length}] = [${v.map(f).join(', ')}];\n`);
    }
  }
  lineas.push('}\n');
  return lineas.join('');
}

/** Número obligatorio de un tipo de vehículo. @param {string} id @param {string} k @param {any} v */
function num(id, k, v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`VEHICLE_TYPES.${id}.${k} no es un número: ${v}`);
  return f(v);
}

/** Lista de objetos con campos numéricos → `&[Estructura { … }]`. */
function lista(id, k, arr, estructura, campos) {
  if (!Array.isArray(arr)) throw new Error(`VEHICLE_TYPES.${id}.${k} no es un arreglo`);
  return `&[${arr.map((o) => `${estructura} { ${campos.map((c) => `${c}: ${num(id, `${k}.${c}`, o[c])}`).join(', ')} }`).join(', ')}]`;
}

/** `[a, b]` de una caja de la carrocería. */
const par = (id, k, v) => `[${num(id, k, v[0])}, ${num(id, k, v[1])}]`;

/** Un asiento con lo que lee la sala: quién conduce, quién dispara y con qué cabeceo, y por dónde se baja. */
function asiento(id, s) {
  const opcional = (k) => (s[k] === undefined ? 'None' : `Some(${num(id, `seats.${k}`, s[k])})`);
  return `Asiento { ${['x', 'y', 'z'].map((k) => `${k}: ${num(id, `seats.${k}`, s[k])}`).join(', ')}, driver: ${Boolean(s.driver)}, can_shoot: ${Boolean(s.canShoot)}, exit_side: ${num(id, 'seats.exitSide', s.exitSide)}, cabin: ${Boolean(s.cabin)}, pitch_min: ${opcional('pitchMin')}, pitch_max: ${opcional('pitchMax')} }`;
}

/** Campos simples de VEHICLE_TYPES que leen vehicleController.js y vault.js (`width`, el recorrido), en snake_case. */
const CAMPOS_TIPO = Object.freeze([
  'length', 'width', 'height', 'wheelBase', 'maxSpeed', 'maxReverse', 'accel', 'brake', 'steerMax', 'steerAtSpeed', 'grip',
  'handbrakeGrip', 'maxSlope', 'wadeDepth', 'mass', 'bulletMult', 'explosiveMult'
]);
/** Campos de `flight` (helicopterController.js). */
const CAMPOS_VUELO = Object.freeze([
  'maxSpeed', 'maxBack', 'boostMult', 'accel', 'climb', 'descend', 'ceiling', 'spoolSec', 'yawRate', 'maxTilt', 'maxRoll',
  'fallSpeed', 'rotorRadius', 'rotorY'
]);

/** VEHICLE_TYPES como arreglo de `TipoVehiculo` (`cocora-sim/src/vehiculo.rs`), en su orden. */
function tiposVehiculo() {
  const tipos = Object.entries(VEHICLE_TYPES).map(([id, t]) => {
    const c = [`id: ${texto(id)}`, `name: ${texto(t.name)}`];
    for (const k of CAMPOS_TIPO) c.push(`${modulo(k)}: ${num(id, k, t[k])}`);
    c.push(`max_hp: ${t.maxHp === null ? 'None' : `Some(${num(id, 'maxHp', t.maxHp)})`}`);
    c.push(`seats: &[${t.seats.map((s) => asiento(id, s)).join(', ')}]`);
    c.push(`body_circles: ${lista(id, 'bodyCircles', t.bodyCircles, 'Circulo', ['z', 'r'])}`);
    c.push(`wheels: ${lista(id, 'wheels', t.wheels, 'RuedaTipo', ['x', 'z', 'r'])}`);
    c.push(
      `tail_circles: ${t.tailCircles === undefined ? 'None' : `Some(${lista(id, 'tailCircles', t.tailCircles, 'Circulo', ['z', 'r'])})`}`
    );
    const hull = t.hull ?? [];
    c.push(
      `hull: &[${hull.map((b) => `Caja { x: ${par(id, 'hull.x', b.x)}, y: ${par(id, 'hull.y', b.y)}, z: ${par(id, 'hull.z', b.z)}, glass: ${Boolean(b.glass)}, to_rider: ${Boolean(b.toRider)} }`).join(', ')}]`
    );
    const b = t.boost;
    c.push(
      `boost: ${b === null || b === undefined ? 'None' : `Some(Turbo { mult: ${num(id, 'boost.mult', b.mult)}, sec: ${num(id, 'boost.sec', b.sec)}, cooldown_sec: ${num(id, 'boost.cooldownSec', b.cooldownSec)} })`}`
    );
    const v = t.flight;
    c.push(
      `flight: ${v === undefined ? 'None' : `Some(Vuelo { ${CAMPOS_VUELO.map((k) => `${modulo(k)}: ${num(id, `flight.${k}`, v[k])}`).join(', ')} })`}`
    );
    return `    TipoVehiculo {\n        ${c.join(',\n        ')},\n    },\n`;
  });
  return `/// \`VEHICLE_TYPES\` (\`vehicles.js\`): lo que leen la física de los vehículos, los asientos y saltar carros, en su
/// orden\npub const TIPOS_VEHICULO: [TipoVehiculo; ${tipos.length}] = [\n${tipos.join('')}];\n`;
}

function generar() {
  const c = config;
  const partes = [
    `//! Constantes del movimiento del jugador horneadas desde \`shared/\`: \`config.js\`, \`shield.js\`, \`downed.js\`,
//! \`weaponGroups.js\`, \`map/eraStructures.js\` y \`physics/cover.js\`; y las de los vehículos y la Luna del Río:
//! \`vehicles.js\` y \`map/ferrisRide.js\`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con \`node tools/rust/hornearSim.mjs\` (el CI lo comprueba con
//! \`--comprobar\`).

// Son datos de shared/ tal cual: un 3.14 es una medida (la distancia entre ejes de un carro), no π
#![allow(clippy::approx_constant)]

use crate::vehiculo::{Asiento, Caja, Circulo, RuedaTipo, TipoVehiculo, Turbo, Vuelo};

`
  ];
  for (const k of [
    'FLAT_TEST_MAP_SEED',
    'SIM_DT',
    'PLAYER_RADIUS',
    'PLAYER_HEIGHT',
    'PLAYER_CROUCH_HEIGHT',
    'PLAYER_PRONE_HEIGHT',
    'PLAYER_SLIDE_HEIGHT',
    'PLAYER_EYE_HEIGHT',
    'PLAYER_CROUCH_EYE_HEIGHT',
    'PLAYER_PRONE_EYE_HEIGHT',
    'PLAYER_SLIDE_EYE_HEIGHT',
    'WATER_LEVEL',
    'WORLD_HALF'
  ]) {
    partes.push(`/// \`${k}\`\npub const ${k}: f64 = ${f(c[k])};\n`);
  }
  partes.push(`/// \`SHIELD_FRONT_SPEED\` (\`shield.js\`)\npub const SHIELD_FRONT_SPEED: f64 = ${f(SHIELD_FRONT_SPEED)};\n`);
  partes.push(`/// \`DOWNED_CRAWL_SPEED\` (\`downed.js\`)\npub const DOWNED_CRAWL_SPEED: f64 = ${f(DOWNED_CRAWL_SPEED)};\n`);
  partes.push(
    `/// \`ONE_HAND_WEAPON_IDS\` (\`weaponGroups.js\`)\npub const ONE_HAND_WEAPON_IDS: [&str; ${ONE_HAND_WEAPON_IDS.length}] = [${ONE_HAND_WEAPON_IDS.map(texto).join(', ')}];\n`
  );
  const trepables = [...CLIMBABLE_ERA_KEYS];
  partes.push(
    `/// \`CLIMBABLE_ERA_KEYS\` (\`map/eraStructures.js\`), en su orden\npub const CLIMBABLE_ERA_KEYS: [&str; ${trepables.length}] = [${trepables.map(texto).join(', ')}];\n`
  );
  const armas = Object.entries(c.WEAPONS);
  partes.push(
    `/// \`WEAPONS\`: id, \`deploy\` y \`moveSpeedMult\` (\`None\` si no lo declara), en su orden\npub const ARMAS: [(&str, bool, Option<f64>); ${armas.length}] = [\n${armas
      .map(
        ([id, w]) =>
          `    (${texto(id)}, ${Boolean(w.deploy)}, ${typeof w.moveSpeedMult === 'number' ? `Some(${f(w.moveSpeedMult)})` : 'None'}),\n`
      )
      .join('')}];\n`
  );
  partes.push(moduloDe('PLAYER_INPUT_BUTTONS', c.PLAYER_INPUT_BUTTONS, true));
  partes.push(moduloDe('MOVE_MODE', c.MOVE_MODE));
  partes.push(moduloDe('PLAYER_STATE', c.PLAYER_STATE));
  for (const k of [
    'MOVEMENT_CONFIG',
    'SWIM_CONFIG',
    'SLIDE_CONFIG',
    'SLIDE_FEEL_CONFIG',
    'PARACHUTE_CONFIG',
    'HEAL_CONFIG',
    'DEPLOY_CONFIG'
  ]) {
    partes.push(moduloDe(k, c[k]));
  }
  partes.push(moduloDe('COVER_CONFIG', COVER_CONFIG));
  partes.push(moduloDe('COVER_MODE', COVER_MODE));
  partes.push(moduloDe('COVER_PEEK', COVER_PEEK));
  partes.push(moduloDe('COVER_IN', COVER_IN, true));
  partes.push(moduloDe('VAULT_KIND', VAULT_KIND));
  partes.push(moduloDe('VAULT_DURATION', VAULT_DURATION));
  partes.push(
    `/// \`VAULT_LOW_MAX\`, \`VAULT_CLIMB_MAX\` y \`CONTAINER_CLIMB_MAX\` (\`physics/vault.js\`)\npub const VAULT_LOW_MAX: f64 = ${f(VAULT_LOW_MAX)};\npub const VAULT_CLIMB_MAX: f64 = ${f(VAULT_CLIMB_MAX)};\npub const SILL_CLIMB_MAX: f64 = ${f(SILL_CLIMB_MAX)};\npub const CONTAINER_CLIMB_MAX: f64 = ${f(CONTAINER_CLIMB_MAX)};\n`
  );
  partes.push(`/// \`SEATED_FEET_BELOW_SEAT\` (\`vehicles.js\`)\npub const SEATED_FEET_BELOW_SEAT: f64 = ${f(SEATED_FEET_BELOW_SEAT)};\n`);
  partes.push(`/// \`SEATED_EYE_HEIGHT\` (\`vehicles.js\`)\npub const SEATED_EYE_HEIGHT: f64 = ${f(SEATED_EYE_HEIGHT)};\n`);
  partes.push(`/// \`SEATED_HEIGHT\` (\`vehicles.js\`)\npub const SEATED_HEIGHT: f64 = ${f(SEATED_HEIGHT)};\n`);
  partes.push(moduloDe('SEAT_FIRE_ARC', SEAT_FIRE_ARC));
  partes.push(moduloDe('FERRIS_RIDE', FERRIS_RIDE));
  partes.push(tiposVehiculo());
  partes.push(`/// \`ROTOR_BYTE\` (\`vehicles.js\`)\npub const ROTOR_BYTE: f64 = ${f(ROTOR_BYTE)};\n`);
  partes.push(
    `/// \`VEHICLE_SPAWNS\` (\`vehicles.js\`): tipo, \`x\`, \`z\` y rumbo\npub const APARICIONES_VALLE: [(&str, f64, f64, f64); ${VEHICLE_SPAWNS.length}] = [\n${VEHICLE_SPAWNS.map((s) => `    (${texto(s.type)}, ${f(s.x)}, ${f(s.z)}, ${f(s.heading)}),\n`).join('')}];\n`
  );
  return partes.join('');
}

const salida = generar();
if (process.argv.includes('--comprobar')) {
  let actual = '';
  try {
    actual = readFileSync(DESTINO, 'utf8');
  } catch {
    // sin archivo: está desactualizado
  }
  // Con core.autocrlf, Git deja el archivo en CRLF en Windows: se compara el texto, no el fin de línea
  if (actual.replace(/\r\n/g, '\n') !== salida) {
    console.error(`${DESTINO} no está al día: corre node tools/rust/hornearSim.mjs`);
    process.exit(1);
  }
  console.log('config_datos.rs al día');
} else {
  writeFileSync(DESTINO, salida);
  console.log(`escrito ${DESTINO}`);
}
