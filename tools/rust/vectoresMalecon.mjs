// tools/rust/vectoresMalecon.mjs
// Vectores del Gran Malecón para comprobar que rust/cocora-map da exactamente lo mismo que shared/, bit a bit
// (docs/MIGRACION_RUST.md, «Fase 1d-2a»).
//
//   node tools/rust/vectoresMalecon.mjs            generateMaleconMap(seed, id) del Central, el Norte y el Sur en 5 semillas:
//                                                  huella por sección, SHA de las consultas (consultasSector) y hash del
//                                                  mapa entero → tests/data/malecon_<central|norte|sur>_<semilla>.txt (en
//                                                  202699, además cada línea de las consultas); y la geometría común
//                                                  (perfiles, árboles, muro de la orilla, rueda y carrusel) →
//                                                  tests/data/malecon_geometria.txt
//                                                  Zona Sur sin colisionadores (fase 1d-2b-1): secciones de
//                                                  SECCIONES_SUELO_SUR y consultasSueloSur →
//                                                  tests/data/malecon_sur_suelo_<semilla>.txt; y su trazado →
//                                                  tests/data/malecon_sur_geometria.txt (tools/rust/geometriaSur.mjs)
//                                                  Piezas de colisión del Sur (fase 1d-2b-2) →
//                                                  tests/data/malecon_sur_piezas.txt (tools/rust/piezasSur.mjs)
//                                                  Piezas del mapa unido (fase 1d-2c-1) →
//                                                  tests/data/malecon_unido_geometria.txt (tools/rust/geometriaUnido.mjs)
//                                                  Mapa unido (fase 1d-2c-2): generateMap(seed, 'malecon_rio'), con
//                                                  seccionesUnido y consultasUnido → tests/data/malecon_rio_<semilla>.txt
//   node tools/rust/vectoresMalecon.mjs --detalle  además todas las líneas de la huella de cada sección en
//                                                  tests/data/trazas/malecon_<sector>_<semilla>.txt (fuera de git), para
//                                                  que la prueba diga la primera hoja distinta
//
// Cada número va como los 64 bits del double en hexadecimal; los booleanos, como 0 o 1.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRNG } from '../../shared/math.js';
import { generateMaleconMap } from '../../shared/map/maleconMap.js';
import { generateMap } from '../../shared/map/mapRegistry.js';
import { MALECON_DATA } from '../../shared/map/maleconData.data.js';
import {
  groveTreeRadius,
  sampleRoadProfileCz,
  southPromenadeBands,
  staggeredTreeFlat,
  waterCurrentSpeed
} from '../../shared/map/maleconSouthLayout.js';
import { riverWallCz, riverWallPosts } from '../../shared/map/maleconRiverWall.js';
import { FERRIS_LIFT, ferrisPlatformStrips, getFerrisCabinPose } from '../../shared/map/ferrisRide.js';
import { carouselDeckStrips } from '../../shared/map/maleconMovingColliders.js';
import { bits, hashMapa, huella, huellaPorSeccion, shaLineas } from './huellaValle.mjs';
import {
  consultasSector,
  consultasSueloSur,
  consultasUnido,
  SECTORES,
  seccionesSector,
  seccionesSueloSur,
  seccionesUnido
} from './huellaMalecon.mjs';
import { casosGeometriaSur } from './geometriaSur.mjs';
import { casosPiezasSur } from './piezasSur.mjs';
import { casosGeometriaUnido } from './geometriaUnido.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-map/tests/data/', import.meta.url));
const ENCABEZADO = `# node ${process.version} v8 ${process.versions.v8} ${process.platform} ${process.arch}`;
const SEMILLAS = [0, 7, 12345, 202699, 4294967295];
const detalle = process.argv.includes('--detalle');

/** `n sha` de una lista de números o de filas (la misma huella que arma Rust con `Valor`). @param {any[]} v */
const lista = (v) => `${v.length} ${shaLineas(huella(v, 'v'))}`;

