// tools/rust/hornearEscenarios.mjs
// Hornea a Rust los datos de los escenarios del modo Resurgimiento (docs/MIGRACION_RUST.md, «Fase 1d-1»): las cajas
// de los modelos del Pueblo atómico (puebloAtomico.data.js) y de los contenedores del Carguero (carguero.data.js), y el
// barco (barco.data.js) → rust/cocora-map/src/escenarios/datos.rs. También la huella de cada constante →
// rust/cocora-map/tests/data/datos_escenarios.txt, que la prueba de Rust compara con lo que lee de datos.rs.
//
//   node tools/rust/hornearEscenarios.mjs              escribe los dos
//   node tools/rust/hornearEscenarios.mjs --comprobar  no escribe: sale con código 1 si alguno no está al día
//
// Cada número se escribe con su representación más corta de JavaScript, que Rust lee al mismo double.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PUEBLO_ATOMICO_MODELS } from '../../shared/map/scenarios/puebloAtomico.data.js';
import { CARGUERO_MODELS, CONTAINER_FLOOR_Y } from '../../shared/map/scenarios/carguero.data.js';
import {
  SHIP_BOXES,
  SHIP_CYLINDERS,
  SHIP_DECK,
  SHIP_DOORS,
  SHIP_FUNNEL,
  SHIP_HATCHES,
  SHIP_PROFILE,
  SHIP_STAIRS,
  SHIP_WINDOWS
} from '../../shared/map/scenarios/barco.data.js';
import { CASTILLO_RINGS } from '../../shared/map/scenarios/castillo.data.js';
import { huella, shaLineas } from './huellaValle.mjs';
import { datosEscenarios } from './huellaEscenarios.mjs';

const DESTINO = fileURLToPath(new URL('../../rust/cocora-map/src/escenarios/datos.rs', import.meta.url));
const DESTINO_HUELLA = fileURLToPath(new URL('../../rust/cocora-map/tests/data/datos_escenarios.txt', import.meta.url));

/** Número de JS → literal f64 de Rust que se lee al mismo double. @param {number} n */
function f(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`valor no finito: ${n}`);
  if (Object.is(n, -0)) return '-0.0';
  const s = String(n);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/** @param {number[]} v */
const fila = (v) => `[${v.map(f).join(', ')}]`;

/** @param {string} nombre @param {string} tipo @param {string[]} elementos */
const arreglo = (nombre, tipo, elementos) =>
  `pub static ${nombre}: [${tipo}; ${elementos.length}] = [\n${elementos.map((e) => `    ${e},\n`).join('')}];\n`;

/** @param {number[]} c @param {number} n */
const exactas = (c, n) => {
  if (c.length !== n) throw new Error(`se esperaban ${n} valores: ${JSON.stringify(c)}`);
  return c;
};

