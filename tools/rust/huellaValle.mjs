// tools/rust/huellaValle.mjs
// Huella canónica de un valor de JS, igual a la que escribe rust/cocora-map/src/huella.rs (docs/MIGRACION_RUST.md,
// «Fase 1c-1»): una línea por hoja, `<ruta> <tipo> <valor>`, con las claves ordenadas y los números como los 64 bits
// del double en hexadecimal. También el formato binario de los datos horneados (rust/cocora-map/datos/*.bin).
//
//   node tools/rust/huellaValle.mjs muestras  valores de prueba del formato → tests/data/huella_muestras.txt
//   node tools/rust/huellaValle.mjs datos     huella de los datos de las estructuras → tests/data/datos_estructuras.txt
//
// Tipos de línea: n número, s texto (JSON), b booleano (0/1), z null, o objeto vacío, a arreglo vacío,
// t arreglo tipado (`t f32|u8|i32 <sha256 de los bytes>`). Un Map se escribe como objeto (clave en texto).

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ERA_COLLISION_PROXY } from '../../shared/map/eraCollisionProxy.data.js';
import { CASAS_3D } from '../../shared/map/casas3d.data.js';
import { PUENTES_3D } from '../../shared/map/puentes3d.data.js';
import { EVENTOS_3D } from '../../shared/map/eventos3d.data.js';
import { createRNG, getRiverCenterWorldX } from '../../shared/math.js';

const DATOS = fileURLToPath(new URL('../../rust/cocora-map/tests/data/', import.meta.url));

const vista = new DataView(new ArrayBuffer(8));
/** Bits del double en hexadecimal (16 dígitos). @param {number} x */
export const bits = (x) => {
  vista.setFloat64(0, x);
  return vista.getBigUint64(0).toString(16).padStart(16, '0');
};

/** SHA-256 en hexadecimal de unos bytes. @param {ArrayBufferView} v */
const shaBytes = (v) => createHash('sha256').update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)).digest('hex');

/** SHA-256 de las líneas unidas con `\n`. @param {string[]} lineas */
export const shaLineas = (lineas) => {
  const h = createHash('sha256');
  for (let i = 0; i < lineas.length; i++) h.update(i ? '\n' + lineas[i] : lineas[i]);
  return h.digest('hex');
};

const TIPADOS = new Map([
  [Float32Array, 'f32'],
  [Uint8Array, 'u8'],
  [Int32Array, 'i32'],
  [Uint32Array, 'u32']
]);

/**
 * Líneas de la huella de `valor`, con `ruta` como prefijo.
 * @param {any} valor @param {string} [ruta] @param {string[]} [out]
 * @returns {string[]}
 */
export function huella(valor, ruta = '', out = []) {
  const hijo = (k) => (ruta ? `${ruta}.${k}` : k);
  if (valor === null) out.push(`${ruta} z`);
  else if (typeof valor === 'number') out.push(`${ruta} n ${bits(valor)}`);
  else if (typeof valor === 'string') out.push(`${ruta} s ${JSON.stringify(valor)}`);
  else if (typeof valor === 'boolean') out.push(`${ruta} b ${valor ? 1 : 0}`);
  else if (Array.isArray(valor)) {
    if (!valor.length) out.push(`${ruta} a`);
    for (let i = 0; i < valor.length; i++) {
      if (valor[i] === undefined) throw new Error(`${ruta}[${i}] es undefined`);
      huella(valor[i], `${ruta}[${i}]`, out);
    }
  } else if (ArrayBuffer.isView(valor)) {
    const tipo = TIPADOS.get(/** @type {any} */ (valor).constructor);
    if (!tipo) throw new Error(`${ruta}: arreglo tipado sin formato (${valor.constructor.name})`);
    out.push(`${ruta} t ${tipo} ${shaBytes(valor)}`);
  } else if (valor instanceof Map) {
    const claves = [...valor.keys()].map(String);
    if (new Set(claves).size !== claves.length) throw new Error(`${ruta}: claves repetidas en el Map`);
    const porClave = new Map([...valor].map(([k, v]) => [String(k), v]));
    if (!claves.length) out.push(`${ruta} o`);
    for (const k of claves.sort()) huella(porClave.get(k), hijo(k), out);
  } else if (typeof valor === 'object') {
    const claves = Object.keys(valor).filter((k) => valor[k] !== undefined).sort();
    if (!claves.length) out.push(`${ruta} o`);
    for (const k of claves) huella(valor[k], hijo(k), out);
  } else throw new Error(`${ruta}: no se sabe escribir ${typeof valor}`);
  return out;
}