/** Casos de la geometría común del corredor, del muro y de las atracciones. */
function geometria() {
  const rng = createRNG(20261227);
  const u = (a, b) => a + (b - a) * rng();
  const S = MALECON_DATA.sectors;
  /** @type {string[]} */
  const out = [];
  for (const s of ['central', 'north', 'south']) {
    for (const [nombre, perfil] of [['road', S[s].roadProfile], ['edge', S[s].riverEdgeProfile]]) {
      const cxs = [perfil[0][0], perfil[perfil.length - 1][0], perfil[1][0]];
      while (cxs.length < 50) cxs.push(u(-700, 700));
      for (const cx of cxs) out.push(`perfil ${s}.${nombre} ${bits(cx)} = ${bits(sampleRoadProfileCz(perfil, cx))}`);
    }
  }
  for (let i = 0; i < 10; i++) {
    const cx = u(-700, 700);
    out.push(`perfil vacio ${bits(cx)} = ${bits(sampleRoadProfileCz([], cx))}`);
  }
  for (const s of ['central', 'north', 'south']) {
    for (const k of ['palmsFlat', 'mangrovesFlat']) out.push(`escalonar ${s}.${k} = ${lista(staggeredTreeFlat(S[s][k]))}`);
  }
  for (let i = 0; i < 300; i++) {
    const variante = Math.floor(rng() * 4);
    const escala = u(0.3, 2.5);
    const alto = rng() < 0.5 ? 5.4 : 2.6;
    out.push(`radio ${variante} ${bits(escala)} ${bits(alto)} = ${bits(groveTreeRadius(variante, escala, alto))}`);
  }
  const distancias = [NaN, -0, 0, 55, -1e-9];
  while (distancias.length < 300) distancias.push(u(-20, 80));
  for (const d of distancias) out.push(`corriente ${bits(d)} = ${bits(waterCurrentSpeed(d))}`);
  const cxs = [580, 548, 578, 535, -232];
  while (cxs.length < 300) cxs.push(u(-400, 700));
  for (const cx of cxs) out.push(`franjas ${bits(cx)} = ${bits(southPromenadeBands(cx).railCenter)}`);
  for (let i = 0; i < 300; i++) {
    const s = rng() < 0.5 ? 'central' : 'north';
    const cx = u(-320, 320);
    out.push(`muro ${s} ${bits(cx)} = ${bits(/** @type {number} */ (riverWallCz(s, cx)))}`);
  }
  /** @type {Array<[string, number, number]>} */
  const tramos = [['central', -230, 228], ['north', -175, 175]];
  for (let i = 0; i < 10; i++) {
    const from = u(-300, 100);
    tramos.push([rng() < 0.5 ? 'central' : 'north', from, from + u(0.1, 200)]);
  }
  for (const [s, from, to] of tramos) {
    const postes = riverWallPosts(s, from, to).map((p) => [p.x, p.z, p.r]);
    out.push(`postes ${s} ${bits(from)} ${bits(to)} = ${lista(postes)}`);
  }
  const f = S.north.ferris;
  const ferris = { ...f, pivotWorld: [f.pivotWorld[0], f.pivotWorld[1] + FERRIS_LIFT, f.pivotWorld[2]] };
  out.push(`losa = ${lista(ferrisPlatformStrips(ferris))}`);
  for (const paso of [0.5, 0.3, 1, 0.7]) out.push(`disco ${bits(paso)} = ${lista(carouselDeckStrips(S.north.carousel, paso))}`);
  for (let i = 1; i <= ferris.cabins.length; i++) {
    const tiempos = [0];
    while (tiempos.length < 20) tiempos.push(u(0, 5000));
    for (const t of tiempos) {
      const p = getFerrisCabinPose(ferris, i, t);
      out.push(`cabina ${i} ${bits(t)} = ${[p.x, p.y, p.z, p.floorY, p.riderY, p.angle].map(bits).join(' ')}`);
    }
  }
  return out;
}

