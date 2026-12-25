// tools/rust/vectoresValle.mjs
// Vectores y hashes del Valle del Cocora para comprobar que rust/cocora-map da exactamente lo mismo que shared/, bit a
// bit (docs/MIGRACION_RUST.md, «Fase 1b» y «Fase 1c-1»).
//
//   node tools/rust/vectoresValle.mjs rio      cauce del río (getWaterChannelAt, getWaterProfileAt) → tests/data/rio.txt
//   node tools/rust/vectoresValle.mjs terreno  hashes de buildTerrain por semilla y consultas de suelo → tests/data/terreno.txt
//                                              (con --mallas, además las alturas crudas en tests/data/mallas/, fuera de git)
//   node tools/rust/vectoresValle.mjs nivelar  secuencias de levelRectPlatform sobre buildTerrain(202699) → tests/data/nivelar.txt
//   node tools/rust/vectoresValle.mjs espacial índices espaciales (shared/spatial.js) y ayudantes de geometría de las
//                                              estructuras → tests/data/espacial.txt
//   node tools/rust/vectoresValle.mjs estructuras  buildStructuresSteps en 5 semillas: huella por sección en cada etapa
//                                              (cada yield) y al final, SHA de la traza de mutaciones y alturas de
//                                              getGroundHeightAt y evaluateBridgeHeight → tests/data/estructuras_<semilla>.txt (con --traza,
//                                              además la traza entera en tests/data/trazas/, fuera de git)
//   node tools/rust/vectoresValle.mjs formas   cilindros de las rocas (fitRockCollider), troncos (natureTrunk, fallenLogBox)
//                                              y su base (trunkBaseY) → tests/data/formas.txt
//   node tools/rust/vectoresValle.mjs props    buildProps en 5 semillas, sobre el ctx de las estructuras: SHA de la traza
//                                              al salir de las estructuras y de los props, y huella por sección →
//                                              tests/data/props_<semilla>.txt (con --traza, además la traza entera en
//                                              tests/data/trazas/props_<semilla>.txt, fuera de git)
//   node tools/rust/vectoresValle.mjs mapa     generateMap(seed, 'cocora') en 5 semillas: huella por sección, SHA de las
//                                              consultas (consultasMapa) y hash del mapa entero → tests/data/mapa_<semilla>.txt
//                                              (en 202699, además cada línea de las consultas)
//   node tools/rust/vectoresValle.mjs derrumbe 500 roturas al azar en cada casa destructible del mapa 202699: lo que cae
//                                              sin apoyo (findUnsupportedCells) y distanceToCell → tests/data/derrumbe.txt
//
// Cada número va como los 64 bits del double en hexadecimal; los booleanos, como 0 o 1.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRNG, getRiverCenterWorldX, getWaterChannelAt, getWaterProfileAt } from '../../shared/math.js';
import { buildTerrain, createGroundQueries } from '../../shared/map/terrain.js';
import { buildStructuresSteps } from '../../shared/map/buildings.js';
import { SpatialCollisionIndex, SpatialExclusionGrid } from '../../shared/spatial.js';
import { addOrientedBox } from '../../shared/map/orientedBox.js';
import { footprintHeightRange } from '../../shared/map/footprint.js';
import { placeCollisionProxy, quarterTurnRect } from '../../shared/physics/collisionProxy.js';
import { bridgeSectionCuts, bridgeSectionOfX } from '../../shared/map/bridges.js';
import { BOULDER_HULL, COBBLE_HULL, fitRockCollider } from '../../shared/map/rockShape.js';
import { fallenLogBox, NATURE_TRUNKS, natureTrunk } from '../../shared/map/natureColliders.js';
import { buildProps, trunkBaseY } from '../../shared/map/props.js';
import { distanceToCell, findUnsupportedCells, markCellsDestroyed } from '../../shared/map/destructibleHouses.js';
import { assembleMap } from '../../shared/mapGen.js';
import { generateMap } from '../../shared/map/mapRegistry.js';
import {
  CLAVES_ESTRUCTURAS,
  consultasMapa,
  hashMapa,
  huella,
  huellaPorSeccion,
  shaLineas,
  seccionesEstructuras,
  seccionesMapa,
  seccionesProps
} from './huellaValle.mjs';

const DATOS = fileURLToPath(new URL('../../rust/cocora-map/tests/data/', import.meta.url));
const ENCABEZADO = `# node ${process.version} v8 ${process.versions.v8} ${process.platform} ${process.arch}`;

