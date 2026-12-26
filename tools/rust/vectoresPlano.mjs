// tools/rust/vectoresPlano.mjs
// Vectores del campo de pruebas (shared/map/flatMap.js) para comprobar que rust/cocora-map da exactamente lo mismo, bit a
// bit (docs/MIGRACION_RUST.md, «Fase 5a»): la huella por sección del mapa, sus consultas y las de sus pisos.
//
//   node tools/rust/vectoresPlano.mjs            → rust/cocora-map/tests/data/plano.txt
//   node tools/rust/vectoresPlano.mjs --detalle  además, cada hoja en tests/data/trazas/plano.txt (fuera de git), con la que
//                                                la prueba dice la primera distinta
//
// Cada número va como los 64 bits del double en hexadecimal.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FLAT_TEST_MAP_SEED } from '../../shared/config.js';
import {
  TEST_FIELD_ZONES, TEST_FIELD_SPAWN, RANGE_ANCHOR, findTestFieldZone, floorLabel, testFieldZoneAt, vehicleBaySpot
} from '../../shared/map/flatMap.js';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { createRNG } from '../../shared/math.js';
import { VEHICLE_TYPES } from '../../shared/vehicles.js';
import { bits, consultasMapa, hashMapa, huella, huellaPorSeccion, seccionesMapa, shaLineas } from './huellaValle.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-map/tests/data/', import.meta.url));
const hexs = (...v) => v.map(bits).join(' ');

const map = generateMap(FLAT_TEST_MAP_SEED, 'cocora');
const secciones = seccionesMapa(map);
const shas = huellaPorSeccion(secciones);
const consultas = consultasMapa(map);
const lineas = [`# node ${process.version} v8 ${process.versions.v8} ${process.platform} ${process.arch}`];
for (const [k, sha] of Object.entries(shas)) lineas.push(`seccion ${k} ${sha}`);
lineas.push(`mapa ${hashMapa({ ...shas, consultas: shaLineas(consultas) })}`, ...consultas);

// Los pisos: dónde se llega con el ascensor, su letrero y cómo se buscan desde la consola
for (const [key, z] of Object.entries(TEST_FIELD_ZONES)) {
  lineas.push(`piso ${key} ${z.floor} ${hexs(z.x, z.z, z.radius, z.arrive.x, z.arrive.z, z.arrive.yaw)} ${floorLabel(key)}|${z.name}`);
}
for (const w of [...Object.keys(TEST_FIELD_ZONES), 'base', 'plaza', 'fuera', 'pb', 'hangar', 'vehiculos', '0', '3', '007', '8', '-1', 'x', 'constructor', 'pista2']) {
  lineas.push(`busca ${w} ${findTestFieldZone(w) ?? '-'}`);
}
const rng = createRNG(20261226);
for (let i = 0; i < 400; i++) {
  const [x, z] = [(rng() - 0.5) * 640, (rng() - 0.5) * 640];
  lineas.push(`zona ${hexs(x, z)} ${testFieldZoneAt(x, z) ?? '-'}`);
}
Object.keys(VEHICLE_TYPES).forEach((type, i) => {
  const s = vehicleBaySpot(i);
  lineas.push(`plaza ${i} ${hexs(s.x, s.z, s.heading)}`);
});
for (const p of [TEST_FIELD_SPAWN, RANGE_ANCHOR]) lineas.push(`punto ${hexs(p.x, p.z, p.yaw)}`);

writeFileSync(`${DATOS}plano.txt`, lineas.join('\n') + '\n');
console.log(`plano.txt: ${lineas.length} líneas`);
if (process.argv.includes('--detalle')) {
  mkdirSync(`${DATOS}trazas`, { recursive: true });
  const detalle = Object.entries(secciones).flatMap(([k, v]) => (v === undefined ? [] : huella(v, k)));
  writeFileSync(`${DATOS}trazas/plano.txt`, detalle.join('\n') + '\n');
}
