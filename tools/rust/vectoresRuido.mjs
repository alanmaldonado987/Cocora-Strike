// tools/rust/vectoresRuido.mjs
// Vectores del ruido y la rejilla de shared/math.js para comprobar que cocora-math (noise.rs, grid.rs, geom.rs) da lo
// mismo, bit a bit.
//
//   node tools/rust/vectoresRuido.mjs
//
// Escribe rust/cocora-math/tests/data/ruido.txt con el formato de math.txt: «función arg1 [arg2 …] resultado», cada
// número como los 64 bits del double en hexadecimal.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createRNG,
  distToSegment,
  fbm2D,
  gridToWorldX,
  hash2D,
  smoothstep,
  valueNoise2D,
  worldToGridX
} from '../../shared/math.js';

const rng = createRNG(20261219);
const view = new DataView(new ArrayBuffer(8));
/** @param {number} x */
const bits = (x) => {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
};
/** @param {number} a @param {number} b */
const uniform = (a, b) => a + (b - a) * rng();
/** @param {number} a @param {number} b */
const int = (a, b) => Math.floor(uniform(a, b + 1));

const SEEDS = [0, 1, 42, 1337, 4294967295];
const lines = [];
/** @param {string} name @param {number[]} args @param {number} result */
const push = (name, args, result) => lines.push(`${name} ${[...args, result].map(bits).join(' ')}`);

for (let i = 0; i < 4000; i++) {
  const seed = SEEDS[i % SEEDS.length];
  // Índices negativos, semillas grandes y algún valor fraccionario o fuera de i32 (Math.imul los trunca)
  const ix = i % 50 === 0 ? uniform(-3e9, 3e9) : int(-400, 400);
  const iz = i % 70 === 0 ? uniform(-10, 10) : int(-400, 400);
  push('hash2d', [ix, iz, seed], hash2D(ix, iz, seed));
}
for (let i = 0; i < 4000; i++) {
  const seed = SEEDS[i % SEEDS.length];
  const x = uniform(-700, 700);
  const z = uniform(-700, 700);
  push('value_noise_2d', [x, z, seed], valueNoise2D(x, z, seed));
  const octaves = [1, 4, 6][i % 3];
  push('fbm_2d', [x, z, seed, octaves], fbm2D(x, z, seed, octaves));
}
for (let i = 0; i < 1000; i++) {
  const t = uniform(-0.5, 1.5);
  push('smoothstep', [t], smoothstep(t));
  const g = i % 4 === 0 ? int(-10, 330) : uniform(-400, 400);
  push('grid_to_world', [g], gridToWorldX(g));
  const w = uniform(-400, 400);
  push('world_to_grid', [w], worldToGridX(w));
}
for (let i = 0; i < 4000; i++) {
  const [px, pz, ax, az] = [uniform(-700, 700), uniform(-700, 700), uniform(-700, 700), uniform(-700, 700)];
  // Uno de cada diez, segmento degenerado (lenSq < 1e-6): distancia al punto A
  const degenerate = i % 10 === 0;
  const bx = degenerate ? ax + uniform(-4e-4, 4e-4) : uniform(-700, 700);
  const bz = degenerate ? az + uniform(-4e-4, 4e-4) : uniform(-700, 700);
  push('dist_to_segment', [px, pz, ax, az, bx, bz], distToSegment(px, pz, ax, az, bx, bz));
}

const out = fileURLToPath(new URL('../../rust/cocora-math/tests/data/ruido.txt', import.meta.url));
writeFileSync(out, `${lines.join('\n')}\n`);
console.log(`${lines.length} casos → ${out}`);