const view = new DataView(new ArrayBuffer(8));
/** @param {number} x */
const bits = (x) => {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
};
/** @param {boolean} b */
const flag = (b) => (b ? '1' : '0');
/** Double siguiente (dir = 1) o anterior (dir = -1) a x, para x finito distinto de 0. @param {number} x @param {1|-1} dir */
function ulp(x, dir) {
  view.setFloat64(0, x);
  const b = view.getBigUint64(0);
  view.setBigUint64(0, (x > 0) === (dir > 0) ? b + 1n : b - 1n);
  return view.getFloat64(0);
}
/** x y sus vecinos a ±1 ULP @param {number} x */
const conVecinos = (x) => [ulp(x, -1), x, ulp(x, 1)];

/** @param {string} nombre @param {string[]} lineas */
function escribir(nombre, lineas) {
  writeFileSync(DATOS + nombre, [ENCABEZADO, ...lineas, ''].join('\n'));
  console.log(`${nombre}: ${lineas.length} líneas`);
}

function rio() {
  const rng = createRNG(20261219);
  const uniforme = (a, b) => a + (b - a) * rng();
  const zs = [];
  for (let i = 0; i <= 2640; i++) zs.push(-330 + i * 0.25);
  // Límites de tramo del cauce (mouthStartZ, centerZ, endZ, endZ + 6) y del angostamiento de z = 56
  for (const z of [194, 252, 296, 302, 56 - 24, 56 - 5, 56 + 5, 56 + 24, 56, 0.1, -0.1]) zs.push(...conVecinos(z));
  const lineas = [];
  for (const wz of zs) {
    const c = getWaterChannelAt(wz);
    lineas.push(`canal ${bits(wz)} ${bits(c.centerX)} ${bits(c.halfWidth)} ${bits(c.lagoonFactor)} ${flag(c.active)}`);
  }
  const pares = [];
  for (let i = 0; i < 4000; i++) pares.push([uniforme(-330, 330), uniforme(-330, 330)]);
  for (let i = 0; i < 500; i++) {
    const wz = uniforme(-330, 330);
    pares.push([getRiverCenterWorldX(wz) + uniforme(-40, 40), wz]);
  }
  for (const z of [194, 252, 296, 302, 56]) pares.push([getRiverCenterWorldX(z), z]);
  for (const [wx, wz] of pares) {
    const p = getWaterProfileAt(wx, wz);
    lineas.push(
      `perfil ${bits(wx)} ${bits(wz)} ${bits(p.centerX)} ${bits(p.halfWidth)} ${bits(p.lagoonFactor)} ` +
        `${flag(p.active)} ${bits(p.distCenter)} ${bits(p.distFromEdge)}`
    );
  }
  escribir('rio.txt', lineas);
}

/** SHA-256 de los bytes de un arreglo tipado (little-endian en x86 y ARM) @param {ArrayBufferView} a */
const sha = (a) => createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

const SEMILLAS = [0, 7, 12345, 202699, 4294967295];

