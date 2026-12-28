// tools/rust/hornearReglas.mjs
// Hornea a Rust los datos que leen las reglas de combate (rust/cocora-rules, fase 2b de docs/MIGRACION_RUST.md): armas,
// explosivos, botín y constantes de shared/config.js, y las tablas de hitbox.js, reloadPlan.js, sights.js,
// weaponVariants.js, heavyFlight.js, drones.js, teamMode.js y resurgenceMode.js.
//
//   node tools/rust/hornearReglas.mjs              escribe rust/cocora-rules/src/datos.rs
//   node tools/rust/hornearReglas.mjs --comprobar  no escribe: sale con código 1 si no está al día
//
// Una clave de WEAPONS, EXPLOSIVES, LOOT_TYPES o RELOAD_SPECS que esta herramienta no conozca la detiene: hay que decidir
// si Rust la necesita (se agrega aquí y en rust/cocora-rules/src/arma.rs) o si es solo del cliente (tipo '-').

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as config from '../../shared/config.js';
import { HITBOX_POSES } from '../../shared/hitbox.js';
import { RELOAD_SPECS, MAG_RELOAD_PHASES } from '../../shared/reloadPlan.js';
import { SIGHTS, compatibleSights } from '../../shared/sights.js';
import { SUPPRESSIBLE_WEAPONS } from '../../shared/suppressor.js';
import { WEAPON_VARIANTS } from '../../shared/weaponVariants.js';
import { ROCKET_FLIGHT, JAVELIN_LAUNCH, LOB_ELEVATION } from '../../shared/heavyFlight.js';
import { DRONE_KILL_BONUS_TEST, DRONE_TYPES, HALCON_GUN, HALCON_WEAPONS } from '../../shared/drones.js';
import { ONE_HAND_WEAPON_IDS, TWO_HAND_WEAPON_IDS } from '../../shared/weaponGroups.js';
import { MELEE_COMBO, MELEE_HANDS, MELEE_PROFILES, MELEE_THROW } from '../../shared/melee.js';
import * as equipos from '../../shared/teamMode.js';
import * as abatido from '../../shared/downed.js';
import * as resurgimiento from '../../shared/resurgenceMode.js';
import * as carrera from '../../shared/gunGameMode.js';
import * as bandera from '../../shared/ctfMode.js';
import { CHARACTER_OPTIONS, PARACHUTE_OPTIONS } from '../../shared/loadout.js';
import { REGALOS } from '../../shared/regalos.data.js';

const DESTINO = fileURLToPath(new URL('../../rust/cocora-rules/src/datos.rs', import.meta.url));