function generar() {
  const pueblo = Object.entries(PUEBLO_ATOMICO_MODELS).map(
    ([k, m]) =>
      `Modelo { nombre: ${JSON.stringify(k)}, dims: ${fila(exactas(m.dims, 3))}, cajas: &[${m.boxes.map((b) => fila(exactas(b, 6))).join(', ')}] }`
  );
  const carguero = Object.entries(CARGUERO_MODELS).map(
    ([k, m]) =>
      `ModeloContenedor { nombre: ${JSON.stringify(k)}, dims: ${fila(exactas(m.dims, 3))}, cajas: &[${m.boxes
        .map((b) => `(${fila(exactas(b.slice(0, 6), 6))}, ${JSON.stringify(b[6])})`)
        .join(', ')}] }`
  );
  const puertas = SHIP_DOORS.map(
    ([x, y, z, eje, dir, width, height, tipo]) =>
      `PuertaDato { x: ${f(x)}, y: ${f(y)}, z: ${f(z)}, eje: ${JSON.stringify(eje)}, dir: ${f(dir)}, width: ${f(width)}, height: ${f(height)}, tipo: ${JSON.stringify(tipo)} }`
  );
  const cajas = SHIP_BOXES.map((b) => {
    if (b.length !== 7 || !Number.isInteger(b[6])) throw new Error(`caja del barco rara: ${JSON.stringify(b)}`);
    return `(${fila(b.slice(0, 6))}, ${b[6]})`;
  });
  return [
    `//! Datos de los escenarios del modo Resurgimiento horneados desde \`shared/map/scenarios/\`: los modelos del Pueblo
//! atómico (\`puebloAtomico.data.js\`), los contenedores del Carguero (\`carguero.data.js\`) y el barco
//! (\`barco.data.js\`). Las cajas van como \`[x0, y0, z0, x1, y1, z1]\`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con \`node tools/rust/hornearEscenarios.mjs\` (el CI lo comprueba
//! con \`--comprobar\`).

// Son medidas de los modelos: alguna se parece a una constante (6,283 a τ) sin serlo
#![allow(clippy::approx_constant)]

/// Un modelo del Pueblo atómico: medidas y cajas de choque, con la base en y = 0 y centrado.
pub struct Modelo {
    pub nombre: &'static str,
    pub dims: [f64; 3],
    pub cajas: &'static [[f64; 6]],
}

/// Un contenedor del Carguero: medidas y cajas de choque con su parte (\`cuerpo\`, \`piso\`, \`hoja\`…).
pub struct ModeloContenedor {
    pub nombre: &'static str,
    pub dims: [f64; 3],
    pub cajas: &'static [([f64; 6], &'static str)],
}

/// Una puerta del barco (\`SHIP_DOORS\`): bisagra, eje, sentido de la hoja, ancho, alto y tipo.
pub struct PuertaDato {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub eje: &'static str,
    pub dir: f64,
    pub width: f64,
    pub height: f64,
    pub tipo: &'static str,
}

`,
    arreglo('PUEBLO_MODELOS', 'Modelo', pueblo),
    arreglo('CARGUERO_MODELOS', 'ModeloContenedor', carguero),
    `/// \`CONTAINER_FLOOR_Y\`: alto del piso de madera de un contenedor abierto.
pub const CONTAINER_FLOOR_Y: f64 = ${f(CONTAINER_FLOOR_Y)};
/// \`SHIP_DECK\`: alto de la cubierta sobre el mar.
pub const SHIP_DECK: f64 = ${f(SHIP_DECK)};
/// \`SHIP_FUNNEL\`: chimenea [x, y, z].
pub const SHIP_FUNNEL: [f64; 3] = ${fila(exactas(SHIP_FUNNEL, 3))};
/// \`SHIP_PROFILE\`: [z, medio ancho] de la cubierta.
`,
    arreglo('SHIP_PROFILE', '[f64; 2]', SHIP_PROFILE.map((p) => fila(exactas(p, 2)))),
    '/// `SHIP_HATCHES`: huecos de las escotillas [x0, z0, x1, z1].\n',
    arreglo('SHIP_HATCHES', '[f64; 4]', SHIP_HATCHES.map((p) => fila(exactas(p, 4)))),
    '/// `SHIP_STAIRS`: escaleras [x, z, y del primer peldaño, x, z, y del último, medio ancho].\n',
    arreglo('SHIP_STAIRS', '[f64; 7]', SHIP_STAIRS.map((p) => fila(exactas(p, 7)))),
    '/// `SHIP_DOORS`\n',
    arreglo('SHIP_DOORS', 'PuertaDato', puertas),
    '/// `SHIP_WINDOWS`: [x0, y0, z0, x1, y1, z1].\n',
    arreglo('SHIP_WINDOWS', '[f64; 6]', SHIP_WINDOWS.map((p) => fila(exactas(p, 6)))),
    '/// `SHIP_CYLINDERS`: [x, z, radio, y0, y1].\n',
    arreglo('SHIP_CYLINDERS', '[f64; 5]', SHIP_CYLINDERS.map((p) => fila(exactas(p, 5)))),
    '/// `SHIP_BOXES`: caja y clase (0 piso, 1 muro, 2 baranda, 3 mueble).\n',
    arreglo('SHIP_BOXES', '([f64; 6], u8)', cajas),
    ...Object.entries(CASTILLO_RINGS).map(
      ([k, r]) => `/// \`CASTILLO_RINGS.${k}\`: [x, n].\n${arreglo(`CASTILLO_${k.toUpperCase()}`, '[f64; 2]', r.map((p) => fila(exactas(p, 2))))}`
    )
  ].join('');
}

/** `<constante> <sha de su huella>`, una por línea. */
function huellaDeDatos() {
  const d = datosEscenarios();
  return [
    '# huella de los datos horneados en escenarios/datos.rs (node tools/rust/hornearEscenarios.mjs)',
    ...Object.entries(d).map(([k, v]) => `${k} ${shaLineas(huella(v, k))}`),
    ''
  ].join('\n');
}

const salidas = [
  [DESTINO, generar()],
  [DESTINO_HUELLA, huellaDeDatos()]
];
if (process.argv.includes('--comprobar')) {
  let ok = true;
  for (const [ruta, texto] of salidas) {
    let actual = '';
    try {
      actual = readFileSync(ruta, 'utf8');
    } catch {
      // sin archivo: está desactualizado
    }
    // Con core.autocrlf, Git deja el archivo en CRLF en Windows: se compara el texto, no el fin de línea
    if (actual.replace(/\r\n/g, '\n') !== texto) {
      console.error(`${ruta} no está al día: corre node tools/rust/hornearEscenarios.mjs`);
      ok = false;
    }
  }
  if (!ok) process.exit(1);
  console.log('escenarios/datos.rs y datos_escenarios.txt al día');
} else {
  for (const [ruta, texto] of salidas) writeFileSync(ruta, texto);
  console.log(`escrito ${DESTINO} y ${DESTINO_HUELLA}`);
}
