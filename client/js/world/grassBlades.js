// client/js/world/grassBlades.js
// PRUEBA: pasto de hojas sueltas, solo con ?pasto=hojas en la dirección (?pasto=hojas:60 cambia el radio, en metros).
// Reemplaza las matas de tarjetas de groundCover.js cerca del jugador: el material de las matas abre ahí un hueco
// (materials.js, `hole`) y de ahí en adelante siguen ellas, con un tramo en que se cruzan. Las flores no cambian.
// - Mapa de pasto: en una rejilla de 50 cm se anota qué pasto crece (ninguno, bajo, medio o alto) y la altura del suelo.
//   Dónde puede crecer lo decide groundCover.canGrowAt, lo mismo que para las matas.
// - Hojas: una por cada punto de una rejilla fina, corrida al azar dentro de su casilla. Cada hoja es una instancia
//   (raíz, alto, giro, doblez y un número al azar); la curva, el ancho y el viento los calcula el sombreador.
// - Cerca, cada hoja tiene 15 puntos; lejos, 7 y se dibuja solo una parte. Desde la mitad del radio se van por manchas
//   y toman el tono y el alto de las matas, que empiezan a salir ahí mismo: la unión no se ve como un borde.
// - Por bloques de 8 m armados poco a poco, como groundCover.js. No proyectan sombra. Solo dibujo: mismo resultado
//   para todos con la misma semilla.

import * as THREE from 'three';
import { SURFACE, WORLD_HALF, createRNG } from '/shared/mapData.js';
import { trailBranchAt } from './trailBranches.js';
import { spreadOrder } from './groundCover.js';

const TILE = 8;
const NODE = 0.5; // paso del mapa de pasto (m)
const NODES = TILE / NODE + 1;
const DEFAULT_RADIUS = 45;
const NEAR_RADIUS = 18; // hasta aquí, hojas de 15 puntos y todas
const FAR_SHARE = 0.5; // parte de las hojas que se dibuja lejos
const DEFAULT_SPACING = 0.16; // una hoja por casilla de este lado (m): ~39 por m²
const KEEP_MARGIN = 24;
const BUILD_BUDGET_MS = 2;
const MAX_GROUND_CLEARANCE = 45;

export const GRASS_NONE = 0;
export const GRASS_LOW = 1;
export const GRASS_MID = 2;
export const GRASS_HIGH = 3;
/** Alto medio de la hoja de cada tipo (m). */
export const GRASS_HEIGHT = Object.freeze([0, 0.2, 0.4, 0.72]);

/**
 * Radio pedido en la dirección (m), o 0: el pasto de siempre. En el móvil no hay.
 * @param {string} [search]
 * @param {boolean} [mobile]
 */
export function grassBladesRadius(search = globalThis.location?.search || '', mobile = false) {
  const m = /^hojas(?::(\d+))?$/.exec(new URLSearchParams(search).get('pasto') || '');
  if (!m || mobile) return 0;
  return Math.max(12, Math.min(90, Number(m[1]) || DEFAULT_RADIUS));
}

/**
 * Qué pasto crece en un punto donde puede crecer.
 * @param {number} surface SURFACE del suelo
 * @param {number} trailWeight cuánto pesa ahí un ramal de camino (0..1)
 * @param {number} patch ruido suave 0..1: manchas de pasto más alto
 */
export function grassTypeAt(surface, trailWeight, patch) {
  if (trailWeight > 0.12 || surface === SURFACE.COFFEE_TERRACE) return GRASS_LOW;
  if (surface === SURFACE.GRASS_MOUNTAIN) return patch > 0.6 ? GRASS_MID : GRASS_LOW;
  return patch > 0.62 ? GRASS_HIGH : patch > 0.25 ? GRASS_MID : GRASS_LOW;
}

