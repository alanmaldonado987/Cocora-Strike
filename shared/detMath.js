// shared/detMath.js
// Seno, coseno, tangente, potencia, exponencial, arcotangente, arcoseno y arcocoseno deterministas: dan el mismo double,
// bit a bit, en Node, en cualquier navegador, en cualquier sistema y en Rust.
//
// Por qué: Math.sin y Math.cos de V8 salen de una copia de glibc, Math.pow de la biblioteca C del sistema (cambia
// entre Windows y Linux) y Math.atan2 difiere de fdlibm con |y/x| > 2^60; Firefox y Safari usan otras. Ninguna se puede
// reproducir en Rust. Math.exp, atan, asin y acos de Node 24 (V8 13.6) sí son fdlibm (y tan,
// salvo argumentos reducidos diminutos), pero las de Chrome 156 ya no (dan otros bits): el cliente predecía distinto del
// servidor. Estas funciones son un puerto exacto, operación por operación, del crate `libm` 0.2.16 de Rust
// (puerto de fdlibm/musl), que es lo que usa el servidor de Rust (`rust/cocora-math/src/js.rs`). Detalle y decisión en
// docs/MIGRACION_RUST.md, «Fase 1a». Paridad: `tools/rust/vectoresMath.mjs` y `rust/cocora-math/tests/js_paridad.rs`.
//
// Regla: el código de simulación y de mapas en shared/ usa dsin, dcos, dtan, dpow, dexp, datan2, datan, dasin y dacos
// en lugar de Math.sin, Math.cos, Math.tan, Math.pow (y `**`), Math.exp, Math.atan2, Math.atan, Math.asin y Math.acos
// (eslint lo exige, y prohíbe también log, log2, log10, log1p, expm1, sinh, cosh, tanh y cbrt, que no tienen versión
// determinista todavía). dexp, dtan, datan, dasin y dacos son iguales a `libm` de Rust. Con Math.* de Node 24 coinciden
// dexp, datan, dasin y dacos; Math.tan de V8 difiere 1 ULP con argumento reducido < 2^-28, y Chrome difiere de Node en
// varias Math.*.
//
// Notas del puerto:
// - Los doubles de JS son IEEE 754 binary64 con redondeo al más cercano, igual que f64 en Rust (que no fusiona
//   multiplicaciones y sumas): la misma secuencia de + - * / da los mismos bits. No reordenar ni "simplificar" ninguna
//   expresión.
// - `f64::to_bits` se lee con un Float64Array y un Uint32Array sobre el mismo buffer (palabra baja en [0], alta en [1];
//   exige un sistema little-endian, se comprueba al cargar).
// - Los `as i32` de Rust sobre doubles se escriben `| 0`: en todos los casos los valores caben en 32 bits, donde
//   saturar (Rust) y envolver (JS) coinciden. Los desplazamientos de u32 se escriben `>>>`.
// - `force_eval!` (levantar banderas de punto flotante) no cambia el resultado y se omite.
// - Variantes por ancho de puntero: solo `rem_pio2_large` tiene una (la tabla IPIO2 tiene 690 términos con punteros de
//   64 bits y 66 con 32, como en wasm32). Los primeros 66 son idénticos y con un double nunca se pasa del término 66
//   (e0 <= 1000, así que jv <= 41 y jv + jk = 45, más los pocos que añade el recálculo): el resultado es el mismo. Aquí
//   va la tabla de 64 bits.
//
// Origen: FreeBSD /usr/src/lib/msun/src/{s_sin.c, s_cos.c, k_sin.c, k_cos.c, e_rem_pio2.c, k_rem_pio2.c, e_pow.c,
// e_atan2.c, s_atan.c, s_tan.c, k_tan.c, e_exp.c, e_asin.c, e_acos.c}, por medio de rust-lang/libm 0.2.16 (licencia MIT). Aviso de los fuentes originales:
//
// ====================================================
// Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
// Copyright (C) 2004 by Sun Microsystems, Inc. All rights reserved. (e_pow.c)
//
// Developed at SunPro, a Sun Microsystems, Inc. business.
// Permission to use, copy, modify, and distribute this
// software is freely granted, provided that this notice
// is preserved.
// ====================================================
//
// e_rem_pio2.c: optimized by Bruce D. Evans.
// @ts-check

// ─── Bits de un double ───────────────────────────────────────────────────────────────────────────────────────────────

const F64 = new Float64Array(1);
const U32 = new Uint32Array(F64.buffer);

F64[0] = 1;
if (U32[1] !== 0x3ff00000 || U32[0] !== 0) {
  throw new Error('shared/detMath.js: el sistema no es little-endian; las funciones deterministas darían otros bits');
}

/**
 * Double a partir de sus palabras alta y baja (`f64::from_bits`).
 * @param {number} hi
 * @param {number} lo
 * @returns {number}
 */
function fromWords(hi, lo) {
  U32[1] = hi;
  U32[0] = lo;
  return F64[0];
}

/**
 * `with_set_low_word(x, 0)`: x con la palabra baja en cero.
 * @param {number} x
 * @returns {number}
 */
function clearLow(x) {
  F64[0] = x;
  U32[0] = 0;
  return F64[0];
}

/**
 * `with_set_high_word(x, hi)`.
 * @param {number} x
 * @param {number} hi
 * @returns {number}
 */
function withHigh(x, hi) {
  F64[0] = x;
  U32[1] = hi;
  return F64[0];
}

/**
 * Palabra alta con signo (`(x.to_bits() >> 32) as i32`).
 * @param {number} x
 * @returns {number}
 */
function highWord(x) {
  F64[0] = x;
  return U32[1] | 0;
}

const X1P24 = fromWords(0x41700000, 0); // 2^24
const X1P_24 = fromWords(0x3e700000, 0); // 2^-24
const X1P1023 = fromWords(0x7fe00000, 0); // 2^1023
const X1P_969 = fromWords(0x03600000, 0); // 2^-1022 · 2^53 (generic/scalbn.rs: f_exp_min * f_pow_subnorm)

/**
 * `scalbn(x, n)` de libm (generic/scalbn.rs para f64): x · 2^n.
 * @param {number} x
 * @param {number} n entero
 * @returns {number}
 */
function scalbn(x, n) {
  if (n > 1023) {
    x *= X1P1023;
    n -= 1023;
    if (n > 1023) {
      x *= X1P1023;
      n -= 1023;
      if (n > 1023) n = 1023;
    }
  } else if (n < -1022) {
    x *= X1P_969;
    n += 969;
    if (n < -1022) {
      x *= X1P_969;
      n += 969;
      if (n < -1022) n = -1022;
    }
  }
  return x * fromWords((0x3ff + n) << 20, 0);
}

// ─── k_sin.rs, k_cos.rs ──────────────────────────────────────────────────────────────────────────────────────────────

const S1 = -1.66666666666666324348e-1; /* 0xBFC55555, 0x55555549 */
const S2 = 8.33333333332248946124e-3; /* 0x3F811111, 0x1110F8A6 */
const S3 = -1.98412698298579493134e-4; /* 0xBF2A01A0, 0x19C161D5 */
const S4 = 2.75573137070700676789e-6; /* 0x3EC71DE3, 0x57B1FE7D */
const S5 = -2.50507602534068634195e-8; /* 0xBE5AE5E6, 0x8A2B9CEB */
const S6 = 1.58969099521155010221e-10; /* 0x3DE5D93A, 0x5ACFD57C */

/**
 * Seno en ~[-π/4, π/4] de x + y (y es la cola de x; iy = 0 si y es 0).
 * @param {number} x
 * @param {number} y
 * @param {number} iy
 * @returns {number}
 */
