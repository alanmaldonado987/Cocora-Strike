// tools/rust/vectoresMath.mjs
// Vectores de prueba de las funciones matemáticas que usa shared/ para comprobar que cocora_math::js
// (rust/cocora-math/src/js.rs) da exactamente lo mismo, bit a bit.
//
//   node tools/rust/vectoresMath.mjs
//
// sin, cos, tan, pow, exp, atan2, atan, asin y acos salen de shared/detMath.js (dsin, dcos, dtan, dpow, dexp, datan2,
// datan, dasin, dacos: el puerto de libm que usa shared/ en vez de Math.*, docs/MIGRACION_RUST.md, «Fase 1a»); las
// demás, de Math.* de V8.
//
// Escribe rust/cocora-math/tests/data/math.txt: una línea por caso, «función arg1 [arg2 …] resultado», cada número como
// los 64 bits del double en hexadecimal. imul, to_int32 y to_uint32 guardan su resultado entero como double.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRNG } from '../../shared/math.js';
import { dsin, dcos, dtan, dpow, dexp, datan2, datan, dasin, dacos } from '../../shared/detMath.js';

const PER_FUNCTION = 1000;
const rng = createRNG(20261219);
const view = new DataView(new ArrayBuffer(8));
/** @param {number} x */
const bits = (x) => {
  view.setFloat64(0, x);
  return view.getBigUint64(0).toString(16).padStart(16, '0');
};
/** Double siguiente (dir = 1) o anterior (dir = -1) a x, para x finito distinto de 0. @param {number} x @param {1|-1} dir */
function ulp(x, dir) {
  view.setFloat64(0, x);
  const v = view.getBigUint64(0);
  view.setBigUint64(0, (x > 0) === (dir > 0) ? v + 1n : v - 1n);
  return view.getFloat64(0);
}
/** @param {number} a @param {number} b */
const uniform = (a, b) => a + (b - a) * rng();

// Entradas especiales que van en todas las funciones (Review Focus del plan)
const SPECIALS = [
  0, -0, NaN, Infinity, -Infinity, 5e-324, -5e-324, 0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 0.49999999999999994,
  -0.49999999999999994, 2 ** 52 + 0.5, 2 ** 52 + 1, 1e308, -1e308, 2 ** 31, -(2 ** 31) - 1, 2 ** 32 + 5, 1, -1,
  Math.PI, -Math.PI, Math.PI / 2, 1e-300, 4294967295,
  // ToInt32 de enteros grandes: cerca de i64 y por encima (2^84 en adelante ya es múltiplo de 2^32)
  2 ** 63, -(2 ** 63), 2 ** 63 + 2 ** 20, 2 ** 70 + 2 ** 40 + 2 ** 19, -(2 ** 70) - 2 ** 33, 2 ** 83 + 2 ** 31, 2 ** 84, -(2 ** 53) - 2
];

/** ToInt32 / ToUint32 de ECMAScript */
const toInt32 = (x) => x | 0;
const toUint32 = (x) => x >>> 0;

/**
 * función → [implementación, número de argumentos, generador de un argumento normal]
 * @type {Record<string, [(...a: number[]) => number, number, () => number]>}
 */
