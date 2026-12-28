//! Las funciones matemáticas de JavaScript que usa `shared/`, bit a bit.
//!
//! Todo el código de Rust que deba coincidir con `shared/` usa estas funciones y no las de `f64`: `f64::sin` depende de
//! la plataforma, `f64::round` redondea los medios lejos del cero (JS, hacia +∞) y `f64::hypot` no usa el algoritmo de
//! V8. Las trigonométricas, `exp`, `pow` y `atan2` vienen de `libm`, puerto de fdlibm como `base/ieee754.cc` de V8.
//! `sin`, `cos`, `pow` y `atan2` coinciden con `shared/detMath.js` (`dsin`, `dcos`, `dpow`, `datan2`), puerto a JS de
//! este mismo `libm`: los `Math.sin`, `Math.cos` y `Math.pow` de V8 no son fdlibm (y su `Math.atan2` difiere con
//! |y/x| > 2^60), así que el JS que deba coincidir usa detMath (docs/MIGRACION_RUST.md, «Fase 1a»). Las demás coinciden
//! con `Math.*` de Node 24 (salvo `tan` con argumento reducido menor que 2^-28), pero no con las de Chrome, que da otros
//! bits en varias: `shared/` usa también `dtan`, `dexp`, `datan`, `dasin` y `dacos`.
//! `floor`, `ceil`, `abs` y `sqrt` usan las operaciones de `f64`: IEEE 754 las fija exactas en todas partes y en WASM
//! son una instrucción (las de `libm` son software y hacían el ruido siete veces más lento que en JS).
//! Pruebas: `tests/js_paridad.rs` con los vectores de `tools/rust/vectoresMath.mjs`.

/// `dsin` de `shared/detMath.js`
///
/// Igual bit a bit a `dsin` de `shared/detMath.js`. `Math.sin` de V8 (glibc) difiere en un ULP en cerca del 1 % de los
/// ángulos grandes: el JS que deba coincidir usa `dsin`.
#[inline]
pub fn sin(x: f64) -> f64 {
    libm::sin(x)
}

/// `dcos` de `shared/detMath.js`
///
/// Igual bit a bit a `dcos` de `shared/detMath.js`. `Math.cos` de V8 (glibc) difiere en un ULP en cerca del 1 % de los
/// ángulos grandes: el JS que deba coincidir usa `dcos`.
#[inline]
pub fn cos(x: f64) -> f64 {
    libm::cos(x)
}

/// `dtan` de `shared/detMath.js` (`Math.tan` de V8 difiere un ULP si el argumento reducido es menor que 2^-28)
#[inline]
pub fn tan(x: f64) -> f64 {
    libm::tan(x)
}

/// `datan` de `shared/detMath.js` (los mismos bits que `Math.atan` de Node 24; Chrome difiere)
#[inline]
pub fn atan(x: f64) -> f64 {
    libm::atan(x)
}

/// `dasin` de `shared/detMath.js` (los mismos bits que `Math.asin` de Node 24; Chrome difiere)
#[inline]
pub fn asin(x: f64) -> f64 {
    libm::asin(x)
}

/// `dacos` de `shared/detMath.js` (los mismos bits que `Math.acos` de Node 24; Chrome difiere)
#[inline]
pub fn acos(x: f64) -> f64 {
    libm::acos(x)
}

/// `dexp` de `shared/detMath.js` (y `Math.exp` de Node 24): fdlibm, salvo `exp(1)`, que V8 devuelve como `Math.E`
/// (fdlibm da 2.7182818284590455, un ULP arriba).
#[inline]
pub fn exp(x: f64) -> f64 {
    if x == 1.0 {
        return core::f64::consts::E;
    }
    libm::exp(x)
}

/// `Math.sqrt` (IEEE 754 la fija: correctamente redondeada en todas partes)
#[inline]
pub fn sqrt(x: f64) -> f64 {
    x.sqrt()
}

/// `datan2(y, x)` de `shared/detMath.js`
///
/// Igual bit a bit a `datan2` de `shared/detMath.js`. `Math.atan2` de V8 difiere con |y/x| > 2^60: el JS que deba
/// coincidir usa `datan2`.
#[inline]
pub fn atan2(y: f64, x: f64) -> f64 {
    libm::atan2(y, x)
}

/// `dpow(x, y)` de `shared/detMath.js`, con las reglas de `Math.pow`. JS difiere de C en dos casos: exponente `NaN` da
/// `NaN` siempre (en C, `pow(1, NaN)` es 1) y `|x| == 1` con exponente `±∞` da `NaN` (en C, 1).
///
/// Igual bit a bit a `dpow` de `shared/detMath.js`. `Math.pow` de V8 usa el `pow` de la biblioteca C del sistema, que
/// cambia entre Windows y Linux: el JS que deba coincidir usa `dpow`.
#[inline]
pub fn pow(x: f64, y: f64) -> f64 {
    if y.is_nan() || (y.is_infinite() && abs(x) == 1.0) {
        return f64::NAN;
    }
    libm::pow(x, y)
}

/// `Math.floor`
#[inline]
pub fn floor(x: f64) -> f64 {
    x.floor()
}

/// `Math.ceil`
#[inline]
pub fn ceil(x: f64) -> f64 {
    x.ceil()
}

/// `Math.abs`
#[inline]
pub fn abs(x: f64) -> f64 {
    x.abs()
}

