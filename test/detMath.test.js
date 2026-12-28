// shared/detMath.js: puerto de libm (Rust) de sin, cos, pow, atan2, atan, exp, tan, asin y acos. La paridad bit a bit
// con Rust la prueban rust/cocora-math/tests/js_paridad.rs y tools/rust/vectoresMath.mjs; aquí, los valores especiales,
// que sin, cos, pow y atan2 no se alejan más de un ULP de Math.* y que atan, exp, tan, asin y acos son iguales bit a bit
// a Math.* de Node (prueba independiente de Rust de que no están mal portadas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dsin, dcos, dpow, datan2, datan, dexp, dtan, dasin, dacos } from '../shared/detMath.js';
import { createRNG } from '../shared/math.js';

const view = new DataView(new ArrayBuffer(8));

/** Bits del double como BigInt sin signo. @param {number} x */
function bits(x) {
  view.setFloat64(0, x);
  return view.getBigUint64(0);
}

/** Double a partir de sus bits en hexadecimal. @param {string} hex */
function fromHex(hex) {
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
}

/** Distancia en ULP entre dos doubles finitos (cruza el cero sin saltos). @param {number} a @param {number} b */
function ulps(a, b) {
  const ord = (x) => {
    const u = bits(x);
    return u >> 63n ? -(u & 0x7fffffffffffffffn) : u;
  };
  const d = ord(a) - ord(b);
  return Number(d < 0n ? -d : d);
}

/** Igualdad bit a bit (así distingue 0 de -0). @param {number} got @param {number} expected @param {string} msg */
function same(got, expected, msg) {
  if (Number.isNaN(expected)) assert.ok(Number.isNaN(got), `${msg}: ${got} debía ser NaN`);
  else assert.equal(bits(got), bits(expected), `${msg}: ${got} frente a ${expected}`);
}

test('dsin y dcos: ceros con signo, NaN, infinitos y argumentos diminutos', () => {
  same(dsin(0), 0, 'sin(0)');
  same(dsin(-0), -0, 'sin(-0)');
  same(dcos(0), 1, 'cos(0)');
  same(dcos(-0), 1, 'cos(-0)');
  for (const x of [NaN, Infinity, -Infinity]) {
    same(dsin(x), NaN, `sin(${x})`);
    same(dcos(x), NaN, `cos(${x})`);
  }
  same(dsin(5e-324), 5e-324, 'sin(subnormal)');
  same(dsin(-5e-324), -5e-324, 'sin(-subnormal)');
  same(dsin(1e-9), 1e-9, 'sin(x) = x con |x| < 2^-26');
  same(dcos(1e-9), 1, 'cos(x) = 1 con |x| < 2^-27·√2');
  // Caso de prueba de libm (sin.rs, test_near_pi): cerca de π, con cancelación
  same(dsin(fromHex('400921fb000fd5dd')), fromHex('3ea50d15ced1a4a2'), 'sin cerca de π');
});

test('dsin y dcos: argumentos enormes (reducción de rem_pio2_large) dan valores en [-1, 1] y la identidad pitagórica', () => {
  for (const x of [1e6, 1e9, 2 ** 30, 1e15, 2 ** 60, 1e300, Number.MAX_VALUE, -1e22, 6381956970095103 * 2 ** 797]) {
    const s = dsin(x);
    const c = dcos(x);
    assert.ok(Math.abs(s) <= 1 && Math.abs(c) <= 1, `sin/cos(${x}) fuera de [-1, 1]`);
    assert.ok(Math.abs(s * s + c * c - 1) < 1e-15, `sin² + cos² de ${x}`);
    assert.ok(ulps(s, Math.sin(x)) <= 1, `sin(${x}) a más de 1 ULP de Math.sin`);
    assert.ok(ulps(c, Math.cos(x)) <= 1, `cos(${x}) a más de 1 ULP de Math.cos`);
  }
});

test('dpow: reglas de JavaScript antes que las de C', () => {
  // exponente NaN da NaN siempre (en C, pow(1, NaN) es 1)
  same(dpow(1, NaN), NaN, 'pow(1, NaN)');
  same(dpow(2, NaN), NaN, 'pow(2, NaN)');
  // |x| == 1 con exponente ±∞ da NaN (en C, 1)
  for (const x of [1, -1]) for (const y of [Infinity, -Infinity]) same(dpow(x, y), NaN, `pow(${x}, ${y})`);
  same(dpow(1, 5), 1, 'pow(1, 5)');
});