/** Número de JS → literal f64 de Rust que se lee al mismo double. @param {unknown} n @param {string} donde */
function f(n, donde) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${donde}: no es un número finito: ${n}`);
  if (Object.is(n, -0)) return '-0.0';
  const s = String(n);
  return /[.e]/.test(s) ? s : `${s}.0`;
}
/** @param {unknown} s @param {string} donde */
function t(s, donde) {
  if (typeof s !== 'string') throw new Error(`${donde}: no es un texto: ${s}`);
  return JSON.stringify(s);
}
/** @param {unknown} v @param {string} donde */
function b(v, donde) {
  if (v !== undefined && typeof v !== 'boolean') throw new Error(`${donde}: no es booleano: ${v}`);
  return String(v === true);
}
/** camelCase → snake_case @param {string} s */
const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

/**
 * Un objeto como literal de una estructura de Rust. Tipos: n número, n? número o nada, b booleano (ausente = false),
 * t texto, t? texto o nada, '-' no se hornea; o una función (valor, donde) → literal.
 * @param {string} estructura @param {Record<string, any>} campos @param {Record<string, any>} obj @param {string} donde
 */
function literal(estructura, campos, obj, donde) {
  for (const k of Object.keys(obj)) if (!Object.hasOwn(campos, k)) throw new Error(`${donde}.${k}: clave desconocida (ver la cabecera de hornearReglas.mjs)`);
  const partes = [];
  for (const [k, tipo] of Object.entries(campos)) {
    if (tipo === '-') continue;
    const v = obj[k];
    const d = `${donde}.${k}`;
    const lit =
      typeof tipo === 'function' ? tipo(v, d)
        : tipo === 'n' ? f(v, d)
          : tipo === 'n?' ? (v === undefined ? 'None' : `Some(${f(v, d)})`)
            : tipo === 'b' ? b(v, d)
              : tipo === 't' ? t(v, d)
                : v === undefined ? 'None' : `Some(${t(v, d)})`;
    partes.push(`${k === 'auto' ? 'automatica' : snake(k)}: ${lit}`);
  }
  return `${estructura} { ${partes.join(', ')} }`;
}

const CAMPOS_ARMA = {
  id: 't', slot: 'n', name: '-', magSize: 'n', fireRateMs: 'n', damage: 'n', headshotMult: 'n', reloadMs: 'n', range: 'n',
  spread: 'n', pellets: 'n', recoil: '-', adsFov: '-', moveSpeedMult: 'n', auto: 'b', armorPen: 'n?', penPower: 'n?',
  drawMs: 'n?', doorDamage: 'n?', armoredImmune: 'b', startAmmo: 'n?', muzzleVelocity: 'n?', bulletGravity: 'n?',
  zeroRange: 'n?', falloffStart: 'n?', falloffEnd: 'n?', minDamageMult: 'n?', recoilPattern: '-', burst: 'n?',
  burstIntervalMs: 'n?',
  altFire: (v, d) => (v === undefined ? 'None' : `Some(${literal('DisparoAlterno', { kind: tipoTriangulo, pellets: 'n', spreadRad: 'n', fireRateMs: 'n' }, v, d)})`),
  deploy: 't?', houseChunkDamage: 'n?', ownReserve: 'b', projectile: 't?', lockOn: 'b', minRange: 'n?', throwable: 'b'
};
/** El único disparo alterno que existe: si aparece otro, hay que portarlo. */
function tipoTriangulo(v, d) {
  if (v !== 'triangle') throw new Error(`${d}: disparo alterno desconocido: ${v}`);
  return 'TipoAlterno::Triangulo';
}
const CAMPOS_EXPLOSIVO = {
  kind: 't', fuseMs: 'n?', radius: 'n', damage: 'n', throwSpeed: 'n?', maxCarry: 'n?', bounce: 'b', stunMs: 'n?',
  durationMs: 'n?', place: 't?', remote: 'b', vehicleDamage: 'n?', placeReach: 'n?', maxPlanted: 'n?', botFuseMs: 'n?',
  dps: 'n?', impact: 'b', coneDeg: 'n?', backRadius: 'n?', backDamage: 'n?', armMs: 'n?', sensorLen: 'n?', sensorHeight: 'n?',
  speed: 'n?', gravity: 'n?', guided: 'b', apexHeight: 'n?'
};
const CAMPOS_BOT = {
  id: 't', label: '-', reactionMs: 'n', spreadMult: 'n', damageMult: 'n', fireChance: 'n', burstPauseMs: 'n', visionRange: 'n',
  grenadeCooldownMs: 'n'
};
/** Cómo se porta cada especie de `WILDLIFE_TYPES`. */
const CONDUCTAS = { predator: 'Conducta::Depredador', defensive: 'Conducta::Defensivo', timid: 'Conducta::Timido', aerial: 'Conducta::Volador' };
const CAMPOS_ESPECIE = {
  id: 't', name: 't',
  behavior: (v, d) => CONDUCTAS[v] ?? (() => { throw new Error(`${d}: conducta desconocida: ${v}`); })(),
  maxHp: 'n', radius: 'n', height: 'n', walkSpeed: 'n', runSpeed: 'n', attackRange: 'n', attackDamage: 'n', attackCooldownMs: 'n',
  alertRange: 'n?', alertPatienceMs: 'n?', chargeRange: 'n?', fleeRange: 'n?', hearRange: 'n?', noiseAggroRange: 'n?', hostileMs: 'n?',
  lootDrop: (v, d) => `&[${v.map((x) => t(x, d)).join(', ')}]`
};
const CAMPOS_BOTIN = { id: 't', label: 't', color: '-', pickupRadius: 'n', autoPickup: 'b', amount: 'n?', heal: 'n?', sight: 't?' };
const ESTILOS = { mag: 'EstiloRecarga::Cargador', revolver: 'EstiloRecarga::Revolver', shells: 'EstiloRecarga::Cartuchos' };
const CAMPOS_RECARGA = {
  style: (v, d) => ESTILOS[v] ?? (() => { throw new Error(`${d}: estilo desconocido: ${v}`); })(),
  emptyMs: 'n?', startMs: 'n?', shellMs: 'n?', endMs: 'n?', pumpMs: 'n?'
};
const ZONAS = { head: 'Zona::Cabeza', chest: 'Zona::Pecho', stomach: 'Zona::Abdomen', arm: 'Zona::Brazo', leg: 'Zona::Pierna' };

/** `[(id, Estructura { … })]`, en el orden de JS. */
function tabla(doc, nombre, estructura, campos, obj) {
  const filas = Object.entries(obj).map(([id, o]) => `    (${t(id, nombre)}, ${literal(estructura, campos, o, `${nombre}.${id}`)}),\n`);
  return `/// ${doc}\npub const ${nombre}: [(&str, ${estructura}); ${filas.length}] = [\n${filas.join('')}];\n`;
}
/** Lista de números o de textos. */
function lista(doc, nombre, arr) {
  const texto = typeof arr[0] === 'string';
  return `/// ${doc}\npub const ${nombre}: [${texto ? '&str' : 'f64'}; ${arr.length}] = [${arr.map((x, i) => (texto ? t : f)(x, `${nombre}[${i}]`)).join(', ')}];\n`;
}
const num = (doc, nombre, v) => `/// ${doc}\npub const ${nombre}: f64 = ${f(v, nombre)};\n`;
/** Un objeto de números como módulo de constantes. */
function modulo(nombre, obj) {
  const filas = Object.entries(obj).map(([k, v]) => `    pub const ${snake(k).toUpperCase()}: f64 = ${f(v, `${nombre}.${k}`)};\n`);
  return `/// \`${nombre}\`\npub mod ${nombre.toLowerCase()} {\n${filas.join('')}}\n`;
}

