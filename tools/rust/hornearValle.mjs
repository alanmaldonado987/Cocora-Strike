// tools/rust/hornearValle.mjs
// Hornea a Rust los datos que lee el terreno del Valle del Cocora (shared/map/terrain.js y el cauce de shared/math.js):
// constantes de shared/config.js, POIs, montañas, terrazas y cruces de shared/map/pois.data.js, y los angostamientos
// del río de shared/map/bridges.js (que salen de los puentes horneados en puentes3d.data.js), y las formas de las rocas
// y los troncos de shared/map/rockShape.js y natureColliders.js (props del Valle). Además, los datos grandes
// de las estructuras (proxy de colisión, casas, puentes y eventos) en binario: rust/cocora-map/datos/estructuras.bin
// (formato en tools/rust/huellaValle.mjs, codificarDatos).
//
//   node tools/rust/hornearValle.mjs              escribe valle_datos.rs y estructuras.bin
//   node tools/rust/hornearValle.mjs --comprobar  no escribe: sale con código 1 si alguno no está al día
//
// Cada número se escribe con su representación más corta de JavaScript, que Rust lee al mismo double.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CELL_SIZE,
  GRID_SIZE,
  WORLD_HALF,
  WORLD_SIZE,
  WATER_LEVEL,
  RIVER_CENTER_DEPTH,
  RIVER_FORD_DEPTH,
  LAGOON_CONFIG,
  SURFACE,
  BLOCK
} from '../../shared/config.js';
import { BOULDER_HULL, COBBLE_HULL, ROCK_DRAW_Y_OFFSET } from '../../shared/map/rockShape.js';
import { FALLEN_LOG, NATURE_TRUNKS } from '../../shared/map/natureColliders.js';
import {
  POIS,
  MOUNTAIN_PEAKS,
  COFFEE_TERRACE_ZONES,
  BRIDGE_Z_COORDS,
  FORD_Z_COORDS
} from '../../shared/map/pois.data.js';
import { RIVER_PINCHES } from '../../shared/map/bridges.js';
import { codificarDatos, DATOS_ESTRUCTURAS } from './huellaValle.mjs';

const DESTINO = fileURLToPath(new URL('../../rust/cocora-map/src/valle_datos.rs', import.meta.url));
const DESTINO_BIN = fileURLToPath(new URL('../../rust/cocora-map/datos/estructuras.bin', import.meta.url));

/** Número de JS → literal f64 de Rust que se lee al mismo double. @param {number} n */
function f(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`valor no finito: ${n}`);
  if (Object.is(n, -0)) return '-0.0';
  const s = String(n);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/** camelCase → SCREAMING_SNAKE_CASE @param {string} s */
const constante = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();

/** @param {string} nombre @param {string} tipo @param {string[]} elementos */
const arreglo = (nombre, tipo, elementos) =>
  `pub const ${nombre}: [${tipo}; ${elementos.length}] = [\n${elementos.map((e) => `    ${e},\n`).join('')}];\n`;

