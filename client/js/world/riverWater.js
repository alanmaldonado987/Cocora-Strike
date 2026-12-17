// client/js/world/riverWater.js
// Agua del Gran Malecón (río Magdalena y caños): un MeshStandardMaterial con shader propio. Mantiene la forma del agua
// del mapa (la misma que usa la física) y cambia solo cómo se ve:
// - ondas que se mueven con la corriente del mapa (getWaterFlowAt: fuerte en el cauce, suave en la orilla y los caños);
// - color según la distancia a tierra: barro junto a la orilla, café claro en lo bajo y más oscuro en el centro;
// - espuma donde el agua toca muros, orillas, pilas y patas de puentes;
// - reflejo del cielo al mirar el agua de lado (Fresnel), con el color del cielo de cada momento (día, noche, tormenta).
// La distancia a tierra y la corriente se calculan una vez al cargar (por partes, sin congelar el juego) en una textura
// sobre el corredor (cx, cz) del mapa.
import * as THREE from 'three';

/** Rejilla del campo de orilla (corredor): paso en metros y alcance de la distancia guardada. */
const FIELD_STEP = 2;
const FIELD_MAX_DIST = 31.8;
/** Velocidad de corriente guardada (m/s, ±). */
const FLOW_RANGE = 4;

const COLORS = Object.freeze({
  deep: '#3f3b27',
  shallow: '#6e6443',
  mud: '#5a4630',
  foam: '#e8e4d4'
});

/**
 * Material del agua. Devuelve { mat, uniforms }; la textura de orilla llega después (buildShoreField).
 * @returns {{ mat: THREE.MeshStandardMaterial, uniforms: Record<string, { value: any }> }}
 */
export function createRiverWaterMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uShore: { value: null },
    uShoreRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uShoreReady: { value: 0 },
    uFlowDefault: { value: new THREE.Vector2(-1.6, -1.6) },
    uDeep: { value: new THREE.Color(COLORS.deep) },
    uShallow: { value: new THREE.Color(COLORS.shallow) },
    uMud: { value: new THREE.Color(COLORS.mud) },
    uFoam: { value: new THREE.Color(COLORS.foam) },
    uSky: { value: new THREE.Color('#9fc3dd') }
  };
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.16, metalness: 0.04, side: THREE.DoubleSide });
  mat.name = 'RioMagdalenaAgua';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWaterWorld;
uniform float uTime;
uniform sampler2D uShore;
uniform vec4 uShoreRect;
uniform float uShoreReady;
uniform vec2 uFlowDefault;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uMud;
uniform vec3 uFoam;
uniform vec3 uSky;
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float wHeight(vec2 q) {
  return 0.5 * wNoise(q * 0.32) + 0.3 * wNoise(q * 0.85 + 3.1) + 0.2 * wNoise(q * 2.3 - 7.7);
}
// Ondas arrastradas por la corriente: dos fases desfasadas que se mezclan (no se estiran sin fin)
float wWaves(vec2 p, vec2 flow) {
  float t = uTime * 0.22;
  float a = fract(t);
  float b = fract(t + 0.5);
  float w = abs(a - 0.5) * 2.0;
  vec2 drift = vec2(uTime * 0.05, -uTime * 0.035);
  float h0 = wHeight(p - flow * a * 4.5 + drift);
  float h1 = wHeight(p - flow * b * 4.5 + drift + 17.3);
  return mix(h0, h1, w);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec2 wP = vWaterWorld.xz;
vec2 wC = vec2(wP.x + wP.y, wP.y - wP.x) * 0.70710678;
vec2 wUv = (wC - uShoreRect.xy) * uShoreRect.zw;
float wIn = uShoreReady * step(0.0, wUv.x) * step(wUv.x, 1.0) * step(0.0, wUv.y) * step(wUv.y, 1.0);
vec4 wTex = texture2D(uShore, clamp(wUv, 0.0, 1.0));
float wDist = mix(${FIELD_MAX_DIST.toFixed(1)}, wTex.r * ${(255 / 8).toFixed(4)}, wIn);
vec2 wFlow = mix(uFlowDefault, (wTex.gb * 2.0 - 1.0) * ${FLOW_RANGE.toFixed(1)}, wIn);
float wE = 0.3;
float wH = wWaves(wP, wFlow);
float wHx = wWaves(wP + vec2(wE, 0.0), wFlow) - wWaves(wP - vec2(wE, 0.0), wFlow);
float wHz = wWaves(wP + vec2(0.0, wE), wFlow) - wWaves(wP - vec2(0.0, wE), wFlow);
// Ondas más chicas junto a la orilla (agua quieta y baja)
float wAmp = mix(0.35, 1.0, smoothstep(0.5, 6.0, wDist));
// A lo lejos una onda cabe en menos de un píxel: se alisa (si no, el río titilaba visto desde arriba)
float wPx = max(length(dFdx(wP)), length(dFdy(wP)));
float wFar = smoothstep(0.06, 0.7, wPx);
wAmp *= 1.0 - 0.94 * wFar;
vec3 wN = normalize(vec3(-wHx * wAmp * 0.9, 1.0, -wHz * wAmp * 0.9));
vec3 wCol = mix(uMud, uShallow, smoothstep(0.3, 3.5, wDist));
wCol = mix(wCol, uDeep, smoothstep(5.0, 26.0, wDist));
wCol *= 0.9 + 0.2 * mix(wH, 0.5, wFar);
// Espuma: una línea pegada a la orilla que se deshace con ruido y otra más afuera que va y viene
float wFn = wNoise(wP * 2.3 - wFlow * uTime * 0.6);
float wFb = wNoise(wP * 5.1 + vec2(uTime * 0.3, -uTime * 0.21));
float wFoam = (1.0 - smoothstep(0.05, 0.45 + 0.55 * wFn, wDist)) * smoothstep(0.25, 0.6, wFb + 0.2);
float wRing = 1.1 + 0.35 * sin(uTime * 0.8 + wFn * 5.0);
wFoam += (1.0 - smoothstep(0.0, 0.18, abs(wDist - wRing))) * 0.3 * step(wDist, 2.0) * smoothstep(0.45, 0.75, wFb);
wFoam = clamp(wFoam, 0.0, 1.0) * wIn * (1.0 - 0.75 * wFar);
diffuseColor.rgb = mix(wCol, uFoam, wFoam * 0.7);`
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.5, wFar), 0.85, wFoam);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
normal = normalize((viewMatrix * vec4(wN * (gl_FrontFacing ? 1.0 : -1.0), 0.0)).xyz);`
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 wV = normalize(cameraPosition - vWaterWorld);
float wFr = pow(1.0 - clamp(abs(dot(wV, wN)), 0.0, 1.0), 4.0);
outgoingLight = mix(outgoingLight, uSky, wFr * 0.6 * (1.0 - wFoam));
#include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'rio-magdalena-agua-v4';
  return { mat, uniforms };
}