function kSin(x, y, iy) {
  const z = x * x;
  const w = z * z;
  const r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
  const v = z * x;
  if (iy === 0) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

const C1 = 4.16666666666666019037e-2; /* 0x3FA55555, 0x5555554C */
const C2 = -1.38888888888741095749e-3; /* 0xBF56C16C, 0x16C15177 */
const C3 = 2.48015872894767294178e-5; /* 0x3EFA01A0, 0x19CB1590 */
const C4 = -2.75573143513906633035e-7; /* 0xBE927E4F, 0x809C52AD */
const C5 = 2.0875723212981748279e-9; /* 0x3E21EE9E, 0xBDB4B1C4 */
const C6 = -1.13596475577881948265e-11; /* 0xBDA8FAE9, 0xBE8838D4 */

/**
 * Coseno en [-π/4, π/4] de x + y (y es la cola de x).
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
function kCos(x, y) {
  const z = x * x;
  const w = z * z;
  const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
  const hz = 0.5 * z;
  const w2 = 1.0 - hz;
  return w2 + (((1.0 - w2) - hz) + (z * r - x * y));
}

// ─── rem_pio2_large.rs ───────────────────────────────────────────────────────────────────────────────────────────────

/** Término inicial jk según la precisión (24, 53, 64, 113 bits). */
const INIT_JK = [3, 4, 4, 6];

/** 2/π en trozos de 24 bits: IPIO2[i] · 2^(-24(i+1)). Tabla de 64 bits de libm (690 términos). */
const IPIO2 = new Int32Array([
  0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62, 0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7, 0x246E3A,
  0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129, 0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C, 0x7026B4, 0x5F7E41,
  0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8, 0x97FFDE, 0x05980F, 0xEF2F11, 0x8B5A0A, 0x6D1F6D, 0x367ECF,
  0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5, 0xF17B3D, 0x0739F7, 0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08,
  0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3, 0x91615E, 0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880,
  0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B, 0x47C419, 0xC367CD, 0xDCE809, 0x2A8359, 0xC4768B, 0x961CA6,
  0xDDAF44, 0xD15719, 0x053EA5, 0xFF0705, 0x3F7E33, 0xE832C2, 0xDE4F98, 0x327DBB, 0xC33D26, 0xEF6B1E, 0x5EF89F, 0x3A1F35,
  0xCAF27F, 0x1D87F1, 0x21907C, 0x7C246A, 0xFA6ED5, 0x772D30, 0x433B15, 0xC614B5, 0x9D19C3, 0xC2C4AD, 0x414D2C, 0x5D000C,
  0x467D86, 0x2D71E3, 0x9AC69B, 0x006233, 0x7CD2B4, 0x97A7B4, 0xD55537, 0xF63ED7, 0x1810A3, 0xFC764D, 0x2A9D64, 0xABD770,
  0xF87C63, 0x57B07A, 0xE71517, 0x5649C0, 0xD9D63B, 0x3884A7, 0xCB2324, 0x778AD6, 0x23545A, 0xB91F00, 0x1B0AF1, 0xDFCE19,
  0xFF319F, 0x6A1E66, 0x615799, 0x47FBAC, 0xD87F7E, 0xB76522, 0x89E832, 0x60BFE6, 0xCDC4EF, 0x09366C, 0xD43F5D, 0xD7DE16,
  0xDE3B58, 0x929BDE, 0x2822D2, 0xE88628, 0x4D58E2, 0x32CAC6, 0x16E308, 0xCB7DE0, 0x50C017, 0xA71DF3, 0x5BE018, 0x34132E,
  0x621283, 0x014883, 0x5B8EF5, 0x7FB0AD, 0xF2E91E, 0x434A48, 0xD36710, 0xD8DDAA, 0x425FAE, 0xCE616A, 0xA4280A, 0xB499D3,
  0xF2A606, 0x7F775C, 0x83C2A3, 0x883C61, 0x78738A, 0x5A8CAF, 0xBDD76F, 0x63A62D, 0xCBBFF4, 0xEF818D, 0x67C126, 0x45CA55,
  0x36D9CA, 0xD2A828, 0x8D61C2, 0x77C912, 0x142604, 0x9B4612, 0xC459C4, 0x44C5C8, 0x91B24D, 0xF31700, 0xAD43D4, 0xE54929,
  0x10D5FD, 0xFCBE00, 0xCC941E, 0xEECE70, 0xF53E13, 0x80F1EC, 0xC3E7B3, 0x28F8C7, 0x940593, 0x3E71C1, 0xB3092E, 0xF3450B,
  0x9C1288, 0x7B20AB, 0x9FB52E, 0xC29247, 0x2F327B, 0x6D550C, 0x90A772, 0x1FE76B, 0x96CB31, 0x4A1679, 0xE27941, 0x89DFF4,
  0x9794E8, 0x84E6E2, 0x973199, 0x6BED88, 0x365F5F, 0x0EFDBB, 0xB49A48, 0x6CA467, 0x427271, 0x325D8D, 0xB8159F, 0x09E5BC,
  0x25318D, 0x3974F7, 0x1C0530, 0x010C0D, 0x68084B, 0x58EE2C, 0x90AA47, 0x02E774, 0x24D6BD, 0xA67DF7, 0x72486E, 0xEF169F,
  0xA6948E, 0xF691B4, 0x5153D1, 0xF20ACF, 0x339820, 0x7E4BF5, 0x6863B2, 0x5F3EDD, 0x035D40, 0x7F8985, 0x295255, 0xC06437,
  0x10D86D, 0x324832, 0x754C5B, 0xD4714E, 0x6E5445, 0xC1090B, 0x69F52A, 0xD56614, 0x9D0727, 0x50045D, 0xDB3BB4, 0xC576EA,
  0x17F987, 0x7D6B49, 0xBA271D, 0x296996, 0xACCCC6, 0x5414AD, 0x6AE290, 0x89D988, 0x50722C, 0xBEA404, 0x940777, 0x7030F3,
  0x27FC00, 0xA871EA, 0x49C266, 0x3DE064, 0x83DD97, 0x973FA3, 0xFD9443, 0x8C860D, 0xDE4131, 0x9D3992, 0x8C70DD, 0xE7B717,
  0x3BDF08, 0x2B3715, 0xA0805C, 0x93805A, 0x921110, 0xD8E80F, 0xAF806C, 0x4BFFDB, 0x0F9038, 0x761859, 0x15A562, 0xBBCB61,
  0xB989C7, 0xBD4010, 0x04F2D2, 0x277549, 0xF6B6EB, 0xBB22DB, 0xAA140A, 0x2F2689, 0x768364, 0x333B09, 0x1A940E, 0xAA3A51,
  0xC2A31D, 0xAEEDAF, 0x12265C, 0x4DC26D, 0x9C7A2D, 0x9756C0, 0x833F03, 0xF6F009, 0x8C402B, 0x99316D, 0x07B439, 0x15200C,
  0x5BC3D8, 0xC492F5, 0x4BADC6, 0xA5CA4E, 0xCD37A7, 0x36A9E6, 0x9492AB, 0x6842DD, 0xDE6319, 0xEF8C76, 0x528B68, 0x37DBFC,
  0xABA1AE, 0x3115DF, 0xA1AE00, 0xDAFB0C, 0x664D64, 0xB705ED, 0x306529, 0xBF5657, 0x3AFF47, 0xB9F96A, 0xF3BE75, 0xDF9328,
  0x3080AB, 0xF68C66, 0x15CB04, 0x0622FA, 0x1DE4D9, 0xA4B33D, 0x8F1B57, 0x09CD36, 0xE9424E, 0xA4BE13, 0xB52333, 0x1AAAF0,
  0xA8654F, 0xA5C1D2, 0x0F3F0B, 0xCD785B, 0x76F923, 0x048B7B, 0x721789, 0x53A6C6, 0xE26E6F, 0x00EBEF, 0x584A9B, 0xB7DAC4,
  0xBA66AA, 0xCFCF76, 0x1D02D1, 0x2DF1B1, 0xC1998C, 0x77ADC3, 0xDA4886, 0xA05DF7, 0xF480C6, 0x2FF0AC, 0x9AECDD, 0xBC5C3F,
  0x6DDED0, 0x1FC790, 0xB6DB2A, 0x3A25A3, 0x9AAF00, 0x9353AD, 0x0457B6, 0xB42D29, 0x7E804B, 0xA707DA, 0x0EAA76, 0xA1597B,
  0x2A1216, 0x2DB7DC, 0xFDE5FA, 0xFEDB89, 0xFDBE89, 0x6C76E4, 0xFCA906, 0x70803E, 0x156E85, 0xFF87FD, 0x073E28, 0x336761,
  0x86182A, 0xEABD4D, 0xAFE7B3, 0x6E6D8F, 0x396795, 0x5BBF31, 0x48D784, 0x16DF30, 0x432DC7, 0x356125, 0xCE70C9, 0xB8CB30,
  0xFD6CBF, 0xA200A4, 0xE46C05, 0xA0DD5A, 0x476F21, 0xD21262, 0x845CB9, 0x496170, 0xE0566B, 0x015299, 0x375550, 0xB7D51E,
  0xC4F133, 0x5F6E13, 0xE4305D, 0xA92E85, 0xC3B21D, 0x3632A1, 0xA4B708, 0xD4B1EA, 0x21F716, 0xE4698F, 0x77FF27, 0x80030C,
  0x2D408D, 0xA0CD4F, 0x99A520, 0xD3A2B3, 0x0A5D2F, 0x42F9B4, 0xCBDA11, 0xD0BE7D, 0xC1DB9B, 0xBD17AB, 0x81A2CA, 0x5C6A08,
  0x17552E, 0x550027, 0xF0147F, 0x8607E1, 0x640B14, 0x8D4196, 0xDEBE87, 0x2AFDDA, 0xB6256B, 0x34897B, 0xFEF305, 0x9EBFB9,
  0x4F6A68, 0xA82A4A, 0x5AC44F, 0xBCF82D, 0x985AD7, 0x95C7F4, 0x8D4D0D, 0xA63A20, 0x5F57A4, 0xB13F14, 0x953880, 0x0120CC,
  0x86DD71, 0xB6DEC9, 0xF560BF, 0x11654D, 0x6B0701, 0xACB08C, 0xD0C0B2, 0x485551, 0x0EFB1E, 0xC37295, 0x3B06A3, 0x3540C0,
  0x7BDC06, 0xCC45E0, 0xFA294E, 0xC8CAD6, 0x41F3E8, 0xDE647C, 0xD8649B, 0x31BED9, 0xC397A4, 0xD45877, 0xC5E369, 0x13DAF0,
  0x3C3ABA, 0x461846, 0x5F7555, 0xF5BDD2, 0xC6926E, 0x5D2EAC, 0xED440E, 0x423E1C, 0x87C461, 0xE9FD29, 0xF3D6E7, 0xCA7C22,
  0x35916F, 0xC5E008, 0x8DD7FF, 0xE26A6E, 0xC6FDB0, 0xC10893, 0x745D7C, 0xB2AD6B, 0x9D6ECD, 0x7B723E, 0x6A11C6, 0xA9CFF7,
  0xDF7329, 0xBAC9B5, 0x5100B7, 0x0DB2E2, 0x24BA74, 0x607DE5, 0x8AD874, 0x2C150D, 0x0C1881, 0x94667E, 0x162901, 0x767A9F,
  0xBEFDFD, 0xEF4556, 0x367ED9, 0x13D9EC, 0xB9BA8B, 0xFC97C4, 0x27A831, 0xC36EF1, 0x36C594, 0x56A8D8, 0xB5A8B4, 0x0ECCCF,
  0x2D8912, 0x34576F, 0x89562C, 0xE3CE99, 0xB920D6, 0xAA5E6B, 0x9C2A3E, 0xCC5F11, 0x4A0BFD, 0xFBF4E1, 0x6D3B8E, 0x2C86E2,
  0x84D4E9, 0xA9B4FC, 0xD1EEEF, 0xC9352E, 0x61392F, 0x442138, 0xC8D91B, 0x0AFC81, 0x6A4AFB, 0xD81C2F, 0x84B453, 0x8C994E,
  0xCC2254, 0xDC552A, 0xD6C6C0, 0x96190B, 0xB8701A, 0x649569, 0x605A26, 0xEE523F, 0x0F117F, 0x11B5F4, 0xF5CBFC, 0x2DBC34,
  0xEEBC34, 0xCC5DE8, 0x605EDD, 0x9B8E67, 0xEF3392, 0xB817C9, 0x9B5861, 0xBC57E1, 0xC68351, 0x103ED8, 0x4871DD, 0xDD1C2D,
  0xA118AF, 0x462C21, 0xD7F359, 0x987AD9, 0xC0549E, 0xFA864F, 0xFC0656, 0xAE79E5, 0x362289, 0x22AD38, 0xDC9367, 0xAAE855,
  0x382682, 0x9BE7CA, 0xA40D51, 0xB13399, 0x0ED7A9, 0x480569, 0xF0B265, 0xA7887F, 0x974C88, 0x36D1F9, 0xB39221, 0x4A827B,
  0x21CF98, 0xDC9F40, 0x5547DC, 0x3A74E1, 0x42EB67, 0xDF9DFE, 0x5FD45E, 0xA4677B, 0x7AACBA, 0xA2F655, 0x23882B, 0x55BA41,
  0x086E59, 0x862A21, 0x834739, 0xE6E389, 0xD49EE5, 0x40FB49, 0xE956FF, 0xCA0F1C, 0x8A59C5, 0x2BFA94, 0xC5C1D3, 0xCFC50F,
  0xAE5ADB, 0x86C547, 0x624385, 0x3B8621, 0x94792C, 0x876110, 0x7B4C2A, 0x1A2C80, 0x12BF43, 0x902688, 0x893C78, 0xE4C4A8,
  0x7BDBE5, 0xC23AC4, 0xEAF426, 0x8A67F7, 0xBF920D, 0x2BA365, 0xB1933D, 0x0B7CBD, 0xDC51A4, 0x63DD27, 0xDDE169, 0x19949A,
  0x9529A8, 0x28CE68, 0xB4ED09, 0x209F44, 0xCA984E, 0x638270, 0x237C7E, 0x32B90F, 0x8EF5A7, 0xE75614, 0x08F121, 0x2A9DB5,
  0x4D7E6F, 0x5119A5, 0xABF9B5, 0xD6DF82, 0x61DD96, 0x023616, 0x9F3AC4, 0xA1A283, 0x6DED72, 0x7A8D39, 0xA9B882, 0x5C326B,
  0x5B2746, 0xED3400, 0x7700D2, 0x55F4FC, 0x4D5901, 0x8071E0
]);

/** π/2 en trozos de 24 bits. */
const PIO2 = [
  1.57079625129699707031e0, /* 0x3FF921FB, 0x40000000 */
  7.54978941586159635335e-8, /* 0x3E74442D, 0x00000000 */
  5.39030252995776476554e-15, /* 0x3CF84698, 0x80000000 */
  3.28200341580791294123e-22, /* 0x3B78CC51, 0x60000000 */
  1.27065575308067607349e-29, /* 0x39F01B83, 0x80000000 */
  1.22933308981111328932e-36, /* 0x387A2520, 0x40000000 */
  2.73370053816464559624e-44, /* 0x36E38222, 0x80000000 */
  2.16741683877804819444e-51 /* 0x3569F31D, 0x00000000 */
];

// Arreglos de trabajo de rem_pio2_large. En Rust se crean en cero en cada llamada; aquí se reutilizan sin vaciarlos
// (vaciarlos costaba un 30 % de la ruta grande) porque el algoritmo nunca lee una posición que no haya escrito antes en
// la misma llamada: f[0..jx+jk] y q[0..jk] al empezar y los siguientes al recalcular; iq[0..jz-1] al repartir q[] y
// iq[jz] (e iq[jz+1]) antes de convertir; fq[0..jz] antes de comprimir. Si se cambia el algoritmo, revisar esto.
const LF = new Float64Array(20);
const LFQ = new Float64Array(20);
const LQ = new Float64Array(20);
const LIQ = new Int32Array(20);
const LTX = new Float64Array(3);
const LTY = new Float64Array(3);

/**
 * Reducción de argumentos grandes: y = x − N·π/2 con |y| < π/2. Devuelve N & 7.
 * @param {Float64Array} x trozos de 24 bits del argumento (positivo)
 * @param {number} nx cuántos trozos usar de x
 * @param {Float64Array} y salida (y[0] + y[1] con prec 1)
 * @param {number} e0 exponente de x[0]
 * @param {number} prec 0, 1, 2 o 3
 * @returns {number}
 */
function remPio2Large(x, nx, y, e0, prec) {
  const f = LF;
  const fq = LFQ;
  const q = LQ;
  const iq = LIQ;

  let fw;
  let n;
  let ih;
  let z;
  let i;
  let j;

  const jk = INIT_JK[prec];
  const jp = jk;

  // jx, jv, q0 (q0 < 3)
  const jx = nx - 1;
  let jv = Math.trunc((e0 - 3) / 24);
  if (jv < 0) jv = 0;
  let q0 = e0 - 24 * (jv + 1);

  // f[0] .. f[jx + jk], con f[jx + jk] = IPIO2[jv + jk]
  j = jv - jx;
  const m = jx + jk;
  for (i = 0; i <= m; i++) {
    f[i] = j < 0 ? 0 : IPIO2[j];
    j += 1;
  }

  // q[0] .. q[jk]
  for (i = 0; i <= jk; i++) {
    fw = 0;
    for (j = 0; j <= jx; j++) fw += x[j] * f[jx + i - j];
    q[i] = fw;
  }

  let jz = jk;

  for (;;) {
    // Pasa q[] a iq[] al revés
    i = 0;
    z = q[jz];
    for (j = jz; j >= 1; j--) {
      fw = (X1P_24 * z) | 0;
      iq[i] = (z - X1P24 * fw) | 0;
      z = q[j - 1] + fw;
      i += 1;
    }

    // n
    z = scalbn(z, q0);
    z -= 8.0 * Math.floor(z * 0.125);
    n = z | 0;
    z -= n;
    ih = 0;
    if (q0 > 0) {
      // hace falta iq[jz - 1] para n
      i = iq[jz - 1] >> (24 - q0);
      n += i;
      iq[jz - 1] -= i << (24 - q0);
      ih = iq[jz - 1] >> (23 - q0);
    } else if (q0 === 0) {
      ih = iq[jz - 1] >> 23;
    } else if (z >= 0.5) {
      ih = 2;
    }

    if (ih > 0) {
      // q > 0.5
      n += 1;
      let carry = 0;
      for (i = 0; i < jz; i++) {
        // 1 − q
        j = iq[i];
        if (carry === 0) {
          if (j !== 0) {
            carry = 1;
            iq[i] = 0x1000000 - j;
          }
        } else {
          iq[i] = 0xffffff - j;
        }
      }
      if (q0 > 0) {
        if (q0 === 1) iq[jz - 1] &= 0x7fffff;
        else if (q0 === 2) iq[jz - 1] &= 0x3fffff;
      }
      if (ih === 2) {
        z = 1 - z;
        if (carry !== 0) z -= scalbn(1, q0);
      }
    }

    // ¿Hace falta recalcular con más términos?
    if (z === 0) {
      j = 0;
      for (i = jz - 1; i >= jk; i--) j |= iq[i];
      if (j === 0) {
        let k = 1;
        while (iq[jk - k] === 0) k += 1; // k = términos que faltan
        for (i = jz + 1; i <= jz + k; i++) {
          // agrega q[jz + 1] .. q[jz + k]
          f[jx + i] = IPIO2[jv + i];
          fw = 0;
          for (j = 0; j <= jx; j++) fw += x[j] * f[jx + i - j];
          q[i] = fw;
        }
        jz += k;
        continue;
      }
    }
    break;
  }

  // Quita los términos en cero
  if (z === 0) {
    jz -= 1;
    q0 -= 24;
    while (iq[jz] === 0) {
      jz -= 1;
      q0 -= 24;
    }
  } else {
    // parte z en trozos de 24 bits si hace falta
    z = scalbn(z, -q0);
    if (z >= X1P24) {
      fw = (X1P_24 * z) | 0;
      iq[jz] = (z - X1P24 * fw) | 0;
      jz += 1;
      q0 += 24;
      iq[jz] = fw | 0;
    } else {
      iq[jz] = z | 0;
    }
  }

  // Trozos enteros a doubles
  fw = scalbn(1, q0);
  for (i = jz; i >= 0; i--) {
    q[i] = fw * iq[i];
    fw *= X1P_24;
  }

  // PIO2[0..jp] · q[jz..0]
  for (i = jz; i >= 0; i--) {
    fw = 0;
    let k = 0;
    while (k <= jp && k <= jz - i) {
      fw += PIO2[k] * q[i + k];
      k += 1;
    }
    fq[jz - i] = fw;
  }

  // Comprime fq[] en y[]
  if (prec === 0) {
    fw = 0;
    for (i = jz; i >= 0; i--) fw += fq[i];
    y[0] = ih === 0 ? fw : -fw;
  } else if (prec === 1 || prec === 2) {
    fw = 0;
    for (i = jz; i >= 0; i--) fw += fq[i];
    y[0] = ih === 0 ? fw : -fw;
    fw = fq[0] - fw;
    for (i = 1; i <= jz; i++) fw += fq[i];
    y[1] = ih === 0 ? fw : -fw;
  } else if (prec === 3) {
    for (i = jz; i >= 1; i--) {
      fw = fq[i - 1] + fq[i];
      fq[i] += fq[i - 1] - fw;
      fq[i - 1] = fw;
    }
    for (i = jz; i >= 2; i--) {
      fw = fq[i - 1] + fq[i];
      fq[i] += fq[i - 1] - fw;
      fq[i - 1] = fw;
    }
    fw = 0;
    for (i = jz; i >= 2; i--) fw += fq[i];
    if (ih === 0) {
      y[0] = fq[0];
      y[1] = fq[1];
      y[2] = fw;
    } else {
      y[0] = -fq[0];
      y[1] = -fq[1];
      y[2] = -fw;
    }
  }
  return n & 7;
}

// ─── rem_pio2.rs ─────────────────────────────────────────────────────────────────────────────────────────────────────

const EPS = 2.2204460492503131e-16;
const TO_INT = 1.5 / EPS;
/** 53 bits de 2/π */
const INV_PIO2 = 6.36619772367581382433e-1; /* 0x3FE45F30, 0x6DC9C883 */
/** primeros 33 bits de π/2 */
const PIO2_1 = 1.57079632673412561417e0; /* 0x3FF921FB, 0x54400000 */
/** π/2 − PIO2_1 */
const PIO2_1T = 6.07710050650619224932e-11; /* 0x3DD0B461, 0x1A626331 */
/** segundos 33 bits de π/2 */
const PIO2_2 = 6.0771005063039659766e-11; /* 0x3DD0B461, 0x1A600000 */
/** π/2 − (PIO2_1 + PIO2_2) */
const PIO2_2T = 2.02226624879595063154e-21; /* 0x3BA3198A, 0x2E037073 */
/** terceros 33 bits de π/2 */
const PIO2_3 = 2.0222662487111664558e-21; /* 0x3BA3198A, 0x2E000000 */
/** π/2 − (PIO2_1 + PIO2_2 + PIO2_3) */
const PIO2_3T = 8.47842766036889956997e-32; /* 0x397B839A, 0x252049C1 */

// Salida de remPio2 (en Rust, la tupla (n, y0, y1)): variables del módulo para no crear objetos en cada llamada
let RY0 = 0;
let RY1 = 0;

/**
 * Caso medio de rem_pio2 (|x| ~< 2^20·π/2 y las cancelaciones cerca de múltiplos de π/2).
 * @param {number} x
 * @param {number} ix palabra alta de |x|
 * @returns {number} n; deja y0, y1 en RY0, RY1
 */
function remPio2Medium(x, ix) {
  // rint(x / (π/2)), con redondeo al más cercano
  const tmp = x * INV_PIO2 + TO_INT;
  const fN = tmp - TO_INT;
  const n = fN | 0;
  let r = x - fN * PIO2_1;
  let w = fN * PIO2_1T; // 1.ª vuelta, 85 bits
  let y0 = r - w;
  F64[0] = y0;
  let ey = (U32[1] >>> 20) & 0x7ff;
  const ex = ix >> 20;
  if (ex - ey > 16) {
    // 2.ª vuelta, 118 bits
    let t = r;
    w = fN * PIO2_2;
    r = t - w;
    w = fN * PIO2_2T - ((t - r) - w);
    y0 = r - w;
    F64[0] = y0;
    ey = (U32[1] >>> 20) & 0x7ff;
    if (ex - ey > 49) {
      // 3.ª vuelta, 151 bits, cubre todos los casos
      t = r;
      w = fN * PIO2_3;
      r = t - w;
      w = fN * PIO2_3T - ((t - r) - w);
      y0 = r - w;
    }
  }
  RY0 = y0;
  RY1 = (r - y0) - w;
  return n;
}

/**
 * x rem π/2 en y0 + y1 (RY0, RY1). Quien llama atiende |x| ~<= π/4, donde no hace falta reducir.
 * @param {number} x
 * @returns {number} n (cuántos π/2 se restaron)
 */
function remPio2(x) {
  F64[0] = x;
  const hi = U32[1];
  const sign = hi >>> 31;
  const ix = hi & 0x7fffffff;
  let z;

  if (ix <= 0x400f6a7a) {
    // |x| ~<= 5π/4
    if ((ix & 0xfffff) === 0x921fb) {
      // |x| ~= π/2 o 2π/2: cancelación, caso medio
      return remPio2Medium(x, ix);
    }
    if (ix <= 0x4002d97c) {
      // |x| ~<= 3π/4
      if (sign === 0) {
        z = x - PIO2_1; // una vuelta, 85 bits
        RY0 = z - PIO2_1T;
        RY1 = (z - RY0) - PIO2_1T;
        return 1;
      }
      z = x + PIO2_1;
      RY0 = z + PIO2_1T;
      RY1 = (z - RY0) + PIO2_1T;
      return -1;
    }
    if (sign === 0) {
      z = x - 2.0 * PIO2_1;
      RY0 = z - 2.0 * PIO2_1T;
      RY1 = (z - RY0) - 2.0 * PIO2_1T;
      return 2;
    }
    z = x + 2.0 * PIO2_1;
    RY0 = z + 2.0 * PIO2_1T;
    RY1 = (z - RY0) + 2.0 * PIO2_1T;
    return -2;
  }
  if (ix <= 0x401c463b) {
    // |x| ~<= 9π/4
    if (ix <= 0x4015fdbc) {
      // |x| ~<= 7π/4
      if (ix === 0x4012d97c) {
        // |x| ~= 3π/2
        return remPio2Medium(x, ix);
      }
      if (sign === 0) {
        z = x - 3.0 * PIO2_1;
        RY0 = z - 3.0 * PIO2_1T;
        RY1 = (z - RY0) - 3.0 * PIO2_1T;
        return 3;
      }
      z = x + 3.0 * PIO2_1;
      RY0 = z + 3.0 * PIO2_1T;
      RY1 = (z - RY0) + 3.0 * PIO2_1T;
      return -3;
    }
    if (ix === 0x401921fb) {
      // |x| ~= 4π/2
      return remPio2Medium(x, ix);
    }
    if (sign === 0) {
      z = x - 4.0 * PIO2_1;
      RY0 = z - 4.0 * PIO2_1T;
      RY1 = (z - RY0) - 4.0 * PIO2_1T;
      return 4;
    }
    z = x + 4.0 * PIO2_1;
    RY0 = z + 4.0 * PIO2_1T;
    RY1 = (z - RY0) + 4.0 * PIO2_1T;
    return -4;
  }
  if (ix < 0x413921fb) {
    // |x| ~< 2^20·(π/2), tamaño medio
    return remPio2Medium(x, ix);
  }
  // Argumentos grandes
  if (ix >= 0x7ff00000) {
    // x es ±∞ o NaN
    RY0 = x - x;
    RY1 = RY0;
    return 0;
  }
  // z = scalbn(|x|, −ilogb(x) + 23)
  F64[0] = x;
  const lo = U32[0];
  z = fromWords((hi & 0x000fffff) | ((0x3ff + 23) << 20), lo);
  const tx = LTX;
  for (let i = 0; i < 2; i++) {
    tx[i] = z | 0;
    z = (z - tx[i]) * X1P24;
  }
  tx[2] = z;
  // salta los términos en cero; el primero nunca lo es
  let i = 2;
  while (i !== 0 && tx[i] === 0) i -= 1;
  const ty = LTY;
  ty[0] = 0;
  ty[1] = 0;
  ty[2] = 0;
  const n = remPio2Large(tx, i + 1, ty, (ix >> 20) - (0x3ff + 23), 1);
  if (sign !== 0) {
    RY0 = -ty[0];
    RY1 = -ty[1];
    return -n;
  }
  RY0 = ty[0];
  RY1 = ty[1];
  return n;
}

// ─── sin.rs, cos.rs ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Seno de x (radianes), igual bit a bit a `libm::sin` de Rust. Úsalo en shared/ en lugar de Math.sin.
 * @param {number} x
 * @returns {number}
 */
export function dsin(x) {
  F64[0] = x;
  const ix = U32[1] & 0x7fffffff;

  // |x| ~< π/4
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e500000) {
      // |x| < 2^-26 (conserva −0)
      return x;
    }
    return kSin(x, 0.0, 0);
  }

  // sin(±∞ o NaN) es NaN
  if (ix >= 0x7ff00000) return x - x;

  // Reducción del argumento
  const n = remPio2(x);
  switch (n & 3) {
    case 0:
      return kSin(RY0, RY1, 1);
    case 1:
      return kCos(RY0, RY1);
    case 2:
      return -kSin(RY0, RY1, 1);
    default:
      return -kCos(RY0, RY1);
  }
}