const FUNCTIONS = {
  sin: [dsin, 1, () => uniform(-10000, 10000)],
  cos: [dcos, 1, () => uniform(-10000, 10000)],
  tan: [dtan, 1, () => uniform(-10000, 10000)],
  atan: [datan, 1, () => uniform(-2000, 2000)],
  asin: [dasin, 1, () => uniform(-1.2, 1.2)],
  acos: [dacos, 1, () => uniform(-1.2, 1.2)],
  exp: [dexp, 1, () => (rng() < 0.9 ? uniform(-50, 50) : uniform(-750, 750))],
  sqrt: [Math.sqrt, 1, () => (rng() < 0.9 ? uniform(0, 1e6) : uniform(-10, 10))],
  atan2: [datan2, 2, () => uniform(-2000, 2000)],
  pow: [dpow, 2,() => (rng() < 0.5 ? uniform(-10, 10) : Math.round(uniform(-50, 50)))],
  round: [Math.round, 1, () => (rng() < 0.5 ? Math.round(uniform(-4000, 4000)) / 2 : uniform(-2000, 2000))],
  floor: [Math.floor, 1, () => uniform(-2000, 2000)],
  ceil: [Math.ceil, 1, () => uniform(-2000, 2000)],
  sign: [Math.sign, 1, () => uniform(-2000, 2000)],
  abs: [Math.abs, 1, () => uniform(-2000, 2000)],
  max: [Math.max, 2, () => (rng() < 0.2 ? Math.round(uniform(-3, 3)) : uniform(-2000, 2000))],
  min: [Math.min, 2, () => (rng() < 0.2 ? Math.round(uniform(-3, 3)) : uniform(-2000, 2000))],
  imul: [Math.imul, 2, () => (rng() < 0.7 ? Math.round(uniform(-(2 ** 33), 2 ** 33)) : uniform(-1e6, 1e6))],
  to_int32: [toInt32, 1, () => uniform(-1e10, 1e10)],
  to_uint32: [toUint32, 1, () => uniform(-1e10, 1e10)]
};

// Se anota con qué Node y sistema salieron (las de V8 podrían cambiar con su versión; las de detMath.js, no)
const lines = [`# node ${process.version} v8 ${process.versions.v8} ${process.platform} ${process.arch}`];
/** @param {string} name @param {number[]} args @param {(...a: number[]) => number} fn */
const push = (name, args, fn) => lines.push(`${name} ${args.map(bits).join(' ')} ${bits(fn(...args))}`);

for (const [name, [fn, arity, gen]] of Object.entries(FUNCTIONS)) {
  for (const s of SPECIALS) {
    if (arity === 1) push(name, [s], fn);
    else {
      push(name, [s, gen()], fn);
      push(name, [gen(), s], fn);
    }
  }
  if (arity === 2) for (const a of SPECIALS) for (const b of [0, -0, NaN, Infinity, -Infinity, 1, -1, 0.5]) push(name, [a, b], fn);
  for (let i = 0; i < PER_FUNCTION; i++) push(name, Array.from({ length: arity }, gen), fn);
}

// hypot con 2, 3, 4 y 6 argumentos (shared/ los usa todos), con especiales mezclados
for (const n of [2, 3, 4, 6]) {
  for (let i = 0; i < PER_FUNCTION; i++) {
    const args = Array.from({ length: n }, () => (rng() < 0.03 ? SPECIALS[Math.floor(rng() * SPECIALS.length)] : uniform(-2000, 2000)));
    push('hypot', args, Math.hypot);
  }
  for (const s of SPECIALS) push('hypot', [s, ...Array.from({ length: n - 1 }, () => uniform(-2000, 2000))], Math.hypot);
}
push('hypot', [0, 0], Math.hypot);
push('hypot', [-0, -0, -0], Math.hypot);
push('hypot', [NaN, Infinity], Math.hypot);
push('hypot', [-Infinity, NaN, 3], Math.hypot);
push('hypot', [1e200, 1e200], Math.hypot);
push('hypot', [1e-200, 1e-200, 1e-200], Math.hypot);

// ─── Ramas de shared/detMath.js (puerto de libm): cada camino de sin, cos, pow y atan2 ───

const bitView = new DataView(new ArrayBuffer(8));
/** Double a partir de sus palabras alta y baja. @param {number} hi @param {number} lo */
const fromWords = (hi, lo) => {
  bitView.setUint32(0, hi >>> 0);
  bitView.setUint32(4, lo >>> 0);
  return bitView.getFloat64(0);
};
/** El double que está `k` pasos (ULP) más allá de x, en su mismo signo (k puede ser negativo). @param {number} x @param {number} k */
const ulpStep = (x, k) => {
  bitView.setFloat64(0, x);
  bitView.setBigUint64(0, bitView.getBigUint64(0) + BigInt(k));
  return bitView.getFloat64(0);
};
/** x y sus vecinos a ±1..r ULP. @param {number} x @param {number} r */
const around = (x, r) => Array.from({ length: 2 * r + 1 }, (_, i) => ulpStep(x, i - r));