function terreno() {
  const lineas = [];
  const mallas = process.argv.includes('--mallas');
  if (mallas) mkdirSync(DATOS + 'mallas', { recursive: true });
  for (const seed of SEMILLAS) {
    const ctx = buildTerrain(seed);
    lineas.push(`malla ${seed} ${sha(ctx.heightGrid)} ${sha(ctx.surfaceGrid)}`);
    if (mallas) writeFileSync(`${DATOS}mallas/${seed}.f32`, ctx.heightGrid);
  }

  // Consultas sobre el mapa por defecto. createGroundQueries solo necesita edificios y puentes para getGroundHeightAt,
  // que no se porta aquí: normal, pendiente y superficie leen solo la malla.
  const ctx = buildTerrain(202699);
  const q = createGroundQueries({ ...ctx, buildings: [], evaluateBridgeHeight: () => null });
  const rng = createRNG(20261220);
  const uniforme = (a, b) => a + (b - a) * rng();
  const puntos = [];
  for (let i = 0; i < 3000; i++) puntos.push([uniforme(-330, 330), uniforme(-330, 330)]);
  const g = (i) => (i - 160) * 2; // vértice de la malla → mundo
  const bordes = [0, 1, 160, 319, 320];
  for (const gx of bordes) for (const gz of bordes) puntos.push([g(gx), g(gz)]);
  // Sobre la diagonal de las celdas (tx + tz = 1) y muy cerca de ella
  for (let i = 0; i < 300; i++) {
    const gx = Math.floor(uniforme(0, 320));
    const gz = Math.floor(uniforme(0, 320));
    const t = rng();
    puntos.push([g(gx + t), g(gz + 1 - t)]);
    puntos.push([g(gx + t), ulp(g(gz + 1 - t), 1)]);
  }
  for (const v of [-400, -320, 320, 400]) {
    for (const w of [-400, -320, 0, 320, 400]) puntos.push([v, w], [w, v]);
  }
  for (const [wx, wz] of puntos) {
    const n = q.getTerrainNormalAt(wx, wz);
    const e = `${bits(wx)} ${bits(wz)}`;
    lineas.push(`altura ${e} ${bits(ctx.getTerrainHeightAt(wx, wz))}`);
    lineas.push(`normal ${e} ${bits(n.x)} ${bits(n.y)} ${bits(n.z)}`);
    lineas.push(`pendiente ${e} ${bits(q.getSlopeAt(wx, wz))}`);
    lineas.push(`superficie ${e} ${q.getSurfaceAt(wx, wz)}`);
  }
  escribir('terreno.txt', lineas);
}

/**
 * Llamadas reales a levelRectPlatform del mapa 202699 (buildings.js, eraStructures.js, destructibleHouses.js), con los
 * valores por defecto ya puestos. Corre buildStructuresSteps sobre un contexto cuyo levelRectPlatform anota y delega.
 */
function llamadasReales() {
  const ctx = { seed: 202699, ...buildTerrain(202699) };
  const original = ctx.levelRectPlatform;
  const llamadas = [];
  ctx.levelRectPlatform = (cx, cz, halfW, halfD, targetY, blendMargin = 5.0, raiseOnly = false, surfOverride = null) => {
    llamadas.push([cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride]);
    return original(cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride);
  };
  const it = buildStructuresSteps(ctx);
  while (!it.next().done);
  return llamadas;
}

function nivelar() {
  const base = buildTerrain(202699);
  const h = base.getTerrainHeightAt;
  const orilla = getWaterProfileAt(0, 0);
  const xOrilla = orilla.centerX + orilla.halfWidth + 3;
  /** @type {Record<string, any[][]>} cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride */
  const secuencias = {
    sola: [[56, 4, 40, 40, 21.5, 10, false, 7]],
    solapadas: [
      [0, -150, 10, 8, 25, 5, false, null],
      [6, -146, 10, 8, 18, 5, false, 3],
      [-4, -152, 6, 6, 30, 4, false, null]
    ],
    // Ladera del Cerro Morrogacho: la meseta queda entre el terreno más alto y el más bajo
    solo_subir: [
      [-60, -230, 12, 12, h(-60, -230), 6, true, null],
      [-130, -215, 8, 8, h(-130, -215) - 5, 6, true, 4],
      [-75, -280, 8, 8, h(-75, -280) + 5, 6, true, null]
    ],
    junto_al_agua: [[xOrilla, 0, 6, 6, 15, 5, false, 8]],
    borde: [
      [318, 318, 4, 4, 40, 5, false, null],
      [-318, -318, 4, 4, 40, 5, false, 9],
      [318, -318, 6, 2, 35, 8, true, null],
      [-320, 100, 3, 3, 30, 5, false, null]
    ],
    acumulada: llamadasReales()
  };
  const lineas = [];
  for (const [nombre, llamadas] of Object.entries(secuencias)) {
    const ctx = buildTerrain(202699);
    for (const a of llamadas) {
      ctx.levelRectPlatform(...a);
      const nums = a.slice(0, 6).map(bits).join(' ');
      lineas.push(`llamada ${nombre} ${nums} ${flag(a[6])} ${a[7] === null ? -1 : a[7]}`);
    }
    lineas.push(`secuencia ${nombre} ${sha(ctx.heightGrid)} ${sha(ctx.surfaceGrid)}`);
  }
  escribir('nivelar.txt', lineas);
}

/**
 * Índices espaciales: una secuencia fija de altas (cajas normales y finas, cilindros, exclusiones) con consultas
 * intercaladas que anotan la respuesta completa (ids en orden), y la huella final. Después, casos de los ayudantes.
 */
