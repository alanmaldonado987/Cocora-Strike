// client/js/world/realWater.js
// Río y laguna del Cocora con el aspecto de cine (interruptor REAL de realMaterials.js): color según la profundidad de
// verdad, ondas que bajan con la corriente, reflejo del cielo y espuma deshecha. Apagado, el agua se ve como antes.
// La malla y sus colores siguen en terrain.js; la espuma de las rocas, en water.js. También el mar del Carguero (seaPlane.js).
import * as THREE from 'three';
import { REAL } from './realMaterials.js';

/** Ruido con su pendiente (x: valor, yz: derivada): una lectura da la onda y su normal. */
const WATER_NOISE = `
uniform float uReal;
uniform float uWaterTime;
float rwHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 13.7); }
vec3 rwNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = rwHash(i);
  float b = rwHash(i + vec2(1.0, 0.0));
  float c = rwHash(i + vec2(0.0, 1.0));
  float d = rwHash(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}
`;

/**
 * Atributo `aRiver` de la malla del río: profundidad (m, negativa en la orilla seca) y cuánto rápido hay (0..1).
 * @param {number[]} positions x, y, z por vértice
 * @param {number[]} rapids uno por vértice
 * @param {(x: number, z: number) => number} heightAt
 */
export function riverDepthAttribute(positions, rapids, heightAt) {
  const out = new Float32Array(rapids.length * 2);
  for (let i = 0; i < rapids.length; i++) {
    out[i * 2] = positions[i * 3 + 1] - heightAt(positions[i * 3], positions[i * 3 + 2]);
    out[i * 2 + 1] = rapids[i];
  }
  return new THREE.BufferAttribute(out, 2);
}

/**
 * @param {{ uniforms: Record<string, unknown>, vertexShader: string, fragmentShader: string }} shader del río (con aRiver)
 * @param {{ value: number }} time segundos
 */
export function injectRealRiver(shader, time) {
  shader.uniforms.uReal = REAL;
  shader.uniforms.uWaterTime = time;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec2 aRiver;\nvarying vec2 vRiver;\nvarying vec3 vRiverAt;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvRiver = aRiver;\nvRiverAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${WATER_NOISE}\nvarying vec2 vRiver;\nvarying vec3 vRiverAt;\nvec3 rwNormal = vec3(0.0, 1.0, 0.0);\nfloat rwFoam = 0.0;`)
    // Va al final del color: pisa los tonos del dibujo
    .replace('#include <alphatest_fragment>', `if (uReal > 0.5) {
    vec2 at = vRiverAt.xz;
    float t = uWaterTime;
    float deep = max(vRiver.x, 0.0);
    float rapid = clamp(vRiver.y, 0.0, 1.0);
    // Una onda más chica que el píxel titila: se alisa a lo lejos
    float px = max(length(dFdx(at)), length(dFdy(at)));
    vec3 big = rwNoise(at * vec2(0.42, 0.24) + vec2(t * 0.05, -t * 0.3));
    vec3 mid = rwNoise(at * vec2(1.25, 0.8) + vec2(-t * 0.16, -t * 0.95) + big.x * 0.8);
    vec3 fine = rwNoise(at * vec2(3.6, 2.7) + vec2(t * 0.35, -t * 2.6) + mid.x);
    vec2 slope = big.yz * vec2(0.42, 0.24) * 0.3
      + mid.yz * vec2(1.25, 0.8) * 0.11 * (1.0 - smoothstep(0.25, 1.1, px))
      + fine.yz * vec2(3.6, 2.7) * 0.032 * (1.0 - smoothstep(0.08, 0.4, px));
    slope *= mix(0.55, 1.0, smoothstep(0.1, 1.2, deep)) * (1.0 + rapid * 1.3);
    rwNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
    // Agua de montaña: deja ver el fondo en lo bajo y se cierra en verde oscuro. El rojo se pierde primero
    vec3 body = mix(vec3(0.075, 0.088, 0.052), vec3(0.014, 0.046, 0.036), smoothstep(0.2, 2.6, deep));
    float alpha = 1.0 - exp(-deep * 1.15 - 0.12);
    // Espuma: hilos cortos en los rápidos y un borde fino que respira en la orilla
    float strands = rwNoise(at * vec2(2.4, 0.7) + vec2(mid.x * 1.6, -t * 1.5)).x;
    float specks = rwNoise(at * vec2(8.0, 5.0) + vec2(strands * 2.0, -t * 3.4)).x;
    float broken = strands * 0.62 + specks * 0.38;
    float white = rapid * smoothstep(0.86 - rapid * 0.3, 1.02 - rapid * 0.22, broken + big.x * 0.22);
    float lap = 0.07 + 0.05 * sin(t * 0.9 + big.x * 9.0);
    float shore = (1.0 - smoothstep(0.0, 0.05, abs(deep - lap))) * smoothstep(0.42, 0.62, broken) * 0.5;
    rwFoam = clamp(white + shore, 0.0, 1.0) * mix(1.0, 0.55, smoothstep(0.3, 1.5, px));
    diffuseColor.rgb = mix(body, vec3(0.6, 0.63, 0.61), rwFoam);
    diffuseColor.a = max(clamp(alpha, 0.0, 0.95), rwFoam * 0.8) * smoothstep(-0.03, 0.05, vRiver.x);
  }
  #include <alphatest_fragment>`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (uReal > 0.5) roughnessFactor = mix(0.12, 0.8, rwFoam);')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (uReal > 0.5) normal = normalize((viewMatrix * vec4(rwNormal, 0.0)).xyz);')
    .replace('#include <opaque_fragment>', `#ifdef USE_FOG
  if (uReal > 0.5) {
    // El cielo reflejado sale del color de la niebla: sigue el día, la noche y la tormenta
    vec3 eye = normalize(cameraPosition - vRiverAt);
    float mirror = 0.03 + 0.97 * pow(1.0 - clamp(dot(eye, rwNormal), 0.0, 1.0), 5.0);
    mirror = min(mirror, 0.72) * (1.0 - rwFoam);
    vec3 up = reflect(-eye, rwNormal);
    outgoingLight = mix(outgoingLight, fogColor * vec3(0.86, 0.98, 0.92) * mix(0.6, 0.95, smoothstep(0.05, 0.6, up.y)), mirror);
    diffuseColor.a = max(diffuseColor.a, mirror * smoothstep(-0.03, 0.1, vRiver.x));
  }
  #endif
  #include <opaque_fragment>`);
}