function generar() {
  const l = LAGOON_CONFIG;
  const partes = [
    `//! Datos del Valle del Cocora horneados desde \`shared/\`: \`config.js\`, \`map/pois.data.js\`, \`map/bridges.js\`,
//! \`map/rockShape.js\` y \`map/natureColliders.js\`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con \`node tools/rust/hornearValle.mjs\` (el CI lo comprueba con
//! \`--comprobar\`).

/// \`CELL_SIZE\`: metros por celda.
pub const CELL_SIZE: f64 = ${f(CELL_SIZE)};
/// \`GRID_SIZE\`: celdas por lado.
pub const GRID_SIZE: f64 = ${f(GRID_SIZE)};
/// \`WORLD_HALF\`: media anchura del Valle (m).
pub const WORLD_HALF: f64 = ${f(WORLD_HALF)};
/// \`WORLD_SIZE\`: anchura del Valle (m).
pub const WORLD_SIZE: f64 = ${f(WORLD_SIZE)};
/// \`WATER_LEVEL\`: cota del agua del río y la laguna (m).
pub const WATER_LEVEL: f64 = ${f(WATER_LEVEL)};
/// \`RIVER_CENTER_DEPTH\`: profundidad en el centro del cauce (m).
pub const RIVER_CENTER_DEPTH: f64 = ${f(RIVER_CENTER_DEPTH)};
/// \`RIVER_FORD_DEPTH\`: profundidad en los vados (m).
pub const RIVER_FORD_DEPTH: f64 = ${f(RIVER_FORD_DEPTH)};

/// \`LAGOON_CONFIG\`: la desembocadura y laguna del sur.
#[derive(Clone, Copy, Debug)]
pub struct Laguna {
    pub mouth_start_z: f64,
    pub center_z: f64,
    pub end_z: f64,
    pub radius_x: f64,
    pub radius_z: f64,
    pub max_depth: f64,
}

pub const LAGUNA: Laguna = Laguna {
    mouth_start_z: ${f(l.mouthStartZ)},
    center_z: ${f(l.centerZ)},
    end_z: ${f(l.endZ)},
    radius_x: ${f(l.radiusX)},
    radius_z: ${f(l.radiusZ)},
    max_depth: ${f(l.maxDepth)},
};

/// \`BLOCK.AIR\` y \`BLOCK.WATER\`: lo que devuelve \`getBlock\` en el Valle.
pub const BLOCK_AIR: u8 = ${BLOCK.AIR};
pub const BLOCK_WATER: u8 = ${BLOCK.WATER};

/// Códigos de \`SURFACE\` (\`surfaceGrid\`).
pub mod superficie {
${Object.entries(SURFACE)
  .map(([k, v]) => `    pub const ${k}: u8 = ${v};\n`)
  .join('')}}

/// Punto de interés de \`POIS\` (m).
#[derive(Clone, Copy, Debug)]
pub struct Poi {
    pub name: &'static str,
    pub x: f64,
    pub z: f64,
    pub radius: f64,
}

const fn poi(name: &'static str, x: f64, z: f64, radius: f64) -> Poi {
    Poi { name, x, z, radius }
}

/// Montaña de \`MOUNTAIN_PEAKS\` (m).
#[derive(Clone, Copy, Debug)]
pub struct Pico {
    pub name: &'static str,
    pub x: f64,
    pub z: f64,
    pub radius: f64,
    pub add_height: f64,
}

const fn pico(name: &'static str, x: f64, z: f64, radius: f64, add_height: f64) -> Pico {
    Pico {
        name,
        x,
        z,
        radius,
        add_height,
    }
}

/// Zona de terrazas cafeteras de \`COFFEE_TERRACE_ZONES\` (m).
#[derive(Clone, Copy, Debug)]
pub struct Terraza {
    pub x: f64,
    pub z: f64,
    pub r: f64,
}

const fn terraza(x: f64, z: f64, r: f64) -> Terraza {
    Terraza { x, z, r }
}

/// Tramo donde el río se angosta bajo un puente (\`RIVER_PINCHES\`).
#[derive(Clone, Copy, Debug)]
pub struct Angostamiento {
    pub z: f64,
    pub half_width: f64,
    pub reach: f64,
}

const fn angostamiento(z: f64, half_width: f64, reach: f64) -> Angostamiento {
    Angostamiento {
        z,
        half_width,
        reach,
    }
}

/// Tronco de una especie con escala 1 (\`NATURE_TRUNKS\`): centro en el modelo antes de girarlo y radio (m).
#[derive(Clone, Copy, Debug)]
pub struct Tronco {
    pub x: f64,
    pub z: f64,
    pub r: f64,
}

/// Tronco caído con escala 1 (\`FALLEN_LOG\`): eje de a a b, medio grosor y alto (m).
#[derive(Clone, Copy, Debug)]
pub struct TroncoCaido {
    pub ax: f64,
    pub az: f64,
    pub bx: f64,
    pub bz: f64,
    pub half: f64,
    pub top: f64,
}
`
  ];
  partes.push('\n');
  for (const [k, p] of Object.entries(POIS)) {
    partes.push(`/// ${p.name}\npub const ${constante(k)}: Poi = poi(${JSON.stringify(p.name)}, ${f(p.x)}, ${f(p.z)}, ${f(p.radius)});\n`);
  }
  partes.push('\n');
  partes.push(
    arreglo(
      'MOUNTAIN_PEAKS',
      'Pico',
      MOUNTAIN_PEAKS.map((p) => `pico(${JSON.stringify(p.name)}, ${f(p.x)}, ${f(p.z)}, ${f(p.radius)}, ${f(p.addHeight)})`)
    )
  );
  partes.push(
    arreglo(
      'COFFEE_TERRACE_ZONES',
      'Terraza',
      COFFEE_TERRACE_ZONES.map((z) => `terraza(${f(z.x)}, ${f(z.z)}, ${f(z.r)})`)
    )
  );
  partes.push(`pub const BRIDGE_Z_COORDS: [f64; ${BRIDGE_Z_COORDS.length}] = [${BRIDGE_Z_COORDS.map(f).join(', ')}];\n`);
  partes.push(`pub const FORD_Z_COORDS: [f64; ${FORD_Z_COORDS.length}] = [${FORD_Z_COORDS.map(f).join(', ')}];\n`);
  partes.push(
    arreglo(
      'RIVER_PINCHES',
      'Angostamiento',
      RIVER_PINCHES.map((p) => `angostamiento(${f(p.z)}, ${f(p.halfWidth)}, ${f(p.reach)})`)
    )
  );
  const punto = (/** @type {number[]} */ p) => `[${p.map(f).join(', ')}]`;
  partes.push('\n/// `COBBLE_HULL`: contorno del canto rodado con escala 1 (m).\n');
  partes.push(arreglo('COBBLE_HULL', '[f64; 3]', COBBLE_HULL.map(punto)));
  partes.push('/// `BOULDER_HULL`: contorno del peñasco con escala 1 (m).\n');
  partes.push(arreglo('BOULDER_HULL', '[f64; 3]', BOULDER_HULL.map(punto)));
  partes.push(`/// \`ROCK_DRAW_Y_OFFSET\`: desplazamiento vertical con el que se dibujan las rocas (m).\npub const ROCK_DRAW_Y_OFFSET: f64 = ${f(ROCK_DRAW_Y_OFFSET)};\n\n`);
  partes.push('/// `NATURE_TRUNKS`, en el orden de JS.\n');
  partes.push(
    arreglo(
      'NATURE_TRUNKS',
      "(&str, Tronco)",
      Object.entries(NATURE_TRUNKS).map(([k, t]) => `(${JSON.stringify(k)}, Tronco { x: ${f(t.x)}, z: ${f(t.z)}, r: ${f(t.r)} })`)
    )
  );
  const L = FALLEN_LOG;
  partes.push(
    `
/// \`FALLEN_LOG\`: tronco caído con escala 1.
pub const FALLEN_LOG: TroncoCaido = TroncoCaido { ax: ${f(L.ax)}, az: ${f(L.az)}, bx: ${f(L.bx)}, bz: ${f(L.bz)}, half: ${f(L.half)}, top: ${f(L.top)} };\n`
  );
  return partes.join('');
}

