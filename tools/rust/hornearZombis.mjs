// tools/rust/hornearZombis.mjs
// Hornea a Rust los ajustes del Modo Zombie (shared/zombieMode.js): ZOMBIE_CONFIG, los muros (ZOMBIE_WALL), la
// distribución de cada mapa (ZOMBIE_LAYOUTS), las ventajas y los potenciadores. Las reglas que los usan están en
// rust/cocora-rules/src/zombis.rs, que también define los tipos de la distribución (Distribucion, Barrera, ...).
//
//   node tools/rust/hornearZombis.mjs              escribe rust/cocora-rules/src/zombis_datos.rs
//   node tools/rust/hornearZombis.mjs --comprobar  no escribe: sale con código 1 si no está al día

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ZOMBIE_CONFIG, ZOMBIE_LAYOUTS, ZOMBIE_WALL, ZOMBIE_PERKS, ZOMBIE_POWERUPS, ZOMBIE_BOSSES, ZOMBIE_BOSS_SUFFIX, ZOMBIE_BEASTS } from '../../shared/zombieMode.js';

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

const xz = (p) => `[${f(p.x, 'x')}, ${f(p.z, 'z')}]`;

/** Una distribución (ZOMBIE_LAYOUTS[mapId]) como literal de `Distribucion` (rust/cocora-rules/src/zombis.rs). */
function distribucion(l) {
  const area = l.area ? `Some([${f(l.area.minX, 'minX')}, ${f(l.area.maxX, 'maxX')}, ${f(l.area.minZ, 'minZ')}, ${f(l.area.maxZ, 'maxZ')}])` : 'None';
  const barreras = l.barriers.map((b) => {
    if (b.axis !== 'x' && b.axis !== 'z') throw new Error(`${l.mapId}: barrera ${b.id} con eje ${b.axis}`);
    return `Barrera { id: ${t(b.id)}, nombre: ${t(b.name)}, eje: Eje::${b.axis.toUpperCase()}, en: ${f(b.at, 'at')}, costo: ${f(b.cost, 'cost')} }`;
  });
  const armas = l.wallWeapons.map((w) => `ArmaDePared { id: ${t(w.id)}, arma: ${t(w.weapon)}, sitio: ${xz(w)}, costo: ${f(w.cost, 'cost')}, costo_municion: ${f(w.ammoCost, 'ammoCost')} }`);
  const ventajas = l.perkStations.map((s) => `Puesto { id: ${t(s.id)}, ventaja: ${t(s.perk)}, sitio: ${xz(s)} }`);
  return [
    `    Distribucion {`,
    `        map_id: ${t(l.mapId)},`,
    `        area: ${area},`,
    `        cerca: ${Boolean(l.fence)},`,
    `        centro: ${xz(l.home)},`,
    `        barreras: &[${barreras.join(', ')}],`,
    `        armas: &[${armas.join(', ')}],`,
    `        caja: ${xz(l.mysteryBox)},`,
    `        ventajas: &[${ventajas.join(', ')}],`,
    `        mejora: ${xz(l.upgradeStation)},`,
    `        granadas: ${xz(l.grenadeStation)},`,
    `        revivir: ${xz(l.reviveStation)},`,
    `        salidas: &[${l.startSpots.map(xz).join(', ')}],`,
    `    },`
  ].join('\n');
}

function generar() {
  const c = ZOMBIE_CONFIG;
  const distribuciones = Object.values(ZOMBIE_LAYOUTS);
  const lineas = [
    '//! Ajustes del Modo Zombie (`ZOMBIE_CONFIG` de `shared/zombieMode.js`). Generado por `tools/rust/hornearZombis.mjs`: no',
    '//! se edita a mano.',
    '',
    'use crate::zombis::{ArmaDePared, Barrera, Distribucion, Eje, Puesto};',
    '',
    ...constantes(c),
    textos('CHARACTERS', c.characters),
    textos('BOX_WEAPONS', c.boxWeapons),
    '/// `ZOMBIE_BEASTS`: cuerpos de cuatro patas: id, escala del cuerpo que recibe los tiros, y por cuánto van su rapidez, vida y golpe',
    `pub const BEASTS: [(&str, f64, f64, f64, f64); ${Object.keys(ZOMBIE_BEASTS).length}] = [${Object.entries(ZOMBIE_BEASTS).map(([id, b]) => `(${t(id)}, ${f(b.hitScale, 'hitScale')}, ${f(b.speed, 'speed')}, ${f(b.hp, 'hp')}, ${f(b.hit, 'hit')})`).join(', ')}];`,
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
    '/// `ZOMBIE_WALL`: los muros (barreras y cerca)',
    ...constantes(ZOMBIE_WALL, 'LAYOUT_'),
    '/// `ZOMBIE_LAYOUTS`: la distribución de cada mapa, en el orden de `ZOMBIE_MAP_IDS`',
    `pub const DISTRIBUCIONES: [Distribucion; ${distribuciones.length}] = [`,
    ...distribuciones.map(distribucion),
    '];',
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
