// tools/rust/hornearSim.mjs
// Hornea a Rust las constantes que lee el movimiento del jugador (shared/physics/playerController.js, collision.js,
// vault.js y cover.js): medidas del jugador, botones, modos y estados, y los objetos de configuración de
// shared/config.js, más las de shared/shield.js, shared/downed.js, shared/weaponGroups.js, shared/map/eraStructures.js
// y shared/physics/cover.js. Fase 1e-1 de la migración (docs/MIGRACION_RUST.md).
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
  VAULT_DURATION,
  CONTAINER_CLIMB_MAX
} from '../../shared/physics/vault.js';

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

function generar() {
  const c = config;
  const partes = [
    `//! Constantes del movimiento del jugador horneadas desde \`shared/\`: \`config.js\`, \`shield.js\`, \`downed.js\`,
//! \`weaponGroups.js\`, \`map/eraStructures.js\` y \`physics/cover.js\`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con \`node tools/rust/hornearSim.mjs\` (el CI lo comprueba con
//! \`--comprobar\`).

`
  ];
  for (const k of [
    'SIM_DT',
    'PLAYER_RADIUS',
    'PLAYER_HEIGHT',
    'PLAYER_CROUCH_HEIGHT',
    'PLAYER_PRONE_HEIGHT',
    'PLAYER_SLIDE_HEIGHT',
    'PLAYER_EYE_HEIGHT',
    'PLAYER_CROUCH_EYE_HEIGHT',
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
    `/// \`VAULT_LOW_MAX\`, \`VAULT_CLIMB_MAX\` y \`CONTAINER_CLIMB_MAX\` (\`physics/vault.js\`)\npub const VAULT_LOW_MAX: f64 = ${f(VAULT_LOW_MAX)};\npub const VAULT_CLIMB_MAX: f64 = ${f(VAULT_CLIMB_MAX)};\npub const CONTAINER_CLIMB_MAX: f64 = ${f(CONTAINER_CLIMB_MAX)};\n`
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