/**
 * Coseno de x (radianes), igual bit a bit a `libm::cos` de Rust. Úsalo en shared/ en lugar de Math.cos.
 * @param {number} x
 * @returns {number}
 */
export function dcos(x) {
  F64[0] = x;
  const ix = U32[1] & 0x7fffffff;

  // |x| ~< π/4
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e46a09e) {
      // |x| < 2^-27·√2: en Rust, `x as i32 == 0` siempre se cumple aquí
      return 1.0;
    }
    return kCos(x, 0.0);
  }

  // cos(±∞ o NaN) es NaN
  if (ix >= 0x7ff00000) return x - x;

  // Reducción del argumento
  const n = remPio2(x);
  switch (n & 3) {
    case 0:
      return kCos(RY0, RY1);
    case 1:
      return -kSin(RY0, RY1, 1);
    case 2:
      return -kCos(RY0, RY1);
    default:
      return kSin(RY0, RY1, 1);
  }
}

// ─── k_tan.rs, tan.rs ────────────────────────────────────────────────────────────────────────────────────────────────

const T0 = 3.33333333333334091986e-1; /* 3FD55555, 55555563 */
const T1 = 1.33333333333201242699e-1; /* 3FC11111, 1110FE7A */
const T2 = 5.39682539762260521377e-2; /* 3FABA1BA, 1BB341FE */
const T3 = 2.18694882948595424599e-2; /* 3F9664F4, 8406D637 */
const T4 = 8.86323982359930005737e-3; /* 3F8226E3, E96E8493 */
const T5 = 3.59207910759131235356e-3; /* 3F6D6D22, C9560328 */
const T6 = 1.45620945432529025516e-3; /* 3F57DBC8, FEE08315 */
const T7 = 5.88041240820264096874e-4; /* 3F4344D8, F2F26501 */
const T8 = 2.46463134818469906812e-4; /* 3F3026F7, 1A8D1068 */
const T9 = 7.817944429395570923e-5; /* 3F147E88, A03792A6 */
const T10 = 7.14072491382608190305e-5; /* 3F12B80F, 32F0A7E9 */
const T11 = -1.85586374855275456654e-5; /* BEF375CB, DB605373 */
const T12 = 2.59073051863633712884e-5; /* 3EFB2A70, 74BF7AD4 */
const PIO4 = 7.85398163397448278999e-1; /* 3FE921FB, 54442D18 */
const PIO4_LO = 3.06161699786838301793e-17; /* 3C81A626, 33145C07 */