function armas() {
  for (const [id, w] of Object.entries(config.WEAPONS)) if (w.id !== id) throw new Error(`WEAPONS.${id}.id es ${w.id}`);
  const filas = Object.entries(config.WEAPONS).map(([id, w]) => `    ${literal('Arma', CAMPOS_ARMA, w, `WEAPONS.${id}`)},\n`);
  return `/// \`WEAPONS\`, en su orden\npub const ARMAS: [Arma; ${filas.length}] = [\n${filas.join('')}];\n`;
}
function posturas() {
  const filas = Object.entries(HITBOX_POSES).map(([pose, capsulas]) => {
    const cs = capsulas.map((c) => {
      if (!ZONAS[c[0]] || c.length !== 8) throw new Error(`HITBOX_POSES.${pose}: cápsula desconocida: ${c}`);
      return `(${ZONAS[c[0]]}, [${c.slice(1).map((x) => f(x, pose)).join(', ')}])`;
    });
    return `    (${t(pose, 'pose')}, &[${cs.join(', ')}]),\n`;
  });
  return `/// Zona y \`[x1, y1, z1, x2, y2, z2, radio]\` de cada cápsula\npub type Capsula = (Zona, [f64; 7]);\n/// \`HITBOX_POSES\`\npub const POSTURAS: [(&str, &[Capsula]); ${filas.length}] = [\n${filas.join('')}];\n`;
}
function miras() {
  const filas = Object.keys(config.WEAPONS).filter((id) => compatibleSights(id).length).map((id) => `    (${t(id, 'mira')}, &[${compatibleSights(id).map((s) => t(s, id)).join(', ')}]),\n`);
  const recogibles = Object.keys(SIGHTS).filter((id) => id !== 'iron' && !SIGHTS[id].factory);
  return (
    `/// \`compatibleSights(weaponId)\` de cada arma que admite alguna\npub const MIRAS_COMPATIBLES: [(&str, &[&str]); ${filas.length}] = [\n${filas.join('')}];\n` +
    lista('`ATTACHABLE_SIGHT_IDS`', 'MIRAS_RECOGIBLES', recogibles) +
    `/// \`SIGHTS\`: id, \`lootWeight\` y \`lootCopies\`\npub const MIRAS_BOTIN: [(&str, f64, f64); ${Object.keys(SIGHTS).length}] = [${Object.entries(SIGHTS).map(([id, s]) => `(${t(id, 'mira')}, ${f(s.lootWeight, id)}, ${f(s.lootCopies, id)})`).join(', ')}];\n` +
    `/// Modelos de regalo (\`REGALOS\` de \`regalos.data.js\`)\npub const MODELOS_REGALO: usize = ${Object.keys(REGALOS).length};\n` +
    `/// \`SIGHTS\`: id y \`tier\`\npub const MIRAS: [(&str, f64); ${Object.keys(SIGHTS).length}] = [${Object.entries(SIGHTS).map(([id, s]) => `(${t(id, 'mira')}, ${f(s.tier, id)})`).join(', ')}];\n`
  );
}
function variantes() {
  const filas = Object.entries(WEAPON_VARIANTS).map(([ranura, vs]) => `    (${t(ranura, 'variante')}, &[${vs.map((v) => t(v.id, ranura)).join(', ')}]),\n`);
  return `/// \`WEAPON_VARIANTS\`: los ids de cada ranura; el primero es el de fábrica\npub const VARIANTES: [(&str, &[&str]); ${filas.length}] = [\n${filas.join('')}];\n`;
}
/** La configuración de fábrica de un modo, como literal. */
const CAMPOS_EQUIPOS = {
  preset: 't', teamSize: 'n', planeDrop: 'b', roundsToWin: 'n', roundTimeSec: 'n', friendlyFire: 'b', revive: 'b', reviveSec: 'n',
  reviveHp: 'n', weapons: 't', loot: 'b', startHp: 'n', fillBots: 'b', botDifficulty: 't', zone: 't', stormDelaySec: 'n',
  stormCloseSec: 'n', stormFinalRadius: 'n', wildlife: 'b'
};
const CAMPOS_CARRERA = { players: 'n', durationSec: 'n', fillBots: 'b', botDifficulty: 't', mapId: 't' };
const CAMPOS_BANDERA = { teamSize: 'n', durationSec: 'n', capturesToWin: 'n', returnSec: 'n', weapons: 't', fillBots: 'b', botDifficulty: 't', mapId: 't' };
const CAMPOS_RESURGIMIENTO = { teamSize: 'n', durationSec: 'n', weapons: 't', fillBots: 'b', botDifficulty: 't', mapId: 't' };