const g = geometria();
writeFileSync(DATOS + 'malecon_geometria.txt', [ENCABEZADO, ...g, ''].join('\n'));
// Geometría de la Zona Sur (tools/rust/geometriaSur.mjs)
writeFileSync(DATOS + 'malecon_sur_geometria.txt', [ENCABEZADO, ...casosGeometriaSur(), ''].join('\n'));
console.log(`malecon_geometria.txt: ${g.length} líneas`);

if (detalle) mkdirSync(DATOS + 'trazas', { recursive: true });
// Piezas de colisión de la Zona Sur (tools/rust/piezasSur.mjs)
const piezas = casosPiezasSur();
writeFileSync(DATOS + 'malecon_sur_piezas.txt', [ENCABEZADO, ...piezas.lineas, ''].join('\n'));
console.log(`malecon_sur_piezas.txt: ${piezas.lineas.length} líneas`);
if (detalle) writeFileSync(DATOS + 'trazas/malecon_sur_piezas.txt', piezas.hojas.join('\n') + '\n');
// Piezas del mapa unido (tools/rust/geometriaUnido.mjs)
const unido = casosGeometriaUnido();
writeFileSync(DATOS + 'malecon_unido_geometria.txt', [ENCABEZADO, ...unido.lineas, ''].join('\n'));
console.log(`malecon_unido_geometria.txt: ${unido.lineas.length} líneas`);
if (detalle) writeFileSync(DATOS + 'trazas/malecon_unido_geometria.txt', unido.hojas.join('\n') + '\n');
/**
 * Escribe la huella de un mapa: secciones, consultas y hash (en 202699, además cada línea de las consultas).
 * @param {string} nombre
 * @param {Record<string, any>} secciones
 * @param {() => string[]} hacerConsultas
 */
function escribirMapa(nombre, secciones, hacerConsultas) {
  // (antes que las consultas: el reloj de atracciones mueve colisionadores)
  const shas = huellaPorSeccion(secciones);
  const hojas = detalle ? Object.keys(secciones).sort().flatMap((k) => huella(secciones[k], k)) : [];
  const consultas = hacerConsultas();
  const todas = { ...shas, consultas: shaLineas(consultas) };
  const lineas = Object.keys(shas)
    .sort()
    .map((k) => `seccion ${k} ${shas[k]}`);
  lineas.push(`consultas ${consultas.length} ${todas.consultas}`, `mapa ${hashMapa(todas)}`);
  if (nombre.endsWith('_202699.txt')) lineas.push(...consultas);
  writeFileSync(DATOS + nombre, [ENCABEZADO, ...lineas, ''].join('\n'));
  console.log(`${nombre}: ${lineas.length} líneas`);
  if (detalle) writeFileSync(DATOS + 'trazas/' + nombre, hojas.join('\n') + '\n');
}

for (const id of SECTORES) {
  for (const seed of SEMILLAS) {
    const map = generateMaleconMap(seed, id);
    if (map.mapId !== id) throw new Error(`generateMaleconMap(${seed}, ${id}) dio ${map.mapId}`);
    escribirMapa(`malecon_${id.replace('malecon_', '')}_${seed}.txt`, seccionesSector(map), () => consultasSector(map));
  }
}

// Mapa unido (fase 1d-2c-2)
for (const seed of SEMILLAS) {
  const map = generateMap(seed, 'malecon_rio');
  if (map.mapId !== 'malecon_rio') throw new Error(`generateMap(${seed}, malecon_rio) dio ${map.mapId}`);
  escribirMapa(`malecon_rio_${seed}.txt`, seccionesUnido(map), () => consultasUnido(map));
}

// Zona Sur sin colisionadores (fase 1d-2b-1): suelo, agua y levadizo solos; el sector entero va en el bucle de SECTORES
for (const seed of SEMILLAS) {
  const map = generateMaleconMap(seed, 'malecon_sur');
  if (map.mapId !== 'malecon_sur') throw new Error(`generateMaleconMap(${seed}, malecon_sur) dio ${map.mapId}`);
  escribirMapa(`malecon_sur_suelo_${seed}.txt`, seccionesSueloSur(map), () => consultasSueloSur(map));
}