/**
 * Tangente en ~[-π/4, π/4] de x + y (y es la cola de x): tan si odd = 0, −1/tan si odd = 1. No conserva −0: quien
 * llama devuelve x antes con x diminuto.
 * @param {number} x
 * @param {number} y
 * @param {number} odd 0 o 1
 * @returns {number}
 */
function kTan(x, y, odd) {
  F64[0] = x;
  const hx = U32[1];
  const big = (hx & 0x7fffffff) >= 0x3fe59428; // |x| >= 0.6744
  if (big) {
    // tan(x) = tan(π/4 − y'), con y' = π/4 − |x|
    if (hx >>> 31 !== 0) {
      x = -x;
      y = -y;
    }
    x = (PIO4 - x) + (PIO4_LO - y);
    y = 0.0;
  }
  const z = x * x;
  const w = z * z;
  // x^5·(T1 + x^2·T2 + …) partido en los términos pares e impares de w = x^4
  let r = T1 + w * (T3 + w * (T5 + w * (T7 + w * (T9 + w * T11))));
  let v = z * (T2 + w * (T4 + w * (T6 + w * (T8 + w * (T10 + w * T12)))));
  const s = z * x;
  r = y + z * (s * (r + v) + y) + s * T0;
  const w2 = x + r;
  if (big) {
    const sg = 1.0 - 2.0 * odd;
    v = sg - 2.0 * (x + (r - (w2 * w2) / (w2 + sg)));
    return hx >>> 31 !== 0 ? -v : v;
  }
  if (odd === 0) return w2;
  // −1/(x + r) tiene hasta 2 ULP de error: se calcula con cuidado
  const w0 = clearLow(w2);
  v = r - (w0 - x); // w0 + v = r + x
  const a = -1.0 / w2;
  const a0 = clearLow(a);
  return a0 + a * (1.0 + a0 * w0 + a0 * v);
}