test('dpow: valores especiales', () => {
  // x^±0 = 1, también con x = NaN
  for (const x of [NaN, 0, -0, Infinity, -Infinity, 3, -3]) {
    same(dpow(x, 0), 1, `pow(${x}, 0)`);
    same(dpow(x, -0), 1, `pow(${x}, -0)`);
  }
  same(dpow(NaN, 1), NaN, 'pow(NaN, 1)');
  // ±0 con exponentes negativos y positivos
  same(dpow(0, -1), Infinity, 'pow(0, -1)');
  same(dpow(-0, -1), -Infinity, 'pow(-0, -1) (impar)');
  same(dpow(-0, -2), Infinity, 'pow(-0, -2) (par)');
  same(dpow(-0, 3), -0, 'pow(-0, 3)');
  same(dpow(-0, 2), 0, 'pow(-0, 2)');
  same(dpow(0, 0.5), 0, 'pow(0, 0.5)');
  // −∞
  same(dpow(-Infinity, 3), -Infinity, 'pow(-∞, 3)');
  same(dpow(-Infinity, 2), Infinity, 'pow(-∞, 2)');
  same(dpow(-Infinity, -3), -0, 'pow(-∞, -3)');
  same(dpow(-Infinity, -2), 0, 'pow(-∞, -2)');
  same(dpow(-Infinity, 0.5), Infinity, 'pow(-∞, 0.5)');
  // bases negativas
  same(dpow(-2, 3), -8, 'pow(-2, 3)');
  same(dpow(-2, 4), 16, 'pow(-2, 4)');
  same(dpow(-8, 1 / 3), NaN, 'pow(-8, 1/3)');
  same(dpow(-2, 2 ** 53 + 2), Infinity, 'pow(-2, entero par enorme)');
  // ±∞ como exponente con |x| distinto de 1
  same(dpow(2, Infinity), Infinity, 'pow(2, ∞)');
  same(dpow(0.5, Infinity), 0, 'pow(0.5, ∞)');
  same(dpow(2, -Infinity), 0, 'pow(2, -∞)');
  same(dpow(0.5, -Infinity), Infinity, 'pow(0.5, -∞)');
  // y = 0.5 es la raíz; desbordes y subnormales
  same(dpow(2, 0.5), Math.sqrt(2), 'pow(2, 0.5)');
  same(dpow(2, 1024), Infinity, 'pow(2, 1024)');
  same(dpow(2, 1023), 2 ** 1023, 'pow(2, 1023)');
  same(dpow(2, -1074), 5e-324, 'pow(2, -1074)');
  same(dpow(2, -1080), 0, 'pow(2, -1080)');
  same(dpow(10, 2), 100, 'pow(10, 2)');
  same(dpow(3, 5), 243, 'pow(3, 5)');
});

test('datan2: signos, ceros e infinitos', () => {
  const PI = Math.PI;
  same(datan2(0, 1), 0, 'atan2(0, 1)');
  same(datan2(-0, 1), -0, 'atan2(-0, 1)');
  same(datan2(0, 0), 0, 'atan2(0, 0)');
  same(datan2(-0, 0), -0, 'atan2(-0, 0)');
  same(datan2(0, -0), PI, 'atan2(0, -0)');
  same(datan2(-0, -0), -PI, 'atan2(-0, -0)');
  same(datan2(0, -1), PI, 'atan2(0, -1)');
  same(datan2(-0, -1), -PI, 'atan2(-0, -1)');
  same(datan2(1, 0), PI / 2, 'atan2(1, 0)');
  same(datan2(-1, -0), -PI / 2, 'atan2(-1, -0)');
  same(datan2(Infinity, Infinity), PI / 4, 'atan2(∞, ∞)');
  same(datan2(-Infinity, Infinity), -PI / 4, 'atan2(-∞, ∞)');
  same(datan2(Infinity, -Infinity), (3 * PI) / 4, 'atan2(∞, -∞)');
  same(datan2(-Infinity, -Infinity), (-3 * PI) / 4, 'atan2(-∞, -∞)');
  same(datan2(1, Infinity), 0, 'atan2(1, ∞)');
  same(datan2(-1, Infinity), -0, 'atan2(-1, ∞)');
  same(datan2(1, -Infinity), PI, 'atan2(1, -∞)');
  same(datan2(-1, -Infinity), -PI, 'atan2(-1, -∞)');
  same(datan2(Infinity, 5), PI / 2, 'atan2(∞, 5)');
  same(datan2(NaN, 1), NaN, 'atan2(NaN, 1)');
  same(datan2(1, NaN), NaN, 'atan2(1, NaN)');
  same(datan2(2 ** 70, 1), PI / 2, 'atan2 con |y/x| > 2^64');
  same(datan2(3, 1), datan(3), 'atan2(y, 1) es atan(y)');
  same(datan2(1, 1), PI / 4, 'atan2(1, 1)');
});

