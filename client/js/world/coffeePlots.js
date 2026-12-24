// client/js/world/coffeePlots.js
// Parcelas de café del Valle del Cocora (solo dibujo): un rectángulo con hileras por cada zona de COFFEE_TERRACE_ZONES. Lo
// comparten el suelo (surcos pintados en el shader), las matas (foliage.js, una hilera por lomo) y el pasto (no crece ahí).
// La superficie del mapa (pisadas, colisiones) no cambia.

import { COFFEE_TERRACE_ZONES } from '/shared/map/pois.data.js';

/** Distancia entre hileras (m). */
export const COFFEE_ROW_STEP = 2.92;
/** Media parcela: a lo largo de las hileras y de lado a lado (5 hileras a cada lado del centro). */
const HALF_ALONG = 21;
const HALF_ACROSS = COFFEE_ROW_STEP * 5.5;

export const COFFEE_PLOTS = Object.freeze(COFFEE_TERRACE_ZONES.map((z, i) => {
  const ang = i === 1 ? -0.82 : 0.71;
  // (nx, nz): de una hilera a la otra. A lo largo: (-nz, nx)
  return Object.freeze({ x: z.x, z: z.z, r: z.r, nx: Math.cos(ang), nz: Math.sin(ang), halfAlong: HALF_ALONG, halfAcross: HALF_ACROSS });
}));

/** Parcela que contiene el punto (con `margin` metros de más), o null. */
export function coffeePlotAt(x, z, margin = 0) {
  for (const p of COFFEE_PLOTS) {
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx * p.nx + dz * p.nz) <= p.halfAcross + margin && Math.abs(-dx * p.nz + dz * p.nx) <= p.halfAlong + margin) return p;
  }
  return null;
}

/**
 * Sitios de las matas de una zona: una hilera por lomo, repartidas por igual en los sitios libres.
 * @param {typeof COFFEE_PLOTS[number]} plot
 * @param {number} count matas que hay que colocar
 * @param {(x: number, z: number) => boolean} free
 */
export function coffeeRowSpots(plot, count, free) {
  const spots = [];
  const rows = Math.floor(plot.halfAcross / COFFEE_ROW_STEP);
  for (let row = -rows; row <= rows; row++) {
    for (let along = -plot.halfAlong + 1.2; along <= plot.halfAlong - 1.2; along += 0.8) {
      const x = plot.x + plot.nx * row * COFFEE_ROW_STEP - plot.nz * along;
      const z = plot.z + plot.nz * row * COFFEE_ROW_STEP + plot.nx * along;
      if (free(x, z)) spots.push({ x, z });
    }
  }
  if (spots.length <= count) return spots;
  return Array.from({ length: count }, (_, i) => spots[Math.floor(((i + 0.5) * spots.length) / count)]);
}

const f = (v) => v.toFixed(4);
/**
 * GLSL: peso de la parcela (0-1) en un punto del mundo; `ridge` = 1 en el lomo de la hilera y `bump` = pendiente del surco.
 * Necesita splatNoise (terrainSplat.js).
 */
export const COFFEE_PLOT_GLSL = `
float coffeePlot(vec2 p, out float ridge, out vec2 bump) {
  ridge = 0.0;
  bump = vec2(0.0);
  vec4 plot;
  vec2 d;
${COFFEE_PLOTS.map((p, i) => `  ${i ? 'else if' : 'if'} (distance(p, vec2(${f(p.x)}, ${f(p.z)})) < 40.0) plot = vec4(${f(p.x)}, ${f(p.z)}, ${f(p.nx)}, ${f(p.nz)});`).join('\n')}
  else return 0.0;
  d = p - plot.xy;
  float across = dot(d, plot.zw);
  float along = dot(d, vec2(-plot.w, plot.z));
  float outside = max(abs(across) - ${f(HALF_ACROSS)}, abs(along) - ${f(HALF_ALONG)}) + splatNoise(p * 1.3) * 0.7;
  float phase = across * ${f((Math.PI * 2) / COFFEE_ROW_STEP)} + (splatNoise(p * 0.8) - 0.5) * 0.7;
  ridge = 0.5 + 0.5 * cos(phase);
  bump = plot.zw * sin(phase);
  return 1.0 - smoothstep(0.1, 0.9, outside);
}
// Tierra labrada oscura en el surco y follaje de café sobre el lomo, con huecos entre matas
vec3 coffeeGround(vec2 p, float ridge, vec3 soilDetail) {
  vec3 soil = vec3(0.112, 0.056, 0.026) * soilDetail * mix(0.62, 1.15, smoothstep(0.05, 0.5, ridge));
  float leaf = smoothstep(0.62, 0.86, ridge + (splatNoise(p * 2.1) - 0.5) * 0.5);
  vec3 bush = mix(vec3(0.030, 0.078, 0.018), vec3(0.075, 0.150, 0.030), splatNoise(p * 4.7));
  return mix(soil, bush, leaf * 0.88);
}
`;