/**
 * SHA de la huella de cada clave de `obj` (las que no son undefined).
 * @param {Record<string, any>} obj @param {string[]} [claves]
 * @returns {Record<string, string>}
 */
export function huellaPorSeccion(obj, claves = Object.keys(obj)) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const k of claves) if (obj[k] !== undefined) out[k] = shaLineas(huella(obj[k], k));
  return out;
}

/** Claves del ctx que se comparan al salir de las estructuras (y en cada etapa, las que ya existen). */
export const CLAVES_ESTRUCTURAS = Object.freeze([
  'heightGrid', 'surfaceGrid', 'surfaceHeights', 'colliders', 'exclusion', 'lootSpawns', 'caves', 'bridges',
  'logPiles', 'ruins', 'eraStructures', 'destructibleHouses', 'doors', 'windows', 'cocoraMonument',
  'helicopterWreck', 'christmasTree', 'blastCrater', 'craterX', 'craterZ', 'craterInnerR', 'fixedEraStructures'
]);

/**
 * Lo que se compara del ctx de buildTerrain + buildStructuresSteps. Los índices espaciales van por su contenido:
 * los colisionadores en orden y la rejilla de exclusión por celdas.
 * @param {any} ctx
 */
export function seccionesEstructuras(ctx) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of CLAVES_ESTRUCTURAS) out[k] = ctx[k];
  out.colliders = ctx.colliders.allColliders;
  out.exclusion = { buckets: ctx.exclusion.buckets, large: ctx.exclusion.large };
  return out;
}

/** Las listas de `props` que devuelve buildProps (shared/map/props.js), en el orden de JS. */
export const LISTAS_PROPS = Object.freeze([
  'waxPalms', 'cloudTrees', 'stealthBushes', 'coffeeBushes', 'ferns', 'tallGrass', 'boulders', 'riverCobbles',
  'riverFoam', 'stoneWalls', 'coffeeSacks', 'barrels', 'woodenCarts', 'fences', 'fallenLogs', 'parkBenchesRustic',
  'parkBenchesModern', 'equestrianTrails', 'mossyPaths', 'stoneSteps', 'streetlightsMountain', 'streetlightsTwin',
  'streetlightsLantern', 'jungleTrees', 'junglePalms', 'guadua', 'plantains'
]);

/**
 * Lo que se compara al salir de buildProps: el índice de colisión, las rejillas de exclusión y de arbustos de sigilo,
 * la malla de alturas (los props no la tocan), la fauna y una sección `props.<lista>` por lista. Falla si `props`
 * trae una lista que no está en LISTAS_PROPS.
 * @param {any} ctx @param {Record<string, any[]>} props
 */
export function seccionesProps(ctx, props) {
  const extra = Object.keys(props).filter((k) => !LISTAS_PROPS.includes(k));
  if (extra.length) throw new Error(`props trae listas nuevas: ${extra.join(', ')} (agrégalas a LISTAS_PROPS y a Rust)`);
  /** @type {Record<string, any>} */
  const out = {
    heightGrid: ctx.heightGrid,
    colliders: ctx.colliders.allColliders,
    exclusion: { buckets: ctx.exclusion.buckets, large: ctx.exclusion.large },
    stealthBushGrid: { buckets: ctx.stealthBushGrid.buckets, large: ctx.stealthBushGrid.large },
    wildlifeSpawns: ctx.wildlifeSpawns
  };
  for (const k of LISTAS_PROPS) out[`props.${k}`] = props[k];
  return out;
}

