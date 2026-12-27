// client/js/world/realScenarios.js
// Materiales realistas de los dos escenarios (interruptor REAL de realMaterials.js): suelo, casas y cerros del Pueblo atómico
// (puebloTown.js, horizonLandscape.js), y casco, cubierta y contenedores del Carguero (shipModel.js, containers.js). El mar va
// en realWater.js. Como en el Malecón, el grano y el relieve salen de las texturas del suelo del Cocora: no descarga nada.
// Los parches entran en Standard, Lambert y Toon, y apagados dejan la imagen de antes.
import * as THREE from 'three';
import { PUEBLO_GROUND, PUEBLO_GROUND_Y } from '/shared/map/scenarios/puebloAtomico.js';
import { PUEBLO_ATOMICO_MODELS } from '/shared/map/scenarios/puebloAtomico.data.js';
import { REAL } from './realMaterials.js';
import { terrainPbrTextures } from './terrainPbr.js';
import { GROUND_PARS, LAYER, chain, layer } from './realMalecon.js';

/** Arena del desierto en metros del mundo: la usan el suelo del pueblo y el pie de los cerros, y así no se ve la unión. */
const DESERT_SAND = `
vec3 desertSand(vec2 rp, vec2 rdx, vec2 rdy, float dist, out vec2 tilt) {
  float far = smoothstep(20.0, 100.0, dist);
  vec3 near = ${layer(LAYER.sand, 1 / 2.4)};
  vec2 nearTilt = tilt; vec2 nearOrm = realOrm;
  vec3 wide = ${layer(LAYER.sand, 1 / 13)};
  tilt = nearTilt * (1.0 - far);
  realOrm = nearOrm;
  float drift = farFbm(rp * 0.035);
  float patchy = farFbm(rp * 0.22 + 31.0);
  vec3 tone = mix(vec3(0.5, 0.335, 0.185), vec3(0.66, 0.485, 0.29), smoothstep(0.3, 0.7, drift * 0.6 + patchy * 0.4));
  vec3 sand = tone * mix(1.0, realLum(mix(near, wide, 0.3 + far * 0.6)), 0.55);
  // Cascajo: manchas de piedra menuda donde el viento barrió la arena
  float gravel = smoothstep(0.56, 0.68, farFbm(rp * 0.11 + 70.0)) * smoothstep(0.35, 0.6, patchy);
  if (gravel > 0.01) {
    vec2 sandTilt = tilt; vec2 sandOrm = realOrm;
    vec3 stones = ${layer(LAYER.riverbed, 1 / 1.9)};
    sand = mix(sand, vec3(0.36, 0.25, 0.155) * (0.3 + 0.7 * realLum(stones)), gravel * 0.7);
    tilt = mix(sandTilt, tilt * (1.0 - far), gravel); realOrm = mix(sandOrm, realOrm, gravel);
  }
  // Ondas de viento, torcidas y a parches
  float wave = sin((rp.x * 0.35 + rp.y) * 9.0 + farFbm(rp * 0.5) * 9.0);
  float waves = (1.0 - gravel) * smoothstep(0.45, 0.65, farFbm(rp * 0.09 + 12.0)) * (1.0 - smoothstep(10.0, 45.0, dist));
  sand *= 1.0 + wave * 0.055 * waves;
  tilt += vec2(0.35, 1.0) * wave * 0.12 * waves;
  return sand;
}
`;

/** Polvo del desierto en el pie de lo que se levanta del suelo. */
const DUST_AT_BASE = `
    float dusty = (1.0 - smoothstep(0.0, 0.75, vRealAt.y - ${PUEBLO_GROUND_Y.toFixed(1)} - farFbm(rp * 1.3) * 0.5)) * (1.0 - up);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.29, 0.18) * (0.75 + 0.4 * wear), dusty * 0.55);`;