// sin y cos: los cortes de la palabra alta (|x| ~ π/4, 3π/4, 5π/4, 7π/4, 9π/4, 2^20·π/2), los umbrales de x diminuto,
// múltiplos de π/2 (las cancelaciones del caso medio: π/2, π, 3π/2, 2π…) y argumentos grandes (rem_pio2_large)
const TRIG = [];
for (const hi of [0x3fe921fb, 0x4002d97c, 0x400f6a7a, 0x4015fdbc, 0x401c463b, 0x4012d97c, 0x401921fb, 0x413921fb, 0x3e500000, 0x3e46a09e]) {
  TRIG.push(fromWords(hi - 1, 0xffffffff), fromWords(hi, 0), fromWords(hi, 0x80000000), fromWords(hi, 0xffffffff), fromWords(hi + 1, 0));
}
TRIG.push(...around(Math.PI / 4, 2), ...around(2 ** 20 * (Math.PI / 2), 2));
for (let k = 1; k <= 16; k++) TRIG.push(...around(k * (Math.PI / 2), 3));
for (let i = 0; i < 60; i++) TRIG.push(...around(Math.round(uniform(1, 2 ** 20)) * (Math.PI / 2), 1));
TRIG.push(1e6, 1e9, 2 ** 30, 1e15, 2 ** 60, 1e300, Number.MAX_VALUE, 2 ** 1023, 1e22, 2 ** 52 + 1, 2 ** 53 - 1, 1e5 + 0.5);
TRIG.push(5e-324, 2.2250738585072014e-308, 2.225073858507201e-308, 1e-310, 2 ** -27, 2 ** -26, 1e-9);
// El peor caso conocido de la reducción (el más cercano a un múltiplo de π/2 entre los doubles): 6381956970095103·2^797
TRIG.push(...around(6381956970095103 * 2 ** 797, 2));
// Grandes al azar, de 2^20 a 2^1023 en escala logarítmica
for (let i = 0; i < 220; i++) TRIG.push(2 ** uniform(20, 1023.9));
for (const x of TRIG) {
  for (const v of [x, -x]) {
    push('sin', [v], dsin);
    push('cos', [v], dcos);
  }
}

// pow: bases negativas con exponentes enteros pares, impares y no enteros; resultados que desbordan por arriba y por
// abajo (y subnormales); ±0 con exponentes negativos; −∞; y = 0.5, ±0, ±1, 2; |y| > 2^31 y > 2^64 con x cerca de 1
const POW_X = [-0.5, -1, -2, -3, -10, -1e-5, -1e5, -1.5, -Infinity, -0, 0, Infinity, 2, 10, 0.5, 1e-10, 1e10, 3.7, NaN, 5e-324, 1e-310];
const POW_Y = [
  0, -0, 1, -1, 2, -2, 3, -3, 0.5, -0.5, 1.5, 21, 1 / 3, 2 ** 52 + 1, 2 ** 53, 2 ** 53 + 2, 2 ** 31 + 1, 2 ** 64 * 1.5,
  1e300, Infinity, -Infinity, NaN, 1023.9, 1024, 1024.1, 1075, -1074, -1075, -1076, -1075.5, 1e5, -1e5, 2 ** 31 + 0.5, 2 ** 63, -(2 ** 63)
];
for (const x of POW_X) for (const y of POW_Y) push('pow', [x, y], dpow);
for (const x of [1 + 2 ** -30, 1 - 2 ** -30, 1 + 2 ** -52, 1 - 2 ** -53, 1 + 2 ** -21, -(1 + 2 ** -30), 1.0000001]) {
  for (const y of [2 ** 40, -(2 ** 40), 2 ** 62, -(2 ** 62), 2 ** 31 + 2, 2 ** 66, -(2 ** 66), 3e9 + 1]) push('pow', [x, y], dpow);
}
for (const [x, y] of [[2, -1060.5], [0.5, 1070.3], [10, -310], [10, 308.3], [10, 308.25], [2, 1023.99], [7, -380], [1e-300, 1.03], [2, -1074.5], [2, -1073.9]]) {
  push('pow', [x, y], dpow);
  push('pow', [-x, Math.round(y)], dpow);
}
for (let i = 0; i < 700; i++) push('pow', [uniform(0, 10), uniform(-5, 5)], dpow);
// Uso real del juego: rng() en [0, 1) con exponentes 1.3, 1.35 y 1.4
for (const y of [1.3, 1.35, 1.4]) for (let i = 0; i < 150; i++) push('pow', [rng(), y], dpow);