/**
 * Claves de datos del mapa del Valle (las de assembleMap en shared/mapGen.js, más mapId de generateMap). Las que son
 * función no se comparan como datos: las consultas van en `consultasMapa`.
 */
export const CLAVES_MAPA = Object.freeze([
  'seed', 'mapId', 'heightGrid', 'surfaceGrid', 'surfaceHeights', 'landmarks', 'mountainPeaks', 'trailSegments',
  'riverCrossings', 'buildings', 'eraStructures', 'destructibleHouses', 'ruinedHouses', 'caves', 'bridges', 'ruins',
  'logPiles', 'doors', 'windows', 'interiorItems', 'cocoraMonument', 'helicopterWreck', 'christmasTree', 'blastCrater',
  'salentoTown', 'props', 'lootSpawns', 'wildlifeSpawns', 'colliders', 'exclusion'
]);
/** La del campo de pruebas (tools/rust/vectoresPlano.mjs). En el Valle falta, y una clave que falta no deja sección. */
const CLAVE_PLANO = 'kind';

/**
 * Secciones del mapa armado: cada clave de CLAVES_MAPA, con los índices espaciales por su contenido y `props` partido
 * en `props.<lista>`. Falla si el mapa trae un dato que no está en CLAVES_MAPA o una lista que no está en LISTAS_PROPS.
 * @param {any} map
 */
export function seccionesMapa(map) {
  const extra = Object.keys(map).filter((k) => typeof map[k] !== 'function' && k !== CLAVE_PLANO && !CLAVES_MAPA.includes(k));
  if (extra.length) throw new Error(`el mapa trae datos nuevos: ${extra.join(', ')} (agrégalos a CLAVES_MAPA y a Rust)`);
  const listas = Object.keys(map.props).filter((k) => !LISTAS_PROPS.includes(k));
  if (listas.length) throw new Error(`props trae listas nuevas: ${listas.join(', ')} (agrégalas a LISTAS_PROPS y a Rust)`);
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of [...CLAVES_MAPA, CLAVE_PLANO]) if (k !== 'props') out[k] = map[k];
  out.colliders = map.colliders.allColliders;
  out.exclusion = { buckets: map.exclusion.buckets, large: map.exclusion.large };
  for (const k of LISTAS_PROPS) out[`props.${k}`] = map.props[k];
  return out;
}

/**
 * Respuestas de las consultas del mapa (rust/cocora-map/src/mapa.rs, `Mapa::consultas`, genera los mismos puntos):
 * 50 en el centro exacto de colisionadores al azar, 2.950 mezclando colisionadores, arbustos de sigilo, el río y
 * puntos sueltos, y 500 de `getBlock`. Sin arbustos (campo de pruebas), los suyos pasan a ser del río.
 * @param {any} map
 * @returns {string[]}
 */