/** Color medio de la textura del material: sirve para borrar las láminas dibujadas y dejar la pintura. */
const FLATTEN = (k) => `
    #ifdef USE_MAP
    {
      vec3 even = textureLod(map, vMapUv, 9.0).rgb * diffuse;
      diffuseColor.rgb = mix(diffuseColor.rgb, even, ${k.toFixed(2)});
    }
    #endif`;

/** Óxido: tres lecturas de ruido, en chorreaduras hacia abajo en lo vertical y en manchas en lo plano. */
const RUST = (amount) => `
    float drip = farFbm(vec2(along * 1.7, rp.y * 0.16) + vRealSeed * 40.0);
    float blot = farFbm(rp * 0.8 + vRealSeed * 23.0 + 5.0);
    float speck = farNoise(rp * 9.0);
    float rust = smoothstep(${(0.72 - amount * 0.16).toFixed(3)}, ${(0.86 - amount * 0.1).toFixed(3)}, mix(blot, drip * 0.65 + blot * 0.35, 1.0 - up) + (speck - 0.5) * 0.16);
    vec3 rustTone = mix(vec3(0.21, 0.075, 0.028), vec3(0.09, 0.04, 0.022), farNoise(rp * 3.1 + 9.0));`;

/** Cuerpo de cada parche. Entran `rp` (m), `rdx`, `rdy`, `up`, `along` (lo horizontal de una pared) y `dist`. */
export const SCENARIO_KINDS = Object.freeze({
  // ---- Pueblo atómico ----
  sand: 'diffuseColor.rgb = desertSand(rp, rdx, rdy, dist, tilt);',
  // Césped de patio en el desierto: más seco que el del Malecón, con calvas de arena
  yard: `
    float far = smoothstep(20.0, 80.0, dist);
    vec3 near = ${layer(LAYER.grass, 1 / 2.3)};
    vec2 nearTilt = tilt; vec2 nearOrm = realOrm;
    vec3 wide = ${layer(LAYER.grass, 1 / 9)};
    tilt = nearTilt * (1.0 - far * 0.7); realOrm = nearOrm;
    float dry = farFbm(rp * 0.09);
    float patchy = farFbm(rp * 0.42 + 40.0);
    vec3 tone = mix(vec3(0.125, 0.16, 0.05), vec3(0.3, 0.245, 0.105), smoothstep(0.36, 0.68, dry * 0.6 + patchy * 0.4));
    vec3 lawn = tone * mix(vec3(1.0), mix(near, wide, 0.25 + far * 0.5), 0.65) * (0.85 + patchy * 0.4);
    float bare = smoothstep(0.62, 0.8, patchy * 0.65 + farNoise(rp * 1.9) * 0.2 + dry * 0.2);
    diffuseColor.rgb = mix(lawn, vec3(0.42, 0.3, 0.18) * (0.7 + 0.35 * realLum(wide)), bare * 0.75);
    realOrm.y = max(realOrm.y, 0.8);`,
  // Calle: conserva la pintura; asfalto viejo, decolorado por el sol, con remiendos y arena metida
  street: `
    vec3 stone = ${layer(LAYER.riverbed, 1 / 1.15)};
    float fade = 1.0 - smoothstep(18.0, 80.0, dist);
    float age = farFbm(rp * 0.09);
    float stain = farFbm(rp * 0.42 + 9.0);
    float yellow = smoothstep(0.05, 0.16, diffuseColor.r - diffuseColor.b);
    vec3 tar = vec3(0.125, 0.118, 0.108) * (0.6 + 0.4 * realLum(diffuseColor.rgb) / 0.15);
    vec3 base = mix(tar, diffuseColor.rgb * vec3(0.8, 0.76, 0.8), yellow);
    // Remiendos: rectángulos de brea más nueva, alineados con la calle, en algunas casillas
    vec2 cell = floor(rp / vec2(4.6, 3.1));
    vec2 inCell = abs(fract(rp / vec2(4.6, 3.1)) - 0.5) * 2.0;
    vec2 pick = farHash(cell + 3.0);
    vec2 size = 0.35 + 0.5 * farHash(cell + 11.0);
    float mend = step(0.86, pick.x) * smoothstep(0.03, 0.0, max(inCell.x - size.x, inCell.y - size.y)) * 0.32;
    float crackN = abs(farNoise(rp * 0.6 + farNoise(rp * 2.1) * 0.9) - 0.5);
    float crack = (1.0 - smoothstep(0.0, 0.012, crackN)) * smoothstep(0.42, 0.56, age) * fade;
    base *= (0.66 + age * 0.5 + stain * 0.3) * mix(1.0, 0.4 + 0.6 * realLum(stone), 0.7 * fade) * (1.0 - mend * (1.0 - yellow)) * (1.0 - crack * 0.65);
    diffuseColor.rgb = mix(base, vec3(0.42, 0.3, 0.185), smoothstep(0.55, 0.78, farFbm(rp * 0.19 + 3.0) + 0.12 * realLum(stone) - 0.12) * 0.55);
    tilt *= 0.7 * fade;
    realOrm.y = 0.94;`,
  // Aceras y bordillos: concreto con poros, mugre en las juntas y arena
  walk: `
    vec3 grit = ${layer(LAYER.sand, 1 / 1.7)};
    float fade = 1.0 - smoothstep(20.0, 90.0, dist);
    float wear = farFbm(rp * 0.2 + 5.0);
    float stain = farFbm(rp * 0.8 + 21.0);
    float grey = realLum(diffuseColor.rgb);
    diffuseColor.rgb = mix(vec3(grey) * vec3(1.04, 1.0, 0.92), diffuseColor.rgb, 0.45) * (0.58 + wear * 0.4 + stain * 0.22) * mix(1.0, min(realLum(grit), 1.35), 0.35 * fade);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.47, 0.42), smoothstep(0.6, 0.8, stain) * 0.55);
    ${DUST_AT_BASE}
    tilt *= 0.28 * fade;
    realOrm = vec2(mix(1.0, realOrm.x, 0.5), 0.92);`,
  // Tablas pintadas: el sol las decolora, la pintura se descascara a lo largo de la tabla y la lluvia deja chorreaduras
  siding: `
    float fade = 1.0 - smoothstep(12.0, 55.0, dist);
    float wear = farFbm(rp * 0.4 + 3.0);
    float drip = farFbm(vec2(along * 2.2, rp.y * 0.16) + 17.0);
    float grey = realLum(diffuseColor.rgb);
    diffuseColor.rgb = mix(vec3(grey) * vec3(1.05, 1.0, 0.92), diffuseColor.rgb, 0.68) * (0.68 + wear * 0.42);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.74, 0.66), (1.0 - up) * smoothstep(0.46, 0.78, drip));
    float peel = farFbm(vec2(along * 1.9, rp.y * 7.0) + 50.0) * 0.6 + farFbm(rp * 0.55 + 8.0) * 0.4;
    peel = smoothstep(0.62, 0.67, peel) * mix(0.45, 1.0, fade);
    vec3 bare = vec3(0.3, 0.25, 0.195) * (0.6 + 0.8 * farNoise(vec2(along * 2.0, rp.y * 60.0)) * fade + 0.4 * (1.0 - fade));
    diffuseColor.rgb = mix(diffuseColor.rgb, min(bare, diffuseColor.rgb * 1.2 + 0.03), peel * 0.75);
    ${DUST_AT_BASE}
    tilt = vec2(0.0);
    realOrm = vec2(1.0, 0.9);`,
  // Teja asfáltica: gránulos, hileras quemadas por el sol y arena que se queda en el techo
  shingle: `
    vec3 grit = ${layer(LAYER.sand, 1 / 0.9)};
    float fade = 1.0 - smoothstep(10.0, 45.0, dist);
    float wear = farFbm(rp * 0.28 + 3.0);
    float streak = farFbm(vec2(along * 1.4, rp.y * 0.2) + 29.0);
    float grey = realLum(diffuseColor.rgb);
    diffuseColor.rgb = mix(vec3(grey) * vec3(1.08, 1.0, 0.9), diffuseColor.rgb, 0.42) * (0.62 + wear * 0.5 + streak * 0.35) * mix(1.0, realLum(grit), 0.5 * fade);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.215, 0.135), smoothstep(0.5, 0.78, wear * 0.6 + streak * 0.4) * 0.42);
    tilt *= 0.3 * fade;
    realOrm = vec2(1.0, 0.96);`,
  // Madera a la intemperie: gris donde se fue el tinte, veta a lo largo y nudos
  wood: `
    float fade = 1.0 - smoothstep(10.0, 45.0, dist);
    float wear = farFbm(rp * 0.5 + 3.0);
    float vein = farNoise(vec2(along * 46.0, rp.y * 1.6)) * 0.6 + farNoise(vec2(along * 105.0, rp.y * 3.2)) * 0.4;
    float grey = realLum(diffuseColor.rgb);
    float gone = smoothstep(0.28, 0.7, wear * 0.65 + farFbm(vec2(along * 3.0, rp.y * 0.35)) * 0.35);
    vec3 stained = mix(vec3(grey), diffuseColor.rgb, 0.62) * vec3(0.95, 1.05, 1.1);
    diffuseColor.rgb = mix(stained, vec3(1.3, 1.06, 0.84) * (grey + 0.07), 0.12 + gone * 0.6);
    diffuseColor.rgb *= mix(0.95, 0.55 + vein * 0.85, fade);
    ${DUST_AT_BASE}
    tilt = vec2(0.0);
    realOrm = vec2(1.0, 0.92);`,
  // Pintura lisa (molduras, puertas, carros, postes): mugre y polvo, sin tocar los tonos oscuros de los vidrios
  paint: `
    float wear = farFbm(rp * 0.9 + 3.0);
    float drip = farFbm(vec2(along * 2.6, rp.y * 0.25) + 11.0);
    float grey = realLum(diffuseColor.rgb);
    diffuseColor.rgb = mix(vec3(grey), diffuseColor.rgb, 0.78) * (0.76 + wear * 0.36) * (1.0 - (1.0 - up) * 0.22 * smoothstep(0.5, 0.75, drip));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4, 0.29, 0.18), smoothstep(0.52, 0.8, wear) * (0.12 + up * 0.22));
    ${DUST_AT_BASE}
    tilt = vec2(0.0);
    realOrm = vec2(1.0, 0.62 + wear * 0.3);`,
  // Rocas rojas de afuera de la reja: arenisca en capas
  redRock: `
    vec3 grain = ${layer(LAYER.rock, 1 / 3.2)};
    float bed = farNoise(vec2(vRealAt.y * 2.3 + farFbm(vRealAt.xz * 0.2) * 1.5, 3.0));
    diffuseColor.rgb = mix(vec3(0.3, 0.135, 0.075), vec3(0.48, 0.3, 0.17), bed) * (0.35 + 0.65 * realLum(grain)) * (0.7 + 0.5 * farFbm(rp * 0.5));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.35, 0.2), up * 0.45);
    tilt *= 0.9;
    realOrm.y = 0.95;`,

  // ---- Carguero ----
  // Casco y mamparos: planchas soldadas en vez de ladrillos, con óxido que chorrea y sal
  hull: `
    ${FLATTEN(0.68)}
    ${RUST(0.75)}
    float fade = 1.0 - smoothstep(25.0, 110.0, dist);
    float wear = farFbm(rp * 0.17 + 3.0);
    vec3 grit = ${layer(LAYER.sand, 1 / 2.6)};
    diffuseColor.rgb *= (0.68 + wear * 0.5) * mix(1.0, min(realLum(grit), 1.3), 0.16 * fade);
    // Cordón de soldadura cada 6 m, a tope, y la plancha hundida entre las cuadernas
    float seam = min(abs(fract(along / 6.0) - 0.5) * 6.0, abs(fract(rp.y / 2.2) - 0.5) * 2.2);
    diffuseColor.rgb *= 1.0 - 0.28 * (1.0 - smoothstep(0.015, 0.05, seam)) * fade;
    float dent = sin(along * 8.4) * 0.05 * (1.0 - up);
    diffuseColor.rgb = mix(diffuseColor.rgb, rustTone, rust * 0.75);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.44, 0.44), smoothstep(0.62, 0.85, drip) * 0.14 * (1.0 - up));
    tilt = tilt * 0.12 * fade + vec2(dent, 0.0);`,
  // Cubierta: pintura antideslizante gastada por el paso, óxido y charcos que reflejan el cielo
  deck: `
    ${FLATTEN(0.6)}
    ${RUST(0.95)}
    vec3 grit = ${layer(LAYER.riverbed, 1 / 1.1)};
    float fade = 1.0 - smoothstep(14.0, 60.0, dist);
    float wear = farFbm(rp * 0.21 + 3.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(realLum(diffuseColor.rgb)) * vec3(1.02, 1.0, 0.94), 0.35);
    diffuseColor.rgb *= (0.72 + wear * 0.65) * mix(1.0, 0.35 + 0.65 * realLum(grit), 0.55 * fade);
    diffuseColor.rgb = mix(diffuseColor.rgb, rustTone * 0.85, rust * 0.6);
    float seam = min(abs(fract(rp.x / 3.0) - 0.5) * 3.0, abs(fract(rp.y / 9.0) - 0.5) * 9.0);
    diffuseColor.rgb *= 1.0 - 0.35 * (1.0 - smoothstep(0.012, 0.045, seam)) * fade;
    float pool = farFbm(rp * 0.13 + 44.0) * 0.7 + farNoise(rp * 0.9) * 0.3;
    realWet = smoothstep(0.595, 0.62, pool) * up;
    diffuseColor.rgb *= 1.0 - smoothstep(0.54, 0.61, pool) * up * 0.5;
    tilt *= 0.4 * fade * (1.0 - realWet * 0.9);`,
  // Pintura de barco (torre, grúas, barandas, máquinas): óxido en las esquinas y chorreaduras
  steel: `
    ${FLATTEN(0.45)}
    ${RUST(0.45)}
    float wear = farFbm(rp * 0.5 + 3.0);
    float grey = realLum(diffuseColor.rgb);
    diffuseColor.rgb = mix(vec3(grey), diffuseColor.rgb, 0.84) * (0.74 + wear * 0.42) * mix(vec3(1.0), vec3(0.86, 0.8, 0.72), (1.0 - up) * smoothstep(0.46, 0.75, drip));
    diffuseColor.rgb = mix(diffuseColor.rgb, max(rustTone, diffuseColor.rgb * vec3(0.62, 0.4, 0.26)), rust * 0.6);
    tilt = vec2(0.0);`,
  // Pisos y paredes bajo cubierta: roce y mugre, nada de óxido grande
  indoor: `
    float wear = farFbm(rp * 0.6 + 3.0);
    float scuff = farFbm(vec2(along * 2.4, rp.y * 0.5) + 13.0);
    diffuseColor.rgb = mix(vec3(realLum(diffuseColor.rgb)), diffuseColor.rgb, 0.8) * (0.74 + wear * 0.4) * (1.0 - 0.2 * smoothstep(0.5, 0.72, scuff));
    tilt = vec2(0.0);`,
  // Contenedor: el marco negro de dibujo toma la pintura de su marca, el techo se decolora y el óxido sale de las esquinas
  container: `
    ${RUST(0.8)}
    float fade = 1.0 - smoothstep(12.0, 55.0, dist);
    float wear = farFbm(rp * 0.55 + vRealSeed * 11.0);
    float frame = 1.0 - smoothstep(0.026, 0.034, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
    diffuseColor.rgb = mix(diffuseColor.rgb, uBrand * 0.7, frame);
    float grey = realLum(diffuseColor.rgb);
    diffuseColor.rgb = mix(vec3(grey) * vec3(1.04, 1.0, 0.95), diffuseColor.rgb, 0.84 - up * 0.14);
    diffuseColor.rgb *= (0.84 + wear * 0.5) * (0.9 + 0.22 * vRealSeed) * (1.0 - (1.0 - up) * 0.3 * smoothstep(0.46, 0.72, drip));
    vec3 grit = ${layer(LAYER.sand, 1 / 1.6)};
    diffuseColor.rgb *= mix(1.0, min(realLum(grit), 1.3), (0.14 + up * 0.2) * fade);
    diffuseColor.rgb = mix(diffuseColor.rgb, rustTone, rust * (0.55 + frame * 0.3));
    tilt *= 0.14 * fade;
    realOrm.x = 1.0; // sin oclusión del grano: la cara en sombra no puede quedar más oscura que sin el parche`
});