function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Ruido suave 0..1 (manchas de unos `size` metros), igual para todos con la misma semilla. */
export function patchNoise(x, z, seed, size = 11) {
  const fx = x / size;
  const fz = z / size;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/**
 * Hoja de `points` puntos: pares a lo largo y la punta. position.x = lado (−1, +1; 0 en la punta), position.y = tramo
 * (0 raíz, 1 punta). El sombreador la pone en su sitio.
 * @param {number} points impar: 15 cerca, 7 lejos
 */
export function createBladeGeometry(points) {
  const pairs = (points - 1) / 2;
  const pos = [];
  const idx = [];
  for (let i = 0; i < pairs; i++) {
    const t = i / pairs;
    pos.push(-1, t, 0, 1, t, 0);
  }
  pos.push(0, 1, 0);
  for (let i = 0; i < pairs - 1; i++) {
    const o = i * 2;
    idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  }
  const o = (pairs - 1) * 2;
  idx.push(o, o + 1, o + 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = pos.length / 3;
  const normal = new Float32Array(n * 3);
  const color = new Float32Array(n * 3).fill(1);
  for (let i = 0; i < n; i++) normal[i * 3 + 1] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Lo que comparten el sombreador de las hojas y el hueco de las matas: dónde está el jugador, hasta dónde llegan las
 * hojas y el radio del hueco (0 = sin hueco: las matas de siempre).
 * @param {number} radius
 */
export function createBladeUniforms(radius) {
  return {
    uViewer: { value: new THREE.Vector3() },
    uRadius: { value: radius },
    uHole: { value: radius },
    // Unión con las matas: tono que toman las hojas lejanas y cuánto crecen (afinados a ojo con las capturas)
    uFarTint: { value: new THREE.Vector3(0.6, 0.76, 0.56) },
    uFarGrow: { value: 0.45 }
  };
}

/**
 * Material de las hojas: toon, por las dos caras, sin transparencia. La forma sale de los atributos de la instancia.
 * @param {{ value: number }} windUniform reloj del viento del mundo
 * @param {THREE.Texture | null} gradientMap
 * @param {{ uViewer: { value: THREE.Vector3 }, uRadius: { value: number } }} uniforms
 */
export function createBladeMaterial(windUniform, gradientMap, uniforms) {
  const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'grass-blades';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uViewer = uniforms.uViewer;
    shader.uniforms.uRadius = uniforms.uRadius;
    shader.uniforms.uFarTint = uniforms.uFarTint;
    shader.uniforms.uFarGrow = uniforms.uFarGrow;
    shader.vertexShader =
      `uniform float uWindTime;\nuniform vec3 uViewer;\nuniform float uRadius;\nuniform vec3 uFarTint;\nuniform float uFarGrow;\nattribute vec3 aRoot;\nattribute vec4 aShape;\n` +
      shader.vertexShader
        .replace(
          '#include <color_vertex>',
          `#include <color_vertex>
          // Raíz oscura, punta clara, y cada hoja con su tono
          float bladeT = position.y;
          vec3 bladeBase = vec3(0.13, 0.36, 0.12);
          vec3 bladeTip = mix(vec3(0.45, 0.72, 0.24), vec3(0.62, 0.78, 0.30), aShape.w);
          vColor.rgb = mix(bladeBase, bladeTip, bladeT * (0.55 + 0.45 * bladeT)) * (0.9 + 0.2 * fract(aShape.w * 7.31));
          // Hacia donde siguen las matas, las hojas toman su tono (más oscuro y menos amarillo)
          float bladeDist = distance(aRoot.xz, uViewer.xz);
          float bladeFar = smoothstep(uRadius * 0.35, uRadius * 0.8, bladeDist);
          vColor.rgb *= mix(vec3(1.0), uFarTint, bladeFar);`
        )
        .replace(
          '#include <begin_vertex>',
          `
          // Lejos crecen hacia el alto de una mata y no se van todas a la vez: desaparecen por manchas de 90 cm, cada
          // una a su distancia, así que las que quedan se ven como matas sueltas antes de que sigan las de verdad
          float bladeH = aShape.x * (1.0 + uFarGrow * bladeFar);
          float patchR = fract(sin(dot(floor(aRoot.xz / 0.9), vec2(12.9898, 78.233))) * 43758.5453);
          float goneAt = uRadius * (0.5 + 0.5 * (0.8 * patchR + 0.2 * aShape.w));
          bladeH *= 1.0 - smoothstep(goneAt - uRadius * 0.1, goneAt, bladeDist);
          vec2 bladeDir = vec2(sin(aShape.y), cos(aShape.y));
          // Viento: una ola ancha que recorre el prado y un temblor propio de cada hoja
          float wave = sin(uWindTime * 1.3 + aRoot.x * 0.11 + aRoot.z * 0.09);
          float flutter = sin(uWindTime * 3.1 + aRoot.x * 1.7 + aRoot.z * 1.3 + aShape.w * 6.283);
          vec2 windPush = vec2(0.8, 0.6) * (wave * 0.22 + flutter * 0.05) * bladeH;
          float lean = aShape.z;
          // Curva: la hoja sale derecha de la raíz y se va doblando hacia donde se inclina (más cerca de la punta)
          float t2 = bladeT * bladeT;
          vec2 bend = (bladeDir * lean * bladeH + windPush) * t2;
          float rise = bladeH * bladeT * (1.0 - 0.32 * lean * lean * bladeT);
          float halfW = (0.016 + 0.014 * fract(aShape.w * 3.17)) * (1.0 - t2 * 0.85) * min(1.0, bladeH * 6.0);
          // Lejos, la hoja mide menos de un píxel y el prado se ve como granos: se ensancha con la distancia
          halfW *= 1.0 + bladeDist * 0.06;
          vec2 sideDir = vec2(bladeDir.y, -bladeDir.x);
          vec3 transformed = aRoot + vec3(bend.x + sideDir.x * position.x * halfW, rise, bend.y + sideDir.y * position.x * halfW);
          `
        );
  };
  return mat;
}

export class GrassBlades {
  /**
   * @param {THREE.Scene} scene
   * @param {any} cover GroundCover del mundo: dice dónde crece pasto (canGrowAt) y en qué mapa
   * @param {{ value: number }} windUniform
   * @param {THREE.Texture | null} gradientMap
   * @param {ReturnType<typeof createBladeUniforms>} uniforms los mismos que lleva el material de las matas
   * @param {number} [spacing] lado de la casilla de cada hoja (m)
   */
  constructor(scene, cover, windUniform, gradientMap, uniforms, spacing = DEFAULT_SPACING) {
    this.cover = cover;
    this.radius = uniforms.uRadius.value;
    this.spacing = spacing;
    this.group = new THREE.Group();
    this.group.name = 'grassBlades';
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
    this.uniforms = uniforms;
    this.material = createBladeMaterial(windUniform, gradientMap, this.uniforms);
    this.nearBlade = createBladeGeometry(15);
    this.farBlade = createBladeGeometry(7);
    this.tiles = new Map();
    this.building = null;
    this.seed = 0;
    /** Lo que se está dibujando (para medir): hojas y triángulos del último fotograma. */
    this.stats = { tiles: 0, blades: 0, triangles: 0 };
    this.enabled = true;

    // Malla oculta de una hoja: el precalentado de sombreadores compila el programa antes del primer bloque
    const proto = new THREE.Mesh(this.instanced(this.nearBlade, new Float32Array(3), new Float32Array(4), 1), this.material);
    proto.visible = false;
    proto.receiveShadow = true;
    proto.frustumCulled = false;
    this.group.add(proto);
  }

  /** Geometría instanciada: la hoja `blade` repetida con los atributos dados (compartidos entre cerca y lejos). */
  instanced(blade, roots, shapes, count) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = blade.index;
    for (const name of ['position', 'normal', 'color']) geo.setAttribute(name, blade.attributes[name]);
    geo.setAttribute('aRoot', roots.isInstancedBufferAttribute ? roots : new THREE.InstancedBufferAttribute(roots, 3));
    geo.setAttribute('aShape', shapes.isInstancedBufferAttribute ? shapes : new THREE.InstancedBufferAttribute(shapes, 4));
    geo.instanceCount = count;
    return geo;
  }

  /** Para comparar en caliente (tools/perf/pasto_ab.mjs): apagadas, vuelven las matas de siempre. */
  setEnabled(on) {
    this.enabled = Boolean(on);
    this.uniforms.uHole.value = this.enabled ? this.radius : 0;
  }

  reset(seed) {
    for (const t of this.tiles.values()) this.disposeTile(t);
    this.tiles.clear();
    this.building = null;
    this.seed = seed;
  }

  disposeTile(tile) {
    if (!tile.mesh) return;
    this.group.remove(tile.mesh);
    tile.near.dispose();
    tile.far.dispose();
  }

  /** Arma un bloque por pasos: primero su mapa de pasto, fila por fila, y luego las hojas. */
  *buildTile(tx, tz) {
    const cover = this.cover;
    const map = cover.map;
    const x0 = tx * TILE - WORLD_HALF;
    const z0 = tz * TILE - WORLD_HALF;
    // Mapa de pasto del bloque: por nudo, el alto del pasto que crece ahí (0 = ninguno) y la altura del suelo
    const tall = new Float32Array(NODES * NODES);
    const ground = new Float32Array(NODES * NODES);
    let any = false;
    for (let iz = 0; iz < NODES; iz++) {
      for (let ix = 0; ix < NODES; ix++) {
        const x = x0 + ix * NODE;
        const z = z0 + iz * NODE;
        const h = cover.canGrowAt(x, z);
        if (h === -Infinity) continue;
        const type = grassTypeAt(map.getSurfaceAt(x, z), trailBranchAt(map, x, z).weight, patchNoise(x, z, this.seed));
        tall[iz * NODES + ix] = GRASS_HEIGHT[type];
        ground[iz * NODES + ix] = h;
        any = true;
      }
      yield;
    }
    const tile = { tx, tz, cx: x0 + TILE / 2, cz: z0 + TILE / 2, mesh: null, near: null, far: null, total: 0, isNear: false };
    if (!any) return tile;

    const rng = createRNG(this.seed * 17 + (tx + 300) * 9973 + (tz + 300) * 130363);
    const cells = Math.round(TILE / this.spacing);
    const step = TILE / cells;
    const data = [];
    let minY = Infinity;
    let maxY = -Infinity;
    for (let cz = 0; cz < cells; cz++) {
      for (let cx = 0; cx < cells; cx++) {
        // La hoja de este punto de la rejilla, corrida al azar dentro de su casilla
        const lx = (cx + rng()) * step;
        const lz = (cz + rng()) * step;
        const yaw = rng() * Math.PI * 2;
        const leanR = rng();
        const sizeR = rng();
        const rnd = rng();
        const fx = Math.min(NODES - 1.001, lx / NODE);
        const fz = Math.min(NODES - 1.001, lz / NODE);
        const ix = Math.floor(fx);
        const iz = Math.floor(fz);
        const o = iz * NODES + ix;
        const t00 = tall[o];
        const t10 = tall[o + 1];
        const t01 = tall[o + NODES];
        const t11 = tall[o + NODES + 1];
        // Solo donde los cuatro nudos de alrededor tienen pasto: deja medio metro limpio junto a muros y caminos
        if (t00 === 0 || t10 === 0 || t01 === 0 || t11 === 0) continue;
        const u = fx - ix;
        const v = fz - iz;
        const lerp2 = (a, b, c, d) => a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
        const height = lerp2(t00, t10, t01, t11) * (0.7 + 0.6 * sizeR);
        const y = lerp2(ground[o], ground[o + 1], ground[o + NODES], ground[o + NODES + 1]) - 0.03;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        data.push(x0 + lx, y, z0 + lz, height, yaw, 0.25 + leanR * 0.75, rnd);
      }
      if (cz % 8 === 7) yield;
    }
    const n = data.length / 7;
    if (n === 0) return tile;
    // (orden repartido: cualquier principio de la lista cubre todo el bloque, así lejos se dibuja solo una parte)
    const roots = new Float32Array(n * 3);
    const shapes = new Float32Array(n * 4);
    const at = spreadOrder(n);
    for (let i = 0; i < n; i++) {
      const s = at(i) * 7;
      roots.set(data.slice(s, s + 3), i * 3);
      shapes.set(data.slice(s + 3, s + 7), i * 4);
    }
    const rootAttr = new THREE.InstancedBufferAttribute(roots, 3);
    const shapeAttr = new THREE.InstancedBufferAttribute(shapes, 4);
    tile.near = this.instanced(this.nearBlade, rootAttr, shapeAttr, n);
    tile.far = this.instanced(this.farBlade, rootAttr, shapeAttr, Math.ceil(n * FAR_SHARE));
    const sphere = new THREE.Sphere(new THREE.Vector3(tile.cx, (minY + maxY) / 2, tile.cz), Math.hypot(TILE * 0.71, (maxY - minY) / 2) + 1.2);
    tile.near.boundingSphere = sphere;
    tile.far.boundingSphere = sphere;
    tile.total = n;
    tile.mesh = new THREE.Mesh(tile.far, this.material);
    tile.mesh.matrixAutoUpdate = false;
    tile.mesh.castShadow = false;
    tile.mesh.receiveShadow = true;
    tile.mesh.visible = false;
    this.group.add(tile.mesh);
    return tile;
  }

  /** Una vez por fotograma, con la posición del jugador. */
  update(viewer) {
    const cover = this.cover;
    const on = Boolean(this.enabled && viewer && cover.map && !cover.disabled && cover.map.kind !== 'flat');
    this.group.visible = on;
    if (viewer) this.uniforms.uViewer.value.set(viewer.x, viewer.y, viewer.z);
    if (!on) return;
    const map = cover.map;
    const radius = this.radius;
    const nearGround = viewer.y - map.getTerrainHeightAt(viewer.x, viewer.z) < MAX_GROUND_CLEARANCE;

    if (nearGround) {
      const until = performance.now() + BUILD_BUDGET_MS;
      const work = () => {
        while (this.building) {
          const r = this.building.steps.next();
          if (r.done) {
            this.tiles.set(this.building.key, r.value);
            this.building = null;
          }
          if (performance.now() >= until) return false;
        }
        return true;
      };
      const ctx = Math.floor((viewer.x + WORLD_HALF) / TILE);
      const ctz = Math.floor((viewer.z + WORLD_HALF) / TILE);
      const span = Math.ceil(radius / TILE) + 1;
      const maxTile = Math.ceil((WORLD_HALF * 2) / TILE) - 1;
      let time = work();
      for (let ring = 0; ring <= span && time; ring++) {
        for (let dz = -ring; dz <= ring && time; dz++) {
          for (let dx = -ring; dx <= ring && time; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
            const tx = ctx + dx;
            const tz = ctz + dz;
            if (tx < 0 || tz < 0 || tx > maxTile || tz > maxTile) continue;
            const key = tx * 4096 + tz;
            if (this.tiles.has(key)) continue;
            const cx = tx * TILE - WORLD_HALF + TILE / 2;
            const cz = tz * TILE - WORLD_HALF + TILE / 2;
            if (Math.hypot(cx - viewer.x, cz - viewer.z) > radius + TILE) continue;
            this.building = { key, steps: this.buildTile(tx, tz) };
            time = work();
          }
        }
      }
    }

    const stats = this.stats;
    stats.tiles = stats.blades = stats.triangles = 0;
    for (const [key, tile] of this.tiles) {
      const d = Math.hypot(tile.cx - viewer.x, tile.cz - viewer.z);
      if (d > radius + KEEP_MARGIN) {
        this.disposeTile(tile);
        this.tiles.delete(key);
        continue;
      }
      if (!tile.mesh) continue;
      const visible = nearGround && d < radius + TILE * 0.71;
      tile.mesh.visible = visible;
      if (!visible) continue;
      // (margen para que un bloque en el límite no alterne entre los dos modelos)
      const near = d < NEAR_RADIUS + (tile.isNear ? 2 : 0);
      if (near !== tile.isNear) {
        tile.isNear = near;
        tile.mesh.geometry = near ? tile.near : tile.far;
      }
      const count = tile.mesh.geometry.instanceCount;
      stats.tiles++;
      stats.blades += count;
      stats.triangles += count * (near ? 13 : 5);
    }
  }
}