/** Los números de un dron de `DRONE_TYPES`; el nombre va aparte y el choque del Atlas, como un explosivo más. */
const numeros = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => typeof v === 'number'));
function drones() {
  const { atlas, halcon } = DRONE_TYPES;
  // La torreta va aparte: no suelta proyectiles, dispara balas
  const { gun, ...lanzables } = HALCON_WEAPONS;
  if (Object.values(lanzables).some((w) => w.gun)) throw new Error('HALCON_WEAPONS: hay otra torreta y Rust solo porta una');
  const armas = Object.entries(lanzables).map(([id, w]) => {
    if (w.parts.length !== w.count) throw new Error(`HALCON_WEAPONS.${id}: ${w.count} armas y ${w.parts.length} piezas`);
    return `    ArmaHalcon { id: ${t(id, 'halcon')}, projectile: ${t(w.projectile, id)}, cooldown_ms: ${f(w.cooldownMs, id)}, parts: &[${w.parts.map((p) => t(p, id)).join(', ')}] },\n`;
  });
  return (
    `/// \`DRONE_KILL_BONUS_TEST\`: cada baja da el Halcón\npub const DRONE_KILL_BONUS_TEST: bool = ${b(DRONE_KILL_BONUS_TEST, 'bono')};\n` +
    `/// \`DRONE_TYPES\`: los nombres, en su orden\npub const NOMBRES_DRON: [&str; 2] = [${t(atlas.name, 'atlas')}, ${t(halcon.name, 'halcon')}];\n` +
    modulo('ATLAS', numeros(atlas)) +
    `/// \`DRONE_TYPES.atlas.crashBlast\`, con el tipo que le pone \`crashDrone\`\npub const ESTALLIDO_ATLAS: Explosivo = ${literal('Explosivo', CAMPOS_EXPLOSIVO, { kind: 'frag', ...atlas.crashBlast }, 'crashBlast')};\n` +
    modulo('HALCON', numeros(halcon)) +
    `/// \`HALCON_WEAPONS\` sin la torreta, en su orden\npub const ARMAS_HALCON: [ArmaHalcon; ${armas.length}] = [\n${armas.join('')}];\n` +
    `/// \`HALCON_WEAPONS.gun.count\`: balas de la torreta\npub const BALAS_TORRETA: f64 = ${f(gun.count, 'gun.count')};\n` +
    `/// \`HALCON_GUN\`: solo lo que cambia frente a las demás balas; \`throughBounds\` lo lleva la bala\npub const TORRETA_HALCON: Arma = ${torreta()};\n`
  );
}