/**
 * Tangente de x (radianes), igual bit a bit a `libm::tan` de Rust (Math.tan de Node 24 difiere 1 ULP con argumento
 * reducido < 2^-28). Úsalo en shared/ en lugar de Math.tan.
 * @param {number} x
 * @returns {number}
 */
export function dtan(x) {
  F64[0] = x;
  const ix = U32[1] & 0x7fffffff;

  // |x| ~< π/4
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e400000) {
      // |x| < 2^-27 (conserva −0)
      return x;
    }
    return kTan(x, 0.0, 0);
  }

  // tan(±∞ o NaN) es NaN
  if (ix >= 0x7ff00000) return x - x;

  // Reducción del argumento
  const n = remPio2(x);
  return kTan(RY0, RY1, n & 1);
}

// ─── pow.rs ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const BP0 = 1.0;
const BP1 = 1.5;
const DP_H1 = 5.84962487220764160156e-1; /* 0x3fe2b803_40000000 */
const DP_L1 = 1.35003920212974897128e-8; /* 0x3E4CFDEB, 0x43CFD006 */
const TWO53 = 9007199254740992.0; /* 0x43400000_00000000 */
const HUGE = 1.0e300;
const TINY = 1.0e-300;

// coeficientes del polinomio de (3/2)·(log(x) − 2s − 2/3·s^3)
const L1 = 5.99999999999994648725e-1; /* 0x3fe33333_33333303 */
const L2 = 4.28571428578550184252e-1; /* 0x3fdb6db6_db6fabff */
const L3 = 3.33333329818377432918e-1; /* 0x3fd55555_518f264d */
const L4 = 2.72728123808534006489e-1; /* 0x3fd17460_a91d4101 */
const L5 = 2.30660745775561754067e-1; /* 0x3fcd864a_93c9db65 */
const L6 = 2.06975017800338417784e-1; /* 0x3fca7e28_4a454eef */
const P1 = 1.66666666666666019037e-1; /* 0x3fc55555_5555553e */
const P2 = -2.77777777770155933842e-3; /* 0xbf66c16c_16bebd93 */
const P3 = 6.61375632143793436117e-5; /* 0x3f11566a_af25de2c */
const P4 = -1.6533902205465251539e-6; /* 0xbebbbd41_c5d26bf1 */
const P5 = 4.13813679705723846039e-8; /* 0x3e663769_72bea4d0 */
const LG2 = 6.93147180559945286227e-1; /* 0x3fe62e42_fefa39ef */
const LG2_H = 6.93147182464599609375e-1; /* 0x3fe62e43_00000000 */
const LG2_L = -1.90465429995776804525e-9; /* 0xbe205c61_0ca86c39 */
const OVT = 8.008566259537294e-17; /* 8.0085662595372944372e-17 = −(1024 − log2(ovfl + .5ulp)) */
const CP = 9.61796693925975554329e-1; /* 0x3feec709_dc3a03fd = 2/(3 ln2) */
const CP_H = 9.61796700954437255859e-1; /* 0x3feec709_e0000000 = (float)cp */
const CP_L = -7.02846165095275826516e-9; /* 0xbe3e2fe0_145b01f5 = cola de cp_h */
const IVLN2 = 1.442695040888963387e0; /* 0x3ff71547_652b82fe = 1/ln2 */
const IVLN2_H = 1.44269502162933349609e0; /* 0x3ff71547_60000000 = 1/ln2 a 24 bits */
const IVLN2_L = 1.92596299112661746887e-8; /* 0x3e54ae0b_f85ddf44 = cola de 1/ln2 */