function espacial() {
  const rng = createRNG(20261221);
  const u = (a, b) => a + (b - a) * rng();
  const elegir = (lista) => lista[Math.floor(rng() * lista.length)];
  const lineas = [];
  const idx = new SpatialCollisionIndex(10, 2);
  const exc = new SpatialExclusionGrid(8);
  const ids = new Map();
  const lista = (cols) => cols.map((c) => ids.get(c)).join(' ');
  const metas = [null, { era: 0, key: 'tienda' }, { era: 1, key: 'puente_madera_v1', bridge: 0, section: 2 }, { house: 3, cell: 17 }, { doorId: 'door_4' }, { windowId: 'win_2' }];
  const textoMeta = (m) =>
    m === null ? '-' : 'era' in m ? `era ${m.era} ${m.key} ${m.bridge ?? '-'} ${m.section ?? '-'}` : 'house' in m ? `casa ${m.house} ${m.cell}` : 'doorId' in m ? `puerta ${m.doorId}` : `ventana ${m.windowId}`;
  const TAGS = ['wall', 'era_structure', 'house_chunk', 'cave_wall'];
  // Zonas: casi todo cerca de unos pocos centros (consultas con muchos resultados), el resto en ±400 (celdas negativas)
  const centros = [[0, 0], [-37, 52], [210, 190], [-301, -288]];
  const punto = () => {
    if (rng() < 0.75) {
      const [cx, cz] = elegir(centros);
      return [cx + u(-25, 25), cz + u(-25, 25)];
    }
    return [u(-400, 400), u(-400, 400)];
  };
  for (let i = 0; i < 3000; i++) {
    const op = rng();
    if (op < 0.45) {
      const [x, z] = punto();
      const fine = rng() < 0.6;
      const hx = fine ? u(0.1, 1.5) : u(0.2, 14);
      const hz = fine ? u(0.1, 1.5) : u(0.2, 14);
      const y0 = u(0, 40);
      const y1 = y0 + u(0.05, 6);
      const walk = rng() < 0.5;
      const tag = elegir(TAGS);
      const meta = elegir(metas);
      const c = idx.addBox(x - hx, x + hx, y0, y1, z - hz, z + hz, walk, tag, meta, fine);
      ids.set(c, ids.size);
      lineas.push(`caja ${[x - hx, x + hx, y0, y1, z - hz, z + hz].map(bits).join(' ')} ${flag(walk)} ${flag(fine)} ${tag} ${textoMeta(meta)}`);
    } else if (op < 0.6) {
      const [x, z] = punto();
      const r = u(0.3, 9);
      const y0 = u(0, 30);
      const tag = elegir(TAGS);
      const meta = elegir(metas);
      const c = idx.addCylinder(x, z, r, y0, y0 + u(0.5, 12), tag, meta);
      ids.set(c, ids.size);
      lineas.push(`cilindro ${[x, z, r, c.minY, c.maxY].map(bits).join(' ')} ${tag} ${textoMeta(meta)}`);
    } else if (op < 0.75) {
      const [x, z] = punto();
      const r = rng() < 0.8 ? u(0.5, 6) : u(6, 20);
      exc.register(x, z, r);
      lineas.push(`excluir ${[x, z, r].map(bits).join(' ')}`);
    } else if (op < 0.88) {
      const [x, z] = punto();
      const r = u(0, 15);
      const conFino = rng() < 0.5;
      const rf = conFino ? u(0, 4) : r;
      const res = conFino ? idx.queryNear(x, z, r, undefined, rf) : idx.queryNear(x, z, r);
      lineas.push(`cerca ${[x, z, r, rf].map(bits).join(' ')} = ${lista(res)}`);
    } else if (op < 0.94) {
      const [x0, z0] = punto();
      const x1 = x0 + u(-30, 30);
      const z1 = z0 + u(-30, 30);
      lineas.push(`segmento ${[x0, z0, x1, z1].map(bits).join(' ')} = ${lista(idx.querySegmentXZ(x0, z0, x1, z1))}`);
    } else {
      const [x, z] = punto();
      const r = u(0.5, 12);
      lineas.push(`puede ${[x, z, r].map(bits).join(' ')} = ${flag(exc.canPlace(x, z, r))}`);
    }
  }
  lineas.push(`huella colisiones ${shaLineas(huella(idx.allColliders, 'colliders'))}`);
  lineas.push(`huella exclusion ${shaLineas(huella({ buckets: exc.buckets, large: exc.large }, 'exclusion'))}`);

  // Ayudantes de geometría
  const terreno = buildTerrain(202699);
  const giros = () => (rng() < 0.4 ? Math.round(u(-8, 8)) * (Math.PI / 2) : rng() < 0.5 ? Math.round(u(-8, 8)) * (Math.PI / 2) + u(-0.3, 0.3) : u(-7, 7));
  for (let i = 0; i < 500; i++) {
    const cx = u(-300, 300);
    const cz = u(-300, 300);
    const hx = u(0.05, 12);
    const hz = rng() < 0.2 ? hx : u(0.05, 12);
    const yaw = giros();
    const tmp = new SpatialCollisionIndex(10, 2);
    const cajas = addOrientedBox(tmp, cx, cz, hx, hz, yaw, 0, 1, false, 'wall');
    lineas.push(`orientada ${[cx, cz, hx, hz, yaw].map(bits).join(' ')} = ${cajas.length} ${cajas.flatMap((c) => [c.minX, c.maxX, c.minZ, c.maxZ]).map(bits).join(' ')}`);
  }
  for (let i = 0; i < 500; i++) {
    const x = u(-330, 330);
    const z = u(-330, 330);
    const hx = u(0, 15);
    const hz = u(0, 15);
    const { lo, hi } = footprintHeightRange(terreno.getTerrainHeightAt, x, z, hx, hz);
    lineas.push(`rango ${[x, z, hx, hz].map(bits).join(' ')} = ${bits(lo)} ${bits(hi)}`);
  }
  for (let i = 0; i < 500; i++) {
    const a = [giros(), u(-10, 10), u(-10, 10), u(-10, 10), u(-10, 10)];
    lineas.push(`cuarto ${a.map(bits).join(' ')} = ${quarterTurnRect(a[0], a[1], a[2], a[3], a[4]).map(bits).join(' ')}`);
  }
  for (let i = 0; i < 500; i++) {
    const cajas = Array.from({ length: 6 * (1 + Math.floor(rng() * 3)) }, () => Math.round(u(-60, 60)));
    const p = { x: u(-300, 300), y: u(0, 60), z: u(-300, 300), rotY: giros() };
    const out = [];
    placeCollisionProxy({ cell: 0.25, yStep: 0.15 }, cajas, p, (...b) => out.push(...b));
    lineas.push(`proxy ${[p.x, p.y, p.z, p.rotY].map(bits).join(' ')} ${cajas.join(',')} = ${out.map(bits).join(' ')}`);
  }
  for (let i = 0; i < 500; i++) {
    const cx = u(-50, 50);
    const len = u(5, 30);
    const x = cx + u(-0.7, 0.7) * len;
    lineas.push(`tramo ${[cx, len, x].map(bits).join(' ')} = ${bridgeSectionOfX(cx, len, x)}`);
    lineas.push(`cortes ${[cx, len].map(bits).join(' ')} = ${bridgeSectionCuts(cx, len).map(bits).join(' ')}`);
  }
  escribir('espacial.txt', lineas);
}