const texto = generar();
const binario = codificarDatos(DATOS_ESTRUCTURAS);
if (process.argv.includes('--comprobar')) {
  let actual = '';
  try {
    actual = readFileSync(DESTINO, 'utf8');
  } catch {
    // sin archivo: está desactualizado
  }
  let ok = true;
  // Con core.autocrlf, Git deja el archivo en CRLF en Windows: se compara el texto, no el fin de línea
  if (actual.replace(/\r\n/g, '\n') !== texto) {
    console.error(`${DESTINO} no está al día: corre node tools/rust/hornearValle.mjs`);
    ok = false;
  }
  let bin = Buffer.alloc(0);
  try {
    bin = readFileSync(DESTINO_BIN);
  } catch {
    // sin archivo: está desactualizado
  }
  if (!bin.equals(binario)) {
    console.error(`${DESTINO_BIN} no está al día: corre node tools/rust/hornearValle.mjs`);
    ok = false;
  }
  if (!ok) process.exit(1);
  console.log('valle_datos.rs y estructuras.bin al día');
} else {
  writeFileSync(DESTINO, texto);
  mkdirSync(dirname(DESTINO_BIN), { recursive: true });
  writeFileSync(DESTINO_BIN, binario);
  console.log(`escrito ${DESTINO} y ${DESTINO_BIN} (${binario.length} bytes)`);
}
