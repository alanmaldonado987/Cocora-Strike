// tools/rust/vectoresEscenarios.mjs
// Vectores de los escenarios del modo Resurgimiento para comprobar que rust/cocora-map da exactamente lo mismo que
// shared/, bit a bit (docs/MIGRACION_RUST.md, «Fase 1d-1»).
//
//   node tools/rust/vectoresEscenarios.mjs            generateMap(seed, id) del Pueblo atómico y del Carguero en 5
//                                                     semillas: huella por sección, SHA de las consultas
//                                                     (consultasEscenario) y hash del mapa entero →
//                                                     tests/data/escenario_<id>_<semilla>.txt (en 202699, además cada
//                                                     línea de las consultas)
//   node tools/rust/vectoresEscenarios.mjs --detalle  además todas las líneas de la huella de cada sección en
//                                                     tests/data/trazas/escenario_<id>_<semilla>.txt (fuera de git), para
//                                                     que la prueba diga la primera hoja distinta
//
// Cada número va como los 64 bits del double en hexadecimal; los booleanos, como 0 o 1.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { hashMapa, huella, huellaPorSeccion, shaLineas } from './huellaValle.mjs';
import { consultasEscenario, ESCENARIOS, seccionesEscenario } from './huellaEscenarios.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-map/tests/data/', import.meta.url));
const ENCABEZADO = `# node ${process.version} v8 ${process.versions.v8} ${process.platform} ${process.arch}`;
const SEMILLAS = [0, 7, 12345, 202699, 4294967295];
const detalle = process.argv.includes('--detalle');

if (detalle) mkdirSync(DATOS + 'trazas', { recursive: true });
for (const id of ESCENARIOS) {
  for (const seed of SEMILLAS) {
    const map = generateMap(seed, id);
    if (map.mapId !== id) throw new Error(`generateMap(${seed}, ${id}) dio ${map.mapId}`);
    const secciones = seccionesEscenario(map);
    const shas = huellaPorSeccion(secciones);
    const consultas = consultasEscenario(map);
    const todas = { ...shas, consultas: shaLineas(consultas) };
    const lineas = Object.keys(shas)
      .sort()
      .map((k) => `seccion ${k} ${shas[k]}`);
    lineas.push(`consultas ${consultas.length} ${todas.consultas}`, `mapa ${hashMapa(todas)}`);
    if (seed === 202699) lineas.push(...consultas);
    const nombre = `escenario_${id}_${seed}.txt`;
    writeFileSync(DATOS + nombre, [ENCABEZADO, ...lineas, ''].join('\n'));
    console.log(`${nombre}: ${lineas.length} líneas`);
    if (detalle) {
      const hojas = Object.keys(secciones)
        .sort()
        .flatMap((k) => huella(secciones[k], k));
      writeFileSync(DATOS + 'trazas/' + nombre, hojas.join('\n') + '\n');
    }
  }
}
