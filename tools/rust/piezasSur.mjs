// tools/rust/piezasSur.mjs
// Piezas de colisión de la Zona Sur del Gran Malecón (shared/map/maleconSouthLayout.js y maleconMovingColliders.js)
// para comparar con rust/cocora-map/src/malecon/sur/ (docs/MIGRACION_RUST.md, «Fase 1d-2b-2»). vectoresMalecon.mjs las
// escribe en rust/cocora-map/tests/data/malecon_sur_piezas.txt. Cada lista entera va en una línea
// `lista <nombre> <largo> <sha de su huella>`; con --detalle, sus hojas van a tests/data/trazas/malecon_sur_piezas.txt.

import { createRNG } from '../../shared/math.js';
import {
  SOUTH_CANALS,
  SOUTH_CITY,
  SOUTH_INDUSTRIAL,
  aletaCenter,
  aletaLegPosts,
  aletaPlazaProps,
  basculePortalLegPosts,
  corridorToWorldXZ,
  isSouthTreeHidden,
  sampleRoadProfileCz,
  southCityBlocked,
  southCityColliders,
  southCoasterPath,
  southContainerSlots,
  southIndustrialColliders,
  southPlazaColliders,
  warehouseCrates,
  warehouseRacks,
  warehouseWallPieces,
  southLawnCurbPoints,
  southPromenadeFurniture,
  southPromenadeSpans,
  southWestFenceSegments,
  southWestLamps
} from '../../shared/map/maleconSouthLayout.js';
import {
  addBasculeLeafMovers,
  addSouthParkMovers,
  createMovingColliders,
  southBumperCarPose,
  southShipAngle,
  southSwingSeatPose
} from '../../shared/map/maleconMovingColliders.js';
import { SpatialCollisionIndex } from '../../shared/spatial.js';
import { PERFIL_SUR } from './geometriaSur.mjs';
import { seccionMoviles } from './huellaMalecon.mjs';
import { bits, huella, shaLineas } from './huellaValle.mjs';

/**
 * Las listas de piezas, en orden: [nombre, lista].
 * @returns {Array<[string, any[]]>}
 */
function listasSur() {
  const P = PERFIL_SUR;
  const plaza = aletaPlazaProps(P);
  const muebles = southPromenadeFurniture(P);
  const industria = southIndustrialColliders(P);
  const plazaCols = southPlazaColliders(P);
  const city = southCityColliders(P);
  return [
    ['spans', southPromenadeSpans()],
    ['spans.-100.300', southPromenadeSpans(-100, 300)],
    ['curb', southLawnCurbPoints(P)],
    ['fence', southWestFenceSegments(P)],
    ['lamps', southWestLamps(P)],
    ['portal', basculePortalLegPosts(P)],
    ['aletaLegs', aletaLegPosts(P)],
    ['plaza.trees', plaza.trees],
    ['plaza.benches', plaza.benches],
    ['furniture.benches', muebles.benches],
    ['furniture.trees', muebles.trees],
    ['furniture.lotTrees', muebles.lotTrees],
    ['furniture.lamps', muebles.lamps],
    ['furniture.banners', muebles.banners],
    ...SOUTH_INDUSTRIAL.warehouses.flatMap((w) => [
      [`walls.${w.id}`, warehouseWallPieces(w)],
      [`racks.${w.id}`, warehouseRacks(w)],
      [`crates.${w.id}`, warehouseCrates(w)]
    ]),
    ['industrial.posts', industria.posts],
    ['industrial.boxes', industria.boxes],
    ['industrial.cylinders', industria.cylinders],
    ['plazaCols.posts', plazaCols.posts],
    ['plazaCols.boxes', plazaCols.boxes],
    ['coaster.med.48', southCoasterPath(SOUTH_CITY.park.coasterMed, 48)],
    ['coaster.med.96', southCoasterPath(SOUTH_CITY.park.coasterMed)],
    ['coaster.small.48', southCoasterPath(SOUTH_CITY.park.coasterSmall, 48)],
    ['coaster.small.96', southCoasterPath(SOUTH_CITY.park.coasterSmall)],
    ['city.posts', city.posts],
    ['city.cylinders', city.cylinders],
    ['containerSlots', southContainerSlots()]
  ];
}

/**
 * Líneas de malecon_sur_piezas.txt y, para --detalle, las hojas de cada lista.
 * @returns {{ lineas: string[], hojas: string[] }}
 */
export function casosPiezasSur() {
  const lineas = [];
  const hojas = [];
  for (const [nombre, lista] of listasSur()) {
    const h = huella(lista, nombre);
    lineas.push(`lista ${nombre} ${lista.length} ${shaLineas(h)}`);
    hojas.push(...h);
  }
  lineas.push(...casosArbolesYCiudad(), ...casosMoviles());
  return { lineas, hojas };
}

