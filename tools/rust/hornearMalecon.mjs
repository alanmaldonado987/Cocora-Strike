// tools/rust/hornearMalecon.mjs
// Hornea a Rust los datos del Gran Malecón (docs/MIGRACION_RUST.md, «Fase 1d-2a»): maleconData.data.js,
// maleconExtraColliders.data.js, maleconRailings.data.js y las constantes de shared/config.js que usa el generador →
// rust/cocora-map/datos/malecon.bin, en el formato de codificarDatos (tools/rust/huellaValle.mjs). También la huella de
// cada pieza → rust/cocora-map/tests/data/datos_malecon.txt, que la prueba de Rust compara con lo que lee del binario.
//
//   node tools/rust/hornearMalecon.mjs              escribe los dos
//   node tools/rust/hornearMalecon.mjs --comprobar  no escribe: sale con código 1 si alguno no está al día

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { codificarDatos } from './huellaValle.mjs';
import { datosMalecon, huellaDatosMalecon } from './huellaMalecon.mjs';

const BIN = fileURLToPath(new URL('../../rust/cocora-map/datos/malecon.bin', import.meta.url));
const HUELLA = fileURLToPath(new URL('../../rust/cocora-map/tests/data/datos_malecon.txt', import.meta.url));

const bin = codificarDatos(datosMalecon());
const huella = ['# huella de los datos del Gran Malecón (node tools/rust/hornearMalecon.mjs)', ...huellaDatosMalecon(), ''].join('\n');

if (process.argv.includes('--comprobar')) {
  const viejos = [];
  if (!existsSync(BIN) || !readFileSync(BIN).equals(bin)) viejos.push('rust/cocora-map/datos/malecon.bin');
  // (git en Windows puede dejar el texto en CRLF)
  if (!existsSync(HUELLA) || readFileSync(HUELLA, 'utf8').replace(/\r\n/g, '\n') !== huella) viejos.push('rust/cocora-map/tests/data/datos_malecon.txt');
  if (viejos.length) {
    console.error(`No están al día: ${viejos.join(', ')}. Corre node tools/rust/hornearMalecon.mjs`);
    process.exit(1);
  }
  console.log('Datos del Malecón al día.');
} else {
  writeFileSync(BIN, bin);
  writeFileSync(HUELLA, huella);
  console.log(`malecon.bin: ${bin.length} bytes; datos_malecon.txt: ${huella.split('\n').length - 2} piezas`);
}