// atan2: todas las combinaciones de signos, ceros, infinitos y NaN; |y/x| alrededor de 2^60 y 2^64 (y de 2^-64 con x < 0)
const ATAN2_V = [0, -0, 1, -1, 2.5, -2.5, Infinity, -Infinity, NaN, 5e-324, -5e-324, 1e300, -1e300];
for (const y of ATAN2_V) for (const x of ATAN2_V) push('atan2', [y, x], datan2);
for (const x of [1, 3, -1, -3, 0.7, -1e-5]) {
  for (const e of [59, 60, 61, 63, 64, 65, 66, 70]) {
    for (const s of [1, -1]) {
      push('atan2', [s * x * 2 ** e, x], datan2);
      push('atan2', [s * x * 2 ** -e, x], datan2);
      push('atan2', [s * x * 2 ** e * 1.25, x], datan2);
    }
  }
}
for (let i = 0; i < 200; i++) {
  const scale = 2 ** Math.round(uniform(-80, 80));
  push('atan2', [uniform(-2000, 2000) * scale, uniform(-2000, 2000)], datan2);
}

// Number(x.toFixed(d)) (Review Focus de la fase 1c-1): en un empate exacto JS elige el entero mayor; los negativos se
// redondean por su valor absoluto; -0 da 0 y un negativo que se redondea a cero, -0; desde 1e21, el número tal cual
const toFixed = (x, d) => Number(x.toFixed(d));
for (let d = 0; d <= 6; d++) {
  for (let i = 0; i < 120; i++) {
    // Empate exacto a d decimales: (2j + 1) / 2^(d + 1), más un entero, con signo
    const j = Math.round(uniform(0, 2 ** d - 1));
    const x = (Math.round(uniform(0, 5000)) + (2 * j + 1) / 2 ** (d + 1)) * (rng() < 0.5 ? -1 : 1);
    for (const v of [x, ...(i % 4 === 0 ? [ulp(x, -1), ulp(x, 1)] : [])]) push('to_fixed', [v, d], toFixed);
  }
  for (let i = 0; i < 100; i++) push('to_fixed', [uniform(-500, 500), d], toFixed);
  for (let i = 0; i < 20; i++) push('to_fixed', [uniform(-1, 1) * 10 ** -d, d], toFixed);
}
for (let i = 0; i < 100; i++) push('to_fixed', [uniform(-1, 1) * 2 ** Math.round(uniform(-60, 75)), Math.round(uniform(0, 20))], toFixed);
for (const x of [0, -0, NaN, Infinity, -Infinity, 1e21, -1e21, 9.999999999999999e20, -9.999999999999999e20, 2 ** 53, 2 ** 53 + 2,
  -(2 ** 52) - 0.5, 2 ** 52 + 0.5, 5e-324, -5e-324, 1e-7, -1e-7, 0.5, -0.5, 1.0625, -1.0625, 2.5e-3, 0.0005, -0.0005,
  0.49999999999999994, 1.005, 1.255, 8.345, 123.4565, 999.9995]) {
  for (const d of [0, 1, 2, 3, 4, 20]) push('to_fixed', [x, d], toFixed);
}