/** `HALCON_GUN` como un arma del mapa: lo que no trae queda en nada (la munición la lleva el dron). */
function torreta() {
  const { throughBounds, ...gun } = HALCON_GUN;
  if (throughBounds !== true) throw new Error('HALCON_GUN.throughBounds: Rust supone que atraviesa los límites');
  return literal('Arma', CAMPOS_ARMA, { slot: 0, magSize: 0, reloadMs: 0, pellets: 1, moveSpeedMult: 1, ...gun }, 'HALCON_GUN');
}

/** `MELEE_PROFILES`, `MELEE_COMBO` y `MELEE_THROW` (`melee.js`). */
function melee() {
  const perfil = (k) => {
    const { steps, kind, ...p } = MELEE_PROFILES[k];
    if (kind !== k || steps.length !== MELEE_COMBO.steps) throw new Error(`MELEE_PROFILES.${k}: ${steps.length} golpes`);
    return `Perfil { kind: ${t(kind, k)}, ${Object.entries(p).map(([c, v]) => `${snake(c)}: ${f(v, `${k}.${c}`)}`).join(', ')}, steps: [${steps.map((s, i) => literal('Paso', { mult: 'n', recoverMs: 'n' }, s, `${k}[${i}]`)).join(', ')}] }`;
  };
  return (
    `/// \`MELEE_HANDS\`: el valor de \`weaponSkins.fists\` cuando se va a puños\npub const MELEE_HANDS: &str = ${t(MELEE_HANDS, 'MELEE_HANDS')};\n` +
    `/// \`MELEE_COMBO.steps\`\npub const PASOS_CADENA: usize = ${MELEE_COMBO.steps};\n` +
    num('`MELEE_COMBO.windowMs`', 'VENTANA_CADENA_MS', MELEE_COMBO.windowMs) +
    ['blade', 'hands'].map((k) => `/// \`MELEE_PROFILES.${k}\`\npub const PERFIL_${k === 'blade' ? 'HOJA' : 'PUNOS'}: Perfil = ${perfil(k)};\n`).join('') +
    modulo('MELEE_THROW', MELEE_THROW)
  );
}