/** Espuma de las rocas: la corona blanca se deshace en hilos que se lleva la corriente. `uWindTime` ya está en el shader. */
export function injectRealFoam(shader) {
  shader.uniforms.uReal = REAL;
  shader.uniforms.uWaterTime = shader.uniforms.uWindTime;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vFoamAt;')
    .replace('#include <project_vertex>', `#include <project_vertex>
  #ifdef USE_INSTANCING
    vFoamAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz;
  #else
    vFoamAt = (modelMatrix * vec4(transformed, 1.0)).xz;
  #endif`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${WATER_NOISE}\nvarying vec2 vFoamAt;`)
    .replace('#include <alphatest_fragment>', `if (uReal > 0.5) {
    float r = length(vMapUv - 0.5) * 2.0;
    float n = rwNoise(vFoamAt * vec2(5.5, 3.0) + vec2(0.0, -uWaterTime * 1.8)).x * 0.6
      + rwNoise(vFoamAt * vec2(17.0, 11.0) + vec2(0.0, -uWaterTime * 4.6)).x * 0.4;
    float ring = (1.0 - smoothstep(0.42, 0.95, r)) * smoothstep(0.1, 0.4, r);
    diffuseColor.rgb = vec3(0.62, 0.66, 0.64);
    diffuseColor.a = ring * smoothstep(0.5, 1.05, n + ring * 0.42) * 0.62;
  }
  #include <alphatest_fragment>`);
}

/** El mar lee el ruido a escalas donde rwHash deja cuadros a la vista: usa otro azar por casilla. */
const SEA_NOISE = WATER_NOISE.replace(/float rwHash[^\n]+/, 'float rwHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }');

/**
 * Mar abierto del Carguero (seaPlane.js): oleaje de tres tamaños, agua honda casi negra que refleja el cielo y crestas rotas
 * de espuma. La corrida del barco llega en `run` (m hacia la popa), no en la textura.
 * @param {{ uniforms: Record<string, unknown>, vertexShader: string, fragmentShader: string }} shader Standard
 * @param {{ value: number }} time segundos
 * @param {{ value: number }} run
 */
export function injectRealSea(shader, time, run) {
  Object.assign(shader.uniforms, { uReal: REAL, uWaterTime: time, uSeaRun: run });
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vSeaAt;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvSeaAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${SEA_NOISE}\nuniform float uSeaRun;\nvarying vec3 vSeaAt;\nvec3 seaNormal = vec3(0.0, 1.0, 0.0);\nfloat seaFoam = 0.0;`)
    .replace('#include <alphatest_fragment>', `if (uReal > 0.5) {
    vec2 at = vSeaAt.xz - vec2(0.0, uSeaRun);
    float t = uWaterTime;
    // Una onda más chica que el píxel titila: se apaga a lo lejos
    float px = max(length(dFdx(vSeaAt.xz)), length(dFdy(vSeaAt.xz)));
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    vec2 kSwell = vec2(0.035, 0.075);
    vec3 swell = rwNoise(at * kSwell + vec2(t * 0.05, t * 0.11));
    vec2 kWave = vec2(0.16, 0.3);
    vec3 wave = rwNoise(turn * at * kWave + vec2(-t * 0.21, t * 0.3) + swell.x);
    vec2 kChop = vec2(0.75, 1.25);
    vec3 chop = rwNoise(at * turn * kChop + vec2(t * 0.8, t * 0.55) + wave.x * 1.4);
    vec3 fine = rwNoise(at * 3.4 + vec2(-t * 1.3, t * 1.1) + chop.x);
    vec2 slope = swell.yz * kSwell * 1.7 * (1.0 - smoothstep(6.0, 20.0, px))
      + (wave.yz * kWave * 0.5) * turn * (1.0 - smoothstep(1.5, 6.0, px))
      + turn * (chop.yz * kChop * 0.13) * (1.0 - smoothstep(0.3, 1.4, px))
      + fine.yz * 3.4 * 0.03 * (1.0 - smoothstep(0.08, 0.35, px));
    seaNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
    float crest = swell.x * 0.45 + wave.x * 0.4 + chop.x * 0.15;
    // Borregos: solo en las crestas más altas, deshechos en hilos
    seaFoam = smoothstep(0.7, 0.8, crest) * smoothstep(0.42, 0.75, chop.x * 0.55 + fine.x * 0.45) * (1.0 - smoothstep(0.8, 4.0, px)) * 0.8;
    vec3 body = mix(vec3(0.01, 0.034, 0.048), vec3(0.022, 0.085, 0.096), smoothstep(0.35, 0.8, crest));
    diffuseColor.rgb = mix(body, vec3(0.62, 0.66, 0.67), seaFoam);
  }
  #include <alphatest_fragment>`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (uReal > 0.5) roughnessFactor = mix(0.22, 0.9, seaFoam);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (uReal > 0.5) metalnessFactor = 0.0;')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (uReal > 0.5) normal = normalize((viewMatrix * vec4(seaNormal, 0.0)).xyz);')
    .replace('#include <opaque_fragment>', `#ifdef USE_FOG
  if (uReal > 0.5) {
    vec3 eye = normalize(cameraPosition - vSeaAt);
    float mirror = 0.025 + 0.975 * pow(1.0 - clamp(dot(eye, seaNormal), 0.0, 1.0), 5.0);
    vec3 up = reflect(-eye, seaNormal);
    outgoingLight = mix(outgoingLight, fogColor * vec3(0.74, 0.86, 0.95) * mix(0.62, 1.0, smoothstep(0.5, 0.0, up.y)), min(mirror, 0.5) * (1.0 - seaFoam));
  }
  #endif
  #include <opaque_fragment>`);
}

/** Estela del casco: los hilos dibujados se deshacen en espuma revuelta que se abre y se apaga. */
export function injectRealWake(shader, time, run) {
  Object.assign(shader.uniforms, { uReal: REAL, uWaterTime: time, uSeaRun: run });
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vSeaAt;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvSeaAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${SEA_NOISE}\nuniform float uSeaRun;\nvarying vec3 vSeaAt;`)
    .replace('#include <alphatest_fragment>', `if (uReal > 0.5) {
    vec2 at = vSeaAt.xz - vec2(0.0, uSeaRun);
    float t = uWaterTime;
    vec3 big = rwNoise(at * vec2(0.55, 0.3) + vec2(t * 0.1, 0.0));
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    vec3 mid = rwNoise(turn * at * 1.35 + big.yz * 0.5 + vec2(0.0, t * 0.3));
    vec3 low = rwNoise(at * turn * 3.7 + mid.yz * 0.45);
    float small = rwNoise(turn * turn * at * 9.5 + low.yz * 0.4).x;
    float churn = big.x * 0.32 + mid.x * 0.3 + low.x * 0.22 + small * 0.16;
    float thick = vColor.a;
    // Donde hay menos espuma quedan solo encajes; junto al casco, una lámina
    float lace = smoothstep(0.7 - thick * 0.42, 1.05 - thick * 0.34, churn + 0.08);
    diffuseColor.rgb = vec3(0.6, 0.65, 0.67) * (0.6 + 0.5 * low.x + 0.2 * small);
    diffuseColor.a = clamp(lace * 0.85 + thick * 0.16, 0.0, 1.0) * smoothstep(0.0, 0.12, thick);
  }
  #include <alphatest_fragment>`);
}