/**
 * Calcula, por partes (sin congelar el juego), la distancia a tierra y la corriente de cada punto del agua sobre el
 * corredor y la pone en `uniforms`. Tierra: lo que no es agua a ras del río y las colisiones fijas que cruzan el nivel
 * del agua (muros, pilas, patas de puentes).
 * @param {any} map mapData (isInWater, getWaterFlowAt, colliders, waterLevel)
 * @param {Record<string, { value: any }>} uniforms los de createRiverWaterMaterial
 * @param {{ cx0: number, cx1: number, cz0: number, cz1: number }} extent tramo del corredor
 * @param {() => boolean} [stillWanted] devuelve false si el mapa cambió (se cancela)
 */
export async function buildShoreField(map, uniforms, extent, stillWanted = () => true) {
  if (!map?.isInWater) return false;
  const S = FIELD_STEP;
  const nx = Math.ceil((extent.cx1 - extent.cx0) / S) + 1;
  const nz = Math.ceil((extent.cz1 - extent.cz0) / S) + 1;
  const wl = map.waterLevel ?? -1.38;
  const water = new Uint8Array(nx * nz);
  const flow = new Float32Array(nx * nz * 2);
  const out = { x: 0, z: 0 };
  const R = Math.SQRT1_2;
  const yieldNow = () => new Promise((r) => setTimeout(r, 0));
  let t0 = performance.now();
  for (let iz = 0; iz < nz; iz++) {
    const cz = extent.cz0 + iz * S;
    for (let ix = 0; ix < nx; ix++) {
      const cx = extent.cx0 + ix * S;
      const x = (cx - cz) * R;
      const z = (cx + cz) * R;
      const i = iz * nx + ix;
      if (map.isInWater(x, wl - 0.3, z)) {
        water[i] = 1;
        if (map.getWaterFlowAt) {
          map.getWaterFlowAt(x, z, out);
          flow[i * 2] = out.x;
          flow[i * 2 + 1] = out.z;
        }
      }
    }
    if (performance.now() - t0 > 8) {
      await yieldNow();
      if (!stillWanted()) return false;
      t0 = performance.now();
    }
  }
  // Colisiones fijas que cruzan el agua: cuentan como orilla (espuma alrededor de pilas y patas)
  const cell = (x, z) => {
    const cx = (x + z) * R;
    const cz = (-x + z) * R;
    return [Math.round((cx - extent.cx0) / S), Math.round((cz - extent.cz0) / S)];
  };
  for (const c of map.colliders?.allColliders || []) {
    if (c.enabled === false || !(c.minY < wl + 0.3 && c.maxY > wl - 0.1) || c.tag === 'bridge_deck' || c.tag === 'map_limit') continue; // (las paredes invisibles del borde no hacen espuma)
    const r = c.type === 'cylinder' ? c.r : 0;
    const x0 = c.type === 'cylinder' ? c.x - r : c.minX;
    const x1 = c.type === 'cylinder' ? c.x + r : c.maxX;
    const z0 = c.type === 'cylinder' ? c.z - r : c.minZ;
    const z1 = c.type === 'cylinder' ? c.z + r : c.maxZ;
    // Mallas grandes (terreno) no: solo piezas de hasta 40 m
    if (x1 - x0 > 40 || z1 - z0 > 40) continue;
    const corners = [cell(x0, z0), cell(x1, z0), cell(x0, z1), cell(x1, z1)];
    const ia = Math.min(...corners.map((p) => p[0]));
    const ib = Math.max(...corners.map((p) => p[0]));
    const ja = Math.min(...corners.map((p) => p[1]));
    const jb = Math.max(...corners.map((p) => p[1]));
    for (let j = Math.max(0, ja); j <= Math.min(nz - 1, jb); j++) {
      for (let i = Math.max(0, ia); i <= Math.min(nx - 1, ib); i++) {
        const cx = extent.cx0 + i * S;
        const cz = extent.cz0 + j * S;
        const x = (cx - cz) * R;
        const z = (cx + cz) * R;
        const inside = c.type === 'cylinder' ? Math.hypot(x - c.x, z - c.z) <= r + S * 0.5 : x >= x0 - S * 0.5 && x <= x1 + S * 0.5 && z >= z0 - S * 0.5 && z <= z1 + S * 0.5;
        if (inside) water[j * nx + i] = 0;
      }
    }
  }
  await yieldNow();
  if (!stillWanted()) return false;
  // Distancia a tierra (chaflán 3-4 en dos pasadas), en metros
  const INF = 1e6;
  const d = new Float32Array(nx * nz);
  for (let i = 0; i < d.length; i++) d[i] = water[i] ? INF : 0;
  const a = S;
  const b = S * Math.SQRT2;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!d[k]) continue;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) {
        v = Math.min(v, d[k - nx] + a);
        if (i > 0) v = Math.min(v, d[k - nx - 1] + b);
        if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + b);
      }
      d[k] = v;
    }
  }
  for (let j = nz - 1; j >= 0; j--) {
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      if (!d[k]) continue;
      let v = d[k];
      if (i < nx - 1) v = Math.min(v, d[k + 1] + a);
      if (j < nz - 1) {
        v = Math.min(v, d[k + nx] + a);
        if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + b);
        if (i > 0) v = Math.min(v, d[k + nx - 1] + b);
      }
      d[k] = v;
    }
  }
  const px = new Uint8Array(nx * nz * 4);
  const enc = (v) => Math.max(0, Math.min(255, Math.round((v / FLOW_RANGE) * 127.5 + 127.5)));
  for (let k = 0; k < nx * nz; k++) {
    // La orilla está a medio paso del último punto de agua
    const dist = water[k] ? Math.max(0, d[k] - S * 0.5) : 0;
    px[k * 4] = Math.min(255, Math.round(Math.min(dist, FIELD_MAX_DIST) * 8));
    px[k * 4 + 1] = enc(flow[k * 2]);
    px[k * 4 + 2] = enc(flow[k * 2 + 1]);
    px[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(px, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  uniforms.uShore.value?.dispose?.();
  uniforms.uShore.value = tex;
  // Centro de cada píxel = punto de la rejilla
  uniforms.uShoreRect.value.set(extent.cx0 - S * 0.5, extent.cz0 - S * 0.5, 1 / (nx * S), 1 / (nz * S));
  uniforms.uShoreReady.value = 1;
  const fd = map.riverFlowDir;
  if (fd) uniforms.uFlowDefault.value.set(fd[0] * 2, fd[2] * 2);
  return true;
}

const WHITE = new THREE.Color('#ffffff');

/** Avanza el tiempo de las ondas y toma el color del cielo de la escena (día, noche, tormenta). */
export function updateRiverWater(uniforms, dt, scene) {
  if (!uniforms) return;
  uniforms.uTime.value = (uniforms.uTime.value + dt) % 3600;
  const bg = scene?.background;
  if (bg && bg.isColor) uniforms.uSky.value.copy(bg).lerp(WHITE, skyLift(bg));
}

/**
 * Cuánto se aclara el reflejo del cielo hacia blanco: 12 % con el cielo de día, 3 % con uno oscuro (noche, tormenta).
 * El color va en espacio lineal: un 12 % fijo hacia blanco volvía gris claro (#626368) el cielo de noche (#091326) y
 * el río brillaba más que el cielo en el horizonte.
 * @param {THREE.Color} bg
 */
export function skyLift(bg) {
  const lum = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b;
  const t = Math.min(1, Math.max(0, (lum - 0.04) / 0.26));
  return 0.03 + 0.09 * t * t * (3 - 2 * t);
}