/** Semillas de las estructuras (las mismas del terreno). */
const SEMILLAS_ESTRUCTURAS = [0, 7, 12345, 202699, 4294967295];

/**
 * Contexto de buildTerrain con la traza de mutaciones: cada caja, cilindro, nivelado, exclusión, botín, arbusto de
 * sigilo y animal, en orden (rust/cocora-map/src/contexto.rs escribe las mismas líneas).
 * @param {number} seed
 */
function contextoConTraza(seed) {
  const ctx = { seed, ...buildTerrain(seed) };
  /** @type {string[]} */
  const traza = [];
  const col = ctx.colliders;
  const addBox = col.addBox.bind(col);
  col.addBox = (...a) => {
    const c = addBox(...a);
    traza.push(`caja ${c.tag} ${[c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].map(bits).join(' ')} ${flag(c.walkableTop)} ${flag(!!a[9])}`);
    return c;
  };
  const addCylinder = col.addCylinder.bind(col);
  col.addCylinder = (...a) => {
    const c = addCylinder(...a);
    traza.push(`cilindro ${c.tag} ${[c.x, c.z, c.r, c.minY, c.maxY].map(bits).join(' ')}`);
    return c;
  };
  col.adopt = () => {
    throw new Error('las estructuras no usan adopt');
  };
  const register = ctx.exclusion.register.bind(ctx.exclusion);
  ctx.exclusion.register = (x, z, r) => {
    traza.push(`exclusion ${[x, z, r].map(bits).join(' ')}`);
    return register(x, z, r);
  };
  const nivelar = ctx.levelRectPlatform;
  ctx.levelRectPlatform = (cx, cz, halfW, halfD, targetY, blendMargin = 5.0, raiseOnly = false, surfOverride = null) => {
    traza.push(`nivelar ${[cx, cz, halfW, halfD, targetY, blendMargin].map(bits).join(' ')} ${flag(raiseOnly)} ${surfOverride ?? -1}`);
    return nivelar(cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride);
  };
  const arbusto = ctx.stealthBushGrid.register.bind(ctx.stealthBushGrid);
  ctx.stealthBushGrid.register = (x, z, r) => {
    traza.push(`arbusto ${[x, z, r].map(bits).join(' ')}`);
    return arbusto(x, z, r);
  };
  const fauna = ctx.wildlifeSpawns;
  fauna.push = (...items) => {
    for (const a of items) traza.push(`fauna ${a.species} ${[a.x, a.y, a.z].map(bits).join(' ')}`);
    return Array.prototype.push.apply(fauna, items);
  };
  const botin = ctx.addLootSpawn;
  ctx.addLootSpawn = (x, y, z, preferredType = null, onFlatStructure = false) => {
    traza.push(`botin ${[x, y, z].map(bits).join(' ')} ${preferredType ?? '-'} ${flag(onFlatStructure)}`);
    return botin(x, y, z, preferredType, onFlatStructure);
  };
  return { ctx, traza };
}