/// `Math.round`: los medios van hacia +∞ (`-2.5` → `-2`) y conserva `-0` entre `-0.5` y `-0`. Como V8: techo, y uno
/// menos si el techo quedó más de medio por encima (así `0.49999999999999994` da `0`, no `1` como `floor(x + 0.5)`).
#[inline]
pub fn round(x: f64) -> f64 {
    let c = ceil(x);
    if c - 0.5 > x {
        c - 1.0
    } else {
        c
    }
}

/// `Math.sign`: `NaN`, `0` y `-0` se devuelven tal cual.
#[inline]
pub fn sign(x: f64) -> f64 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        x
    }
}

/// `Math.max(a, b)`: `NaN` si alguno lo es; `0` gana a `-0`.
#[inline]
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else if b > a {
        b
    } else if a.is_sign_positive() {
        a
    } else {
        b
    }
}

/// `Math.min(a, b)`: `NaN` si alguno lo es; `-0` gana a `0`.
#[inline]
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else if b < a {
        b
    } else if a.is_sign_negative() {
        a
    } else {
        b
    }
}

/// `Math.hypot(...values)` con el algoritmo de V8: un `±∞` gana a `NaN`; luego `NaN`; luego escala por el mayor valor
/// absoluto y suma los cuadrados con compensación de Kahan.
pub fn hypot(values: &[f64]) -> f64 {
    let mut max_abs = 0.0_f64;
    let mut any_nan = false;
    for &v in values {
        let a = abs(v);
        if a.is_nan() {
            any_nan = true;
        } else if a > max_abs {
            max_abs = a;
        }
    }
    if max_abs == f64::INFINITY {
        return f64::INFINITY;
    }
    if any_nan {
        return f64::NAN;
    }
    if max_abs == 0.0 {
        return 0.0;
    }
    let mut sum = 0.0;
    let mut compensation = 0.0;
    for &v in values {
        let n = abs(v) / max_abs;
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sqrt(sum) * max_abs
}

/// `ToInt32` de ECMAScript (`x | 0`): `NaN` y `±∞` dan `0`; si no, la parte entera módulo 2^32 con signo.
#[inline]
pub fn to_int32(x: f64) -> i32 {
    to_uint32(x) as i32
}

/// `ToUint32` de ECMAScript (`x >>> 0`).
#[inline]
pub fn to_uint32(x: f64) -> u32 {
    if !x.is_finite() {
        return 0;
    }
    let t = x.trunc();
    if t.abs() < 9_223_372_036_854_775_808.0 {
        // Cabe en i64 (lo normal): pasar a u32 se queda con los 32 bits bajos, que es el módulo 2^32 de JS
        return (t as i64) as u32;
    }
    // Enteros enormes: fmod es exacto (de 2^84 en adelante todo double es múltiplo de 2^32 y da 0)
    (libm::fmod(t, 4_294_967_296.0) as i64) as u32
}

/// `Math.imul(a, b)`: producto de 32 bits de `ToInt32(a)` y `ToInt32(b)`.
#[inline]
pub fn imul(a: f64, b: f64) -> i32 {
    to_int32(a).wrapping_mul(to_int32(b))
}

/// `Number(x.toFixed(digitos))`, para `digitos` de 0 a 20.
///
/// `toFixed` busca el entero `n` más cercano a `|x|·10^digitos` sobre el valor binario exacto de `x` y, en un empate,
/// el mayor; el signo va aparte (`-0` da `0`; un negativo que se redondea a cero, `-0`). Desde `1e21` devuelve `x`.
/// `n` se calcula con enteros exactos y el texto `n / 10^digitos` se vuelve a leer como double (redondeo correcto),
/// igual que `Number(...)`. Nunca con `format!("{:.N}")`, que en un empate redondea al par.
pub fn to_fixed(x: f64, digitos: u32) -> f64 {
    assert!(digitos <= 20, "toFixed admite de 0 a 20 decimales");
    if x.is_nan() || x.abs() >= 1e21 {
        return x;
    }
    if x == 0.0 {
        return 0.0;
    }
    let negativo = x < 0.0;
    let b = x.abs().to_bits();
    let exp = ((b >> 52) & 0x7ff) as i32;
    let frac = b & ((1u64 << 52) - 1);
    // |x| = m · 2^e
    let (m, e) = if exp == 0 {
        (frac, -1074)
    } else {
        (frac | (1u64 << 52), exp - 1075)
    };
    if e >= 0 {
        // Entero (|x| ≥ 2^52): toFixed solo agrega ceros
        return x;
    }
    // m < 2^53 y 10^20 < 2^67: el producto cabe en u128
    let num = u128::from(m) * 10u128.pow(digitos);
    let k = (-e) as u32;
    let n = if k >= 127 {
        // num < 2^120: el cociente es menor que 1/2
        0
    } else {
        let q = num >> k;
        let resto = num & ((1u128 << k) - 1);
        if resto >= 1u128 << (k - 1) {
            q + 1
        } else {
            q
        }
    };
    let mut texto = n.to_string();
    if digitos > 0 {
        let d = digitos as usize;
        if texto.len() <= d {
            texto = format!("{}{texto}", "0".repeat(d + 1 - texto.len()));
        }
        texto.insert(texto.len() - d, '.');
    }
    let v: f64 = texto.parse().expect("número válido");
    if negativo {
        -v
    } else {
        v
    }
}