export function consultasMapa(map) {
  const rng = createRNG(20261224);
  const u = (a, b) => a + (b - a) * rng();
  const flag = (b) => (b ? '1' : '0');
  const cols = map.colliders.allColliders;
  const hayArbustos = map.props.stealthBushes.length > 0;
  const centro = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);
  /** @type {string[]} */
  const lineas = [];
  const consulta = (wx, wy, wz) => {
    const f = map.getFloorBelowY(wx, wy, wz);
    const t = map.getTopSolidY(wx, wz);
    const a = map.isInWater(wx, wy, wz);
    const b = map.isConcealedInBush(wx, wz);
    const s = map.findSafeLootPlacement(wx, wy, wz);
    lineas.push(
      `consulta ${[wx, wy, wz].map(bits).join(' ')} = ${[f, t].map(bits).join(' ')} ${flag(a)} ${flag(b)} ` +
        `${[s.x, s.y, s.z].map(bits).join(' ')} ${flag(s.onFlatStructure)}`
    );
  };
  // Centros exactos: el eje del cilindro (distancia 0) y el interior de la caja
  for (let i = 0; i < 50; i++) {
    const c = cols[Math.floor(rng() * cols.length)];
    const [cx, cz] = centro(c);
    consulta(cx, c.maxY - 0.5, cz);
  }
  for (let i = 0; i < 2950; i++) {
    const t = rng();
    if (t < 0.45) {
      const c = cols[Math.floor(rng() * cols.length)];
      const [cx, cz] = centro(c);
      consulta(cx + u(-2, 2), c.maxY + u(-1.5, 0.5), cz + u(-2, 2));
    } else if (t < 0.6 && hayArbustos) {
      const b = map.props.stealthBushes[Math.floor(rng() * map.props.stealthBushes.length)];
      consulta(b.x + u(-1.6, 1.6), b.y + u(-0.5, 1), b.z + u(-1.6, 1.6));
    } else if (t < 0.75) {
      const wz = u(-330, 330);
      consulta(getRiverCenterWorldX(wz) + u(-25, 25), u(9, 15), wz);
    } else {
      consulta(u(-330, 330), u(-5, 80), u(-330, 330));
    }
  }
  for (let i = 0; i < 500; i++) {
    const gx = Math.floor(rng() * 322) - 1;
    const gy = Math.floor(rng() * 4);
    const gz = Math.floor(rng() * 322) - 1;
    lineas.push(`bloque ${gx} ${gy} ${gz} = ${map.getBlock(gx, gy, gz)}`);
  }
  return lineas;
}

/**
 * Hash del mapa entero: SHA de las líneas `<clave> <sha>` ordenadas por clave (incluye `consultas`).
 * @param {Record<string, string>} shas
 */
export const hashMapa = (shas) =>
  shaLineas(
    Object.keys(shas)
      .sort()
      .map((k) => `${k} ${shas[k]}`)
  );

// ---------------------------------------------------------------------------------------------------------------
// Formato binario de los datos horneados (lo lee rust/cocora-map/src/datos.rs). Little-endian, cabecera "CCVALLE1" y
// un valor: 0 null, 1 false, 2 true, 3 f64, 4 texto (u32 + UTF-8), 5 arreglo (u32 + valores), 6 objeto (u32 +
// pares texto/valor, en el orden de JS), 7 enteros i16, 8 enteros i32, 9 números f64 (u32 + elementos).

export const CABECERA_DATOS = 'CCVALLE1';

/** @param {any} valor @returns {Buffer} */
export function codificarDatos(valor) {
  /** @type {Buffer[]} */
  const partes = [Buffer.from(CABECERA_DATOS, 'latin1')];
  const u8 = (n) => partes.push(Buffer.from([n]));
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    partes.push(b);
  };
  const texto = (s) => {
    const b = Buffer.from(s, 'utf8');
    u32(b.length);
    partes.push(b);
  };
  const entero = (x, lo, hi) => Number.isInteger(x) && !Object.is(x, -0) && x >= lo && x <= hi;
  const escribir = (v) => {
    if (v === null) u8(0);
    else if (v === false) u8(1);
    else if (v === true) u8(2);
    else if (typeof v === 'number') {
      u8(3);
      const b = Buffer.alloc(8);
      b.writeDoubleLE(v);
      partes.push(b);
    } else if (typeof v === 'string') {
      u8(4);
      texto(v);
    } else if (Array.isArray(v)) {
      const numeros = v.length > 0 && v.every((x) => typeof x === 'number');
      if (numeros && v.every((x) => entero(x, -32768, 32767))) {
        u8(7);
        u32(v.length);
        const b = Buffer.alloc(2 * v.length);
        v.forEach((x, i) => b.writeInt16LE(x, 2 * i));
        partes.push(b);
      } else if (numeros && v.every((x) => entero(x, -2147483648, 2147483647))) {
        u8(8);
        u32(v.length);
        const b = Buffer.alloc(4 * v.length);
        v.forEach((x, i) => b.writeInt32LE(x, 4 * i));
        partes.push(b);
      } else if (numeros) {
        u8(9);
        u32(v.length);
        const b = Buffer.alloc(8 * v.length);
        v.forEach((x, i) => b.writeDoubleLE(x, 8 * i));
        partes.push(b);
      } else {
        u8(5);
        u32(v.length);
        v.forEach(escribir);
      }
    } else if (typeof v === 'object') {
      const claves = Object.keys(v).filter((k) => v[k] !== undefined);
      u8(6);
      u32(claves.length);
      for (const k of claves) {
        texto(k);
        escribir(v[k]);
      }
    } else throw new Error(`no se sabe codificar ${typeof v}`);
  };
  escribir(valor);
  return Buffer.concat(partes);
}