/** Qué parche le toca a cada textura del pueblo (puebloTextures.js). */
export const PUEBLO_KINDS = Object.freeze({ sand: 'sand', street: 'street', concrete: 'walk', grass: 'yard', siding: 'siding', shingle: 'shingle', wood: 'wood', paint: 'paint', rock: 'redRock' });

/**
 * Parche de un material del barco, por su nombre en el GLB; null: queda igual (vidrios, luces, tableros, mapas, cuerdas).
 * @param {string} name
 * @param {boolean} [indoors] bajo cubierta
 */
export function shipMaterialKind(name, indoors = false) {
  if (/deck_steel/.test(name)) return 'deck';
  if (/mat_hull_(red|grey)/.test(name)) return 'hull';
  if (/interior_|engine_floor|bathroom_tile|locker|stainless|generator/.test(name)) return 'indoor';
  if (/tower_white|crane_yellow|funnel|hazard|bay_decal|liso/.test(name)) return indoors ? 'indoor' : 'steel';
  return null;
}

const PARS = `
${GROUND_PARS}
${DESERT_SAND}
varying float vRealSeed;
varying vec2 vRealAxis;
uniform vec3 uBrand;
float realWet = 0.0;
`;

// Un contenedor se mueve (cae, y hay más de cien iguales): su óxido va en sus propias medidas y cambia con el sitio donde está
const VERTEX = `
  vRealSeed = 0.5;
  vRealAxis = vec2(1.0, 0.0);
  #ifdef USE_INSTANCING
    vRealAt = transformed * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vRealSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
    vRealAxis = normalize(instanceMatrix[0].xz);
  #else
    vRealAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif`;

