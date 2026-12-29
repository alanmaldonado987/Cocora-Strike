// tools/rust/hornearZombis.mjs
// Hornea a Rust los ajustes del Modo Zombie (shared/zombieMode.js): ZOMBIE_CONFIG, su distribución (ZOMBIE_LAYOUT), las
// ventajas y los potenciadores. Las reglas que los usan están en rust/cocora-rules/src/zombis.rs.
//
//   node tools/rust/hornearZombis.mjs              escribe rust/cocora-rules/src/zombis_datos.rs
//   node tools/rust/hornearZombis.mjs --comprobar  no escribe: sale con código 1 si no está al día

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ZOMBIE_CONFIG, ZOMBIE_PERKS, ZOMBIE_POWERUPS, ZOMBIE_BOSSES, ZOMBIE_BOSS_SUFFIX } from '../../shared/zombieMode.js';

const DESTINO = fileURLToPath(new URL('../../rust/cocora-rules/src/zombis_datos.rs', import.meta.url));

const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
/** Un número como literal f64 de Rust. */
function f(n, donde) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${donde}: no es un número finito`);
  return Number.isInteger(n) ? `${n}.0` : String(n);
}
const t = (s) => JSON.stringify(String(s));

/** Las claves numéricas, de texto o booleanas de un objeto, como constantes. */
function constantes(obj, prefijo = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const nombre = prefijo + snake(k);
    if (typeof v === 'number') out.push(`pub const ${nombre}: f64 = ${f(v, nombre)};`);
    else if (typeof v === 'string') out.push(`pub const ${nombre}: &str = ${t(v)};`);
    else if (typeof v === 'boolean') out.push(`pub const ${nombre}: bool = ${v};`);
  }
  return out;
}
const textos = (nombre, arr) => `pub const ${nombre}: [&str; ${arr.length}] = [${arr.map(t).join(', ')}];`;
const numeros = (nombre, arr) => `pub const ${nombre}: [f64; ${arr.length}] = [${arr.map((n) => f(n, nombre)).join(', ')}];`;

function generar() {
  const c = ZOMBIE_CONFIG;
  const l = c.layout;
  const xz = (p) => `[${f(p.x, 'x')}, ${f(p.z, 'z')}]`;
  const lineas = [
    '//! Ajustes del Modo Zombie (`ZOMBIE_CONFIG` de `shared/zombieMode.js`). Generado por `tools/rust/hornearZombis.mjs`: no',
    '//! se edita a mano.',
    '',
    ...constantes(c),
    textos('CHARACTERS', c.characters),
    textos('BOX_WEAPONS', c.boxWeapons),
    '',
    '/// `points`',
    ...constantes(c.points, 'POINTS_'),
    '/// `perPlayer`',
    ...constantes(c.perPlayer, 'PER_PLAYER_'),
    '/// `limbs`',
    ...constantes(c.limbs, 'LIMBS_'),
    '/// `pack`',
    ...constantes(c.pack, 'PACK_'),
    '/// `boss`',
    ...constantes(c.boss, 'BOSS_'),
    `pub const BOSS_SUFFIX: &str = ${t(ZOMBIE_BOSS_SUFFIX)};`,
    '/// `ZOMBIE_BOSSES`: nombre, cuerpo, habilidad, vida, velocidad y golpe de la ronda 1, y su tamaño',
    `pub const BOSSES: [(&str, &str, &str, f64, f64, f64, f64); ${ZOMBIE_BOSSES.length}] = [${ZOMBIE_BOSSES.map((b) => `(${t(b.name)}, ${t(b.character)}, ${t(b.ability)}, ${f(b.hp, 'hp')}, ${f(b.speed, 'speed')}, ${f(b.hit, 'hit')}, ${f(b.scale, 'scale')})`).join(', ')}];`,
    '/// `costs`',
    ...constantes(c.costs, 'COSTS_'),
    '',
    '/// `layout`',
    ...constantes(l, 'LAYOUT_'),
    '/// `layout.barriers`: id, x y costo',
    `pub const BARRIERS: [(&str, f64, f64); ${l.barriers.length}] = [${l.barriers.map((b) => `(${t(b.id)}, ${f(b.x, 'x')}, ${f(b.cost, 'cost')})`).join(', ')}];`,
    '/// `layout.wallWeapons`: id, arma, [x, z], costo y costo de su munición',
    `pub const WALL_WEAPONS: [(&str, &str, [f64; 2], f64, f64); ${l.wallWeapons.length}] = [${l.wallWeapons.map((w) => `(${t(w.id)}, ${t(w.weapon)}, ${xz(w)}, ${f(w.cost, 'cost')}, ${f(w.ammoCost, 'ammoCost')})`).join(', ')}];`,
    `pub const MYSTERY_BOX: [f64; 2] = ${xz(l.mysteryBox)};`,
    `pub const UPGRADE_STATION: [f64; 2] = ${xz(l.upgradeStation)};`,
    `pub const GRENADE_STATION: [f64; 2] = ${xz(l.grenadeStation)};`,
    `pub const REVIVE_STATION: [f64; 2] = ${xz(l.reviveStation)};`,
    '/// `layout.perkStations`: id, ventaja y [x, z]',
    `pub const PERK_STATIONS: [(&str, &str, [f64; 2]); ${l.perkStations.length}] = [${l.perkStations.map((s) => `(${t(s.id)}, ${t(s.perk)}, ${xz(s)})`).join(', ')}];`,
    `pub const START_SPOTS: [[f64; 2]; ${l.startSpots.length}] = [${l.startSpots.map(xz).join(', ')}];`,
    numeros('SPAWN_Z', l.spawnZ),
    numeros('SPAWN_X', l.spawnX),
    '',
    '/// `ZOMBIE_PERKS`',
    ...Object.entries(ZOMBIE_PERKS).flatMap(([id, p]) => constantes(p, `PERK_${snake(id)}_`).filter((s) => !s.includes(': &str'))),
    '/// `ZOMBIE_POWERUPS`: sus ids, en orden',
    textos('POWERUPS', Object.keys(ZOMBIE_POWERUPS)),
    ...Object.entries(ZOMBIE_POWERUPS).flatMap(([id, p]) => constantes(p, `POWERUP_${snake(id)}_`).filter((s) => !s.includes(': &str')))
  ];
  return `${lineas.join('\n')}\n`;
}

const salida = generar();
if (process.argv.includes('--comprobar')) {
  let actual = '';
  try {
    actual = readFileSync(DESTINO, 'utf8');
  } catch {
    // sin archivo: está desactualizado
  }
  if (actual.replace(/\r\n/g, '\n') !== salida) {
    console.error(`${DESTINO} no está al día: corre node tools/rust/hornearZombis.mjs`);
    process.exit(1);
  }
  console.log('zombis_datos.rs de cocora-rules al día');
} else {
  writeFileSync(DESTINO, salida);
  console.log(`escrito ${DESTINO}`);
}
