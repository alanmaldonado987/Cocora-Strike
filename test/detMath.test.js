// shared/detMath.js: puerto de libm (Rust) de sin, cos, pow y atan2. La paridad bit a bit con Rust la prueban
// rust/cocora-math/tests/js_paridad.rs y tools/rust/vectoresMath.mjs; aquí, los valores especiales y que el puerto no
// se aleja más de un ULP de Math.* (prueba independiente de Rust de que no está mal portado).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dsin, dcos, dpow, datan2, datan } from '../shared/detMath.js';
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
