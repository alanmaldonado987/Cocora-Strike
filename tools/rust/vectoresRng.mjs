// tools/rust/vectoresRng.mjs
// Vectores de prueba del generador con semilla de Node (createRNG, shared/math.js) para comprobar que el de Rust
// (rust/cocora-math) da exactamente los mismos valores, bit a bit.
//
//   node tools/rust/vectoresRng.mjs
//
// Escribe rust/cocora-math/tests/data/rng.txt: una línea por semilla, «semilla valor1 valor2 ...», cada valor como los
// 64 bits del double en hexadecimal (así no se pierde nada al pasar por texto).

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRNG } from '../../shared/math.js';

export const SEEDS = [0, 1, 7, 42, 1337, 4294967295];
export const COUNT = 1000;

const bits = (x) => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
};

const lines = SEEDS.map((seed) => {
  const rng = createRNG(seed);
  const values = Array.from({ length: COUNT }, () => bits(rng()));
  return `${seed} ${values.join(' ')}`;
});
const out = fileURLToPath(new URL('../../rust/cocora-math/tests/data/rng.txt', import.meta.url));
writeFileSync(out, `${lines.join('\n')}\n`);
console.log(`${SEEDS.length} semillas × ${COUNT} valores → ${out}`);