/** SHA de las primeras n líneas de la traza, para cada n pedido (en orden creciente). */
function shasDeTraza(traza, cortes) {
  const h = createHash('sha256');
  const out = new Map();
  let i = 0;
  for (const n of cortes) {
    for (; i < n; i++) h.update(i ? '\n' + traza[i] : traza[i]);
    out.set(n, h.copy().digest('hex'));
  }
  return out;
}

function estructuras() {
  const conTraza = process.argv.includes('--traza');
  for (const seed of SEMILLAS_ESTRUCTURAS) {
    const { ctx, traza } = contextoConTraza(seed);
    const lineas = [];
    const etapas = [];
    const it = buildStructuresSteps(ctx);
    let r = it.next();
    let n = 0;
    while (!r.done) {
      etapas.push({ n, largo: traza.length, secciones: huellaPorSeccion(seccionesEstructuras(ctx), CLAVES_ESTRUCTURAS) });
      n++;
      r = it.next();
    }
    if (ctx.buildings.length !== 0) throw new Error('buildings ya no está vacío: hay que portar sus edificios');
    Object.assign(ctx, r.value);
    etapas.push({ n: 'final', largo: traza.length, secciones: huellaPorSeccion(seccionesEstructuras(ctx), CLAVES_ESTRUCTURAS) });
    const shas = shasDeTraza(traza, etapas.map((e) => e.largo));
    for (const e of etapas) {
      lineas.push(`etapa ${e.n} ${e.largo} ${shas.get(e.largo)}`);
      for (const [k, sha] of Object.entries(e.secciones)) lineas.push(`seccion ${e.n} ${k} ${sha}`);
    }
    if (seed === 202699) lineas.push(...puntosDeSuelo(ctx));
    escribir(`estructuras_${seed}.txt`, lineas);
    if (conTraza) {
      mkdirSync(DATOS + 'trazas', { recursive: true });
      writeFileSync(`${DATOS}trazas/${seed}.txt`, traza.join('\n') + '\n');
    }
  }
}

/**
 * El ctx de la traza, ya con las estructuras y las consultas de suelo (el orden de generateCocoraMapSteps).
 * @param {number} seed
 */
function contextoHastaProps(seed) {
  const { ctx, traza } = contextoConTraza(seed);
  const it = buildStructuresSteps(ctx);
  let r = it.next();
  while (!r.done) r = it.next();
  Object.assign(ctx, r.value);
  Object.assign(ctx, createGroundQueries(ctx));
  return { ctx, traza };
}