/**
 * @param {THREE.Material & { userData: any, map?: any }} mat Standard, Lambert o Toon
 * @param {keyof typeof SCENARIO_KINDS | null} kind
 * @param {string} [brand] color de la marca (contenedores)
 */
export function applyRealScenario(mat, kind, brand = '#666666') {
  if (!kind || mat.userData.realScenario || !terrainPbrTextures()) return mat;
  mat.userData.realScenario = kind;
  const uBrand = { value: new THREE.Color(brand) };
  return chain(mat, `scenario-real-${kind}-v1`, (shader) => injectRealScenario(shader, kind, terrainPbrTextures(), uBrand));
}

/** El parche en sí (`t`: las capas del suelo). */
export function injectRealScenario(shader, kind, t, uBrand) {
  Object.assign(shader.uniforms, { uReal: REAL, uBrand, tPbrAlbedo: { value: t.albedo }, tPbrNormal: { value: t.normal }, tPbrOrm: { value: t.orm } });
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRealAt;\nvarying float vRealSeed;\nvarying vec2 vRealAxis;')
    .replace('#include <project_vertex>', `#include <project_vertex>${VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${PARS}`)
    // Luz corrida en vez de los escalones del estilo de dibujo (solo la tiene el Toon)
    .replace('#include <gradientmap_pars_fragment>', `uniform sampler2D gradientMap;
vec3 getGradientIrradiance(vec3 normal, vec3 lightDirection) {
  float dotNL = dot(normal, lightDirection);
  if (uReal > 0.5) return vec3(mix(0.3, 1.0, smoothstep(-0.35, 0.95, dotNL))); // la cara en sombra no queda negra: ahí se esconde gente
  return vec3(texture2D(gradientMap, vec2(dotNL * 0.5 + 0.5, 0.0)).r);
}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
if (uReal > 0.5) {
  // Se lee por el lado al que mira la cara: así el grano mide lo mismo en el piso y en un muro
  vec3 wdx = dFdx(vRealAt);
  vec3 wdy = dFdy(vRealAt);
  vec3 face = abs(normalize(cross(wdx, wdy)));
  float up = step(max(face.x, face.z), face.y);
  float sideX = (1.0 - up) * step(face.z, face.x);
  vec2 rp = up > 0.5 ? vRealAt.xz : (sideX > 0.5 ? vRealAt.zy : vRealAt.xy);
  vec2 rdx = up > 0.5 ? wdx.xz : (sideX > 0.5 ? wdx.zy : wdx.xy);
  vec2 rdy = up > 0.5 ? wdy.xz : (sideX > 0.5 ? wdy.zy : wdy.xy);
  float along = rp.x;
  float dist = length(vViewPosition);
  vec2 tilt = vec2(0.0);
  ${SCENARIO_KINDS[kind]}
  realBump = up > 0.5 ? vec3(tilt.x, 0.0, tilt.y) : (sideX > 0.5 ? vec3(0.0, tilt.y, tilt.x) : vec3(tilt.x, tilt.y, 0.0));
  realBump.xz = realBump.x * vRealAxis + realBump.z * vec2(-vRealAxis.y, vRealAxis.x);
}`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (uReal > 0.5) roughnessFactor = clamp(realOrm.y, 0.3, 1.0);')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uReal > 0.5) normal = normalize(normal + (viewMatrix * vec4(realBump, 0.0)).xyz);`)
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nif (uReal > 0.5) reflectedLight.indirectDiffuse *= mix(1.0, realOrm.x, 0.8);')
    // El charco refleja el color de la niebla: sigue el día, la noche y la tormenta
    .replace('#include <opaque_fragment>', `#ifdef USE_FOG
  if (uReal > 0.5 && realWet > 0.01) {
  float graze = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  outgoingLight = mix(outgoingLight, fogColor * 0.6, realWet * (0.04 + 0.5 * graze * graze * graze * graze));
  }
  #endif
  #include <opaque_fragment>`);
}

/**
 * Cerros del desierto: arena al pie y arenisca en capas con cárcavas, en vez de triángulos de un solo color. La malla trae
 * `aHillNormal` (normal suave) además de sus caras planas (horizonLandscape.js).
 * @param {{ uniforms: Record<string, unknown>, vertexShader: string, fragmentShader: string }} shader Lambert
 */
export function injectRealDesert(shader, t = terrainPbrTextures()) {
  if (!t) return;
  Object.assign(shader.uniforms, { uReal: REAL, tPbrAlbedo: { value: t.albedo }, tPbrNormal: { value: t.normal }, tPbrOrm: { value: t.orm } });
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aHillNormal;\nvarying vec3 vRealAt;\nvarying vec3 vHillNormal;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRealAt = position;\nvHillNormal = aHillNormal;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${GROUND_PARS}\n${DESERT_SAND}\nvarying vec3 vHillNormal;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
if (uReal > 0.5) {
  vec3 hn = normalize(vHillNormal);
  vec2 rp = vRealAt.xz;
  vec2 tilt = vec2(0.0);
  vec3 sand = desertSand(rp, dFdx(rp), dFdy(rp), length(vViewPosition), tilt);
  float broad = farFbm(rp * 0.012);
  // Cárcavas: surcos que bajan por la ladera (el ruido solo cambia en planta)
  float gully = farFbm(rp * 0.055 + broad * 2.0);
  float fine = farFbm(rp * 0.23 + vRealAt.y * 0.02 + 9.0);
  // Capas de arenisca, onduladas y de grosores distintos
  float level = vRealAt.y + (broad - 0.5) * 34.0 + (gully - 0.5) * 7.0;
  float bed = farNoise(vec2(level * 0.075, 1.5)) * 0.6 + farNoise(vec2(level * 0.31, 7.5)) * 0.4;
  vec2 cp = vec2(rp.x + rp.y, vRealAt.y * 1.4);
  float stone = dot(texture(tPbrAlbedo, vec3(cp / 61.0, 4.0)).rgb + texture(tPbrAlbedo, vec3(cp.yx / 17.0, 4.0)).rgb, vec3(1.8));
  vec3 rock = mix(vec3(0.27, 0.13, 0.078), vec3(0.5, 0.325, 0.2), smoothstep(0.25, 0.75, bed));
  rock = mix(rock, vec3(0.42, 0.36, 0.3), smoothstep(0.55, 0.75, broad) * 0.35);
  rock *= (0.42 + stone * 0.85) * (0.55 + gully * 0.6 + fine * 0.35);
  // La arena trepa por lo tendido y se corta contra la roca
  float steep = 1.0 - hn.y;
  float cover = smoothstep(0.3, 0.12, steep + (gully - 0.5) * 0.35 + (fine - 0.5) * 0.12) * (1.0 - 0.65 * smoothstep(60.0, 150.0, vRealAt.y));
  cover = max(cover, 1.0 - smoothstep(0.0, 9.0, vRealAt.y - ${(PUEBLO_GROUND_Y + 1).toFixed(1)} + (fine - 0.5) * 8.0));
  diffuseColor.rgb = mix(rock, sand, cover);
  vec3 across = vec3(-hn.z, 0.0, hn.x);
  realBump = across * ((gully - 0.5) * 1.5 + (fine - 0.5) * 0.9) * (1.0 - cover) + vec3(0.0, (bed - 0.5) * 0.7, 0.0) * (1.0 - cover);
}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uReal > 0.5) normal = normalize((viewMatrix * vec4(normalize(vHillNormal) + realBump, 0.0)).xyz);`);
}

/** Lo que tapa el césped sin tener choque: caminos y entradas de garaje. */
const PAVED = /^(path|driveway)-/;
/** Separación entre una mata y el borde de lo que no es césped (m). */
const LAWN_GAP = 0.3;

/**
 * Dónde crece el pasto con volumen del pueblo (GroundCover.useLawn): los jardines, menos casas, caminos y objetos.
 * @param {any} map
 * @param {(x: number, z: number) => string} zoneAt puebloGround.js
 */
export function puebloLawnField(map, zoneAt) {
  const paved = map.scenarioPieces.filter((p) => PAVED.test(p.model)).map((p) => {
    const [w, , d] = PUEBLO_ATOMICO_MODELS[p.model].dims;
    const turned = Math.abs(Math.sin(p.yaw)) > 0.5;
    return { x: p.x, z: p.z, hx: (turned ? d : w) / 2 + LAWN_GAP, hz: (turned ? w : d) / 2 + LAWN_GAP };
  });
  const isGrass = (x, z) => Math.abs(z) < PUEBLO_GROUND.lawnBackZ && zoneAt(x, z) === 'grass';
  return {
    /** Altura del césped en ese punto; -Infinity donde no crece. */
    heightAt(x, z) {
      if (!isGrass(x, z) || !isGrass(x + LAWN_GAP, z) || !isGrass(x - LAWN_GAP, z) || !isGrass(x, z + LAWN_GAP) || !isGrass(x, z - LAWN_GAP)) return -Infinity;
      if (paved.some((p) => Math.abs(x - p.x) < p.hx && Math.abs(z - p.z) < p.hz)) return -Infinity;
      for (const c of map.colliders.queryNear(x, z, 0.6)) {
        if (c.type !== 'box' || c.enabled === false || c.minY > PUEBLO_GROUND_Y + 0.9) continue;
        if (x > c.minX - 0.15 && x < c.maxX + 0.15 && z > c.minZ - 0.15 && z < c.maxZ + 0.15) return -Infinity;
      }
      return PUEBLO_GROUND_Y;
    }
  };
}