test('dsin, dcos, dpow y datan2 a 1 ULP o menos de Math.* en los rangos del juego (20.000 casos)', () => {
  const rng = createRNG(1912);
  const peor = { sin: 0, cos: 0, pow: 0, atan2: 0 };
  for (let i = 0; i < 20000; i++) {
    const a = -1000 + 2000 * rng();
    peor.sin = Math.max(peor.sin, ulps(dsin(a), Math.sin(a)));
    peor.cos = Math.max(peor.cos, ulps(dcos(a), Math.cos(a)));
    const b = rng();
    const e = 1 + rng();
    peor.pow = Math.max(peor.pow, ulps(dpow(b, e), Math.pow(b, e)));
    const y = -1000 + 2000 * rng();
    const x = -1000 + 2000 * rng();
    peor.atan2 = Math.max(peor.atan2, ulps(datan2(y, x), Math.atan2(y, x)));
  }
  for (const [name, u] of Object.entries(peor)) assert.ok(u <= 1, `${name}: ${u} ULP de Math.${name}`);
});

// ─── dexp, dtan, dasin, dacos y datan: iguales bit a bit a Math.* de Node ───────────────────────────────────────────
// Node 24 (V8 13.6) usa fdlibm para exp, tan, atan, asin y acos, como el crate `libm` de Rust; Chrome 156 ya no (da
// otros bits en exp, tan, atan, asin y acos), así que shared/ usa estas. Aquí deben dar exactamente lo de Math.* en Node.

/** Igualdad bit a bit con Math.* de Node (cualquier NaN vale por otro). @param {number} got @param {number} expected @param {string} msg */
function sameAsNode(got, expected, msg) {
  if (Number.isNaN(expected)) assert.ok(Number.isNaN(got), `${msg}: ${got} debía ser NaN`);
  else assert.equal(bits(got).toString(16), bits(expected).toString(16), `${msg}: ${got} frente a ${expected}`);
}

/** El double `k` pasos (ULP) más allá de x, en su mismo signo. @param {number} x @param {number} k */
function ulpStep(x, k) {
  view.setFloat64(0, x);
  view.setBigUint64(0, view.getBigUint64(0) + BigInt(k));
  return view.getFloat64(0);
}

test('dexp: ceros, NaN, infinitos, exp(1), desborde y subdesborde', () => {
  same(dexp(0), 1, 'exp(0)');
  same(dexp(-0), 1, 'exp(-0)');
  same(dexp(NaN), NaN, 'exp(NaN)');
  same(dexp(Infinity), Infinity, 'exp(∞)');
  same(dexp(-Infinity), 0, 'exp(-∞)');
  // V8 devuelve Math.E; fdlibm solo daría un ULP más
  same(dexp(1), Math.E, 'exp(1)');
  same(dexp(5e-324), 1, 'exp(subnormal)');
  same(dexp(-1e-300), 1, 'exp(diminuto negativo)');
  // Umbral de desborde: 709.782712893383973096 da finito; el siguiente double, ∞
  const OVER = 709.782712893383973096;
  assert.ok(Number.isFinite(dexp(OVER)), 'exp(709.78…) es finito');
  same(dexp(ulpStep(OVER, 1)), Infinity, 'exp(709.78… + 1 ULP)');
  same(dexp(1000), Infinity, 'exp(1000)');
  // Umbral de subdesborde: -745.13321910194110842 da el subnormal más chico; más abajo, 0
  same(dexp(-745.13321910194110842), 5e-324, 'exp(-745.13…)');
  same(dexp(ulpStep(-745.13321910194110842, 1)), 0, 'exp(-745.13… - 1 ULP)');
  same(dexp(-1000), 0, 'exp(-1000)');
  const edges = [
    1, -1, 0.5, -0.5, 2, 10, -10, -10 / 60, -1.9 / 60, 0.34657359027997264, 1.0397207708399179, 2 ** -28, -(2 ** -28),
    ulpStep(2 ** -28, 1), 708.3964185322641, -708.3964185322641, 709.7, -709.7, -740, -745, OVER, ulpStep(OVER, -1)
  ];
  for (const x of edges) {
    for (const v of [x, ulpStep(x, -1), ulpStep(x, 1)]) sameAsNode(dexp(v), Math.exp(v), `exp(${v})`);
  }
});