function props() {
  const conTraza = process.argv.includes('--traza');
  for (const seed of SEMILLAS_ESTRUCTURAS) {
    const { ctx, traza } = contextoHastaProps(seed);
    const largoEstructuras = traza.length;
    const { props: p } = buildProps(ctx);
    const shas = shasDeTraza(traza, [largoEstructuras, traza.length]);
    const lineas = [
      `etapa estructuras ${largoEstructuras} ${shas.get(largoEstructuras)}`,
      `etapa props ${traza.length} ${shas.get(traza.length)}`
    ];
    for (const [k, sha] of Object.entries(huellaPorSeccion(seccionesProps(ctx, p)))) lineas.push(`seccion ${k} ${sha}`);
    escribir(`props_${seed}.txt`, lineas);
    if (conTraza) {
      mkdirSync(DATOS + 'trazas', { recursive: true });
      writeFileSync(`${DATOS}trazas/props_${seed}.txt`, traza.join('\n') + '\n');
    }
  }
}

/**
 * El mapa real (generateMap) contra la cadena que arman `props` y las pruebas de Rust a mano (buildTerrain,
 * buildStructuresSteps, createGroundQueries, buildProps y assembleMap): si generateCocoraMapSteps cambia de orden,
 * esa cadena dejaría de ser el mapa real y aquí falla.
 */
function mapa() {
  for (const seed of SEMILLAS_ESTRUCTURAS) {
    const map = generateMap(seed, 'cocora');
    const secciones = huellaPorSeccion(seccionesMapa(map));
    const { ctx } = contextoHastaProps(seed);
    Object.assign(ctx, buildProps(ctx));
    const manual = { ...assembleMap(ctx), mapId: 'cocora' };
    const deLaCadena = huellaPorSeccion(seccionesMapa(manual));
    const distintas = Object.keys({ ...secciones, ...deLaCadena }).filter((k) => secciones[k] !== deLaCadena[k]);
    if (distintas.length) throw new Error(`semilla ${seed}: la cadena manual ya no es generateMap (${distintas.join(', ')})`);
    const consultas = consultasMapa(map);
    const shas = { ...secciones, consultas: shaLineas(consultas) };
    const lineas = Object.entries(secciones).map(([k, sha]) => `seccion ${k} ${sha}`);
    lineas.push(`consultas ${consultas.length} ${shas.consultas}`, `mapa ${hashMapa(shas)}`);
    if (seed === 202699) lineas.push(...consultas);
    escribir(`mapa_${seed}.txt`, lineas);
  }
}

/**
 * getGroundHeightAt sobre los puentes (tablero, rampas, bordes, tramos caídos) y el resto del mapa, con refY
 * ausente, bajo y sobre el tablero, y la altura del tablero (evaluateBridgeHeight, '-' fuera de los puentes). `rotura b k`
 * tira el tramo k del puente b para las líneas siguientes.
 * @param {any} ctx
 */
function puntosDeSuelo(ctx) {
  const rng = createRNG(20261222);
  const u = (a, b) => a + (b - a) * rng();
  const { getGroundHeightAt } = createGroundQueries(ctx);
  const lineas = [];
  const consulta = () => {
    let wx;
    let wz;
    let ref;
    if (rng() < 0.7) {
      const br = ctx.bridges[Math.floor(rng() * ctx.bridges.length)];
      wx = br.x + u(-1.15, 1.15) * br.totalHalf;
      wz = br.z + u(-1.3, 1.3) * br.widthHalf;
      const tablero = ctx.evaluateBridgeHeight(wx, wz) ?? br.deckY;
      const t = rng();
      ref = t < 0.3 ? undefined : t < 0.6 ? tablero - 2.1 + u(-0.05, 0.05) : t < 0.8 ? tablero + u(-6, 6) : tablero - 2.1;
    } else {
      wx = u(-330, 330);
      wz = u(-330, 330);
      ref = rng() < 0.5 ? undefined : u(0, 60);
    }
    const y = getGroundHeightAt(wx, wz, ref);
    const puente = ctx.evaluateBridgeHeight(wx, wz);
    lineas.push(`suelo ${bits(wx)} ${bits(wz)} ${ref === undefined ? '-' : bits(ref)} = ${bits(y)} ${puente === null ? '-' : bits(puente)}`);
  };
  for (let i = 0; i < 2000; i++) consulta();
  // Tramos caídos: el piso de ese tramo es el terreno
  for (const [b, k] of [[0, 1], [1, 3], [1, 0]]) {
    ctx.bridges[b].broken[k] = true;
    lineas.push(`rotura ${b} ${k}`);
    for (let i = 0; i < 333; i++) consulta();
  }
  return lineas;
}

