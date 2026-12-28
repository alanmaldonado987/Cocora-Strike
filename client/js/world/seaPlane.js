// client/js/world/seaPlane.js
// Mar abierto de un escenario en altamar (map.seaLevel): un disco hasta el horizonte con las texturas de agua del río. Si el
// mapa es un barco (map.ship), el agua y la espuma del casco corren de proa a popa (+Z) a velocidad de crucero y el
// horizonte se mece apenas: el barco parece navegar sin moverse. Todo es dibujo: ni choques ni posiciones cambian.

import * as THREE from 'three';
import { shipHalfWidthAt } from '/shared/map/scenarios/ship.js';
import { injectRealSea, injectRealWake } from './realWater.js';

/** Radio del mar (m): dentro del plano lejano de la cámara, como el paisaje del valle. */
const SEA_RADIUS = 1100;
/** Metros de mar que cubre una repetición de las texturas. */
const SEA_TILE = 14;
/** Velocidad del barco (m/s, unos 14 nudos). */
export const CRUISE_SPEED = 7;
/** Balanceo y cabeceo del horizonte (rad): ±0,12° y la mitad. */
const ROLL = (0.12 * Math.PI) / 180;
const ROLL_S = 9;
const PITCH_S = 13;
/** Espuma: altura sobre el agua (m), largo de una repetición (m) y hasta dónde llega por detrás de la popa. */
const FOAM_Y = 0.05;
const FOAM_TILE = 18;
const WAKE_M = 95;

/** Textura de espuma: hilos blancos rotos que se repiten a lo largo. Solo se usa su opacidad. */
function foamTexture() {
  const W = 128;
  const H = 256;
  const data = new Uint8Array(W * H * 4);
  // Ondas de periodo entero en las dos direcciones: la textura se repite sin costura
  const tau = Math.PI * 2;
  const wave = (u, v, a, b, p) => Math.sin(tau * (a * u + b * v) + p);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const v = y / H;
      const du = 0.05 * wave(u, v, 1, 2, 0.4) + 0.03 * wave(u, v, 3, 1, 2.1);
      const dv = 0.04 * wave(u, v, 2, 1, 1.3) + 0.02 * wave(u, v, 1, 5, 0.2);
      // Crestas finas donde varias ondas pasan por cero
      const r1 = 1 - Math.abs(wave(u + du, v + dv, 3, 2, 0));
      const r2 = 1 - Math.abs(wave(u - dv, v + du, 4, -3, 1.7));
      const r3 = 1 - Math.abs(wave(u + dv, v - du, 7, 5, 3.1));
      const patch = 0.55 + 0.45 * wave(u + du * 2, v, 1, 1, 0.9) * wave(u, v + dv * 2, 2, -1, 2.4);
      const k = 1.25 * Math.max(r1 ** 3, r2 ** 4, 0.8 * r3 ** 5) * patch + 0.4 * patch * patch;
      const i = (y * W + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.min(1, k));
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * Cinta de espuma (wake_foam): pegada al casco en la proa y los costados, y abierta en abanico detrás de la popa. La opacidad
 * de cada borde va en el color de los vértices.
 * @param {number} seaY
 */
function buildWake(seaY) {
  const pos = [];
  const uv = [];
  const col = [];
  const idx = [];
  /** Tira entre dos bordes: filas { z, x: [...], a: [...] } de dentro hacia fuera. */
  const strip = (rows, u0) => {
    const n = rows[0].x.length;
    const base = pos.length / 3;
    rows.forEach((r, i) => r.x.forEach((x, k) => {
      pos.push(x, seaY + FOAM_Y, r.z);
      uv.push(u0 + (x / FOAM_TILE) * 1.6, r.z / FOAM_TILE);
      col.push(1, 1, 1, r.a[k]);
      if (i && k) {
        const c = base + i * n + k;
        // Siempre mirando hacia arriba: en la otra cara la luz la dejaría negra
        if (x > r.x[k - 1]) idx.push(c, c - n, c - 1, c - 1, c - n, c - n - 1);
        else idx.push(c, c - 1, c - n, c - 1, c - n - 1, c - n);
      }
    }));
  };
  for (const s of [-1, 1]) {
    const rows = [];
    for (let z = -74; z <= 70; z += 2) {
      // La línea de agua va algo por dentro de la cubierta en la proa
      const hull = z < -68 ? 0 : Math.max(0, shipHalfWidthAt(z) - Math.max(0, (-38 - z) * 0.06));
      const t = (z + 74) / 144;
      // Ola de proa: fuerte y ancha al principio, y una franja delgada por los costados
      const bow = Math.exp(-(((z + 58) / 16) ** 2));
      const width = 2.4 + 6 * bow + 3.4 * t;
      const a = Math.min(1, (z + 74) / 6) * (0.7 + 0.3 * bow);
      rows.push({ z, x: [s * Math.max(0, hull - 0.8), s * (hull + width * 0.35), s * (hull + width)], a: [a, a * 0.8, 0] });
    }
    strip(rows, s * 0.37);
  }
  const rows = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const w = 17 + 15 * t;
    const a = (1 - t) ** 0.9;
    rows.push({ z: 69 + WAKE_M * t, x: [-w, -w * 0.72, -w * 0.3, 0, w * 0.3, w * 0.72, w], a: [0, a * 0.75, a * 0.6, a, a * 0.6, a * 0.75, 0] });
  }
  strip(rows, 0.11);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(idx);
  const mat = new THREE.MeshLambertMaterial({
    map: foamTexture(), vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8
  });
  const wake = new THREE.Mesh(geo, mat);
  wake.name = 'wake_foam';
  wake.renderOrder = 1;
  wake.userData.noCameraBlock = true;
  return wake;
}