// ─── Ramas de dtan, dexp, dasin y dacos (tarea 4b de la fase 1f-1) ───
// Van al final y con su propio generador para no mover los casos de arriba.
const rng2 = createRNG(20261221);
/** @param {number} a @param {number} b */
const uniform2 = (a, b) => a + (b - a) * rng2();

// tan: los cortes de sin/cos, |x| ≈ 0.6744 (k_tan cambia de fórmula), múltiplos de π/2 hasta 2^20 con vecinos (ahí el
// argumento reducido queda por debajo de 2^-28, donde Math.tan de V8 difiere y dtan sigue a libm) y la primera entrada
// distinta que se encontró (c136bf7e84f92d8c)
const TAN = [...TRIG, ...around(0.6744, 3), ...around(0.67434, 3), fromWords(0x3fe59428, 0), fromWords(0x3fe59427, 0xffffffff)];
for (let k = 1; k <= 40; k++) TAN.push(...around(k * (Math.PI / 2), 4));
for (let i = 0; i < 400; i++) TAN.push(...around(Math.round(uniform2(1, 2 ** 20)) * (Math.PI / 2), 2));
bitView.setBigUint64(0, 0x4136bf7e84f92d8cn);
TAN.push(bitView.getFloat64(0));
for (const x of TAN) for (const v of [x, -x]) push('tan', [v], dtan);

// exp: ±0, umbrales de x diminuto (2^-28), 0.5·ln2 y 1.5·ln2 (reducción), 708.39 (casos especiales), desborde
// (709.78…) y subdesborde (−745.13…, resultados subnormales), exp(1) = Math.E, y el uso del juego (−k·dt)
const EXP = [1, 2 ** -28, 0.34657359027997264, 1.0397207708399179, 708.3964185322641, 709.782712893384, 745.1332191019411, 740, 1e-300];
for (const hi of [0x3e300000, 0x3fd62e42, 0x3ff0a2b2, 0x4086232b]) EXP.push(fromWords(hi - 1, 0xffffffff), fromWords(hi, 0), fromWords(hi, 0xffffffff), fromWords(hi + 1, 0));
const EXP_ALL = EXP.flatMap((x) => [...around(x, 3), ...around(-x, 3)]);
for (let i = 0; i < 300; i++) EXP_ALL.push(-uniform2(0, 30) / uniform2(30, 240), uniform2(-745.2, -708), 2 ** uniform2(-60, 9.47) * (rng2() < 0.5 ? -1 : 1));
for (const x of EXP_ALL) push('exp', [x], dexp);

// asin y acos: ±1 y sus vecinos (fuera del dominio da NaN), los cortes 0.5 y 0.975 (0x3fef3333), 2^-26, 2^-57, el
// menor normal y subnormales, y valores cerca de ±1
const ARC = [1, 0.5, 0.975, fromWords(0x3fef3333, 0), 2 ** -26, 2 ** -57, fromWords(0x3c600000, 0), 2.2250738585072014e-308, 5e-324, 1e-310, 0.9999999999999999];
const ARC_ALL = ARC.flatMap((x) => [...around(x, 3), ...around(-x, 3)]);
for (let i = 0; i < 300; i++) ARC_ALL.push((rng2() < 0.5 ? -1 : 1) * (1 - 2 ** uniform2(-53, -1)), uniform2(-1, 1));
for (const x of ARC_ALL) {
  push('asin', [x], dasin);
  push('acos', [x], dacos);
}

const out = fileURLToPath(new URL('../../rust/cocora-math/tests/data/math.txt', import.meta.url));
writeFileSync(out, `${lines.join('\n')}\n`);
console.log(`${lines.length - 1} casos → ${out}`);