/** Formas de los props: 500 rocas con cada contorno, 500 troncos, 500 troncos caídos y 500 bases de tronco. */
function formas() {
  const rng = createRNG(20261223);
  const u = (a, b) => a + (b - a) * rng();
  const lineas = [];
  for (const [nombre, hull] of [['canto', COBBLE_HULL], ['penasco', BOULDER_HULL]]) {
    for (let i = 0; i < 500; i++) {
      const a = [u(-330, 330), u(0, 60), u(-330, 330), u(0.3, 5), u(0.3, 5), u(0.3, 5), u(-Math.PI, Math.PI), u(-Math.PI, Math.PI), u(-Math.PI, Math.PI)];
      const c = fitRockCollider(...a, undefined, hull);
      lineas.push(`roca ${nombre} ${a.map(bits).join(' ')} = ${[c.x, c.z, c.r, c.top].map(bits).join(' ')}`);
    }
  }
  const especies = Object.keys(NATURE_TRUNKS);
  for (let i = 0; i < 500; i++) {
    const especie = especies[i % especies.length];
    const a = [u(-330, 330), u(-330, 330), u(0.5, 1.6), u(0, Math.PI * 2)];
    const t = natureTrunk(especie, ...a);
    lineas.push(`tronco ${especie} ${a.map(bits).join(' ')} = ${[t.x, t.z, t.r].map(bits).join(' ')}`);
  }
  for (let i = 0; i < 500; i++) {
    const a = [u(-330, 330), u(-330, 330), u(0.5, 1.6), rng() < 0.3 ? Math.round(u(-4, 4)) * (Math.PI / 2) : u(-7, 7)];
    const b = fallenLogBox(...a);
    lineas.push(`caido ${a.map(bits).join(' ')} = ${[b.cx, b.cz, b.halfLong, b.halfWide, b.yaw, b.top].map(bits).join(' ')}`);
  }
  const terreno = buildTerrain(202699);
  const h = terreno.getTerrainHeightAt;
  for (let i = 0; i < 500; i++) {
    const x = u(-330, 330);
    const z = u(-330, 330);
    const r = u(0.2, 3);
    const gy = rng() < 0.5 ? h(x + u(-1, 1), z + u(-1, 1)) : u(0, 60);
    lineas.push(`base ${[x, z, r, gy].map(bits).join(' ')} = ${bits(trunkBaseY(h, { x, z, r }, gy))}`);
  }
  escribir('formas.txt', lineas);
}

/** La casa se repone cuando queda menos de un tercio en pie: así se prueban muros enteros y ruinas. */
function derrumbe() {
  const lineas = [];
  for (const h of generateMap(202699, 'cocora').destructibleHouses) {
    const rng = createRNG(h.id + 1);
    const todas = [...h.cells.values()];
    for (let i = 0; i < 500; i++) {
      let enteras = todas.filter((c) => !c.destroyed);
      if (enteras.length * 3 < todas.length) {
        for (const c of todas) c.destroyed = false;
        enteras = todas;
      }
      const rotas = Array.from({ length: 1 + Math.floor(rng() * 4) }, () => enteras[Math.floor(rng() * enteras.length)].c);
      markCellsDestroyed(h, rotas);
      const caen = findUnsupportedCells(h);
      markCellsDestroyed(h, caen);
      const p = [h.x + (rng() - 0.5) * 24, h.y + (rng() - 0.2) * 12, h.z + (rng() - 0.5) * 24];
      const d = distanceToCell(todas[Math.floor(rng() * todas.length)], ...p);
      lineas.push(`${h.id} ${rotas.join(',')} ${caen.join(',') || '-'} ${bits(d)}`);
    }
  }
  escribir('derrumbe.txt', lineas);
}

const MODOS = { rio, terreno, nivelar, espacial, estructuras, formas, props, mapa, derrumbe };
const pedidos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!pedidos.length || pedidos.some((m) => !(m in MODOS))) {
  console.error(`uso: node tools/rust/vectoresValle.mjs ${Object.keys(MODOS).join('|')} [...]`);
  process.exit(2);
}
for (const m of pedidos) MODOS[/** @type {keyof typeof MODOS} */ (m)]();