/**
 * El mar del mapa, o null si el mapa no tiene (los de tierra). Con barco, `userData.sail(dt, t)` lo hace correr.
 * @param {{ seaLevel?: number, ship?: any }} map
 * @param {{ waterTexture: THREE.Texture, waterNormalTexture?: THREE.Texture | null }} textures
 * @returns {THREE.Mesh | null}
 */
export function buildSeaPlane(map, { waterTexture, waterNormalTexture }) {
  if (!Number.isFinite(map.seaLevel)) return null;
  const geo = new THREE.CircleGeometry(SEA_RADIUS, 64);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / SEA_TILE, pos.getZ(i) / SEA_TILE);
  geo.translate(0, map.seaLevel, 0);
  // Copias propias (misma imagen): su corrida es la del barco, no la del río
  const color = map.ship ? waterTexture.clone() : waterTexture;
  const normal = map.ship && waterNormalTexture ? waterNormalTexture.clone() : waterNormalTexture || null;
  if (map.ship) for (const t of [color, normal]) if (t) t.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({
    color: '#2c6d8c',
    map: color,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.12,
    metalness: 0.22
  });
  // Con los materiales realistas (REAL) el oleaje sale del shader: reloj y metros que ha corrido el mar hacia la popa
  const time = { value: 0 };
  const run = { value: 0 };
  mat.onBeforeCompile = (shader) => injectRealSea(shader, time, run);
  mat.customProgramCacheKey = () => 'sea-real-v1';
  const sea = new THREE.Mesh(geo, mat);
  sea.name = 'mar';
  sea.receiveShadow = true;
  sea.renderOrder = 1; // lo último de lo opaco: casi todo lo tapa, y así no se pinta debajo
  sea.userData.noCameraBlock = true;
  sea.matrixAutoUpdate = false;
  sea.updateMatrix();
  if (!map.ship) return sea;

  const wake = buildWake(map.seaLevel);
  wake.material.onBeforeCompile = (shader) => injectRealWake(shader, time, run);
  wake.material.customProgramCacheKey = () => 'wake-real-v1';
  sea.add(wake);
  const pivot = new THREE.Vector3(0, map.seaLevel, 0);
  const turn = new THREE.Euler();
  sea.userData.disposeTextures = () => [color, normal, wake.material.map].forEach((t) => t?.dispose());
  sea.userData.sail = (dt, t) => {
    // La imagen se corre hacia +Z (popa): se resta a v, siempre dentro de una vuelta
    const roll = (tex, tile, k = 1) => { tex.offset.y = (tex.offset.y - (CRUISE_SPEED * k * dt) / tile) % 1; };
    roll(color, SEA_TILE);
    // Las ondas van un poco más lentas que las vetas: el agua no se ve como una sola lámina
    if (normal) roll(normal, SEA_TILE, 0.82);
    roll(wake.material.map, FOAM_TILE);
    time.value = t;
    run.value = (run.value + CRUISE_SPEED * dt) % 4096; // (sin vuelta, tras horas el ruido pierde precisión)
    // Se inclina el mar (no la cámara ni el barco): apuntar y los choques no cambian
    turn.set(ROLL * 0.5 * Math.sin((t * Math.PI * 2) / PITCH_S), 0, ROLL * Math.sin((t * Math.PI * 2) / ROLL_S));
    sea.matrix.makeRotationFromEuler(turn);
    const e = sea.matrix.elements;
    sea.matrix.setPosition(-e[4] * pivot.y, pivot.y - e[5] * pivot.y, -e[6] * pivot.y);
    sea.matrixWorldNeedsUpdate = true;
  };
  return sea;
}