/**
 * `libm::pow` de Rust (reglas de C).
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
function libmPow(x, y) {
  let t1;
  let t2;

  F64[0] = x;
  const hx = U32[1] | 0;
  const lx = U32[0];
  F64[0] = y;
  const hy = U32[1] | 0;
  const ly = U32[0];

  let ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;

  // x**0 = 1, aun si x es NaN
  if ((iy | ly) === 0) return 1.0;

  // 1**y = 1, aun si y es NaN
  if (hx === 0x3ff00000 && lx === 0) return 1.0;

  // NaN si alguno es NaN
  if (ix > 0x7ff00000 || (ix === 0x7ff00000 && lx !== 0) || iy > 0x7ff00000 || (iy === 0x7ff00000 && ly !== 0)) {
    return x + y;
  }

  // Con x < 0, si y es entero: 0 no lo es, 1 impar, 2 par
  let yisint = 0;
  let k;
  let j;
  if (hx < 0) {
    if (iy >= 0x43400000) {
      yisint = 2; // entero par
    } else if (iy >= 0x3ff00000) {
      k = (iy >> 20) - 0x3ff; // exponente
      if (k > 20) {
        j = (ly >>> (52 - k)) | 0;
        if (j << (52 - k) === (ly | 0)) yisint = 2 - (j & 1);
      } else if (ly === 0) {
        j = iy >> (20 - k);
        if (j << (20 - k) === iy) yisint = 2 - (j & 1);
      }
    }
  }

  if (ly === 0) {
    // valores especiales de y
    if (iy === 0x7ff00000) {
      // y es ±∞
      if (((ix - 0x3ff00000) | lx) === 0) return 1.0; // (−1)**±∞ es 1
      if (ix >= 0x3ff00000) return hy >= 0 ? y : 0.0; // (|x| > 1)**±∞ = ∞, 0
      return hy >= 0 ? 0.0 : -y; // (|x| < 1)**±∞ = 0, ∞
    }
    if (iy === 0x3ff00000) {
      // y es ±1
      return hy >= 0 ? x : 1.0 / x;
    }
    if (hy === 0x40000000) return x * x; // y es 2
    if (hy === 0x3fe00000) {
      // y es 0.5
      if (hx >= 0) return Math.sqrt(x); // x >= +0
    }
  }

  let ax = Math.abs(x);
  if (lx === 0) {
    // valores especiales de x
    if (ix === 0x7ff00000 || ix === 0 || ix === 0x3ff00000) {
      // x es ±0, ±∞, ±1
      let z = ax;
      if (hy < 0) z = 1.0 / z; // z = 1/|x|
      if (hx < 0) {
        if (((ix - 0x3ff00000) | yisint) === 0) {
          z = (z - z) / (z - z); // (−1)**no entero es NaN
        } else if (yisint === 1) {
          z = -z; // (x < 0)**impar = −(|x|**impar)
        }
      }
      return z;
    }
  }

  let s = 1.0; // signo del resultado
  if (hx < 0) {
    if (yisint === 0) return (x - x) / (x - x); // (x < 0)**(no entero) es NaN
    if (yisint === 1) s = -1.0; // (x < 0)**(impar)
  }

  if (iy > 0x41e00000) {
    // |y| > 2^31
    if (iy > 0x43f00000) {
      // |y| > 2^64: desborda por arriba o por abajo
      if (ix <= 0x3fefffff) return hy < 0 ? HUGE * HUGE : TINY * TINY;
      if (ix >= 0x3ff00000) return hy > 0 ? HUGE * HUGE : TINY * TINY;
    }
    // desborda si x no está cerca de 1
    if (ix < 0x3fefffff) return hy < 0 ? s * HUGE * HUGE : s * TINY * TINY;
    if (ix > 0x3ff00000) return hy > 0 ? s * HUGE * HUGE : s * TINY * TINY;

    // |1 − x| <= 2^-20: log(x) por x − x^2/2 + x^3/3 − x^4/4
    const t = ax - 1.0; // t tiene 20 ceros al final
    const w = t * t * (0.5 - t * (0.3333333333333333 - t * 0.25)); // libm: 0.3333333333333333333333, el mismo double
    const u = IVLN2_H * t; // ivln2_h tiene 21 bits significativos
    const v = t * IVLN2_L - w * IVLN2;
    t1 = clearLow(u + v);
    t2 = v - (t1 - u);
  } else {
    let n = 0;
    if (ix < 0x00100000) {
      // x subnormal
      ax *= TWO53;
      n -= 53;
      ix = highWord(ax);
    }
    n += (ix >> 20) - 0x3ff;
    j = ix & 0x000fffff;

    // intervalo
    let kk;
    ix = j | 0x3ff00000; // normaliza ix
    if (j <= 0x3988e) {
      kk = 0; // |x| < √(3/2)
    } else if (j < 0xbb67a) {
      kk = 1; // |x| < √3
    } else {
      kk = 0;
      n += 1;
      ix -= 0x00100000;
    }
    ax = withHigh(ax, ix);
    const bp = kk === 0 ? BP0 : BP1;
    const dpH = kk === 0 ? 0.0 : DP_H1;
    const dpL = kk === 0 ? 0.0 : DP_L1;

    // ss = s_h + s_l = (x − 1)/(x + 1) o (x − 1.5)/(x + 1.5)
    let u = ax - bp;
    let v = 1.0 / (ax + bp);
    const ss = u * v;
    const sH = clearLow(ss);

    // t_h = ax + bp[k], parte alta
    let tH = withHigh(0.0, ((ix >>> 1) | 0x20000000) + 0x00080000 + (kk << 18));
    let tL = ax - (tH - bp);
    const sL = v * ((u - sH * tH) - sH * tL);

    // log(ax)
    let s2 = ss * ss;
    let r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
    r += sL * (sH + ss);
    s2 = sH * sH;
    tH = clearLow(3.0 + s2 + r);
    tL = r - ((tH - 3.0) - s2);

    // u + v = ss·(1 + ...)
    u = sH * tH;
    v = sL * tH + tL * ss;

    // 2/(3 log2)·(ss + ...)
    const pH = clearLow(u + v);
    const pL = v - (pH - u);
    const zH = CP_H * pH; // cp_h + cp_l = 2/(3 log2)
    const zL = CP_L * pH + pL * CP + dpL;

    // log2(ax) = (ss + ...)·2/(3 log2) = n + dp_h + z_h + z_l
    const t = n;
    t1 = clearLow(((zH + zL) + dpH) + t);
    t2 = zL - (((t1 - t) - dpH) - zH);
  }

  // y = y1 + y2; (y1 + y2)·(t1 + t2)
  const y1 = clearLow(y);
  const pL = (y - y1) * t1 + y * t2;
  let pH = y1 * t1;
  let z = pL + pH;
  F64[0] = z;
  j = U32[1] | 0;
  let i = U32[0] | 0;

  if (j >= 0x40900000) {
    // z >= 1024
    if (((j - 0x40900000) | i) !== 0) return s * HUGE * HUGE; // z > 1024: desborda
    if (pL + OVT > z - pH) return s * HUGE * HUGE; // desborda
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    // z <= −1075
    if ((((j >>> 0) - 0xc090cc00) | i) !== 0) return s * TINY * TINY; // z < −1075: subdesborda
    if (pL <= z - pH) return s * TINY * TINY; // subdesborda
  }

  // 2**(p_h + p_l)
  i = j & 0x7fffffff;
  k = (i >> 20) - 0x3ff;
  let n = 0;
  if (i > 0x3fe00000) {
    // |z| > 0.5: n = [z + 0.5]
    n = j + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff; // nuevo k para n
    const t = withHigh(0.0, n & ~(0x000fffff >> k));
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (j < 0) n = -n;
    pH -= t;
  }

  const t = clearLow(pL + pH);
  const u = t * LG2_H;
  const v = (pL - (t - pH)) * LG2 + t * LG2_L;
  z = u + v;
  const w = v - (z - u);
  const tt = z * z;
  const tt1 = z - tt * (P1 + tt * (P2 + tt * (P3 + tt * (P4 + tt * P5))));
  const r = (z * tt1) / (tt1 - 2.0) - (w + z * w);
  z = 1.0 - (r - z);
  j = highWord(z);
  j += n << 20;

  if (j >> 20 <= 0) {
    z = scalbn(z, n); // resultado subnormal
  } else {
    z = withHigh(z, j);
  }
  return s * z;
}

/**
 * x elevado a y con las reglas de JavaScript (`Math.pow`, `**`), igual bit a bit a `cocora_math::js::pow` de Rust.
 * Úsalo en shared/ en lugar de Math.pow y `**`. JS difiere de C en dos casos, que se atienden antes: exponente NaN da
 * NaN siempre (en C, pow(1, NaN) es 1) y |x| == 1 con exponente ±∞ da NaN (en C, 1).
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function dpow(x, y) {
  if (y !== y || ((y === Infinity || y === -Infinity) && Math.abs(x) === 1)) return NaN;
  return libmPow(x, y);
}

// ─── atan.rs, atan2.rs ───────────────────────────────────────────────────────────────────────────────────────────────

const ATANHI0 = 4.63647609000806093515e-1; /* atan(0.5)hi 0x3FDDAC67, 0x0561BB4F */
const ATANHI1 = 7.85398163397448278999e-1; /* atan(1.0)hi 0x3FE921FB, 0x54442D18 */
const ATANHI2 = 9.82793723247329054082e-1; /* atan(1.5)hi 0x3FEF730B, 0xD281F69B */
const ATANHI3 = 1.570796326794896558e0; /* atan(inf)hi 0x3FF921FB, 0x54442D18 */
const ATANLO0 = 2.26987774529616870924e-17; /* atan(0.5)lo 0x3C7A2B7F, 0x222F65E2 */
const ATANLO1 = 3.06161699786838301793e-17; /* atan(1.0)lo 0x3C81A626, 0x33145C07 */
const ATANLO2 = 1.39033110312309984516e-17; /* atan(1.5)lo 0x3C700788, 0x7AF0CBBD */
const ATANLO3 = 6.12323399573676603587e-17; /* atan(inf)lo 0x3C91A626, 0x33145C07 */