/**
 * Árboles ocultos (`isSouthTreeHidden`, mitad al azar en el sector y mitad cerca de bodegas, Aleta y caños) y bloqueos
 * del lado ciudad (`southCityBlocked`). Una línea por caso: `arbol <palm|mangrove> <x> <z> = 0|1` y
 * `ciudad <cx> <off> <margen> = 0|1`, con los números en los bits del double.
 * @returns {string[]}
 */
function casosArbolesYCiudad() {
  const P = PERFIL_SUR;
  const rng = createRNG(20261230);
  const entre = (a, b) => a + rng() * (b - a);
  const b01 = (v) => (v ? '1' : '0');
  const out = [];
  const [acx, acz] = aletaCenter(P);
  const bodegas = SOUTH_INDUSTRIAL.warehouses;
  for (let i = 0; i < 1500; i++) {
    let cx;
    let off;
    const caso = i % 4;
    if (caso === 0) {
      cx = entre(-320, 620);
      off = entre(-80, 420);
    } else if (caso === 1) {
      const w = bodegas[Math.floor(rng() * bodegas.length)];
      cx = entre(w.cx0 - 6, w.cx1 + 6);
      off = entre(w.off0 - 6, w.off1 + 6);
    } else if (caso === 2) {
      cx = acx + entre(-45, 45);
      off = acz - sampleRoadProfileCz(P, cx) + entre(-45, 45);
    } else {
      const c = SOUTH_CANALS[Math.floor(rng() * SOUTH_CANALS.length)];
      cx = c.cx + entre(-45, 45);
      off = entre(-20, 420);
    }
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(P, cx) + off);
    const kind = rng() < 0.5 ? 'palm' : 'mangrove';
    out.push(`arbol ${kind} ${bits(x)} ${bits(z)} = ${b01(isSouthTreeHidden(kind, x, z, P))}`);
  }
  for (let i = 0; i < 600; i++) {
    const cx = entre(290, 600);
    const off = entre(-5, 400);
    const margen = [0, 1.2, 1.6, 4][i % 4];
    out.push(`ciudad ${bits(cx)} ${bits(off)} ${bits(margen)} = ${b01(southCityBlocked(P, cx, off, margen))}`);
  }
  return out;
}

/**
 * Relojes para las poses del parque: fijos (0, negativos, grandes, no finitos) y al azar.
 * @param {() => number} rng
 */
function relojes(rng) {
  const fijos = [0, -0, 0.5, 1, 7.25, -3, 1e6, 1e9, NaN, Infinity, -Infinity];
  return [...fijos, ...Array.from({ length: 40 - fijos.length }, () => (rng() - 0.3) * 900)];
}

/**
 * Piezas móviles del parque y del tablero del levadizo (`maleconMovingColliders.js`): las poses de cada carro chocón,
 * silla y del barco (`choque <k> <t> = <x> <y> <z> <rotY>`, `silla <i> <t> = <x> <y> <z>`, `barco <t> = <ángulo>`) y,
 * en un índice suelto con el parque y el tablero, la sección de las piezas tras cada `update(t, ángulo)`
 * (`moviles <t> <ángulo> = <sha>`): el ángulo se repite, cambia menos de 1e-5, cruza 0,02 y llega a NaN.
 * @returns {string[]}
 */
function casosMoviles() {
  const P = PERFIL_SUR;
  const rng = createRNG(20261231);
  const out = [];
  const ts = relojes(rng);
  for (let k = 0; k < 6; k++) {
    for (const t of ts) {
      const p = southBumperCarPose(P, k, t);
      out.push(`choque ${k} ${bits(t)} = ${bits(p.x)} ${bits(p.y)} ${bits(p.z)} ${bits(p.rotY)}`);
    }
  }
  for (let i = 0; i < 14; i++) {
    for (const t of ts) {
      const p = southSwingSeatPose(P, i, t);
      out.push(`silla ${i} ${bits(t)} = ${bits(p.x)} ${bits(p.y)} ${bits(p.z)}`);
    }
  }
  for (const t of ts) out.push(`barco ${bits(t)} = ${bits(southShipAngle(t))}`);
  const movers = createMovingColliders(new SpatialCollisionIndex());
  addSouthParkMovers(movers, P);
  addBasculeLeafMovers(movers, P);
  const pasos = [
    [0, 0], [1, 0], [2, 0.005], [3, 0.005 + 5e-6], [4, 0.0199], [5, 0.02], [6, 0.02 + 1e-5], [7, 0.3],
    [8, 0.44999], [9, 0.45], [10, 1.2], [11, 1.2], [12, 1.2 + 2e-5], [13, 0.019], [14, NaN], [15, NaN], [16, 0.6],
    [-5, 0.6], [1e6, 0], [NaN, 0.5], [Infinity, 0.5], [20, -0.1], [21, 0]
  ];
  for (const [t, a] of pasos) {
    movers.update(t, a);
    out.push(`moviles ${bits(t)} ${bits(a)} = ${shaLineas(huella(seccionMoviles({ movingColliders: movers }), 'movingColliders'))}`);
  }
  return out;
}