function generar() {
  if (Object.keys(LOB_ELEVATION).length) throw new Error('LOB_ELEVATION ya no está vacía: falta portar lobElevationDeg');
  const E = equipos;
  const R = resurgimiento;
  const partes = [
    `//! Datos de las reglas de combate horneados desde \`shared/\`: \`config.js\`, \`hitbox.js\`, \`reloadPlan.js\`, \`sights.js\`,
//! \`suppressor.js\`, \`weaponVariants.js\`, \`weaponGroups.js\`, \`heavyFlight.js\`, \`drones.js\`, \`teamMode.js\` y
//! \`resurgenceMode.js\`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con \`node tools/rust/hornearReglas.mjs\` (el CI lo comprueba con
//! \`--comprobar\`).

use crate::bandera::ConfigBandera;
use crate::arma::{Arma, Botin, DisparoAlterno, EstiloRecarga, Explosivo, RecargaArma, TipoAlterno, Zona};
use crate::bots::NivelBot;
use crate::carrera::ConfigCarrera;
use crate::dron::ArmaHalcon;
use crate::equipos::ConfigEquipos;
use crate::melee::{Paso, Perfil};
use crate::fauna::{Conducta, Especie};
use crate::resurgimiento::ConfigResurgimiento;
use crate::vuelo::PerfilCohete;

`,
    armas(),
    tabla('`EXPLOSIVES`, en su orden', 'EXPLOSIVOS', 'Explosivo', CAMPOS_EXPLOSIVO, config.EXPLOSIVES),
    tabla('`LOOT_TYPES`, en su orden', 'TIPOS_BOTIN', 'Botin', CAMPOS_BOTIN, config.LOOT_TYPES),
    lista('`WEAPON_SLOTS`', 'RANURAS_ARMAS', config.WEAPON_SLOTS),
    lista('`ONE_HAND_WEAPON_IDS` (`weaponGroups.js`)', 'ARMAS_UNA_MANO', ONE_HAND_WEAPON_IDS),
    lista('`TWO_HAND_WEAPON_IDS` (`weaponGroups.js`)', 'ARMAS_DOS_MANOS', TWO_HAND_WEAPON_IDS),
    lista('`SUPPRESSIBLE_WEAPONS` (`suppressor.js`)', 'ARMAS_CON_ROSCA', SUPPRESSIBLE_WEAPONS),
    num('`EXPLOSIVE_GRAVITY`', 'EXPLOSIVE_GRAVITY', config.EXPLOSIVE_GRAVITY),
    num('`BALLISTICS_CONFIG.gravityScale`', 'GRAVITY_SCALE', config.BALLISTICS_CONFIG.gravityScale),
    modulo('BLAST_ENV_CONFIG', config.BLAST_ENV_CONFIG),
    modulo('FALL_DAMAGE_CONFIG', config.FALL_DAMAGE_CONFIG),
    num('`HEAL_CONFIG.durationMs`', 'HEAL_DURATION_MS', config.HEAL_CONFIG.durationMs),
    `/// \`HEAL_CONFIG.durationByItem\`\npub const HEAL_DURATION_BY_ITEM: [(&str, f64); ${Object.keys(config.HEAL_CONFIG.durationByItem).length}] = [${Object.entries(config.HEAL_CONFIG.durationByItem).map(([k, v]) => `(${t(k, k)}, ${f(v, k)})`).join(', ')}];\n`,
    `/// \`ARMING_CONFIG\`: metros hasta que se arma la espoleta\npub const ARMING_M: [(&str, f64); ${Object.keys(config.ARMING_CONFIG).length}] = [${Object.entries(config.ARMING_CONFIG).map(([k, v]) => `(${t(k, k)}, ${f(v.armM, k)})`).join(', ')}];\n`,
    posturas(),
    tabla('`RELOAD_SPECS` (`reloadPlan.js`)', 'RECARGAS', 'RecargaArma', CAMPOS_RECARGA, RELOAD_SPECS),
    `/// \`MAG_RELOAD_PHASES\`: \`magIn\` de la recarga táctica, en vacío y la de siempre\npub const MAG_IN_TACTICAL: f64 = ${f(MAG_RELOAD_PHASES.tactical.magIn, 'tactical')};\npub const MAG_IN_EMPTY: f64 = ${f(MAG_RELOAD_PHASES.empty.magIn, 'empty')};\npub const MAG_IN_LEGACY: f64 = ${f(MAG_RELOAD_PHASES.legacy.magIn, 'legacy')};\n`,
    miras(),
    variantes(),
    `/// \`ROCKET_FLIGHT\` (\`heavyFlight.js\`)\npub const VUELO_COHETES: [(&str, PerfilCohete); ${Object.keys(ROCKET_FLIGHT).length}] = [${Object.entries(ROCKET_FLIGHT).map(([k, v]) => `(${t(k, k)}, ${literal('PerfilCohete', { ejectSpeed: 'n', igniteS: 'n', accel: 'n', maxSpeed: 'n' }, v, k)})`).join(', ')}];\n`,
    modulo('JAVELIN_LAUNCH', JAVELIN_LAUNCH),
    drones(),
    melee(),
    tabla('`WILDLIFE_TYPES`, en su orden', 'ESPECIES', 'Especie', CAMPOS_ESPECIE, config.WILDLIFE_TYPES),
    lista('`BOT_DIFFICULTIES`: sus ids', 'DIFICULTADES_BOT', Object.keys(config.BOT_DIFFICULTIES)),
    tabla('`BOT_DIFFICULTIES`, en su orden', 'NIVELES_BOT', 'NivelBot', CAMPOS_BOT, config.BOT_DIFFICULTIES),
    modulo('BOT_AI_CONFIG', config.BOT_AI_CONFIG),
    `/// \`TEAM_PRESETS\`: id y \`teamSize\` (\`None\` en la personalizada)\npub const TEAM_PRESETS: [(&str, Option<f64>); ${Object.keys(E.TEAM_PRESETS).length}] = [${Object.entries(E.TEAM_PRESETS).map(([k, v]) => `(${t(k, k)}, ${v.teamSize === null ? 'None' : `Some(${f(v.teamSize, k)})`})`).join(', ')}];\n`,
    num('`TEAM_SIZE_MAX`', 'TEAM_SIZE_MAX', E.TEAM_SIZE_MAX),
    ...['ROUNDS_TO_WIN_OPTIONS', 'ROUND_TIME_OPTIONS', 'REVIVE_SEC_OPTIONS', 'REVIVE_HP_OPTIONS', 'START_HP_OPTIONS', 'STORM_DELAY_OPTIONS', 'STORM_CLOSE_OPTIONS', 'STORM_FINAL_RADIUS_OPTIONS', 'TEAM_WEAPON_MODES'].map((k) => lista(`\`${k}\``, k, E[k])),
    num('`TEAM_STORM_CLOSED_DPS`', 'TEAM_STORM_CLOSED_DPS', E.TEAM_STORM_CLOSED_DPS),
    num('`TEAM_ZONE_DPS`', 'TEAM_ZONE_DPS', E.TEAM_ZONE_DPS),
    num('`DOWNED_BLEEDOUT_SEC` (`downed.js`)', 'DOWNED_BLEEDOUT_SEC', abatido.DOWNED_BLEEDOUT_SEC),
    num('`DOWNED_HP` (`downed.js`)', 'DOWNED_HP', abatido.DOWNED_HP),
    num('`DOWNED_GRACE_MS` (`downed.js`)', 'DOWNED_GRACE_MS', abatido.DOWNED_GRACE_MS),
    `/// \`ZONE_SIZES\`: id, \`baseDistance\`, \`radius\` y \`fullMap\`\npub const ZONE_SIZES: [(&str, f64, f64, bool); ${Object.keys(E.ZONE_SIZES).length}] = [${Object.entries(E.ZONE_SIZES).map(([k, v]) => `(${t(k, k)}, ${f(v.baseDistance, k)}, ${f(v.radius, k)}, ${v.fullMap === true})`).join(', ')}];\n`,
    `/// \`DEFAULT_TEAM_CONFIG\`\npub const EQUIPOS_DE_FABRICA: ConfigEquipos = ${literal('ConfigEquipos', CAMPOS_EQUIPOS, E.DEFAULT_TEAM_CONFIG, 'DEFAULT_TEAM_CONFIG')};\n`,
    ...['RESURGENCE_TEAM_SIZES', 'RESURGENCE_DURATIONS', 'RESURGENCE_MAP_IDS', 'RESURGENCE_WEAPON_MODES'].map((k) => lista(`\`${k}\``, k, R[k])),
    ...[['STORM_PHASES', 'del Valle'], ['STORM_PHASES_LONG', 'del Gran Malecón']].map(([k, de]) => `/// \`${k}\`: \`[waitSec, shrinkSec, targetRadius, dps]\` de cada fase ${de}\npub const ${k}: [[f64; 4]; ${config[k].length}] = [${config[k].map((p, i) => `[${['waitSec', 'shrinkSec', 'targetRadius', 'dps'].map((c) => f(p[c], `${k}[${i}].${c}`)).join(', ')}]`).join(', ')}];\n`),
    num('`STORM_CLOSED_DPS`', 'STORM_CLOSED_DPS', config.STORM_CLOSED_DPS),
    num('`RESPAWN_DELAY_MS`', 'RESPAWN_DELAY_MS', R.RESPAWN_DELAY_MS),
    `/// \`DEFAULT_RESURGENCE_CONFIG\`\npub const RESURGIMIENTO_DE_FABRICA: ConfigResurgimiento = ${literal('ConfigResurgimiento', CAMPOS_RESURGIMIENTO, R.DEFAULT_RESURGENCE_CONFIG, 'DEFAULT_RESURGENCE_CONFIG')};\n`,
    ...['GUN_GAME_WEAPON_IDS', 'GUN_GAME_PLAYER_COUNTS', 'GUN_GAME_DURATIONS', 'GUN_GAME_MAP_IDS'].map((k) => lista(`\`${k}\``, k, carrera[k])),
    `/// \`DEFAULT_GUN_GAME_CONFIG\`\npub const CARRERA_DE_FABRICA: ConfigCarrera = ${literal('ConfigCarrera', CAMPOS_CARRERA, carrera.DEFAULT_GUN_GAME_CONFIG, 'DEFAULT_GUN_GAME_CONFIG')};\n`,
    ...['CTF_DURATIONS', 'CTF_CAPTURES_TO_WIN', 'CTF_RETURN_OPTIONS', 'CTF_MAP_IDS'].map((k) => lista(`\`${k}\` (\`ctfMode.js\`)`, k, bandera[k])),
    ...['CTF_PICKUP_RADIUS', 'CTF_CAPTURE_RADIUS', 'CTF_REACH_HEIGHT'].map((k) => num(`\`${k}\` (\`ctfMode.js\`)`, k, bandera[k])),
    `/// \`DEFAULT_CTF_CONFIG\`\npub const BANDERA_DE_FABRICA: ConfigBandera = ${literal('ConfigBandera', CAMPOS_BANDERA, bandera.DEFAULT_CTF_CONFIG, 'DEFAULT_CTF_CONFIG')};\n`,
    lista('`TRANSPORT_AIRCRAFT_TYPES`', 'AVIONES', config.TRANSPORT_AIRCRAFT_TYPES),
    lista('`CHARACTER_OPTIONS`: sus ids', 'PERSONAJES', CHARACTER_OPTIONS.map((o) => o.id)),
    lista('Los personajes que se reparten entre los bots (`randomCharacter`)', 'PERSONAJES_DE_BOTS', CHARACTER_OPTIONS.filter((o) => o.id !== 'auto' && o.bots !== false).map((o) => o.id)),
    lista('`PARACHUTE_OPTIONS`: sus ids, con `auto` primero', 'PARACAIDAS', PARACHUTE_OPTIONS.map((o) => o.id))
  ];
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
    console.error(`${DESTINO} no está al día: corre node tools/rust/hornearReglas.mjs`);
    process.exit(1);
  }
  console.log('datos.rs de cocora-rules al día');
} else {
  writeFileSync(DESTINO, salida);
  console.log(`escrito ${DESTINO}`);
}