const AT0 = 3.33333333333329318027e-1; /* 0x3FD55555, 0x5555550D */
const AT1 = -1.99999999998764832476e-1; /* 0xBFC99999, 0x9998EBC4 */
const AT2 = 1.42857142725034663711e-1; /* 0x3FC24924, 0x920083FF */
const AT3 = -1.1111110405462355788e-1; /* 0xBFBC71C6, 0xFE231671 */
const AT4 = 9.09088713343650656196e-2; /* 0x3FB745CD, 0xC54C206E */
const AT5 = -7.69187620504482999495e-2; /* 0xBFB3B0F2, 0xAF749A6D */
const AT6 = 6.66107313738753120669e-2; /* 0x3FB10D66, 0xA0D03D51 */
const AT7 = -5.83357013379057348645e-2; /* 0xBFADDE2D, 0x52DEFD9A */
const AT8 = 4.97687799461593236017e-2; /* 0x3FA97B4B, 0x24760DEB */
const AT9 = -3.6531572744216915527e-2; /* 0xBFA2B444, 0x2C6A6C2F */
const AT10 = 1.62858201153657823623e-2; /* 0x3F90AD3A, 0xE322DA11 */

/** `f64::from_bits(0x0380_0000)` (libm lo comenta como 0x1p-120f, pero son estos bits: un subnormal). */
const ATAN_TINY = fromWords(0, 0x03800000);

/**
 * Arcotangente de x, igual bit a bit a `libm::atan` de Rust (y a Math.atan de Node 24, que también es fdlibm).
 * @param {number} x
 * @returns {number}
 */
export function datan(x) {
  F64[0] = x;
  let ix = U32[1];
  const sign = ix >>> 31;
  ix &= 0x7fffffff;
  if (ix >= 0x44100000) {
    if (x !== x) return x;
    const z = ATANHI3 + ATAN_TINY;
    return sign !== 0 ? -z : z;
  }

  let id;
  if (ix < 0x3fdc0000) {
    // |x| < 0.4375
    if (ix < 0x3e400000) {
      // |x| < 2^-27
      return x;
    }
    id = -1;
  } else {
    x = Math.abs(x);
    if (ix < 0x3ff30000) {
      // |x| < 1.1875
      if (ix < 0x3fe60000) {
        // 7/16 <= |x| < 11/16
        x = (2.0 * x - 1.0) / (2.0 + x);
        id = 0;
      } else {
        // 11/16 <= |x| < 19/16
        x = (x - 1.0) / (x + 1.0);
        id = 1;
      }
    } else if (ix < 0x40038000) {
      // |x| < 2.4375
      x = (x - 1.5) / (1.0 + 1.5 * x);
      id = 2;
    } else {
      // 2.4375 <= |x| < 2^66
      x = -1.0 / x;
      id = 3;
    }
  }

  const z = x * x;
  const w = z * z;
  // suma de AT[i]·z^(i+1), partida en polinomio impar y par
  const s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10)))));
  const s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));

  if (id < 0) return x - x * (s1 + s2);

  let hi;
  let lo;
  if (id === 0) {
    hi = ATANHI0;
    lo = ATANLO0;
  } else if (id === 1) {
    hi = ATANHI1;
    lo = ATANLO1;
  } else if (id === 2) {
    hi = ATANHI2;
    lo = ATANLO2;
  } else {
    hi = ATANHI3;
    lo = ATANLO3;
  }
  const zz = hi - (x * (s1 + s2) - lo - x);
  return sign !== 0 ? -zz : zz;
}

const PI = 3.141592653589793116e0; /* 0x400921FB, 0x54442D18 */
const PI_LO = 1.2246467991473532e-16; /* 1.2246467991473531772E-16 = 0x3CA1A626, 0x33145C07 */

/**
 * Ángulo de (x, y) en [−π, π], igual bit a bit a `libm::atan2` de Rust. Úsalo en shared/ en lugar de Math.atan2.
 * @param {number} y
 * @param {number} x
 * @returns {number}
 */