/** Los datos de las estructuras que se hornean a rust/cocora-map/datos/estructuras.bin. */
export const DATOS_ESTRUCTURAS = Object.freeze({
  proxy: ERA_COLLISION_PROXY,
  casas: CASAS_3D,
  puentes: PUENTES_3D,
  eventos: EVENTOS_3D
});

// ---------------------------------------------------------------------------------------------------------------

/** Valores de prueba del formato (rust/cocora-map/tests/huella_paridad.rs arma los mismos). */
export function muestras() {
  const meta = { era: 3, key: 'tienda' };
  const mapa = new Map([[10, 'diez'], [2, 'dos'], [-1, null]]);
  return {
    variado: {
      zeta: 1,
      alfa: [-0, null, {}, [], 'comillas " y tildes: ñandú', true, false],
      Mayus: 0.1,
      _bajo: Infinity,
      mapa,
      vacio: new Map(),
      tipado: new Float32Array([1.5, -0, 3.25]),
      bytes: new Uint8Array([0, 7, 255]),
      nada: undefined
    },
    caja: [
      { type: 'box', minX: -1.25, maxX: 2, minY: 0, maxY: 3.5, minZ: -400.125, maxZ: 1e-7, walkableTop: true, tag: 'era_structure', enabled: true, meta },
      { type: 'box', minX: 0, maxX: 1, minY: 0, maxY: 1, minZ: 0, maxZ: 1, walkableTop: false, tag: 'wall', enabled: true, meta }
    ],
    cilindro: { type: 'cylinder', x: 3, z: -4, r: 0.55, minY: 12.4, maxY: 16.6, walkableTop: false, tag: 'ruin_pillar', enabled: true, meta: null }
  };
}

const ENCABEZADO = `# node ${process.version} v8 ${process.versions.v8} ${process.platform} ${process.arch}`;
/** @param {string} nombre @param {string[]} lineas */
function escribirDatos(nombre, lineas) {
  writeFileSync(DATOS + nombre, [ENCABEZADO, ...lineas, ''].join('\n'));
  console.log(`${nombre}: ${lineas.length} líneas`);
}

const MODOS = {
  muestras() {
    const lineas = [];
    for (const [nombre, v] of Object.entries(muestras())) {
      lineas.push(`muestra ${nombre}`);
      huella(v, nombre, lineas);
    }
    escribirDatos('huella_muestras.txt', lineas);
  },
  datos() {
    const lineas = [];
    for (const [nombre, v] of Object.entries(DATOS_ESTRUCTURAS)) lineas.push(`seccion ${nombre} ${shaLineas(huella(v, nombre))}`);
    escribirDatos('datos_estructuras.txt', lineas);
  }
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pedidos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!pedidos.length || pedidos.some((m) => !(m in MODOS))) {
    console.error(`uso: node tools/rust/huellaValle.mjs ${Object.keys(MODOS).join('|')} [...]`);
    process.exit(2);
  }
  for (const m of pedidos) MODOS[/** @type {keyof typeof MODOS} */ (m)]();
}