test('dtan: ceros, NaN, infinitos, diminutos y cerca de múltiplos de π/2', () => {
  same(dtan(0), 0, 'tan(0)');
  same(dtan(-0), -0, 'tan(-0)');
  for (const x of [NaN, Infinity, -Infinity]) same(dtan(x), NaN, `tan(${x})`);
  same(dtan(5e-324), 5e-324, 'tan(subnormal)');
  same(dtan(-5e-324), -5e-324, 'tan(-subnormal)');
  same(dtan(1e-9), 1e-9, 'tan(x) = x con |x| < 2^-27');
  same(dtan(Math.PI / 4), 0.9999999999999999, 'tan(π/4)');
  same(dtan(Math.PI / 2), 16331239353195370, 'tan(π/2)');
  for (let k = -12; k <= 12; k++) {
    for (let d = -3; d <= 3; d++) {
      const x = ulpStep(k * (Math.PI / 2), d);
      sameAsNode(dtan(x), Math.tan(x), `tan(${k}·π/2 ${d >= 0 ? '+' : ''}${d} ULP)`);
    }
  }
  // |x| ≈ 0.6744 (k_tan cambia de fórmula) y argumentos enormes (rem_pio2_large)
  for (const x of [0.6744, 0.67434, 0.7, 2 ** -27, 1e6, 1e15, 2 ** 60, 1e300, Number.MAX_VALUE, 6381956970095103 * 2 ** 797]) {
    for (const v of [x, -x, ulpStep(x, 1), ulpStep(x, -1)]) sameAsNode(dtan(v), Math.tan(v), `tan(${v})`);
  }
});

test('dasin y dacos: ceros, ±1, |x| > 1, NaN y los cortes de 0.5 y 0.975', () => {
  same(dasin(0), 0, 'asin(0)');
  same(dasin(-0), -0, 'asin(-0)');
  same(dasin(1), Math.PI / 2, 'asin(1)');
  same(dasin(-1), -Math.PI / 2, 'asin(-1)');
  same(dacos(1), 0, 'acos(1)');
  same(dacos(-1), Math.PI, 'acos(-1)');
  same(dacos(0), Math.PI / 2, 'acos(0)');
  for (const x of [NaN, Infinity, -Infinity, 2, -2, ulpStep(1, 1), ulpStep(-1, 1)]) {
    same(dasin(x), NaN, `asin(${x})`);
    same(dacos(x), NaN, `acos(${x})`);
  }
  same(dasin(5e-324), 5e-324, 'asin(subnormal)');
  same(dasin(-5e-324), -5e-324, 'asin(-subnormal)');
  for (const x of [0.5, 0.975, 0.98, 2 ** -26, 2 ** -57, 2.2250738585072014e-308, 0.3, 0.7, 0.9999999999999999]) {
    for (const v of [x, -x, ulpStep(x, 1), ulpStep(x, -1), -ulpStep(x, 1), -ulpStep(x, -1)]) {
      sameAsNode(dasin(v), Math.asin(v), `asin(${v})`);
      sameAsNode(dacos(v), Math.acos(v), `acos(${v})`);
    }
  }
});

test('dtan sigue a libm (Rust), no a V8, con el argumento reducido por debajo de 2^-28', () => {
  // x = -1490814.5194271533 queda a ~8e-10 de un múltiplo de π. V8 devuelve el argumento reducido sin su cola (3e0b…8b);
  // libm, y con él cocora_math::js::tan del servidor de Rust, pasa por el polinomio (3e0b…8c). shared/ usa dtan en el
  // servidor y en el cliente, así que los dos dan los bits de Rust (igual que dsin, dcos y dpow).
  const x = fromHex('c136bf7e84f92d8c');
  assert.equal(bits(dtan(x)).toString(16), '3e0b30663f1e2b8c');
  assert.equal(bits(Math.tan(x)).toString(16), '3e0b30663f1e2b8b');
  assert.ok(isTanKernelGap(x, dtan(x), Math.tan(x)));
});

/** Un double cualquiera (bits al azar, sin NaN ni infinitos con más frecuencia que la natural). @param {() => number} rng */
function randomBitsDouble(rng) {
  view.setUint32(0, Math.floor(rng() * 2 ** 32) >>> 0);
  view.setUint32(4, Math.floor(rng() * 2 ** 32) >>> 0);
  return view.getFloat64(0);
}

/** ±2^e · (1 + rng) con e uniforme en [lo, hi]: cubre todas las magnitudes. @param {() => number} rng @param {number} lo @param {number} hi */
function logUniform(rng, lo, hi) {
  const e = lo + Math.floor(rng() * (hi - lo + 1));
  return (rng() < 0.5 ? -1 : 1) * (1 + rng()) * 2 ** e;
}