export function datan2(y, x) {
  if (x !== x || y !== y) return x + y;
  F64[0] = x;
  let ix = U32[1];
  const lx = U32[0];
  F64[0] = y;
  let iy = U32[1];
  const ly = U32[0];
  if (((ix - 0x3ff00000) | lx) === 0) {
    // x = 1.0
    return datan(y);
  }
  const m = ((iy >>> 31) & 1) | ((ix >>> 30) & 2); // 2·signo(x) + signo(y)
  ix &= 0x7fffffff;
  iy &= 0x7fffffff;

  // y = 0
  if ((iy | ly) === 0) {
    if (m === 0 || m === 1) return y; // atan(±0, +algo) = ±0
    if (m === 2) return PI; // atan(+0, −algo) = π
    return -PI; // atan(−0, −algo) = −π
  }
  // x = 0
  if ((ix | lx) === 0) return (m & 1) !== 0 ? -PI / 2.0 : PI / 2.0;
  // x es ±∞
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) {
      if (m === 0) return PI / 4.0; // atan(+∞, +∞)
      if (m === 1) return -PI / 4.0; // atan(−∞, +∞)
      if (m === 2) return (3.0 * PI) / 4.0; // atan(+∞, −∞)
      return (-3.0 * PI) / 4.0; // atan(−∞, −∞)
    }
    if (m === 0) return 0.0; // atan(+..., +∞)
    if (m === 1) return -0.0; // atan(−..., +∞)
    if (m === 2) return PI; // atan(+..., −∞)
    return -PI; // atan(−..., −∞)
  }
  // |y/x| > 2^64
  if (ix + (64 << 20) < iy || iy === 0x7ff00000) return (m & 1) !== 0 ? -PI / 2.0 : PI / 2.0;

  // z = atan(|y/x|) sin subdesbordamiento falso
  let z;
  if ((m & 2) !== 0 && iy + (64 << 20) < ix) {
    z = 0.0; // |y/x| < 2^-64, x < 0
  } else {
    z = datan(Math.abs(y / x));
  }
  if (m === 0) return z; // atan(+, +)
  if (m === 1) return -z; // atan(−, +)
  if (m === 2) return PI - (z - PI_LO); // atan(+, −)
  return (z - PI_LO) - PI; // atan(−, −)
}

// ─── exp.rs ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const EXP_HALF = [0.5, -0.5];
const LN2HI = 6.93147180369123816490e-1; /* 0x3fe62e42, 0xfee00000 */
const LN2LO = 1.90821492927058770002e-10; /* 0x3dea39ef, 0x35793c76 */
const INVLN2 = 1.44269504088896338700e0; /* 0x3ff71547, 0x652b82fe */
// El polinomio usa P1 … P5 de pow.rs: son los mismos coeficientes

/**
 * e elevado a x, igual bit a bit a `cocora_math::js::exp` de Rust y a Math.exp de Node 24. Úsalo en shared/ en lugar de
 * Math.exp. Como V8, exp(1) da Math.E (fdlibm solo daría un ULP más).
 * @param {number} x
 * @returns {number}
 */
export function dexp(x) {
  if (x === 1) return Math.E;
  F64[0] = x;
  let hx = U32[1];
  const sign = hx >>> 31;
  hx &= 0x7fffffff; // palabra alta de |x|

  // Casos especiales: |x| >= 708.39…
  if (hx >= 0x4086232b) {
    if (x !== x) return x;
    if (x > 709.782712893383973096) return x * X1P1023; // desborda (∞ si no lo era)
    if (x < -745.13321910194110842) return 0; // subdesborda (también −∞)
  }

  // Reducción del argumento: x = k·ln2 + r, |r| <= 0.5·ln2
  let k;
  let hi;
  let lo;
  if (hx > 0x3fd62e42) {
    // |x| > 0.5·ln2
    if (hx >= 0x3ff0a2b2) {
      // |x| >= 1.5·ln2
      k = (INVLN2 * x + EXP_HALF[sign]) | 0;
    } else {
      k = 1 - sign - sign;
    }
    hi = x - k * LN2HI; // k·ln2hi es exacto aquí
    lo = k * LN2LO;
    x = hi - lo;
  } else if (hx > 0x3e300000) {
    // |x| > 2^-28
    k = 0;
    hi = x;
    lo = 0;
  } else {
    // |x| <= 2^-28 (también ±0)
    return 1 + x;
  }

  // x ya está en el rango principal
  const xx = x * x;
  const c = x - xx * (P1 + xx * (P2 + xx * (P3 + xx * (P4 + xx * P5))));
  const y = 1 + ((x * c) / (2 - c) - lo + hi);
  return k === 0 ? y : scalbn(y, k);
}

// ─── asin.rs, acos.rs ────────────────────────────────────────────────────────────────────────────────────────────────

const PIO2_HI = 1.570796326794896558e0; /* 0x3FF921FB, 0x54442D18 */
const PIO2_LO = 6.12323399573676603587e-17; /* 0x3C91A626, 0x33145C07 */
const PS0 = 1.66666666666666657415e-1; /* 0x3FC55555, 0x55555555 */
const PS1 = -3.25565818622400915405e-1; /* 0xBFD4D612, 0x03EB6F7D */
const PS2 = 2.01212532134862925881e-1; /* 0x3FC9C155, 0x0E884455 */
const PS3 = -4.00555345006794114027e-2; /* 0xBFA48228, 0xB5688F3B */
const PS4 = 7.91534994289814532176e-4; /* 0x3F49EFE0, 0x7501B288 */
const PS5 = 3.4793310759602116757e-5; /* 0x3F023DE1, 0x0DFDF709 */
const QS1 = -2.40339491173441421878e0; /* 0xC0033A27, 0x1C8A2D4B */
const QS2 = 2.02094576023350569471e0; /* 0x40002AE5, 0x9C598AC8 */
const QS3 = -6.8828397160545329303e-1; /* 0xBFE6066C, 0x1B8D0159 */
const QS4 = 7.70381505559019352791e-2; /* 0x3FB3B8C5, 0xB12E9282 */
const X1P_120 = fromWords(0x38700000, 0); // 2^-120

/**
 * Aproximación racional de (asin(x) − x)/x^3 en z = x^2 (`comp_r` de asin.rs, `r` de acos.rs).
 * @param {number} z
 * @returns {number}
 */
function asinR(z) {
  const p = z * (PS0 + z * (PS1 + z * (PS2 + z * (PS3 + z * (PS4 + z * PS5)))));
  const q = 1.0 + z * (QS1 + z * (QS2 + z * (QS3 + z * QS4)));
  return p / q;
}

/**
 * Arcoseno de x en [−π/2, π/2], igual bit a bit a `libm::asin` de Rust y a Math.asin de Node 24. Úsalo en shared/ en
 * lugar de Math.asin. Con |x| > 1 da NaN.
 * @param {number} x
 * @returns {number}
 */
export function dasin(x) {
  F64[0] = x;
  const hx = U32[1];
  const lx = U32[0];
  const ix = hx & 0x7fffffff;

  // |x| >= 1 o NaN
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | lx) === 0) return x * PIO2_HI + X1P_120; // asin(±1) = ±π/2
    return 0 / (x - x);
  }

  // |x| < 0.5
  if (ix < 0x3fe00000) {
    // 2^-1022 <= |x| < 2^-26: asin(x) = x (±0 y los subnormales siguen por la fórmula, que también los conserva)
    if (ix >= 0x00100000 && ix < 0x3e500000) return x;
    return x + x * asinR(x * x);
  }

  // 0.5 <= |x| < 1: asin(x) = π/2 − 2·asin(√((1 − x)/2))
  const z = (1.0 - Math.abs(x)) * 0.5;
  const s = Math.sqrt(z);
  const r = asinR(z);
  let v;
  if (ix >= 0x3fef3333) {
    // |x| > 0.975
    v = PIO2_HI - (2 * (s + s * r) - PIO2_LO);
  } else {
    // f + c = √z
    const f = clearLow(s);
    const c = (z - f * f) / (s + f);
    v = 0.5 * PIO2_HI - (2.0 * s * r - (PIO2_LO - 2.0 * c) - (0.5 * PIO2_HI - 2.0 * f));
  }
  return hx >>> 31 !== 0 ? -v : v;
}

/**
 * Arcocoseno de x en [0, π], igual bit a bit a `libm::acos` de Rust y a Math.acos de Node 24. Úsalo en shared/ en
 * lugar de Math.acos. Con |x| > 1 da NaN.
 * @param {number} x
 * @returns {number}
 */
export function dacos(x) {
  F64[0] = x;
  const hx = U32[1];
  const lx = U32[0];
  const ix = hx & 0x7fffffff;

  // |x| >= 1 o NaN
  if (ix >= 0x3ff00000) {
    if (((ix - 0x3ff00000) | lx) === 0) {
      // acos(1) = 0, acos(−1) = π
      if (hx >>> 31 !== 0) return 2 * PIO2_HI + X1P_120;
      return 0;
    }
    return 0 / (x - x);
  }

  // |x| < 0.5
  if (ix < 0x3fe00000) {
    if (ix <= 0x3c600000) return PIO2_HI + X1P_120; // |x| < 2^-57
    return PIO2_HI - (x - (PIO2_LO - x * asinR(x * x)));
  }

  // x < −0.5
  if (hx >>> 31 !== 0) {
    const z = (1.0 + x) * 0.5;
    const s = Math.sqrt(z);
    const w = asinR(z) * s - PIO2_LO;
    return 2 * (PIO2_HI - (s + w));
  }

  // x > 0.5
  const z = (1.0 - x) * 0.5;
  const s = Math.sqrt(z);
  const df = clearLow(s);
  const c = (z - df * df) / (s + df);
  const w = asinR(z) * s + c;
  return 2 * (df + w);
}