/**
 * Compara una función con su Math.* de Node en todos los generadores y devuelve cuántos casos probó. Si se da
 * `isKnownGap`, las diferencias que cumplen esa condición no fallan: se cuentan en `known`.
 * @param {string} name @param {(x: number) => number} det @param {(x: number) => number} ref
 * @param {Array<() => number>} gens @param {number} perGen
 * @param {(x: number, got: number, want: number) => boolean} [isKnownGap]
 * @returns {{ n: number, known: number }}
 */
function compareRandom(name, det, ref, gens, perGen, isKnownGap) {
  let n = 0;
  let known = 0;
  for (const gen of gens) {
    for (let i = 0; i < perGen; i++) {
      const x = gen();
      const got = det(x);
      const want = ref(x);
      if (!(bits(got) === bits(want) || (Number.isNaN(got) && Number.isNaN(want)))) {
        if (isKnownGap?.(x, got, want)) {
          known++;
          n++;
          continue;
        }
        assert.fail(`${name}(${x}) [${bits(x).toString(16)}]: ${bits(got).toString(16)} frente a Math.${name} ${bits(want).toString(16)}`);
      }
      n++;
    }
  }
  return { n, known };
}

/**
 * La única diferencia admitida entre dtan (libm, igual a Rust) y Math.tan de Node: |x| > π/4 con el argumento reducido
 * por debajo de 2^-28 (x a menos de ~3,7e-9 de un múltiplo de π/2). El __kernel_tan de V8 (fdlibm 5.3) tiene ahí una
 * rama propia (con n par devuelve y0 sin la cola y1; con n impar calcula −1/(y0 + y1) aparte) que el k_tan de libm
 * (FreeBSD 2004) no tiene. El resultado es entonces |tan| < 2^-27 o > 2^27, y la diferencia es de un ULP.
 * @param {number} x @param {number} got @param {number} want
 */
function isTanKernelGap(x, got, want) {
  const a = Math.abs(want);
  return Math.abs(x) > Math.PI / 4 && (a < 2 ** -27 || a > 2 ** 27) && ulps(got, want) === 1;
}

/** Cuántas entradas de la prueba al azar caen en la rama de x diminuto de V8 (`isTanKernelGap`). */
const KNOWN_TAN_GAPS = 15;

test('dexp, dtan, datan, dasin y dacos: iguales bit a bit a Math.* de Node en cientos de miles de entradas', () => {
  const rng = createRNG(20261221);
  const u = (a, b) => a + (b - a) * rng();
  const PER = 60000;
  const total = {
    exp: compareRandom('exp', dexp, Math.exp, [
      () => u(-50, 50), // uso del juego: -k·dt
      () => -u(0, 30) / u(30, 240),
      () => u(-750, 750),
      () => logUniform(rng, -60, 10),
      () => randomBitsDouble(rng)
    ], PER),
    tan: compareRandom('tan', dtan, Math.tan, [
      () => u(-Math.PI / 2, Math.PI / 2),
      () => u(-10, 10),
      () => u(-1e4, 1e4),
      () => logUniform(rng, -40, 1023),
      () => ulpStep(Math.round(u(-1e6, 1e6)) * (Math.PI / 2), Math.round(u(-4, 4))),
      () => randomBitsDouble(rng)
    ], PER, isTanKernelGap),
    atan: compareRandom('atan', datan, Math.atan, [
      () => u(-3, 3),
      () => u(-2000, 2000),
      () => logUniform(rng, -40, 1023),
      () => randomBitsDouble(rng)
    ], PER),
    asin: compareRandom('asin', dasin, Math.asin, [
      () => u(-1, 1),
      () => (rng() < 0.5 ? -1 : 1) * (1 - logUniform(rng, -53, -1) * 0.5),
      () => logUniform(rng, -1074, 0),
      () => u(-1.2, 1.2),
      () => randomBitsDouble(rng)
    ], PER),
    acos: compareRandom('acos', dacos, Math.acos, [
      () => u(-1, 1),
      () => (rng() < 0.5 ? -1 : 1) * (1 - logUniform(rng, -53, -1) * 0.5),
      () => logUniform(rng, -1074, 0),
      () => u(-1.2, 1.2),
      () => randomBitsDouble(rng)
    ], PER)
  };
  for (const [name, { n, known }] of Object.entries(total)) {
    assert.ok(n >= 240000, `${name}: solo ${n} casos`);
    // Solo tan tiene diferencias admitidas, y solo en el generador «k·π/2 ± 4 ULP» (semilla fija: siempre las mismas)
    assert.equal(known, name === 'tan' ? KNOWN_TAN_GAPS : 0, `${name}: ${known} diferencias de la rama de V8`);
  }
});
